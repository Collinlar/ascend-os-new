// Which route groups the authority check enforces (Phase 1, step 1c).
//
// Enforcement is switched on one group at a time, and only after the shadow
// log and the route-by-role test agree for that group
// (docs/planning/2026-11-foundation-alignment/PHASE_1_PLAN.md section 4).
// Everything not in an enforced group stays in shadow mode: the decision is
// recorded and the request runs as before.
//
// The switch is the authority_enforce row of platform_setting (0089): a list
// of group names, changed with set_platform_setting() and audited. It used to
// be the AUTHORITY_ENFORCE deploy setting, which an ordinary Netlify deploy
// twice ran without; that setting is now only the fallback if the table
// cannot be read.

import { NextResponse } from "next/server";
import { platformSettings } from "@/lib/settings/platform";

/** API routes in each group. */
const ROUTE_GROUP: Record<string, string> = {
  "office/actions": "office",
  "services/offerings": "services",
  "services/availability": "services",
  "services/bookings/[id]": "services",
  "services/bookings": "services",
  "shop/catalogue": "shop",
  "shop/catalogue-suggest": "shop",
  "shop/settings": "shop",
  "shop/opening": "shop",
  "shop/appearance": "shop",
  "shop/collections": "shop",
  "shop/address": "shop",
  "shop/orders/[id]": "shop",
  "shop/orders/[id]/customer": "shop",
  documents: "documents",
  "documents/[id]": "documents",
  "documents/[id]/pdf": "documents",
  "documents/older/[id]": "documents",
  "documents/export": "documents",
  "documents/branding": "documents",
  "documents/sample": "documents",
  "catalogue/items": "catalogue",
  "catalogue/photo": "catalogue",
  "catalogue/import": "catalogue",
  "catalogue/bulk": "catalogue",
  "catalogue/enrich": "catalogue",
  "catalogue/photo-sync": "catalogue",
  "catalogue/barcodes": "catalogue",
  "catalogue/stock": "catalogue",
  // Whether tills show services (0198) is a products decision: owners and managers.
  "devices/till-services": "catalogue",
  "inventory/receive": "catalogue",
  "inventory/items": "catalogue",
  "inventory/count": "catalogue",
  "inventory/count/decide": "catalogue",
  "inventory/rule": "catalogue",
  "inventory/transfer": "catalogue",
  "inventory/supplier": "catalogue",
  "inventory/order": "catalogue",
  "inventory/order/close": "catalogue",
  "inventory/receipt/pay": "catalogue",
  "inventory/reorder-rule": "catalogue",
  "inventory/place-marks": "catalogue",
  "inventory/expiry": "catalogue",
  "inventory/transfer/arrived": "catalogue",
  "inventory/transfer/cancel": "catalogue",
  "staff/team": "team",
  "staff/pin": "team",
  "devices/pairing-code": "team",
  "business/product-sets": "team",
  "discover/promote": "growth",
  "discover/visibility": "growth",
  "readiness/mot": "growth",
  sharing: "growth",
  "payments/initiate": "growth",
  // Adding a customer by hand: owners and managers (customers.manage, 0088).
  customers: "customers",
  "customers/[id]/consent": "customers",
  "customers/[id]/details": "customers",
  "customers/[id]/history": "customers",
  "customers/[id]/notes": "customers",
  "customers/follow-ups": "customers",
  "customers/search": "customers",
};

/**
 * Routes whose policy names a permission but which sit in no group, because
 * the permission is already checked where the work is done. The table above
 * only logs these; what is listed here refuses on its own. npm run check
 * fails for a route with a permission that is in neither (a new route once
 * let a cashier change an owner's setting that way, 10 Dec 2026).
 */
export const CHECKED_ELSEWHERE: Record<string, string> = {
  "customers/import": "the route checks customers.manage through resolveAuthority",
  "business/attribution": "attribute_business checks business.settings (0165)",
  "business/verification": "the route checks business.settings for photos, and submit_business_verification checks it again (0229)",
  billing: "every action's database function checks business.settings or external_access.authorize (0149 to 0166)",
  "billing/balance": "the route checks business.settings",
  workflows: "save_workflow, approve_workflow, set_workflow_status, save_win_back and approve_win_back check business.settings",
  "devices/rename": "the route allows only the owner or a manager",
  "devices/kind": "the route allows only the owner or a manager",
  "devices/close-shift": "the route allows only the owner or a manager",
  "devices/this-phone": "the route allows only the owner or a manager",
  setup: "the route checks catalogue.manage, and its database functions check it again",
  "setup/report": "the route checks catalogue.manage",
  "payments/record": "record_order_payment checks the permission (0141)",
  "money/expense": "record_money_expense checks payments.view and the member's places (0205)",
  "money/money-in": "record_money_in checks payments.view and the member's places (0216)",
  "money/bills": "record_bill, record_bill_payment and set_bill_state check payments.view (approvals.decide to cancel) and the member's places (0216)",
  "money/receipts": "attach_money_receipt and remove_money_receipt check payments.view and the member's places; the GET checks payments.view and places itself (0216)",
  "money/export": "the route checks data.export",
  "payments/refund": "the route allows only the owner or a manager; request_refund checks again",
  "services/bookings/[id]/customer": "return_booking_deposit checks bookings.manage or bookings.manage_assigned (0151)",
  "services/bookings/[id]/manage": "cancel_booking, reschedule_booking, decide_booking_money and set_booking_payment_plan check bookings.manage, or bookings.manage_assigned on your own booking where allowed (0213)",
  "services/classes": "schedule_class and cancel_class check bookings.manage (0152)",
  "services/booking-settings": "set_booking_settings and answer_booking_wish check bookings.manage (0151, 0213)",
  "reports/export": "the route checks data.export",
  "sales/export": "the route checks data.export",
  "reports/advanced": "the route checks reports.view, and inventory.manage for do-not-reorder",
  "reports/advanced/raw": "the route checks reports.view",
};

/** Pages in each group. */
const PAGE_GROUP: Record<string, string> = {
  "/work": "office",
  "/work/approvals": "office",
  "/work/board": "office",
  "/work/routines": "office",
  "/work/projects": "office",
  "/services": "services",
  "/services/catalogue": "services",
  "/services/settings": "services",
  "/bookings": "services",
  "/bookings/new": "services",
  "/availability": "services",
  "/orders": "shop",
  "/shop": "shop",
  "/documents": "documents",
  "/products": "catalogue",
  "/products/add": "catalogue",
  "/products/categories": "catalogue",
  "/products/ready": "catalogue",
  "/products/add/help": "catalogue",
  "/inventory": "catalogue",
  "/inventory/count": "catalogue",
  "/inventory/arrivals": "catalogue",
  "/team": "team",
  "/settings": "team",
  "/settings/checkout": "team",
  "/team/attendance": "team",
  "/team/schedule": "office",
  "/team/time-off": "office",
  "/devices": "team",
  "/billing": "team",
  "/explore": "team",
  "/automation": "team",
  "/growth": "team",
  "/promote": "growth",
  "/growth/campaigns": "growth",
  "/growth/visibility": "growth",
  "/readiness": "growth",
  "/settings/verification": "team",
  "/sharing": "growth",
  "/customers": "customers",
};

// Which groups are enforced comes from the database since 0089
// (lib/settings/platform.ts), falling back to AUTHORITY_ENFORCE only if the
// table cannot be read.
async function enforcedGroups(): Promise<Set<string>> {
  return (await platformSettings()).authorityEnforce;
}

export async function routeEnforced(route: string): Promise<boolean> {
  const group = ROUTE_GROUP[route];
  return Boolean(group && (await enforcedGroups()).has(group));
}

export async function pageEnforced(path: string): Promise<boolean> {
  const group = PAGE_GROUP[path];
  return Boolean(group && (await enforcedGroups()).has(group));
}

/** What the person sees when an enforced route refuses them. */
export function refusal(reason: string | null): NextResponse {
  switch (reason) {
    case "not_signed_in":
      return NextResponse.json(
        { error: "Your session timed out. Verify your WhatsApp number to continue." },
        { status: 401 }
      );
    case "membership_expired":
      return NextResponse.json(
        { error: "Your access to this business has ended. Ask the owner to renew it." },
        { status: 403 }
      );
    case "membership_suspended":
    case "membership_removed":
    case "membership_invited":
      return NextResponse.json(
        { error: "Your access to this business is paused. Ask the owner." },
        { status: 403 }
      );
    case "business_lacks_capability":
      return NextResponse.json(
        { error: "That is part of a product your business has not added yet." },
        { status: 403 }
      );
    case "business_suspended":
      return NextResponse.json(
        { error: "This business is paused on Ascend. You can still see and export its records. Contact Ascend support." },
        { status: 403 }
      );
    case "business_closed":
      return NextResponse.json(
        { error: "This business is closed on Ascend. You can still see and export its records." },
        { status: 403 }
      );
    case "step_up_required":
      return NextResponse.json(
        { error: "Confirm it is you first. We will send a code to your WhatsApp.", stepUp: true },
        { status: 401 }
      );
    case "outside_your_locations":
      return NextResponse.json(
        { error: "That location is not one of yours. Ask the owner." },
        { status: 403 }
      );
    case "cannot_manage_that_role":
      return NextResponse.json(
        { error: "Only the owner can change a manager or the owner." },
        { status: 403 }
      );
    case "not_assigned_to_you":
      return NextResponse.json(
        { error: "This one is not assigned to you. Ask the owner or a manager." },
        { status: 403 }
      );
    case "missing_permission":
      return NextResponse.json(
        { error: "Your role does not allow this. Ask the owner or a manager." },
        { status: 403 }
      );
    case "outside_setup_access":
      return NextResponse.json(
        { error: "Your setup access covers products and stock only. Ask the owner for anything else." },
        { status: 403 }
      );
    default:
      return NextResponse.json(
        { error: "You do not have access to this business." },
        { status: 403 }
      );
  }
}

/** When the check itself could not run on an enforced route: refuse. */
export function checkUnavailable(): NextResponse {
  return NextResponse.json(
    { error: "We could not check your access just now. Tap again in a moment." },
    { status: 503 }
  );
}
