"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { primaryAction, secondaryAction } from "@/components/shell/Page";

// Is an unpaid invoice from the older Ascend still owed (0233)? "Still owed"
// opens the invoice editor filled in, so nothing goes out until it is checked
// and sent. "Not owed" closes it, and can be changed.

export default function OldInvoiceAnswer({ id, answered, hasDraft = false, label }: { id: string; answered: boolean; hasDraft?: boolean; label: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function say(action: "not_owed" | "reopen") {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/documents/older/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) setError(out.error ?? "That did not go through. Tap again.");
      else router.refresh();
    } catch {
      setError("We could not reach Ascend just now. Check your connection and tap again.");
    }
    setBusy(false);
  }

  return (
    <div className="flex flex-col gap-1.5 print:hidden">
      <div className="flex flex-wrap gap-2">
        {answered ? (
          <button type="button" disabled={busy} onClick={() => say("reopen")} className={`${secondaryAction} min-h-[44px] disabled:opacity-60`}>
            {busy ? "Changing your answer..." : hasDraft ? "Cancel the draft and answer again" : "Change this answer"}
          </button>
        ) : (
          <>
            <Link href={`/documents/new?type=invoice&from=old_record:${id}`} aria-label={`Still owed: make a new invoice for ${label}`} className={`${primaryAction} min-h-[44px]`}>
              Still owed
            </Link>
            <button type="button" disabled={busy} onClick={() => say("not_owed")} aria-label={`Not owed: close ${label}`} className={`${secondaryAction} min-h-[44px] disabled:opacity-60`}>
              {busy ? "Closing it..." : "Not owed"}
            </button>
          </>
        )}
      </div>
      {error && (
        <p role="alert" className="text-[13px] font-semibold text-danger-ink">
          {error}
        </p>
      )}
    </div>
  );
}
