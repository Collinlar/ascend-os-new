// Create a document draft, optionally issuing it in the same request.
// Session-guarded and membership-scoped.

import { NextRequest, NextResponse } from "next/server";
import { currentPersonId } from "@/lib/auth/session";
import { supabaseServer } from "@/lib/supabase";
import { createDraft, issueDocument, type DocumentLine } from "@/lib/domains/documents";
import type { DocumentType } from "@/lib/domains/types";
import { withAuthority } from "@/lib/authority/with-authority";
import { defaultTermsApply, termsClash } from "@/lib/documents/terms";

// A receipt is not made here (Documents spec v1.0, 5): a till sale makes its
// own, and recording a payment on an invoice makes one for that payment. A
// receipt with no payment behind it would claim money nobody recorded.
const CREATABLE: DocumentType[] = [
  "quotation",
  "proforma",
  "invoice",
  "purchase_order",
  // Made from an invoice or a Shop order, never from nothing (round 2,
  // decision 3): it says what left the shop against what was agreed.
  "delivery_note",
];

/** What a new document can be started from (round 2, R1). */
type SourceKind = "sale" | "shop_order" | "service_booking" | "invoice" | "copy" | "old_record";
const SOURCE_TABLE: Record<"sale" | "shop_order" | "service_booking", string> = {
  sale: "sale",
  shop_order: "shop_order",
  service_booking: "service_booking",
};
const DAY = /^\d{4}-\d{2}-\d{2}$/;

interface Body {
  businessId?: string;
  type?: DocumentType;
  customerName?: string;
  customerPhone?: string;
  customerEmail?: string;
  /** Purchase orders only: who the business is buying from. */
  supplierName?: string;
  supplierPhone?: string;
  lines?: Array<{
    itemId?: string | null;
    description?: string;
    quantity?: number;
    /** Null or missing: no price given. Allowed only on a purchase order, where it is "to be confirmed". */
    unitPrice?: number | null;
    /** Free of charge on purpose: the zero is meant. */
    free?: boolean;
  }>;
  /** The merchant saw that the terms name a different number of days than the date, and kept them. */
  termsConfirmed?: boolean;
  dueDate?: string;
  /** Quotations: the date the price stops standing. */
  validUntil?: string;
  /** A customer picked from the customer list, used as it is. */
  customerId?: string;
  /** A note printed on the document (terms, delivery, thanks). */
  note?: string;
  /** What this document was started from. */
  source?: { type?: SourceKind; id?: string } | null;
  issueNow?: boolean;
  /** How Ascend sends it when issued; empty is "PDF only". Default: every channel the customer has. */
  sendBy?: Array<"whatsapp" | "email">;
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

  const type = body.type ?? "invoice";
  if (type === "receipt") {
    return NextResponse.json(
      { error: "A receipt is made when a payment is recorded. Open the invoice and record the payment, or find the till sale's receipt." },
      { status: 422 }
    );
  }
  if (!body.businessId || !CREATABLE.includes(type)) {
    return NextResponse.json(
      { error: "Pick what kind of document you are creating." },
      { status: 422 }
    );
  }

  // A line needs a quantity and something to call itself, which is either
  // its own wording or a catalogue item that supplies one.
  const rawLines = (body.lines ?? [])
    .map((l) => ({
      itemId: typeof l.itemId === "string" && l.itemId ? l.itemId : null,
      description: (l.description ?? "").trim(),
      quantity: Number(l.quantity) || 0,
      free: l.free === true,
      // Unknown stays unknown: a missing price is never read as zero.
      unitPrice:
        l.free === true
          ? 0
          : l.unitPrice === null || l.unitPrice === undefined || !Number.isFinite(Number(l.unitPrice)) || Number(l.unitPrice) < 0
            ? null
            : Number(l.unitPrice),
    }))
    .filter((l) => l.quantity > 0 && (l.description.length > 0 || l.itemId));

  if (rawLines.length === 0) {
    return NextResponse.json(
      { error: "Add at least one line with a description and quantity." },
      { status: 422 }
    );
  }

  const db = supabaseServer();
  const { data: membership } = await db
    .from("business_membership")
    .select("id")
    .eq("business_id", body.businessId)
    .eq("person_id", personId)
    .eq("status", "active")
    .maybeSingle();
  if (!membership) {
    return NextResponse.json(
      { error: "You do not have access to this business." },
      { status: 403 }
    );
  }

  // Resolve the catalogue links. The item has to belong to this business:
  // the service-role client bypasses RLS, so an id from the request is not
  // evidence of anything until it has been checked here.
  //
  // The name comes from the catalogue so a document says what the business
  // actually sells. The price comes from the request, because a merchant
  // discounts, rounds and negotiates, and a document that silently
  // overwrote what they typed would be worse than useless.
  const wantedIds = Array.from(
    new Set(rawLines.map((l) => l.itemId).filter((id): id is string => Boolean(id)))
  );

  const catalogue = new Map<string, { name: string; basePrice: number | null }>();
  if (wantedIds.length > 0) {
    const { data: items } = await db
      .from("catalogue_item")
      .select("id, name, base_price")
      .eq("business_id", body.businessId)
      .in("id", wantedIds);
    for (const item of items ?? []) {
      catalogue.set(item.id, {
        name: item.name,
        basePrice: item.base_price === null ? null : Number(item.base_price),
      });
    }
  }

  // The price is the one the merchant gave. A line with none is refused,
  // except on a purchase order, where it is kept as "to be confirmed"; and a
  // zero is kept only when the line is marked free of charge (spec 6.4).
  const priced = type !== "delivery_note";
  const lines: DocumentLine[] = rawLines.map((l) => {
    const item = l.itemId ? catalogue.get(l.itemId) : undefined;
    const description = item?.name ?? l.description;
    const toConfirm = priced && type === "purchase_order" && l.unitPrice === null;
    const unitPrice = l.unitPrice ?? 0;
    return {
      // An id that did not resolve is dropped rather than stored. A link
      // that points nowhere is worse than no link, because everything
      // downstream would trust it.
      itemId: item ? l.itemId : null,
      description,
      quantity: l.quantity,
      unitPrice,
      lineTotal: Math.round(l.quantity * unitPrice * 100) / 100,
      ...(l.free ? { free: true } : {}),
      ...(toConfirm ? { priceState: "to_confirm" as const } : {}),
    };
  });
  if (priced && type !== "purchase_order") {
    const missing = rawLines.findIndex((l) => l.unitPrice === null);
    if (missing >= 0) {
      return NextResponse.json(
        { error: `${lines[missing].description || "A line"} has no price. Add one, or mark it free of charge.` },
        { status: 422 }
      );
    }
    if (rawLines.every((l) => l.unitPrice === 0) && !rawLines.every((l) => l.free)) {
      return NextResponse.json(
        { error: "Every line is priced at zero. Add the prices, or mark the lines free of charge." },
        { status: 422 }
      );
    }
  }

  if (lines.some((l) => !l.description)) {
    return NextResponse.json(
      { error: "One of those lines has nothing to charge for. Add a description." },
      { status: 422 }
    );
  }

  // Where it was started from. Every id is checked against this business,
  // because the service-role client trusts whatever it is handed.
  let source: { type: "sale" | "shop_order" | "service_booking"; id: string } | null = null;
  let convertedFrom: string | null = null;
  let oldRecord: string | null = null;
  const sourceType = body.source?.type;
  const sourceId = typeof body.source?.id === "string" ? body.source.id : "";
  if (sourceType && sourceId) {
    if (sourceType === "sale" || sourceType === "shop_order" || sourceType === "service_booking") {
      const { data: row } = await db
        .from(SOURCE_TABLE[sourceType])
        .select("id")
        .eq("business_id", body.businessId)
        .eq("id", sourceId)
        .maybeSingle();
      if (!row) {
        return NextResponse.json({ error: "We could not find what you started this from. Pick it again." }, { status: 422 });
      }
      // Quotations and purchase orders are not part of a sale; only the
      // documents that settle or describe one join it.
      if (type !== "quotation" && type !== "purchase_order") source = { type: sourceType, id: sourceId };
    } else if (sourceType === "old_record") {
      // An unpaid invoice from the older Ascend that is still owed (0233).
      // The new invoice is an ordinary one; the old record points to it.
      const { data: row } = await db
        .from("old_record")
        .select("id, kind, state, answer, document_id")
        .eq("business_id", body.businessId)
        .eq("id", sourceId)
        .maybeSingle();
      if (!row || row.kind !== "invoice" || row.state !== "pending" || type !== "invoice") {
        return NextResponse.json({ error: "We could not find that older invoice. Open it again from Older records." }, { status: 422 });
      }
      if (row.answer) {
        return NextResponse.json(
          {
            error: row.document_id ? "This older invoice already has a new one. Open it rather than make a second." : "This older invoice is marked not owed. Change that answer first.",
            ...(row.document_id ? { existingId: row.document_id } : {}),
          },
          { status: 409 }
        );
      }
      oldRecord = row.id;
    } else if (sourceType === "invoice" || sourceType === "copy") {
      const { data: row } = await db
        .from("document")
        .select("id, type, status")
        .eq("business_id", body.businessId)
        .eq("id", sourceId)
        .maybeSingle();
      if (!row) {
        return NextResponse.json({ error: "We could not find that document. Pick it again." }, { status: 422 });
      }
      // A copy borrows the lines and the customer; it carries no link.
      if (sourceType === "invoice") {
        if (row.type !== "invoice" || row.status === "draft") {
          return NextResponse.json({ error: "Pick an invoice that has been sent." }, { status: 422 });
        }
        if (type === "delivery_note") convertedFrom = row.id;
      }
    }
  }
  // A document of this kind already issued from the same sale, order or
  // booking is opened, not made again (spec 5 and D29).
  if (source && (type === "invoice" || type === "proforma")) {
    const { data: existing } = await db
      .from("document")
      .select("id, number")
      .eq("business_id", body.businessId)
      .eq("type", type)
      .eq("source_entity_type", source.type)
      .eq("source_entity_id", source.id)
      .not("number", "is", null)
      .neq("status", "cancelled")
      .limit(1)
      .maybeSingle();
    if (existing) {
      return NextResponse.json(
        { error: `This already has ${type} ${existing.number}. Open it rather than make a second one.`, existingId: existing.id },
        { status: 409 }
      );
    }
  }

  if (type === "delivery_note" && !convertedFrom && source?.type !== "shop_order") {
    return NextResponse.json(
      { error: "A delivery note is made from an invoice or a Shop order. Pick one to start from." },
      { status: 422 }
    );
  }

  const validUntil = body.validUntil && DAY.test(body.validUntil) ? body.validUntil : undefined;
  const dueDate = body.dueDate && DAY.test(body.dueDate) ? body.dueDate : undefined;

  // Terms that name a number of days must agree with the document's own
  // date, or the merchant must have seen the difference and kept them (D13).
  if (body.issueNow && (type === "invoice" || type === "purchase_order") && !body.termsConfirmed) {
    const { data: look } = await db.from("document_branding").select("footer_note").eq("business_id", body.businessId).maybeSingle();
    const terms = [body.note ?? "", defaultTermsApply(type) ? ((look?.footer_note as string | null) ?? "") : ""].join(" ");
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Accra" });
    if (termsClash(type, terms, today, dueDate ?? null)) {
      return NextResponse.json(
        { error: "The terms name a different number of days than the date on this document. Change one, or confirm the terms are right." },
        { status: 422 }
      );
    }
  }

  // A purchase order faces the other way: it is addressed to a supplier
  // and never to a customer, which the schema enforces (0054).
  let supplierId: string | undefined;
  if (type === "purchase_order") {
    const supplierName = body.supplierName?.trim();
    if (!supplierName) {
      return NextResponse.json(
        { error: "Say who you are ordering from." },
        { status: 422 }
      );
    }
    // Matched on the name the merchant typed, case and spacing ignored, so
    // ordering from Melcom twice does not create two Melcoms and split the
    // purchase history down the middle.
    const { data: existing } = await db
      .from("supplier")
      .select("id")
      .eq("business_id", body.businessId)
      .eq("active", true)
      .ilike("name", supplierName)
      .maybeSingle();

    if (existing) {
      supplierId = existing.id;
    } else {
      const { data: created, error: supplierError } = await db
        .from("supplier")
        .insert({
          business_id: body.businessId,
          name: supplierName,
          phone_e164: body.supplierPhone?.trim() || null,
        })
        .select("id")
        .single();
      if (supplierError || !created) {
        return NextResponse.json(
          { error: "We could not save that supplier. Tap again in a moment." },
          { status: 500 }
        );
      }
      supplierId = created.id;
    }
  }

  // Reuse the shared customer record rather than creating a parallel one
  // (CAP-003).
  let customerId: string | undefined;
  if (body.customerId && type !== "purchase_order") {
    const { data: known } = await db
      .from("customer")
      .select("id")
      .eq("business_id", body.businessId)
      .eq("id", body.customerId)
      .maybeSingle();
    if (!known) {
      return NextResponse.json({ error: "We could not find that customer. Pick them again." }, { status: 422 });
    }
    customerId = known.id;
  }
  const phone = body.customerPhone?.trim();
  const email = body.customerEmail?.trim() || null;
  const name = body.customerName?.trim();
  if (!customerId && name && type !== "purchase_order") {
    // One way in, shared with Shop and Services (0064). Documents used to
    // do its own lookup here on the raw phone string, which is how the same
    // person ended up as two customer records on one business.
    const { data: found, error: customerError } = await db.rpc(
      "find_or_create_customer",
      {
        p: {
          business_id: body.businessId,
          name,
          phone: phone ?? "",
          email: email ?? "",
          created_via: "documents",
        },
      }
    );
    if (customerError) {
      console.error("customer lookup failed:", customerError.message);
      return NextResponse.json(
        { error: "We could not save that customer. Tap again in a moment." },
        { status: 500 }
      );
    }
    customerId = (found?.customer_id as string) ?? undefined;
  }

  try {
    const documentId = await createDraft({
      businessId: body.businessId,
      customerId,
      supplierId,
      type,
      // A delivery note carries quantities only; it never prices anything.
      lines: type === "delivery_note" ? lines.map((l) => ({ ...l, unitPrice: 0, lineTotal: 0 })) : lines,
      // On a purchase order the date is when it should be delivered.
      dueDate: type === "invoice" || type === "purchase_order" ? dueDate : undefined,
      validUntil: type === "quotation" || type === "proforma" ? validUntil : undefined,
      source,
      convertedFrom,
      note: body.note ?? null,
      createdBy: membership.id,
    });

    // Joined before it is sent, so two people answering at once cannot send
    // the customer the same bill twice. The one that lost is cancelled.
    if (oldRecord) {
      const { error: answerError } = await db.rpc("answer_old_invoice", {
        p: { business_id: body.businessId, actor_membership_id: membership.id, record_id: oldRecord, answer: "owed", document_id: documentId },
      });
      if (answerError) {
        await db.from("document").update({ status: "cancelled" }).eq("id", documentId).eq("business_id", body.businessId).is("number", null);
        return NextResponse.json({ error: "Somebody answered this older invoice just now. Open it again to see what they chose." }, { status: 409 });
      }
    }

    // A quotation made from a quote-first request answers it (round 4,
    // S3): the booking is marked quoted and the customer sees it on their
    // booking link once it is issued. Any other booking is left alone.
    if (type === "quotation" && sourceType === "service_booking" && sourceId) {
      await db
        .rpc("link_booking_quotation", { p: { business_id: body.businessId, actor_membership_id: membership.id, booking_id: sourceId, document_id: documentId } })
        .then(() => null, () => null);
    }

    if (body.issueNow) {
      const channels = Array.isArray(body.sendBy)
        ? body.sendBy.filter((c): c is "whatsapp" | "email" => c === "whatsapp" || c === "email")
        : undefined;
      const issued = await issueDocument(documentId, membership.id, channels);
      return NextResponse.json({ documentId, number: issued.number, issued: true, delivery: issued.delivery });
    }

    return NextResponse.json({ documentId, issued: false });
  } catch {
    return NextResponse.json(
      { error: "We could not save this document just now. Tap again in a moment." },
      { status: 500 }
    );
  }
}

export const POST = withAuthority("documents", "POST", handlePOST);
