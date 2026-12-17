"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { primaryAction } from "@/components/shell/Page";

// Adding someone by hand. If the number or email is already a customer,
// that record is used, and the owner is told so.
export default function AddCustomer({ startOpen }: { startOpen: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(startOpen);
  // "Add customer" lives in the top bar, so it arrives as ?add=1. Open the
  // form, then take the flag off the address so the next tap opens it again.
  useEffect(() => {
    if (!startOpen) return;
    setOpen(true);
    const url = new URL(window.location.href);
    url.searchParams.delete("add");
    router.replace(url.pathname + (url.search ? url.search : ""), { scroll: false });
  }, [startOpen, router]);
  const onAdded = () => router.refresh();
  const onClose = () => setOpen(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ text: string; id: string | null } | null>(null);

  async function add() {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const res = await fetch("/api/customers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, phone, email }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error ?? "That did not go through. Tap add again.");
        return;
      }
      // The same number or email is the same customer: Ascend opens that
      // record rather than making a second one, and says so (5.2).
      setDone({
        text: data.created ? `${name.trim()} is on your list.` : "Someone with that number or email is already on your list, so nothing new was added.",
        id: data.customerId ?? null,
      });
      setName("");
      setPhone("");
      setEmail("");
      onAdded();
    } catch {
      setError("We could not reach Ascend just now. Check the connection and tap add again.");
    } finally {
      setBusy(false);
    }
  }

  if (!open) return null;
  return (
    <div className="mb-3.5 w-full rounded-panel border border-line-brand bg-white p-4 sm:max-w-[440px]">
      <p className="font-sans text-base font-semibold text-ink-heading">Add a customer</p>
      <p className="mt-1 text-[13px] text-neutral-600">A name is enough. A number lets you message them about their orders; it does not sign them up for offers.</p>
      <label htmlFor="cust-name" className="mt-3 block text-[13px] font-semibold text-ink">
        Their name
      </label>
      <input
        id="cust-name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="What do you call them?"
        className="mt-1 min-h-[44px] w-full rounded-control border border-neutral-200 px-3 text-base text-ink"
      />
      <label htmlFor="cust-phone" className="mt-3 block text-[13px] font-semibold text-ink">
        WhatsApp number, if they share it
      </label>
      <input
        id="cust-phone"
        type="tel"
        inputMode="tel"
        value={phone}
        onChange={(e) => setPhone(e.target.value)}
        placeholder="024 000 0000"
        className="mt-1 min-h-[44px] w-full rounded-control border border-neutral-200 px-3 text-base text-ink"
      />
      <label htmlFor="cust-email" className="mt-3 block text-[13px] font-semibold text-ink">
        Email, if they use one
      </label>
      <input
        id="cust-email"
        type="email"
        inputMode="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        className="mt-1 min-h-[44px] w-full rounded-control border border-neutral-200 px-3 text-base text-ink"
      />
      {error && (
        <p className="mt-3 rounded-control bg-gold-100 px-3 py-2 text-[13px] font-semibold text-gold-700" role="alert">
          {error}
        </p>
      )}
      {done && (
        <p className="mt-3 rounded-control bg-teal-50 px-3 py-2 text-[13px] font-semibold text-teal-800" role="status">
          {done.text}{" "}
          {done.id && (
            <Link href={`/customers/${done.id}`} className="underline">
              Open their record
            </Link>
          )}
        </p>
      )}
      <div className="mt-3 flex gap-2">
        <button type="button" onClick={add} disabled={busy} className={`${primaryAction} flex-1 justify-center disabled:opacity-60`}>
          {busy ? "Adding them..." : "Add them"}
        </button>
        <button
          type="button"
          onClick={onClose}
          className="tap flex items-center rounded-control border border-neutral-200 px-4 text-[13px] font-bold text-neutral-700"
        >
          Close
        </button>
      </div>
    </div>
  );
}

