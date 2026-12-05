"use client";

// Ascend's controls for field partners (round 7, F1): create one, add a
// photo (made small in the browser), record the identity check and
// training, and activate, pause or switch off with a reason.

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";

async function post(body: Record<string, unknown>) {
  try {
    const r = await fetch("/api/admin/partners", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { ok: r.ok, data: (await r.json().catch(() => ({}))) as Record<string, unknown> };
  } catch {
    return { ok: false, data: { error: "We could not reach the server. Try again." } as Record<string, unknown> };
  }
}

const input = "min-h-[44px] w-full rounded-[10px] border border-neutral-300 bg-white px-3 text-[15px] text-ink focus:border-teal-700 focus:outline-none";
const button = "tap inline-flex min-h-[44px] items-center justify-center rounded-control border border-line-brand bg-white px-3 text-[13px] font-bold text-teal-800 disabled:opacity-60";
const primary = "tap inline-flex min-h-[44px] items-center justify-center rounded-control bg-teal-700 px-4 text-[13.5px] font-bold text-white hover:bg-teal-800 disabled:opacity-60";

function useAction() {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function run(key: string, body: Record<string, unknown>) {
    setBusy(key);
    setError(null);
    const r = await post(body);
    setBusy(null);
    if (!r.ok) {
      setError((r.data.error as string) ?? "That did not go through.");
      return null;
    }
    router.refresh();
    return r.data;
  }
  return { busy, error, run };
}

export function NewPartner() {
  const { busy, error, run } = useAction();
  const [phone, setPhone] = useState("");
  const [fullName, setFullName] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [territory, setTerritory] = useState("");
  const [made, setMade] = useState<string | null>(null);
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        const d = await run("create", { action: "create", phone, fullName, displayName, territory });
        if (d) {
          setMade(d.agentCode as string);
          setPhone("");
          setFullName("");
          setDisplayName("");
          setTerritory("");
        }
      }}
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1">
          <span className="text-[13px] font-bold text-ink">Their WhatsApp number</span>
          <input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" placeholder="+233 24 123 4567" className={input} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[13px] font-bold text-ink">Full name, as on their ID</span>
          <input value={fullName} onChange={(e) => setFullName(e.target.value)} maxLength={80} placeholder="Kofi Mensah" className={input} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[13px] font-bold text-ink">Name merchants see</span>
          <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} maxLength={60} placeholder="Kofi M." className={input} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[13px] font-bold text-ink">Where they work</span>
          <input value={territory} onChange={(e) => setTerritory(e.target.value)} maxLength={80} placeholder="Kumasi, Adum and Kejetia" className={input} />
        </label>
      </div>
      <button type="submit" disabled={busy !== null} className={primary}>
        {busy ? "Creating the partner" : "Create the partner"}
      </button>
      {made && <p className="text-[13px] font-semibold text-success-ink">Created as {made}. Add their photo, identity check and training, then activate them.</p>}
      {error && <p role="alert" className="text-[12.5px] text-danger-ink">{error}</p>}
    </form>
  );
}

/** A face photo, made 480 pixels at most and a JPEG, before it leaves the browser. */
function shrink(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 480 / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      c.getContext("2d")?.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL("image/jpeg", 0.82));
    };
    img.onerror = () => reject(new Error("unreadable"));
    img.src = url;
  });
}

export function PartnerControls({
  partnerId,
  status,
  hasPhoto,
  checked,
  trained,
  documents,
}: {
  partnerId: string;
  status: string;
  hasPhoto: boolean;
  checked: boolean;
  trained: boolean;
  documents: Array<{ key: string; label: string }>;
}) {
  const { busy, error, run } = useAction();
  const file = useRef<HTMLInputElement>(null);
  const [doc, setDoc] = useState(documents[0]?.key ?? "");
  const [reason, setReason] = useState("");
  const [stopping, setStopping] = useState<"paused" | "inactive" | null>(null);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <input
          ref={file}
          type="file"
          accept="image/*"
          capture="user"
          className="hidden"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            try {
              await run("photo", { action: "photo", partnerId, photo: await shrink(f) });
            } catch {
              await run("photo", { action: "photo", partnerId, photo: "" });
            }
          }}
        />
        <button type="button" disabled={busy !== null} onClick={() => file.current?.click()} className={button}>
          {busy === "photo" ? "Uploading the photo" : hasPhoto ? "Change their photo" : "Add their photo"}
        </button>
        {!trained && (
          <button type="button" disabled={busy !== null} onClick={() => run("trained", { action: "update", partnerId, trained: true })} className={button}>
            {busy === "trained" ? "Recording" : "They finished training today"}
          </button>
        )}
      </div>
      {!checked && (
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1">
            <span className="text-[13px] font-bold text-ink">ID you checked in person</span>
            <select value={doc} onChange={(e) => setDoc(e.target.value)} className={`${input} w-auto`}>
              {documents.map((d) => (
                <option key={d.key} value={d.key}>
                  {d.label}
                </option>
              ))}
            </select>
          </label>
          <button type="button" disabled={busy !== null} onClick={() => run("id", { action: "update", partnerId, identityDocument: doc })} className={button}>
            {busy === "id" ? "Recording" : "I checked it matches them"}
          </button>
        </div>
      )}
      {!checked && <p className="text-[12px] text-neutral-500">Only the document type, who checked and when are kept. Never the number or a copy.</p>}
      <div className="flex flex-wrap gap-2">
        {status !== "active" && (
          <button type="button" disabled={busy !== null} onClick={() => run("active", { action: "status", partnerId, status: "active" })} className={primary}>
            {busy === "active" ? "Activating" : status === "paused" ? "Reactivate them" : "Activate them"}
          </button>
        )}
        {status === "active" && !stopping && (
          <button type="button" onClick={() => setStopping("paused")} className={button}>
            Pause their new work
          </button>
        )}
        {status !== "inactive" && !stopping && (
          <button type="button" onClick={() => setStopping("inactive")} className="tap min-h-[44px] px-2 text-[13px] font-semibold text-neutral-600">
            Switch them off
          </button>
        )}
      </div>
      {stopping && (
        <div className="flex flex-col gap-2 rounded-[12px] bg-neutral-50 p-3">
          <label className="flex flex-col gap-1">
            <span className="text-[13px] font-bold text-ink">Why? It stays on their record</span>
            <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="A merchant reported a request for personal payment" className={input} />
          </label>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy !== null}
              onClick={async () => {
                if (await run("stop", { action: "status", partnerId, status: stopping, reason })) {
                  setStopping(null);
                  setReason("");
                }
              }}
              className={button}
            >
              {busy === "stop" ? "Saving" : stopping === "paused" ? "Pause them" : "Switch them off"}
            </button>
            <button type="button" onClick={() => setStopping(null)} className="tap min-h-[44px] px-2 text-[13px] font-semibold text-neutral-600">
              Keep them as they are
            </button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="text-[12.5px] text-danger-ink">{error}</p>}
    </div>
  );
}
