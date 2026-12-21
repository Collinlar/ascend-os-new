// The owner's activity log (Business Web canvas, screen 16): who approved a
// refund or a discount, changed a role, added a till, shared the records or
// closed the books, in plain words. Read from audit_log, which the app has
// written since phase 1 but only Ascend's own admin screen could read.
//
// Only the sensitive actions are shown, each with its own sentence. System
// entries (failed reminders, order status steps, sync repairs) stay out: an
// owner reads this to see what people did, not what the machines did.

import "server-only";

import { supabaseServer } from "@/lib/supabase";
import { formatGHS } from "@/lib/money";

export interface ActivityRow {
  id: string;
  at: string;
  who: string;
  what: string;
  /** Who acted, as far as the record says (spec v1.0, 13). A business user;
   *  someone from Ascend working under the owner's approval; or nobody on
   *  record, which older entries often are. Never filled in by guessing. */
  actor: "member" | "ascend_operator" | "not_recorded";
}

const ROLE: Record<string, string> = {
  owner: "Owner",
  manager: "Manager",
  cashier: "Cashier",
  accountant: "Accountant",
  staff: "Staff",
};
const role = (k: unknown) => (typeof k === "string" ? ROLE[k] ?? k.replace(/_/g, " ") : "a role");

const SET: Record<string, string> = {
  pos: "Ascend POS",
  shop: "Ascend Shop",
  services: "Ascend Services",
  documents: "Ascend Documents",
  office: "Ascend Office",
};

const money = (v: unknown) => (typeof v === "number" || (typeof v === "string" && v !== "") ? formatGHS(Number(v)) : null);

// The actions read from the database. Kept to the sensitive ones so the
// query does not page through thousands of order steps to find twenty rows.
const ACTIONS = [
  "business.created",
  "units.given",
  "package.assigned",
  "order.part_paid",
  "approval.approved",
  "approval.rejected",
  "refund.requested",
  "pos.refund.paid_from_drawer",
  "staff.role.changed",
  "team.member.added",
  "team.member.removed",
  "staff_pin.set",
  "device.registered",
  "device.revoked",
  "report_share.granted",
  "report_share.revoked",
  "delegation.granted",
  "delegation.revoked",
  "financial_period.closed",
  "financial_period.reopened",
  "entitlement.enabled",
  "entitlement.disabled",
  "inventory.count.submitted",
  "inventory.transfer.sent",
];

// High-risk route calls that have no entry of their own, by the permission
// they used. Staff and role changes are left out: their own entries above
// already say who was changed and how.
const HIGH_RISK_WORDS: Record<string, string> = {
  "prices.change": "Changed a product's price or details",
  "data.export": "Downloaded an export of your records",
  "settlement.change_destination": "Changed where your payouts go",
  "business.settings": "Changed your business settings",
  "external_access.authorize": "Gave someone outside the business access",
};

type Raw = {
  id: number;
  action: string;
  actor_person_id: string | null;
  actor_membership_id: string | null;
  entity_id: string | null;
  detail: Record<string, unknown> | null;
  created_at: string;
};

function sentence(r: Raw, members: Map<string, string>, devices: Map<string, string>): string | null {
  const d = r.detail ?? {};
  const member = (id: unknown) => (typeof id === "string" ? members.get(id) : undefined);
  switch (r.action) {
    case "business.created":
      return "Set up the business on Ascend";
    case "units.given": {
      // 0221: Ascend gave setup units by hand, with the reason it wrote.
      const n = Number(d.units ?? 0);
      const kind = d.capability === "bulk_setup" ? (n === 1 ? "Bulk Setup product" : "Bulk Setup products") : n === 1 ? "photo product" : "photo products";
      return `Gave you ${n.toLocaleString("en-GB")} ${kind}${typeof d.reason === "string" && d.reason ? `: ${d.reason}` : ""}`;
    }
    case "package.assigned": {
      // 0225: Ascend put a package in place without being asked. The
      // admin's reason is for Ascend's record, so it is not shown here.
      const name = typeof d.package === "string" && d.package ? d.package : "a package";
      if (d.mode === "quote") return `Sent you a quote for ${name}`;
      if (d.how === "part_paid") return `Started ${name} for you, paid in parts. It switches on when paid in full`;
      return d.how === "complimentary" ? `Switched on ${name} for you, at no charge` : `Switched on ${name} for you, paid outside the app`;
    }
    case "order.part_paid": {
      // 0226: a payment Ascend recorded towards an order paid in parts.
      const g = (n: unknown) => `GHS ${Number(n ?? 0).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
      const what = typeof d.description === "string" && d.description ? d.description : `order ${String(d.order ?? "")}`;
      return Number(d.left ?? 0) > 0
        ? `Recorded ${g(d.amount)} towards ${what}. ${g(d.left)} left to pay`
        : `Recorded ${g(d.amount)} towards ${what}. Paid in full, so it switched on`;
    }
    case "approval.approved":
    case "approval.rejected": {
      const yes = r.action === "approval.approved";
      const amount = money(d.amount);
      if (d.kind === "refund") return `${yes ? "Approved" : "Turned down"} a refund${amount ? ` of ${amount}` : ""}`;
      if (d.kind === "discount") return `${yes ? "Approved" : "Turned down"} a discount${amount ? ` of ${amount}` : ""}`;
      if (d.kind === "void") return `${yes ? "Approved" : "Turned down"} cancelling a sale${amount ? ` of ${amount}` : ""}`;
      return `${yes ? "Approved" : "Turned down"} a request`;
    }
    case "refund.requested":
      return `Refunded ${money(d.amount) ?? "a payment"} paid by MoMo or card`;
    case "pos.refund.paid_from_drawer":
      return `Paid a refund of ${money(d.amount) ?? "cash"} from the till drawer`;
    case "staff.role.changed": {
      const who = member(r.entity_id);
      return `Changed ${who ? `${who}'s` : "a"} role from ${role(d.was)} to ${role(d.now)}`;
    }
    case "team.member.added":
      return `Added ${typeof d.name === "string" ? d.name : "someone"} as ${role(d.role)}`;
    case "team.member.removed": {
      const who = member(r.entity_id);
      return `Removed ${who ?? "someone"} (${role(d.role)}) from the team`;
    }
    case "staff_pin.set": {
      const who = member(d.for_membership) ?? member(r.entity_id);
      return `Set a till PIN for ${who ?? "a team member"}`;
    }
    case "device.registered":
      return `Added a till: ${typeof d.label === "string" ? d.label : "a new device"}`;
    case "device.revoked": {
      const label = r.entity_id ? devices.get(r.entity_id) : undefined;
      return `Switched off ${label ?? "a till"}`;
    }
    case "report_share.granted":
      return `Shared your records${typeof d.purpose === "string" && d.purpose ? ` for ${d.purpose}` : ""}`;
    case "report_share.revoked":
      return "Stopped sharing your records";
    case "delegation.granted":
      return "Gave someone access to act for the business";
    case "delegation.revoked":
      return "Took back someone's access to act for the business";
    case "financial_period.closed":
      return `Closed the books${typeof d.period === "string" ? ` for ${d.period}` : ""}`;
    case "financial_period.reopened":
      return `Reopened the books${typeof d.period === "string" ? ` for ${d.period}` : ""}`;
    case "entitlement.enabled":
      return `Turned on ${SET[String(d.product_set)] ?? "a product"}`;
    case "entitlement.disabled":
      return `Turned off ${SET[String(d.product_set)] ?? "a product"}`;
    case "inventory.count.submitted": {
      const n = Number(d.differing ?? 0);
      return n > 0 ? `Submitted a stock count with ${n} ${n === 1 ? "product" : "products"} different` : "Submitted a stock count";
    }
    case "inventory.transfer.sent":
      return "Sent stock to another place";
  }
  if (r.action.startsWith("high_risk:")) {
    const req = Array.isArray(d.required) ? (d.required as string[]) : [];
    const key = req.find((p) => HIGH_RISK_WORDS[p]);
    return key ? HIGH_RISK_WORDS[key] : null;
  }
  return null;
}

export async function loadActivity(businessId: string, limit = 25): Promise<ActivityRow[] | null> {
  const db = supabaseServer();
  const [{ data: plain, error: e1 }, { data: risky, error: e2 }, { data: exports, error: e3 }] = await Promise.all([
    db
      .from("audit_log")
      .select("id, action, actor_person_id, actor_membership_id, entity_id, detail, created_at")
      .eq("business_id", businessId)
      .in("action", ACTIONS)
      .order("created_at", { ascending: false })
      .limit(limit * 2),
    db
      .from("audit_log")
      .select("id, action, actor_person_id, actor_membership_id, entity_id, detail, created_at")
      .eq("business_id", businessId)
      .like("action", "high_risk:%")
      // A read is not a change. Opening a page that needs a high-risk
      // permission (the shell reads the Balance on every page, which needs
      // business.settings) was logged, and read back here as "Changed your
      // business settings", once per page view. Reads are left out...
      .not("action", "like", "%:GET")
      // Shadow entries (a refused action, recorded only) are not things done.
      .or("authorization_source.is.null,authorization_source.not.like.not authorised*")
      .order("created_at", { ascending: false })
      .limit(limit * 3),
    // ...except downloading an export of the records, which is a read the
    // owner does want to see.
    db
      .from("audit_log")
      .select("id, action, actor_person_id, actor_membership_id, entity_id, detail, created_at")
      .eq("business_id", businessId)
      .like("action", "high_risk:%:GET")
      .contains("detail", { required: ["data.export"] })
      .or("authorization_source.is.null,authorization_source.not.like.not authorised*")
      .order("created_at", { ascending: false })
      .limit(limit),
  ]);
  if (e1 || e2 || e3) return null;
  const rows = ([...(plain ?? []), ...(risky ?? []), ...(exports ?? [])] as Raw[]).sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : b.id - a.id));

  const people = Array.from(new Set(rows.map((r) => r.actor_person_id).filter((x): x is string => !!x)));
  const memberIds = Array.from(
    new Set(
      rows
        .flatMap((r) => [r.entity_id, typeof r.detail?.for_membership === "string" ? (r.detail.for_membership as string) : null])
        .filter((x): x is string => !!x)
    )
  );
  const actorMemberships = Array.from(new Set(rows.map((r) => r.actor_membership_id).filter((x): x is string => !!x)));
  const deviceIds = rows.filter((r) => r.action === "device.revoked" && r.entity_id).map((r) => r.entity_id as string);

  const [pp, mm, dd, am] = await Promise.all([
    people.length ? db.from("person").select("id, full_name").in("id", people) : Promise.resolve({ data: [] as Array<{ id: string; full_name: string | null }> }),
    memberIds.length
      ? db.from("business_membership").select("id, person:person_id(full_name)").eq("business_id", businessId).in("id", memberIds)
      : Promise.resolve({ data: [] as unknown[] }),
    deviceIds.length
      ? db.from("device_registration").select("id, label").eq("business_id", businessId).in("id", deviceIds)
      : Promise.resolve({ data: [] as Array<{ id: string; label: string | null }> }),
    // Which acting memberships were Ascend setup operators (round 6, S2).
    actorMemberships.length
      ? db.from("business_membership").select("id, role:role_id(key), person:person_id(full_name)").eq("business_id", businessId).in("id", actorMemberships)
      : Promise.resolve({ data: [] as unknown[] }),
  ]);
  const operatorMemberships = new Set<string>();
  // Who an acting membership was. Database actions record the membership
  // that acted and, before 0207, no person; the membership is what was
  // written at the time, so naming it is the record, not a guess.
  const actorNames = new Map<string, string>();
  for (const m of (am.data ?? []) as Array<{
    id: string;
    role?: { key: string } | Array<{ key: string }> | null;
    person?: { full_name: string | null } | Array<{ full_name: string | null }> | null;
  }>) {
    const r = Array.isArray(m.role) ? m.role[0] : m.role;
    if (r?.key === "setup_operator") operatorMemberships.add(m.id);
    const p = Array.isArray(m.person) ? m.person[0] : m.person;
    if (p?.full_name) actorNames.set(m.id, p.full_name);
  }
  const names = new Map<string, string>();
  for (const p of (pp.data ?? []) as Array<{ id: string; full_name: string | null }>) if (p.full_name) names.set(p.id, p.full_name);
  const members = new Map<string, string>();
  for (const m of (mm.data ?? []) as Array<{ id: string; person?: { full_name: string | null } | Array<{ full_name: string | null }> | null }>) {
    const person = Array.isArray(m.person) ? m.person[0] : m.person;
    const n = person?.full_name;
    if (n) members.set(m.id, n);
  }
  const devices = new Map<string, string>();
  for (const v of (dd.data ?? []) as Array<{ id: string; label: string | null }>) if (v.label) devices.set(v.id, v.label);

  const out: ActivityRow[] = [];
  for (const r of rows) {
    const what = sentence(r, members, devices);
    if (!what) continue;
    // An entry with no actor was written by the platform or before actors
    // were kept. It is said as that, not credited to "Ascend" or to anybody
    // else (spec v1.0, 3 and 13; OE50).
    const name =
      (r.actor_person_id ? names.get(r.actor_person_id) : undefined) ??
      (r.actor_membership_id ? actorNames.get(r.actor_membership_id) : undefined);
    const known = !!r.actor_person_id || !!r.actor_membership_id;
    const operator = !!r.actor_membership_id && operatorMemberships.has(r.actor_membership_id);
    out.push({
      id: String(r.id),
      at: r.created_at,
      who: r.action === "units.given" || r.action === "package.assigned" || r.action === "order.part_paid"
        ? `${name ?? "Someone"} from Ascend`
        : operator
        ? `${name ?? "Someone"} from Ascend, with your approval`
        : name ?? (known ? "A team member with no name on record" : "Not recorded"),
      what,
      actor: operator ? "ascend_operator" : known ? "member" : "not_recorded",
    });
    if (out.length >= limit) break;
  }
  return out;
}
