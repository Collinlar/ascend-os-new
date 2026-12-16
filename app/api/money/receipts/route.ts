// Receipts kept against money records (Ascend Money spec v1.0, 7.2 and 9;
// MO27; 0216): an expense, a bill, a bill payment or money in.
//
//   POST {action: "attach"}  a photo (JPEG, PNG, WebP; the phone shrinks it
//                            first) or a PDF up to 4 MB, as base64. The file
//                            is checked by its first bytes, not its name,
//                            stored in the private 'money-receipts' bucket
//                            under the business's own folder, then recorded
//                            by attach_money_receipt. If that refuses, the
//                            file is deleted again.
//   POST {action: "remove"}  takes a receipt off (remove_money_receipt) and
//                            deletes the file.
//   GET ?businessId&id       a two-minute private link to look at it.
//
// Attaching a receipt never makes a record more certain than it was: a
// receipt is evidence for a person to read, not a confirmation.

import { randomUUID } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase";
import { withAuthority } from "@/lib/authority/with-authority";
import { currentPersonId } from "@/lib/auth/session";
import { resolveAuthority } from "@/lib/authority/context";
import { purchasingActor, readBody } from "@/lib/inventory/purchasing-route";
import { moneyError } from "@/lib/money-route";
import { RECEIPT_OWNERS, type ReceiptOwner } from "@/lib/reporting/money-bills";

export const dynamic = "force-dynamic";

const BUCKET = "money-receipts";
const MAX_BYTES = 4_000_000;
const UUID = /^[0-9a-f-]{36}$/;

function sniff(b: Buffer): { type: string; ext: string } | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { type: "image/jpeg", ext: "jpg" };
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { type: "image/png", ext: "png" };
  if (b.length > 12 && b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") return { type: "image/webp", ext: "webp" };
  if (b.length > 5 && b.toString("latin1", 0, 5) === "%PDF-") return { type: "application/pdf", ext: "pdf" };
  return null;
}

interface Body {
  action?: string;
  businessId?: string;
  ownerType?: string;
  ownerId?: string;
  attachmentId?: string;
  base64?: string;
}

async function handlePOST(request: NextRequest) {
  const body = await readBody<Body>(request);
  if (!body) return NextResponse.json({ error: "That file did not reach us. Try a smaller photo." }, { status: 400 });
  const who = await purchasingActor(body.businessId);
  if (who.error) return who.error;
  const db = supabaseServer();

  if (body.action === "remove") {
    const { data, error } = await db.rpc("remove_money_receipt", {
      p: { business_id: body.businessId, actor_membership_id: who.membershipId, attachment_id: body.attachmentId ?? "" },
    });
    if (error) return moneyError(error, "remove_money_receipt");
    await db.storage.from(BUCKET).remove([String(data.storage_path)]);
    return NextResponse.json({ removed: true });
  }

  if (body.action !== "attach") return NextResponse.json({ error: "That did not go through. Refresh and try again." }, { status: 422 });
  const ownerType = body.ownerType as ReceiptOwner;
  if (!RECEIPT_OWNERS.has(ownerType) || !UUID.test(body.ownerId ?? "")) {
    return NextResponse.json({ error: "We could not find that record. Refresh and try again." }, { status: 404 });
  }
  const bytes = Buffer.from(String(body.base64 ?? ""), "base64");
  if (bytes.length === 0) return NextResponse.json({ error: "That file was empty. Pick the photo again." }, { status: 422 });
  if (bytes.length > MAX_BYTES) return NextResponse.json({ error: "That file is too big. Use a photo, or a PDF under 4 MB." }, { status: 413 });
  const kind = sniff(bytes);
  if (!kind) return NextResponse.json({ error: "Use a photo (JPEG, PNG or WebP) or a PDF." }, { status: 415 });

  const path = `${body.businessId}/${ownerType}/${body.ownerId}/${randomUUID()}.${kind.ext}`;
  const { error: upError } = await db.storage.from(BUCKET).upload(path, bytes, { contentType: kind.type, upsert: false });
  if (upError) {
    console.error("money receipt upload failed:", upError.message);
    return NextResponse.json({ error: "We could not keep that receipt just now. Try again in a moment." }, { status: 503 });
  }
  const { data, error } = await db.rpc("attach_money_receipt", {
    p: {
      business_id: body.businessId,
      actor_membership_id: who.membershipId,
      owner_type: ownerType,
      owner_id: body.ownerId,
      storage_path: path,
      media_type: kind.type,
      bytes: bytes.length,
    },
  });
  if (error) {
    await db.storage.from(BUCKET).remove([path]);
    return moneyError(error, "attach_money_receipt");
  }
  return NextResponse.json({ attachmentId: data.attachment_id, mediaType: kind.type });
}

async function handleGET(request: NextRequest) {
  const businessId = request.nextUrl.searchParams.get("businessId") ?? "";
  const id = request.nextUrl.searchParams.get("id") ?? "";
  const personId = await currentPersonId();
  if (!personId) return NextResponse.json({ error: "Your session timed out. Verify your WhatsApp number to continue." }, { status: 401 });
  if (!UUID.test(businessId) || !UUID.test(id)) return NextResponse.json({ error: "We could not find that receipt." }, { status: 404 });
  const ctx = await resolveAuthority(personId, businessId).catch(() => null);
  if (!ctx?.active || !(ctx.permissions.has("payments.view") || ctx.permissions.has("*"))) {
    return NextResponse.json({ error: "You do not have permission to view this information." }, { status: 403 });
  }
  const db = supabaseServer();
  const { data: a } = await db
    .from("money_attachment")
    .select("storage_path, owner_type, owner_id")
    .eq("id", id)
    .eq("business_id", businessId)
    .is("removed_at", null)
    .maybeSingle();
  if (!a) return NextResponse.json({ error: "We could not find that receipt. It may have been taken off." }, { status: 404 });

  // A member limited to some places sees receipts for those places only.
  const scope = ctx.locationScope;
  if (scope && scope.length > 0) {
    const loc = await ownerLocation(a.owner_type as ReceiptOwner, a.owner_id as string);
    if (!loc || !scope.includes(loc)) return NextResponse.json({ error: "You do not have permission to view this information." }, { status: 403 });
  }
  const { data: signed } = await db.storage.from(BUCKET).createSignedUrl(String(a.storage_path), 120);
  if (!signed?.signedUrl) return NextResponse.json({ error: "We could not open that receipt just now. Try again in a moment." }, { status: 503 });
  return NextResponse.redirect(signed.signedUrl, { status: 302, headers: { "Cache-Control": "no-store" } });
}

async function ownerLocation(type: ReceiptOwner, id: string): Promise<string | null> {
  const db = supabaseServer();
  if (type === "bill_payment") {
    const { data } = await db.from("bill_payment").select("bill:bill_id(location_id)").eq("id", id).maybeSingle();
    const bill = Array.isArray(data?.bill) ? data?.bill[0] : data?.bill;
    return (bill as { location_id: string | null } | null)?.location_id ?? null;
  }
  const table = type === "expense" ? "expense" : type === "bill" ? "bill" : "other_money_in";
  const { data } = await db.from(table).select("location_id").eq("id", id).maybeSingle();
  return (data?.location_id as string | null) ?? null;
}

export const POST = withAuthority("money/receipts", "POST", handlePOST);
export const GET = withAuthority("money/receipts", "GET", handleGET);
