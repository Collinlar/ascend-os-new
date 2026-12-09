import Link from "next/link";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState, primaryAction, secondaryAction } from "@/components/shell/Page";
import { Card, Pill } from "@/components/billing/Parts";
import { EntitlementChip } from "@/components/commercial/Kit";
import { MODULES, billingTabs } from "@/lib/nav/modules";
import { currentWorkspace } from "@/lib/nav/workspace";
import { checkPageAccess } from "@/lib/authority/page";
import { ascendWhatsApp, ghs, loadBilling, type Offer } from "@/lib/billing/load";
import { supabaseServer } from "@/lib/supabase";

export const dynamic = "force-dynamic";

// Outcome packages (round 5, K2), from the redrawn page: "Packages for an
// outcome, not a tier." Each package solves one job, names what is in it,
// what stays free, and counts what the business already has so it never
// pays twice. Prices come from the price book; a part Ascend cannot deliver
// yet says Coming and is never charged for. Stock Watch and Business Pulse
// arrive with K6, the follow-up workflow with K5, Smart Setup with K4.
// R7a (December design): Stock Across My Places left the line-up (Multi-
// location inventory is still bought in Add to your business), and
// Protect My Business joined it.

interface Part {
  label: string;
  /** owned: the business has it; sold: in the price; coming: not built yet. */
  state: "owned" | "sold" | "coming";
}

interface Pkg {
  key: string;
  name: string;
  line: string;
  parts: Part[];
  free: string;
  price: string | null;
  per: string;
  status: "active" | "available" | "coming";
  action: { label: string; href: string; external?: boolean } | null;
  /** R7b: the package drawn first, and why it fits this business. */
  featured?: boolean;
  why?: string;
}

export default async function PackagesPage() {
  await checkPageAccess("/billing");
  const workspace = await currentWorkspace().catch(() => null);
  if (!workspace) {
    return (
      <ModulePage identity={MODULES.billing}>
        <EmptyState title="Sign in to see this." detail="We send a code to the WhatsApp number your business is set up with." />
      </ModulePage>
    );
  }
  const d = await loadBilling(workspace.businessId);
  const offer = (sku: string): Offer | undefined => d.offers.find((o) => o.sku === sku);
  // Bought, or every part covered by something else the business has (0179).
  const has = (set: string) => d.paid.some((p) => p.key === set) || d.offers.some((o) => o.productSet === set && o.coveredBy !== null);
  const ask = (n: string) => ascendWhatsApp(d.manager, `Hello, this is ${d.businessName}. I would like to ask about ${n}.`);

  const plus = offer("documents_plus_12m");
  const team = d.offers.filter((o) => o.productSet === "office" && o.mode === "buy").sort((a, b) => a.amount - b.amount);
  const teamFit = team.length ? (d.counts.people <= 5 ? team[0] : d.counts.people <= 15 ? (team[1] ?? team[0]) : (team[team.length - 1])) : undefined;
  const setup = offer("setup_starter");

  const packages: Pkg[] = [];
  // Customer Return (R7b, 0176): first, as drawn, with who it would reach.
  const cr = offer("customer_return_90d");
  if (cr) {
    const own = has("customer_return");
    const aud = await supabaseServer().rpc("win_back_customers", { p_business: workspace.businessId, p_days: 60 });
    const rows = (aud.data ?? []) as Array<{ reachable: boolean }>;
    const reach = rows.filter((r) => r.reachable).length;
    packages.push({
      key: "return",
      name: "Customer Return",
      line: "Bring regulars back with follow-ups you approve.",
      parts: [
        { label: "Campaign preparation", state: own ? "owned" : "sold" },
        { label: "90-day follow-up workflow", state: own ? "owned" : "sold" },
        { label: "300 WhatsApp messages", state: own ? "owned" : "sold" },
      ],
      free: "Your customer list and WhatsApp links stay free in Customers.",
      price: ghs(cr.amount),
      per: "90 days from your approval",
      status: own ? "active" : "available",
      action: { label: own ? "Open Customer Return" : "Get it", href: "/billing/customer-return" },
      featured: true,
      why: rows.length > 0 ? `${rows.length} regular${rows.length === 1 ? "" : "s"} inactive for 60 days, ${reach} reachable.` : undefined,
    });
  }
  if (plus) {
    const own = has("documents_plus");
    packages.push({
      key: "paid",
      name: "Get Paid Faster",
      line: "Invoices that look like your business, and get paid without chasing.",
      parts: [
        { label: "Documents Plus: your logo, colour, templates and numbering", state: own ? "owned" : "sold" },
        { label: "Invoice reminders at the timing you choose", state: own ? "owned" : "sold" },
        { label: "Recurring invoice drafts", state: own ? "owned" : "sold" },
      ],
      free: "Quotes, invoices, receipts and weekly invoice reminders stay free.",
      price: ghs(plus.amount),
      per: "12 months",
      status: own ? "active" : "available",
      action: own ? null : { label: "See the quote", href: `/billing/get/${plus.sku}` },
    });
  }
  if (teamFit) {
    const own = has("office");
    packages.push({
      key: "team",
      name: "Run My Team",
      line: "Give work out, approve requests and see who is in, across your places.",
      parts: [
        { label: "Work boards and approvals", state: own ? "owned" : "sold" },
        { label: "Attendance and leave", state: own ? "owned" : "sold" },
      ],
      free: "Roles and permissions for your team stay free.",
      price: ghs(teamFit.amount),
      per: `12 months, ${teamFit.name.replace(/^[^,]*, /, "")}`,
      status: own ? "active" : "available",
      action: own ? null : { label: "See the quote", href: `/billing/get/${teamFit.sku}` },
    });
  }
  const sw = offer("stock_watch_30d");
  const bp = offer("business_pulse_30d");
  {
    const own = has("stock_watch");
    const st: Part["state"] = sw ? (own ? "owned" : "sold") : "coming";
    packages.push({
      key: "stock",
      name: "Stock Watch",
      line: "Stay ahead of expiry dates and low stock without checking every day.",
      parts: [
        { label: "A weekly summary of expiry dates in your report inbox", state: st },
        { label: "Low, out and slow stock", state: st },
      ],
      free: "Expiry dates you record and expired-stock warnings stay free.",
      price: sw ? ghs(sw.amount) : null,
      per: "30 days, does not renew",
      status: !sw ? "coming" : own ? "active" : "available",
      action: sw && !own ? { label: "See the quote", href: `/billing/get/${sw.sku}` } : null,
    });
  }
  {
    const own = has("business_pulse");
    const st: Part["state"] = bp ? (own ? "owned" : "sold") : "coming";
    packages.push({
      key: "pulse",
      name: "Business Pulse",
      line: "Your owner summary each week, without opening each report.",
      parts: [
        { label: "Recorded sales against the week before", state: st },
        { label: "Money received, owed and on its way", state: st },
      ],
      free: "Today on Home and your reports stay free.",
      price: bp ? ghs(bp.amount) : null,
      per: "30 days, does not renew",
      status: !bp ? "coming" : own ? "active" : "available",
      action: bp && !own ? { label: "See the quote", href: `/billing/get/${bp.sku}` } : null,
    });
  }
  packages.push({
    key: "grow",
    name: "Grow My Business",
    line: "Get your Shop and services in front of more people.",
    parts: [
      { label: "A Discover campaign at the daily budget you choose", state: "sold" },
      { label: "Creative pack: photos and words prepared for you", state: "coming" },
    ],
    free: "Your Shop link, Discover listing and sharing stay free.",
    price: null,
    per: "Your budget, paid from your Balance",
    status: "available",
    action: { label: "Plan a campaign", href: "/promote/new" },
  });
  {
    const pr = offer("protect_30d");
    const own = has("protect");
    const st: Part["state"] = pr ? (own ? "owned" : "sold") : "coming";
    packages.push({
      key: "protect",
      name: "Protect My Business",
      line: "A regular review of cash and stock exceptions.",
      parts: [
        { label: "Cash variance review: short or over at each close", state: st },
        { label: "Stock adjustment review: written off or counted down", state: st },
        { label: "Refunds and reversed sales, with who and when", state: st },
      ],
      free: "Needs attention on Home, approvals, audit and security alerts stay free.",
      price: pr ? ghs(pr.amount) : null,
      per: "30 days, does not renew",
      status: !pr ? "coming" : own ? "active" : "available",
      action: pr && !own ? { label: "See the quote", href: `/billing/get/${pr.sku}` } : null,
    });
  }
  if (setup) {
    packages.push({
      key: "start",
      name: "Get Started",
      line: "A new place or catalogue ready fast, with help.",
      parts: [
        { label: "An Ascend operator sets it up with you", state: "sold" },
        { label: "AI Smart Setup: products from your photos", state: "sold" },
      ],
      free: "Setting up yourself stays free.",
      price: `Around ${ghs(setup.amount)}`,
      per: "per place, by quote",
      status: "available",
      // Asked for on its own page since round 6 (S1), not on WhatsApp.
      action: { label: "Ask for a setup quote", href: `/billing/ask/${setup.sku}`, external: false },
    });
  }
  const several = ask("a combined price for several packages");

  return (
    <ModulePage identity={MODULES.billing} tabs={billingTabs("/billing/bundles")}>
      <div className="flex flex-col gap-4">
        <div className="max-w-[640px]">
          <h2 className="font-heading text-[20px] font-extrabold text-ink-heading">Packages for an outcome, not a tier</h2>
          <p className="mt-1 text-[13.5px] leading-relaxed text-neutral-600">
            Each package solves one job. Buy one, several, or single services. What you already have is counted, so you never pay twice. Nothing renews by itself.
          </p>
        </div>

        {!d.ready ? (
          <EmptyState title="Prices switch on after this week's update." detail="Everything you use now stays as it is." />
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {packages.map((p) => (
              <Card key={p.key} className={`flex flex-col gap-2 ${p.status === "active" || p.featured ? "border-teal-700" : ""} ${p.featured && p.status !== "active" ? "bg-teal-50/40" : ""}`}>
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-heading text-[17px] font-bold text-ink-heading">{p.name}</h3>
                  {p.status === "active" ? <EntitlementChip state="active" /> : p.status === "coming" ? <Pill tone="mute">Coming</Pill> : p.featured && p.why ? <Pill tone="teal">Fits you</Pill> : <Pill tone="teal">Available</Pill>}
                </div>
                <p className="text-[13px] text-neutral-600">{p.line}</p>
                {p.why && p.status !== "active" && <p className="text-[12.5px] font-semibold text-teal-800">{p.why}</p>}
                <ul className="mt-1 flex flex-col gap-1.5">
                  {p.parts.map((part) => (
                    <li key={part.label} className="flex items-start gap-2 text-[13px] text-ink">
                      {part.state === "coming" ? (
                        <span aria-hidden className="mt-[6px] h-1.5 w-1.5 flex-none rounded-full bg-neutral-400" />
                      ) : (
                        <svg className="mt-[2px] flex-none text-teal-700" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6L9 17l-5-5" /></svg>
                      )}
                      <span className="flex-1">
                        {part.label}
                        {part.state === "owned" && <span className="ml-1.5 text-[12px] font-semibold text-success-ink">You have this</span>}
                        {part.state === "coming" && <span className="ml-1.5 text-[12px] text-neutral-500">Coming, not charged</span>}
                      </span>
                    </li>
                  ))}
                  <li className="flex items-start gap-2 text-[13px] text-neutral-600">
                    <svg className="mt-[2px] flex-none text-teal-700" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6L9 17l-5-5" /></svg>
                    <span className="flex-1">{p.free}</span>
                  </li>
                </ul>
                <div className="mt-auto flex flex-wrap items-end justify-between gap-3 border-t border-neutral-100 pt-3">
                  <span className="flex flex-col">
                    {p.price && <span className="num font-heading text-[20px] font-extrabold text-ink-heading">{p.price}</span>}
                    <span className="text-[12px] text-neutral-500">{p.per}</span>
                  </span>
                  {p.action &&
                    (p.action.external ? (
                      <a href={p.action.href} target="_blank" rel="noopener noreferrer" className={`${secondaryAction} min-h-[44px]`}>{p.action.label}</a>
                    ) : (
                      <Link href={p.action.href} className={`${p.status === "available" && p.price ? primaryAction : secondaryAction} min-h-[44px]`}>{p.action.label}</Link>
                    ))}
                  {p.status === "active" && <Link href="/billing" className="tap inline-flex min-h-[44px] items-center text-[13.5px] font-bold text-teal-700 hover:text-teal-800">See it in what you have</Link>}
                </div>
              </Card>
            ))}
          </div>
        )}

        <div className="flex flex-col gap-1 rounded-[16px] bg-neutral-50 px-4 py-3 text-[13px] leading-relaxed text-neutral-700">
          <span>Pay from your Ascend Balance, or directly by MoMo, card or transfer. Ascend charges never come out of your sales.</span>
          <span>
            Want several packages, or more than 5 places?{" "}
            {several ? (
              <a href={several} target="_blank" rel="noopener noreferrer" className="font-semibold text-teal-700 underline-offset-2 hover:underline">
                {d.manager ? `Ask ${d.manager.name} for a combined price` : "Ask Ascend for a combined price"}
              </a>
            ) : (
              "Ask Ascend for a combined price."
            )}
          </span>
          <span>Programmes and partners can sponsor all or part of a package. Ask Ascend if yours does.</span>
        </div>
      </div>
    </ModulePage>
  );
}
