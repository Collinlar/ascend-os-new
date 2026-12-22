// What every API route requires, in one place (Phase 1, step 1b).
//
// Each route and method names what kind of caller it serves and, for members
// of a business, which permissions earn it (any one of the list is enough)
// and which capabilities the business must hold. Permissions come from the
// catalogue in migration 0074 and the role matrix Collins approved on
// 14 Nov 2026 (docs/planning/2026-11-foundation-alignment/PHASE_1_PLAN.md).
//
// While Phase 1 is in shadow mode this table does not refuse anything: the
// authority check logs what it WOULD decide and the route runs as before.
// Where the table and a route's own hand-written check disagree, the shadow
// log shows it, and that is the point of running it before enforcing.
//
// `gap` marks a route the catalogue has no fitting permission for yet. It is
// checked for membership only, and listed so the missing permission is
// decided rather than guessed.

import { OFFICE_ACTIONS } from "@/lib/office/access";

export type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/** The high-risk permissions (risk = 'high' in the 0074 catalogue). A route
 *  action that uses one of these and succeeds is written to audit_log. */
export const HIGH_RISK: ReadonlySet<string> = new Set([
  "refunds.approve",
  "prices.change",
  "settlement.change_destination",
  "staff.manage",
  "roles.change",
  "data.export",
  "external_access.authorize",
  "business.settings",
]);

/** Where the business a request acts on comes from. */
export type BusinessFrom =
  | "active" // the business the person is currently working in
  | "body" // body.businessId
  | "query" // ?businessId=
  | { table: string; param: string } // the business that owns /[param]
  | { table: string; bodyField: string }; // the business that owns the record named in the body

export interface MemberRule {
  /** Any one of these permissions is enough. Empty means membership only. */
  permission?: string[];
  /** The business must hold at least one of these capabilities. */
  capability?: string[];
  /** When the person holds only this "assigned" permission (and none of the
   *  others in the list), the record the route acts on must be assigned to
   *  them: its `column` must be their membership. */
  assigned?: { permission: string; column: string };
  /** When the membership the request changes (named by `bodyField`) has one
   *  of the `elevated` roles, the person must also hold `requires`. A
   *  manager can manage staff, but not another manager or the owner. */
  target?: { bodyField: string; elevated: string[]; requires: string };
  /** Where the route names the location it acts on (locationId in the body
   *  or the query). A member limited to certain locations is refused
   *  outside them (Identity spec 3, Phase 1 step 1e). */
  location?: "body" | "query";
  /** The person must have confirmed a fresh WhatsApp code in the last 10
   *  minutes (signing in counts). For the most sensitive actions
   *  (Identity spec 5, PHASE_1_PLAN.md 3.9). */
  stepUp?: boolean;
  gap?: string;
}

export type Policy =
  | { kind: "public"; why: string }
  | { kind: "session"; why: string }
  | { kind: "webhook"; why: string }
  | { kind: "cron"; why: string }
  | { kind: "device"; why: string }
  | { kind: "admin"; why: string; /** A sales person (0196) may call it too. */ sales?: boolean }
  | ({
      kind: "member";
      business: BusinessFrom;
      /** For routes that do several things, the rule per body.action. */
      byAction?: Record<string, MemberRule>;
      /** For a rule that depends on the request body. */
      when?: (body: Record<string, unknown>) => MemberRule | "public" | null;
    } & MemberRule);

const member = (
  business: BusinessFrom,
  rule: MemberRule & Pick<Extract<Policy, { kind: "member" }>, "byAction" | "when"> = {}
): Policy => ({ kind: "member", business, ...rule });

// Office actions: the capability side comes from lib/office/access.ts so the
// two tables cannot drift; the permission side is added here.
const officeCap = (action: string) => {
  const caps = OFFICE_ACTIONS[action];
  return caps ? [...caps] : undefined;
};

// Changing a manager or the owner needs roles.change, which only owners hold.
const MANAGED = { bodyField: "membershipId", elevated: ["owner", "manager"], requires: "roles.change" };

export const ROUTE_POLICY: Record<string, Partial<Record<Method, Policy>>> = {
  // ----- signing in, and choosing a business -----
  "auth/request-otp": { POST: { kind: "public", why: "Asking for a sign-in code" } },
  "auth/verify-otp": { POST: { kind: "public", why: "Signing in with a code" } },
  "auth/signout": { POST: { kind: "public", why: "Signing out; harmless without a session" } },
  // Choosing which business to open: you must be a member of it.
  "auth/current-business": { POST: member("body") },
  // Round 7, F2: a field partner's sign-up link, and the owner crediting
  // the partner who brought them (the database checks business.settings).
  start: { GET: { kind: "public", why: "A field partner's sign-up link: remembers the Agent ID, then opens sign-up" } },
  // Round 7, F3: a partner asks to do the setup of a business they brought.
  "field/setup": { POST: { kind: "session", why: "A field partner asking to do a setup, or taking the ask back; partner, business and window checked in the database" } },
  "business/attribution": { POST: member("body", { permission: ["business.settings"] }) },
  // The owner sends the Ghana Card, TIN and photos for verification (0229).
  "business/verification": { POST: member("body", { permission: ["business.settings"] }) },
  // The top bar (Modules M1). Membership only: what is waiting, and which
  // of your own places you are looking at.
  attention: { GET: member("active") },
  "business/place": { POST: member("active", { location: "body" }) },
  "auth/step-up": { POST: { kind: "session", why: "Confirming a fresh code for a sensitive action" } },
  "business/create": { POST: { kind: "session", why: "Creating a business makes you its owner" } },
  claim: { POST: { kind: "session", why: "Claiming a package Ascend prepared: makes the business and its quote; the database checks the number is the one it was prepared for" } },
  // Session, not member: a suspended business is refused every change at the
  // member layer, and its appeal must still get through. The database checks
  // that the person owns the business.
  "business/risk-appeal": { POST: { kind: "session", why: "The owner appealing a risk decision; owner checked in the database" } },

  // ----- customer-facing, no account -----
  discover: {
    GET: { kind: "public", why: "Customers searching Discover" },
    POST: { kind: "public", why: "Recording an anonymous Discover click" },
  },
  "services/book": { POST: { kind: "public", why: "A customer booking" } },
  "services/wish": { POST: { kind: "public", why: "A customer asking for a time when nothing fits" } },
  "booking-link": { POST: { kind: "public", why: "A customer moving, cancelling or rating their own booking through its private link; the database checks the window again" } },
  "services/slots": { GET: { kind: "public", why: "A customer choosing a time" } },
  "shop/orders": { POST: { kind: "public", why: "A customer placing an order" } },
  "shop/track": { POST: { kind: "public", why: "A customer finding their own order by its reference and their phone number" } },
  "shop/visit": { POST: { kind: "public", why: "An anonymous step on a Shop visit (viewed, product, checkout, ordered), once per browser session" } },
  report: { POST: { kind: "public", why: "A customer reporting a problem with a business, 3 a day" } },
  "partners/report": { POST: { kind: "public", why: "Anyone reporting a field partner from the verify page, 3 a day; the database decides any pause" } },
  "discover/attribute": { POST: { kind: "public", why: "A shop visit that followed a Discover click, counted for the promotion" } },
  "order-link/report": { POST: { kind: "public", why: "A customer reporting a problem with their order, from its private link, 3 a day" } },
  "order-link/escalate": { POST: { kind: "public", why: "A customer sending their order report on to Ascend, from its private link" } },
  "order-link/receipt": { GET: { kind: "public", why: "A customer opening the receipt for their order, from its private link" } },
  "pos/pair": { POST: { kind: "public", why: "A till pairing with a one-time code" } },

  // ----- machines -----
  "messaging/inbound": {
    GET: { kind: "webhook", why: "WhatsApp verification handshake" },
    POST: { kind: "webhook", why: "Inbound WhatsApp replies (STOP, DELETE) and delivery statuses, shared-token checked" },
  },
  "messaging/email-events": { POST: { kind: "webhook", why: "Email delivery events, Svix signature checked" } },
  "payments/webhook": { POST: { kind: "webhook", why: "Provider confirmation, signature checked" } },
  "internal/relay": {
    GET: { kind: "cron", why: "Outbox relay" },
    POST: { kind: "cron", why: "Outbox relay" },
  },
  "pos/catalogue": { GET: { kind: "device", why: "Paired till, device token" } },
  "pos/customers": { GET: { kind: "device", why: "Paired till, device token: names and phones only" } },
  "pos/equipment": { POST: { kind: "device", why: "Paired till, device token: reports only its own printer and scanner setup" } },
  "pos/refund-request": { POST: { kind: "device", why: "Paired till, device token" } },
  "pos/refunds": { GET: { kind: "device", why: "Paired till, device token: decisions on its own sales' refunds" } },
  "pos/retire": { POST: { kind: "device", why: "Paired till, device token: retires only itself, before becoming another till" } },
  "pos/staff": { GET: { kind: "device", why: "Paired till, device token" } },
  "pos/sync": { POST: { kind: "device", why: "Paired till, device token" } },
  "pos/sync-before-stop": { POST: { kind: "device", why: "Stopped till, its own device token: only sales and shifts it made before the stop, within the lease after it" } },
  "admin/discover": { POST: { kind: "admin", why: "Platform moderation" } },
  "admin/billing": { POST: { kind: "admin", why: "Recording money paid to Ascend and assigning Account Managers; checked again in the database" } },
  "admin/prices": { POST: { kind: "admin", why: "Changing prices and free allowances; checked again in the database, every change kept with its reason" } },
  "admin/partners": { POST: { kind: "admin", why: "Creating, checking and pausing field partners (admins only); checked again in the database" } },
  "admin/setup": { POST: { kind: "admin", why: "Writing and declining setup quotes (admins only); checked again in the database" } },
  "admin/packages": { POST: { kind: "admin", sales: true, why: "Drafting, approving and retiring business solution packages and quoting one to a business (a sales person drafts, quotes and asks for approval; the rest is admins only); checked again in the database" } },
  "admin/sponsors": { POST: { kind: "admin", why: "Sponsor contracts, money received from sponsors, and giving or taking back a sponsored package (admins only); checked again in the database" } },
  "admin/offers": { POST: { kind: "admin", why: "Pausing and resuming offer rules (admins only) and marking prepared services delivered; delivery is checked again in the database" } },
  "admin/messaging": { POST: { kind: "admin", why: "Completing deletion requests and changing messaging limits" } },
  "admin/codes": { POST: { kind: "admin", why: "Marking a sign-in code as sent on WhatsApp by hand (0227); admins and moderators" } },
  "admin/sessions": { POST: { kind: "admin", why: "Signing a person out on every phone and computer (0230); admins and moderators, with a reason" } },
  "admin/verification": {
    GET: { kind: "admin", why: "A two-minute private link to one verification photo (0229)" },
    POST: { kind: "admin", why: "Verifying a business, sending documents back, or taking a verification away (0229); the database allows the admin role only" },
  },
  "admin/risk": { POST: { kind: "admin", why: "The Risk desk: cases, states, restrictions, reports, appeals; each re-checked in the database" } },

  // ----- business setup -----
  "business/product-sets": { POST: member("body", { permission: ["business.settings"] }) },
  "documents/branding": { POST: member("body", { permission: ["business.settings"] }) },
  billing: { POST: member("body", { permission: ["business.settings"] }) },
  "billing/balance": { GET: member("active", { permission: ["business.settings"] }) },
  workflows: { POST: member("body", { permission: ["business.settings"] }) },
  "documents/sample": { GET: member("query", { permission: ["documents.view"], location: "query" }) },
  "devices/pairing-code": {
    POST: member("body", { permission: ["staff.manage"], capability: ["pos.tills"], location: "body" }),
    DELETE: member({ table: "device_registration", bodyField: "deviceId" }, { permission: ["staff.manage"], capability: ["pos.tills"] }),
  },
  // Counting the drawer of a stopped till from the office; owner or manager
  // again in the route, and only for a till that is stopped.
  // Renaming a till; owner or manager again in the route.
  "devices/rename": {
    POST: member({ table: "device_registration", bodyField: "deviceId" }, { permission: ["staff.manage"], capability: ["pos.tills"] }),
  },
  // Recording Mobile, Smart or Counter on an older till; owner or manager
  // again in the route.
  "devices/kind": {
    POST: member({ table: "device_registration", bodyField: "deviceId" }, { permission: ["staff.manage"], capability: ["pos.tills"] }),
  },
  // Whether the tills show services (0198): whoever manages products.
  "devices/till-services": {
    POST: member("body", { permission: ["catalogue.manage"] }),
  },
  "devices/close-shift": {
    POST: member({ table: "pos_shift", bodyField: "shiftId" }, { permission: ["staff.manage"], capability: ["pos.tills"] }),
  },
  // The Mobile App making the owner's own phone a till. Selling on your own
  // phone is pos.sell, so a business that has not been sold till management
  // can still use the free Mobile POS (Mobile App PRD §11, §23).
  "devices/this-phone": {
    GET: { kind: "session", why: "Says whether the signed-in owner or manager may make this phone a till, and for which place; makes nothing" },
    POST: member("body", { permission: ["staff.manage"], capability: ["pos.sell"], location: "body" }),
  },

  // ----- catalogue and stock -----
  "catalogue/items": {
    // Owners and managers only, as the route allows today.
    GET: member("query", { permission: ["catalogue.manage"], capability: ["catalogue.core"], location: "query" }),
    PATCH: member("body", {
      permission: ["catalogue.manage"],
      capability: ["catalogue.core"],
      when: (b) =>
        b.price !== undefined || b.basePrice !== undefined || b.base_price !== undefined
          ? { permission: ["prices.change"] }
          : null,
    }),
  },
  // Round 6, S4: importing from a spreadsheet. Saving stock needs
  // inventory.manage too; the database checks that (0162).
  "catalogue/import": { POST: member("body", { permission: ["catalogue.manage"], capability: ["catalogue.core"] }) },
  // Round 8, R4: Bulk Setup jobs (analyse, remap, cancel).
  setup: { POST: member("body", { permission: ["catalogue.manage"], capability: ["catalogue.core"] }) },
  "setup/report": { GET: member("active", { permission: ["catalogue.manage"], capability: ["catalogue.core"] }) },
  // Bulk changes from the Products list (spec v1.0, 5.1): category, Shop
  // visibility, archive. Prices are not changed here.
  // Ascend's help with existing products' details (spec 9.3). Uses the
  // business's Smart Setup capacity, so setup operators are not given it.
  "catalogue/enrich": { POST: member("body", { permission: ["catalogue.manage"], capability: ["catalogue.core"] }) },
  "catalogue/bulk": { POST: member("body", { permission: ["catalogue.manage"], capability: ["catalogue.core"] }) },
  "catalogue/photo": { POST: member("body", { permission: ["catalogue.manage"], capability: ["catalogue.core"] }) },
  "catalogue/photo-sync": { POST: member("body", { permission: ["catalogue.manage"], capability: ["catalogue.core"] }) },
  "catalogue/barcodes": { POST: member("body", { permission: ["catalogue.manage"], capability: ["catalogue.core"] }) },
  // Stock is kept by POS (inventory.basic) or read by Shop (inventory.connection).
  "catalogue/stock": { POST: member("body", { permission: ["inventory.manage"], capability: ["inventory.basic", "inventory.connection"], location: "body" }) },
  "inventory/rule": { POST: member("body", { permission: ["inventory.manage"], capability: ["inventory.basic", "inventory.connection"] }) },
  "inventory/count": { POST: member("body", { capability: ["inventory.basic", "inventory.connection"], location: "body" }) },
  "inventory/count/decide": { POST: member("body", { permission: ["inventory.manage"], capability: ["inventory.basic", "inventory.connection"] }) },
  // The product list a stock sheet picks from, fetched when it opens.
  "inventory/items": { GET: member("query", { permission: ["inventory.manage"], capability: ["inventory.basic", "inventory.connection"] }) },
  "inventory/receive": { POST: member("body", { permission: ["inventory.manage"], capability: ["inventory.basic", "inventory.connection"], location: "body" }) },
  // Advanced Inventory purchasing (0132): owners and managers only.
  "inventory/supplier": { POST: member("body", { permission: ["inventory.manage"], capability: ["inventory.purchasing"] }) },
  "inventory/order": { POST: member("body", { permission: ["inventory.manage"], capability: ["inventory.purchasing"], location: "body" }) },
  "inventory/order/close": { POST: member("body", { permission: ["inventory.manage"], capability: ["inventory.purchasing"] }) },
  // Paying for a delivery needs stock rights only (0134), like receiving one paid.
  "inventory/receipt/pay": { POST: member("body", { permission: ["inventory.manage"], capability: ["inventory.basic", "inventory.connection"] }) },
  "inventory/reorder-rule": { POST: member("body", { permission: ["inventory.manage"], capability: ["inventory.purchasing"] }) },
  "inventory/place-marks": { POST: member("body", { permission: ["inventory.manage"], capability: ["inventory.purchasing"] }) },
  "inventory/expiry": { POST: member("body", { permission: ["inventory.manage"], capability: ["inventory.expiry"] }) },
  // Advanced Inventory (0131). Sending and calling back need stock rights;
  // anyone at the receiving place may say what arrived.
  "inventory/transfer": { POST: member("body", { permission: ["inventory.manage"], capability: ["inventory.transfers"], location: "body" }) },
  "inventory/transfer/arrived": { POST: member("body", { capability: ["inventory.transfers"], location: "body" }) },
  "inventory/transfer/cancel": { POST: member("body", { permission: ["inventory.manage"], capability: ["inventory.transfers"] }) },
  // Adding a product is for every business that sells, not only a Shop
  // (round 8): a POS-only business adds by hand or from photos too.
  "shop/catalogue": {
    POST: member("body", { permission: ["catalogue.manage"], capability: ["catalogue.core"] }),
  },
  "shop/settings": {
    POST: member("body", { permission: ["business.settings"], capability: ["shop.storefront"] }),
  },
  // What opening the Shop means, for the owner's confirm sheet. Read only.
  "shop/opening": {
    GET: member("query", { permission: ["business.settings"], capability: ["shop.storefront"] }),
  },
  "shop/appearance": {
    POST: member("body", { permission: ["business.settings"], capability: ["shop.storefront"] }),
  },
  "shop/collections": {
    POST: member("body", { permission: ["business.settings"], capability: ["shop.storefront"] }),
  },
  // Owner or manager only: change_shop_slug checks the role again (0209).
  "shop/address": {
    POST: member("body", { permission: ["business.settings"], capability: ["shop.storefront"] }),
  },
  "shop/catalogue-suggest": {
    POST: member("active", { permission: ["catalogue.manage"], capability: ["catalogue.core"] }),
  },

  // ----- customers -----
  // Customer permissions since 0088. Consent is evidence under the Data
  // Protection Act, so recording it is the owner's and managers' (customers.manage).
  // Adding someone by hand; the same record the till and the shop would make.
  customers: { POST: member("active", { permission: ["customers.manage"] }) },
  "customers/import": { POST: member("active", { permission: ["customers.manage"] }) },
  "customers/[id]/consent": {
    POST: member({ table: "customer", param: "id" }, { permission: ["customers.manage"] }),
  },
  // Correcting a name, phone or email: the same people who add customers (0212).
  "customers/[id]/details": {
    POST: member({ table: "customer", param: "id" }, { permission: ["customers.manage"] }),
  },
  "customers/[id]/history": {
    GET: member({ table: "customer", param: "id" }, { permission: ["customers.view"] }),
  },
  // Customers spec v1.0 (0210): anyone who sees a customer may write a note
  // or a follow-up about them; the database decides who edits, assigns and
  // finishes which (writer, owner or manager).
  "customers/[id]/notes": {
    POST: member({ table: "customer", param: "id" }, { permission: ["customers.view"] }),
  },
  "customers/follow-ups": { POST: member("active", { permission: ["customers.view"] }) },
  "customers/search": { GET: member("active", { permission: ["customers.view"] }) },

  // ----- documents and payments -----
  documents: { POST: member("body", { permission: ["documents.create"], capability: ["documents.issue", "documents.core", "documents.receipts"] }) },
  "documents/[id]": { POST: member({ table: "document", param: "id" }, { permission: ["documents.create"] }) },
  "documents/[id]/pdf": { GET: member({ table: "document", param: "id" }, { permission: ["documents.view"] }) },
  // The free register export (Documents spec v1.0, 4.2); the handler checks data.export.
  // Whether an unpaid invoice from the older Ascend is still owed (0233).
  "documents/older/[id]": { POST: member({ table: "old_record", param: "id" }, { permission: ["documents.create"] }) },
  "documents/export": { GET: member("active", { permission: ["data.export"] }) },
  "payments/initiate": {
    // A signed-in member only ever tops up Ascend Balance here, which is
    // billing. Paying a document, booking or order is done by the customer
    // from a link, with no session.
    POST: member("body", {
      permission: ["business.settings"],
      when: (b) => (b.purpose === "balance_topup" ? null : "public"),
    }),
  },
  // Money taken on the day against an order or a booking (0141). The
  // database asks for orders.manage or bookings.manage, whichever it is for.
  "payments/record": { POST: member("active", { permission: ["orders.manage", "bookings.manage"] }) },
  // Record expense in Money (0205): owners, managers and accountants. Never
  // Office's capability: writing down your own spending is free.
  "money/expense": { POST: member("body", { permission: ["payments.view"] }) },
  // Money in that is not a sale, bills and receipts (0216): owners, managers
  // and accountants, as Record expense. Cancelling a bill is for the owner or
  // a manager. Each database function checks again, with the member's places.
  "money/money-in": { POST: member("body", { permission: ["payments.view"] }) },
  "money/bills": {
    POST: member("body", {
      permission: ["payments.view"],
      byAction: {
        record: { permission: ["payments.view"] },
        pay: { permission: ["payments.view"] },
        dispute: { permission: ["payments.view"] },
        undispute: { permission: ["payments.view"] },
        cancel: { permission: ["approvals.decide"] },
      },
    }),
  },
  "money/receipts": {
    POST: member("body", { permission: ["payments.view"] }),
    GET: member("query", { permission: ["payments.view"] }),
  },
  // The free Money exports (spec 12.2); the handler checks data.export.
  "money/export": { GET: member("active", { permission: ["data.export"] }) },
  "payments/refund": { POST: member({ table: "payment", bodyField: "paymentId" }, { permission: ["refunds.approve"] }) },

  // ----- shop orders -----
  // The customer's tracking link and replies to their reports (R5); the
  // database asks for orders.manage again on a reply.
  "shop/orders/[id]/customer": {
    POST: member({ table: "shop_order", param: "id" }, {
      permission: ["orders.manage", "orders.manage_assigned"],
      capability: ["shop.orders"],
      assigned: { permission: "orders.manage_assigned", column: "assigned_membership_id" },
    }),
  },
  "shop/orders/[id]": {
    POST: member({ table: "shop_order", param: "id" }, {
      permission: ["orders.manage", "orders.manage_assigned"],
      capability: ["shop.orders"],
      assigned: { permission: "orders.manage_assigned", column: "assigned_membership_id" },
    }),
  },

  // ----- services -----
  "services/offerings": {
    GET: member("active", { capability: ["services.bookings"], gap: "Reading what is offered; every member can today" }),
    POST: member("body", { permission: ["catalogue.manage"], capability: ["services.bookings"] }),
    PATCH: member("body", { permission: ["catalogue.manage"], capability: ["services.bookings"] }),
  },
  "services/availability": {
    // A provider manages their own hours; anyone's needs bookings.manage. The
    // "own" half is contextual and stays with the route until step 1c.
    POST: member("body", { permission: ["bookings.manage", "bookings.manage_assigned"], capability: ["services.basic_availability"] }),
    DELETE: member({ table: "staff_time_off", bodyField: "timeOffId" }, { permission: ["bookings.manage", "bookings.manage_assigned"], capability: ["services.basic_availability"] }),
  },
  // A booking the business enters itself (Services spec v1.0, 6.2; 0211).
  // record_manual_booking checks bookings.manage again, or
  // bookings.manage_assigned for work given to the person entering it.
  "services/bookings": {
    GET: member("query", { permission: ["bookings.manage", "bookings.manage_assigned"], capability: ["services.bookings"] }),
    POST: member("body", { permission: ["bookings.manage", "bookings.manage_assigned"], capability: ["services.bookings"] }),
  },
  "services/bookings/[id]": {
    POST: member({ table: "service_booking", param: "id" }, {
      permission: ["bookings.manage", "bookings.manage_assigned"],
      capability: ["services.bookings"],
      assigned: { permission: "bookings.manage_assigned", column: "assigned_membership_id" },
    }),
  },
  // The customer's booking link and a deposit returned (round 4, S2); the
  // database asks for bookings.manage again on a return.
  "services/bookings/[id]/customer": {
    POST: member({ table: "service_booking", param: "id" }, {
      permission: ["bookings.manage", "bookings.manage_assigned"],
      capability: ["services.bookings"],
      assigned: { permission: "bookings.manage_assigned", column: "assigned_membership_id" },
    }),
  },
  // Cancel, decide the money, move, plan payments (0213). cancel_booking and
  // reschedule_booking allow bookings.manage_assigned on your own booking;
  // decide_booking_money and set_booking_payment_plan need bookings.manage.
  "services/bookings/[id]/manage": {
    POST: member({ table: "service_booking", param: "id" }, {
      permission: ["bookings.manage", "bookings.manage_assigned"],
      capability: ["services.bookings"],
      assigned: { permission: "bookings.manage_assigned", column: "assigned_membership_id" },
    }),
  },
  "services/classes": {
    POST: member("body", { permission: ["bookings.manage"], capability: ["services.bookings"] }),
  },
  "services/booking-settings": {
    POST: member("body", { permission: ["bookings.manage", "business.settings"], capability: ["services.bookings"] }),
  },

  // ----- team -----
  // A manager manages staff, not another manager or the owner (matrix 3.4).
  "staff/team": {
    POST: member("body", {
      permission: ["staff.manage"],
      when: (b) => (b.roleKey === "manager" ? { permission: ["roles.change"] } : null),
    }),
    DELETE: member("body", { permission: ["staff.manage"], target: MANAGED }),
  },
  "staff/pin": {
    // The team's PIN salts, to check a new PIN is nobody else's (lib/team/pin-clash).
    GET: member("query", { permission: ["staff.manage"] }),
    POST: member("body", { permission: ["staff.manage"], target: MANAGED }),
    DELETE: member("body", { permission: ["staff.manage"], target: MANAGED }),
  },

  // ----- office -----
  "office/actions": {
    POST: member("active", {
      byAction: {
        attendance: { permission: ["attendance.own"], capability: officeCap("attendance") },
        complete_task: { permission: ["tasks.own"], capability: officeCap("complete_task") },
        move_task: { permission: ["tasks.own"], capability: officeCap("move_task") },
        // Owner or manager, checked in the database (office_runs_the_place, 0208).
        update_task: { capability: officeCap("update_task"), gap: "No work-management permission yet (work.manage)" },
        task_history: { permission: ["tasks.own"], capability: officeCap("task_history") },
        correct_attendance: { permission: ["staff.manage"], capability: officeCap("correct_attendance") },
        save_routine: { capability: officeCap("save_routine"), gap: "No work-management permission yet (work.manage)" },
        start_routine: { permission: ["tasks.own"], capability: officeCap("start_routine") },
        create_task: { capability: officeCap("create_task"), gap: "No work-management permission yet (work.manage)" },
        create_project: { capability: officeCap("create_project"), gap: "No work-management permission yet (work.manage)" },
        // Owner or manager, or the project's own owner, checked in the database (0217).
        update_project: { capability: officeCap("update_project"), gap: "No work-management permission yet (work.manage)" },
        set_milestone: { capability: officeCap("set_milestone"), gap: "No work-management permission yet (work.manage)" },
        comment_task: { permission: ["tasks.own"], capability: officeCap("comment_task") },
        request_attendance_fix: { permission: ["attendance.own"], capability: officeCap("request_attendance_fix") },
        withdraw_request: { permission: ["attendance.own"], capability: officeCap("withdraw_request") },
        // Planning shifts: owner or manager, checked in the database (0217).
        save_shift: { permission: ["staff.manage"], capability: officeCap("save_shift") },
        cancel_shift: { permission: ["staff.manage"], capability: officeCap("cancel_shift") },
        publish_schedule: { permission: ["staff.manage"], capability: officeCap("publish_schedule") },
        acknowledge_shifts: { permission: ["attendance.own"], capability: officeCap("acknowledge_shifts") },
        decide_approval: { permission: ["approvals.decide", "refunds.approve"], capability: officeCap("decide_approval") },
        request_leave: { permission: ["attendance.own"], capability: officeCap("request_leave") },
        request_purchase: { permission: ["tasks.own"], capability: officeCap("request_purchase") },
        submit_expense: { permission: ["tasks.own"], capability: officeCap("submit_expense") },
        assign_booking: { permission: ["bookings.manage"], capability: officeCap("assign_booking") },
        change_role: { permission: ["staff.manage", "roles.change"], capability: officeCap("change_role") },
        save_location: { permission: ["business.settings"] },
      },
    }),
  },

  // ----- reports (round 8, R1) -----
  // The free raw export of a period's sales; the handler checks data.export
  // and the place scope itself, whatever the group setting.
  "reports/export": { GET: member("active", { permission: ["data.export"] }) },
  // Sales spec v1.0, 6.2: the register as CSV, free, for whoever may export.
  "sales/export": { GET: member("active", { permission: ["data.export"] }) },
  // R2: making an advanced report (reports.view) and marking products do not
  // reorder (inventory.manage); the handler checks which by action, and the
  // database checks again. A report's own rows as a CSV, free.
  "reports/advanced": { POST: member("active", { permission: ["reports.view", "inventory.manage"] }) },
  "reports/advanced/raw": { GET: member("active", { permission: ["reports.view"] }) },

  // ----- growth and readiness -----
  "discover/promote": { POST: member("active", { permission: ["campaigns.send"], capability: ["discover.listing"] }) },
  "discover/visibility": { POST: member("active", { permission: ["campaigns.send"], capability: ["discover.listing", "services.bookings", "shop.storefront"] }) },
  "readiness/mot": { POST: member("active", { permission: ["reports.view"], capability: ["readiness.score"] }) },
  sharing: {
    // Sharing the business record outside it needs a fresh code (step-up).
    POST: member("active", { permission: ["external_access.authorize"], capability: ["readiness.score"], stepUp: true }),
    DELETE: member("active", { permission: ["external_access.authorize"], capability: ["readiness.score"] }),
  },
};

/** What each signed-in page requires. Pages not listed need only a session.
 *  /pos is not here: the till is a device, authenticated by its device token
 *  and a cashier PIN through the pos/* routes, not by a browser session. */
export const PAGE_POLICY: Record<string, MemberRule> = {
  "/orders": { permission: ["orders.manage", "orders.manage_assigned"], capability: ["shop.orders"] },
  "/sales": { permission: ["sales.view"] },
  "/money": { permission: ["payments.view"] },
  "/bookings": { permission: ["bookings.manage", "bookings.manage_assigned"], capability: ["services.bookings"] },
  // Services spec v1.0, 3: the Overview is for whoever handles bookings or
  // what is offered; the catalogue is for whoever manages what is offered.
  "/services": { permission: ["bookings.manage", "bookings.manage_assigned", "catalogue.manage"], capability: ["services.bookings"] },
  "/services/catalogue": { permission: ["catalogue.manage"], capability: ["services.bookings"] },
  "/services/settings": { permission: ["bookings.manage", "business.settings"], capability: ["services.bookings"] },
  "/bookings/new": { permission: ["bookings.manage", "bookings.manage_assigned"], capability: ["services.bookings"] },
  "/documents": { permission: ["documents.view"], capability: ["documents.issue"] },
  "/customers": { permission: ["customers.view"], capability: ["customers.core", "customers.basic"] },
  "/customers/import": { permission: ["customers.manage"], capability: ["customers.core", "customers.basic"] },
  "/products": { permission: ["catalogue.manage"], capability: ["catalogue.core"] },
  "/products/add": { permission: ["catalogue.manage"], capability: ["catalogue.core"] },
  "/products/photos": { permission: ["catalogue.manage"], capability: ["catalogue.core"] },
  "/products/barcodes": { permission: ["catalogue.manage"], capability: ["catalogue.core"] },
  "/products/barcodes/labels": { permission: ["catalogue.manage"], capability: ["catalogue.core"] },
  "/products/import": { permission: ["catalogue.manage"], capability: ["catalogue.core"] },
  "/products/setup": { permission: ["catalogue.manage"], capability: ["catalogue.core"] },
  "/products/categories": { permission: ["catalogue.manage"], capability: ["catalogue.core"] },
  // Asking for help is the owner's (the API checks business.settings); the
  // page shows anyone who manages products where a request stands.
  "/products/add/help": { permission: ["catalogue.manage"], capability: ["catalogue.core"] },
  "/products/ready": { permission: ["catalogue.manage"], capability: ["catalogue.core"] },
  "/inventory/count": { capability: ["inventory.basic", "inventory.connection"] },
  "/inventory/arrivals": { capability: ["inventory.transfers"] },
  "/inventory": { permission: ["inventory.manage"], capability: ["inventory.basic", "inventory.connection"] },
  "/shop": { permission: ["catalogue.manage"], capability: ["shop.storefront"] },
  "/devices": { permission: ["staff.manage"], capability: ["pos.tills"] },
  "/availability": { permission: ["bookings.manage", "bookings.manage_assigned"], capability: ["services.basic_availability"] },
  "/team": { permission: ["staff.manage"], capability: ["people.cashiers", "people.core"] },
  // Business settings (Office spec v1.0, 4.1): places and the activity
  // history, moved out of Team. The page shows each part only to who holds it.
  "/settings": { permission: ["business.settings", "staff.manage"] },
  // Checkout settings (Devices spec 13): what the tills offer.
  "/settings/checkout": { permission: ["catalogue.manage", "staff.manage"] },
  "/work/approvals": { capability: ["office.work", "work.approvals", "pos.refunds"] },
  "/work/routines": { capability: ["office.work", "work.core", "office.basic_attendance", "office.basic_shifts", "office.basic_order_assignment", "people.provider_assignment"] },
  "/team/attendance": { permission: ["staff.manage"], capability: ["office.work", "office.basic_attendance"] },
  // Office spec v1.0, 8.3: everyone sees their own shifts and time off;
  // planning and deciding is shown only to who runs the place.
  "/team/schedule": { permission: ["attendance.own"], capability: ["office.work"] },
  "/team/time-off": { permission: ["attendance.own"], capability: ["office.work"] },
  // Projects (6.3), part of the Office set.
  "/work/projects": { capability: ["office.work", "work.core"] },
  "/work/board": { capability: ["office.work", "work.core", "office.basic_attendance", "office.basic_shifts", "office.basic_order_assignment", "people.provider_assignment"] },
  "/work": { capability: ["office.work", "office.basic_attendance", "office.basic_shifts", "office.basic_order_assignment", "people.provider_assignment"] },
  "/promote": { permission: ["campaigns.send"], capability: ["discover.listing"] },
  // Growth (Growth spec v1.0, 4.2): campaigns and visibility for whoever may
  // start campaigns on a business with Discover; the overview also for an
  // owner whose business is not on Discover yet, who gets the free steps.
  "/growth/campaigns": { permission: ["campaigns.send"], capability: ["discover.listing"] },
  "/growth/visibility": { permission: ["campaigns.send"], capability: ["discover.listing", "services.bookings", "shop.storefront"] },
  "/readiness": { permission: ["reports.view"], capability: ["readiness.score"] },
  // Verification (0229): every business, no product needed; the owner sends.
  "/settings/verification": { permission: ["business.settings"] },
  "/sharing": { permission: ["external_access.authorize"], capability: ["readiness.score"] },
  "/billing": { permission: ["business.settings"] },
  // Explore services (Commercial Simplification, section 5.4): whoever may
  // buy for the business, never a cashier.
  "/explore": { permission: ["business.settings"] },
  "/automation": { permission: ["business.settings"] },
  "/growth": { permission: ["campaigns.send", "business.settings"] },
  // Reports (round 8, R1): owners, managers and accountants.
  "/reports": { permission: ["reports.view"] },
  "/reports/summaries": { permission: ["reports.view"] },
  "/reports/advanced": { permission: ["reports.view"] },
};
