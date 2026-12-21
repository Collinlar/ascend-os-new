// Business solutions, for Ascend (Package Builder, Phase 2, 0186): draft a
// package version from parts on sale, approve it (once there are two
// admins, not your own draft), retire it, and quote an approved version to
// a business on its setup request. Only a platform admin (not a moderator);
// the database checks every rule again (save_package_version,
// approve_package_version, retire_package_version, write_package_quote).

import { NextRequest, NextResponse } from "next/server";
import { currentAdmin } from "@/lib/auth/admin";
import { normalizePhone } from "@/lib/auth/phone";
import { supabaseServer } from "@/lib/supabase";
import { withAuthority } from "@/lib/authority/with-authority";

export const dynamic = "force-dynamic";

interface Part {
  kind?: string;
  sku?: string;
  starts?: string;
  quantity?: number | string;
  label?: string;
  amount?: number | string;
  detail?: string;
}

interface Body {
  places?: unknown[];
  businessName?: string;
  ownerName?: string;
  phone?: string;
  city?: string;
  entry?: string;
  setupSku?: string;
  wants?: unknown[];
  productCount?: string;
  recordsNow?: string;
  openDays?: number;
  prospectId?: string;
  action?: "save_version" | "approve" | "retire" | "write_quote" | "write_change" | "refund_line" | "tick_step" | "raise_blocker" | "clear_blocker" | "record_cost" | "void_cost" | "create_prospect" | "withdraw_prospect" | "ask_approval" | "decide_approval" | "withdraw_approval" | "set_policy" | "assign" | "part_payment";
  // assign how part_paid and part_payment (0226): money paid towards the price.
  paidNow?: number | string;
  // assign (0225): one package to several businesses, without a request.
  businessIds?: unknown[];
  mode?: string;
  how?: string;
  paidWith?: string;
  paymentReference?: string;
  approvalId?: string;
  approve?: boolean;
  answer?: string;
  limitPct?: number | string | null;
  targetPct?: number | string | null;
  floorPct?: number | string | null;
  costId?: string;
  kind?: string;
  what?: string;
  who?: string;
  days?: number | string;
  spentOn?: string;
  milestoneId?: string;
  done?: boolean;
  blockerId?: string;
  says?: string;
  lineId?: string;
  way?: string;
  reference?: string;
  reason?: string;
  endPart?: boolean;
  orderId?: string;
  note?: string;
  templateKey?: string;
  name?: string;
  description?: string;
  versionId?: string;
  components?: Part[];
  floorAmount?: number | string;
  startWithinDays?: number | string;
  terms?: string[];
  businessId?: string;
  requestId?: string;
  amount?: number | string;
  leaveOut?: number[];
  title?: string;
  included?: string[];
  excluded?: string[];
  ownerProvides?: string[];
  estimate?: string;
  heldDays?: number;
}

const strings = (x: unknown, max: number) => (Array.isArray(x) ? x.filter((s): s is string => typeof s === "string").map((s) => s.trim()).filter(Boolean).slice(0, max) : []);
const text = (x: unknown, max: number) => (typeof x === "string" ? x.trim().slice(0, max) : "");
const money = (n: string) => Number(n).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** The database's reason, in words Ascend can act on. */
function said(message: string): [string, number] {
  const tail = (re: RegExp) => message.match(re)?.[1]?.trim() ?? "";
  const rules: Array<[RegExp, () => string, number]> = [
    [/package_part_not_on_sale/, () => `${tail(/package_part_not_on_sale: (\S+)/) || "A part"} is not on sale. Only what Ascend sells today can go in a package.`, 422],
    [/package_part_not_a_pass/, () => `${tail(/package_part_not_a_pass: (\S+)/)} is not a pass with a term. Choose it as a pack, or choose another pass.`, 422],
    [/package_part_not_a_pack/, () => `${tail(/package_part_not_a_pack: (\S+)/)} does not give a number of units. Choose it as a pass instead.`, 422],
    [/package_part_twice/, () => `${tail(/package_part_twice: (\S+)/)} switches on something already in this package. Keep one of them.`, 422],
    [/package_part_invalid/, () => "Each part needs a name of 2 to 80 letters; work needs an amount from 0 to 100,000; packs 1 to 20 at a time.", 422],
    [/package_go_live_needs_work/, () => "A part that starts with the setup needs a work line in the package. Add the setup work, or start it at payment.", 422],
    [/package_needs_parts/, () => "Add 1 to 12 parts.", 422],
    [/package_needs_name/, () => "Give the new package a name of 3 to 60 letters.", 422],
    [/package_floor_invalid/, () => "The lowest price must be more than zero and no more than the list price.", 422],
    [/package_terms_invalid/, () => "Up to 6 terms, each up to 160 letters.", 422],
    [/package_template_key|package_template_key_check|violates check constraint "package_template_key_check"/, () => "The short name needs 3 to 41 lowercase letters, numbers or _, starting with a letter.", 422],
    [/package_template_name_check/, () => "Give the new package a name of 3 to 60 letters.", 422],
    [/package_version_start_within_days_check/, () => "Parts that wait for the setup start within 7 to 180 days of payment.", 422],
    [/package_version_locked/, () => "This version is approved and cannot change. Make a new draft from it.", 409],
    [/needs_second_admin/, () => "Another admin approves this draft, not the person who wrote it.", 409],
    [/package_version_not_approved/, () => "This version is not the approved one any more. Refresh the page.", 409],
    [/package_version_not_found/, () => "We could not find that version. Refresh the page.", 404],
    [/package_not_approved/, () => "Only an approved version can be quoted. Refresh the page.", 409],
    [/package_other_country/, () => "This package is priced for another country.", 422],
    [/package_nothing_left/, () => "Nothing is left to sell: the business holds every pass already, or you left everything out.", 422],
    [/package_needs_setup_request/, () => "A package with work is quoted on the business's setup request.", 422],
    [/package_below_floor/, () => `The lowest price for what is left is GHS ${money(tail(/package_below_floor: ([\d.]+)/))}.`, 422],
    [/package_above_list/, () => `The list price for what is left is GHS ${money(tail(/package_above_list: ([\d.]+)/))}. A package is never priced above it.`, 422],
    [/prospect_open_for_number/, () => "This number already has an open link. Take that one back first.", 409],
    [/prospect_days_out_of_range/, () => "A link can be open for 1 to 60 days.", 422],
    [/prospect_not_open/, () => "That link was claimed or taken back already. Refresh the page.", 409],
    [/prospect_not_found/, () => "We could not find that prospect. Refresh the page.", 404],
    [/package_prospect_wants_check/, () => "Tick at least one thing they want ready.", 422],
    [/package_prospect_[a-z_]*check/, () => "Check the details: the business and owner's names need 2 to 80 characters, the city 2 to 60.", 422],
    [/Could not find the function public\.(create|withdraw)_package_prospect/, () => "Prospects need the database update 0194.", 409],
    [/package_needs_approval_prospect/, () => `Links more than ${tail(/package_needs_approval_prospect: ([d.]+)/)}% below the list price are prepared by an admin. Ask one, or quote it on their setup request once they sign up.`, 409],
    [/package_needs_approval/, () => {
      const [pct, limit] = tail(/package_needs_approval: ([d.|]+)/).split("|");
      return `This is ${pct}% below the list price. Quotes more than ${limit}% below need another person's approval before the owner sees them. Say why and ask.`;
    }, 409],
    [/package_no_approval_needed/, () => "This price is within the limit, so it needs no approval. Send it to the owner.", 409],
    [/approval_already_waiting/, () => "This business already has a request waiting for approval. Wait for the answer, or withdraw it.", 409],
    [/approval_own_request/, () => "You asked for this one, so another admin decides it.", 409],
    [/approval_not_waiting/, () => "This request was decided or withdrawn already. Refresh the page.", 409],
    [/approval_not_found/, () => "We could not find that request. Refresh the page.", 404],
    [/policy_margin_out_of_range/, () => "A margin is a percentage from 0 to 95, or empty.", 422],
    [/policy_floor_above_target/, () => "The lowest margin at the floor cannot be above the margin you want at the list price.", 422],
    [/policy_pct_out_of_range/, () => "The limit is a percentage from 0 to 100, or empty for no limit.", 422],
    [/Could not find the function public.(ask|decide|withdraw)_package_approval|Could not find the function public.set_package_policy/, () => "Approvals need the database update 0196.", 409],
    [/package_places_one_place/, () => "This business has one place, so the package covers it whole.", 422],
    [/package_places_invalid/, () => "One of those places is not an open place of this business. Refresh the page.", 422],
    [/package_places_nothing/, () => "Only reports can cover some places, and this package has no report pass. Untick the places.", 422],
    [/Could not find the function public\.write_package_quote_at/, () => "Choosing places needs the database update 0193.", 409],
    [/cost_kind_unknown/, () => "Choose what kind of cost it is.", 422],
    [/cost_needs_words/, () => "Say what it was (4 to 200 characters) and who did or supplied it (2 to 80).", 422],
    [/cost_out_of_range/, () => "The amount must be more than nothing and at most GHS 100,000; days between 0.5 and 365.", 422],
    [/cost_date_out_of_range/, () => "The day it was spent cannot be in the future or more than 400 days ago.", 422],
    [/cost_not_found/, () => "We could not find that cost. Refresh the page.", 404],
    [/cost_already_voided/, () => "That cost was voided already.", 409],
    [/package_step_invalid/, () => "Each step needs 2 to 60 characters, and no step twice.", 422],
    [/step_not_found/, () => "We could not find that step. Refresh the page.", 404],
    [/work_not_open/, () => "This work is done, accepted or cancelled, so its steps and blockers stay as they are.", 409],
    [/say_what/, () => "Say what you are waiting for, in 8 to 200 characters. The owner reads it.", 422],
    [/blocker_not_found/, () => "We could not find that. Refresh the page.", 404],
    [/refund_out_of_range/, () => `At most GHS ${money(tail(/refund_out_of_range: ([d.]+)/) || "0")} can still go back on this part.`, 422],
    [/reference_needed/, () => "Add the MoMo, bank or card reference Finance sent the money back with.", 422],
    [/say_why/, () => "Say why in a sentence, at least 8 characters. The owner reads it.", 422],
    [/refund_way_unknown/, () => "Choose how the money goes back.", 422],
    [/part_not_on/, () => "Only a pass or pack that is on can be ended.", 422],
    [/order_has_part_refunds/, () => "This order has part refunds already. Refund what is left part by part.", 409],
    [/already_refunded/, () => "This order was refunded whole already.", 409],
    [/order_not_paid/, () => "This order is not paid.", 409],
    [/part_not_found/, () => "We could not find that part. Refresh the page.", 404],
    [/change_part_already_held/, () => `The business already has ${tail(/change_part_already_held: (.+)$/) || "that pass"} for the whole term. Leave it out.`, 422],
    [/package_not_paid/, () => "Only a paid package can be added to. Refresh the page.", 409],
    [/package_refunded/, () => "This package was refunded. Write a new package quote instead.", 409],
    [/not_a_package|change_of_a_change/, () => "Add to the package itself, not to one of its additions.", 422],
    [/change_go_live_after_setup/, () => "The owner has accepted the setup already, so a pass in an addition starts at payment.", 422],
    [/package_needs_owner_acceptance/, () => "The owner accepts this with the package's setup. It cannot be marked delivered before.", 409],
    [/quote_scope_invalid/, () => "Give an estimate for this job, up to 12 included and excluded lines, and hold it 1 to 14 days.", 422],
    [/request_not_open/, () => "This request has moved on. Refresh the page.", 409],
    [/part_payment_too_much/, () => `That is more than is left to pay, GHS ${money(tail(/part_payment_too_much: ([\d.]+)/))}.`, 422],
    [/part_payment_needed/, () => "Say how much they paid, more than GHS 0.", 422],
    [/part_payment_one_business/, () => "A payment is for one business. Choose one business for this.", 422],
    [/reference_already_used/, () => "That reference is already on another payment. Check it against the MoMo or bank statement.", 409],
    [/order_not_waiting/, () => "This order is paid or cancelled already. Refresh the page.", 409],
    [/order_part_paid/, () => `This order is being paid in parts. Record the rest, GHS ${money(tail(/order_part_paid: ([\d.]+)/))}, as part payments.`, 409],
    [/order_has_part_payments/, () => "Ascend holds part payments on this order, so it cannot be cancelled or changed. Refund them first.", 409],
    [/Could not find the function public\.record_part_payment|how_check|package_assignment_business_status_check|column .*paid_now/, () => "Paying in parts needs the database update 0226.", 503],
    [/estimate_needed/, () => "This package has work in it. Say when it will be done, like: within 5 working days.", 422],
    [/payment_needed/, () => "Choose how they paid and add the payment's reference, at least 3 characters.", 422],
    [/reason_needed/, () => "Say why, in 8 to 300 characters. It stays on the record.", 422],
    [/businesses_1_to_50/, () => "Choose 1 to 50 businesses.", 422],
    [/how_unknown|mode_unknown/, () => "Choose whether they get a quote or it switches on now, and how.", 422],
    [/Could not find the function public\.assign_package/, () => "Assigning packages needs the database update 0225.", 503],
    [/request_not_found|business_not_found/, () => "We could not find that request.", 404],
    [/not_in_the_price_book/, () => "Business solutions are not in the price book yet (0186).", 503],
    [/admin_only/, () => "Only a platform admin can do this.", 403],
    [/function .* does not exist|Could not find the function|relation .* does not exist/, () => "This needs the package update (0186).", 503],
  ];
  const hit = rules.find(([re]) => re.test(message));
  return hit ? [hit[1](), hit[2]] : ["That did not go through. Try again in a moment.", 500];
}

/** A package quote on a setup request, as write_package_quote(_at) and ask_package_approval take it. */
function quoteParams(body: Body) {
  return {
    ...(Array.isArray(body.places) && body.places.length > 0 ? { places: body.places.filter((x): x is string => typeof x === "string").slice(0, 20) } : {}),
    business_id: body.businessId,
    version_id: body.versionId,
    setup_request_id: body.requestId,
    amount: String(Number(body.amount)),
    leave_out: (Array.isArray(body.leaveOut) ? body.leaveOut : []).filter((n) => Number.isInteger(n) && n > 0 && n <= 12),
    title: text(body.title, 80),
    included: strings(body.included, 12),
    excluded: strings(body.excluded, 12),
    owner_provides: strings(body.ownerProvides, 8),
    estimate: text(body.estimate, 120),
    held_days: String(Number.isInteger(body.heldDays) ? body.heldDays : 7),
  };
}

function parts(x: unknown) {
  return (Array.isArray(x) ? (x as Part[]) : []).slice(0, 12).map((p) =>
    p.kind === "work"
      ? { kind: "work", label: text(p.label, 80), amount: String(Number(p.amount)), detail: text(p.detail, 120) }
      : p.kind === "pack"
        ? { kind: "pack", sku: text(p.sku, 60), quantity: String(Math.trunc(Number(p.quantity) || 1)), label: text(p.label, 80), detail: text(p.detail, 120) }
        : { kind: "pass", sku: text(p.sku, 60), starts: p.starts === "go_live" ? "go_live" : "payment", label: text(p.label, 80), detail: text(p.detail, 120) },
  );
}

async function handlePOST(request: NextRequest) {
  let body0: Body;
  try {
    body0 = await request.json();
  } catch {
    return NextResponse.json({ error: "That did not go through." }, { status: 400 });
  }
  const body = body0;
  const admin = await currentAdmin({ sales: true });
  if (!admin) return NextResponse.json({ error: "Not found." }, { status: 404 });
  // A sales person (0196) drafts, quotes, prepares links and asks for approval; the rest is an admin's.
  // assign: a sales person sends quotes; switching on is checked as an admin's in the database (0225).
  const SALES = ["save_version", "write_quote", "create_prospect", "ask_approval", "withdraw_approval", "assign"];
  if (admin.role !== "admin" && !(admin.role === "sales" && SALES.includes(body0.action ?? ""))) {
    return NextResponse.json({ error: "Only a platform admin can do this." }, { status: 403 });
  }
  const db = supabaseServer();
  const call = async (fn: string, p: Record<string, unknown>) => {
    const { data, error } = await db.rpc(fn, { p: { admin_person_id: admin.personId, ...p } });
    if (error) {
      const [message, status] = said(error.message);
      return NextResponse.json({ error: message, needsApproval: /package_needs_approval:/.test(error.message) }, { status });
    }
    return NextResponse.json({ done: true, row: data });
  };

  switch (body.action) {
    case "save_version":
      return call("save_package_version", {
        template_key: text(body.templateKey, 41).toLowerCase(),
        name: text(body.name, 60),
        description: text(body.description, 200),
        version_id: body.versionId ?? "",
        components: parts(body.components),
        floor_amount: String(Number(body.floorAmount)),
        start_within_days: String(Math.trunc(Number(body.startWithinDays) || 60)),
        terms: strings(body.terms, 6),
      });
    case "approve":
      if (!body.versionId) return NextResponse.json({ error: "We could not tell which version." }, { status: 422 });
      return call("approve_package_version", { version_id: body.versionId });
    case "retire":
      if (!body.versionId) return NextResponse.json({ error: "We could not tell which version." }, { status: 422 });
      return call("retire_package_version", { version_id: body.versionId });
    case "create_prospect": {
      const phone = normalizePhone(typeof body.phone === "string" ? body.phone : "");
      if (!phone.ok) return NextResponse.json({ error: phone.error }, { status: 422 });
      if (!body.versionId) return NextResponse.json({ error: "Choose a package." }, { status: 422 });
      const res = await call("create_package_prospect", {
        business_name: text(body.businessName, 80),
        city: text(body.city, 60),
        owner_name: text(body.ownerName, 80),
        phone_e164: phone.e164,
        entry_product_set: text(body.entry, 20) || "pos",
        setup_sku: text(body.setupSku, 40),
        wants: strings(body.wants, 9),
        product_count: text(body.productCount, 20),
        records_now: text(body.recordsNow, 20),
        version_id: body.versionId,
        leave_out: (Array.isArray(body.leaveOut) ? body.leaveOut : []).filter((n) => Number.isInteger(n) && n > 0 && n <= 12),
        amount: String(Number(body.amount)),
        estimate: text(body.estimate, 120),
        owner_provides: strings(body.ownerProvides, 8),
        held_days: String(Number.isInteger(body.heldDays) ? body.heldDays : 7),
        open_days: String(Number.isInteger(body.openDays) ? body.openDays : 30),
        note: text(body.note, 300),
      });
      if (!res.ok) return res;
      const d = await res.json();
      return NextResponse.json({ ...d, phone: phone.e164 });
    }
    case "withdraw_prospect":
      if (!body.prospectId) return NextResponse.json({ error: "Choose the link." }, { status: 422 });
      return call("withdraw_package_prospect", { prospect_id: body.prospectId, reason: text(body.reason, 300) });
    case "ask_approval":
      if (!body.versionId || !body.businessId || !body.requestId) return NextResponse.json({ error: "Choose a package for this request." }, { status: 422 });
      return call("ask_package_approval", { ...quoteParams(body), reason: text(body.reason, 300) });
    case "decide_approval":
      if (!body.approvalId) return NextResponse.json({ error: "We could not tell which request." }, { status: 422 });
      return call("decide_package_approval", { request_id: body.approvalId, approve: body.approve === true, answer: text(body.answer, 300) });
    case "withdraw_approval":
      if (!body.approvalId) return NextResponse.json({ error: "We could not tell which request." }, { status: 422 });
      return call("withdraw_package_approval", { request_id: body.approvalId });
    case "set_policy": {
      // Only the numbers sent change (0197); empty clears one.
      const num = (raw: unknown) => (raw === null || raw === "" ? "" : String(Number(raw)));
      const p: Record<string, string> = {};
      if ("limitPct" in body) p.approval_above_pct = num(body.limitPct);
      if ("targetPct" in body) p.target_margin_pct = num(body.targetPct);
      if ("floorPct" in body) p.floor_margin_pct = num(body.floorPct);
      if (Object.values(p).some((x) => x !== "" && !Number.isFinite(Number(x)))) return NextResponse.json({ error: "Each number is a percentage, or empty." }, { status: 422 });
      return call("set_package_policy", p);
    }
    case "assign": {
      const ids = (Array.isArray(body.businessIds) ? body.businessIds : []).filter((x): x is string => typeof x === "string").slice(0, 50);
      if (!body.versionId || ids.length === 0) return NextResponse.json({ error: "Choose a package and at least one business." }, { status: 422 });
      if (body.mode === "switch_on" && admin.role !== "admin") return NextResponse.json({ error: "Only a platform admin can switch a package on." }, { status: 403 });
      if (body.how === "part_paid" && (await db.from("ascend_order_part_payment").select("id").limit(1)).error) {
        return NextResponse.json({ error: "Paying in parts needs the database update 0226." }, { status: 503 });
      }
      return call("assign_package", {
        version_id: body.versionId,
        business_ids: ids,
        mode: body.mode === "switch_on" ? "switch_on" : "quote",
        how: body.mode === "switch_on" ? (body.how === "paid_outside" || body.how === "part_paid" ? body.how : "complimentary") : "",
        paid_now: body.how === "part_paid" && body.paidNow !== undefined && body.paidNow !== "" ? String(Number(body.paidNow)) : "",
        paid_with: text(body.paidWith, 20),
        payment_reference: text(body.paymentReference, 80),
        amount: body.amount === undefined || body.amount === "" ? "" : String(Number(body.amount)),
        estimate: text(body.estimate, 120),
        reason: text(body.reason, 300),
      });
    }
    case "part_payment":
      if (!body.orderId) return NextResponse.json({ error: "Choose the order the money is for." }, { status: 422 });
      return call("record_part_payment", {
        order_id: body.orderId,
        amount: String(Number(body.amount)),
        paid_with: text(body.paidWith, 20),
        payment_reference: text(body.paymentReference, 80),
      });
    case "write_quote":
      if (!body.versionId || !body.businessId || !body.requestId) return NextResponse.json({ error: "Choose a package for this request." }, { status: 422 });
      // With places, 0193's write_package_quote_at; without, as before.
      return call(Array.isArray(body.places) && body.places.length > 0 ? "write_package_quote_at" : "write_package_quote", quoteParams(body));
    case "write_change":
      if (!body.orderId) return NextResponse.json({ error: "Choose the package to add to." }, { status: 422 });
      return call("write_change_quote", {
        order_id: body.orderId,
        components: parts(body.components),
        amount: String(Number(body.amount)),
        title: text(body.title, 80),
        estimate: text(body.estimate, 120),
        note: text(body.note, 300),
        held_days: String(Number.isInteger(body.heldDays) ? body.heldDays : 7),
      });
    case "tick_step":
      if (!body.milestoneId) return NextResponse.json({ error: "Choose the step." }, { status: 422 });
      return call("tick_package_milestone", { milestone_id: body.milestoneId, done: body.done !== false });
    case "raise_blocker":
      if (!body.orderId) return NextResponse.json({ error: "Choose the package." }, { status: 422 });
      return call("raise_package_blocker", { order_id: body.orderId, line_id: body.lineId ?? "", says: text(body.says, 200) });
    case "clear_blocker":
      if (!body.blockerId) return NextResponse.json({ error: "Choose what was cleared." }, { status: 422 });
      return call("clear_package_blocker", { blocker_id: body.blockerId });
    case "record_cost":
      if (!body.orderId) return NextResponse.json({ error: "Choose the package." }, { status: 422 });
      return call("record_package_cost", {
        order_id: body.orderId,
        kind: text(body.kind, 20),
        what: text(body.what, 200),
        who: text(body.who, 80),
        amount: String(Number(body.amount)),
        days: body.days === "" || body.days == null ? "" : String(Number(body.days)),
        spent_on: text(body.spentOn, 10),
      });
    case "void_cost":
      if (!body.costId) return NextResponse.json({ error: "Choose the cost." }, { status: 422 });
      return call("void_package_cost", { cost_id: body.costId, reason: text(body.reason, 300) });
    case "refund_line":
      if (!body.lineId) return NextResponse.json({ error: "Choose the part to refund." }, { status: 422 });
      return call("refund_package_line", {
        line_id: body.lineId,
        amount: String(Number(body.amount)),
        way: text(body.way, 20),
        reference: text(body.reference, 80),
        reason: text(body.reason, 300),
        end_part: body.endPart === true,
      });
  }
  return NextResponse.json({ error: "We could not tell what to do." }, { status: 422 });
}

export const POST = withAuthority("admin/packages", "POST", handlePOST);
