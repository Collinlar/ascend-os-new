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
  /** The places a pass covers when not the whole business (0193), e.g. "Osu". */
  where: string | null;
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
  /** When it was added to the package after the first payment (0188). */
  addedAt: string | null;
  /** Money back on this part, in words (0189). */
  refund: string | null;
  /** Steps of work, as Ascend ticks them (0191). */
  steps: Array<{ name: string; done: boolean }>;
}

/** A part refund, for what was agreed (0189). */
export interface PartRefundView {
  label: string;
  amount: number;
  at: string;
  how: string;
  reason: string;
}

/** An addition the owner has not paid yet (0188). */
export interface PendingAddition {
  id: string;
  reference: string;
  title: string;
  lines: Array<{ label: string; amount: number; detail: string | null }>;
  amount: number;
  heldUntil: string;
  terms: string[];
  scope: { included: string[]; excluded: string[]; ownerProvides: string[]; estimate: string };
  note: string | null;
  /** Accepted, money not arrived yet: the order to pay, by transfer or online. */
  paying: boolean;
  order: { id: string; reference: string; onlineStatus: string | null } | null;
}

export interface BusinessPackage {
  orderId: string;
  /** The places its reports cover, when not the whole business (0193). */
  places: string[] | null;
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
  /** Paid additions, each with its own receipt (0188). */
  additions: Array<{ orderId: string; orderReference: string; title: string; amount: number; paidAt: string | null }>;
  refunds: PartRefundView[];
  /** What the work is waiting for from the owner, oldest first (0191). */
  waiting: Array<{ says: string; since: string; part: string | null }>;
  pending: PendingAddition[];
}

const DAY = 864e5;
const ghsWords = (n: number) => `GHS ${n.toLocaleString("en-GB", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;
const dayLabel = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: "Africa/Accra", day: "numeric", month: "short", year: "numeric" });

export const UNIT: Record<string, string> = {
  smart_setup: "products from photos",
  whatsapp_sends: "WhatsApp messages",
  sms_sends: "SMS messages",
  report_run: "advanced reports",
  review_run: "Business Decision Reviews",
  bulk_setup: "products to set up",
  win_back_sends: "Customer Return messages",
  barcode_codes: "barcodes made by Ascend",
};

/** Every package this business paid for, newest first. Empty before 0186. */
export async function loadPackages(businessId: string, orderId?: string): Promise<BusinessPackage[]> {
  const db = supabaseServer();
  const COLS = "id, order_id, quote_id, line_no, kind, label, product_set_key, capability, units, amount, status, start_by, started_at, entitlement_id, usage_pack_id, created_at";
  const read = (withPackage: boolean) => {
    let q = db
      .from("package_line")
      .select(withPackage ? `${COLS}, package_order_id` : COLS)
      .eq("business_id", businessId)
      .order("created_at")
      .order("line_no")
      .limit(400);
    if (orderId) q = withPackage ? q.or(`order_id.eq.${orderId},package_order_id.eq.${orderId}`) : q.eq("order_id", orderId);
    return q;
  };
  // package_order_id arrives with 0188; before it, each order is its own package.
  let res = await read(true);
  if (res.error) res = await read(false);
  const { data: lines, error } = res;
  if (error || !lines || lines.length === 0) return [];
  const rows = lines as unknown as Array<Record<string, unknown>>;
  const groupOf = (l: Record<string, unknown>) => ((l.package_order_id as string) ?? (l.order_id as string));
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
  // The places each pass covers, from its quote line (0193); none means the whole business.
  const placeIdsOf = (l: Record<string, unknown>): string[] => {
    const ls = quoteById.get(l.quote_id as string)?.lines;
    const line = Array.isArray(ls) ? (ls[Number(l.line_no) - 1] as Record<string, unknown> | undefined) : undefined;
    return Array.isArray(line?.places) ? (line!.places as unknown[]).filter((x): x is string => typeof x === "string") : [];
  };
  const allPlaceIds = Array.from(new Set(rows.flatMap(placeIdsOf)));
  const { data: placeRows } = allPlaceIds.length
    ? await db.from("location").select("id, name").eq("business_id", businessId).in("id", allPlaceIds).order("created_at")
    : { data: [] as Array<{ id: string; name: string }> };
  const placeName = new Map(((placeRows ?? []) as Array<{ id: string; name: string }>).map((p) => [p.id, p.name]));
  const whereOf = (l: Record<string, unknown>) => {
    const names = placeIdsOf(l).map((id) => placeName.get(id) ?? "one of your places");
    return names.length ? names.join(" and ") : null;
  };
  const reqIds = Array.from(quoteById.values()).map((x) => x.setup_request_id as string | null).filter((x): x is string => !!x);
  const { data: reqs } = reqIds.length
    ? await db.from("setup_request").select("id, sku, reference, wants, ready_at, delivered_at").in("id", reqIds).eq("business_id", businessId)
    : { data: [] as Array<Record<string, unknown>> };
  const reqById = new Map(((reqs ?? []) as Array<Record<string, unknown>>).map((x) => [x.id as string, x]));
  const entById = new Map(((ents.data ?? []) as Array<Record<string, unknown>>).map((x) => [x.id as string, x]));
  const packById = new Map(((packs.data ?? []) as Array<Record<string, unknown>>).map((x) => [x.id as string, x]));
  const usedBy = new Map<string, number>();
  for (const u of (used.data ?? []) as Array<{ pack_id: string; units: number }>) usedBy.set(u.pack_id, (usedBy.get(u.pack_id) ?? 0) + Number(u.units));

  const orderById = new Map(((orders.data ?? []) as Array<Record<string, unknown>>).map((x) => [x.id as string, x]));
  // Part refunds arrive with 0189; before it there are none.
  const { data: refundRows } = await db
    .from("package_line_refund")
    .select("line_id, amount, way, reference, reason, ended_part, cancelled_part, created_at")
    .eq("business_id", businessId)
    .in("line_id", rows.map((l) => l.id as string))
    .order("created_at")
    .then((r) => (r.error ? { data: [] as Array<Record<string, unknown>> } : r));
  // Steps and blockers arrive with 0191; before it there are none.
  const [stepRes, blockRes] = await Promise.all([
    db.from("package_milestone").select("line_id, position, name, done_at").eq("business_id", businessId).in("line_id", rows.map((l) => l.id as string)).order("position").then((r) => (r.error ? { data: [] as Array<Record<string, unknown>> } : r)),
    db.from("package_blocker").select("package_order_id, line_id, says, started_at").eq("business_id", businessId).is("cleared_at", null).order("started_at").then((r) => (r.error ? { data: [] as Array<Record<string, unknown>> } : r)),
  ]);
  const stepsOf = (id: string) => ((stepRes.data ?? []) as Array<Record<string, unknown>>).filter((m) => m.line_id === id).map((m) => ({ name: m.name as string, done: !!m.done_at }));
  const refundsOf = (id: string) => ((refundRows ?? []) as Array<Record<string, unknown>>).filter((x) => x.line_id === id);
  const HOW: Record<string, string> = { balance: "to your Ascend Balance", momo: "by MoMo", bank_transfer: "by bank transfer", card: "to your card" };
  const SENT: Record<string, string> = { balance: "Back to your Ascend Balance", momo: "Sent back by MoMo", bank_transfer: "Sent back by bank transfer", card: "Back to your card" };
  const refundWords = (id: string) => {
    const rs = refundsOf(id);
    if (!rs.length) return null;
    return rs.map((x) => `${ghsWords(Number(x.amount))} back ${HOW[x.way as string] ?? ""} on ${dayLabel(x.created_at as string)}`).join(". ");
  };
  const groups = Array.from(new Set(rows.map(groupOf)));

  // Additions not paid yet: sent and held, or accepted and waiting for the money.
  const { data: open } = await db
    .from("ascend_quote")
    .select("id, reference, description, lines, amount, held_until, terms, scope, status, order_id, change_of_order_id")
    .eq("business_id", businessId)
    .in("change_of_order_id", groups)
    .in("status", ["open", "accepted"])
    .order("created_at", { ascending: false })
    .limit(50)
    .then((r) => (r.error ? { data: [] as Array<Record<string, unknown>> } : r));
  const openRows = (open ?? []) as Array<Record<string, unknown>>;
  const waitingIds = openRows.filter((x) => x.status === "accepted" && x.order_id).map((x) => x.order_id as string);
  const { data: waitingOrders } = waitingIds.length
    ? await db.from("ascend_order").select("id, status, reference, online_status").in("id", waitingIds)
    : { data: [] as Array<Record<string, unknown>> };
  const waitingById = new Map(((waitingOrders ?? []) as Array<{ id: string; status: string; reference: string; online_status: string | null }>).filter((x) => x.status === "waiting").map((x) => [x.id, x]));
  const list = (x: unknown) => (Array.isArray(x) ? x.map(String) : []);
  const linesOf = (v: unknown) => (Array.isArray(v) ? (v as Array<Record<string, unknown>>) : []).map((x) => ({ label: String(x.label ?? ""), amount: Number(x.amount ?? 0), detail: (x.detail as string) ?? null }));

  const now = Date.now();
  const out: BusinessPackage[] = [];
  for (const g of groups) {
    const o = orderById.get(g);
    if (!o || o.status !== "paid") continue;
    const mine = rows.filter((l) => groupOf(l) === g);
    const own = mine.find((l) => l.order_id === g) ?? mine[0];
    const qr = quoteById.get(own.quote_id as string) ?? null;
    const rq = qr?.setup_request_id ? reqById.get(qr.setup_request_id as string) ?? null : null;
    const addedAt = (l: Record<string, unknown>) => (l.order_id === g ? null : ((orderById.get(l.order_id as string)?.recorded_at as string) ?? (l.created_at as string)));
    const parts: PackagePartView[] = [];
    const setsOn: string[] = [];
    const packsOn: string[] = [];
    for (const l of mine) {
      const kind = l.kind as PackagePartView["kind"];
      const base = { label: l.label as string, where: whereOf(l), kind, productSetKey: (l.product_set_key as string) ?? null, capability: (l.capability as string) ?? null, amount: Number(l.amount ?? 0), addedAt: addedAt(l), refund: refundWords(l.id as string), steps: stepsOf(l.id as string) };
      if (kind === "work" && l.status === "cancelled") {
        parts.push({ ...base, on: false, line: "Cancelled with a refund. Ascend will not do this part.", chip: "Cancelled", tone: "mute" });
      } else if (kind === "work") {
        const done = l.status === "done";
        // Work added after the setup was accepted is Ascend's to finish, not the setup's.
        const wrq = rq && !(base.addedAt && rq.delivered_at) ? rq : null;
        parts.push({ ...base, on: false, line: done ? `Done${wrq?.delivered_at ? `, you accepted it on ${dayLabel(wrq.delivered_at as string)}` : ""}` : wrq?.ready_at ? "Ready for you to check and accept" : "Ascend is doing this", chip: done ? "Done" : wrq?.ready_at ? "Ready to check" : "In progress", tone: done ? "ok" : wrq?.ready_at ? "warn" : "info" });
      } else if (kind === "pass") {
        if (l.status === "waiting") {
          parts.push({ ...base, on: false, line: `Starts the day you accept the setup, or on ${dayLabel(l.start_by as string)} at the latest`, chip: "Starts with your setup", tone: "info" });
        } else if (l.status === "cancelled" && !l.entitlement_id) {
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
    const refunds: PartRefundView[] = mine.flatMap((l) =>
      refundsOf(l.id as string).map((x) => ({ label: l.label as string, amount: Number(x.amount), at: x.created_at as string, how: SENT[x.way as string] ?? "Refunded", reason: (x.reason as string) ?? "" })),
    );
    const additions = Array.from(new Set(mine.filter((l) => l.order_id !== g).map((l) => l.order_id as string))).map((id) => {
      const ao = orderById.get(id);
      const aq = quoteById.get(mine.find((l) => l.order_id === id)?.quote_id as string);
      return { orderId: id, orderReference: (ao?.reference as string) ?? "", title: (aq?.description as string) ?? "An addition", amount: Number(ao?.amount ?? 0), paidAt: (ao?.recorded_at as string) ?? null };
    });
    const pending: PendingAddition[] = openRows
      .filter((x) => x.change_of_order_id === g)
      .filter((x) => (x.status === "open" ? new Date(x.held_until as string).getTime() > now : waitingById.has(x.order_id as string)))
      .map((x) => {
        const sc = (x.scope ?? {}) as Record<string, unknown>;
        return {
          id: x.id as string,
          reference: x.reference as string,
          title: x.description as string,
          lines: linesOf(x.lines),
          amount: Number(x.amount),
          heldUntil: x.held_until as string,
          terms: (x.terms as string[]) ?? [],
          scope: { included: list(sc.included), excluded: list(sc.excluded), ownerProvides: list(sc.owner_provides), estimate: String(sc.estimate ?? "") },
          note: (sc.note as string) ?? null,
          paying: x.status === "accepted",
          order: (() => {
            const w = waitingById.get(x.order_id as string);
            return w ? { id: w.id, reference: w.reference, onlineStatus: w.online_status } : null;
          })(),
        };
      });
    const placeList = Array.from(new Set(mine.flatMap(placeIdsOf))).map((id) => placeName.get(id) ?? "one of your places");
    out.push({
      orderId: o.id as string,
      places: placeList.length ? placeList : null,
      orderReference: o.reference as string,
      name: (qr?.description as string) ?? "Your business solution",
      amount: Number(o.amount),
      paidAt: (o.recorded_at as string) ?? null,
      refunded: !!o.refunded_at,
      quote: qr
        ? {
            reference: qr.reference as string,
            lines: linesOf(qr.lines),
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
      additions,
      refunds,
      waiting: ((blockRes.data ?? []) as Array<Record<string, unknown>>)
        .filter((b) => b.package_order_id === g)
        .map((b) => ({ says: b.says as string, since: b.started_at as string, part: b.line_id ? ((mine.find((l) => l.id === b.line_id)?.label as string) ?? null) : null })),
      pending,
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
  if (p.waiting.length) return { line: `Ascend is waiting for ${p.waiting.length === 1 ? "one thing" : `${p.waiting.length} things`} from you.`, chip: "Waiting for you", tone: "warn" };
  if (p.pending.some((x) => !x.paying)) return { line: "Ascend sent an addition to your package. Check it, and pay when you are ready.", chip: "Addition waiting", tone: "warn" };
  if (p.settingUp) return { line: `Setup in progress. ${on} part${on === 1 ? "" : "s"} on${waiting ? `, ${waiting} start${waiting === 1 ? "s" : ""} when you accept the setup` : ""}.`, chip: "Being set up", tone: "info" };
  if (on === 0) return { line: "Every part has ended. Your records stay yours.", chip: "Ended", tone: "mute" };
  return { line: `${on} part${on === 1 ? "" : "s"} on.`, chip: "Active", tone: "ok" };
}
