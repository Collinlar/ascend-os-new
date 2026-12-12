// The browser side of Shop visit counting (Shop spec v1.0, 14; 0209). A
// random key kept for this tab's session, never a name or a number. Every
// call is fire-and-forget: counting must never slow or block a customer.

type Kind = "shop_view" | "product_view" | "checkout_start" | "order_placed";

const KEY = (slug: string) => `ascend.shop.visit.${slug}`;

function sessionKey(slug: string): string | null {
  try {
    let key = sessionStorage.getItem(KEY(slug));
    if (!key) {
      key = crypto.randomUUID();
      sessionStorage.setItem(KEY(slug), key);
    }
    return key;
  } catch {
    return null;
  }
}

/** How this visit arrived: a tagged WhatsApp share or QR, Discover, or neither. */
export function visitSource(hadDiscoverRef: boolean): "whatsapp" | "qr" | "discover" | "direct" {
  if (hadDiscoverRef) return "discover";
  try {
    const url = new URL(window.location.href);
    const via = url.searchParams.get("via");
    if (via) {
      url.searchParams.delete("via");
      window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    }
    if (via === "wa") return "whatsapp";
    if (via === "qr") return "qr";
  } catch {
    // fall through
  }
  return "direct";
}

export function countVisit(slug: string, kind: Kind, extra: { ref?: string | null; source?: string } = {}): void {
  const session = sessionKey(slug);
  if (!session) return;
  try {
    fetch("/api/shop/visit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slug, session, kind, ref: extra.ref ?? undefined, source: extra.source }),
      keepalive: true,
    }).catch(() => null);
  } catch {
    // never in the way
  }
}
