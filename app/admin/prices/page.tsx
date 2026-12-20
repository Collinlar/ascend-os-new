import { notFound } from "next/navigation";
import { currentAdmin } from "@/lib/auth/admin";
import { EmptyState, PageHeader, PageShell, Panel } from "@/components/shell/Page";
import { AllowanceLine, PriceLine } from "@/components/admin/PriceDesk";
import { loadPrices, type PriceRow } from "@/lib/admin/prices";

export const dynamic = "force-dynamic";

// Prices and free allowances (0223, Collins 20 Dec): every price Ascend
// charges, changed here with a reason instead of by SQL. Every change is
// kept below.

const SECTIONS: [string, string, (r: PriceRow) => boolean][] = [
  ["Packs of units", "Photo products, Bulk Setup, barcodes, messages and single reports.", (r) => r.unitKind !== null || r.section === "packs"],
  ["Passes", "Switched on for a number of days.", (r) => r.kind === "duration_pass"],
  ["Setup and devices", "Quoted or delivered by Ascend.", (r) => ["setup", "devices"].includes(r.section ?? "") || ["one_time", "hardware"].includes(r.kind)],
  ["Everything else", "", () => true],
];

const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { timeZone: "Africa/Accra", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const ghs = (v: unknown) => (typeof v === "number" ? `GHS ${v.toLocaleString("en-GB")}` : String(v ?? ""));

export default async function AdminPrices() {
  const admin = await currentAdmin();
  if (!admin) notFound();
  const { ready, rows, history, allowances } = await loadPrices();
  const placed = new Set<string>();
  const groups = SECTIONS.map(([title, note, test]) => {
    const list = rows.filter((r) => !placed.has(r.id) && test(r));
    list.forEach((r) => placed.add(r.id));
    return { title, note, list };
  });

  return (
    <PageShell>
      <PageHeader
        title="Prices"
        intro="What Ascend charges for each thing, and what every business gets free once. A change applies to new orders and quotes at once; orders already made keep their price."
      />
      {!ready && (
        <div className="mb-4">
          <EmptyState title="Changing prices here switches on after migration 0223 is run." detail="Until then this page shows today's prices." />
        </div>
      )}
      <div className="flex flex-col gap-5">
        <section>
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-eyebrow text-neutral-500">Free once per business</p>
          <Panel>
            <div className="divide-y divide-neutral-100">
              {allowances.map((a) => (
                <AllowanceLine key={a.key} a={a} />
              ))}
            </div>
          </Panel>
        </section>

        {groups.map((g) =>
          g.list.length === 0 ? null : (
            <section key={g.title}>
              <p className="mb-1 text-[11px] font-semibold uppercase tracking-eyebrow text-neutral-500">{g.title}</p>
              {g.note && <p className="mb-2 text-[12.5px] text-neutral-600">{g.note}</p>}
              <Panel>
                <div className="divide-y divide-neutral-100">
                  {g.list.map((r) => (
                    <PriceLine key={r.id} row={r} />
                  ))}
                </div>
              </Panel>
            </section>
          )
        )}

        <section>
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-eyebrow text-neutral-500">Changes</p>
          <Panel>
            {history.length === 0 ? (
              <p className="px-5 py-4 text-[13.5px] text-neutral-700">No price has been changed here yet.</p>
            ) : (
              <div className="divide-y divide-neutral-100">
                {history.map((c) => {
                  const parts = (["amount", "name", "blurb", "active"] as const)
                    .filter((k) => JSON.stringify(c.before[k]) !== JSON.stringify(c.after[k]))
                    .map((k) =>
                      k === "amount"
                        ? `price ${ghs(c.before[k])} to ${ghs(c.after[k])}`
                        : k === "active"
                          ? c.after[k]
                            ? "put on sale"
                            : "taken off sale"
                          : `${k === "blurb" ? "description" : "name"} changed`
                    );
                  return (
                    <div key={c.id} className="px-5 py-3">
                      <p className="text-[13.5px] text-ink">
                        <span className="num font-semibold">{c.sku}</span>: {parts.join(", ")}
                      </p>
                      <p className="text-[12.5px] text-neutral-600">
                        {c.by}, {when(c.at)}. {c.reason}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </Panel>
        </section>
      </div>
    </PageShell>
  );
}
