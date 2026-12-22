"use client";

// The verification desk (0229). An admin opens each photo (a two-minute
// private link), compares it with what the owner typed, then verifies the
// business or sends it back with a reason the owner reads. A verification
// can also be taken away later, with a reason.

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { EmptyState } from "@/components/shell/Page";
import { PHOTO_LABEL, type PhotoRole } from "@/lib/verification";

export interface DeskRequest {
  id: string;
  businessId: string;
  businessName: string;
  status: "submitted" | "verified" | "sent_back" | "revoked";
  cardName: string;
  card: string;
  tin: string;
  registrationNumber: string | null;
  registrationVerified: boolean | null;
  roles: PhotoRole[];
  sentBy: string | null;
  sentByPhone: string | null;
  submittedAt: string;
  reviewedAt: string | null;
  reviewedBy: string | null;
  reason: string | null;
}

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Accra" });

const REASONS = [
  "The photos are too blurred to read the card. Take them again in good light.",
  "The face in the selfie is not clear. Take it again holding the card next to your face.",
  "The card number you typed does not match the card in the photo.",
  "The name you typed does not match the name on the card.",
  "The card in the photo has expired. Send a card that is still valid.",
];

function Photo({ id, role }: { id: string; role: PhotoRole }) {
  const [url, setUrl] = useState<string | null>(null);
  const [state, setState] = useState<"idle" | "opening" | "failed">("idle");
  async function open() {
    setState("opening");
    try {
      const r = await fetch(`/api/admin/verification?id=${id}&role=${role}`);
      const j = await r.json();
      if (!r.ok || !j.url) throw new Error();
      setUrl(j.url);
      setState("idle");
    } catch {
      setState("failed");
    }
  }
  if (url) {
    return (
      <figure className="flex flex-col gap-1">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={url} alt={PHOTO_LABEL[role]} className="max-h-[360px] w-full rounded-[12px] border border-neutral-200 object-contain bg-neutral-50" />
        <figcaption className="text-[13px] text-neutral-600">{PHOTO_LABEL[role]}</figcaption>
      </figure>
    );
  }
  return (
    <button
      type="button"
      onClick={open}
      disabled={state === "opening"}
      className="tap flex min-h-[44px] items-center justify-center rounded-control border border-neutral-200 px-4 text-[14px] font-semibold text-neutral-700 hover:bg-neutral-50 disabled:opacity-60"
    >
      {state === "opening" ? "Opening the photo..." : state === "failed" ? `Could not open it. Tap to try ${PHOTO_LABEL[role].toLowerCase()} again` : `See ${PHOTO_LABEL[role].toLowerCase()}`}
    </button>
  );
}

function Waiting({ r, canDecide }: { r: DeskRequest; canDecide: boolean }) {
  const router = useRouter();
  const [regOk, setRegOk] = useState(false);
  const [mode, setMode] = useState<"idle" | "back">("idle");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function decide(decision: "verify" | "send_back") {
    setBusy(decision);
    setError(null);
    try {
      const res = await fetch("/api/admin/verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: r.id, decision, reason, registrationVerified: regOk }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? "That did not save. Tap again.");
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
      setBusy(null);
    }
  }

  const tinIsCard = r.tin === r.card;
  return (
    <div className="flex flex-col gap-4 border-b border-neutral-100 px-[22px] py-5 last:border-b-0">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <Link href={`/admin/businesses/${r.businessId}`} className="font-heading text-[17px] font-bold text-ink-heading underline-offset-2 hover:underline">
          {r.businessName}
        </Link>
        <span className="text-[13px] text-neutral-600">Sent {when(r.submittedAt)}{r.sentBy ? ` by ${r.sentBy}` : ""}{r.sentByPhone ? `, ${r.sentByPhone}` : ""}</span>
      </div>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-[14px] sm:grid-cols-2">
        <div><dt className="text-[13px] text-neutral-600">Name on the card</dt><dd className="font-semibold text-ink-heading">{r.cardName}</dd></div>
        <div><dt className="text-[13px] text-neutral-600">Ghana Card number</dt><dd className="mono font-semibold text-ink-heading">{r.card}</dd></div>
        <div><dt className="text-[13px] text-neutral-600">TIN</dt><dd className="mono font-semibold text-ink-heading">{tinIsCard ? "Same as the Ghana Card" : r.tin}</dd></div>
        <div><dt className="text-[13px] text-neutral-600">Registrar-General number</dt><dd className="font-semibold text-ink-heading">{r.registrationNumber ?? "Not registered"}</dd></div>
      </dl>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {r.roles.map((role) => <Photo key={role} id={r.id} role={role} />)}
      </div>
      <div className="rounded-[12px] bg-neutral-50 px-4 py-3 text-[13.5px] leading-relaxed text-neutral-700">
        <p className="font-semibold text-ink-heading">Before you verify, check that:</p>
        <ul className="mt-1 list-disc pl-5">
          <li>the number and name on the card match what was typed;</li>
          <li>the face in the selfie is the face on the card, and the card is in the hand;</li>
          <li>the card has not expired (the date is on the front);</li>
          {!tinIsCard && <li>the TIN shows this business on GRA&apos;s TIN checker;</li>}
          {r.registrationNumber && <li>the certificate shows {r.registrationNumber} and the business name.</li>}
        </ul>
      </div>
      {!canDecide ? (
        <p className="text-[13.5px] text-neutral-600">Only an admin can verify or send back. You can look at the documents.</p>
      ) : mode === "back" ? (
        <div className="flex flex-col gap-2">
          <label htmlFor={`reason-${r.id}`} className="text-[13.5px] font-semibold text-ink-heading">What should the owner fix? They read this.</label>
          <div className="flex flex-wrap gap-2">
            {REASONS.map((t) => (
              <button key={t} type="button" onClick={() => setReason(t)} className="tap min-h-[44px] rounded-full border border-neutral-200 px-3 text-left text-[13px] text-neutral-700 hover:bg-neutral-50">
                {t.split(".")[0]}
              </button>
            ))}
          </div>
          <textarea
            id={`reason-${r.id}`}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
            className="w-full rounded-control border border-neutral-300 px-3 py-2 text-[16px]"
          />
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={!!busy || reason.trim().length < 8} onClick={() => decide("send_back")} className="tap min-h-[44px] rounded-control bg-teal-700 px-4 text-[14px] font-semibold text-white hover:bg-teal-800 disabled:opacity-50">
              {busy === "send_back" ? "Sending it back..." : "Send it back to the owner"}
            </button>
            <button type="button" onClick={() => setMode("idle")} className="tap min-h-[44px] rounded-control border border-neutral-200 px-4 text-[14px] font-semibold text-neutral-700 hover:bg-neutral-50">
              Keep it waiting
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {r.registrationNumber && (
            <label className="flex min-h-[44px] items-center gap-3 text-[14px] text-ink-heading">
              <input type="checkbox" checked={regOk} onChange={(e) => setRegOk(e.target.checked)} className="h-5 w-5 accent-teal-700" />
              The registration certificate matches too
            </label>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={!!busy} onClick={() => decide("verify")} className="tap min-h-[44px] rounded-control bg-teal-700 px-4 text-[14px] font-semibold text-white hover:bg-teal-800 disabled:opacity-50">
              {busy === "verify" ? "Verifying..." : "Verify this business"}
            </button>
            <button type="button" onClick={() => setMode("back")} className="tap min-h-[44px] rounded-control border border-neutral-200 px-4 text-[14px] font-semibold text-neutral-700 hover:bg-neutral-50">
              Send it back with a reason
            </button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="text-[13.5px] font-semibold text-[#B91C1C]">{error}</p>}
    </div>
  );
}

function Decided({ r, canDecide }: { r: DeskRequest; canDecide: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const word = { verified: "Verified", sent_back: "Sent back", revoked: "Taken away", submitted: "Waiting" }[r.status];
  async function revoke() {
    setBusy(true);
    setError(null);
    const res = await fetch("/api/admin/verification", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: r.id, decision: "revoke", reason }),
    }).catch(() => null);
    const j = res ? await res.json().catch(() => ({})) : {};
    if (!res || !res.ok) {
      setError(j.error ?? "We could not reach Ascend just now. Tap again.");
      setBusy(false);
      return;
    }
    router.refresh();
  }
  return (
    <div className="flex flex-col gap-2 border-b border-neutral-100 px-[22px] py-4 last:border-b-0">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <Link href={`/admin/businesses/${r.businessId}`} className="font-semibold text-ink-heading underline-offset-2 hover:underline">{r.businessName}</Link>
        <span className={`text-[13px] font-semibold ${r.status === "verified" ? "text-teal-700" : "text-neutral-600"}`}>
          {word}{r.reviewedAt ? ` ${when(r.reviewedAt)}` : ""}{r.reviewedBy ? ` by ${r.reviewedBy}` : ""}
          {r.status === "verified" && r.registrationVerified ? ", registered business" : ""}
        </span>
      </div>
      {r.reason && <p className="text-[13.5px] text-neutral-700">{r.reason}</p>}
      {canDecide && r.status === "verified" && (open ? (
        <div className="flex flex-col gap-2">
          <label htmlFor={`revoke-${r.id}`} className="text-[13.5px] font-semibold text-ink-heading">Why is the verification being taken away?</label>
          <textarea id={`revoke-${r.id}`} value={reason} onChange={(e) => setReason(e.target.value)} rows={2} className="w-full rounded-control border border-neutral-300 px-3 py-2 text-[16px]" />
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy || reason.trim().length < 8} onClick={revoke} className="tap min-h-[44px] rounded-control bg-[#DC2626] px-4 text-[14px] font-semibold text-white hover:bg-[#B91C1C] disabled:opacity-50">
              {busy ? "Taking it away..." : "Take the verification away"}
            </button>
            <button type="button" onClick={() => setOpen(false)} className="tap min-h-[44px] rounded-control border border-neutral-200 px-4 text-[14px] font-semibold text-neutral-700 hover:bg-neutral-50">
              Leave it verified
            </button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => setOpen(true)} className="tap min-h-[44px] self-start text-[13.5px] font-semibold text-neutral-600 underline underline-offset-2">
          Take the verification away
        </button>
      ))}
      {error && <p role="alert" className="text-[13.5px] font-semibold text-[#B91C1C]">{error}</p>}
    </div>
  );
}

export default function VerificationDesk({ waiting, decided, canDecide }: { waiting: DeskRequest[]; decided: DeskRequest[]; canDecide: boolean }) {
  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="waiting-h">
        <h2 id="waiting-h" className="mb-3 font-heading text-[17px] font-bold text-ink-heading">Waiting for a decision ({waiting.length})</h2>
        {waiting.length === 0 ? (
          <EmptyState title="Nothing waiting." detail="When an owner sends their Ghana Card and TIN, it shows here." />
        ) : (
          <div className="overflow-hidden rounded-[18px] border border-line-brand bg-white">
            {waiting.map((r) => <Waiting key={r.id} r={r} canDecide={canDecide} />)}
          </div>
        )}
      </section>
      {decided.length > 0 && (
        <section aria-labelledby="decided-h">
          <h2 id="decided-h" className="mb-3 font-heading text-[17px] font-bold text-ink-heading">Decided</h2>
          <div className="overflow-hidden rounded-[18px] border border-line-brand bg-white">
            {decided.map((r) => <Decided key={r.id} r={r} canDecide={canDecide} />)}
          </div>
        </section>
      )}
    </div>
  );
}
