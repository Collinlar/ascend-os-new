import Link from "next/link";
import { notFound } from "next/navigation";
import { currentAdmin } from "@/lib/auth/admin";
import { supabaseServer } from "@/lib/supabase";
import { EmptyState, PageHeader, PageShell, Panel } from "@/components/shell/Page";
import { ContractForm, GiveForm, PaymentForm, VoidPayment, WithdrawOffer } from "@/components/admin/SponsorDesk";
import { ghsText, toVersion, type PackageVersion } from "@/lib/billing/packages";

// Packages a sponsor pays for (0195, Package Builder build order item 8).
// A contract says how many packages, at what price and what happens when
// they end; packages are given only as the sponsor's money arrives.

export const dynamic = "force-dynamic";

type Row = Record<string, unknown>;
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: "Africa/Accra", day: "numeric", month: "short", year: "numeric" });
const WAYS: Record<string, string> = { bank_transfer: "Bank transfer", momo: "MoMo", cheque: "Cheque" };

export default async function AdminSponsors() {
  const admin = await currentAdmin();
  if (!admin) notFound();
  const canChange = admin.role === "admin";
  const db = supabaseServer();
  const [contractRes, institutionRes, templateRes, versionRes, setupRes] = await Promise.all([
    db.from("sponsor_contract").select("*, institution:institution_id(name, kind)").order("created_at", { ascending: false }).limit(200),
    db.from("institution").select("id, name").order("name").limit(500),
    db.from("package_template").select("key, name").limit(200),
    db.from("package_version").select("*").order("version", { ascending: false }).limit(1000),
    db.from("price_book_entry").select("sku, name").eq("country_code", "GH").eq("active", true).eq("offer_mode", "ask").eq("section", "setup").order("sort"),
  ]);
  if (contractRes.error) {
    return (
      <PageShell>
        <PageHeader title="Sponsors" intro="Packages a bank or programme pays for, given to its businesses one at a time." />
        <EmptyState title="This needs the sponsor update (0195)." detail="Sponsor contracts start once it has run." />
      </PageShell>
    );
  }

  const names = new Map(((templateRes.data ?? []) as Array<{ key: string; name: string }>).map((t) => [t.key, t.name]));
  const versions: PackageVersion[] = ((versionRes.data ?? []) as Row[]).map((r) => toVersion(r, names.get(r.template_key as string) ?? (r.template_key as string)));
  const approved = versions.filter((v) => v.status === "approved");
  const contracts = (contractRes.data ?? []) as Row[];
  const ids = contracts.map((c) => c.id as string);
  const [paymentRes, allocationRes, businessRes] = await Promise.all([
    ids.length ? db.from("sponsor_payment").select("*").in("contract_id", ids).order("received_on", { ascending: false }) : Promise.resolve({ data: [] as Row[] }),
    ids.length
      ? db
          .from("sponsor_allocation")
          .select("id, contract_id, business_id, status, allocated_at, accepted_at, withdrawn_at, withdraw_reason, business:business_id(name), quote:quote_id(reference, status, held_until, amount), order:order_id(reference, amount)")
          .in("contract_id", ids)
          .order("allocated_at", { ascending: false })
      : Promise.resolve({ data: [] as Row[] }),
    canChange ? db.from("business").select("id, name, location(city)").eq("country_code", "GH").order("name").limit(5000) : Promise.resolve({ data: [] as Row[] }),
  ]);
  const payments = (paymentRes.data ?? []) as Row[];
  const allocations = (allocationRes.data ?? []) as Row[];
  const businesses = ((businessRes.data ?? []) as Row[]).map((b) => {
    const places = Array.isArray(b.location) ? (b.location as Array<{ city: string | null }>) : [];
    return { id: b.id as string, name: b.name as string, city: places.find((p) => p.city)?.city ?? null };
  });
  const now = Date.now();
  const openOffer = (a: Row) => {
    const q = a.quote as { status: string; held_until: string } | null;
    return a.status === "offered" && q?.status === "open" && new Date(q.held_until).getTime() > now;
  };
  const accra = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Accra" });

  return (
    <PageShell>
      <PageHeader
        title="Sponsors"
        intro="Packages a bank or programme pays for. Record the contract and the money as it arrives, then give its packages one business at a time. The owner accepts with one tap and pays nothing; the parts switch on as a paid package's do."
      />
      <div className="flex flex-col gap-4">
        {canChange && (
          <Panel>
            <div className="flex flex-col gap-2 px-5 py-4">
              <h2 className="font-sans text-base font-semibold text-ink-heading">A new contract</h2>
              <p className="text-[12.5px] text-neutral-600">
                The price of each package sits between the package&apos;s lowest and list price. Write down what happens when a package ends: the owner reads it before accepting.
              </p>
              {approved.length === 0 ? (
                <p className="text-[13px] text-ink">
                  No package is approved yet. <Link href="/admin/packages" className="font-semibold text-teal-700 underline-offset-2 hover:underline">Approve one on Packages</Link> first.
                </p>
              ) : (
                <ContractForm institutions={((institutionRes.data ?? []) as Array<{ id: string; name: string }>)} versions={approved} setups={(setupRes.data ?? []) as Array<{ sku: string; name: string }>} />
              )}
            </div>
          </Panel>
        )}

        {contracts.length === 0 ? (
          <EmptyState title="No sponsor contract yet." detail="When a bank or programme agrees to pay for packages, record the contract here." />
        ) : (
          contracts.map((c) => {
            const inst = c.institution as { name: string } | null;
            const v = versions.find((x) => x.id === c.version_id) ?? null;
            const mine = allocations.filter((a) => a.contract_id === c.id);
            const paid = payments.filter((p) => p.contract_id === c.id);
            const received = paid.filter((p) => !p.voided_at).reduce((n, p) => n + Number(p.amount), 0);
            const accepted = mine.filter((a) => a.status === "accepted");
            const open = mine.filter(openOffer);
            const spent = accepted.reduce((n, a) => n + Number((a.order as { amount: number } | null)?.amount ?? 0), 0);
            const held = open.reduce((n, a) => n + Number((a.quote as { amount: number } | null)?.amount ?? 0), 0);
            const left = received - spent - held;
            const packages = Number(c.packages);
            const packagesLeft = packages - accepted.length - open.length;
            const closed = (c.allocate_until as string) < accra;
            const price = Number(c.price_each);
            const givable = Math.max(0, Math.min(packagesLeft, Math.floor(left / price)));
            return (
              <Panel key={c.id as string}>
                <div className="flex flex-col gap-2 px-5 py-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <h2 className="font-sans text-base font-semibold text-ink-heading">
                      {inst?.name ?? "A sponsor"}, {c.programme as string}
                    </h2>
                    <span className="num font-mono text-[12px] text-neutral-500">{c.reference as string}</span>
                  </div>
                  <p className="text-[13px] text-ink">
                    {packages} × {v ? `${v.name}, version ${v.version}` : "a package"} at {ghsText(price)} each, {ghsText(packages * price)} in all. {closed ? `Closed ${day(c.allocate_until as string)}.` : `Give until ${day(c.allocate_until as string)}.`}
                  </p>
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-1 rounded-[12px] bg-neutral-50 px-3 py-2 text-[13px] sm:grid-cols-4">
                    <div><dt className="text-neutral-600">Received</dt><dd className="num font-semibold text-ink">{ghsText(received)}</dd></div>
                    <div><dt className="text-neutral-600">Used by {accepted.length} accepted</dt><dd className="num font-semibold text-ink">{ghsText(spent)}</dd></div>
                    <div><dt className="text-neutral-600">Held for {open.length} open</dt><dd className="num font-semibold text-ink">{ghsText(held)}</dd></div>
                    <div><dt className="text-neutral-600">Left to give</dt><dd className="num font-semibold text-ink">{ghsText(Math.max(0, left))}, {givable} {givable === 1 ? "package" : "packages"}</dd></div>
                  </dl>
                  <p className="text-[12.5px] text-neutral-600">When a package ends: {c.transition as string}</p>
                  {canChange && (
                    <div className="flex flex-col gap-2">
                      <PaymentForm contractId={c.id as string} />
                      {!closed && packagesLeft > 0 && left >= price && <GiveForm contractId={c.id as string} businesses={businesses} needsEstimate={!!v?.parts.some((p) => p.kind === "work")} />}
                      {!closed && packagesLeft > 0 && left < price && <p className="text-[12.5px] text-gold-ink">Record the sponsor&apos;s next payment to give another package.</p>}
                    </div>
                  )}
                </div>
                {paid.length > 0 && (
                  <details className="border-t border-neutral-100 px-5 py-3">
                    <summary className="tap flex min-h-[44px] cursor-pointer items-center text-[13.5px] font-semibold text-ink">Money received ({paid.length})</summary>
                    <ul className="flex flex-col">
                      {paid.map((p) => (
                        <li key={p.id as string} className="flex flex-col gap-1 border-t border-neutral-100 py-2 text-[13px]">
                          <span className={`flex flex-wrap justify-between gap-x-3 ${p.voided_at ? "text-neutral-500 line-through" : "text-ink"}`}>
                            <span>{day(p.received_on as string)} · {WAYS[p.way as string] ?? (p.way as string)} · <span className="font-mono">{p.reference as string}</span></span>
                            <span className="num font-semibold">{ghsText(Number(p.amount))}</span>
                          </span>
                          {p.voided_at ? <span className="text-[12.5px] text-neutral-600">Voided: {p.void_reason as string}</span> : canChange && <VoidPayment id={p.id as string} />}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
                {mine.length > 0 && (
                  <ul className="flex flex-col">
                    {mine.map((a) => {
                      const b = a.business as { name: string } | null;
                      const q = a.quote as { reference: string; status: string; held_until: string; amount: number } | null;
                      const o = a.order as { reference: string } | null;
                      const live = openOffer(a);
                      const state =
                        a.status === "accepted"
                          ? `Accepted ${day(a.accepted_at as string)}, order ${o?.reference ?? ""}`
                          : a.status === "withdrawn"
                            ? `Taken back: ${a.withdraw_reason as string}`
                            : live
                              ? `Offered, held until ${day(q!.held_until)}`
                              : `Not accepted in time (${day(q?.held_until ?? (a.allocated_at as string))})`;
                      return (
                        <li key={a.id as string} className="flex flex-col gap-1 border-t border-neutral-100 px-5 py-3">
                          <span className="flex flex-wrap items-baseline justify-between gap-x-3 text-[13.5px]">
                            <Link href={`/admin/businesses/${a.business_id as string}`} className="font-semibold text-ink underline-offset-2 hover:underline">{b?.name ?? "A business"}</Link>
                            <span className="num text-ink">{ghsText(Number(q?.amount ?? 0))}</span>
                          </span>
                          <span className="text-[12.5px] text-neutral-600">{q?.reference ?? ""} · {state}</span>
                          {canChange && live && <WithdrawOffer id={a.id as string} />}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </Panel>
            );
          })
        )}
      </div>
    </PageShell>
  );
}
