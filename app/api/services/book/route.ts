import { createHash } from "node:crypto";
import { fitsWindow, hoursFields } from "@/lib/services/public-hours";
// Public booking from Customer Web. No account, no download (SRV-005).
// The slot is held by a database exclusion constraint, so a customer who
// loses a race is told plainly rather than silently double-booked.

import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase";
import { effectiveAccess } from "@/lib/domains/entitlements";
import { normalizePhone } from "@/lib/auth/phone";
import { withAuthority } from "@/lib/authority/with-authority";
import { businessStatus } from "@/lib/authority/business-status";
import { bookingPath, createBookingLink } from "@/lib/services/booking-link";

interface Body {
  /** Round 4, S3: a home visit, seats in a class, or a quotation request. */
  kind?: "home" | "class" | "quote";
  classSessionId?: string;
  seats?: number;
  detail?: { occasion?: string; date?: string; people?: string; where?: string; note?: string };
  /** Inspiration photos for a quotation request, JPEG base64, up to 3. */
  photos?: string[];
  slug?: string;
  clientRef?: string;
  itemId?: string;
  membershipId?: string;
  scheduledStart?: string;
  customerName?: string;
  customerPhone?: string;
  serviceAddress?: string;
  /** Which place, when the business has more than one (round 4, S1). */
  locationId?: string;
  /** "Anything we should know?", kept on the booking for whoever does it. */
  note?: string;
  /** "Send me offers on WhatsApp", unticked unless they tick it. */
  marketingOptIn?: boolean;
  /** The Discover click that brought them, if one did (round 3, P1). */
  discoverRef?: string;
}

async function handlePOST(request: NextRequest) {
  let body: Body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "That did not go through. Tap again." }, { status: 400 });
  }

  const kind = body.kind === "home" || body.kind === "class" || body.kind === "quote" ? body.kind : null;
  if (!body.slug || !body.itemId || (!body.scheduledStart && kind !== "quote" && kind !== "class")) {
    return NextResponse.json({ error: "Pick a service and a time." }, { status: 422 });
  }
  const name = (body.customerName ?? "").trim();
  if (name.length < 2) {
    return NextResponse.json(
      { error: "Tell the business your name so they know who is coming." },
      { status: 422 }
    );
  }
  const phone = normalizePhone(body.customerPhone ?? "");
  if (!phone.ok) {
    return NextResponse.json({ error: phone.error }, { status: 422 });
  }

  const db = supabaseServer();
  const { data: business } = await db
    .from("business")
    .select("id, name")
    .eq("shop_slug", body.slug)
    .maybeSingle();
  if (!business) {
    return NextResponse.json(
      { error: "This booking link is not active. Check with the business." },
      { status: 404 }
    );
  }

  // A suspended or closed business takes no new bookings (Phase 1 step 1f).
  if ((await businessStatus(business.id)) !== "active") {
    return NextResponse.json(
      { error: "This business is not taking bookings on Ascend right now." },
      { status: 403 }
    );
  }

  // The page is gated the same way, but an endpoint is a door of its own,
  // and a business that never took Services must not have its calendar
  // filled through one.
  const access = await effectiveAccess(business.id).catch(() => null);
  if (!access?.capabilities.has("services.bookings")) {
    return NextResponse.json(
      { error: "This business is not taking bookings right now." },
      { status: 404 }
    );
  }

  const { data: item } = await db.from("catalogue_item").select("service_attributes")
    .eq("business_id", business.id).eq("id", body.itemId).eq("kind", "service").eq("active", true).maybeSingle();
  const attrs = item?.service_attributes ?? {};
  const expected = kind === "class" ? "class_session" : kind === "quote" ? "quote_first" : "fixed_slot";
  if (!item || attrs.archived || (attrs.booking_model ?? "fixed_slot") !== expected ||
      (kind === "home" && !attrs.home?.enabled)) {
    return NextResponse.json({ error: "This service has changed. Please choose again." }, { status: 409 });
  }
  if (kind === "class") {
    const { data: session } = await db.from("class_session").select("id").eq("business_id", business.id)
      .eq("item_id", body.itemId).eq("id", body.classSessionId ?? "").maybeSingle();
    if (!session) return NextResponse.json({ error: "Choose a class for this service." }, { status: 409 });
  }
  // Match the displayed branch window before the RPC rechecks time off,
  // conflicts and duration and acquires the database reservation.
  if (expected === "fixed_slot") {
    const start = new Date(body.scheduledStart ?? "");
    if (!Number.isFinite(start.getTime()) || !body.membershipId ||
        (attrs.provider_ids?.length && !attrs.provider_ids.includes(body.membershipId)))
      return NextResponse.json({ error: "Choose an available time." }, { status: 422 });
    const location = kind === "home" ? null : body.locationId || null;
    if (!kind) {
      const { data: places, error } = await db.from("location").select("id")
        .eq("business_id", business.id).eq("active", true);
      if (error || (location ? !places?.some(p => p.id === location) : places?.length))
        return NextResponse.json({ error: "Choose an available location." }, { status: 409 });
    }
    const { data: hours, error } = await db.from("staff_availability").select(hoursFields)
      .eq("business_id", business.id).eq("member.status", "active").eq("membership_id", body.membershipId)
      .eq("day_of_week", start.getUTCDay());
    if (error) return NextResponse.json({ error: "Could not check the schedule. Try again." }, { status: 502 });
    if (!hours?.some(w => fitsWindow(w, location, start.toISOString(), attrs)))
      return NextResponse.json({ error: "That time is unavailable. Choose another time." }, { status: 409 });
  }

  if (kind === "quote" && !body.detail?.date && !body.detail?.note?.trim())
    return NextResponse.json({ error: "Describe the project or choose a date." }, { status: 422 });

  // A public retry must be scoped to the guest and service before it
  // can retrieve a private management link from the shared booking RPCs.
  const clientRef = body.clientRef ? "guest_" + createHash("sha256")
    .update(JSON.stringify([business.id, body.itemId, phone.e164, kind, body.clientRef])).digest("hex") : null;

  // Inspiration photos for a quotation request go to the private reports
  // bucket, filed under the business, before the request names them.
  const uploaded: Array<{ path: string; name: string }> = [];
  if (kind === "quote") {
    const photos = Array.isArray(body.photos) ? body.photos.slice(0, 4) : [];
    if (photos.length > 3) return NextResponse.json({ error: "Three photos are enough. Remove one and send again." }, { status: 422 });
    for (let i = 0; i < photos.length; i += 1) {
      const p = photos[i];
      const bytes = Buffer.from(String(p), "base64");
      if (bytes.byteLength < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes.byteLength > 1_500_000) {
        return NextResponse.json({ error: "One of the photos did not go through. Pick it again and send." }, { status: 422 });
      }
      const path = `${business.id}/request-${crypto.randomUUID()}.jpg`;
      const { error: upError } = await db.storage.from("reports").upload(path, bytes, { contentType: "image/jpeg", upsert: false });
      if (upError) {
        if (uploaded.length) await db.storage.from("reports").remove(uploaded.map((u) => u.path));
        return NextResponse.json({ error: "We could not keep your photos just now. Tap again in a moment." }, { status: 502 });
      }
      uploaded.push({ path, name: `photo-${i + 1}.jpg` });
    }
  }

  const common = { business_id: business.id, item_id: body.itemId, customer_name: name, customer_phone: phone.e164, client_ref: clientRef };
  const { data, error } =
    kind === "class"
      ? await db.rpc("book_class_seats", { p: { ...common, class_session_id: body.classSessionId ?? "", seats: Number(body.seats) || 1 } })
      : kind === "home"
        ? await db.rpc("request_home_booking", {
            p: { ...common, membership_id: body.membershipId ?? "", scheduled_start: body.scheduledStart, service_address: body.serviceAddress ?? "" },
          })
        : kind === "quote"
          ? await db.rpc("request_quote_booking", {
              p: {
                ...common,
                detail: {
                  occasion: (body.detail?.occasion ?? "").slice(0, 60),
                  date: body.detail?.date ?? "",
                  people: (body.detail?.people ?? "").slice(0, 60),
                  where: (body.detail?.where ?? "").slice(0, 160),
                  note: (body.detail?.note ?? "").slice(0, 500),
                  photos: uploaded,
                },
              },
            })
          : await db.rpc("book_service", {
              p: {
                business_id: business.id,
                location_id: body.locationId ?? "",
                item_id: body.itemId,
                membership_id: body.membershipId ?? "",
                scheduled_start: body.scheduledStart,
                customer_name: name,
                customer_phone: phone.e164,
                service_address: body.serviceAddress ?? null,
                client_ref: clientRef,
              },
            });
  if ((error || data?.duplicate) && uploaded.length) await db.storage.from("reports").remove(uploaded.map((u) => u.path));

  if (error) {
    const s3: Array<[RegExp, string, number]> = [
      [/class_full: (\d+)/, `That class is full for that many. ${(/class_full: (\d+)/.exec(error.message) ?? [])[1] ?? "No"} seats are left.`, 409],
      [/class_started|class_not_found/, "That class is no longer open. Pick another.", 409],
      [/seats_out_of_range/, "Book between 1 and 20 seats.", 422],
      [/no_home_service/, "This service is not done at home. Pick one of the places.", 409],
      [/address_needed/, "Tell them where to come: your address, GhanaPost GPS or a landmark.", 422],
      [/date_needed/, "Choose today or a later date.", 422],
      [/brief_needed/, "Describe the project or choose a date.", 422],
      [/not_quote_first/, "This service is booked with a time. Go back and pick one.", 409],
      [/too_many_photos|photo_not_ours/, "One of the photos did not go through. Pick it again and send.", 422],
      [/function .* does not exist|Could not find the function/, "This kind of booking switches on after this week's update. Message the business on WhatsApp for now.", 503],
    ];
    const hit = s3.find(([re]) => re.test(error.message));
    if (hit) return NextResponse.json({ error: hit[1] }, { status: hit[2] });
    if (/slot_taken/.test(error.message)) {
      return NextResponse.json(
        { error: "Someone just took that time. Pick another one." },
        { status: 409 }
      );
    }
    if (/slot_in_past/.test(error.message)) {
      return NextResponse.json(
        { error: "That time has passed. Pick a later one." },
        { status: 409 }
      );
    }
    if (/slot_unavailable/.test(error.message)) {
      return NextResponse.json(
        { error: "That time is not free any more. Pick another one." },
        { status: 409 }
      );
    }
    if (/provider_required|provider_not_on_team/.test(error.message)) {
      return NextResponse.json(
        { error: "Pick who you want to see, then choose a time again." },
        { status: 422 }
      );
    }
    if (/service_unavailable/.test(error.message)) {
      return NextResponse.json(
        { error: "That service is no longer offered. Pick another." },
        { status: 409 }
      );
    }
    return NextResponse.json(
      { error: "We could not book that just now. Tap again in a moment." },
      { status: 500 }
    );
  }

  const { data: record } = await db.from("service_booking")
    .select("status, scheduled_start, scheduled_end, price_quoted, deposit_required, hold_expires_at")
    .eq("id", data.booking_id).eq("business_id", business.id).eq("item_id", body.itemId).maybeSingle();
  if (!record && data.duplicate)
    return NextResponse.json({ error: "Check your previous booking link before trying again." }, { status: 409 });

  // Where it came from (0211): the booking page. Never in the way of the
  // booking itself, and harmless before 0211 adds the column.
  if (data.booking_id) {
    await db.from("service_booking").update({ source: "booking_page" }).eq("id", data.booking_id).is("source", null).then(() => null, () => null);
  }

  // What they told us, and the offers opt-in with the booking as its
  // evidence. Neither is ever in the way of the booking itself.
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 300) : "";
  if (note && data.booking_id && !data.duplicate) {
    await db.from("service_booking").update({ staff_notes: `From the customer: ${note}` }).eq("id", data.booking_id).then(() => null, () => null);
  }
  if (body.marketingOptIn === true && data.booking_id && !data.duplicate) {
    const { data: booked } = await db.from("service_booking").select("customer_id").eq("id", data.booking_id).maybeSingle();
    if (booked?.customer_id) {
      await db
        .rpc("record_consent", {
          p: {
            customer_id: booked.customer_id,
            business_id: business.id,
            purpose: "marketing",
            granted: true,
            channel: "whatsapp",
            source: "booking_page",
            evidence: { service_booking_id: data.booking_id, asked: `Send me offers from ${business.name} on WhatsApp. You can stop anytime.` },
          },
        })
        .then(() => null, () => null);
    }
  }

  // Counted for the Discover promotion that brought them, if one did. Never
  // in the way of the booking itself (round 3, P1).
  const ref = typeof body.discoverRef === "string" ? body.discoverRef : "";
  if (/^[a-f0-9]{32}$/.test(ref) && data.booking_id) {
    await db.rpc("attribute_discover", { p: { ref, step: "booked", business_id: business.id, service_booking_id: data.booking_id } }).then(
      () => null,
      () => null
    );
  }

  // Their own link to the booking (round 4, S2). Before 0151 there is none.
  const managePath = data.booking_id
    ? await createBookingLink(data.booking_id as string, business.id as string).then(bookingPath, () => null)
    : null;

  return NextResponse.json({
    bookingId: data.booking_id,
    managePath,
    status: record?.status ?? data.status,
    scheduledStart: record?.scheduled_start ?? data.scheduled_start,
    scheduledEnd: record?.scheduled_end ?? data.scheduled_end,
    holdUntil: record?.hold_expires_at,
    price: record ? record.price_quoted === null ? null : Number(record.price_quoted) : undefined,
    depositRequired: Number(record ? record.deposit_required ?? 0 : data.deposit_required ?? (kind === "home" ? attrs.deposit_amount : 0) ?? 0),
    reference: `BK-${String(data.booking_id).replace(/-/g, "").slice(0, 6).toUpperCase()}`,
    businessName: business.name,
  });
}

export const POST = withAuthority("services/book", "POST", handlePOST);
