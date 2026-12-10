// Whether a business's tills show its services (0198). The owner's choice
// wins; until they make one, it follows the kind of business: places that
// sell their time (salons, repairs, firms) show services at the counter,
// shops do not. A business that has not said what it is keeps services on,
// as tills did before, so nothing disappears unasked.

const SERVICE_LED = new Set(["appointment_service", "field_service", "professional_firm"]);
const GOODS_LED = new Set(["walk_in_retail", "online_seller", "multi_channel"]);

export function servicesShowByKind(archetype: string | null | undefined): boolean {
  if (archetype && GOODS_LED.has(archetype)) return false;
  if (archetype && SERVICE_LED.has(archetype)) return true;
  return true;
}

export function tillShowsServices(choice: boolean | null | undefined, archetype: string | null | undefined): boolean {
  return typeof choice === "boolean" ? choice : servicesShowByKind(archetype);
}

/** How the kind of business reads to an owner. */
export function kindLabel(archetype: string | null | undefined): string | null {
  switch (archetype) {
    case "walk_in_retail": return "a shop";
    case "online_seller": return "an online shop";
    case "multi_channel": return "a shop that sells in several places";
    case "appointment_service": return "a business that takes bookings";
    case "field_service": return "a business that works on site";
    case "professional_firm": return "a professional firm";
    default: return null;
  }
}
