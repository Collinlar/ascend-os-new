"use client";

// The waiting list of sign-in codes (0227). Each code opens WhatsApp to the
// number that asked, with the message written, and marks it sent so the
// rest of the team sees it. The list refreshes itself every 15 seconds.

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { EmptyState } from "@/components/shell/Page";

export interface WaitingCode {
  id: string;
  phone: string;
  code: string;
  askedAt: string;
  expiresAt: string;
  sentAt: string | null;
  sentBy: string | null;
  /** The account's name when the number already has one, else null (a new sign-up). */
  person: string | null;
  /** A newer code was asked for this number, so this one no longer works. */
  replaced: boolean;
}

const time = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Accra" });

function ago(iso: string, now: number): string {
  const m = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60_000));
  return m === 0 ? "just now" : m === 1 ? "1 minute ago" : `${m} minutes ago`;
}

function message(c: WaitingCode): string {
  return `Your AscendSME code is ${c.code}. It works until ${time(c.expiresAt)}. Never share it with anyone.`;
}

export default function SignInCodes({ codes }: { codes: WaitingCode[] }) {
  const router = useRouter();
  const [now, setNow] = useState(() => Date.now());
  const [sentHere, setSentHere] = useState<Record<string, true>>({});
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    const t = setInterval(() => {
      setNow(Date.now());
      router.refresh();
    }, 15_000);
    return () => clearInterval(t);
  }, [router]);

  if (codes.length === 0) {
    return <EmptyState title="No codes waiting." detail="When someone asks for a sign-in code, it shows here within 15 seconds." />;
  }

  function markSent(id: string) {
    setSentHere((s) => ({ ...s, [id]: true }));
    fetch("/api/admin/codes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
      keepalive: true,
    }).catch(() => {
      // The code still went; only the note for the team is missing.
    });
  }

  async function copy(c: WaitingCode) {
    try {
      await navigator.clipboard.writeText(c.code);
      setCopied(c.id);
      setTimeout(() => setCopied((v) => (v === c.id ? null : v)), 2000);
    } catch {
      setCopied(null);
    }
  }

  return (
    <div className="overflow-hidden rounded-[18px] border border-line-brand bg-white">
      {codes.map((c, i) => {
        const sent = sentHere[c.id] ? "Sent by you just now" : c.sentAt ? `Sent by ${c.sentBy ?? "Ascend"} at ${time(c.sentAt)}` : null;
        return (
          <div
            key={c.id}
            className={`flex flex-col gap-3 px-[22px] py-4 sm:flex-row sm:items-center sm:gap-6 ${i < codes.length - 1 ? "border-b border-neutral-100" : ""} ${c.replaced ? "opacity-60" : ""}`}
          >
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="num font-heading text-[17px] font-bold text-ink-heading">{c.phone}</span>
              <span className="text-[13px] text-neutral-600">
                {c.person ? `Signing in: ${c.person}` : "New sign-up"} · asked {ago(c.askedAt, now)} · works until {time(c.expiresAt)}
              </span>
              {c.replaced ? (
                <span className="text-[13px] font-semibold text-neutral-600">A newer code was asked for. Send that one instead.</span>
              ) : sent ? (
                <span className="text-[13px] font-semibold text-teal-700">{sent}</span>
              ) : (
                <span className="text-[13px] font-semibold text-gold-ink">Not sent yet</span>
              )}
            </div>
            <span className="mono flex-none text-[26px] font-bold tracking-[0.18em] text-ink-heading" aria-label={`Code ${c.code.split("").join(" ")}`}>
              {c.code}
            </span>
            {!c.replaced && (
              <div className="flex flex-none flex-wrap gap-2">
                <a
                  href={`https://wa.me/${c.phone.replace(/\D/g, "")}?text=${encodeURIComponent(message(c))}`}
                  target="_blank"
                  rel="noreferrer"
                  onClick={() => markSent(c.id)}
                  className="tap flex min-h-[44px] items-center rounded-control bg-teal-700 px-4 text-[14px] font-semibold text-white hover:bg-teal-800"
                >
                  {sent ? "Send it again on WhatsApp" : "Send on WhatsApp"}
                </a>
                <button
                  type="button"
                  onClick={() => copy(c)}
                  className="tap flex min-h-[44px] items-center rounded-control border border-neutral-200 px-4 text-[14px] font-semibold text-neutral-700 hover:bg-neutral-50"
                >
                  {copied === c.id ? "Copied" : "Copy the code"}
                </button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
