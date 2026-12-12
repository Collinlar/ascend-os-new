import "server-only";

import { originFromRequest } from "@/lib/origin";

// The Shop's public address (Shop spec v1.0, 5.1 and 7). The approved
// branded hostname is still a decision (spec 19); until it is set, the
// address is the host the app is served from. Set SHOP_PUBLIC_ORIGIN (for
// example https://shop.ascendsme.africa) once that host serves /s/[slug],
// and every link, QR code and share message moves with it. Read at run
// time by name, so the value is never written into the build.

export function shopPublicOrigin(): string {
  const name = "SHOP_PUBLIC_ORIGIN";
  const set = (process.env[name] ?? "").trim().replace(/\/+$/, "");
  return /^https?:\/\/[^/\s]+$/.test(set) ? set : originFromRequest();
}

/** The full public address for a slug, or null before there is one. */
export function shopUrlFor(slug: string | null | undefined): string | null {
  const origin = shopPublicOrigin();
  return slug && origin ? `${origin}/s/${slug}` : null;
}

