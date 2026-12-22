// Moves businesses from the older AscendSME project into this one (round 1).
//
//   node scripts/move-old-platform.mjs                          dry run, all in use
//   node scripts/move-old-platform.mjs --only="Sheabutter Boss" dry run, one
//   node scripts/move-old-platform.mjs move --only="Sheabutter Boss" --plan=<code> --by="Collins"
//   node scripts/move-old-platform.mjs undo --only="Sheabutter Boss" --reason="..." --by="Collins"
//
//   node scripts/move-old-platform.mjs add --only="CLAS mart" --plan=<code> --by="Collins"
//
// "add" is for a business already trading here: it adds what is missing and
// changes nothing that is there (0232). A dry run writes nothing to either project. "move" writes one business, and
// only while its plan still has the code the dry run showed. The old project
// is only ever read. Needs migration 0230.
//
// Round 2, old records as a read-only history (0233):
//   node scripts/move-old-platform.mjs history-check [--only="Tourify"]
//   node scripts/move-old-platform.mjs history --only="Tourify" --plan=<code> --by="Collins"
//   node scripts/move-old-platform.mjs history-undo --only="Tourify" --reason="..." --by="Collins"
//
// --phone=0XXXXXXXXX gives the owner a different number from the old one.
// --keys=<folder> reads the two key files from another folder.
//
// Photos are shrunk on the way. Once: npm install --prefix scripts/old-platform
//
// Keys, both files kept out of git:
//   .env.local                this project, as the app already uses it
//   .env.old-platform.local   OLD_SUPABASE_URL and OLD_SUPABASE_SERVICE_ROLE_KEY
//
// The report has business names in it, so it goes to scratch/ (not in git).

import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { CLOSED, JOIN_ONLY, planAddition, phoneOf, photosOf, planBusiness, planCode, squash } from "./old-platform/plan.mjs";
import { shrinkPhoto } from "./old-platform/shrink.mjs";
import { runHistory } from "./old-platform/history.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BUCKET = "catalogue";
const MAX_PHOTO = 2097152; // the bucket's own limit (0036)

/** What the file really is, from its first bytes. */
export function pictureType(b) {
  if (b.length > 12 && b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") return ["webp", "image/webp"];
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return ["jpg", "image/jpeg"];
  if (b.length > 8 && b.toString("latin1", 1, 4) === "PNG") return ["png", "image/png"];
  return null;
}

/** The old address split into bucket and path, or null when it is not ours. */
export function oldFile(url, oldUrl) {
  const m = new RegExp("^/storage/v1/object/(?:public|sign)/([^/]+)/(.+)$").exec(url.startsWith(oldUrl + "/") ? new URL(url).pathname : "");
  return m ? { bucket: m[1], path: decodeURIComponent(m[2]) } : null;
}

export async function run({ command, args, old, here, log, saveReport, shrink = shrinkPhoto }) {
  const accept = String(args.accept ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const only = args.only ? squash(args.only) : null;
  if (command !== "check" && !only) throw new Error("Name one business: --only=\"Sheabutter Boss\"");
  if (command !== "check" && !args.by) throw new Error("Say who approved it: --by=\"Collins\"");

  const [businesses, users] = await Promise.all([old.all("businesses"), old.all("users")]);

  if (args.phone && !only) throw new Error("--phone is for one business. Add --only.");
  if (args.phone && !phoneOf(args.phone)) throw new Error("--phone is not a phone number.");

  if (command === "undo") {
    const b = one(businesses.filter((x) => squash(x.business_name) === only));
    const joined = JOIN_ONLY.includes(squash(b.business_name));
    const done = await here.rpc(joined ? "undo_old_platform_addition" : "undo_old_business_import", { old_business_id: b.id, reason: args.reason ?? "", requested_by: args.by });
    await here.removePhotos(`moved/${b.id}`);
    log(joined ? `What was added to ${b.business_name.trim()} is taken out again.` : `${b.business_name.trim()} is taken out again. Import ${done.import_id}.`);
    return { undone: done };
  }

  const using = new Set();
  await Promise.all(["invoices", "receipts", "bookings", "shop_orders", "user_products"].map(async (t) => {
    for (const r of await old.all(t, null, "id, business_id")) using.add(r.business_id);
  }));
  let chosen = businesses.filter((b) => (only ? squash(b.business_name) === only : using.has(b.id)));
  if (only) chosen = [one(chosen)];

  const [people, hereBiz, oldLinks, moved, tiers] = await Promise.all([
    here.all("person", "id, phone_e164"), here.all("business", "id, name, shop_slug"), here.all("shop_slug_history", "old_slug", "old_slug"),
    here.all("old_platform_import", "id, old_business_id, status").catch(() => null), old.all("subscription_tiers"),
  ]);
  if (moved === null && command === "move") throw new Error("Migration 0230 is not on this project yet. Run it first.");
  const alreadyMoved = new Set((moved ?? []).filter((m) => m.status === "saved").map((m) => m.old_business_id));
  const peopleHere = new Set(people.map((p) => p.phone_e164).filter(Boolean));
  const names = new Set(hereBiz.map((b) => squash(b.name)));
  const slugs = new Set([...hereBiz.map((b) => b.shop_slug), ...oldLinks.map((l) => l.old_slug)].filter(Boolean));
  const phoneUses = new Map();
  for (const u of users) { const p = phoneOf(u.phone); if (p) phoneUses.set(p, (phoneUses.get(p) ?? 0) + 1); }
  const now = args.now ?? new Date().toISOString();

  const readPhotos = async (b, wanted) => {
    // Photos are read in the dry run too, so a missing one shows up now.
    const files = new Map();
    for (let i = 0; i < wanted.length; i += 6) {
      await Promise.all(wanted.slice(i, i + 6).map(async (url) => {
        const at = oldFile(url, old.url);
        const original = at ? await old.file(at.bucket, at.path).catch(() => null) : null;
        if (!original || !pictureType(original)) return;
        // A damaged photo is left out and counted. A missing tool stops the run.
        const bytes = await shrink(original).catch((e) => { if (/not installed/.test(e.message)) throw e; return null; });
        const type = bytes && bytes.length <= MAX_PHOTO ? pictureType(bytes) : null;
        if (!type) return;
        const to = `moved/${b.id}/${createHash("sha256").update(bytes).digest("hex").slice(0, 20)}.${type[0]}`;
        files.set(url, { bytes, mime: type[1], to, url: here.photoUrl(to) });
      }));
    }
    return files;
  };

  const results = [];
  for (const b of chosen) {
    const by = (t) => old.all(t, b.id);
    const [shops, products, shopProducts, services, customers, profiles, settings, subs, pays, staff] = await Promise.all(
      ["shops", "user_products", "shop_products", "booking_services", "customers", "crm_profiles", "invoice_settings", "subscriptions", "payment_transactions", "staff_members"].map(by));
    const live = subs.filter((s) => s.status === "active" && s.current_period_end > now).sort((x, y) => (x.current_period_end < y.current_period_end ? 1 : -1))[0];
    const user = users.find((u) => u.id === b.user_id);
    const o = {
      business: b, user, shop: shops[0] ?? null, products, shopProducts, services, customers, profiles, settings: settings[0] ?? null, staff: staff.length,
      plan: live ? { tier: tiers.find((t) => t.id === live.tier_id)?.tier_code, ends: live.current_period_end, paid: pays.filter((p) => p.status === "success").length } : null,
    };
    const title = String(b.business_name).trim();

    if (alreadyMoved.has(b.id)) { results.push({ title, state: "moved", notes: ["Already moved."] }); continue; }
    if (CLOSED.includes(squash(title))) { results.push({ title, state: "closed", notes: ["Closed by Collins. It stays on the older platform."] }); continue; }
    if (JOIN_ONLY.includes(squash(title))) {
      const match = hereBiz.filter((x) => squash(x.name) === squash(title));
      if (match.length !== 1) { results.push({ title, state: "blocked", blocked: [`Expected one ${title} here, found ${match.length}.`], notes: [] }); continue; }
      const [items, cust, access, added] = await Promise.all([
        here.all("catalogue_item", "id, name, active", "id", match[0].id), here.all("customer", "id, phone_e164, email", "id", match[0].id),
        here.all("entitlement", "id, product_set_key, status, expires_at", "id", match[0].id),
        here.all("old_platform_addition", "id, old_business_id, status").catch(() => null),
      ]);
      if (added === null && command === "add") throw new Error("Migration 0232 is not on this project yet. Run it first.");
      if (added?.some((x) => x.old_business_id === b.id && x.status === "saved")) { results.push({ title, state: "added", notes: ["Already added."] }); continue; }
      const target = { ...match[0], items, customers: cust, access };
      // Only the photos of products that are new here.
      const wanted = new Set();
      planAddition(o, target, { slugs, photo: (u) => { wanted.add(u); return u; } });
      const files = await readPhotos(b, [...wanted]);
      const plan = planAddition(o, target, { slugs, photo: (u) => files.get(u)?.url ?? null });
      results.push({ title, state: plan.blocked.length ? "blocked" : "join", code: planCode(plan.payload), files, ...plan });
      continue;
    }

    const files = await readPhotos(b, photosOf(o));
    const plan = planBusiness(o, {
      people: peopleHere, names, slugs, accept, phone: args.phone ?? null,
      // A new number is shared when any other old user has it.
      sharedPhone: args.phone ? users.some((u) => u.id !== user?.id && phoneOf(u.phone) === phoneOf(args.phone)) : (phoneUses.get(phoneOf(user?.phone)) ?? 0) > 1, photo: (u) => files.get(u)?.url ?? null,
    });
    results.push({ title, state: plan.blocked.length ? "blocked" : "ready", code: planCode(plan.payload), files, ...plan });
  }

  if (command === "check") {
    const page = report(results, now);
    log(page);
    saveReport?.(page);
    return { results };
  }

  const r = results[0];
  if (r.state !== (command === "add" ? "join" : "ready")) throw new Error(`${r.title} cannot move: ${[...(r.blocked ?? []), ...(r.notes ?? [])].join(" ")}`);
  if (args.plan !== r.code) throw new Error(`The plan for ${r.title} is ${r.code}, not ${args.plan ?? "given"}. Something changed since the dry run, or the code is wrong. Look at a new dry run first.`);
  const upload = [...new Map([...r.files.values()].map((f) => [f.to, f])).values()];
  for (let i = 0; i < upload.length; i += 6) await Promise.all(upload.slice(i, i + 6).map((f) => here.putPhoto(f.to, f.bytes, f.mime)));
  if (command === "add") {
    const saved = await here.rpc("add_from_old_platform", { ...r.payload, plan_code: r.code, requested_by: args.by });
    log(`Added to ${r.payload.business_name}: ${saved.made.items.length} products, ${saved.made.customers.length} customers, ${saved.made.access.length} paid parts, old link ${saved.made.link ?? "none"}.`);
    return { results, saved };
  }
  const saved = await here.rpc("import_old_business", { ...r.payload, plan_code: r.code, requested_by: args.by });
  log(`${r.title} is moved. Business ${saved.business_id}, link /s/${saved.shop_slug}. ${JSON.stringify(saved.counts)}`);
  return { results, saved };
}

const one = (list) => {
  if (list.length !== 1) throw new Error(`Expected one old business with that name, found ${list.length}.`);
  return list[0];
};

function report(results, now) {
  const lines = [`# Dry run, ${now.slice(0, 16).replace("T", " ")} UTC`, "", "Nothing was written to either project.", ""];
  for (const state of ["ready", "blocked", "join", "moved", "added", "closed"]) {
    for (const r of results.filter((x) => x.state === state)) {
      lines.push(`## ${r.title}: ${{ ready: "ready to move", blocked: "needs an answer first", join: "ready to add to", added: "already added to", moved: "already moved", closed: "not moving" }[state]}`, "");
      if (r.summary) {
        const s = r.summary;
        lines.push(`- ${s.products} products (${s.onShop} on the Shop), ${s.services} services, ${s.withPhoto} with a photo, ${s.stockUnits} units in stock`);
        lines.push(`- ${s.customers} customers, from ${s.oldCustomerRows} old records`);
        lines.push(`- Link: ${s.slug ? `/s/${s.slug}` : "made from the business name"}. Paid parts kept: ${s.access.join(", ") || "none"}`);
      }
      if (r.payload?.business_id) {
        const p = r.payload;
        lines.push(`- Only adds to ${p.business_name}. Nothing already there is changed.`);
        lines.push(`- ${p.items.length} products, all off the Shop with no stock, ${p.items.filter((i) => i.photo).length} with a photo: ${p.items.map((i) => `${i.name} (GHS ${i.price})`).join("; ")}`);
        lines.push(`- ${p.customers.length} customers. None marked as agreeing to marketing`);
        lines.push(`- Paid parts: ${p.access.map((a) => `${a.key} until ${a.until.slice(0, 10)}`).join(", ") || "none"}. Old link: ${p.old_link ?? "none"}`);
      }
      for (const b of r.blocked ?? []) lines.push(`- **Stopped:** ${b}`);
      for (const n of r.notes ?? []) lines.push(`- ${n}`);
      if (state === "ready" || state === "join") lines.push(`- Plan code: \`${r.code}\``);
      lines.push("");
    }
  }
  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// The two projects.
// ---------------------------------------------------------------------------
function envFile(folder, name) {
  const file = path.join(folder, name);
  if (!fs.existsSync(file)) throw new Error(`${name} is missing. It belongs in ${folder}`);
  return Object.fromEntries(fs.readFileSync(file, "utf8").split(/\r?\n/).filter((l) => l.includes("=") && !l.trim().startsWith("#"))
    .map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim().replace(/^["']|["']$/g, "")]));
}

/** True for the key that sees everything. The public key looks much the same
 *  but silently returns only part of each table (seen 22 Dec 2026: 11 of 19
 *  businesses, no owners), which would read as a small, tidy old project. */
export function isSecretKey(key) {
  if (key.startsWith("sb_secret_")) return true;
  try {
    return JSON.parse(Buffer.from(key.split(".")[1], "base64url").toString()).role === "service_role";
  } catch {
    return false;
  }
}

async function connect(folder) {
  const { createClient } = await import("@supabase/supabase-js");
  const a = envFile(folder, ".env.local"), z = envFile(folder, ".env.old-platform.local");
  const hereUrl = (a.NEXT_PUBLIC_SUPABASE_URL ?? a.SUPABASE_URL ?? "").replace(/\/+$/, "");
  const hereKey = a.SUPABASE_SERVICE_ROLE_KEY ?? a.SUPABASE_SECRET_KEY ?? a.NEXT_SERVICE_ROLE_KEY;
  const oldUrl = (z.OLD_SUPABASE_URL ?? "").replace(/\/+$/, "");
  if (!hereUrl || !hereKey) throw new Error(".env.local has no Supabase address or service key.");
  if (!oldUrl || !z.OLD_SUPABASE_SERVICE_ROLE_KEY) throw new Error(".env.old-platform.local needs OLD_SUPABASE_URL and OLD_SUPABASE_SERVICE_ROLE_KEY.");
  if (hereUrl === oldUrl) throw new Error("Both files point at the same project. The old one goes in .env.old-platform.local.");
  if (!isSecretKey(z.OLD_SUPABASE_SERVICE_ROLE_KEY)) throw new Error("The old project's key is its public one (anon), which sees only part of the data. Use the service_role (secret) key.");
  if (!isSecretKey(hereKey)) throw new Error("The key in .env.local is a public one. The move needs this project's service_role (secret) key.");
  const make = (u, k) => createClient(u, k, { auth: { persistSession: false } });
  const o = make(oldUrl, z.OLD_SUPABASE_SERVICE_ROLE_KEY), h = make(hereUrl, hereKey);

  // Supabase returns at most 1,000 rows at a time, so every read is paged.
  const pages = async (query, what) => {
    const out = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await query().range(from, from + 999);
      if (error) throw new Error(`Could not read ${what}: ${error.message}`);
      out.push(...data);
      if (data.length < 1000) return out;
    }
  };
  // Lists of ids go in the address, so they are sent 100 at a time.
  const within = (db, t, column, ids, columns = "*", order = "id") => Promise.all(
    Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) => pages(() => db.from(t).select(columns).in(column, ids.slice(i * 100, i * 100 + 100)).order(order), t))
  ).then((l) => l.flat());
  return {
    old: {
      url: oldUrl,
      within: (...a) => within(o, ...a),
      all: (t, business, columns = "*") => pages(() => { const q = o.from(t).select(columns).order("id"); return business ? q.eq("business_id", business) : q; }, `old ${t}`),
      file: async (bucket, at) => {
        const { data, error } = await o.storage.from(bucket).download(at);
        if (error) throw error;
        return Buffer.from(await data.arrayBuffer());
      },
    },
    here: {
      within: (...a) => within(h, ...a),
      all: (t, columns, order = "id", business) => pages(() => { const q = h.from(t).select(columns).order(order); return business ? q.eq("business_id", business) : q; }, t),
      rpc: async (fn, p) => {
        const { data, error } = await h.rpc(fn, { p });
        if (error) throw new Error(error.message);
        return data;
      },
      photoUrl: (at) => h.storage.from(BUCKET).getPublicUrl(at).data.publicUrl,
      putPhoto: async (at, bytes, contentType, bucket = BUCKET) => {
        // Named by its contents, so the same photo sent twice is the same file.
        const { error } = await h.storage.from(bucket).upload(at, bytes, { contentType, cacheControl: "31536000", upsert: true });
        if (error) throw new Error(`Could not save a photo: ${error.message}. Nothing was moved.`);
      },
      removePhotos: async (folder, bucket = BUCKET) => {
        for (;;) {
          const { data, error } = await h.storage.from(bucket).list(folder, { limit: 100 });
          if (error) throw new Error(`The business is out, but its photos could not be listed: ${error.message}`);
          if (!data.length) return;
          const gone = await h.storage.from(bucket).remove(data.map((f) => `${folder}/${f.name}`));
          if (gone.error) throw new Error(`The business is out, but its photos could not be removed: ${gone.error.message}`);
        }
      },
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const rest = process.argv.slice(2);
  const command = rest[0] && !rest[0].startsWith("--") ? rest.shift() : "check";
  const args = Object.fromEntries(rest.map((a) => { const s = a.replace(/^--/, ""); const i = s.indexOf("="); return i < 0 ? [s, true] : [s.slice(0, i), s.slice(i + 1)]; }));
  try {
    const history = ["history-check", "history", "history-undo"].includes(command);
    if (!history && !["check", "move", "add", "undo"].includes(command)) throw new Error(`Unknown command: ${command}. Use check, move, add, undo, history-check, history or history-undo.`);
    const saveReport = (page) => {
      const dir = path.join(ROOT, "scratch", "old-platform");
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, history ? "history-dry-run.md" : "dry-run.md"), page);
    };
    const sides = await connect(args.keys ? path.resolve(args.keys) : ROOT);
    if (history) await runHistory({ command, args, ...sides, log: console.log, saveReport, shrink: shrinkPhoto, pictureType });
    else await run({ command, args, ...sides, log: console.log, saveReport });
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
