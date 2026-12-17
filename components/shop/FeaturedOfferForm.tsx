"use client";

// The featured offer at the top of the storefront (Shop spec v1.0, 6.1),
// moved here from Settings: it is about what customers see, not how orders
// run. Organic and free; paid reach is Growth. Saves only its own fields.

import { useState } from "react";
import { useRouter } from "next/navigation";
import { primaryAction } from "@/components/shell/Page";

const input =
  "min-h-[44px] w-full rounded-control border border-neutral-200 bg-white px-3 text-base text-ink placeholder:text-neutral-500 focus:border-teal focus:outline-none sm:text-[13.5px]";

export default function FeaturedOfferForm({
  businessId,
  initial,
  items,
}: {
  businessId: string;
  initial: { headline: string; body: string; itemId: string | null; until: string | null };
  items: Array<{ id: string; name: string; kind: string }>;
}) {
  const router = useRouter();
  const [headline, setHeadline] = useState(initial.headline);
  const [body, setBody] = useState(initial.body);
  const [itemId, setItemId] = useState(initial.itemId ?? "");
  const [until, setUntil] = useState(initial.until ?? "");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Accra" });
  const ended = Boolean(initial.headline && initial.until && initial.until < today);

  async function save(clear = false) {
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch("/api/shop/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessId,
          promoHeadline: clear ? "" : headline,
          promoBody: clear ? "" : body,
          promoItemId: clear ? null : itemId || null,
          promoUntil: clear ? null : until || null,
        }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) return setNote({ ok: false, text: out.error ?? "Your changes were not saved. Review and try again." });
      if (clear) {
        setHeadline("");
        setBody("");
        setItemId("");
        setUntil("");
      }
      setNote({ ok: true, text: clear ? "Taken off your Shop." : headline.trim() ? "Saved. It shows at the top of your Shop now." : "Saved. No offer is showing." });
      router.refresh();
    } catch {
      setNote({ ok: false, text: "We could not reach Ascend just now. Check your connection and tap again." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {ended && <p className="text-[13px] font-semibold text-gold-700">Your last offer ended on {initial.until}. Customers no longer see it.</p>}
      <label className="flex flex-col gap-1.5">
        <span className="text-[12.5px] font-semibold text-neutral-700">Headline</span>
        <input value={headline} onChange={(e) => setHeadline(e.target.value)} maxLength={60} placeholder="Christmas hampers are in" className={input} />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="text-[12.5px] font-semibold text-neutral-700">One line about it</span>
        <input value={body} onChange={(e) => setBody(e.target.value)} maxLength={160} placeholder="Order by 20 December for pickup in Osu" className={input} />
      </label>
      <div className="grid gap-2.5 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5">
          <span className="text-[12.5px] font-semibold text-neutral-700">Link it to</span>
          <select value={itemId} onChange={(e) => setItemId(e.target.value)} className={input}>
            <option value="">Nothing, just the message</option>
            {items.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name}
                {i.kind === "service" ? " (booking)" : ""}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-[12.5px] font-semibold text-neutral-700">Show it until</span>
          <input type="date" min={today} value={until} onChange={(e) => setUntil(e.target.value)} className={input} />
        </label>
      </div>
      {headline.trim() && (
        // @contrast-ignore white on the deep navy ground (#0F172A), 17:1
        <div className="flex flex-col gap-1 rounded-[18px] bg-navy-deep px-4 py-4 text-white" aria-label="Preview of the offer">
          <span className="text-[11px] font-bold uppercase tracking-[0.18em] text-teal-mint-bright">{headline}</span>
          {body && <span className="font-sans text-[16px] font-semibold leading-snug">{body}</span>}
        </div>
      )}
      <span className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => save(false)} disabled={busy} className={`${primaryAction} disabled:opacity-60`}>
          {busy ? "Saving your offer..." : "Save my offer"}
        </button>
        {initial.headline && (
          <button type="button" onClick={() => save(true)} disabled={busy} className="tap min-h-[44px] px-2 text-[13px] font-semibold text-neutral-600 hover:text-danger-ink">
            Take it off my Shop
          </button>
        )}
        {note && (
          <span role="status" className={`text-[13px] font-semibold ${note.ok ? "text-success-ink" : "text-danger-ink"}`}>
            {note.text}
          </span>
        )}
      </span>
    </div>
  );
}
