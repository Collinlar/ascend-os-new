import "server-only";

// My Package (Package Builder, Phase 3): each business solution a business
// paid for, read from what 0186 recorded when it was paid (package_line),
// with every part's real state: on until a date, waiting for the setup,
// units left, Ascend's work to do or done. Nothing here is worked out from
// the quote alone; a part is "on" only when its pass or pack exists.

import { supabaseServer } from "@/lib/supabase";

export type PartTone = "ok" | "warn" | "info" | "mute" | "teal";

export interface PackagePartView {
  label: string;
  kind: "pass" | "pack" | "work";
  /** The status line the owner reads. */
  line: string;
  chip: string;
  tone: PartTone;
  productSetKey: string | null;
  /** On today: a pass in force, or a pack with units left. */
  on: boolean;
  capability: string | null;
  amount: number;
}

export interface BusinessPackage {
  orderId: string;
  orderReference: string;
  name: string;
  amount: number;
  paidAt: string | null;
  refunded: boolean;
  quote: {
    reference: string;
    lines: Array<{ label: string; amount: number; detail: string | null }>;
    terms: string[];
    included: string[];
    excluded: string[];
    ownerProvides: string[];
    estimate: string;
  } | null;
  request: { id: string; sku: string; reference: string; wants: string[]; readyAt: string | null; deliveredAt: string | null } | null;
  /** Ascend is still doing the work, or the owner has not accepted it. */
  settingUp: boolean;
  parts: PackagePartView[];
  /** Product sets this package has on today, and its packs, so they are not listed twice. */
  setsOn: string[];
  packIds: string[];
}

const DAY = 864e5;
const dayLabel = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: "Africa/Accra", day: "numeric", month: "short", year: "numeric" });

const UNIT: Record<string, string> = {
  smart_setup: "products from photos",
  whatsapp_sends: "WhatsApp messages",
  sms_sends: "SMS messages",
  report_run: "advanced reports",
  review_run: "Business Decision Reviews",
  bulk_setup: "products to set up",
  win_back_sends: "Customer Return messages",
};

/** Every package this business paid for, newest first. Empty before 0186. */
export async function loadPackages(businessId: string, orderId?: string): Promise<BusinessPackage[]> {
  const db = supabaseServer();
  let q = db
    .from("package_line")
    .select("order_id, quote_id, line_no, kind, label, product_set_key, capability, units, amount, status, start_by, started_at, entitlement_id, usage_pack_id")
    .eq("business_id", businessId)
    .order("line_no")
    .limit(400);
  if (orderId) q = q.eq("order_id", orderId);
  const { data: lines, error } = await q;
  if (error || !lines || lines.length === 0) return [];
  const rows = lines as Array<Record<string, unknown>>;
  const orderIds = Array.from(new Set(rows.map((l) => l.order_id as string)));
  const quoteIds = Array.from(new Set(rows.map((l) => l.quote_id as string)));
  const entIds = rows.map((l) => l.entitlement_id as string | null).filter((x): x is string => !!x);
  const packIds = rows.map((l) => l.usage_pack_id as string | null).filter((x): x is string => !!x);

  const [orders, quotes, ents, packs, used] = await Promise.all([
    db.from("ascend_order").select("id, reference, amount, status, recorded_at, refunded_at, delivered_at").in("id", orderIds).eq("business_id", businessId),
    db.from("ascend_quote").select("id, reference, description, lines, terms, scope, setup_request_id").in("id", quoteIds),
    entIds.length ? db.from("entitlement").select("id, status, expires_at").in("id", entIds) : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
    packIds.length ? db.from("usage_pack").select("id, units, expires_at").in("id", packIds) : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
    packIds.length ? db.from("usage_entry").select("pack_id, units").in("pack_id", packIds) : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
  ]);
  const quoteById = new Map(((quotes.data ?? []) as Array<Record<string, unknown>>).map((x) => [x.id as string, x]));
  const reqIds = Array.from(quoteById.values()).map((x) => x.setup_request_id as string | null).filter((x): x is string => !!x);
  const { data: reqs } = reqIds.length
    ? await db.from("setup_request").select("id, sku, reference, wants, ready_at, delivered_at").in("id", reqIds).eq("business_id", businessId)
    : { data: [] as Array<Record<string, unknown>> };
  const reqById = new Map(((reqs ?? []) as Array<Record<string, unknown>>).map((x) => [x.id as string, x]));
  const entById = new Map(((ents.data ?? []) as Array<Record<string, unknown>>).map((x) => [x.id as string, x]));
  const packById = new Map(((packs.data ?? []) as Array<Record<string, unknown>>).map((x) => [x.id as string, x]));
  const usedBy = new Map<string, number>();
  for (const u of (used.data ?? []) as Array<{ pack_id: string; units: number }>) usedBy.set(u.pack_id, (usedBy.get(u.pack_id) ?? 0) + Number(u.units));

  const now = Date.now();
  const out: BusinessPackage[] = [];
  for (const o of ((orders.data ?? []) as Array<Record<string, unknown>>).filter((x) => x.status === "paid")) {
    const mine = rows.filter((l) => l.order_id === o.id);
    const qr = quoteById.get(mine[0].quote_id as string) ?? null;
    const rq = qr?.setup_request_id ? reqById.get(qr.setup_request_id as string) ?? null : null;
    const parts: PackagePartView[] = [];
    const setsOn: string[] = [];
    const packsOn: string[] = [];
    for (const l of mine) {
      const kind = l.kind as PackagePartView["kind"];
      const base = { label: l.label as string, kind, productSetKey: (l.product_set_key as string) ?? null, capability: (l.capability as string) ?? null, amount: Number(l.amount ?? 0) };
      if (kind === "work") {
        const done = l.status === "done";
        parts.push({ ...base, on: false, line: done ? `Done${rq?.delivered_at ? `, you accepted it on ${dayLabel(rq.delivered_at as string)}` : ""}` : rq?.ready_at ? "Ready for you to check and accept" : "Ascend is doing this", chip: done ? "Done" : rq?.ready_at ? "Ready to check" : "In progress", tone: done ? "ok" : rq?.ready_at ? "warn" : "info" });
      } else if (kind === "pass") {
        if (l.status === "waiting") {
          parts.push({ ...base, on: false, line: `Starts the day you accept the setup, or on ${dayLabel(l.start_by as string)} at the latest`, chip: "Starts with your setup", tone: "info" });
        } else if (l.status === "cancelled") {
          parts.push({ ...base, on: false, line: "Cancelled with the refund. It never started.", chip: "Cancelled", tone: "mute" });
        } else {
          const e = entById.get(l.entitlement_id as string);
          const until = (e?.expires_at as string) ?? null;
          const live = !!e && (e.status === "active" || e.status === "grace") && (!until || new Date(until).getTime() > now);
          if (live && base.productSetKey) setsOn.push(base.productSetKey);
          const left = until ? Math.max(0, Math.ceil((new Date(until).getTime() - now) / DAY)) : null;
          parts.push({
            ...base,
            on: live,
            line: live ? (until ? `On until ${dayLabel(until)}` : "On, no end date") : until ? `Ended on ${dayLabel(until)}. Your records stay yours.` : "Ended. Your records stay yours.",
            chip: live ? (left !== null && left <= 7 ? `${left} day${left === 1 ? "" : "s"} left` : "On") : "Ended",
            tone: live ? (left !== null && left <= 7 ? "warn" : "ok") : "mute",
          });
        }
      } else {
        const p = packById.get(l.usage_pack_id as string);
        const units = Number(p?.units ?? l.units ?? 0);
        const left = Math.max(0, units + (usedBy.get(l.usage_pack_id as string) ?? 0));
        const until = (p?.expires_at as string) ?? null;
        const ended = !!until && new Date(until).getTime() <= now;
        const live = !!p && left > 0 && !ended;
        if (live) packsOn.push(l.usage_pack_id as string);
        const unit = UNIT[base.capability ?? ""] ?? "units";
        parts.push({
          ...base,
          on: live,
          line: ended ? `Ended on ${dayLabel(until as string)}` : left === 0 ? `All ${units.toLocaleString("en-GB")} ${unit} used` : `${left.toLocaleString("en-GB")} of ${units.toLocaleString("en-GB")} ${unit} left${until ? `, until ${dayLabel(until)}` : ""}`,
          chip: ended ? "Ended" : left === 0 ? "Used up" : left / Math.max(1, units) <= 0.1 ? "Running low" : "On",
          tone: ended || left === 0 ? "mute" : left / Math.max(1, units) <= 0.1 ? "warn" : "ok",
        });
      }
    }
    const scope = (qr?.scope ?? null) as Record<string, unknown> | null;
    const list = (x: unknown) => (Array.isArray(x) ? x.map(String) : []);
    out.push({
      orderId: o.id as string,
      orderReference: o.reference as string,
      name: (qr?.description as string) ?? "Your business solution",
      amount: Number(o.amount),
      paidAt: (o.recorded_at as string) ?? null,
      refunded: !!o.refunded_at,
      quote: qr
        ? {
            reference: qr.reference as string,
            lines: (Array.isArray(qr.lines) ? (qr.lines as Array<Record<string, unknown>>) : []).map((x) => ({ label: String(x.label ?? ""), amount: Number(x.amount ?? 0), detail: (x.detail as string) ?? null })),
            terms: (qr.terms as string[]) ?? [],
            included: list(scope?.included),
            excluded: list(scope?.excluded),
            ownerProvides: list(scope?.owner_provides),
            estimate: String(scope?.estimate ?? ""),
          }
        : null,
      request: rq ? { id: rq.id as string, sku: rq.sku as string, reference: rq.reference as string, wants: (rq.wants as string[]) ?? [], readyAt: (rq.ready_at as string) ?? null, deliveredAt: (rq.delivered_at as string) ?? null } : null,
      settingUp: !o.refunded_at && parts.some((p) => (p.kind === "work" && p.chip !== "Done") || p.chip === "Starts with your setup"),
      parts,
      setsOn,
      packIds: packsOn,
    });
  }
  return out.sort((a, b) => (b.paidAt ?? "").localeCompare(a.paidAt ?? ""));
}

/** The one-line summary My Services shows for a package. */
export function packageSummary(p: BusinessPackage): { line: string; chip: string; tone: PartTone } {
  const on = p.parts.filter((x) => x.on).length;
  const waiting = p.parts.filter((x) => x.chip === "Starts with your setup").length;
  const ready = p.parts.some((x) => x.chip === "Ready to check");
  if (p.refunded) return { line: `Refunded. ${on} part${on === 1 ? "" : "s"} still on.`, chip: "Refunded", tone: "mute" };
  if (ready) return { line: "Ascend has finished the setup. Check it and accept it to start the rest.", chip: "Ready to check", tone: "warn" };
  if (p.settingUp) return { line: `Setup in progress. ${on} part${on === 1 ? "" : "s"} on${waiting ? `, ${waiting} start${waiting === 1 ? "s" : ""} when you accept the setup` : ""}.`, chip: "Being set up", tone: "info" };
  if (on === 0) return { line: "Every part has ended. Your records stay yours.", chip: "Ended", tone: "mute" };
  return { line: `${on} part${on === 1 ? "" : "s"} on.`, chip: "Active", tone: "ok" };
}
