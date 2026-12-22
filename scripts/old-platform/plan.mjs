// Works out how one business from the older AscendSME platform becomes a
// business here. No network and no writes: the same old records always give
// the same plan, so the code shown in the dry run (planCode) proves that what
// is moved is what was approved. docs/planning/2026-12-old-platform-move/.

import { createHash } from "node:crypto";

// Confirmed by Collins, 22 December 2026. What an old plan keeps
// here until the date it was paid to. Selling, the Shop, bookings and
// invoices are free here, so only the paid parts are listed.
export const PLAN_ACCESS = {
  lite: ["documents_plus"],
  plus: ["documents_plus", "advanced_inventory", "customer_return"],
  elite: ["documents_plus", "advanced_inventory", "customer_return", "reports_all", "business_pulse", "automation"],
};

// Already trading here. Never moved: only added to (planAddition, 0232).
export const JOIN_ONLY = ["clasmart"];

// The same product under two names, matched by hand and approved by Collins,
// 22 December 2026. Old name (squashed) to the name here.
export const SAME_AS = {
  clasmart: Object.fromEntries([
    ["Belvita Bites (Pack of 36)", "Belvita Snack Packs"],
    ["Fabulouso Multipurpose Cleaner (6.2L)", "Fabuloso Multipurpose Cleaner"],
    ["Irish spring - ( pack of 20 each)", "Irish Spring Soap 20 Bar Bulk Box"],
    ["Member's Mark Coconut Oil (Organic & Virgin) - 1.66L", "Member's Mark Organic Virgin Coconut Oil 1.66L"],
    ["Member's Mark Vegetable Oil (Gluten free) 2.84L", "Member's Mark Vegetable Oil 2-Pack"],
    ["Quaker Oats (10 Lbs)", "Quaker Quick 1-Minute Oats 10lb Family Pack"],
    ["Royal Basmati Rice 25lbs", "Royal Basmati Rice 20lb"],
    ["Thai Hom Jasmine Rice 25lbs", "Member's Mark Thai Hom Mali Jasmine Rice 25lb"],
    ["Thai Hom Jasmine Rice 50lbs", "Member's Mark Thai Hom Mali Jasmine Rice 50lb"],
    ["Wesson Pure Canola Oil (4.73L)", "Wesson Canola Oil 5 Gallon"],
  ].map(([was, now]) => [was.toLowerCase().replace(/[^a-z0-9]/g, ""), now])),
};

// Collins, 22 December 2026: closed. They stay on the older platform.
export const CLOSED = ["preteegarments", "fasyltechnologyghana", "efeorganics", "kenxeno"];

export const squash = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
const text = (v, max = 2000) => {
  const s = String(v ?? "").trim();
  return s ? s.slice(0, max) : null;
};
const num = (v) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

/** The rules of lib/auth/phone.ts, plus +2330XXXXXXXXX, which the old app allowed. */
export function phoneOf(raw) {
  const c = String(raw ?? "").replace(/[^\d+]/g, "");
  const trunk = /^\+?2330(\d{9})$/.exec(c);
  if (trunk) return "+233" + trunk[1];
  if (/^\+\d{10,15}$/.test(c)) return c;
  if (/^0\d{9}$/.test(c)) return "+233" + c.slice(1);
  if (/^233\d{9}$/.test(c)) return "+" + c;
  if (/^\d{9}$/.test(c)) return "+233" + c;
  return null;
}

/** The old app kept two customer lists. One person becomes one record:
 *  matched by phone, then by email only when no two phones disagree. */
export function mergeCustomers(customers, profiles) {
  const people = [];
  const byPhone = new Map(), byEmail = new Map(), byProfile = new Map(), byName = new Map();
  let skipped = 0;
  const add = (r) => {
    const rawPhone = text(r.phone, 40);
    const phone = phoneOf(rawPhone);
    const email = /^\S+@\S+\.\S+$/.test(String(r.email ?? "").trim()) ? String(r.email).trim().toLowerCase() : null;
    const name = text(r.name, 200);
    const agrees = (x) => x && (!phone || !x.phone || x.phone === phone);
    let hit = phone ? byPhone.get(phone) : null;
    if (!hit && r.link && agrees(byProfile.get(r.link))) hit = byProfile.get(r.link);
    if (!hit && email && agrees(byEmail.get(email))) hit = byEmail.get(email);
    if (!hit && !phone && !email && name) hit = byName.get(name.toLowerCase());
    if (!hit) {
      // A profile the old app made by itself, with nobody in it.
      if (!name && !phone && !email) return void skipped++;
      if (r.table === "crm_profiles" && !phone && !email && !(num(r.orders) > 0)) return void skipped++;
      hit = { old_ids: [], name: null, phone: null, email: null, notes: [], said_no: false };
      people.push(hit);
    }
    hit.old_ids.push({ table: r.table, id: r.id });
    hit.name ??= name;
    hit.phone ??= phone;
    if (email && !hit.email) {
      // Two people sharing one address: the second keeps it as a note, or
      // the database would join them and lose a phone number.
      if (byEmail.has(email) && byEmail.get(email) !== hit) hit.notes.push(`Email also used by another customer: ${email}`);
      else hit.email = email;
    }
    if (rawPhone && !phone) hit.notes.push(`Number on the older Ascend: ${rawPhone}`);
    if (r.said_no) hit.said_no = true;
    if (phone) byPhone.set(phone, hit);
    if (hit.email) byEmail.set(hit.email, hit);
    if (r.table === "crm_profiles") byProfile.set(r.id, hit);
    else if (r.link) byProfile.set(r.link, hit);
    if (name && !byName.has(name.toLowerCase())) byName.set(name.toLowerCase(), hit);
  };
  for (const c of customers) add({ table: "customers", id: c.id, name: c.full_name, phone: c.phone || c.whatsapp_handle, email: c.email, link: c.crm_profile_id, said_no: c.consent_status === "opted_out" });
  for (const c of profiles) add({ table: "crm_profiles", id: c.id, name: c.customer_name, phone: c.customer_phone, email: c.customer_email, orders: c.total_orders });
  return {
    skipped,
    people: people.map((p) => ({
      old_ids: p.old_ids, name: p.name || p.email || p.phone, phone: p.phone, email: p.email,
      note: [...new Set(p.notes)].join("\n") || null, said_no: p.said_no,
    })),
  };
}

/** Every photo address a plan will ask for. */
export function photosOf(o) {
  const urls = [o.shop?.logo_url, o.shop?.hero_banner_url, o.settings?.logo_url, o.business.booking_logo_url];
  for (const p of o.products) urls.push(p.image_url);
  for (const p of o.shopProducts) urls.push(...(p.image_urls ?? []));
  for (const s of o.services) urls.push(s.thumbnail_url);
  return [...new Set(urls.filter(Boolean))];
}

/**
 * o:   one business's old records.
 * ctx: people (phones here), names (squashed names here), slugs (links taken
 *      here), sharedPhone (another old user has this number), photo(url) =>
 *      new address or null, accept (answers given on the command line).
 * Returns { payload, blocked, notes, summary }. Blocked means it will not move.
 */
export function planBusiness(o, ctx) {
  const blocked = [], notes = [];
  const accept = new Set(ctx.accept ?? []);
  const b = o.business;
  const name = text(b.business_name, 120) ?? "";
  const stop = (key, why) => (accept.has(key) ? notes.push(`${why} Accepted.`) : blocked.push(`${why} To go ahead anyway: --accept=${key}`));

  // A different number given for the owner replaces the old one (--phone=).
  const phone = phoneOf(ctx.phone ?? o.user?.phone);
  if (ctx.phone && phone) notes.push(`The owner signs in with the number given for this move, ending ${phone.slice(-4)}.`);
  if (!phone) blocked.push("The owner's number is missing or not a phone number.");
  if (phone && ctx.sharedPhone) stop("shared-phone", "Another old user has the owner's number.");
  const personHere = Boolean(phone && ctx.people.has(phone));
  if (personHere) stop("person-here", "The owner's number already belongs to someone here. They would own both businesses.");
  if (ctx.names.has(squash(name))) stop("name-here", "A business with this name is already here.");

  let photosLost = 0;
  const photo = (url) => {
    if (!url) return null;
    const to = ctx.photo(url);
    if (!to) photosLost++;
    return to;
  };

  // Products. An old product and its Shop listing become one.
  const listing = new Map(o.shopProducts.map((s) => [s.product_id, s]));
  const countsStock = o.products.some((p) => p.type !== "SERVICE" && num(p.current_stock) > 0);
  const items = [], servicesByName = new Map();
  for (const s of o.services) {
    const price = num(s.price_ghs), minutes = num(s.duration_minutes);
    const ready = s.is_active !== false && price > 0 && minutes >= 5 && minutes <= 480;
    const item = {
      old_ids: [{ table: "booking_services", id: s.id }], kind: "service", name: text(s.service_name, 120) ?? "Service",
      description: text(s.description) ?? text(s.long_description), category: null, sku: null, price: price > 0 ? price : null, cost: null,
      stock: 0, track_stock: false, low_stock: null, photo: photo(s.thumbnail_url), active: ready,
      attributes: { duration_minutes: minutes >= 5 && minutes <= 480 ? minutes : 60, buffer_minutes: 0, booking_model: "fixed_slot", ...(price > 0 ? { price_mode: "fixed" } : {}), deposit_mode: "none", ...(ready ? {} : { draft: true }) },
      shop: null,
    };
    items.push(item);
    servicesByName.set(squash(item.name), item);
  }
  for (const p of o.products) {
    const s = listing.get(p.id);
    const old_ids = [{ table: "user_products", id: p.id }, ...(s ? [{ table: "shop_products", id: s.id }] : [])];
    const price = num(p.unit_price) > 0 ? num(p.unit_price) : null;
    if (p.type === "SERVICE") {
      // The old list had no length for these, and a booking needs one.
      const twin = servicesByName.get(squash(p.name));
      if (twin) { twin.old_ids.push(...old_ids); continue; }
      items.push({
        old_ids, kind: "service", name: text(p.name, 120) ?? "Service", description: text(s?.shop_description), category: text(p.category, 60), sku: text(p.sku, 60),
        price, cost: null, stock: 0, track_stock: false, low_stock: null, photo: photo(s?.image_urls?.[0] ?? p.image_url), active: false,
        attributes: { duration_minutes: 60, buffer_minutes: 0, booking_model: "fixed_slot", ...(price ? { price_mode: "fixed" } : {}), deposit_mode: "none", draft: true }, shop: null,
      });
      continue;
    }
    const pictures = (s?.image_urls?.length ? s.image_urls : [p.image_url]).map(photo).filter(Boolean);
    const shopPrice = num(s?.shop_price_ghs) > 0 ? num(s.shop_price_ghs) : null;
    const stock = Math.max(0, num(p.current_stock) ?? 0);
    items.push({
      old_ids, kind: "product", name: text(p.name, 120) ?? "Product", description: text(s?.shop_description), category: text(p.category, 60), sku: text(p.sku, 60),
      price: price ?? shopPrice, cost: num(p.unit_cost) > 0 ? num(p.unit_cost) : null, stock,
      // A business that never counted stock has zeros everywhere. Counting
      // those would show its whole Shop as sold out.
      track_stock: countsStock && !s?.is_made_to_order && !s?.is_digital,
      low_stock: num(p.low_stock_threshold) > 0 ? num(p.low_stock_threshold) : null, photo: pictures[0] ?? null, active: true, attributes: {},
      shop: s ? { visible: Boolean(o.shop?.is_published && s.is_visible !== false && (price ?? shopPrice)), price: shopPrice && price && shopPrice !== price ? shopPrice : null, media: pictures } : null,
    });
  }
  const seen = new Set(), twice = new Set();
  for (const i of items) { const k = i.kind + squash(i.name); if (seen.has(k)) twice.add(i.name); seen.add(k); }
  if (twice.size) notes.push(`Listed more than once in the old app, both move: ${[...twice].join(", ")}.`);
  const drafts = items.filter((i) => i.attributes.draft).length;
  if (drafts) notes.push(`${drafts} service${drafts === 1 ? "" : "s"} arrive as drafts. The owner sets a price and how long each takes.`);
  if (o.services.length) notes.push("Booking hours are not moved. The owner sets when they are free.");
  if (o.products.length && !countsStock) notes.push("No stock was counted in the old app, so stock is not counted here until the owner starts.");

  const { people, skipped } = mergeCustomers(o.customers, o.profiles);
  if (skipped) notes.push(`${skipped} old customer profiles hold no phone, email or order, and stay behind.`);

  // Links customers already have: /shop/<slug> and /b/<booking slug>.
  const tidy = (s) => (/^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$/.test(String(s ?? "")) ? String(s) : null);
  const wanted = [...new Set([o.shop?.is_published ? tidy(o.shop.slug) : null, tidy(b.booking_slug), tidy(o.shop?.slug)].filter(Boolean))];
  const taken = wanted.filter((s) => ctx.slugs.has(s));
  if (taken.length) stop("new-link", `Link already used here: ${taken.join(", ")}. The business would get a new one and old links would not find it.`);
  const slugs = wanted.filter((s) => !ctx.slugs.has(s));

  // Paid time left.
  const access = [];
  if (o.plan) {
    if (o.plan.paid > 0 || accept.has("gift")) {
      for (const key of PLAN_ACCESS[o.plan.tier] ?? []) access.push({ key, until: o.plan.ends, reason: "Kept from your plan on the older Ascend" });
      if (!PLAN_ACCESS[o.plan.tier]) blocked.push(`Unknown old plan: ${o.plan.tier}.`);
    } else notes.push(`Old ${o.plan.tier} plan runs to ${String(o.plan.ends).slice(0, 10)} with no payment recorded. Left out. To keep it: --accept=gift`);
  }

  if (o.staff) notes.push(`${o.staff} staff to invite again.`);
  if (o.shop && num(o.shop.delivery_fee_ghs) > 0) notes.push(`The old Shop charged GHS ${num(o.shop.delivery_fee_ghs)} for delivery. The owner sets delivery areas and fees here.`);
  const st = o.settings;
  if (st && (st.bank_account_number || st.mobile_money_number)) notes.push("Bank or mobile money details on old invoices are not moved. The owner enters them.");
  const tin = String(st?.tin_number ?? b.tin_number ?? "").trim().toUpperCase();
  const address = text(st?.business_address ?? b.business_address, 200);

  const payload = {
    old_business_id: b.id,
    use_existing_person: personHere,
    owner: { old_id: o.user?.id ?? null, name: text(o.user?.full_name, 120), phone, email: text(o.user?.email, 200) },
    business: { name },
    place: { address: address ?? text(b.gps_address, 100), city: text(b.city, 100), region: text(b.region, 100) },
    sets: [items.some((i) => i.kind === "product") && "pos", o.shop && "shop", items.some((i) => i.kind === "service") && "services"].filter(Boolean),
    slug: slugs[0] ?? null,
    other_slugs: slugs.slice(1),
    items,
    customers: people,
    ...(o.shop ? { shop: { logo_url: photo(o.shop.logo_url), cover_url: photo(o.shop.hero_banner_url), summary: text(o.shop.tagline ?? b.business_bio, 200), delivery_note: text(o.shop.delivery_description, 160) } } : {}),
    branding: {
      address, phone: phoneOf(st?.business_phone ?? b.business_phone) ?? (ctx.phone ? null : phone), email: text(st?.business_email ?? b.business_email, 200),
      website: text(st?.business_website ?? b.website_url, 200), footer: text(st?.invoice_footer_text, 300),
      tin: /^[A-Z0-9-]{4,20}$/.test(tin) ? tin : null, logo_url: photo(st?.logo_url ?? b.booking_logo_url),
    },
    access,
  };
  if (photosLost) notes.push(`${photosLost} photo${photosLost === 1 ? "" : "s"} could not be copied (missing, too large, or kept on another site).`);

  return {
    payload, blocked, notes,
    summary: {
      products: items.filter((i) => i.kind === "product").length, services: items.filter((i) => i.kind === "service").length,
      onShop: items.filter((i) => i.shop?.visible).length, withPhoto: items.filter((i) => i.photo).length,
      stockUnits: items.reduce((n, i) => n + i.stock, 0), customers: people.length,
      oldCustomerRows: o.customers.length + o.profiles.length, access: access.map((a) => a.key), slug: payload.slug,
    },
  };
}

export const planCode = (payload) => createHash("sha256").update(JSON.stringify(payload)).digest("hex").slice(0, 10);

/**
 * CLAS mart: what the old app has that its record here does not. Only ever
 * adds (0232). here: {id, name, items, customers, access}, each as it is now.
 */
export function planAddition(o, here, ctx) {
  const blocked = [], notes = [];
  const same = SAME_AS[squash(here.name)] ?? {};
  const live = new Map(here.items.map((i) => [squash(i.name), i]));
  const listing = new Map(o.shopProducts.map((s) => [s.product_id, s]));
  const tidyName = (v) => (text(v, 120) ?? "").replace(/\s+/g, " ");
  const items = [], made = new Map(), already = [], repeats = [], noPrice = [];
  let photosLost = 0;
  const photo = (url) => { const to = url ? ctx.photo(url) : null; if (url && !to) photosLost++; return to; };
  for (const p of o.products) {
    const name = tidyName(p.name), key = squash(name);
    const twin = same[key];
    if (twin && !live.get(squash(twin))?.active) { blocked.push(`"${name}" was matched to "${twin}", which is not on sale here any more.`); continue; }
    if (twin || live.has(key)) { already.push(`${name} = ${twin ?? live.get(key).name}`); continue; }
    const s = listing.get(p.id);
    const old_ids = [{ table: "user_products", id: p.id }, ...(s ? [{ table: "shop_products", id: s.id }] : [])];
    if (made.has(key)) { made.get(key).old_ids.push(...old_ids); repeats.push(name); continue; }
    const shopPrice = num(s?.shop_price_ghs) > 0 ? num(s.shop_price_ghs) : null;
    const price = num(p.unit_price) > 0 ? num(p.unit_price) : shopPrice;
    if (!price || p.type === "SERVICE") { noPrice.push(name); continue; }
    const media = (s?.image_urls?.length ? s.image_urls : [p.image_url]).map(photo).filter(Boolean);
    const item = {
      old_ids, name, description: text(s?.shop_description), category: text(p.category, 60), sku: text(p.sku, 60), price,
      cost: num(p.unit_cost) > 0 ? num(p.unit_cost) : null,
      // No low-stock mark: with none counted yet, each would show as running
      // out on Home and in the reorder list from the first minute.
      low_stock: null, photo: media[0] ?? null, media, shop_price: shopPrice && shopPrice !== price ? shopPrice : null,
    };
    items.push(item);
    made.set(key, item);
  }

  const phones = new Set(here.customers.map((c) => phoneOf(c.phone_e164)).filter(Boolean));
  const emails = new Set(here.customers.map((c) => String(c.email ?? "").trim().toLowerCase()).filter(Boolean));
  const { people } = mergeCustomers(o.customers, o.profiles);
  const customers = people.filter((c) => c.phone && !phones.has(c.phone)).map((c) => (emails.has(c.email)
    // The database would join them to the person here who has that address.
    ? { ...c, email: null, note: [c.note, `Email also used by another customer: ${c.email}`].filter(Boolean).join("\n") } : c));
  const noPhone = people.filter((c) => !c.phone).length;

  const access = [];
  if (o.plan?.paid > 0) {
    for (const key of PLAN_ACCESS[o.plan.tier] ?? []) {
      const has = here.access.some((e) => e.product_set_key === key && ["active", "grace"].includes(e.status) && (!e.expires_at || new Date(e.expires_at) >= new Date(o.plan.ends)));
      if (!has) access.push({ key, until: o.plan.ends, reason: "Kept from your plan on the older Ascend" });
    }
  }
  const slug = /^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$/.test(o.shop?.slug ?? "") ? o.shop.slug : null;
  const old_link = slug && !ctx.slugs.has(slug) ? slug : null;
  if (slug && !old_link) notes.push(`The old link ${slug} is already used here and is left as it is.`);

  notes.push(`${already.length} old products are already here and are left alone: ${already.join("; ")}.`);
  if (repeats.length) notes.push(`Listed more than once in the old app, added once: ${repeats.join(", ")}.`);
  notes.push("Low-stock marks are not brought over. Set them when the stock is counted.");
  if (noPrice.length) notes.push(`Left out, no price or not a product: ${noPrice.join(", ")}.`);
  if (o.services.length) notes.push(`${o.services.length} old booking services are left out.`);
  if (noPhone) notes.push(`${noPhone} old customers have no phone number and are left out.`);
  if (photosLost) notes.push(`${photosLost} photos could not be copied.`);
  return {
    payload: { old_business_id: o.business.id, business_id: here.id, business_name: here.name, old_link, items, customers, access },
    blocked, notes,
  };
}
