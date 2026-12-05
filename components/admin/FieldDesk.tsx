"use client";

// Handing over businesses whose 30 days ended (round 7, F6). The relay does
// this every few minutes; this button does it now.

import { useState } from "react";
import { useRouter } from "next/navigation";

export function HandOffNow({ count }: { count: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <div className="flex flex-col gap-2">
      <p className="text-[13px] text-ink">
        {count === 1 ? "1 business has" : `${count} businesses have`} finished their 30 days and {count === 1 ? "is" : "are"} waiting to be handed over. Ascend does this every few minutes.
      </p>
      <button
        type="button"
        disabled={busy}
        className="tap inline-flex min-h-[44px] items-center justify-center self-start rounded-control bg-teal-700 px-4 text-[13.5px] font-bold text-white hover:bg-teal-800 disabled:opacity-60"
        onClick={async () => {
          setBusy(true);
          setMsg(null);
          try {
            const r = await fetch("/api/admin/partners", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "hand_off" }) });
            const data = (await r.json().catch(() => ({}))) as { error?: string; handedOff?: number };
            if (!r.ok) setMsg({ ok: false, text: data.error ?? "That did not go through." });
            else {
              setMsg({ ok: true, text: `Handed over ${data.handedOff ?? 0}.` });
              router.refresh();
            }
          } catch {
            setMsg({ ok: false, text: "We could not reach the server. Try again." });
          }
          setBusy(false);
        }}
      >
        {busy ? "Handing them over" : "Hand them to Merchant Success now"}
      </button>
      {msg && <p role={msg.ok ? "status" : "alert"} className={`text-[13px] ${msg.ok ? "text-success-ink" : "text-danger-ink"}`}>{msg.text}</p>}
    </div>
  );
}
