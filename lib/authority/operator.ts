// An Ascend operator working in a business (round 6, S2).
//
// The owner lets one of Ascend's staff in for a few days to set things up
// (setup_assignment, 0160). Their membership has the fixed setup_operator
// role: products and stock only. Because most pages and many routes are
// still in shadow mode (enforce.ts), an operator is held to these short
// lists everywhere, whatever is enforced for the business's own team. A
// page or route not listed here refuses an operator, even where it would
// let a cashier through.

export const OPERATOR_ROLE = "setup_operator";

/** Pages an operator may open. Everything else sends them to Products. */
export const OPERATOR_PAGES: ReadonlySet<string> = new Set([
  "/products",
  "/products/add",
  "/products/import",
  "/products/barcodes",
  "/products/barcodes/labels",
  // Tidying categories and bulk changes: what an operator can already do
  // one product at a time through catalogue/items.
  "/products/categories",
  "/inventory",
  "/inventory/count",
  "/inventory/arrivals",
  "/services",
  "/shop",
]);

/** Where an operator lands. */
export const OPERATOR_HOME = "/products";

/** API routes an operator may call. Smart Setup (shop/catalogue-suggest)
 *  is left out on purpose: it spends the owner's units, and the operator's
 *  work is already paid for. */
export const OPERATOR_ROUTES: ReadonlySet<string> = new Set([
  "auth/current-business",
  "business/place",
  "catalogue/items",
  "catalogue/bulk",
  "catalogue/photo",
  "catalogue/import",
  "catalogue/stock",
  "inventory/count",
  "inventory/count/decide",
  "inventory/expiry",
  "inventory/receive",
  "inventory/items",
  "inventory/rule",
  "inventory/place-marks",
  "shop/catalogue",
  "services/offerings",
]);
