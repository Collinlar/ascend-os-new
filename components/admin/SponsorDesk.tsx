"use client";

// The sponsor desk (0195, Package Builder build order item 8): a contract
// with a sponsor, the money it sends, and its packages given one business
// at a time. Every rule is checked again in the database.

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ghsText, type PackageVersion } from "@/lib/billing/packages";

async function post(body: Record<string, unknown>) {
  try {
    const r = await fetch("/api/admin/sponsors", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { ok: r.ok, data: (await r.json().catch(() => ({}))) as Record<string, unknown> };
  } catch {
    return { ok: false, data: { error: "We could not reach the server. Try again." } as Record<string, unknown> };
  }
}

const input = "min-h-[44px] w-full rounded-[10px] border border-neutral-300 bg-white px-3 text-[16px] text-ink focus:border-teal-700 focus:outline-none sm:text-[15px]";
const quiet = "tap inline-flex min-h-[44px] items-center justify-center rounded-control border border-line-brand bg-white px-3 text-[13px] font-bold text-teal-800 disabled:opacity-60";
const strong = "tap inline-flex min-h-[44px] items-center justify-center rounded-control bg-teal-700 px-4 text-[13.5px] font-bold text-white hover:bg-teal-800 disabled:opacity-60";
const plain = "tap min-h-[44px] px-2 text-[13px] font-semibold text-neutral-600";
const label = "text-[13px] font-bold text-ink";
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Accra" });

const KINDS: Array<[string, string]> = [
  ["bank", "Bank"],
  ["development_org", "Development programme"],
  ["government", "Government agency"],
  ["association", "Association"],
  ["corporate", "Company"],
  ["insurer", "Insurer"],
];

function useAction(after?: () => void) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (body: Record<string, unknown>) => {
    setBusy(true);
    setError(null);
    const r = await post(body);
    setBusy(false);
    if (!r.ok) {
      setError((r.data.error as string) ?? "That did not go through.");
      return null;
    }
    after?.();
    router.refresh();
    return r.data;
  };
  return { busy, error, run };
}

export function ContractForm({
  institutions,
  versions,
  setups,
}: {
  institutions: Array<{ id: string; name: string }>;
  versions: PackageVersion[];
  setups: Array<{ sku: string; name: string }>;
}) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({
    institutionId: institutions[0]?.id ?? "",
    institutionName: "",
    institutionKind: "bank",
    programme: "",
    versionId: versions[0]?.id ?? "",
    packages: "",
    priceEach: "",
    setupSku: setups[0]?.sku ?? "",
    allocateUntil: "",
    transition: "",
  });
  const { busy, error, run } = useAction(() => setOpen(false));
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const v = versions.find((x) => x.id === f.versionId) ?? null;
  const n = parseInt(f.packages, 10);
  const price = f.priceEach === "" ? (v?.listAmount ?? 0) : Number(f.priceEach);

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={quiet} disabled={versions.length === 0 || setups.length === 0}>
        Record a new sponsor contract
      </button>
    );
  }
  return (
    <form
      className="flex flex-col gap-3 rounded-[14px] border border-line-brand bg-teal-light p-3"
      onSubmit={(e) => {
        e.preventDefault();
        run({ action: "create_contract", ...f, institutionId: f.institutionId === "new" ? "" : f.institutionId, priceEach: price });
      }}
    >
      <label className="flex flex-col gap-1">
        <span className={label}>Sponsor</span>
        <select value={f.institutionId} onChange={set("institutionId")} className={input}>
          {institutions.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
          <option value="new">A new sponsor</option>
        </select>
      </label>
      {(f.institutionId === "new" || institutions.length === 0) && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label className="flex flex-col gap-1"><span className={label}>Sponsor&apos;s name</span><input value={f.institutionName} onChange={set("institutionName")} maxLength={80} placeholder="Fidelity Bank Ghana" className={input} /></label>
          <label className="flex flex-col gap-1">
            <span className={label}>What it is</span>
            <select value={f.institutionKind} onChange={set("institutionKind")} className={input}>{KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          </label>
        </div>
      )}
      <label className="flex flex-col gap-1"><span className={label}>Programme</span><input value={f.programme} onChange={set("programme")} maxLength={80} placeholder="SME Growth Programme 2027" className={input} /></label>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <label className="flex flex-col gap-1">
          <span className={label}>Package</span>
          <select value={f.versionId} onChange={(e) => setF({ ...f, versionId: e.target.value, priceEach: "" })} className={input}>
            {versions.map((x) => <option key={x.id} value={x.id}>{x.name}, version {x.version}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className={label}>Setup the work is filed under</span>
          <select value={f.setupSku} onChange={set("setupSku")} className={input}>{setups.map((s) => <option key={s.sku} value={s.sku}>{s.name}</option>)}</select>
        </label>
        <label className="flex flex-col gap-1"><span className={label}>How many packages</span><input value={f.packages} onChange={set("packages")} inputMode="numeric" placeholder="50" className={input} /></label>
        <label className="flex flex-col gap-1">
          <span className={label}>Price of each, GHS</span>
          <input value={f.priceEach} onChange={set("priceEach")} inputMode="decimal" placeholder={v ? String(v.listAmount) : ""} className={input} />
          {v && <span className="text-[12px] text-neutral-600">List {ghsText(v.listAmount)}, lowest {ghsText(v.floorAmount)}</span>}
        </label>
        <label className="flex flex-col gap-1"><span className={label}>Last day to give packages</span><input type="date" value={f.allocateUntil} min={today()} onChange={set("allocateUntil")} className={input} /></label>
      </div>
      <label className="flex flex-col gap-1">
        <span className={label}>What happens when a package ends</span>
        <textarea value={f.transition} onChange={set("transition")} maxLength={400} rows={3} placeholder="Your records stay yours and free. Paid parts stop at the end of their days unless you renew them yourself." className={`${input} py-2`} />
        <span className="text-[12px] text-neutral-600">The owner reads this before accepting, so say it plainly.</span>
      </label>
      {Number.isFinite(n) && n > 0 && price > 0 && (
        <p className="text-[13px] text-ink">The contract is worth {ghsText(n * price)}. Packages can be given only as the sponsor&apos;s money arrives.</p>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy} className={strong}>{busy ? "Recording the contract" : "Record this contract"}</button>
        <button type="button" onClick={() => setOpen(false)} className={plain}>Put it away</button>
      </div>
      {error && <p role="alert" className="text-[12.5px] text-danger-ink">{error}</p>}
    </form>
  );
}

export function PaymentForm({ contractId }: { contractId: string }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ amount: "", way: "bank_transfer", reference: "", receivedOn: today() });
  const { busy, error, run } = useAction(() => {
    setOpen(false);
    setF({ amount: "", way: "bank_transfer", reference: "", receivedOn: today() });
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  if (!open) return <button type="button" onClick={() => setOpen(true)} className={quiet}>Record money received</button>;
  return (
    <form
      className="flex flex-col gap-2 rounded-[14px] border border-line-brand bg-teal-light p-3"
      onSubmit={(e) => {
        e.preventDefault();
        run({ action: "record_payment", contractId, ...f });
      }}
    >
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <label className="flex flex-col gap-1"><span className={label}>Amount, GHS</span><input value={f.amount} onChange={set("amount")} inputMode="decimal" placeholder="90000" className={input} /></label>
        <label className="flex flex-col gap-1">
          <span className={label}>How it came</span>
          <select value={f.way} onChange={set("way")} className={input}>
            <option value="bank_transfer">Bank transfer</option>
            <option value="momo">MoMo</option>
            <option value="cheque">Cheque</option>
          </select>
        </label>
        <label className="flex flex-col gap-1"><span className={label}>Reference</span><input value={f.reference} onChange={set("reference")} maxLength={80} placeholder="GCB-TT-20270114" className={input} /></label>
        <label className="flex flex-col gap-1"><span className={label}>Received on</span><input type="date" value={f.receivedOn} max={today()} onChange={set("receivedOn")} className={input} /></label>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy} className={strong}>{busy ? "Recording it" : "Record this payment"}</button>
        <button type="button" onClick={() => setOpen(false)} className={plain}>Put it away</button>
      </div>
      {error && <p role="alert" className="text-[12.5px] text-danger-ink">{error}</p>}
    </form>
  );
}

function ReasonAction({ open: openLabel, submit, busyLabel, keep, placeholder, body }: { open: string; submit: string; busyLabel: string; keep: string; placeholder: string; body: Record<string, unknown> }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const { busy, error, run } = useAction(() => setOpen(false));
  if (!open) return <button type="button" onClick={() => setOpen(true)} className={plain}>{openLabel}</button>;
  return (
    <form
      className="flex w-full flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        run({ ...body, reason });
      }}
    >
      <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder={placeholder} className={input} />
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy} className={strong}>{busy ? busyLabel : submit}</button>
        <button type="button" onClick={() => setOpen(false)} className={plain}>{keep}</button>
      </div>
      {error && <p role="alert" className="text-[12.5px] text-danger-ink">{error}</p>}
    </form>
  );
}

export function VoidPayment({ id }: { id: string }) {
  return <ReasonAction open="Void it" submit="Void this payment" busyLabel="Voiding it" keep="Keep it" placeholder="Why, for example: entered twice by mistake" body={{ action: "void_payment", paymentId: id }} />;
}

export function WithdrawOffer({ id }: { id: string }) {
  return <ReasonAction open="Take it back" submit="Take this offer back" busyLabel="Taking it back" keep="Keep it" placeholder="Why, for example: the business closed for now" body={{ action: "withdraw", allocationId: id }} />;
}

export function GiveForm({ contractId, businesses, needsEstimate }: { contractId: string; businesses: Array<{ id: string; name: string; city: string | null }>; needsEstimate: boolean }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [chosen, setChosen] = useState<string | null>(null);
  const [estimate, setEstimate] = useState("");
  const { busy, error, run } = useAction(() => {
    setOpen(false);
    setQ("");
    setChosen(null);
  });
  const matches = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (s.length < 2) return [];
    return businesses.filter((b) => b.name.toLowerCase().includes(s)).slice(0, 6);
  }, [q, businesses]);
  const picked = businesses.find((b) => b.id === chosen) ?? null;
  if (!open) return <button type="button" onClick={() => setOpen(true)} className={quiet}>Give a package to a business</button>;
  return (
    <form
      className="flex flex-col gap-2 rounded-[14px] border border-line-brand bg-teal-light p-3"
      onSubmit={(e) => {
        e.preventDefault();
        run({ action: "give", contractId, businessId: chosen ?? "", estimate });
      }}
    >
      {picked ? (
        <p className="flex flex-wrap items-center gap-2 text-[13.5px] text-ink">
          <span className="font-semibold">{picked.name}{picked.city ? `, ${picked.city}` : ""}</span>
          <button type="button" onClick={() => setChosen(null)} className={plain}>Choose another</button>
        </p>
      ) : (
        <label className="flex flex-col gap-1">
          <span className={label}>Which business?</span>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Start typing its name" className={input} />
          {matches.length > 0 && (
            <ul className="flex flex-col divide-y divide-neutral-200 rounded-[12px] bg-white">
              {matches.map((b) => (
                <li key={b.id}>
                  <button type="button" onClick={() => setChosen(b.id)} className="tap flex min-h-[44px] w-full items-center px-3 text-left text-[13.5px] text-ink">
                    {b.name}{b.city ? `, ${b.city}` : ""}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {q.trim().length >= 2 && matches.length === 0 && <span className="text-[12.5px] text-neutral-600">No business in Ghana by that name.</span>}
        </label>
      )}
      {needsEstimate && (
        <label className="flex flex-col gap-1">
          <span className={label}>How long the setup work takes</span>
          <input value={estimate} onChange={(e) => setEstimate(e.target.value)} maxLength={120} placeholder="About 5 working days" className={input} />
        </label>
      )}
      <p className="text-[12.5px] text-neutral-600">The owner sees it on their setup page, held 14 days, and accepts it with one tap. Nothing is charged to them.</p>
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy || !chosen} className={strong}>{busy ? "Giving it" : "Give this package"}</button>
        <button type="button" onClick={() => setOpen(false)} className={plain}>Put it away</button>
      </div>
      {error && <p role="alert" className="text-[12.5px] text-danger-ink">{error}</p>}
    </form>
  );
}
