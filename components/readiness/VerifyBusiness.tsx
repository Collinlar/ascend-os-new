"use client";

// The owner's verification form (0229). Each photo is shrunk on the phone
// and saved as soon as it is picked, so a slow connection only ever retries
// one photo. The documents go to Ascend once all three photos are in.

import { useState } from "react";
import { useRouter } from "next/navigation";
import { prepareImage } from "@/lib/images";
import { PHOTO_LABEL, normaliseCard, normaliseTin, type PhotoRole } from "@/lib/verification";

type Slot = { state: "empty" | "saving" | "saved" | "failed"; path?: string; preview?: string; error?: string };

const HINT: Record<PhotoRole, string> = {
  card_front: "The side with your photo. All four corners in the picture, no glare.",
  card_back: "The side with the barcode.",
  selfie: "Hold the card next to your face, photo side out.",
  certificate: "The Registrar-General certificate, the whole page.",
};

const field = "w-full min-h-[48px] rounded-[12px] border border-neutral-300 px-3 text-[16px] text-ink focus:border-teal focus:outline-none";

export default function VerifyBusiness({ businessId }: { businessId: string }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [card, setCard] = useState("");
  const [tinIsCard, setTinIsCard] = useState(true);
  const [tin, setTin] = useState("");
  const [registered, setRegistered] = useState(false);
  const [reg, setReg] = useState("");
  const [slots, setSlots] = useState<Record<PhotoRole, Slot>>({
    card_front: { state: "empty" },
    card_back: { state: "empty" },
    selfie: { state: "empty" },
    certificate: { state: "empty" },
  });
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const set = (role: PhotoRole, s: Slot) => setSlots((x) => ({ ...x, [role]: s }));

  async function pick(role: PhotoRole, file: File | undefined) {
    if (!file) return;
    set(role, { state: "saving" });
    try {
      // Large enough to read the card number and see the face clearly.
      const img = await prepareImage(file, { maxEdge: 1600, quality: 0.85 });
      const res = await fetch("/api/business/verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "photo", businessId, role, base64: img.base64 }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || !j.path) throw new Error(j.error ?? "That photo did not save. Tap to take it again.");
      set(role, { state: "saved", path: j.path, preview: img.previewUrl });
    } catch (e) {
      const m = (e as Error).message;
      set(role, { state: "failed", error: m === "unreadable_image" ? "We could not read that picture. Take it again with the camera." : m || "That photo did not save. Tap to take it again." });
    }
  }

  const roles: PhotoRole[] = registered ? ["card_front", "card_back", "selfie", "certificate"] : ["card_front", "card_back", "selfie"];
  const cardOk = !!normaliseCard(card);
  const tinOk = tinIsCard || !!normaliseTin(tin);
  const ready = name.trim().length >= 2 && cardOk && tinOk && (!registered || reg.trim().length >= 3) && roles.every((r) => slots[r].state === "saved");

  async function send() {
    setSending(true);
    setError(null);
    try {
      const res = await fetch("/api/business/verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "send",
          businessId,
          cardName: name,
          cardNumber: card,
          tinIsCard,
          tin,
          registrationNumber: registered ? reg : "",
          files: roles.map((r) => ({ role: r, path: slots[r].path })),
        }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? "That did not go through. Tap again.");
      router.refresh();
    } catch (e) {
      setError((e as Error).message === "Failed to fetch" ? "We could not reach Ascend just now. Check your connection and tap again." : (e as Error).message);
      setSending(false);
    }
  }

  return (
    <form className="mt-8 flex flex-col gap-7" onSubmit={(e) => { e.preventDefault(); if (ready && !sending) send(); }}>
      <fieldset className="flex flex-col gap-4">
        <legend className="text-[11px] font-semibold uppercase tracking-[0.18em] text-ink-muted">Your Ghana Card</legend>
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-ink">Your name, as it is on the card</span>
          <input className={field} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" placeholder="Ama Serwaa Owusu" />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-ink">The card number</span>
          <input
            className={field}
            value={card}
            onChange={(e) => setCard(e.target.value)}
            onBlur={() => { const n = normaliseCard(card); if (n) setCard(n); }}
            inputMode="text"
            autoCapitalize="characters"
            placeholder="GHA-123456789-0"
            aria-describedby="card-help"
          />
          <span id="card-help" className={`text-[13px] ${card && !cardOk ? "font-semibold text-[#B91C1C]" : "text-ink-muted"}`}>
            {card && !cardOk ? "A Ghana Card number is GHA, nine numbers, then one more." : "Printed under your photo, starting GHA."}
          </span>
        </label>
      </fieldset>

      <fieldset className="flex flex-col gap-3">
        <legend className="text-[11px] font-semibold uppercase tracking-[0.18em] text-ink-muted">Your TIN</legend>
        <label className="flex min-h-[44px] items-center gap-3 text-sm text-ink">
          <input type="checkbox" checked={tinIsCard} onChange={(e) => setTinIsCard(e.target.checked)} className="h-5 w-5 accent-teal" />
          My TIN is my Ghana Card number
        </label>
        <p className="-mt-1 text-[13px] text-ink-muted">Since 2021, GRA uses the Ghana Card number as the TIN for individuals and sole traders.</p>
        {!tinIsCard && (
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-ink">The business TIN</span>
            <input className={field} value={tin} onChange={(e) => setTin(e.target.value)} autoCapitalize="characters" placeholder="C0012345678" />
            {tin && !tinOk && <span className="text-[13px] font-semibold text-[#B91C1C]">A TIN is one letter and ten numbers, like C0012345678.</span>}
          </label>
        )}
      </fieldset>

      <fieldset className="flex flex-col gap-3">
        <legend className="text-[11px] font-semibold uppercase tracking-[0.18em] text-ink-muted">Registration, if you have it</legend>
        <label className="flex min-h-[44px] items-center gap-3 text-sm text-ink">
          <input type="checkbox" checked={registered} onChange={(e) => setRegistered(e.target.checked)} className="h-5 w-5 accent-teal" />
          The business is registered with the Registrar-General
        </label>
        <p className="-mt-1 text-[13px] text-ink-muted">Not registered? You can still be verified. Registration shows as a second mark.</p>
        {registered && (
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-ink">Registration number</span>
            <input className={field} value={reg} onChange={(e) => setReg(e.target.value)} autoCapitalize="characters" placeholder="BN123456789" />
          </label>
        )}
      </fieldset>

      <fieldset className="flex flex-col gap-3">
        <legend className="text-[11px] font-semibold uppercase tracking-[0.18em] text-ink-muted">Photos</legend>
        {roles.map((role) => {
          const s = slots[role];
          return (
            <label key={role} className={`flex cursor-pointer items-center gap-4 rounded-[16px] border px-4 py-3 ${s.state === "failed" ? "border-[#DC2626]" : s.state === "saved" ? "border-teal-200 bg-teal-light" : "border-neutral-300"}`}>
              {s.preview ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={s.preview} alt="" className="h-14 w-14 flex-none rounded-[10px] object-cover" />
              ) : (
                <span aria-hidden className="flex h-14 w-14 flex-none items-center justify-center rounded-[10px] bg-light-grey text-[22px] text-ink-muted">+</span>
              )}
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-sm font-medium text-ink">{PHOTO_LABEL[role]}</span>
                <span className={`text-[13px] ${s.state === "failed" ? "font-semibold text-[#B91C1C]" : "text-ink-muted"}`}>
                  {s.state === "saving" ? "Saving the photo..." : s.state === "saved" ? "Saved. Tap to take it again." : s.state === "failed" ? s.error : HINT[role]}
                </span>
              </span>
              <input
                type="file"
                accept="image/*"
                capture={role === "selfie" ? "user" : "environment"}
                className="sr-only"
                onChange={(e) => { pick(role, e.target.files?.[0]); e.target.value = ""; }}
              />
            </label>
          );
        })}
      </fieldset>

      <p className="text-[13px] text-ink-muted">
        Only Ascend&apos;s team sees your card and photos, to check them. They are never shown to customers or lenders. Lenders see only that the business is verified. If Ascend sends them back, the photos are deleted 90 days later. While you are verified, they are kept so Ascend can check them again.
      </p>
      {error && <p role="alert" className="text-sm font-semibold text-[#B91C1C]">{error}</p>}
      <button
        type="submit"
        disabled={!ready || sending}
        className="tap min-h-[48px] self-start rounded-[12px] bg-teal px-6 text-[15px] font-semibold text-white hover:bg-teal-dark disabled:opacity-50"
      >
        {sending ? "Sending your documents..." : "Send my documents to Ascend"}
      </button>
    </form>
  );
}
