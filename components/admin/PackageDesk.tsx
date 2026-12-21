"use client";

// Business solutions in Control Center (Package Builder, Phase 2, 0186):
// drafting a package from what Ascend sells today, approving or retiring a
// version, and quoting an approved version on a business's setup request.
// Totals and floors shown here are worked out the way the database works
// them out; the database checks them again when the quote is written.

import { useId, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { coveredUntil, floorFor, ghsText, partSummary, refusalText, type Holding, type PackageVersion } from "@/lib/billing/packages";

async function post(body: Record<string, unknown>) {
  try {
    const r = await fetch("/api/admin/packages", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { ok: r.ok, data: (await r.json().catch(() => ({}))) as Record<string, unknown> };
  } catch {
    return { ok: false, data: { error: "We could not reach the server. Try again." } as Record<string, unknown> };
  }
}

const input = "min-h-[44px] w-full rounded-[10px] border border-neutral-300 bg-white px-3 text-[16px] text-ink focus:border-teal-700 focus:outline-none sm:text-[15px]";
const quiet = "tap inline-flex min-h-[44px] items-center justify-center rounded-control border border-line-brand bg-white px-3 text-[13px] font-bold text-teal-800 disabled:opacity-60";
const strong = "tap inline-flex min-h-[44px] items-center justify-center rounded-control bg-teal-700 px-4 text-[13.5px] font-bold text-white hover:bg-teal-800 disabled:opacity-60";
const plain = "tap min-h-[44px] px-2 text-[13px] font-semibold text-neutral-600";
const lines = (t: string) => t.split("\n").map((s) => s.trim()).filter(Boolean);
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: "Africa/Accra", day: "numeric", month: "short", year: "numeric" });

/** Something on sale that can go in a package. */
export interface Saleable {
  sku: string;
  name: string;
  kind: "pass" | "pack";
  amount: number;
  durationDays: number | null;
  units: number | null;
}

export interface Row {
  kind: "pass" | "pack" | "work";
  sku: string;
  starts: "payment" | "go_live";
  quantity: string;
  label: string;
  amount: string;
  detail: string;
  /** Steps on work, one per line (0191). */
  steps: string;
}

export interface EditorStart {
  versionId?: string;
  templateKey: string;
  name: string;
  description?: string;
  parts: Array<{ kind: "pass" | "pack" | "work"; sku: string | null; starts: "payment" | "go_live"; quantity: number; label: string; listAmount: number; detail: string | null; milestones?: string[] }>;
  floorAmount: number;
  startWithinDays: number;
  terms: string[];
}

export function PackageEditor({ saleable, start, newTemplate = false, label }: { saleable: Saleable[]; start?: EditorStart; newTemplate?: boolean; label: string }) {
  const router = useRouter();
  const bySku = new Map(saleable.map((s) => [s.sku, s]));
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState(start?.templateKey ?? "");
  const [name, setName] = useState(start?.name ?? "");
  const [description, setDescription] = useState(start?.description ?? "");
  const [rows, setRows] = useState<Row[]>(
    start?.parts.length ? start.parts.map((p) => {
      const s = p.sku ? bySku.get(p.sku) : undefined;
      // A part's own name is kept only where it differs from the price book's.
      return {
        kind: p.kind,
        sku: p.sku ?? "",
        starts: p.starts,
        quantity: String(p.quantity || 1),
        label: p.kind === "work" || !s || p.label !== s.name ? p.label : "",
        steps: (p.milestones ?? []).join("\n"),
        amount: p.kind === "work" ? String(p.listAmount) : "",
        detail: p.detail ?? "",
      };
    }) : [blankRow("work")],
  );
  const [floor, setFloor] = useState(start ? String(start.floorAmount) : "");
  const [within, setWithin] = useState(String(start?.startWithinDays ?? 60));
  const [terms, setTerms] = useState((start?.terms ?? []).join("\n"));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const list = listOf(rows, bySku);

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={newTemplate ? strong : quiet}>
        {label}
      </button>
    );
  }

  return (
    <form
      className="flex flex-col gap-3 rounded-[14px] bg-neutral-50 p-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        const r = await post({
          action: "save_version",
          templateKey: key,
          name,
          description,
          versionId: start?.versionId,
          components: toComponents(rows),
          floorAmount: Number(floor),
          startWithinDays: parseInt(within, 10),
          terms: lines(terms),
        });
        setBusy(false);
        if (!r.ok) return setError((r.data.error as string) ?? "That did not go through.");
        setOpen(false);
        router.refresh();
      }}
    >
      {newTemplate ? (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_200px]">
          <label className="flex flex-col gap-1">
            <span className="text-[13px] font-bold text-ink">Name the owner reads</span>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Counter Starter" className={input} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[13px] font-bold text-ink">Short name, never changes</span>
            <input value={key} onChange={(e) => setKey(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "_"))} maxLength={41} placeholder="counter_starter" className={input} />
          </label>
          <label className="flex flex-col gap-1 sm:col-span-2">
            <span className="text-[13px] font-bold text-ink">Who it is for, in one line</span>
            <input value={description} onChange={(e) => setDescription(e.target.value)} maxLength={200} placeholder="A shop with one counter moving its products in from Excel" className={input} />
          </label>
        </div>
      ) : null}

      <PartRows rows={rows} setRows={setRows} saleable={saleable} goLive />

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <label className="flex flex-col gap-1">
          <span className="text-[13px] font-bold text-ink">Lowest price Ascend accepts, GHS</span>
          <input value={floor} onChange={(e) => setFloor(e.target.value)} inputMode="decimal" placeholder={list > 0 ? String(Math.round(list * 0.85)) : "GHS"} className={input} />
          <span className="text-[12px] text-neutral-600">A quote can go down to this, never below. It shrinks with any part left out.</span>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[13px] font-bold text-ink">Parts waiting for the setup start within, days</span>
          <input value={within} onChange={(e) => setWithin(e.target.value)} inputMode="numeric" className={input} />
          <span className="text-[12px] text-neutral-600">If the setup stalls, they start anyway this many days after payment.</span>
        </label>
      </div>
      <label className="flex flex-col gap-1">
        <span className="text-[13px] font-bold text-ink">Terms the owner reads, one per line</span>
        <textarea value={terms} onChange={(e) => setTerms(e.target.value)} rows={2} maxLength={1000} placeholder="Support by WhatsApp during the first 30 days" className={`${input} py-2`} />
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy} className={strong}>
          {busy ? "Saving the draft" : start?.versionId ? "Save the draft" : "Save as a draft"}
        </button>
        <button type="button" onClick={() => setOpen(false)} className={plain}>
          Put it away
        </button>
      </div>
      {error && <p role="alert" className="text-[12.5px] text-danger-ink">{error}</p>}
    </form>
  );
}

export function VersionAction({ versionId, action, label, warn }: { versionId: string; action: "approve" | "retire"; label: string; warn?: string }) {
  const router = useRouter();
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-2">
        {warn && !sure ? (
          <button type="button" onClick={() => setSure(true)} className={quiet}>
            {label}
          </button>
        ) : (
          <>
            {warn && <span className="text-[12.5px] text-ink">{warn}</span>}
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setError(null);
                const r = await post({ action, versionId });
                setBusy(false);
                if (!r.ok) return setError((r.data.error as string) ?? "That did not go through.");
                router.refresh();
              }}
              className={action === "approve" ? strong : quiet}
            >
              {busy ? (action === "approve" ? "Approving" : "Retiring") : warn ? `Yes, ${label.toLowerCase()}` : label}
            </button>
            {warn && (
              <button type="button" onClick={() => setSure(false)} className={plain}>
                Keep it
              </button>
            )}
          </>
        )}
      </div>
      {error && <p role="alert" className="text-[12.5px] text-danger-ink">{error}</p>}
    </div>
  );
}

/** Quoting an approved package on a setup request. */
const REPORT_SETS = ["intelligence", "reports_all", "reports_sales_stock"];

export function PackageQuoter({
  requestId,
  businessId,
  versions,
  held,
  requote = false,
  places = [],
}: {
  requestId: string;
  businessId: string;
  versions: PackageVersion[];
  held: Holding;
  requote?: boolean;
  /** The business's active places, oldest first (0193). */
  places?: Array<{ id: string; name: string }>;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [versionId, setVersionId] = useState(versions[0]?.id ?? "");
  const v = versions.find((x) => x.id === versionId) ?? null;
  const [leave, setLeave] = useState<number[]>([]);
  const [amount, setAmount] = useState("");
  const [estimate, setEstimate] = useState("");
  const [included, setIncluded] = useState("");
  const [excluded, setExcluded] = useState("");
  const [provides, setProvides] = useState("");
  const [held_, setHeld] = useState("7");
  const [at, setAt] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // 0196: a price past the discount limit goes to another person first.
  const [needsApproval, setNeedsApproval] = useState(false);
  const [reason, setReason] = useState("");
  const [asked, setAsked] = useState<string | null>(null);

  const view = useMemo(() => {
    if (!v) return null;
    const rows = v.parts.map((p, k) => ({ p, pos: k + 1, covered: coveredUntil(p, held) }));
    const kept = rows.filter((r) => r.covered === false && !leave.includes(r.pos));
    const keptList = kept.reduce((n, r) => n + r.p.listAmount, 0);
    return { rows, kept, keptList, floor: keptList > 0 ? floorFor(v, keptList) : 0, needsEstimate: kept.some((r) => r.p.kind === "work" || r.p.starts === "go_live") };
  }, [v, held, leave]);

  if (versions.length === 0) return null;
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={quiet}>
        {requote ? "Replace it with a package quote" : "Quote a package instead"}
      </button>
    );
  }
  const price = amount === "" ? view?.keptList ?? 0 : Number(amount);
  const changePrice = (x: string) => {
    setAmount(x);
    setNeedsApproval(false);
    setError(null);
  };
  // Reports are made one place at a time, so only a report pass can cover some places.
  const placeable = places.length > 1 && !!v && v.parts.some((p) => p.kind === "pass" && !!p.productSetKey && REPORT_SETS.includes(p.productSetKey));
  const off = view && view.keptList > 0 ? Math.round((1 - price / view.keptList) * 100) : 0;

  return (
    <form
      className="flex flex-col gap-3 rounded-[14px] border border-line-brand bg-teal-light p-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!view) return;
        setBusy(true);
        setError(null);
        const quote = {
          requestId,
          businessId,
          versionId,
          amount: price,
          leaveOut: leave,
          included: lines(included),
          excluded: lines(excluded),
          ownerProvides: lines(provides),
          estimate,
          heldDays: parseInt(held_, 10),
          ...(placeable && at.length > 0 && at.length < places.length ? { places: at } : {}),
        };
        const r = await post(needsApproval ? { action: "ask_approval", ...quote, reason } : { action: "write_quote", ...quote });
        setBusy(false);
        if (!r.ok) {
          if (r.data.needsApproval === true) setNeedsApproval(true);
          return setError((r.data.error as string) ?? "That did not go through.");
        }
        if (needsApproval) {
          setAsked((r.data.row as { reference?: string } | undefined)?.reference ?? "");
          return router.refresh();
        }
        router.refresh();
      }}
    >
      <label className="flex flex-col gap-1">
        <span className="text-[13px] font-bold text-ink">Package</span>
        <select
          value={versionId}
          onChange={(e) => {
            setVersionId(e.target.value);
            setLeave([]);
            setAmount("");
            setNeedsApproval(false);
          }}
          className={input}
        >
          {versions.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}, version {x.version}, {ghsText(x.listAmount)}
            </option>
          ))}
        </select>
      </label>

      {placeable && (
        <fieldset className="flex flex-col gap-1 rounded-[12px] bg-white px-3 py-2">
          <legend className="text-[13px] font-bold text-ink">Which places are the reports for?</legend>
          {places.map((pl) => (
            <label key={pl.id} className="tap flex min-h-[44px] items-center gap-2 text-[13.5px] text-ink">
              <input
                type="checkbox"
                checked={at.includes(pl.id)}
                onChange={(e) => setAt(e.target.checked ? [...at, pl.id] : at.filter((x) => x !== pl.id))}
                className="h-5 w-5 accent-teal-700"
              />
              {pl.name}
            </label>
          ))}
          <span className="text-[12px] text-neutral-600">
            {at.length === 0 || at.length === places.length
              ? "None or every place ticked: the whole business, including places added later."
              : "Reports cover only the ticked places. Everything else in the package covers the whole business, and the quote says so."}
          </span>
        </fieldset>
      )}

      {view && (
        <ul className="flex flex-col divide-y divide-neutral-200 rounded-[12px] bg-white">
          {view.rows.map(({ p, pos, covered }) => (
            <li key={pos} className="flex items-start gap-3 px-3 py-2">
              {covered === false ? (
                <input
                  type="checkbox"
                  aria-label={`Include ${p.label}`}
                  checked={!leave.includes(pos)}
                  onChange={(e) => setLeave(e.target.checked ? leave.filter((x) => x !== pos) : [...leave, pos])}
                  className="mt-1 h-5 w-5 shrink-0 accent-teal-700"
                />
              ) : (
                <span className="mt-0.5 shrink-0 rounded-full bg-gold-light px-2 py-0.5 text-[11px] font-bold text-gold-ink">Already theirs</span>
              )}
              <span className="flex min-w-0 flex-1 flex-col">
                <span className={`text-[13.5px] font-semibold ${covered === false && !leave.includes(pos) ? "text-ink" : "text-neutral-500 line-through decoration-neutral-400"}`}>{p.label}</span>
                <span className="text-[12px] text-neutral-600">
                  {covered === false ? partSummary(p) : covered === null ? "They hold it with no end date, so it is left out" : `They hold it until ${day(covered)}, so it is left out`}
                </span>
                {covered === false && p.kind === "pass" && p.starts === "payment" && p.productSetKey && held[p.productSetKey] && (
                  <span className="text-[12px] font-semibold text-gold-ink">
                    They have it until {day(held[p.productSetKey] as string)}. If they bought it, those days come off this part&apos;s price on the quote.
                  </span>
                )}
              </span>
              <span className="num shrink-0 text-[13px] text-neutral-600">{ghsText(p.listAmount)}</span>
            </li>
          ))}
        </ul>
      )}

      {view && view.keptList > 0 && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr]">
          <label className="flex flex-col gap-1">
            <span className="text-[13px] font-bold text-ink">Price for this business, GHS</span>
            <input value={amount} onChange={(e) => changePrice(e.target.value)} inputMode="decimal" placeholder={String(view.keptList)} className={input} />
          </label>
          <p className="self-end text-[12.5px] leading-[1.5] text-neutral-600">
            List {ghsText(view.keptList)} · lowest {ghsText(view.floor)}
            {price > 0 && price < view.keptList ? ` · ${off}% below list` : ""}
            {price > 0 && price < view.floor && <span className="block font-semibold text-danger-ink">Below the lowest price for what is left.</span>}
            {price > view.keptList && <span className="block font-semibold text-danger-ink">Above the list price.</span>}
          </p>
        </div>
      )}

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_140px]">
        <label className="flex flex-col gap-1">
          <span className="text-[13px] font-bold text-ink">Estimate for this job{view?.needsEstimate ? "" : ", if any"}</span>
          <input value={estimate} onChange={(e) => setEstimate(e.target.value)} maxLength={120} placeholder="About 5 working days after you approve access" className={input} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[13px] font-bold text-ink">Held for days</span>
          <input value={held_} onChange={(e) => setHeld(e.target.value)} inputMode="numeric" className={input} />
        </label>
      </div>
      <label className="flex flex-col gap-1">
        <span className="text-[13px] font-bold text-ink">Included, one per line</span>
        <textarea value={included} onChange={(e) => setIncluded(e.target.value)} rows={2} placeholder="Leave empty to list the parts" className={`${input} py-2`} />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-[13px] font-bold text-ink">Not included, one per line</span>
        <textarea value={excluded} onChange={(e) => setExcluded(e.target.value)} rows={2} placeholder="Customer records and past sales" className={`${input} py-2`} />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-[13px] font-bold text-ink">What the owner provides, one per line</span>
        <textarea value={provides} onChange={(e) => setProvides(e.target.value)} rows={2} placeholder="Prices for every product" className={`${input} py-2`} />
      </label>
      {asked !== null ? (
        <p role="status" className="rounded-[10px] bg-white px-3 py-2 text-[13px] text-ink">
          Request {asked} is waiting on the Packages page. The owner sees nothing until it is approved.
        </p>
      ) : needsApproval ? (
        <label className="flex flex-col gap-1">
          <span className="text-[13px] font-bold text-ink">Why this price</span>
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={300} placeholder="Owner leads the Kejetia traders' association and will bring others" className={`${input} py-2`} />
          <span className="text-[12px] text-neutral-600">Change the price to send it now, or ask with your reason. The owner sees nothing until it is approved.</span>
        </label>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {asked === null && (
          <button type="submit" disabled={busy || !view || view.keptList <= 0} className={strong}>
            {needsApproval
              ? busy ? "Asking for approval" : "Ask for approval"
              : busy ? "Sending the quote" : requote ? "Replace the quote" : "Send the package quote to the owner"}
          </button>
        )}
        <button type="button" onClick={() => setOpen(false)} className={plain}>
          Put it away
        </button>
      </div>
      {error && <p role="alert" className="text-[12.5px] text-danger-ink">{error}</p>}
    </form>
  );
}

/** The list price of a set of parts, as the database works it out. */
export function listOf(rows: Row[], bySku: Map<string, Saleable>): number {
  return rows.reduce((n, r) => {
    if (r.kind === "work") return n + (Number(r.amount) || 0);
    const s = bySku.get(r.sku);
    return n + (s ? s.amount * (r.kind === "pack" ? Math.max(1, parseInt(r.quantity, 10) || 1) : 1) : 0);
  }, 0);
}

export const blankRow = (kind: Row["kind"] = "pass"): Row => ({ kind, sku: "", starts: "payment", quantity: "1", label: "", amount: "", detail: "", steps: "" });

export function toComponents(rows: Row[]) {
  return rows.map((x) =>
    x.kind === "work"
      ? { kind: "work", label: x.label, amount: Number(x.amount), detail: x.detail, milestones: x.steps.split("\n").map((s) => s.trim()).filter(Boolean) }
      : { kind: x.kind, sku: x.sku, starts: x.starts, quantity: parseInt(x.quantity, 10) || 1, label: x.label, detail: x.detail },
  );
}

/** Choosing parts: work with a list price, or passes and packs on sale. */
function PartRows({ rows, setRows, saleable, goLive }: { rows: Row[]; setRows: (r: Row[]) => void; saleable: Saleable[]; goLive: boolean }) {
  const uid = useId();
  const passes = saleable.filter((s) => s.kind === "pass");
  const packs = saleable.filter((s) => s.kind === "pack");
  const bySku = new Map(saleable.map((s) => [s.sku, s]));
  const list = listOf(rows, bySku);
  const set = (k: number, patch: Partial<Row>) => setRows(rows.map((x, i) => (i === k ? { ...x, ...patch } : x)));
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="text-[13px] font-bold text-ink">Parts</legend>
      <p className="text-[12.5px] text-neutral-600">Only what Ascend sells today. Each pass or pack switches on by itself when the owner pays; work is what Ascend does.</p>
      {rows.map((row, k) => {
        const s = bySku.get(row.sku);
        return (
          <div key={k} className="flex flex-col gap-2 rounded-[12px] border border-neutral-200 bg-white p-2">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-[150px_1fr]">
              <select aria-label={`Part ${k + 1} kind`} value={row.kind} onChange={(e) => set(k, { kind: e.target.value as Row["kind"], sku: "" })} className={input}>
                <option value="work">Work Ascend does</option>
                <option value="pass">A pass</option>
                <option value="pack">A pack of units</option>
              </select>
              {row.kind === "work" ? (
                <div className="grid grid-cols-[1fr_120px] gap-2">
                  <input aria-label={`Part ${k + 1} name`} value={row.label} onChange={(e) => set(k, { label: e.target.value })} maxLength={80} placeholder="Setup at one place" className={input} />
                  <input aria-label={`Part ${k + 1} list price in GHS`} value={row.amount} onChange={(e) => set(k, { amount: e.target.value })} inputMode="decimal" placeholder="GHS" className={input} />
                </div>
              ) : (
                <select aria-label={`Part ${k + 1}`} value={row.sku} onChange={(e) => set(k, { sku: e.target.value })} className={input}>
                  <option value="">Choose what it switches on</option>
                  {(row.kind === "pass" ? passes : packs).map((x) => (
                    <option key={x.sku} value={x.sku}>
                      {x.name}, {ghsText(x.amount)}
                      {x.kind === "pass" ? `, ${x.durationDays === 365 ? "12 months" : `${x.durationDays} days`}` : `, ${(x.units ?? 0).toLocaleString("en-GB")} units`}
                    </option>
                  ))}
                </select>
              )}
            </div>
            {row.kind === "pass" && (
              <div className="flex flex-wrap gap-x-4 gap-y-1" role="radiogroup" aria-label={`When part ${k + 1} starts`}>
                {(goLive ? (["payment", "go_live"] as const) : (["payment"] as const)).map((w) => (
                  <label key={w} className="flex min-h-[44px] items-center gap-2 text-[13px] text-ink">
                    <input type="radio" name={`${uid}-starts-${k}`} checked={row.starts === w} onChange={() => set(k, { starts: w })} className="h-5 w-5 accent-teal-700" />
                    {w === "payment" ? "Starts at payment" : "Starts when the owner accepts the setup"}
                  </label>
                ))}
              </div>
            )}
            {row.kind === "pack" && (
              <label className="flex items-center gap-2 text-[13px] text-ink">
                How many
                <input aria-label={`Part ${k + 1} how many`} value={row.quantity} onChange={(e) => set(k, { quantity: e.target.value })} inputMode="numeric" className={`${input} w-20`} />
                {s && <span className="text-neutral-600">{((s.units ?? 0) * (parseInt(row.quantity, 10) || 1)).toLocaleString("en-GB")} units in all</span>}
              </label>
            )}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {row.kind !== "work" && (
                <input aria-label={`Part ${k + 1} name the owner reads`} value={row.label} onChange={(e) => set(k, { label: e.target.value })} maxLength={80} placeholder={s ? s.name : "Name the owner reads"} className={input} />
              )}
              <input aria-label={`Part ${k + 1} detail`} value={row.detail} onChange={(e) => set(k, { detail: e.target.value })} maxLength={120} placeholder={row.kind === "work" ? "Up to 200 products from your Excel file" : "Leave empty to say when it starts"} className={input} />
            </div>
            {row.kind === "work" && (
              <label className="flex flex-col gap-1">
                <span className="text-[12.5px] font-semibold text-ink">Steps the owner sees, one per line (up to 8, optional)</span>
                <textarea aria-label={`Part ${k + 1} steps`} value={row.steps} onChange={(e) => set(k, { steps: e.target.value })} rows={3} placeholder={"Products imported\nPrices checked\nShop published"} className={`${input} py-2`} />
              </label>
            )}
            {rows.length > 1 && (
              <button type="button" onClick={() => setRows(rows.filter((_, i) => i !== k))} className={`${plain} self-start`}>
                Take this part out
              </button>
            )}
          </div>
        );
      })}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {rows.length < 12 && (
          <button type="button" onClick={() => setRows([...rows, blankRow()])} className="tap min-h-[44px] text-[13px] font-semibold text-teal-700">
            Add a part
          </button>
        )}
        <span className="num text-[13.5px] font-bold text-ink">List price {ghsText(list)}</span>
      </div>
    </fieldset>
  );
}

/** Adding to a paid package (0188): parts, a price within the package's own discount, sent to the owner's My Package. */
export function ChangeQuoter({ orderId, saleable, goLive, ratio }: { orderId: string; saleable: Saleable[]; goLive: boolean; ratio: number }) {
  const router = useRouter();
  const bySku = new Map(saleable.map((s) => [s.sku, s]));
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<Row[]>([blankRow("pack")]);
  const [amount, setAmount] = useState("");
  const [title, setTitle] = useState("");
  const [estimate, setEstimate] = useState("");
  const [note, setNote] = useState("");
  const [held, setHeld] = useState("7");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const list = listOf(rows, bySku);
  const floor = Math.round(list * ratio * 100) / 100;
  const price = amount === "" ? list : Number(amount);

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={quiet}>
        Add to this package
      </button>
    );
  }
  return (
    <form
      className="flex flex-col gap-3 rounded-[14px] bg-neutral-50 p-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        const r = await post({ action: "write_change", orderId, components: toComponents(rows), amount: price, title, estimate, note, heldDays: parseInt(held, 10) });
        setBusy(false);
        if (!r.ok) return setError((r.data.error as string) ?? "That did not go through.");
        setOpen(false);
        router.refresh();
      }}
    >
      <p className="text-[12.5px] text-neutral-600">
        {goLive
          ? "The owner has not accepted the setup yet, so work added here is accepted with it, and a pass can start with it."
          : "The setup is accepted, so passes start at payment, and work added here is done when you mark it delivered on Offers and delivery."}
      </p>
      <PartRows rows={rows} setRows={setRows} saleable={saleable} goLive={goLive} />
      {list > 0 && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label className="flex flex-col gap-1">
            <span className="text-[13px] font-bold text-ink">Price for this addition, GHS</span>
            <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder={String(list)} className={input} />
          </label>
          <p className="self-end text-[12.5px] leading-[1.5] text-neutral-600">
            List {ghsText(list)} · lowest {ghsText(floor)}, the package&apos;s own discount
            {price > 0 && price < floor && <span className="block font-semibold text-danger-ink">Below the lowest price.</span>}
            {price > list && <span className="block font-semibold text-danger-ink">Above the list price.</span>}
          </p>
        </div>
      )}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_140px]">
        <label className="flex flex-col gap-1">
          <span className="text-[13px] font-bold text-ink">Estimate, if there is work</span>
          <input value={estimate} onChange={(e) => setEstimate(e.target.value)} maxLength={120} placeholder="2 more working days" className={input} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[13px] font-bold text-ink">Held for days</span>
          <input value={held} onChange={(e) => setHeld(e.target.value)} inputMode="numeric" className={input} />
        </label>
      </div>
      <label className="flex flex-col gap-1">
        <span className="text-[13px] font-bold text-ink">Name the owner reads, if not the default</span>
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} placeholder="Another 250 products" className={input} />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-[13px] font-bold text-ink">A note to the owner</span>
        <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} rows={2} placeholder="As we discussed on WhatsApp, the second shop's stock." className={`${input} py-2`} />
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy || list <= 0} className={strong}>
          {busy ? "Sending the addition" : "Send the addition to the owner"}
        </button>
        <button type="button" onClick={() => setOpen(false)} className={plain}>
          Put it away
        </button>
      </div>
      {error && <p role="alert" className="text-[12.5px] text-danger-ink">{error}</p>}
    </form>
  );
}

/** Money back on one part of a paid package (0189). */
export function PartRefund({ lineId, label, left, on, ended }: { lineId: string; label: string; left: number; on: boolean; ended: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(String(left));
  const [way, setWay] = useState("balance");
  const [reference, setReference] = useState("");
  const [reason, setReason] = useState("");
  const [end, setEnd] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (left <= 0) return null;
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={plain}>
        Refund this part
      </button>
    );
  }
  return (
    <form
      className="flex flex-col gap-2 rounded-[12px] bg-neutral-50 p-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        const r = await post({ action: "refund_line", lineId, amount: Number(amount), way, reference, reason, endPart: end });
        setBusy(false);
        if (!r.ok) return setError((r.data.error as string) ?? "That did not go through.");
        setOpen(false);
        router.refresh();
      }}
    >
      <p className="text-[12.5px] text-neutral-600">
        Up to {ghsText(left)} can go back on {label}.{" "}
        {on ? "It stays on unless you end it." : ended ? "" : "It has not started, so it is cancelled with the refund."}
      </p>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <label className="flex flex-col gap-1">
          <span className="text-[13px] font-bold text-ink">Amount, GHS</span>
          <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" className={input} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[13px] font-bold text-ink">Where it goes</span>
          <select value={way} onChange={(e) => setWay(e.target.value)} className={input}>
            <option value="balance">Their Ascend Balance</option>
            <option value="momo">Sent back by MoMo</option>
            <option value="bank_transfer">Sent back by bank transfer</option>
            <option value="card">Back to their card</option>
          </select>
        </label>
      </div>
      {way !== "balance" && (
        <label className="flex flex-col gap-1">
          <span className="text-[13px] font-bold text-ink">Reference Finance sent it with</span>
          <input value={reference} onChange={(e) => setReference(e.target.value)} maxLength={80} placeholder="MoMo or bank reference" className={input} />
        </label>
      )}
      <label className="flex flex-col gap-1">
        <span className="text-[13px] font-bold text-ink">Why, in a sentence the owner reads</span>
        <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="Fewer products to move than agreed" className={input} />
      </label>
      {on && (
        <label className="flex min-h-[44px] items-center gap-2 text-[13px] text-ink">
          <input type="checkbox" checked={end} onChange={(e) => setEnd(e.target.checked)} className="h-5 w-5 accent-teal-700" />
          End it today as well
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy} className={strong}>
          {busy ? "Recording the refund" : `Refund ${ghsText(Number(amount) || 0)}`}
        </button>
        <button type="button" onClick={() => setOpen(false)} className={plain}>
          Keep it as it is
        </button>
      </div>
      {error && <p role="alert" className="text-[12.5px] text-danger-ink">{error}</p>}
    </form>
  );
}

/** A step on a package's work, ticked or unticked by Ascend (0191). */
export function StepTick({ id, name, done, open }: { id: string; name: string; done: boolean; open: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="flex flex-col">
      <label className="flex min-h-[44px] items-center gap-2 text-[13px] text-ink">
        <input
          type="checkbox"
          checked={done}
          disabled={!open || busy}
          onChange={async (e) => {
            setBusy(true);
            setError(null);
            const r = await post({ action: "tick_step", milestoneId: id, done: e.target.checked });
            setBusy(false);
            if (!r.ok) return setError((r.data.error as string) ?? "That did not go through.");
            router.refresh();
          }}
          className="h-5 w-5 accent-teal-700"
        />
        {name}
      </label>
      {error && <span role="alert" className="text-[12px] text-danger-ink">{error}</span>}
    </span>
  );
}

/** What the work waits for from the owner (0191). */
export function BlockerForm({ orderId, work }: { orderId: string; work: Array<{ id: string; label: string }> }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [says, setSays] = useState("");
  const [lineId, setLineId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={plain}>
        Waiting on the owner for something
      </button>
    );
  }
  return (
    <form
      className="flex flex-col gap-2 rounded-[12px] bg-neutral-50 p-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        const r = await post({ action: "raise_blocker", orderId, lineId, says });
        setBusy(false);
        if (!r.ok) return setError((r.data.error as string) ?? "That did not go through.");
        setOpen(false);
        setSays("");
        router.refresh();
      }}
    >
      <label className="flex flex-col gap-1">
        <span className="text-[13px] font-bold text-ink">What you need from them, as they will read it</span>
        <input value={says} onChange={(e) => setSays(e.target.value)} maxLength={200} placeholder="Your price list for the second shop" className={input} />
      </label>
      {work.length > 0 && (
        <label className="flex flex-col gap-1">
          <span className="text-[13px] font-bold text-ink">Which work it holds up</span>
          <select value={lineId} onChange={(e) => setLineId(e.target.value)} className={input}>
            <option value="">The package as a whole</option>
            {work.map((w) => (
              <option key={w.id} value={w.id}>
                {w.label}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy} className={strong}>
          {busy ? "Telling the owner" : "Show it to the owner"}
        </button>
        <button type="button" onClick={() => setOpen(false)} className={plain}>
          Put it away
        </button>
      </div>
      {error && <p role="alert" className="text-[12.5px] text-danger-ink">{error}</p>}
    </form>
  );
}

export function ClearBlocker({ id }: { id: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="flex flex-col">
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          const r = await post({ action: "clear_blocker", blockerId: id });
          setBusy(false);
          if (!r.ok) return setError((r.data.error as string) ?? "That did not go through.");
          router.refresh();
        }}
        className={plain}
      >
        {busy ? "Recording it" : "They sent it"}
      </button>
      {error && <span role="alert" className="text-[12px] text-danger-ink">{error}</span>}
    </span>
  );
}

const COST_KINDS: Array<[string, string]> = [
  ["operator_time", "Operator time"],
  ["travel", "Travel"],
  ["device", "A device"],
  ["third_party", "Paid to someone else"],
  ["other", "Something else"],
];
export const costKindLabel = (k: string) => COST_KINDS.find(([v]) => v === k)?.[1] ?? k;

/** A cost of delivering a package, for Ascend only (0192). */
export function CostForm({ orderId, today }: { orderId: string; today: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState("operator_time");
  const [what, setWhat] = useState("");
  const [who, setWho] = useState("");
  const [amount, setAmount] = useState("");
  const [days, setDays] = useState("");
  const [spentOn, setSpentOn] = useState(today);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={plain}>
        Record a cost
      </button>
    );
  }
  return (
    <form
      className="flex flex-col gap-2 rounded-[12px] bg-neutral-50 p-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        const r = await post({ action: "record_cost", orderId, kind, what, who, amount: Number(amount), days: kind === "operator_time" ? days : "", spentOn });
        setBusy(false);
        if (!r.ok) return setError((r.data.error as string) ?? "That did not go through.");
        setOpen(false);
        setWhat("");
        setAmount("");
        setDays("");
        router.refresh();
      }}
    >
      <p className="text-[12.5px] text-neutral-600">For Ascend only. The owner never sees costs.</p>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <label className="flex flex-col gap-1">
          <span className="text-[13px] font-bold text-ink">Kind</span>
          <select value={kind} onChange={(e) => setKind(e.target.value)} className={input}>
            {COST_KINDS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[13px] font-bold text-ink">GHS</span>
          <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder="600" className={input} />
        </label>
      </div>
      <label className="flex flex-col gap-1">
        <span className="text-[13px] font-bold text-ink">What it was</span>
        <input value={what} onChange={(e) => setWhat(e.target.value)} maxLength={200} placeholder="Importing products from the Excel file" className={input} />
      </label>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <label className="flex flex-col gap-1">
          <span className="text-[13px] font-bold text-ink">Who did or supplied it</span>
          <input value={who} onChange={(e) => setWho(e.target.value)} maxLength={80} placeholder="Kwame, operator" className={input} />
        </label>
        {kind === "operator_time" && (
          <label className="flex flex-col gap-1">
            <span className="text-[13px] font-bold text-ink">Days</span>
            <input value={days} onChange={(e) => setDays(e.target.value)} inputMode="decimal" placeholder="1.5" className={input} />
          </label>
        )}
        <label className="flex flex-col gap-1">
          <span className="text-[13px] font-bold text-ink">Day it was spent</span>
          <input type="date" value={spentOn} max={today} onChange={(e) => setSpentOn(e.target.value)} className={input} />
        </label>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy} className={strong}>
          {busy ? "Recording the cost" : "Record this cost"}
        </button>
        <button type="button" onClick={() => setOpen(false)} className={plain}>
          Put it away
        </button>
      </div>
      {error && <p role="alert" className="text-[12.5px] text-danger-ink">{error}</p>}
    </form>
  );
}

export function VoidCost({ id }: { id: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={plain}>
        Void it
      </button>
    );
  }
  return (
    <form
      className="flex w-full flex-col gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        const r = await post({ action: "void_cost", costId: id, reason });
        setBusy(false);
        if (!r.ok) return setError((r.data.error as string) ?? "That did not go through.");
        setOpen(false);
        router.refresh();
      }}
    >
      <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="Why, for example: recorded on the wrong package" className={input} />
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy} className={strong}>
          {busy ? "Voiding it" : "Void this cost"}
        </button>
        <button type="button" onClick={() => setOpen(false)} className={plain}>
          Keep it
        </button>
      </div>
      {error && <p role="alert" className="text-[12.5px] text-danger-ink">{error}</p>}
    </form>
  );
}

const WANTS: Array<[string, string]> = [
  ["sell_in_person", "Selling at the counter"],
  ["shop", "An online Shop"],
  ["services", "Bookings for services"],
  ["documents", "Invoices and receipts"],
  ["move_records", "Moving their records in"],
  ["another_place", "Another place"],
  ["printing", "Receipt printing"],
  ["device", "A till device"],
];
const STARTS: Array<[string, string]> = [
  ["pos", "Selling at the counter"],
  ["shop", "An online Shop"],
  ["services", "Bookings"],
  ["documents", "Invoices and documents"],
];

/** A package for a business that is not on Ascend yet (0194): the owner claims it with a link. */
export function ProspectForm({ versions, setups }: { versions: PackageVersion[]; setups: Array<{ sku: string; name: string }> }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ businessName: "", city: "", ownerName: "", phone: "", entry: "pos", setupSku: setups[0]?.sku ?? "", productCount: "", recordsNow: "", amount: "", estimate: "", provides: "", heldDays: "7", openDays: "30", note: "" });
  const [wants, setWants] = useState<string[]>(["sell_in_person"]);
  const [versionId, setVersionId] = useState(versions[0]?.id ?? "");
  const [leave, setLeave] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [made, setMade] = useState<{ reference: string; link: string; phone: string; text: string; hasAccount: boolean } | null>(null);
  const v = versions.find((x) => x.id === versionId) ?? null;
  const keptList = v ? v.parts.reduce((n, p, k) => n + (leave.includes(k + 1) ? 0 : p.listAmount), 0) : 0;
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  if (made) {
    return (
      <div className="flex flex-col gap-2 rounded-[14px] border border-line-brand bg-teal-light p-3">
        <p className="text-[13.5px] font-bold text-ink">Prospect {made.reference} is ready. This link is shown once.</p>
        <p className="break-all rounded-[10px] bg-white px-3 py-2 font-mono text-[12.5px] text-ink">{made.link}</p>
        {made.hasAccount && <p className="text-[12.5px] text-gold-ink">This number is already on Ascend. Claiming adds a new business beside theirs; if the package is for their existing business, withdraw this and quote it on their setup request instead.</p>}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={quiet} onClick={() => navigator.clipboard?.writeText(made.link)}>
            Copy the link
          </button>
          <a className={strong} href={`https://wa.me/${made.phone.replace(/\D/g, "")}?text=${encodeURIComponent(made.text)}`} target="_blank" rel="noreferrer">
            Send it on WhatsApp
          </a>
          <button type="button" className={plain} onClick={() => { setMade(null); setOpen(false); router.refresh(); }}>
            Put it away
          </button>
        </div>
      </div>
    );
  }
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={quiet} disabled={versions.length === 0 || setups.length === 0}>
        Prepare a package for a business not on Ascend
      </button>
    );
  }
  return (
    <form
      className="flex flex-col gap-3 rounded-[14px] border border-line-brand bg-teal-light p-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        const r = await post({
          action: "create_prospect",
          businessName: f.businessName, city: f.city, ownerName: f.ownerName, phone: f.phone, entry: f.entry, setupSku: f.setupSku,
          wants, productCount: f.productCount, recordsNow: f.recordsNow, versionId, leaveOut: leave,
          amount: f.amount === "" ? keptList : Number(f.amount), estimate: f.estimate, ownerProvides: lines(f.provides),
          heldDays: parseInt(f.heldDays, 10), openDays: parseInt(f.openDays, 10), note: f.note,
        });
        setBusy(false);
        if (!r.ok) return setError((r.data.error as string) ?? "That did not go through.");
        const row = r.data.row as { reference: string; token: string; has_account: boolean };
        const link = `${window.location.origin}/claim/${row.token}`;
        const first = f.ownerName.trim().split(" ")[0];
        setMade({
          reference: row.reference,
          link,
          phone: (r.data.phone as string) ?? f.phone,
          hasAccount: row.has_account,
          text: `Hello ${first}, Ascend has prepared ${v?.name ?? "your business solution"} for ${f.businessName.trim()}. Open this link, sign up with this WhatsApp number, and your quote is waiting, ready to pay: ${link}`,
        });
      }}
    >
      <p className="text-[12.5px] text-neutral-600">The owner signs up through the link with this WhatsApp number, and the quote is waiting in their new business. Only that number can open it.</p>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <label className="flex flex-col gap-1"><span className="text-[13px] font-bold text-ink">Business name</span><input value={f.businessName} onChange={set("businessName")} maxLength={80} placeholder="Ama's Provisions" className={input} /></label>
        <label className="flex flex-col gap-1"><span className="text-[13px] font-bold text-ink">City</span><input value={f.city} onChange={set("city")} maxLength={60} placeholder="Kumasi" className={input} /></label>
        <label className="flex flex-col gap-1"><span className="text-[13px] font-bold text-ink">Owner&apos;s name</span><input value={f.ownerName} onChange={set("ownerName")} maxLength={80} placeholder="Ama Mensah" className={input} /></label>
        <label className="flex flex-col gap-1"><span className="text-[13px] font-bold text-ink">Owner&apos;s WhatsApp number</span><input value={f.phone} onChange={set("phone")} inputMode="tel" placeholder="024 123 4567" className={input} /></label>
        <label className="flex flex-col gap-1">
          <span className="text-[13px] font-bold text-ink">They start with</span>
          <select value={f.entry} onChange={set("entry")} className={input}>{STARTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[13px] font-bold text-ink">Setup it is filed under</span>
          <select value={f.setupSku} onChange={set("setupSku")} className={input}>{setups.map((s) => <option key={s.sku} value={s.sku}>{s.name}</option>)}</select>
        </label>
      </div>
      <fieldset className="flex flex-col gap-1">
        <legend className="text-[13px] font-bold text-ink">What they want ready</legend>
        <div className="grid grid-cols-1 sm:grid-cols-2">
          {WANTS.map(([k, l]) => (
            <label key={k} className="tap flex min-h-[44px] items-center gap-2 text-[13.5px] text-ink">
              <input type="checkbox" checked={wants.includes(k)} onChange={(e) => setWants(e.target.checked ? [...wants, k] : wants.filter((x) => x !== k))} className="h-5 w-5 accent-teal-700" />
              {l}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <label className="flex flex-col gap-1">
          <span className="text-[13px] font-bold text-ink">Products</span>
          <select value={f.productCount} onChange={set("productCount")} className={input}>
            <option value="">Not said</option><option value="under_50">Under 50</option><option value="50_to_200">50 to 200</option><option value="200_to_1000">200 to 1,000</option><option value="over_1000">Over 1,000</option><option value="not_sure">Not sure</option>
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[13px] font-bold text-ink">Records now</span>
          <select value={f.recordsNow} onChange={set("recordsNow")} className={input}>
            <option value="">Not said</option><option value="nowhere">Nowhere</option><option value="paper">Paper</option><option value="phone_photos">Phone photos</option><option value="excel">Excel</option><option value="another_system">Another system</option>
          </select>
        </label>
      </div>
      <label className="flex flex-col gap-1">
        <span className="text-[13px] font-bold text-ink">Package</span>
        <select value={versionId} onChange={(e) => { setVersionId(e.target.value); setLeave([]); setF({ ...f, amount: "" }); }} className={input}>
          {versions.map((x) => <option key={x.id} value={x.id}>{x.name}, version {x.version}, {ghsText(x.listAmount)}</option>)}
        </select>
      </label>
      {v && (
        <ul className="flex flex-col divide-y divide-neutral-200 rounded-[12px] bg-white">
          {v.parts.map((p, k) => (
            <li key={k} className="flex min-h-[44px] items-center gap-3 px-3 py-2 text-[13.5px] text-ink">
              <input type="checkbox" aria-label={`Include ${p.label}`} checked={!leave.includes(k + 1)} onChange={(e) => setLeave(e.target.checked ? leave.filter((x) => x !== k + 1) : [...leave, k + 1])} className="h-5 w-5 accent-teal-700" />
              <span className="flex-1">{p.label}</span>
              <span className="num shrink-0 whitespace-nowrap">{ghsText(p.listAmount)}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <label className="flex flex-col gap-1">
          <span className="text-[13px] font-bold text-ink">Price, GHS</span>
          <input value={f.amount} onChange={set("amount")} inputMode="decimal" placeholder={String(keptList)} className={input} />
          {v && keptList > 0 && <span className="text-[12px] text-neutral-600">List {ghsText(keptList)}, floor {ghsText(floorFor(v, keptList))}</span>}
        </label>
        <label className="flex flex-col gap-1"><span className="text-[13px] font-bold text-ink">How long setup takes</span><input value={f.estimate} onChange={set("estimate")} maxLength={120} placeholder="About 5 working days" className={input} /></label>
        <label className="flex flex-col gap-1"><span className="text-[13px] font-bold text-ink">Quote held after they sign up, days</span><input value={f.heldDays} onChange={set("heldDays")} inputMode="numeric" className={input} /></label>
        <label className="flex flex-col gap-1"><span className="text-[13px] font-bold text-ink">Link open for, days</span><input value={f.openDays} onChange={set("openDays")} inputMode="numeric" className={input} /></label>
      </div>
      <label className="flex flex-col gap-1"><span className="text-[13px] font-bold text-ink">What the owner provides, one per line</span><textarea value={f.provides} onChange={set("provides")} rows={2} placeholder="Prices for every product" className={`${input} py-2`} /></label>
      <label className="flex flex-col gap-1"><span className="text-[13px] font-bold text-ink">Note for Ascend only</span><input value={f.note} onChange={set("note")} maxLength={300} placeholder="Met at the Kejetia market visit" className={input} /></label>
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy || !v} className={strong}>{busy ? "Preparing the link" : "Prepare the claim link"}</button>
        <button type="button" onClick={() => setOpen(false)} className={plain}>Put it away</button>
      </div>
      {error && <p role="alert" className="text-[12.5px] text-danger-ink">{error}</p>}
    </form>
  );
}

export function WithdrawProspect({ id }: { id: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!open) return <button type="button" onClick={() => setOpen(true)} className={plain}>Take it back</button>;
  return (
    <form
      className="flex w-full flex-col gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        const r = await post({ action: "withdraw_prospect", prospectId: id, reason });
        setBusy(false);
        if (!r.ok) return setError((r.data.error as string) ?? "That did not go through.");
        setOpen(false);
        router.refresh();
      }}
    >
      <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="Why, for example: the owner chose to wait" className={input} />
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy} className={strong}>{busy ? "Taking it back" : "Take this link back"}</button>
        <button type="button" onClick={() => setOpen(false)} className={plain}>Keep it</button>
      </div>
      {error && <p role="alert" className="text-[12.5px] text-danger-ink">{error}</p>}
    </form>
  );
}

/** Collins's pricing rules: how far below list a quote may go before another person approves it (0196), and the margins the Pricing Playbook works to (0197). */
export function PolicyForm({ current, margins }: { current: number | null; margins: { target: number | null; floor: number | null } | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pct, setPct] = useState(current === null ? "" : String(current));
  const [target, setTarget] = useState(margins?.target == null ? "" : String(margins.target));
  const [floor, setFloor] = useState(margins?.floor == null ? "" : String(margins.floor));
  const v = (x: string) => (x.trim() === "" ? null : Number(x));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!open) return <button type="button" onClick={() => setOpen(true)} className={quiet}>Change these rules</button>;
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        const r = await post({ action: "set_policy", limitPct: v(pct), ...(margins ? { targetPct: v(target), floorPct: v(floor) } : {}) });
        setBusy(false);
        if (!r.ok) return setError((r.data.error as string) ?? "That did not go through.");
        setOpen(false);
        router.refresh();
      }}
    >
      <label className="flex flex-col gap-1">
        <span className="text-[13px] font-bold text-ink">Approval needed for quotes more than this % below the list price</span>
        <input value={pct} onChange={(e) => setPct(e.target.value)} inputMode="decimal" placeholder="Empty means no approval is needed" className={input} />
      </label>
      {margins && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label className="flex flex-col gap-1">
            <span className="text-[13px] font-bold text-ink">Margin you want at the list price, %</span>
            <input value={target} onChange={(e) => setTarget(e.target.value)} inputMode="decimal" placeholder="Empty means no suggestions" className={input} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[13px] font-bold text-ink">Lowest margin at the floor, %</span>
            <input value={floor} onChange={(e) => setFloor(e.target.value)} inputMode="decimal" placeholder="Empty means no suggestions" className={input} />
          </label>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy} className={strong}>{busy ? "Saving the rules" : "Save these rules"}</button>
        <button type="button" onClick={() => setOpen(false)} className={plain}>Keep it as it is</button>
      </div>
      {error && <p role="alert" className="text-[12.5px] text-danger-ink">{error}</p>}
    </form>
  );
}

/** An admin who did not ask approves a deeper quote, or declines it with words the asker reads (0196). */
export function ApprovalDecision({ id }: { id: string }) {
  const router = useRouter();
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState<"yes" | "no" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const decide = async (approve: boolean) => {
    setBusy(approve ? "yes" : "no");
    setError(null);
    const r = await post({ action: "decide_approval", approvalId: id, approve, answer });
    setBusy(null);
    if (!r.ok) return setError((r.data.error as string) ?? "That did not go through.");
    router.refresh();
  };
  return (
    <div className="flex flex-col gap-2">
      <input value={answer} onChange={(e) => setAnswer(e.target.value)} maxLength={300} placeholder="Your answer, needed to decline" className={input} />
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy !== null} onClick={() => decide(true)} className={strong}>{busy === "yes" ? "Sending the quote" : "Approve and send to the owner"}</button>
        <button type="button" disabled={busy !== null} onClick={() => decide(false)} className={quiet}>{busy === "no" ? "Declining it" : "Decline it"}</button>
      </div>
      {error && <p role="alert" className="text-[12.5px] text-danger-ink">{error}</p>}
    </div>
  );
}

export function WithdrawApproval({ id }: { id: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <button
        type="button"
        disabled={busy}
        className={plain}
        onClick={async () => {
          setBusy(true);
          setError(null);
          const r = await post({ action: "withdraw_approval", approvalId: id });
          setBusy(false);
          if (!r.ok) return setError((r.data.error as string) ?? "That did not go through.");
          router.refresh();
        }}
      >
        {busy ? "Withdrawing it" : "Withdraw my request"}
      </button>
      {error && <p role="alert" className="text-[12.5px] text-danger-ink">{error}</p>}
    </>
  );
}

// Give a package to businesses (0225), without waiting for them to ask:
// one approved version, 1 to 50 businesses, and per assignment either a
// quote they pay, or switched on now (paid outside Ascend with its
// reference, or given by Ascend at GHS 0). Work still goes through their
// setup request, so the owner accepts it as usual.
export function AssignPackage({ versions, businesses, canSwitchOn }: { versions: PackageVersion[]; businesses: Array<{ id: string; name: string }>; canSwitchOn: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [versionId, setVersionId] = useState(versions[0]?.id ?? "");
  const [find, setFind] = useState("");
  const [chosen, setChosen] = useState<string[]>([]);
  const [mode, setMode] = useState<"quote" | "switch_on">("quote");
  const [how, setHow] = useState<"paid_outside" | "part_paid" | "complimentary">("paid_outside");
  const [paidNow, setPaidNow] = useState("");
  const [paidWith, setPaidWith] = useState("momo");
  const [ref, setRef] = useState("");
  const [amount, setAmount] = useState("");
  const [estimate, setEstimate] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ reference: string; results: Array<{ business_id: string; status: string; refusal?: string; quote?: string; left?: number }> } | null>(null);
  const v = versions.find((x) => x.id === versionId) ?? null;
  const hasWork = !!v?.parts.some((p) => p.kind === "work" || p.starts === "go_live");
  const nameOf = useMemo(() => new Map(businesses.map((b) => [b.id, b.name])), [businesses]);
  const matches = useMemo(() => {
    const q = find.trim().toLowerCase();
    if (q.length < 2) return [];
    return businesses.filter((b) => b.name.toLowerCase().includes(q) && !chosen.includes(b.id)).slice(0, 8);
  }, [find, businesses, chosen]);

  async function assign() {
    setBusy(true);
    setError(null);
    const r = await post({ action: "assign", versionId, businessIds: chosen, mode, how, paidWith, paymentReference: ref, amount, paidNow, estimate, reason });
    setBusy(false);
    if (!r.ok) return setError((r.data.error as string) ?? "That did not go through.");
    setResult(r.data.row as typeof result);
    router.refresh();
  }

  if (result) {
    const said = (s: string, why?: string, left?: number) =>
      s === "switched_on" ? "switched on" : s === "quoted" ? "quote sent, switches on when they pay" : s === "part_paid" ? `payment recorded, ${ghsText(Number(left ?? 0))} left to pay` : `not done, ${refusalText(why)}`;
    return (
      <div className="flex flex-col gap-2 rounded-[14px] border border-line-brand bg-teal-light p-3">
        <p className="text-[13.5px] font-bold text-ink">Assignment {result.reference}</p>
        <ul className="flex flex-col gap-1 text-[13px] text-ink">
          {result.results.map((x) => (
            <li key={x.business_id}>
              {nameOf.get(x.business_id) ?? "A business"}: {said(x.status, x.refusal, x.left)}
              {x.quote ? ` (${x.quote})` : ""}
            </li>
          ))}
        </ul>
        <button type="button" className={`${quiet} self-start`} onClick={() => { setResult(null); setOpen(false); setChosen([]); setReason(""); setRef(""); setPaidNow(""); }}>
          Done with this one
        </button>
      </div>
    );
  }
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={`${quiet} self-start`} disabled={versions.length === 0}>
        Give a package to businesses
      </button>
    );
  }
  // The lowest price for the whole package. A business that already holds
  // some parts pays for what is left, and its lowest is lower in proportion;
  // the database checks that per business.
  const priced = Number(amount);
  const tooLow = !!v && amount !== "" && !(mode === "switch_on" && how === "complimentary") && priced < v.floorAmount;
  const tooHigh = !!v && amount !== "" && priced > v.listAmount;
  // Paid in parts (0226): one business, and less than the price (the whole price is "paid outside").
  const price = amount !== "" ? priced : v?.listAmount ?? 0;
  const partBad = mode === "switch_on" && how === "part_paid" && (chosen.length > 1 || !(Number(paidNow) > 0) || Number(paidNow) > price);
  const ready = !tooLow && !tooHigh && !partBad && !!versionId && chosen.length > 0 && reason.trim().length >= 8 && (!hasWork || estimate.trim().length > 0) && (mode === "quote" || how === "complimentary" || ref.trim().length >= 3);
  return (
    <div className="flex flex-col gap-3 rounded-[14px] border border-line-brand p-3">
      <label className="text-[12.5px] font-semibold text-neutral-700">
        Package
        <select className={`${input} mt-1`} value={versionId} onChange={(e) => setVersionId(e.target.value)}>
          {versions.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}, version {x.version}, {ghsText(x.listAmount)}
            </option>
          ))}
        </select>
      </label>
      {v && <p className="text-[12.5px] text-neutral-600">{v.parts.map((p) => p.label).join(", ")}</p>}

      <div className="flex flex-col gap-1.5">
        <label className="text-[12.5px] font-semibold text-neutral-700">
          Businesses ({chosen.length} of up to 50)
          <input className={`${input} mt-1`} value={find} onChange={(e) => setFind(e.target.value)} placeholder="Type 2 letters of a business name" />
        </label>
        {matches.length > 0 && (
          <ul className="flex flex-col rounded-[10px] border border-neutral-200">
            {matches.map((b) => (
              <li key={b.id}>
                <button type="button" className="tap min-h-[44px] w-full px-3 text-left text-[13.5px] text-ink hover:bg-neutral-50" onClick={() => { setChosen((c) => (c.length < 50 ? [...c, b.id] : c)); setFind(""); }}>
                  {b.name}
                </button>
              </li>
            ))}
          </ul>
        )}
        {chosen.length > 0 && (
          <ul className="flex flex-wrap gap-1.5">
            {chosen.map((id) => (
              <li key={id}>
                <button type="button" className="tap inline-flex min-h-[44px] items-center gap-1 rounded-full border border-line-brand bg-white px-3 text-[13px] text-ink" onClick={() => setChosen((c) => c.filter((x) => x !== id))} aria-label={`Remove ${nameOf.get(id)}`}>
                  {nameOf.get(id)} <span aria-hidden="true">×</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <fieldset className="flex flex-col gap-1">
        <legend className="text-[12.5px] font-semibold text-neutral-700">How it reaches them</legend>
        <label className="flex min-h-[44px] items-center gap-2 text-[13.5px] text-ink">
          <input type="radio" checked={mode === "quote"} onChange={() => setMode("quote")} className="h-5 w-5 accent-teal-700" />
          Send them a quote. It switches on when they pay.
        </label>
        {canSwitchOn && (
          <label className="flex min-h-[44px] items-center gap-2 text-[13.5px] text-ink">
            <input type="radio" checked={mode === "switch_on"} onChange={() => setMode("switch_on")} className="h-5 w-5 accent-teal-700" />
            Switch it on now
          </label>
        )}
      </fieldset>
      {mode === "switch_on" && (
        <div className="flex flex-col gap-2 rounded-[10px] bg-neutral-50 p-3">
          <label className="flex min-h-[44px] items-center gap-2 text-[13.5px] text-ink">
            <input type="radio" checked={how === "paid_outside"} onChange={() => setHow("paid_outside")} className="h-5 w-5 accent-teal-700" />
            They paid Ascend outside the app
          </label>
          <label className="flex min-h-[44px] items-center gap-2 text-[13.5px] text-ink">
            <input type="radio" checked={how === "part_paid"} onChange={() => setHow("part_paid")} className="h-5 w-5 accent-teal-700" />
            They paid part of it. Switch on when it is paid in full
          </label>
          {how === "part_paid" && (
            <label className="text-[12.5px] font-semibold text-neutral-700">
              Paid now, GHS
              <input className={`num ${input} mt-1`} inputMode="decimal" value={paidNow} onChange={(e) => setPaidNow(e.target.value.replace(/[^\d.]/g, ""))} placeholder="1000" aria-describedby="assign-part-note" />
              <span id="assign-part-note" className={`mt-1 block text-[12px] font-normal ${partBad && paidNow !== "" ? "text-danger-ink" : "text-neutral-600"}`}>
                {chosen.length > 1
                  ? "A payment is for one business. Choose one business."
                  : Number(paidNow) > price
                    ? `That is more than the price, ${ghsText(price)}. If they paid it all, choose the first way.`
                    : Number(paidNow) > 0
                      ? `${ghsText(Math.round((price - Number(paidNow)) * 100) / 100)} left. Record each later payment on this page; it switches on when the total is reached.`
                      : "Ascend keeps it against their order. Nothing switches on until the full price is paid."}
              </span>
            </label>
          )}
          {(how === "paid_outside" || how === "part_paid") && (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <select className={input} value={paidWith} onChange={(e) => setPaidWith(e.target.value)} aria-label="How they paid">
                <option value="momo">MoMo</option>
                <option value="bank_transfer">Bank transfer</option>
                <option value="cash">Cash</option>
                <option value="card">Card</option>
              </select>
              <input className={input} value={ref} onChange={(e) => setRef(e.target.value)} placeholder="The payment's reference" aria-label="The payment's reference" maxLength={80} />
            </div>
          )}
          <label className="flex min-h-[44px] items-center gap-2 text-[13.5px] text-ink">
            <input type="radio" checked={how === "complimentary"} onChange={() => setHow("complimentary")} className="h-5 w-5 accent-teal-700" />
            Ascend gives it, GHS 0
          </label>
          <p className="text-[12px] text-neutral-600">
            {how === "complimentary"
              ? "Counts as no revenue and earns no partner commission. It cannot be refunded."
              : how === "part_paid"
                ? "Counts as revenue when the full price is paid, not before."
                : "Recorded at the package price, like any payment. Each business is recorded as paying it."}
          </p>
        </div>
      )}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <label className="text-[12.5px] font-semibold text-neutral-700">
          Price, GHS (empty for the list price)
          <input className={`num ${input} mt-1`} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))} placeholder={v ? String(v.listAmount) : ""} disabled={mode === "switch_on" && how === "complimentary"} aria-describedby="assign-price-note" />
          <span id="assign-price-note" className={`mt-1 block text-[12px] font-normal ${tooLow || tooHigh ? "text-danger-ink" : "text-neutral-600"}`}>
            {v
              ? tooLow
                ? `This package's lowest price is ${ghsText(v.floorAmount)}. For less, make a version with a lower floor.`
                : tooHigh
                  ? `A package is never priced above its list, ${ghsText(v.listAmount)}.`
                  : `List ${ghsText(v.listAmount)}, lowest ${ghsText(v.floorAmount)}.`
              : ""}
          </span>
        </label>
        {hasWork && (
          <label className="text-[12.5px] font-semibold text-neutral-700">
            When the work is done
            <input className={`${input} mt-1`} value={estimate} onChange={(e) => setEstimate(e.target.value)} placeholder="Within 5 working days" maxLength={120} />
          </label>
        )}
      </div>
      {hasWork && <p className="text-[12px] text-neutral-600">This package has work in it, so it goes on each business&apos;s setup desk and the owner accepts the work as usual.</p>}
      <input className={input} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why, like: agreed with the owner at the Kumasi visit" aria-label="Why" maxLength={300} />
      <div className="flex flex-wrap gap-2">
        <button type="button" className={strong} disabled={busy || !ready} onClick={assign}>
          {busy ? "Assigning..." : mode === "quote" ? `Send the quote to ${chosen.length || ""} ${chosen.length === 1 ? "business" : "businesses"}` : `Switch it on for ${chosen.length || ""} ${chosen.length === 1 ? "business" : "businesses"}`}
        </button>
        <button type="button" className={plain} onClick={() => setOpen(false)}>
          Not now
        </button>
      </div>
      {error && (
        <p role="alert" className="text-[13px] text-danger-ink">
          {error}
        </p>
      )}
    </div>
  );
}


// A later payment towards a package paid in parts (0226), from the trail.
export function RecordPartPayment({ orderId, left }: { orderId: string; left: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [paidWith, setPaidWith] = useState("momo");
  const [ref, setRef] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!open) {
    return (
      <button type="button" className={`${quiet} self-start`} onClick={() => setOpen(true)}>
        Record a payment
      </button>
    );
  }
  const n = Number(amount);
  const ready = n > 0 && n <= left && ref.trim().length >= 3;
  async function save() {
    setBusy(true);
    setError(null);
    const r = await post({ action: "part_payment", orderId, amount: n, paidWith, paymentReference: ref });
    setBusy(false);
    if (!r.ok) return setError((r.data.error as string) ?? "That did not go through.");
    setOpen(false);
    setAmount("");
    setRef("");
    router.refresh();
  }
  return (
    <div className="flex flex-col gap-2 rounded-[10px] bg-neutral-50 p-3">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <input className={`num ${input}`} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))} placeholder={String(left)} aria-label="How much they paid, GHS" />
        <select className={input} value={paidWith} onChange={(e) => setPaidWith(e.target.value)} aria-label="How they paid">
          <option value="momo">MoMo</option>
          <option value="bank_transfer">Bank transfer</option>
          <option value="cash">Cash</option>
          <option value="card">Card</option>
        </select>
        <input className={input} value={ref} onChange={(e) => setRef(e.target.value)} placeholder="The payment's reference" aria-label="The payment's reference" maxLength={80} />
      </div>
      <p className={`text-[12px] ${n > left ? "text-danger-ink" : "text-neutral-600"}`}>
        {n > left ? `Only ${ghsText(left)} is left to pay.` : n === left ? "This pays it in full, so the package switches on." : `${ghsText(left)} left before this payment.`}
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={strong} disabled={busy || !ready} onClick={save}>
          {busy ? "Recording..." : `Record ${n > 0 ? ghsText(n) : "the payment"}`}
        </button>
        <button type="button" className={plain} onClick={() => setOpen(false)}>
          Not now
        </button>
      </div>
      {error && (
        <p role="alert" className="text-[13px] text-danger-ink">
          {error}
        </p>
      )}
    </div>
  );
}
