import type { IconName } from "@/components/shell/icons";
import type { AuthorityContext } from "@/lib/authority/context";

export function homeAccess(ctx: AuthorityContext, place: string | null) {
  const limited = !!ctx.locationScope?.length;
  if (!ctx.active || (limited && (!place || !ctx.locationScope!.includes(place)))) return null;
  const can = (p: string) => ctx.permissions.has(p) || ctx.permissions.has("*");
  const has = (key: string) => ctx.capabilities.has(key);
  const manage = ctx.role !== "cashier" && ctx.role !== "setup_operator";
  const business = manage && !limited;
  const bookings = manage && has("services.bookings") && can("bookings.manage");
  const assigned = !bookings && manage && has("services.bookings") && can("bookings.manage_assigned") && !!ctx.membershipId;
  const docs = business && has("documents.issue") && can("documents.view");
  return {
    reports: manage && can("reports.view"),
    sales: manage && can("sales.view"),
    money: manage && can("payments.view"),
    settings: business && can("business.settings"),
    pos: has("pos.sell") && can("sales.create") && (manage || ctx.role === "cashier"),
    products: business && has("catalogue.core") && can("catalogue.manage"),
    inventory: manage && (has("inventory.basic") || has("inventory.connection")) && can("inventory.manage"),
    expiry: business && has("inventory.expiry") && can("inventory.manage"),
    devices: manage && has("pos.tills") && can("staff.manage"),
    orders: business && has("shop.orders") && can("orders.manage"),
    shop: business && has("shop.storefront") && can("catalogue.manage"),
    bookings: bookings || assigned,
    own: assigned ? ctx.membershipId : null,
    docs, invoice: docs && can("documents.create"),
    customers: business && (has("customers.core") || has("customers.basic")) && can("customers.view"),
    writable: ctx.businessStatus === "active",
  };
}

type Access = NonNullable<ReturnType<typeof homeAccess>>;
export interface Shortcut { label: string; href: string; icon: IconName }

export function shortcuts(a: Access, waiting: number, scheduled: number, invoices: number, soldInPerson: boolean) {
  const links: (Shortcut & { rank: number })[] = [];
  const add = (rank: number, label: string, href: string, icon: IconName) => links.push({ rank, label, href, icon });
  if (a.orders) add(waiting ? 100 : 45, "Manage orders", "/orders", "inbox");
  if (a.bookings) add(scheduled ? 90 : 55, "View bookings", "/bookings", "calendar");
  if (a.pos && a.writable) add(soldInPerson ? 80 : 50, "Make a sale", "/pos", "sell");
  if (a.invoice && a.writable) add(invoices ? 70 : 40, "Create invoice", "/documents/new?type=invoice", "file");
  if (a.bookings && a.writable) add(39, "New booking", "/bookings/new", "plus");
  if (a.products && a.writable) add(38, "Add products", "/products/add", "plus");
  if (a.shop) add(37, "Manage Shop", "/shop", "store");
  if (a.docs && !a.invoice) add(36, "View documents", "/documents", "file");
  if (a.customers) add(35, "Customers", "/customers", "users");
  if (a.inventory) add(30, "View inventory", "/inventory", "box");
  if (a.sales) add(20, "View sales", "/sales", "chart");
  if (a.reports) add(10, "View reports", "/reports", "chart");
  return links.sort((a,b) => b.rank - a.rank).slice(0, 4);
}
