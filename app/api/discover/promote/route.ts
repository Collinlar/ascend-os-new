// Merchant-facing Discover management: start a campaign, pause one, keep a
// Create campaign draft (0218), or appeal a suspension.

import { NextRequest, NextResponse } from "next/server";
import { deniedByDatabase } from "@/lib/authority/denied";
import { currentPersonId } from "@/lib/auth/session";
import { activeMembership } from "@/lib/auth/active-business";
import { supabaseServer } from "@/lib/supabase";
import { withAuthority } from "@/lib/authority/with-authority";
import { cleanDraft } from "@/lib/growth/draft";

interface Body {
  action?: "start_campaign" | "pause_campaign" | "resume_campaign" | "appeal" | "create_campaign" | "estimate" | "fix_listing" | "save_draft" | "discard_draft";
  /** save_draft (0218): what the merchant chose so far, and the version it was read at. */
  draft?: unknown;
  draftVersion?: number;
  /** fix_listing (round 3, P3): take the flagged words out, or say it was edited. */
  removeFlagged?: boolean;
  /** appeal (round 3, P3): up to three files, as base64, PDF, JPG or PNG. */
  evidence?: Array<{ name?: string; type?: string; base64?: string }>;
  listingId?: string;
  // New campaign (round 3, P2)
  kind?: string;
  dailyBudget?: number;
  days?: number;
  placeIds?: string[];
  radiusKm?: number;
  interests?: string[];
  category?: string | null;
  campaignId?: string;
  budget?: number;
  note?: string;
}

async function handlePOST(request: NextRequest) {
  const personId = await currentPersonId();
  if (!personId) {
    return NextResponse.json(
      { error: "Your session timed out. Verify your WhatsApp number to continue." },
      { status: 401 }
    );
  }

  let body: Body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "That did not go through. Tap again." }, { status: 400 });
  }

  const db = supabaseServer();
  const membership = await activeMembership<{ id: string; business_id: string; role: { key: string } | null }>(personId, "id, business_id, role:role_id(key)");
  if (!membership) {
    return NextResponse.json(
      { error: "You do not have access to a business yet." },
      { status: 403 }
    );
  }
  const roleKey = (membership.role as unknown as { key: string } | null)?.key;
  if (roleKey !== "owner" && roleKey !== "manager") {
    return NextResponse.json(
      { error: "Only the owner or a manager can spend on promotion." },
      { status: 403 }
    );
  }

  // What a campaign like this is likely to reach (decision 3): only from
  // at least 10 campaigns in the same category over 60 days.
  if (body.action === "estimate") {
    const { data } = await db.rpc("promotion_estimate", {
      p_category: body.category ?? null,
      p_daily: Number(body.dailyBudget) || 0,
      p_days: Number(body.days) || 0,
    });
    return NextResponse.json({ estimate: data ?? null });
  }

  // The Create campaign draft, kept on the server so it follows the
  // business to another phone or a cleared browser (Growth spec v1.0, 6.1;
  // 0218). Saving names the version it was read at; when another device
  // saved since, nothing is overwritten and the newer draft comes back.
  if (body.action === "save_draft") {
    const draft = cleanDraft(body.draft);
    if (!draft) return NextResponse.json({ error: "That draft did not save. Tap again." }, { status: 422 });
    const { data, error } = await db.rpc("save_campaign_draft", {
      p: {
        business_id: membership.business_id,
        membership_id: membership.id,
        base_version: Math.max(0, Math.round(Number(body.draftVersion) || 0)),
        payload: draft,
      },
    });
    if (error) {
      if (/Could not find the function|function .* does not exist/.test(error.message)) {
        return NextResponse.json({ error: "Drafts are kept on this device until this week's update." }, { status: 503 });
      }
      return NextResponse.json({ error: "Your draft did not save just now. It is still on this screen." }, { status: 500 });
    }
    const out = data as { saved: boolean; version: number; payload?: unknown };
    if (!out.saved) {
      return NextResponse.json({ saved: false, version: out.version, draft: cleanDraft(out.payload) }, { status: 409 });
    }
    return NextResponse.json({ saved: true, version: out.version });
  }

  if (body.action === "discard_draft") {
    await db.from("campaign_draft").delete().eq("business_id", membership.business_id);
    return NextResponse.json({ discarded: true });
  }

  // A new campaign, sent for review (round 3, P2). The database checks the
  // permission, the listing, the places and the Balance again.
  if (process.env.DISCOVER_PAID_ENABLED !== "true" &&
      (body.action === "create_campaign" || body.action === "start_campaign" || body.action === "resume_campaign")) {
    return NextResponse.json({ error: "Paid placements are on hold while we check audience reach." }, { status: 409 });
  }
  if (body.action === "create_campaign") {
    const { data, error } = await db.rpc("create_campaign", {
      p: {
        business_id: membership.business_id,
        actor_membership_id: membership.id,
        listing_id: body.listingId ?? "",
        kind: body.kind ?? "",
        daily_budget: Number(body.dailyBudget) || 0,
        days: Number(body.days) || 0,
        place_ids: Array.isArray(body.placeIds) ? body.placeIds.slice(0, 20) : [],
        radius_km: Number(body.radiusKm) || 5,
        interests: Array.isArray(body.interests) ? body.interests.map((w) => String(w).slice(0, 30)).slice(0, 8) : [],
      },
    });
    if (error) {
      const denied = deniedByDatabase(error);
      if (denied) return denied;
      const said: Array<[RegExp, string, number]> = [
        // 0204: the whole budget has to be within the available Balance,
        // the figure Billing shows, after what other campaigns hold.
        [/insufficient_balance/, "Your available Balance does not cover this campaign's full budget. Top up, or choose a smaller budget.", 422],
        [/listing_not_eligible/, "This listing is not showing on Discover right now, so it cannot be promoted yet.", 409],
        [/listing_not_found/, "Choose what to promote.", 422],
        [/kind_mismatch/, "That does not match the kind of boost. Pick the product, service or shop again.", 422],
        [/places_needed/, "Choose at least one of your shops.", 422],
        [/location_boost_one_place/, "A Location Boost is for one branch. Choose one.", 422],
        [/daily_budget_invalid/, "A daily budget is between GHS 5 and GHS 1,000.", 422],
        [/days_invalid/, "Choose 3, 5, 7, 14 or 30 days.", 422],
        [/too_many_interests/, "Keep it to 8 things people look for.", 422],
        [/restricted_discover/, "Promotion is paused for this business by Ascend.", 403],
        [/Could not find the function|function .* does not exist/, "New campaigns switch on after this week's update.", 503],
      ];
      const hit = said.find(([re]) => re.test(error.message));
      return NextResponse.json(
        { error: hit ? hit[1] : "We could not send this campaign just now. Tap again in a moment." },
        { status: hit ? hit[2] : 500 }
      );
    }
    // Submitted: the draft has become the campaign, on every device.
    await db.from("campaign_draft").delete().eq("business_id", membership.business_id);
    return NextResponse.json({ campaignId: (data as { campaign_id: string }).campaign_id, most: (data as { most: number }).most });
  }

  // The old one-step start (0026) skipped review and checked only the
  // Balance total. Nothing in Ascend calls it since Create campaign
  // (round 3, P2); it is closed so a campaign cannot bypass review or the
  // available-Balance check (Growth spec v1.0, 7.2 and 8.2).
  if (body.action === "start_campaign") {
    return NextResponse.json({ error: "Campaigns now start from Create campaign in Growth, with Ascend's review." }, { status: 410 });
  }

  if (body.action === "pause_campaign") {
    if (!body.campaignId) {
      return NextResponse.json({ error: "Pick a campaign." }, { status: 422 });
    }
    const { data: campaign } = await db
      .from("discover_campaign")
      .select("id, business_id")
      .eq("id", body.campaignId)
      .maybeSingle();
    if (!campaign || campaign.business_id !== membership.business_id) {
      return NextResponse.json({ error: "We could not find that campaign." }, { status: 404 });
    }
    await db.from("discover_campaign").update({ status: "paused" }).eq("id", campaign.id);
    return NextResponse.json({ paused: true });
  }

  // Resume what the business paused (round 3, P1): only while the listing
  // may be shown, budget is left and the end date has not passed.
  if (body.action === "resume_campaign") {
    if (!body.campaignId) return NextResponse.json({ error: "Pick a campaign." }, { status: 422 });
    const { data: campaign } = await db
      .from("discover_campaign")
      .select("id, business_id, status, budget, spent, ends_at, listing:listing_id(status)")
      .eq("id", body.campaignId)
      .maybeSingle();
    if (!campaign || campaign.business_id !== membership.business_id) {
      return NextResponse.json({ error: "We could not find that campaign." }, { status: 404 });
    }
    if (campaign.status !== "paused") {
      return NextResponse.json({ error: "Only a paused campaign can be resumed." }, { status: 409 });
    }
    if ((campaign.listing as unknown as { status: string } | null)?.status !== "eligible") {
      return NextResponse.json({ error: "This listing is not showing on Discover right now, so it cannot be promoted." }, { status: 409 });
    }
    if (Number(campaign.spent) >= Number(campaign.budget)) {
      return NextResponse.json({ error: "The budget for this campaign is used up. Start a new one instead." }, { status: 409 });
    }
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Accra" });
    if (campaign.ends_at && (campaign.ends_at as string) < today) {
      return NextResponse.json({ error: "This campaign has ended. Start a new one instead." }, { status: 409 });
    }
    // A paused campaign holds nothing (balance_pots counts running and
    // submitted ones); resuming holds what it may still spend again, so that
    // has to be available, as for a new campaign (Growth spec v1.0, 9.2).
    const { data: pots } = await db.rpc("balance_pots", { p_business: membership.business_id });
    const left = Number(campaign.budget) - Number(campaign.spent);
    if (pots && Number((pots as { available?: number }).available ?? 0) < left) {
      return NextResponse.json(
        { error: `Resuming needs GHS ${left.toFixed(2)} available in your Balance for what this campaign may still spend. Top up in Billing, then resume it.` },
        { status: 422 }
      );
    }
    await db.from("discover_campaign").update({ status: "running" }).eq("id", campaign.id).eq("status", "paused");
    return NextResponse.json({ resumed: true });
  }

  // "Needs a change" (round 3, P3): the database checks catalogue.manage.
  if (body.action === "fix_listing") {
    const { data: listing } = await db.from("discover_listing").select("id, business_id").eq("id", body.listingId ?? "").maybeSingle();
    if (!listing || listing.business_id !== membership.business_id) {
      return NextResponse.json({ error: "We could not find that listing." }, { status: 404 });
    }
    const { error } = await db.rpc("fix_listing", {
      p: { business_id: membership.business_id, actor_membership_id: membership.id, listing_id: listing.id, remove_flagged: body.removeFlagged === true },
    });
    if (error) {
      const denied = deniedByDatabase(error);
      if (denied) return denied;
      return NextResponse.json(
        { error: /no_change_asked/.test(error.message) ? "Nothing on this listing needs a change." : "That did not go through. Tap again in a moment." },
        { status: /no_change_asked/.test(error.message) ? 409 : 500 }
      );
    }
    return NextResponse.json({ resubmitted: true });
  }

  if (body.action === "appeal") {
    if (!body.listingId || !(body.note ?? "").trim()) {
      return NextResponse.json(
        { error: "Tell us what you want us to reconsider." },
        { status: 422 }
      );
    }
    const { data: listing } = await db
      .from("discover_listing")
      .select("id, business_id")
      .eq("id", body.listingId)
      .maybeSingle();
    if (!listing || listing.business_id !== membership.business_id) {
      return NextResponse.json({ error: "We could not find that listing." }, { status: 404 });
    }

    // Evidence (round 3, P3): up to three files, kept private, read only by
    // Ascend's reviewers through short-lived links.
    const files = Array.isArray(body.evidence) ? body.evidence.slice(0, 4) : [];
    if (files.length > 3) return NextResponse.json({ error: "Three files are enough. Remove one and send again." }, { status: 422 });
    const EXT: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" };
    const uploaded: Array<{ path: string; name: string; size: number }> = [];
    for (const f of files) {
      const ext = EXT[f.type ?? ""];
      const bytes = Buffer.from(String(f.base64 ?? ""), "base64");
      if (!ext || bytes.byteLength === 0) {
        return NextResponse.json({ error: "Attach a PDF, JPG or PNG." }, { status: 422 });
      }
      if (bytes.byteLength > 2 * 1024 * 1024) {
        return NextResponse.json({ error: `${f.name ?? "That file"} is over 2 MB. Attach a smaller copy.` }, { status: 422 });
      }
      const path = `${membership.business_id}/appeal-${crypto.randomUUID()}.${ext}`;
      const { error: upError } = await db.storage.from("reports").upload(path, bytes, { contentType: f.type, upsert: false });
      if (upError) {
        if (uploaded.length) await db.storage.from("reports").remove(uploaded.map((u) => u.path));
        return NextResponse.json({ error: "Your file did not upload. Try again in a moment." }, { status: 502 });
      }
      uploaded.push({ path, name: String(f.name ?? `evidence.${ext}`).slice(0, 80), size: bytes.byteLength });
    }

    const { error } = await db.rpc("appeal_listing", {
      p: {
        listing_id: listing.id,
        note: body.note,
        actor_membership_id: membership.id,
        evidence: uploaded,
      },
    });
    if (error && uploaded.length) await db.storage.from("reports").remove(uploaded.map((u) => u.path));
    if (error) {
      if (/nothing_to_appeal/.test(error.message)) {
        return NextResponse.json(
          { error: "This listing is not suspended, so there is nothing to appeal." },
          { status: 409 }
        );
      }
      return NextResponse.json(
        { error: "We could not send your appeal. Tap again in a moment." },
        { status: 500 }
      );
    }
    return NextResponse.json({ appealed: true });
  }

  return NextResponse.json({ error: "That is not an action we handle." }, { status: 422 });
}

export const POST = withAuthority("discover/promote", "POST", handlePOST);
