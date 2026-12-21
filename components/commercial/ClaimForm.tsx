"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import CodeOnItsWay, { codeSentFrom, type CodeSent } from "@/components/auth/CodeOnItsWay";

// Signs the owner up (or in) with a WhatsApp code, then claims the package
// Ascend prepared for them (0194). The number must be the one Ascend has.

const field = "min-h-[48px] w-full rounded-[12px] border border-neutral-300 bg-white px-4 text-[16px] text-ink focus:border-teal-700 focus:outline-none";
const primary = "tap inline-flex min-h-[48px] w-full items-center justify-center rounded-[14px] bg-teal-700 px-5 text-[15px] font-bold text-white hover:bg-teal-800 disabled:opacity-60";

export function ClaimForm({ token, signedIn, ownerName, businessName, phoneEnds }: { token: string; signedIn: boolean; ownerName: string; businessName: string; phoneEnds: string }) {
  const router = useRouter();
  const [step, setStep] = useState<"details" | "code" | "claim">(signedIn ? "claim" : "details");
  const [name, setName] = useState(ownerName);
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [devCode, setDevCode] = useState<string | null>(null);
  const [sent, setSent] = useState<CodeSent | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function claim() {
    const r = await fetch("/api/claim", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) {
      setError(d.error ?? "We could not set up your business just now. Tap again.");
      if (d.otherNumber) setStep("details");
      return false;
    }
    router.push(d.href ?? "/billing");
    return true;
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (name.trim().length < 2) return setError("Tell us your name so your team knows who did what.");
    setBusy(true);
    try {
      const r = await fetch("/api/auth/request-otp", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phone }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) return setError(d.error ?? "That did not go through. Check your number and tap again.");
      setDevCode(d.devCode ?? null);
      setSent(codeSentFrom(d));
      setStep("code");
    } catch {
      setError("We could not reach the network just now. Tap again in a moment.");
    } finally {
      setBusy(false);
    }
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const r = await fetch("/api/auth/verify-otp", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phone, code, fullName: name }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        setError(d.error ?? "That code does not match. Check your WhatsApp and try again.");
        if (d.exhausted) setStep("details");
        return;
      }
      await claim();
    } catch {
      setError("We could not reach the network just now. Tap again in a moment.");
    } finally {
      setBusy(false);
    }
  }

  if (step === "claim") {
    return (
      <div className="flex flex-col gap-3">
        <button
          type="button"
          disabled={busy}
          className={primary}
          onClick={async () => {
            setBusy(true);
            setError(null);
            await claim().catch(() => setError("We could not reach the network just now. Tap again in a moment."));
            setBusy(false);
          }}
        >
          {busy ? `Setting up ${businessName}` : `Open ${businessName} and see my quote`}
        </button>
        {error && <p role="alert" className="text-[14px] text-danger-ink">{error}</p>}
        <p className="text-[13px] text-neutral-600">It opens on the WhatsApp number ending {phoneEnds}. Signed in with another number? Sign out first.</p>
      </div>
    );
  }

  if (step === "code") {
    return (
      <form className="flex flex-col gap-3" onSubmit={verify}>
        {sent?.delivery === "manual" && <CodeOnItsWay phone={phone} sent={sent} className="text-[14px]" />}
        <label className="flex flex-col gap-1.5">
          <span className="text-[14px] font-semibold text-ink">The 6 digit code on your WhatsApp</span>
          <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" placeholder="123456" className={field} />
        </label>
        {devCode && <p className="rounded-[10px] bg-gold-light px-3 py-2 text-[13px] text-gold-ink">Test code: {devCode}</p>}
        <button type="submit" disabled={busy || code.length !== 6} className={primary}>
          {busy ? `Setting up ${businessName}` : `Open ${businessName}`}
        </button>
        {error && <p role="alert" className="text-[14px] text-danger-ink">{error}</p>}
        <button type="button" onClick={() => setStep("details")} className="tap min-h-[44px] text-[14px] font-semibold text-teal-700">
          Use another number
        </button>
      </form>
    );
  }

  return (
    <form className="flex flex-col gap-3" onSubmit={send}>
      <label className="flex flex-col gap-1.5">
        <span className="text-[14px] font-semibold text-ink">Your name</span>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoComplete="name" className={field} />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="text-[14px] font-semibold text-ink">Your WhatsApp number, ending {phoneEnds}</span>
        <input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" autoComplete="tel" placeholder="024 123 4567" className={field} />
      </label>
      <button type="submit" disabled={busy || phone.trim().length < 9} className={primary}>
        {busy ? "Sending your code" : "Send my WhatsApp code"}
      </button>
      {error && <p role="alert" className="text-[14px] text-danger-ink">{error}</p>}
      <p className="text-[13px] text-neutral-600">Already on Ascend with this number? The code signs you in, and {businessName} is added beside your other business.</p>
    </form>
  );
}
