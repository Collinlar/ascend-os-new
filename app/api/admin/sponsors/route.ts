// Packages a sponsor pays for (0195, Package Builder build order item 8):
// a contract with a sponsor, the money received from it, and giving one of
// its packages to a business. Only a platform admin (not a moderator); the
// database checks every rule again (create_sponsor_contract,
// record_sponsor_payment, void_sponsor_payment, allocate_sponsored_package,
// withdraw_sponsored_offer).

import { NextRequest, NextResponse } from "next/server";
import { currentAdmin } from "@/lib/auth/admin";
import { supabaseServer } from "@/lib/supabase";
import { withAuthority } from "@/lib/authority/with-authority";

export const dynamic = "force-dynamic";

interface Body {
  action?: "create_contract" | "record_payment" | "void_payment" | "give" | "withdraw";
  institutionId?: string;
  institutionName?: string;
  institutionKind?: string;
  programme?: string;
  versionId?: string;
  packages?: number | string;
  priceEach?: number | string;
  setupSku?: string;
  allocateUntil?: string;
  transition?: string;
  contractId?: string;
  amount?: number | string;
  way?: string;
  reference?: string;
  receivedOn?: string;
  paymentId?: string;
  reason?: string;
  businessId?: string;
  estimate?: string;
  allocationId?: string;
}

const text = (x: unknown, max: number) => (typeof x === "string" ? x.trim().slice(0, max) : "");
const uuid = (x: unknown) => (typeof x === "string" && /^[0-9a-f-]{36}$/i.test(x) ? x : "");
const isoDay = (x: unknown) => (typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x) ? x : "");
const money = (n: string) => Number(n).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** The database's reason, in words Ascend can act on. */
function said(message: string): [string, number] {
  const tail = (re: RegExp) => message.match(re)?.[1]?.trim() ?? "";
  const rules: Array<[RegExp, () => string, number]> = [
    [/sponsor_needs_name_and_kind/, () => "Give the sponsor's name (2 to 80 characters) and what kind of organisation it is.", 422],
    [/sponsor_not_found/, () => "We could not find that sponsor. Refresh the page.", 404],
    [/package_not_approved/, () => "Only an approved package version can be sponsored. Refresh the page.", 409],
    [/package_below_floor/, () => `The lowest price for this package is GHS ${money(tail(/package_below_floor: ([\d.]+)/))}.`, 422],
    [/package_above_list/, () => `The list price for this package is GHS ${money(tail(/package_above_list: ([\d.]+)/))}. A sponsor never pays above it.`, 422],
    [/not_in_the_price_book/, () => "Choose the setup the work is filed under.", 422],
    [/sponsor_date_out_of_range/, () => "Check the date: the last day to give packages is from today to two years ahead, and money received is from the last 400 days, not the future.", 422],
    [/sponsor_contract_programme_check/, () => "Name the programme in 2 to 80 characters.", 422],
    [/sponsor_contract_packages_check/, () => "A contract is for 1 to 1,000 packages.", 422],
    [/sponsor_contract_transition_check/, () => "Say what happens when a package ends in 20 to 400 characters. The owner reads it before accepting.", 422],
    [/sponsor_contract_price_each_check/, () => "Give the price of each package.", 422],
    [/sponsor_contract_not_found/, () => "We could not find that contract. Refresh the page.", 404],
    [/sponsor_payment_amount_check/, () => "The amount is more than zero and at most GHS 10,000,000.", 422],
    [/sponsor_payment_way_check/, () => "Choose how the money came.", 422],
    [/sponsor_payment_reference_check/, () => "Add the bank, MoMo or cheque reference, 3 to 80 characters.", 422],
    [/sponsor_payment_not_found/, () => "We could not find that payment. Refresh the page.", 404],
    [/sponsor_payment_voided/, () => "This payment was voided already.", 409],
    [/sponsor_funds_in_use/, () => "Packages given from this contract use this money. Take back open offers first, or record the correct payment before voiding this one.", 409],
    [/sponsor_contract_closed/, () => "The last day to give packages from this contract has passed.", 409],
    [/sponsor_contract_full/, () => "Every package in this contract is given or offered.", 409],
    [/sponsor_funds_short/, () => `The sponsor's money left to give is GHS ${money(tail(/sponsor_funds_short: (-?[\d.]+)/) || "0")}. Record the next payment first.`, 409],
    [/sponsor_already_given/, () => "This business already has a package from this contract, or an offer still open.", 409],
    [/sponsor_offer_not_found/, () => "We could not find that offer. Refresh the page.", 404],
    [/sponsor_offer_not_open/, () => "That offer was accepted or taken back already. Refresh the page.", 409],
    [/say_why/, () => "Say why in a sentence, at least 8 characters.", 422],
    [/business_not_found/, () => "We could not find that business in Ghana. Choose it from the list.", 404],
    [/package_nothing_left/, () => "This business already holds every part of this package for its whole term.", 422],
    [/quote_scope_invalid/, () => "Give an estimate for the work, up to 120 characters.", 422],
    [/setup_request_one_open/, () => "This business has another setup request open for this setup. Finish or withdraw it first.", 409],
    [/admin_only/, () => "Only a platform admin can do this.", 403],
    [/function .* does not exist|Could not find the function|relation .* does not exist/, () => "Sponsored packages need the database update 0195.", 503],
  ];
  const hit = rules.find(([re]) => re.test(message));
  return hit ? [hit[1](), hit[2]] : ["That did not go through. Try again in a moment.", 500];
}

async function handlePOST(request: NextRequest) {
  const admin = await currentAdmin();
  if (!admin) return NextResponse.json({ error: "Not found." }, { status: 404 });
  if (admin.role !== "admin") return NextResponse.json({ error: "Only a platform admin can work with sponsors." }, { status: 403 });
  let body: Body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "That did not go through." }, { status: 400 });
  }
  const db = supabaseServer();
  const call = async (fn: string, p: Record<string, unknown>) => {
    const { data, error } = await db.rpc(fn, { p: { admin_person_id: admin.personId, ...p } });
    if (error) {
      const [message, status] = said(error.message);
      return NextResponse.json({ error: message }, { status });
    }
    return NextResponse.json({ done: true, row: data });
  };

  switch (body.action) {
    case "create_contract":
      if (!uuid(body.versionId)) return NextResponse.json({ error: "Choose a package." }, { status: 422 });
      return call("create_sponsor_contract", {
        institution_id: uuid(body.institutionId),
        institution_name: text(body.institutionName, 80),
        institution_kind: text(body.institutionKind, 20),
        programme: text(body.programme, 80),
        version_id: body.versionId,
        packages: String(Math.trunc(Number(body.packages) || 0)),
        price_each: String(Number(body.priceEach)),
        setup_sku: text(body.setupSku, 40),
        allocate_until: isoDay(body.allocateUntil),
        transition: text(body.transition, 400),
      });
    case "record_payment":
      if (!uuid(body.contractId)) return NextResponse.json({ error: "We could not tell which contract." }, { status: 422 });
      return call("record_sponsor_payment", {
        contract_id: body.contractId,
        amount: String(Number(body.amount)),
        way: text(body.way, 20),
        reference: text(body.reference, 80),
        received_on: isoDay(body.receivedOn),
      });
    case "void_payment":
      if (!uuid(body.paymentId)) return NextResponse.json({ error: "We could not tell which payment." }, { status: 422 });
      return call("void_sponsor_payment", { payment_id: body.paymentId, reason: text(body.reason, 300) });
    case "give":
      if (!uuid(body.contractId)) return NextResponse.json({ error: "We could not tell which contract." }, { status: 422 });
      if (!uuid(body.businessId)) return NextResponse.json({ error: "Choose the business from the list." }, { status: 422 });
      return call("allocate_sponsored_package", { contract_id: body.contractId, business_id: body.businessId, estimate: text(body.estimate, 120) });
    case "withdraw":
      if (!uuid(body.allocationId)) return NextResponse.json({ error: "We could not tell which offer." }, { status: 422 });
      return call("withdraw_sponsored_offer", { allocation_id: body.allocationId, reason: text(body.reason, 300) });
    default:
      return NextResponse.json({ error: "That did not go through." }, { status: 400 });
  }
}

export const POST = withAuthority("admin/sponsors", "POST", handlePOST);
