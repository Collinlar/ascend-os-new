"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { primaryAction, secondaryAction } from "@/components/shell/Page";
import { LAYOUTS, isLayout, ACCENTS, type AccentKey, type Look } from "@/lib/shop/look";

// The Shop's look as a draft (Shop spec v1.0, 6.1, SHX-08). Picking a logo
// or a colour saves a draft straight away; nothing reaches customers until
// "Publish my changes". The preview here is the Shop's own header, so what
// is drawn is what customers will get.

async function toJpeg(file: File, longest: number, quality: number): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject();
      img.src = url;
    });
    const scale = Math.min(1, longest / Math.max(img.width, img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", quality);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export default function AppearanceEditor({
  businessId,
  businessName,
  live,
  draft: initialDraft,
  publishedAt,
  shopUrl,
}: {
  businessId: string;
  businessName: string;
  live: Look;
  draft: Partial<Look> | null;
  publishedAt: string | null;
  shopUrl: string | null;
}) {
  const router = useRouter();
  const [draft, setDraft] = useState<Partial<Look> | null>(initialDraft);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [summary, setSummary] = useState((initialDraft?.summary !== undefined ? initialDraft.summary : live.summary) ?? "");
  const look: Look = { ...live, ...(draft ?? {}) };
  const accent = ACCENTS[look.accent];
  const waiting = draft !== null;

  async function send(payload: Record<string, unknown>, what: string) {
    setBusy(what);
    setError(null);
    setNote(null);
    try {
      const res = await fetch("/api/shop/appearance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ businessId, ...payload }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error ?? "That did not go through. Tap again.");
        return null;
      }
      return data;
    } catch {
      setError("We could not reach Ascend just now. Check your connection and tap again.");
      return null;
    } finally {
      setBusy(null);
    }
  }

  const fromRow = (d: Record<string, unknown>): Partial<Look> => ({
    ...("logo_url" in d ? { logoUrl: (d.logo_url as string | null) ?? null } : {}),
    ...("cover_url" in d ? { coverUrl: (d.cover_url as string | null) ?? null } : {}),
    ...(isLayout(d.storefront_layout) ? { layout: d.storefront_layout } : {}),
    ...("accent" in d ? { accent: d.accent as AccentKey } : {}),
    ...("public_summary" in d ? { summary: (d.public_summary as string | null) ?? null } : {}),
  });

  async function saveDraft(payload: Record<string, unknown>, what: string) {
    const data = await send({ action: "draft", ...payload }, what);
    if (data?.draft) {
      setDraft(fromRow(data.draft));
      setNote("Saved as a draft. Customers still see your current Shop until you publish.");
    }
  }

  async function pick(kind: "logo" | "cover", file: File | undefined) {
    if (!file) return;
    if (!/^image\/(png|jpe?g|webp)$/.test(file.type)) {
      setError(`Use a PNG, JPG or WebP picture for your ${kind}.`);
      return;
    }
    try {
      const jpeg = await toJpeg(file, kind === "logo" ? 400 : 1600, kind === "logo" ? 0.88 : 0.82);
      await saveDraft({ [kind === "logo" ? "logoBase64" : "coverBase64"]: jpeg.split(",")[1] }, kind);
    } catch {
      setError("We could not read that picture. Try another one.");
    }
  }

  async function publish() {
    const data = await send({ action: "publish", expectedPublishedAt: publishedAt }, "publish");
    if (data?.published) {
      setDraft(null);
      setNote("Published. Your Shop shows the new look now.");
      router.refresh();
    }
  }

  async function discard() {
    const data = await send({ action: "discard" }, "discard");
    if (data?.discarded) {
      setDraft(null);
      setSummary(live.summary ?? "");
      setNote("Draft thrown away. Your Shop is as it was.");
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Preview: the Shop's own header and banner. */}
      <div className="overflow-hidden rounded-[16px] border border-neutral-200" aria-label="Preview of your Shop">
        <div className="h-1" style={{ background: accent.hex }} />
        <div className="flex items-center gap-2.5 bg-white px-3.5 py-3">
          {look.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={look.logoUrl} alt="" width={40} height={40} className="h-10 w-10 flex-none rounded-control border border-neutral-100 bg-white object-contain" />
          ) : (
            // @contrast-ignore white on the chosen accent (lib/shop/appearance.ts ACCENTS), each 5.2:1 or better
            <span className="flex h-10 w-10 flex-none items-center justify-center rounded-control text-sm font-extrabold text-white" style={{ background: accent.hex }}>
              {businessName.slice(0, 2).toUpperCase()}
            </span>
          )}
          <span className="min-w-0">
            <span className="block truncate text-[15px] font-extrabold text-ink">{businessName}</span>
            <span className="block truncate text-[11.5px] text-slate-grey">Order online</span>
          </span>
        </div>
        <div className="h-[110px] sm:h-[150px]" style={{ background: accent.tint }}>
          {look.coverUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={look.coverUrl} alt="" className="h-full w-full object-cover" />
          )}
        </div>
        {look.summary && <p className="bg-white px-3.5 py-2.5 text-[13px] text-neutral-700">{look.summary}</p>}
        <label className="flex flex-wrap items-center justify-between gap-2 p-4 text-sm font-bold">
          Homepage layout
          <select value={look.layout ?? "auto"} disabled={busy !== null}
            onChange={(event) => saveDraft({ layout: event.target.value }, "layout")}
            className="min-h-[44px] rounded-control border border-line bg-white px-3">
            {Object.entries(LAYOUTS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Picker
          label="Logo"
          hint="Square works best. We shrink it for phones."
          has={Boolean(look.logoUrl)}
          busy={busy === "logo"}
          onPick={(f) => pick("logo", f)}
          onRemove={() => saveDraft({ removeLogo: true }, "logo")}
        />
        <Picker
          label="Cover picture"
          hint="Wide, like your shop front or your best products together."
          has={Boolean(look.coverUrl)}
          busy={busy === "cover"}
          onPick={(f) => pick("cover", f)}
          onRemove={() => saveDraft({ removeCover: true }, "cover")}
        />
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-[13.5px] font-semibold text-ink">Your colour</legend>
        <div role="radiogroup" aria-label="Your colour" className="flex flex-wrap gap-2">
          {(Object.keys(ACCENTS) as AccentKey[]).map((k) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={look.accent === k}
              disabled={busy !== null}
              onClick={() => look.accent !== k && saveDraft({ accent: k }, "accent")}
              className={`tap flex min-h-[44px] items-center gap-2 rounded-chip border px-3 text-[13px] font-semibold ${look.accent === k ? "border-ink bg-light-grey text-ink" : "border-neutral-200 text-neutral-700"}`}
            >
              <span aria-hidden className="h-4 w-4 rounded-full" style={{ background: ACCENTS[k].hex }} />
              {ACCENTS[k].label}
            </button>
          ))}
        </div>
        <p className="text-[12.5px] text-neutral-600">Each colour keeps buttons readable on a phone in sunlight, which is why there is a short list.</p>
      </fieldset>

      <label className="flex flex-col gap-1.5">
        <span className="text-[13.5px] font-semibold text-ink">One line about your Shop</span>
        <textarea
          value={summary}
          maxLength={200}
          rows={2}
          onChange={(e) => setSummary(e.target.value)}
          placeholder="What should customers know first? Like: Fresh shea butter from Tamale, delivered in Accra"
          className="min-h-[44px] rounded-control border border-neutral-300 px-3 py-2.5 text-[16px] text-ink"
        />
        <span className="flex items-center justify-between gap-2">
          <span className="text-[12px] text-neutral-600">{summary.length}/200</span>
          {(summary.trim() || null) !== (look.summary ?? null) && (
            <button type="button" disabled={busy !== null} onClick={() => saveDraft({ summary }, "summary")} className={secondaryAction}>
              {busy === "summary" ? "Saving your line" : "Save this line"}
            </button>
          )}
        </span>
      </label>

      {error && <p role="alert" className="text-[13px] font-semibold text-error-dark">{error}</p>}
      {note && !error && <p role="status" className="text-[13px] text-neutral-700">{note}</p>}

      <div className="flex flex-wrap items-center gap-2 border-t border-neutral-100 pt-3">
        {waiting ? (
          <>
            <button type="button" disabled={busy !== null} onClick={publish} className={primaryAction}>
              {busy === "publish" ? "Putting it on your Shop" : "Publish my changes"}
            </button>
            <button type="button" disabled={busy !== null} onClick={discard} className="tap min-h-[44px] px-2 text-[13.5px] font-bold text-neutral-700 underline underline-offset-4">
              Throw away the draft
            </button>
          </>
        ) : (
          <p className="text-[13px] text-neutral-700">
            {publishedAt ? "Your Shop shows everything here." : "Your Shop uses your name and the Ascend teal until you publish a look of your own."}
          </p>
        )}
        {shopUrl && (
          <a href={shopUrl} target="_blank" rel="noopener noreferrer" className="tap ml-auto min-h-[44px] px-2 text-[13.5px] font-bold text-teal-800 underline underline-offset-4 flex items-center">
            View my live Shop
          </a>
        )}
      </div>
    </div>
  );
}

function Picker({ label, hint, has, busy, onPick, onRemove }: { label: string; hint: string; has: boolean; busy: boolean; onPick: (f: File | undefined) => void; onRemove: () => void }) {
  return (
    <div className="flex flex-col gap-1.5 rounded-[14px] border border-neutral-200 px-3.5 py-3">
      <span className="text-[13.5px] font-semibold text-ink">{label}</span>
      <span className="text-[12.5px] text-neutral-600">{hint}</span>
      <span className="flex flex-wrap items-center gap-2 pt-1">
        <label className={`${secondaryAction} cursor-pointer`}>
          {busy ? `Saving your ${label.toLowerCase()}` : has ? `Change my ${label.toLowerCase()}` : `Add my ${label.toLowerCase()}`}
          <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" disabled={busy} onChange={(e) => onPick(e.target.files?.[0])} />
        </label>
        {has && !busy && (
          <button type="button" onClick={onRemove} className="tap min-h-[44px] px-2 text-[13px] font-semibold text-neutral-700 underline underline-offset-4">
            Remove
          </button>
        )}
      </span>
    </div>
  );
}
