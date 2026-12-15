"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { primaryAction, secondaryAction } from "@/components/shell/Page";

// Correcting a customer's name, phone or email (Customers spec v1.0, E2;
// 0212). Owners and managers only. Invoices, quotations and receipts already
// issued keep the details they went out with; the form says so, because
// that is the thing a merchant worries about before changing a name.

const localPhone = (e164: string) =>
  e164.startsWith("+233") && e164.length === 13 ? `0${e164.slice(4, 6)} ${e164.slice(6, 9)} ${e164.slice(9)}` : e164;

type Field = "name" | "phone" | "email";

export default function EditDetails({
  customerId,
  name,
  phone,
  email,
  updatedAt,
}: {
  customerId: string;
  name: string;
  phone: string | null;
  email: string | null;
  updatedAt: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name, phone: phone ? localPhone(phone) : "", email: email ?? "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; field?: Field; other?: { id: string; name: string } | null } | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  function start() {
    setForm({ name, phone: phone ? localPhone(phone) : "", email: email ?? "" });
    setError(null);
    setSaved(null);
    setOpen(true);
  }

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/customers/${customerId}/details`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, expectedUpdatedAt: updatedAt }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError({ text: data.error ?? "That did not go through. Tap save again.", field: data.field, other: data.other ?? null });
        if (res.status === 409 && !data.field) router.refresh();
      } else {
        const kept = Number(data.documents_kept_as_issued ?? 0);
        setSaved(
          data.unchanged
            ? "Nothing to change. Their details are as you typed them."
            : kept > 0
              ? `Saved. ${kept} invoice${kept === 1 ? "" : "s"} and receipt${kept === 1 ? "" : "s"} already issued keep the old details.`
              : "Saved."
        );
        setOpen(false);
        router.refresh();
      }
    } catch {
      setError({ text: "We could not reach Ascend just now. Check the connection and tap save again." });
    }
    setBusy(false);
  }

  const input = (f: Field) =>
    `min-h-[44px] rounded-control border px-3 text-base text-ink ${error?.field === f ? "border-danger" : "border-neutral-200"}`;

  if (!open) {
    return (
      <div className="flex flex-col gap-1">
        <button type="button" onClick={start} className="tap min-h-[40px] self-start text-[13px] font-bold text-teal-800">
          Correct their details
        </button>
        {saved && (
          <p role="status" className="text-xs font-semibold text-teal-800">
            {saved}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2.5 rounded-control bg-canvas p-3">
      <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink">
        Name
        <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={120} autoComplete="off" className={input("name")} />
      </label>
      <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink">
        WhatsApp or phone number
        <input
          value={form.phone}
          onChange={(e) => setForm({ ...form, phone: e.target.value })}
          inputMode="tel"
          placeholder="024 123 4567"
          autoComplete="off"
          className={input("phone")}
        />
      </label>
      <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink">
        Email (optional)
        <input
          value={form.email}
          onChange={(e) => setForm({ ...form, email: e.target.value })}
          inputMode="email"
          placeholder="ama@example.com"
          autoComplete="off"
          className={input("email")}
        />
      </label>
      <p className="text-xs text-neutral-600">
        Invoices, quotations and receipts already issued keep the details they went out with. Leave the number empty to remove it.
      </p>
      {error && (
        <p role="alert" className="text-[13px] font-semibold text-danger-ink">
          {error.text}
          {error.other && (
            <>
              {" "}
              <Link href={`/customers/${error.other.id}`} className="underline">
                Open {error.other.name}
              </Link>
            </>
          )}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={save} disabled={busy} className={`${primaryAction} disabled:opacity-60`}>
          {busy ? "Saving their details..." : "Save their details"}
        </button>
        <button type="button" onClick={() => setOpen(false)} disabled={busy} className={secondaryAction}>
          Keep as it was
        </button>
      </div>
    </div>
  );
}
