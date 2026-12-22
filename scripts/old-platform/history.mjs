// Round 2: old invoices, receipts, proformas, orders, bookings and expenses,
// brought over as a read-only history (0233). Never documents, payments or
// orders here, so nothing counts as income or as score evidence.
// Run through scripts/move-old-platform.mjs: history-check, history, history-undo.

import { createHash } from "node:crypto";
import { JOIN_ONLY, phoneOf, planCode, squash } from "./plan.mjs";

const PRIVATE = "money-receipts"; // not public: these photos show people's payments
const TABLES = ["invoices", "receipts", "proforma_invoices", "shop_orders", "bookings", "expenses"];

const text = (v, max = 500) => String(v ?? "").trim().slice(0, max) || null;
const money = (v) => (v === null || v === undefined ? null : Math.round(Number(v) * 100) / 100);
const isPdf = (b) => b.toString("latin1", 0, 5) === "%PDF-";
const day = (v) => String(v).slice(0, 10); // Accra is UTC all year
/** Drops what is empty, so a record shows only what the old app held. */
const filled = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined && v !== "" && v !== 0));
const line = (description, quantity, price) => ({ description: text(description) ?? "No description", quantity: Number(quantity) || 0, price: money(price) ?? 0 });

/**
 * o: the six old tables for one business, plus orderItems and services.
 * here: {id, name, customers, people}. people: old customer id -> id here.
 * photo: old payment photo path -> where it goes here, or null.
 */
export function planHistory(o, here, photo = () => null) {
  const notes = [], blocked = [];
  const known = new Set(here.customers.map((c) => c.id));
  const byPhone = new Map(here.customers.filter((c) => c.phone_e164).map((c) => [c.phone_e164, c.id]));
  const byEmail = new Map(here.customers.filter((c) => c.email).map((c) => [c.email.trim().toLowerCase(), c.id]));
  // Never by name alone: two people can share one.
  const customer = (oldId, phone, email) => {
    const moved = here.people.get(oldId);
    return (moved && known.has(moved) ? moved : null) ?? byPhone.get(phone) ?? byEmail.get(String(email ?? "").trim().toLowerCase()) ?? null;
  };
  const who = (r, p) => {
    const raw = text(r[`${p}_phone`], 40), phone = phoneOf(raw) ?? raw, email = text(r[`${p}_email`], 200);
    return { name: text(r[`${p}_name`], 200), phone, email, customer_id: customer(r.customer_id, phone, email) };
  };
  const items = (list) => (list ?? []).map((l) => line(l.description, l.quantity, l.price));

  const records = [];
  const add = (kind, r, rest) => records.push({ kind, old_id: r.id, made: r.created_at, ...rest });
  for (const r of o.invoices) add("invoice", r, {
    number: text(r.invoice_number, 80), on: day(r.created_at), ...who(r, "client"), lines: items(r.line_items), total: money(r.total_amount), state: r.status,
    details: filled({ due: r.due_date && day(r.due_date), period: r.recurring_issue_on && day(r.recurring_issue_on) }),
  });
  for (const r of o.receipts) add("receipt", r, {
    number: text(r.receipt_number, 80), on: day(r.paid_date ?? r.created_at), ...who(r, "client"), lines: items(r.line_items), total: money(r.total_amount), state: "received",
    details: filled({ method: r.payment_method, reference: text(r.transaction_id, 120) }), photo: r.transaction_receipt_url ? photo(r.transaction_receipt_url) : null,
  });
  for (const r of o.proforma_invoices) add("proforma", r, {
    number: text(r.proforma_number, 80), on: day(r.created_at), ...who(r, "client"), lines: items(r.line_items), total: money(r.total_amount), state: r.status,
    details: filled({ valid_until: r.expiry_date && day(r.expiry_date) }),
  });
  for (const r of o.shop_orders) add("order", r, {
    number: text(r.order_number, 80), on: day(r.created_at), ...who(r, "customer"), total: money(r.total_ghs), state: r.status,
    lines: o.orderItems.filter((i) => i.order_id === r.id).map((i) => line(i.product_name, i.quantity, i.unit_price_ghs)),
    details: filled({ payment: r.payment_status, delivery: r.delivery_method, delivery_fee: money(r.delivery_fee_ghs), discount: money(r.discount_ghs), address: text(typeof r.customer_address === "string" ? r.customer_address : null), note: text(r.delivery_notes) }),
  });
  for (const r of o.bookings) add("booking", r, {
    number: null, on: day(r.booking_date), ...who(r, "client"), total: null, state: r.status,
    lines: [{ description: text(o.services.find((s) => s.id === r.service_id)?.name) ?? "Booking", quantity: 1, price: null }],
    details: filled({ time: text(r.booking_time, 5), deposit: money(r.deposit_amount) }),
  });
  for (const r of o.expenses) add("expense", r, {
    number: null, on: day(r.expense_date), name: null, phone: null, email: null, customer_id: null, total: money(r.amount_ghs), state: "recorded",
    lines: [], details: filled({ category: text(r.category, 80), note: text(r.description), paid_from: text(r.payment_source, 40) }),
  });

  // An order, its invoice and its receipt are one piece of business. The
  // earliest names it, so a later record joins without renaming it.
  const at = new Map(records.map((r) => [r.old_id, r])), up = new Map(records.map((r) => [r.old_id, r.old_id]));
  const root = (id) => { while (up.get(id) !== id) id = up.get(id); return id; };
  let broken = 0;
  const join = (a, b) => {
    if (!b) return;
    if (!at.has(b)) { broken++; return; }
    const [x, y] = [root(a), root(b)];
    if (x === y) return;
    const first = at.get(x).made < at.get(y).made || (at.get(x).made === at.get(y).made && x < y);
    first ? up.set(y, x) : up.set(x, y);
  };
  for (const r of o.invoices) join(r.id, r.source_proforma_id);
  for (const r of o.receipts) join(r.id, r.invoice_id);
  for (const r of o.proforma_invoices) join(r.id, r.converted_invoice_id);
  for (const r of [...o.shop_orders, ...o.bookings]) { join(r.id, r.invoice_id); join(r.id, r.receipt_id); }

  // A receipt on an invoice its earlier receipts already cover is the same
  // payment written twice.
  const covered = new Map(), repeats = new Set();
  for (const r of [...o.receipts].filter((x) => x.invoice_id && at.has(x.invoice_id)).sort((a, b) => (a.created_at < b.created_at ? -1 : 1))) {
    const so = covered.get(r.invoice_id) ?? 0;
    if (so > 0 && so >= at.get(r.invoice_id).total - 0.005) repeats.add(r.id);
    else covered.set(r.invoice_id, so + Number(r.total_amount));
  }

  for (const r of records) {
    const sum = money(r.lines.reduce((a, l) => a + l.quantity * (l.price ?? 0), 0));
    if (r.kind !== "expense" && r.total !== null && Math.abs(sum + (r.details.delivery_fee ?? 0) - (r.details.discount ?? 0) - r.total) > 0.01) {
      blocked.push(`${r.kind} ${r.number}: its lines add up to ${sum}, not ${r.total}.`);
    }
  }
  const out = records.map(({ made: _made, ...r }) => ({ ...r, photo: r.photo ?? null, deal: root(r.old_id), repeat: repeats.has(r.old_id) }))
    .sort((a, b) => (a.kind + a.old_id < b.kind + b.old_id ? -1 : 1));

  const total = (l) => money(l.reduce((a, r) => a + (r.total ?? 0), 0));
  const kind = (k) => out.filter((r) => r.kind === k);
  const unpaid = kind("invoice").filter((r) => r.state === "pending" && r.total > 0);
  const people = out.filter((r) => r.kind !== "expense");
  if (broken) notes.push(`${broken} links to records that no longer exist in the old app are left out.`);
  const odd = people.filter((r) => r.phone && !phoneOf(r.phone)).length;
  if (odd) notes.push(`${odd} have a phone number that is not complete. Kept as written.`);
  return {
    payload: { old_business_id: o.business.id, business_id: here.id, business_name: here.name, records: out },
    blocked, notes,
    summary: {
      records: out.length, ...Object.fromEntries(["invoice", "receipt", "proforma", "order", "booking", "expense"].map((k) => [k, kind(k).length])),
      received: total(kind("receipt").filter((r) => !r.repeat)), repeats: repeats.size, repeated: total(out.filter((r) => r.repeat)),
      unpaid: unpaid.length, unpaidTotal: total(unpaid), noAmount: kind("invoice").filter((r) => r.state === "pending" && !(r.total > 0)).length,
      known: people.filter((r) => r.customer_id).length, people: people.length, photos: out.filter((r) => r.photo).length,
    },
  };
}

export async function runHistory({ command, args, old, here, log, saveReport, shrink, pictureType }) {
  const only = args.only ? squash(args.only) : null;
  if (command !== "history-check" && !only) throw new Error('Name one business: --only="Sheabutter Boss"');
  if (command !== "history-check" && !args.by) throw new Error('Say who approved it: --by="Collins"');
  const businesses = await old.all("businesses");
  const chosen = businesses.filter((b) => !only || squash(b.business_name) === only);
  if (only && chosen.length !== 1) throw new Error(`Expected one old business with that name, found ${chosen.length}.`);

  if (command === "history-undo") {
    const done = await here.rpc("undo_old_records", { old_business_id: chosen[0].id, reason: args.reason ?? "", requested_by: args.by });
    await here.removePhotos(`old/${done.business_id}`, PRIVATE);
    log(`${done.removed} old records of ${chosen[0].business_name.trim()} are taken out again.`);
    return { undone: done };
  }

  const [moved, added, hereBiz] = await Promise.all([
    here.all("old_platform_import", "id, old_business_id, business_id, status"), here.all("old_platform_addition", "id, old_business_id, business_id, status, made"), here.all("business", "id, name"),
  ]);
  const lookAt = async (b) => {
    const title = b.business_name.trim();
    const home = [...moved, ...added].find((m) => m.old_business_id === b.id && m.status === "saved");
    if (!home) { if (only) throw new Error(`${title} has not been moved, so its history has nowhere to go.`); return null; }
    const business = hereBiz.find((x) => x.id === home.business_id);
    const [invoices, receipts, proforma_invoices, shop_orders, bookings, expenses, services] = await Promise.all([...TABLES, "booking_services"].map((t) => old.all(t, b.id)));
    if (!invoices.length && !receipts.length && !proforma_invoices.length && !shop_orders.length && !bookings.length && !expenses.length) return { title, state: "empty" };
    const [orderItems, customers, map] = await Promise.all([
      shop_orders.length ? old.within("shop_order_items", "order_id", shop_orders.map((s) => s.id)) : [],
      here.all("customer", "id, phone_e164, email", "id", home.business_id),
      JOIN_ONLY.includes(squash(title)) ? [] : here.within("old_platform_map", "import_id", [home.id], "old_id, new_id, new_table", "old_id"),
    ]);
    const people = new Map(map.filter((m) => m.new_table === "customer").map((m) => [m.old_id, m.new_id]));
    for (const c of home.made?.customers ?? []) for (const from of c.old_ids ?? []) people.set(from.id, c.id);

    const files = new Map();
    let lost = 0;
    for (const at of receipts.map((r) => r.transaction_receipt_url).filter(Boolean)) {
      // The old app put the bucket's name inside the path too. Some are PDFs,
      // which are kept as they are.
      const bytes = await old.file("transaction-receipts", at).then((f) => (isPdf(f) ? f : shrink(f))).catch((e) => { if (/not installed/.test(e.message)) throw e; return null; });
      const type = bytes && (isPdf(bytes) ? ["pdf", "application/pdf"] : pictureType(bytes));
      if (!type) { lost++; continue; }
      files.set(at, { to: `old/${home.business_id}/${createHash("sha256").update(bytes).digest("hex").slice(0, 20)}.${type[0]}`, bytes, mime: type[1] });
    }
    const plan = planHistory({ business: b, invoices, receipts, proforma_invoices, shop_orders, bookings, expenses, orderItems, services }, { id: business.id, name: business.name, customers, people }, (at) => files.get(at)?.to ?? null);
    if (lost) plan.notes.push(`${lost} payment photos could not be read.`);
    return { title, state: plan.blocked.length ? "blocked" : "ready", code: planCode(plan.payload), files, ...plan };
  };
  // Four businesses at a time: quick, without leaning on either project.
  const results = [];
  for (let i = 0; i < chosen.length; i += 4) results.push(...(await Promise.all(chosen.slice(i, i + 4).map(lookAt))).filter(Boolean));

  if (command === "history-check") {
    const page = historyReport(results);
    log(page);
    saveReport?.(page);
    return { results };
  }
  const r = results[0];
  if (r.state !== "ready") throw new Error(`${r.title}: ${r.state === "empty" ? "nothing to bring over." : r.blocked.join(" ")}`);
  if (args.plan !== r.code) throw new Error(`The plan for ${r.title} is ${r.code}, not ${args.plan ?? "given"}. Something changed since the dry run, or the code is wrong. Look at a new dry run first.`);
  for (const f of r.files.values()) await here.putPhoto(f.to, f.bytes, f.mime, PRIVATE);
  const saved = await here.rpc("import_old_records", { ...r.payload, plan_code: r.code, requested_by: args.by });
  log(`${r.title}: ${saved.new} old records brought over, ${saved.changed} updated.`);
  return { results, saved };
}

function historyReport(results) {
  const ghs = (n) => `GHS ${n.toLocaleString("en-GB", { minimumFractionDigits: 2 })}`;
  const out = ["# Old records, dry run", "", "Nothing was written to either project.", ""];
  for (const r of results) {
    out.push(`## ${r.title}: ${{ ready: "ready", blocked: "needs an answer first", empty: "no old records" }[r.state]}`, "");
    if (r.summary) {
      const s = r.summary;
      out.push(`- ${s.records} records: ${s.invoice} invoices, ${s.receipt} receipts, ${s.proforma} proformas, ${s.order} orders, ${s.booking} bookings, ${s.expense} expenses`);
      out.push(`- Received on receipts: ${ghs(s.received)}${s.repeats ? `. ${s.repeats} repeated receipts left out of that (${ghs(s.repeated)})` : ""}`);
      out.push(`- Unpaid invoices for the owner to answer: ${s.unpaid} (${ghs(s.unpaidTotal)})${s.noAmount ? `. ${s.noAmount} more have no amount` : ""}`);
      out.push(`- ${s.known} of ${s.people} are linked to a customer here. ${s.photos} payment photos`);
    }
    for (const b of r.blocked ?? []) out.push(`- **Stopped:** ${b}`);
    for (const n of r.notes ?? []) out.push(`- ${n}`);
    if (r.state === "ready") out.push(`- Plan code: \`${r.code}\``);
    out.push("");
  }
  return out.join("\n");
}
