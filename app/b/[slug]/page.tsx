import { cache } from "react";
import { loadAppearance, movedShopSlug } from "@/lib/shop/appearance";
import { otherPublicPage, slugForOldBusiness } from "@/lib/shop/other-page";
import { businessStatus } from "@/lib/authority/business-status";
import { loadBookingTerms, termsLines } from "@/lib/services/terms";
import type { Metadata, Viewport } from "next";
import { notFound, redirect } from "next/navigation";
import { supabaseServer } from "@/lib/supabase";
import { effectiveAccess } from "@/lib/domains/entitlements";
import BookingFlow, {
  type BookableService,
  type BookingPlace,
  type Provider,
} from "@/components/services/BookingFlow";
import ReportProblem from "@/components/risk/ReportProblem";

export const dynamic = "force-dynamic";

// The root layout locks zoom, which is right for a till held in a queue and
// wrong for a stranger reading a price on their own phone. Pinch to zoom is
// how a lot of people read anything (WCAG 1.4.4), and this page is for
// somebody who is not our user.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0A0E1A",
};

// Customer Web booking page, opened from a WhatsApp link or QR code. No
// account, no download (SRV-005, CHN-004).

const load = cache(async (slug: string) => {
  try {
    const db = supabaseServer();
    const { data: business } = await db
      .from("business")
      .select("id, name, shop_slug, identity_verification")
      .eq("shop_slug", slug)
      .maybeSingle();
    if (!business || await businessStatus(business.id) !== "active") return null;

    // A booking page is public because its owner asked for one. Every
    // business got a shop_slug the moment it was created, and nothing here
    // ever checked, so thirty businesses that only wanted a till had a
    // live booking page they were never told about and could not take
    // down. A stranger could book their time.
    const access = await effectiveAccess(business.id).catch(() => null);
    if (!access?.capabilities.has("services.bookings")) return null;

    const { data: locations } = await db
      .from("location")
      .select("id, name, address, city")
      .eq("business_id", business.id)
      .eq("active", true)
      .order("created_at");
    const places: BookingPlace[] = (locations ?? []).map((l) => ({
      id: l.id as string,
      name: l.name as string,
      address: (l.address as string) ?? null,
      city: (l.city as string) ?? null,
    }));


    const { data: items } = await db
      .from("catalogue_item")
      .select("id, name, description, base_price, service_attributes, category, photo_url")
      .eq("business_id", business.id)
      .eq("kind", "service")
      .eq("active", true);

    // Only staff with published availability can be booked (SRV-004).
    const { data: availability } = await db
      .from("staff_availability")
      .select("membership_id")
      .eq("business_id", business.id);

    const providerIds = Array.from(
      new Set((availability ?? []).map((a) => a.membership_id as string))
    );

    let providers: Provider[] = [];
    if (providerIds.length > 0) {
      const { data: memberships } = await db
        .from("business_membership")
        .select("id, person:person_id(full_name)")
        .eq("business_id", business.id)
        .in("id", providerIds)
        .eq("status", "active");
      providers = (memberships ?? []).map((m) => ({
        membershipId: m.id as string,
        name:
          (m.person as unknown as { full_name: string } | null)?.full_name ?? "Our team",
      }));
    }

    const services: BookableService[] = (items ?? []).filter(i => !i.service_attributes?.archived).map((item) => {
      const attrs = (item.service_attributes ?? {}) as Record<string, unknown>;
      return {
        id: item.id,
        name: item.name,
        description: item.description,
        price: item.base_price === null ? null : Number(item.base_price),
        durationMinutes: Number(attrs.duration_minutes ?? 60),
        depositAmount: attrs.deposit_amount ? Number(attrs.deposit_amount) : null,
        category: (item.category as string) || null,
        photo: (item.photo_url as string) || null,
        providerIds: Array.isArray(attrs.provider_ids) ? attrs.provider_ids : [],
        fullPayment: attrs.deposit_mode === "full",
        priceFrom: attrs.price_mode === "from",
        // How it is booked, and home service (round 4, S3).
        model: (["class_session", "quote_first"].includes(String(attrs.booking_model)) ? attrs.booking_model : "fixed_slot") as BookableService["model"],
        home: (() => {
          const h = (attrs.home ?? {}) as { enabled?: boolean; travel_fee?: number; areas?: string };
          return h.enabled ? { travelFee: Number(h.travel_fee ?? 0), areas: h.areas ?? "" } : null;
        })(),
      };
    });

    // Upcoming classes for each class service (round 4, S3). None before 0152.
    for (const s of services.filter((x) => x.model === "class_session")) {
      const { data: rows } = await db.rpc("class_sessions", { p_business: business.id, p_item: s.id }).then((r) => r, () => ({ data: [] }));
      s.sessions = ((rows ?? []) as Array<Record<string, unknown>>).map((c) => ({
        id: c.id as string,
        startsAt: c.starts_at as string,
        endsAt: c.ends_at as string,
        seatsLeft: Number(c.seats_left),
        place: (c.place as string) ?? null,
        teacher: (c.teacher as string) ?? null,
      }));
    }

    const [appearance, contact] = await Promise.all([
      loadAppearance(db, business.id),
      db.from("shop_settings").select("contact_line").eq("business_id", business.id).maybeSingle(),
    ]);
    // The free-change window (round 4, S2); null before 0151. The full
    // terms (0213), in the customer's words, when they exist.
    const windowHours = await db.rpc("booking_change_window", { p_business: business.id }).then((r) => (r.error ? null : Number(r.data)), () => null);
    const bt = await loadBookingTerms(business.id).catch(() => null);
    for (const service of services) {
      service.terms = bt?.ready ? termsLines(bt, service.model !== "class_session" && Boolean(service.depositAmount)) : [];
    }

    return {
      windowHours,
      look: appearance.live,
      shop: access.capabilities.has("shop.storefront") && !appearance.paused,
      businessName: business.name,
      contact: contact.data?.contact_line ?? "",
      slug: business.shop_slug as string,
      verified: business.identity_verification === "verified",
      about: appearance.live.summary ?? "",
      places,
      services,
      providers,
    };
  } catch {
    return null;
  }
});

// Almost every visit starts as a link pasted into WhatsApp, where the
// preview card is the first thing anybody sees of this business.
export async function generateMetadata({
  params, searchParams,
}: {
  searchParams: { service?: string };
  params: { slug: string };
}): Promise<Metadata> {
  const data = await load(params.slug);
  if (!data) return { title: "Booking page not found" };

  const selected = data.services.find(s => s.id === searchParams.service);
  if (searchParams.service && !selected) notFound();
  const title = [selected?.name ?? "Services", data.businessName].join(" · ");
  const description = selected?.description || data.about || `Explore services at ${data.businessName}. No account needed.`;
  const image = selected?.photo || data.look.coverUrl || data.look.logoUrl;
  return {
    title, description,
    openGraph: { title, description, type: "website", images: image ? [image] : undefined },
    robots: { index: true, follow: true },
  };
}

export default async function BookingPage({
  params,
  searchParams,
}: {
  params: { slug: string };
  searchParams: { service?: string };
}) {
  const data = await load(params.slug);
  if (!data) {
    // An address this business used before (0209), here or on the older
    // Ascend, whose booking links had the same /b/ form (0230).
    const db = supabaseServer();
    const moved = (await movedShopSlug(db, params.slug).catch(() => null)) ?? (await slugForOldBusiness(db, params.slug).catch(() => null));
    if (moved) redirect(`/b/${moved}`);
    // Takes no bookings, but has a Shop: open that instead.
    const shop = await otherPublicPage(db, params.slug, "bookings");
    if (shop) redirect(shop);
  }
  if (!data || (searchParams.service && !data.services.some(s => s.id === searchParams.service))) notFound();

  return (
    <main className="min-h-screen bg-white">
      <BookingFlow
        slug={data.slug}
        businessName={data.businessName}
        verified={data.verified}
        about={data.about}
        contact={data.contact}
        look={data.look}
        shop={data.shop}
        places={data.places}
        services={data.services}
        providers={data.providers}
        windowHours={data.windowHours}
        initialServiceId={searchParams.service ?? null}
      />
      {/* Clear of the booking button, which is fixed to the foot of the page. */}
      <div className="mx-auto max-w-md px-6 pb-36 lg:max-w-5xl">
        <ReportProblem source="booking" slug={data.slug} businessName={data.businessName} />
      </div>
    </main>
  );
}
