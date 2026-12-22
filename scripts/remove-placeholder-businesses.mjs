// Removes the placeholder businesses made while building Ascend (Collins,
// 22 Dec 2026). They are not real businesses.
//
//   node scripts/remove-placeholder-businesses.mjs
//       Dry run. Changes nothing. Lists every business it would remove, with
//       its products, sales, tills and people, and anything it will not touch.
//
//   node scripts/remove-placeholder-businesses.mjs --delete --confirm=30
//       Removes them. --confirm must equal the number the dry run found, so a
//       list that changed since you looked stops the run.
//
//   Add --people to also remove the sign-in accounts that belong ONLY to
//   these businesses. Anyone who is in another business, or on Ascend's own
//   team, is always kept. Without --people every person is kept and only
//   their place in these businesses goes.
//
// A business is matched only when its name is on the list below AND it joined
// between 21 and 24 August 2026, so a real business that later takes one of
// these names is never touched. CLASmart is refused whatever happens.
//
// Permanent: there is no undo. The protected history of these businesses
// (audit log, stock, ledger, score) is erased through erase_history, which
// records each erasure with the reason below. Safe to run again: it picks up
// whatever a previous run left behind.
//
// Reads NEXT_PUBLIC_SUPABASE_URL and NEXT_SERVICE_ROLE_KEY from .env.local.

import fs from "fs";
import path from "path";

const NAMES = [
  "Adepa Counter", "Adepa Online", "Capability Shop", "Journey Shop", "Nav Audit Shop",
  "Queue Shop", "Pairing Shop", "Two Till Shop", "Handover Shop", "Team Shop",
  "Audit Shop", "Barcode Shop", "Refresh Shop", "Cat Shop", "Till Photo Shop",
  "Photo Shop", "Batch Shop", "Stale Shop", "Pin Shop", "Browser Shop",
  "Diag Shop", "Online Only", "Till Only Shop", "Path Shop", "Nav Test Shop",
  "Stock Test Shop", "Madina Provisions", "Adjoa Provisions",
];
const JOINED_FROM = "2026-08-21T00:00:00Z";
const JOINED_BEFORE = "2026-08-25T00:00:00Z";
const NEVER = /clas\s*-?\s*mart/i;
const REASON = "Placeholder business made while building Ascend, removed on Collins's instruction";
const BY = "remove-placeholder-businesses script";
const BUCKETS = ["catalogue", "reports", "verification"];

const args = process.argv.slice(2);
const DELETE = args.includes("--delete");
const PEOPLE = args.includes("--people");
const CONFIRM = Number((args.find((a) => a.startsWith("--confirm=")) ?? "").split("=")[1]);

const envFile = path.join(process.cwd(), ".env.local");
const env = Object.fromEntries(
  fs.readFileSync(envFile, "utf8").split(/\r?\n/)
    .filter((l) => l.includes("=") && !l.trim().startsWith("#"))
    .map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim().replace(/^"|"$/g, "")])
);
const URL_ = env.NEXT_PUBLIC_SUPABASE_URL;
const KEY = env.NEXT_SERVICE_ROLE_KEY;
if (!URL_ || !KEY) throw new Error("NEXT_PUBLIC_SUPABASE_URL and NEXT_SERVICE_ROLE_KEY must be in .env.local");
const REST = URL_ + "/rest/v1/";
const H = { apikey: KEY, authorization: "Bearer " + KEY, "content-type": "application/json" };

// A dropped connection is tried again, up to 5 times, rather than ending the run.
async function fetchRetry(url, init) {
  for (let i = 0; ; i++) {
    try {
      return await fetch(url, init);
    } catch (e) {
      if (i >= 4) throw e;
      await new Promise((r) => setTimeout(r, 1000 * (i + 1)));
    }
  }
}
const fetch_ = fetchRetry;

async function req(method, p, body, extra = {}) {
  const r = await fetch_(REST + p, { method, headers: { ...H, ...extra }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  let j = null;
  try { j = JSON.parse(t); } catch {}
  return { ok: r.ok, status: r.status, body: j, err: j?.message ?? t };
}
const get = async (p) => {
  const r = await req("GET", p);
  if (!r.ok) throw new Error(`${p.split("?")[0]}: ${r.err}`);
  return r.body;
};
const count = async (p) => {
  const r = await fetch_(REST + p, { headers: { ...H, prefer: "count=exact", range: "0-0" } });
  return Number((r.headers.get("content-range") ?? "*/0").split("/")[1]) || 0;
};
const inList = (ids) => `in.(${ids.join(",")})`;

// ---------------------------------------------------------------------------
// 1. Find them.
// ---------------------------------------------------------------------------
const names = NAMES.map((n) => `"${n}"`).join(",");
const found = await get(
  `business?name=in.(${encodeURIComponent(names)})&created_at=gte.${JOINED_FROM}&created_at=lt.${JOINED_BEFORE}&select=id,name,created_at&order=created_at`
);
const sameNameOutside = await get(
  `business?name=in.(${encodeURIComponent(names)})&or=(created_at.lt.${JOINED_FROM},created_at.gte.${JOINED_BEFORE})&select=id,name,created_at`
);
const targets = found.filter((b) => !NEVER.test(b.name));
if (targets.length !== found.length) console.log("Refused: a CLASmart name matched and is left alone.");

console.log(`\n${DELETE ? "REMOVING" : "DRY RUN, nothing changes"}: ${targets.length} businesses\n`);
const ids = targets.map((b) => b.id);
const people = new Map(); // person_id -> { name, here: Set, elsewhere: bool, admin: bool }
for (const b of targets) {
  const [products, sales, tills, members] = await Promise.all([
    count(`catalogue_item?business_id=eq.${b.id}&select=id`),
    count(`sale?business_id=eq.${b.id}&select=id`),
    count(`device_registration?business_id=eq.${b.id}&select=id`),
    get(`business_membership?business_id=eq.${b.id}&select=person_id,person:person_id(full_name)`),
  ]);
  for (const m of members) {
    const p = people.get(m.person_id) ?? { name: m.person?.full_name ?? "(no name)", here: new Set() };
    p.here.add(b.name);
    people.set(m.person_id, p);
  }
  console.log(`  ${b.name.padEnd(20)} joined ${b.created_at.slice(0, 10)}  ${products} products, ${sales} sales, ${tills} tills, ${members.length} people  ${b.id}`);
}
const missing = NAMES.filter((n) => !targets.some((b) => b.name === n));
if (missing.length) console.log(`\nOn the list but not found in that window: ${missing.join(", ")}`);
if (sameNameOutside.length) {
  console.log("\nSame name, joined outside 21-24 Aug 2026, so NOT touched:");
  for (const b of sameNameOutside) console.log(`  ${b.name}  joined ${b.created_at.slice(0, 10)}  ${b.id}`);
}

// Who the people are, and whether they can go.
const personIds = [...people.keys()];
if (personIds.length) {
  const [elsewhere, admins] = await Promise.all([
    get(`business_membership?person_id=${inList(personIds)}&business_id=not.${inList(ids)}&select=person_id`),
    get(`platform_admin?person_id=${inList(personIds)}&select=person_id`),
  ]);
  const inOther = new Set(elsewhere.map((x) => x.person_id));
  const onTeam = new Set(admins.map((x) => x.person_id));
  console.log(`\nPeople in these businesses (${personIds.length}):`);
  for (const [id, p] of people) {
    p.keep = inOther.has(id) || onTeam.has(id);
    const why = onTeam.has(id) ? "kept, on Ascend's team" : inOther.has(id) ? "kept, also in another business" : PEOPLE ? "account removed" : "account kept (no --people)";
    console.log(`  ${p.name.padEnd(24)} ${why}`);
  }
}

if (!DELETE) {
  console.log(`\nNothing was changed. To remove these ${targets.length}, run:\n  node scripts/remove-placeholder-businesses.mjs --delete --confirm=${targets.length}${PEOPLE ? " --people" : ""}\n`);
  process.exit(0);
}
if (CONFIRM !== targets.length) {
  console.log(`\nStopped: --confirm=${CONFIRM || "(missing)"} but ${targets.length} businesses matched. Check the list above and run again with --confirm=${targets.length}.`);
  process.exit(1);
}
if (targets.length === 0) process.exit(0);

// ---------------------------------------------------------------------------
// 2. Remove them, one business at a time.
// ---------------------------------------------------------------------------
// Every table with a business_id, from the database's own description.
const spec = await (await fetch_(REST, { headers: { apikey: KEY, authorization: "Bearer " + KEY, accept: "application/openapi+json" } })).json();
const defs = spec.definitions ?? {};
const byBusiness = Object.entries(defs).filter(([t, d]) => t !== "business" && d.properties?.business_id).map(([t]) => t);
const has = (t) => Boolean(defs[t]);
const HISTORY = [
  "risk_case_event", "financial_period_change", "financial_event", "stock_receipt_line", "stock_receipt",
  "stock_order_line", "stock_order", "stock_count_line", "stock_count", "stock_transfer_line", "stock_transfer",
  "stock_batch_movement", "stock_batch", "stock_movement", "ledger_entry", "balance_entry", "evidence_record",
  "score_result", "audit_log", "report_access_log", "transaction_line", "commerce_adjustment",
  "commission_entry", "package_line_refund", "package_cost", "ascend_order_part_payment",
];

async function listFiles(bucket, prefix) {
  const out = [];
  const r = await fetch_(`${URL_}/storage/v1/object/list/${bucket}`, { method: "POST", headers: H, body: JSON.stringify({ prefix, limit: 1000 }) });
  const items = r.ok ? await r.json() : [];
  for (const f of Array.isArray(items) ? items : []) {
    if (f.id) out.push(prefix + f.name);
    else out.push(...(await listFiles(bucket, prefix + f.name + "/")));
  }
  return out;
}

// Many requests at once, a batch at a time.
async function inBatches(list, size, fn) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(...(await Promise.all(list.slice(i, i + size).map(fn))));
  return out;
}
const ALL = inList(ids);
const del = (p) => req("DELETE", p);
const patch = (p, body) => req("PATCH", p, body);

// Links between rows of the same business that would block deletes.
if (has("service_booking")) await patch(`service_booking?business_id=${ALL}`, { class_session_id: null, quotation_document_id: null });
if (has("catalogue_item")) await patch(`catalogue_item?business_id=${ALL}`, { setup_job_id: null, import_id: null });
if (has("ascend_order")) await patch(`ascend_order?business_id=${ALL}`, { quote_id: null });

// Protected history, erased on the record, business by business.
const erasures = targets.flatMap((b) => HISTORY.filter(has).map((t) => [b, t]));
await inBatches(erasures, 20, async ([b, t]) => {
  const r = await req("POST", "rpc/erase_history", { p: { table: t, business_id: b.id, reason: REASON, requested_by: BY } });
  if (!r.ok && !/not a protected history table|does not exist/.test(r.err)) console.log(`  ${b.name}: ${t}: ${r.err.slice(0, 120)}`);
});

// Rows that hang off something other than business_id.
const idsOf = async (t) => (await get(`${t}?business_id=${ALL}&select=id`)).map((x) => x.id);
const chunks = (list) => { const c = []; for (let i = 0; i < list.length; i += 50) c.push(list.slice(i, i + 50)); return c; };
for (const part of chunks(await idsOf("discover_listing")))
  for (const t of ["discover_event", "discover_moderation_event", "discover_campaign"]) if (has(t)) await del(`${t}?listing_id=${inList(part)}`);
for (const part of chunks(await idsOf("sale"))) if (has("sale_line")) await del(`sale_line?sale_id=${inList(part)}`);
for (const part of chunks(await idsOf("catalogue_item")))
  for (const t of ["shop_order_line", "channel_listing", "price_version", "item_variant"]) if (has(t)) await del(`${t}?item_id=${inList(part)}`);
for (const part of chunks(await idsOf("device_registration"))) if (has("device_equipment")) await del(`device_equipment?device_id=${inList(part)}`);

// Everything with a business_id, for all of them at once. A table that
// refuses is tried again on the next pass, after the rows it waited on have
// gone; the passes stop once every business row deletes.
let left = [...targets];
for (let pass = 0; pass < 10 && left.length; pass++) {
  let refused = (await inBatches(byBusiness, 25, async (t) => ((await del(`${t}?business_id=${inList(left.map((b) => b.id))}`)).ok ? null : t))).filter(Boolean);
  // One blocked row fails a whole statement, so a refused table is tried
  // again one business at a time.
  const pairs = refused.flatMap((t) => left.map((b) => [t, b.id]));
  refused = [...new Set((await inBatches(pairs, 25, async ([t, id]) => ((await del(`${t}?business_id=eq.${id}`)).ok ? null : t))).filter(Boolean))];
  const still = [];
  for (const b of left) {
    const r = await del(`business?id=eq.${b.id}`);
    if (!(r.ok && (await count(`business?id=eq.${b.id}&select=id`)) === 0)) still.push(b);
  }
  console.log(`  pass ${pass + 1}: ${targets.length - still.length} of ${targets.length} gone${refused.length ? `, ${refused.length} tables refused` : ""}`);
  left = still;
}

// Photos and files kept in folders named by the business.
for (const b of targets) {
  for (const bucket of BUCKETS) {
    const files = await listFiles(bucket, `${b.id}/`);
    for (let i = 0; i < files.length; i += 100) {
      await fetch_(`${URL_}/storage/v1/object/${bucket}`, { method: "DELETE", headers: H, body: JSON.stringify({ prefixes: files.slice(i, i + 100) }) });
    }
  }
}

let removed = 0;
for (const b of targets) {
  if (left.includes(b)) {
    const r = await del(`business?id=eq.${b.id}`);
    console.log(`  STILL THERE  ${b.name}  ${b.id}: ${r.err.slice(0, 200)}`);
  } else {
    removed++;
    console.log(`  removed  ${b.name}`);
  }
}

// ---------------------------------------------------------------------------
// 3. People, only with --people and only those who belong nowhere else.
// ---------------------------------------------------------------------------
if (PEOPLE) {
  const go = [...people.entries()].filter(([, p]) => !p.keep).map(([id]) => id);
  for (const id of go) {
    for (const t of ["auth_session", "authority_decision", "otp_challenge"]) if (has(t) && defs[t].properties?.person_id) await req("DELETE", `${t}?person_id=eq.${id}`);
    const r = await req("DELETE", `person?id=eq.${id}`);
    console.log(r.ok ? `  account removed  ${people.get(id).name}` : `  account kept  ${people.get(id).name}: ${r.err.slice(0, 120)}`);
  }
}

console.log(`\nDone: ${removed} of ${targets.length} removed. Run again to pick up anything listed as STILL THERE.\n`);
