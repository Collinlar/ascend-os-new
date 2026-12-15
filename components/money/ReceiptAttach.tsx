"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { prepareImage } from "@/lib/images";

// A receipt kept against a money record (spec 7.2, MO27): a phone photo,
// shrunk on the phone so it costs little data but stays readable, or a PDF.
// Private: it opens through a short-lived link only for people who can see
// Money. A receipt is for reading; it does not make the record "confirmed".

type Owner = "expense" | "bill" | "bill_payment" | "other_money_in";

export interface ReceiptItem {
  id: string;
  mediaType: string;
}

const PDF_MAX = 4_000_000;

function toBase64(buf: ArrayBuffer): string {
  let s = "";
  const bytes = new Uint8Array(buf);
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + 0x8000)));
  return btoa(s);
}

export default function ReceiptAttach({
  businessId,
  ownerType,
  ownerId,
  receipts: initial,
  canEdit,
  compact = false,
}: {
  businessId: string;
  ownerType: Owner;
  ownerId: string;
  receipts: ReceiptItem[];
  canEdit: boolean;
  /** One line, for a row in a list. */
  compact?: boolean;
}) {
  const router = useRouter();
  const file = useRef<HTMLInputElement>(null);
  const [receipts, setReceipts] = useState(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function pick(f: File | undefined) {
    if (!f) return;
    setError(null);
    setBusy("Keeping your receipt safe...");
    try {
      let base64: string;
      if (f.type === "application/pdf") {
        if (f.size > PDF_MAX) {
          setError("That PDF is over 4 MB. Take a photo of the receipt instead.");
          return;
        }
        base64 = toBase64(await f.arrayBuffer());
      } else if (f.type.startsWith("image/")) {
        const prepared = await prepareImage(f, { maxEdge: 1600, quality: 0.8 });
        base64 = prepared.base64;
      } else {
        setError("Use a photo of the receipt, or a PDF.");
        return;
      }
      const res = await fetch("/api/money/receipts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "attach", businessId, ownerType, ownerId, base64 }),
        signal: AbortSignal.timeout(60000),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(body.error ?? "We could not keep that receipt just now. Try again in a moment.");
        return;
      }
      setReceipts((r) => [...r, { id: body.attachmentId, mediaType: body.mediaType }]);
      router.refresh();
    } catch {
      setError("The receipt did not reach us. Check your connection and tap again.");
    } finally {
      setBusy(null);
      if (file.current) file.current.value = "";
    }
  }

  async function remove(id: string) {
    setError(null);
    setBusy("Taking it off...");
    try {
      const res = await fetch("/api/money/receipts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "remove", businessId, attachmentId: id }),
        signal: AbortSignal.timeout(20000),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok && res.status !== 404) {
        setError(body.error ?? "That did not go through. Tap again.");
        return;
      }
      setReceipts((r) => r.filter((x) => x.id !== id));
      router.refresh();
    } catch {
      setError("We could not reach Ascend just now. Tap again.");
    } finally {
      setBusy(null);
    }
  }

  const view = (r: ReceiptItem, i: number) => (
    <a
      key={r.id}
      href={`/api/money/receipts?businessId=${businessId}&id=${r.id}`}
      target="_blank"
      rel="noopener noreferrer"
      className="tap inline-flex min-h-[44px] items-center text-[13px] font-semibold text-teal-800 underline"
    >
      {receipts.length === 1 ? "View receipt" : `Receipt ${i + 1}`}
      {r.mediaType === "application/pdf" ? " (PDF)" : ""}
    </a>
  );

  const picker = canEdit && receipts.length < 5 && (
    <>
      <input
        ref={file}
        type="file"
        accept="image/*,application/pdf"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => pick(e.target.files?.[0])}
      />
      <button
        type="button"
        disabled={!!busy}
        onClick={() => file.current?.click()}
        className="tap inline-flex min-h-[44px] items-center text-[13px] font-semibold text-teal-800 hover:underline disabled:opacity-60"
      >
        {busy ?? (receipts.length ? "Add another receipt" : compact ? "Add receipt" : "Add a photo of the receipt")}
      </button>
    </>
  );

  if (compact) {
    return (
      <span className="inline-flex flex-wrap items-center gap-x-3">
        {receipts.map(view)}
        {picker}
        {error && (
          <span role="alert" className="basis-full text-[12.5px] text-danger-ink">
            {error}
          </span>
        )}
      </span>
    );
  }

  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-x-4">
        {receipts.map((r, i) => (
          <span key={r.id} className="inline-flex items-center gap-2">
            {view(r, i)}
            {canEdit && (
              <button type="button" disabled={!!busy} onClick={() => remove(r.id)} className="tap inline-flex min-h-[44px] items-center text-[12.5px] text-neutral-600 hover:underline">
                Take it off
              </button>
            )}
          </span>
        ))}
        {picker}
      </div>
      {canEdit && receipts.length === 0 && <p className="text-[12px] text-neutral-500">Kept private. Only people who can see Money can open it.</p>}
      {error && (
        <p role="alert" className="text-[12.5px] text-danger-ink">
          {error}
        </p>
      )}
    </div>
  );
}
