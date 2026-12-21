import { startsWords } from "@/lib/billing/held";
import Link from "next/link";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState } from "@/components/shell/Page";
import { Pill } from "@/components/billing/Parts";
import { Icon } from "@/components/shell/icons";
import { NotifyMe, ReportCheckout } from "@/components/billing/BillingActions";
import { MODULES, billingTabs } from "@/lib/nav/modules";
import { currentWorkspace } from "@/lib/nav/workspace";
import { checkPageAccess } from "@/lib/authority/page";
import { supabaseServer } from "@/lib/supabase";
import { ghs, loadBilling } from "@/lib/billing/load";
import { currentFor, loadSetupRequests, requestState } from "@/lib/billing/setup";
import { ALL_SKUS, COMING, JOBS, SERVICES, matchesSearch, type Job, type Service } from "@/lib/billing/services";

export const dynamic = "force-dynamic";

// Add to your business (round 5, K2; rebuilt around the job in round 8,
// R7a, from Ascend Plans Web): five jobs, a search box, at most two
// suggestions the offer rules allow, every service folded under its job,
// and a side panel per service with its options, price, how you pay, the
// free way and what it opens. Everything works by links, so it holds up
// on a slow phone with no script. Coming soon is folded, with Tell me when.

interface Entry {
  sku: string;
  name: string;
  amount: number;
  days: number | null;
  mode: string;
}

const optionLabel = (s: Service, e: Entry): string => {
  const n = e.name;
  if (s.key === "ai_setup" || s.key === "bulk_setup") return n.replace(/^.*?,\s*/, "");
  if (s.key === "office_pass") return n.replace(/^Office Team Pass,\s*/, "").replace(/^up/, "Up");
  if (s.key === "assisted_setup") return n.replace(/^Done-for-you setup,\s*/, "").replace(/^o/, "O").replace(/^s/, "S");
  if (s.key === "advanced_reports") return e.sku === "review_single" ? "Business Decision Review, once" : n;
  return n;
};

const priceOf = (e: Entry): string => (e.mode === "ask" ? (e.amount > 0 ? `Around ${ghs(e.amount)}` : "Price on quote") : ghs(e.amount));

function fromText(s: Service, entries: Entry[]): string {
  if (entries.length === 0) return s.priceText ?? "By quote";
  const priced = entries.filter((e) => e.amount > 0);
  if (priced.length === 0) return "Price on quote";
  const low = Math.min(...priced.map((e) => e.amount));
  const one = entries.length === 1 ? entries[0] : null;
  if (one && one.mode === "ask") return `Around ${ghs(one.amount)}`;
  if (one && one.days === 30) return `${ghs(one.amount)} for 30 days`;
  if (one && one.days === 365) return `${ghs(one.amount)} a year`;
  if (one) return ghs(one.amount);
  return `From ${ghs(low)}`;
}

function href(params: { job?: string | null; q?: string | null; open?: string | null; opt?: number | null }): string {
  const u = new URLSearchParams();
  if (params.job) u.set("job", params.job);
  if (params.q) u.set("q", params.q);
  if (params.open) u.set("open", params.open);
  if (params.opt) u.set("opt", String(params.opt));
  const s = u.toString();
  return s ? `/billing/add?${s}` : "/billing/add";
}

const btn = "tap inline-flex min-h-[48px] w-full items-center justify-center rounded-control bg-teal-700 px-5 text-[14.5px] font-bold text-white hover:bg-teal-800";

export default async function AddPage({ searchParams }: { searchParams: { job?: string; q?: string; open?: string; opt?: string } }) {
  await checkPageAccess("/billing");
  const workspace = await currentWorkspace().catch(() => null);
  if (!workspace) {
    return (
      <ModulePage identity={MODULES.billing}>
        <EmptyState title="Sign in to see this." detail="We send a code to the WhatsApp number your business is set up with." />
      </ModulePage>
    );
  }
  const db = supabaseServer();
  const [d, requests, book, interest] = await Promise.all([
    loadBilling(workspace.businessId),
    loadSetupRequests(workspace.businessId).then((r) => r ?? []),
    db.from("price_book_entry").select("sku, name, amount, duration_days, offer_mode, country_code").eq("active", true).in("sku", ALL_SKUS),
    // Before 0175 there is no table: nothing is noted yet.
    db.from("service_interest").select("service_key").eq("business_id", workspace.businessId),
  ]);
  const country = "GH";
  const entries = new Map<string, Entry>();
  for (const r of (book.data ?? []) as Array<Record<string, unknown>>) {
    if ((r.country_code as string) !== country) continue;
    entries.set(r.sku as string, { sku: r.sku as string, name: r.name as string, amount: Number(r.amount), days: (r.duration_days as number) ?? null, mode: r.offer_mode as string });
  }
  const noted = new Set(((interest.data ?? []) as Array<{ service_key: string }>).map((r) => r.service_key));
  // Held: bought, or every part covered by something else (Ascend
  // Intelligence covers Stock Watch). Never offered twice (0179).
  const covered = d.offers.filter((o) => o.productSet && o.coveredBy);
  const held = new Set([...d.paid.map((p) => p.key), ...covered.map((o) => o.productSet as string)]);
  // Paid for in a package and starting with the setup: held, not for sale.
  const inPkg = new Map(d.offers.filter((o) => o.productSet && o.inPackage).map((o) => [o.productSet as string, o.inPackage!]));
  const until = new Map<string, string | null>([...covered.map((o) => [o.productSet as string, o.activeUntil] as [string, string | null]), ...d.paid.map((p) => [p.key, p.until] as [string, string | null])]);

  // A service shows when its price book entries are there (or it is priced elsewhere).
  const services = SERVICES.map((s) => {
    const opts = s.skus.map((k) => entries.get(k)).filter((e): e is Entry => Boolean(e));
    // Not on sale yet but announced: shown with its own button (Tell me when).
    if (opts.length === 0 && s.skus.length > 0 && s.ifMissing) {
      return { s: { ...s, skus: [], cta: s.ifMissing.cta, ctaLabel: s.ifMissing.label, priceText: s.ifMissing.priceText, productSet: undefined }, opts };
    }
    return { s, opts };
  }).filter(({ s, opts }) => s.skus.length === 0 || opts.length > 0);

  const q = (searchParams.q ?? "").trim().slice(0, 60);
  const job = JOBS.some((j) => j.key === searchParams.job) ? (searchParams.job as Job) : null;
  const shown = q ? services.filter(({ s }) => matchesSearch(s, q)) : services;
  const open = services.find(({ s }) => s.key === searchParams.open) ?? null;
  const optIndex = open ? Math.min(Math.max(Number(searchParams.opt ?? 0) || 0, 0), Math.max(open.opts.length - 1, 0)) : 0;

  const fromJob = (k: Job) => {
    const amounts = services.filter(({ s }) => s.job === k).flatMap(({ opts }) => opts.filter((e) => e.amount > 0).map((e) => e.amount));
    if (amounts.length) return `From ${ghs(Math.min(...amounts))}`;
    return services.find(({ s }) => s.job === k && s.priceText)?.s.priceText ?? "By quote";
  };

  return (
    <ModulePage identity={MODULES.billing} tabs={billingTabs("/billing/add")} title="Find a specific service">
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div className="flex flex-col gap-1">
            <h2 className="font-heading text-[22px] font-extrabold leading-tight text-ink-heading sm:text-[26px]">What do you want help with?</h2>
            <p className="text-[14px] text-neutral-600">Running your business on Ascend is free. These save you time when you want them.</p>
          </div>
          <form action="/billing/add" method="get" role="search" className="flex w-full gap-2 lg:w-[340px]">
            <label htmlFor="svc-q" className="sr-only">Search services</label>
            <input
              id="svc-q"
              name="q"
              defaultValue={q}
              placeholder="What do you need, like stock or invoices?"
              className="min-h-[44px] min-w-0 flex-1 rounded-control border-[1.5px] border-neutral-200 bg-white px-3 text-[16px] text-ink placeholder:text-neutral-500 focus:border-teal-700 focus:outline-none sm:text-[14px]"
            />
            <button type="submit" className="tap inline-flex min-h-[44px] flex-none items-center gap-1.5 rounded-control border-[1.5px] border-neutral-200 bg-white px-3.5 text-[13.5px] font-bold text-teal-700 hover:border-teal-brand">
              <Icon name="search" size={16} />
              Find it
            </button>
          </form>
        </div>

        {!d.ready ? (
          <EmptyState title="Prices switch on after this week's update." detail="Everything you use now stays as it is." />
        ) : (
          <>
            {!q && (
              <nav aria-label="Jobs" className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5 lg:gap-3">
                {JOBS.map((j, i) => {
                  const on = job === j.key;
                  return (
                    <Link
                      key={j.key}
                      href={on ? "/billing/add" : `${href({ job: j.key })}#job-${j.key}`}
                      aria-current={on ? "true" : undefined}
                      scroll={false}
                      className={`tap flex flex-col gap-2 rounded-[20px] border-[1.5px] p-4 text-left ${on ? "border-teal-700 bg-teal-50" : "border-neutral-200 bg-white hover:border-teal-brand"} ${i === JOBS.length - 1 ? "col-span-2 sm:col-span-1" : ""}`}
                    >
                      <span className={`flex h-10 w-10 items-center justify-center rounded-[13px] ${on ? "bg-teal-700 text-white" : "bg-teal-50 text-teal-700"}`}>
                        <Icon name={j.icon} size={20} />
                      </span>
                      <strong className="font-heading text-[15.5px] leading-tight text-ink-heading">{j.title}</strong>
                      <span className="hidden text-[13px] leading-snug text-neutral-600 sm:block">{j.detail}</span>
                      <span className="mt-auto text-[12.5px] font-bold text-teal-800">{fromJob(j.key)}</span>
                    </Link>
                  );
                })}
              </nav>
            )}


            <section className="flex flex-col gap-3" aria-labelledby="all-services">
              <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
                <div className="flex flex-col gap-0.5">
                  <h3 id="all-services" className="font-heading text-[19px] font-bold text-ink-heading">
                    {q ? `Services for "${q}"` : "All services"}
                  </h3>
                  <span className="text-[12.5px] text-neutral-500">
                    {q ? (
                      <>
                        {shown.length === 0 ? "Nothing matches that yet." : `${shown.length} found.`}{" "}
                        <Link href="/billing/add" className="font-semibold text-teal-700 underline-offset-2 hover:underline">Show every service</Link>
                      </>
                    ) : (
                      "Grouped by what they help with. Open one to see its services."
                    )}
                  </span>
                </div>
              </div>

              {JOBS.map((j) => {
                const items = shown.filter(({ s }) => s.job === j.key);
                if (items.length === 0) return null;
                const isOpen = Boolean(q) || job === j.key;
                return (
                  <details key={j.key} id={`job-${j.key}`} open={isOpen} className={`group scroll-mt-4 overflow-hidden rounded-[20px] border bg-white ${isOpen ? "border-teal-700" : "border-line-brand"}`}>
                    <summary className="tap flex min-h-[44px] cursor-pointer list-none items-center gap-3 px-4 py-4 sm:gap-4 sm:px-5 [&::-webkit-details-marker]:hidden">
                      <span className="flex h-10 w-10 flex-none items-center justify-center rounded-[13px] bg-teal-50 text-teal-700 group-open:bg-teal-700 group-open:text-white">
                        <Icon name={j.icon} size={20} />
                      </span>
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <strong className="text-[15.5px] text-ink">{j.title}</strong>
                        <span className="text-[13px] text-neutral-600">{j.detail}</span>
                      </span>
                      <span className="hidden flex-none flex-col items-end gap-0.5 sm:flex">
                        <strong className="text-[13.5px] text-ink">{fromJob(j.key)}</strong>
                        <span className="text-[12px] text-neutral-500">{items.length} service{items.length === 1 ? "" : "s"}</span>
                      </span>
                      <span className="flex h-8 w-8 flex-none items-center justify-center rounded-[10px] bg-neutral-50 text-neutral-700 transition-transform group-open:rotate-180" aria-hidden>
                        <Icon name="down" size={16} />
                      </span>
                    </summary>
                    <div className="grid grid-cols-1 gap-3 px-4 pb-4 sm:grid-cols-2 sm:px-5 sm:pb-5 xl:grid-cols-4">
                      {items.map(({ s, opts }) => {
                        const have = s.productSet ? held.has(s.productSet) : false;
                        const pkg = s.productSet ? inPkg.get(s.productSet) : undefined;
                        return (
                          <Link
                            key={s.key}
                            href={href({ job: q ? null : job, q, open: s.key })}
                            scroll={false}
                            className="tap flex flex-col gap-2 rounded-[18px] bg-neutral-50 p-4 text-left hover:bg-teal-50 sm:min-h-[168px]"
                          >
                            <span className="flex items-center justify-between gap-2">
                              <span className="flex h-9 w-9 items-center justify-center rounded-[11px] bg-white text-teal-700">
                                <Icon name={s.icon} size={18} />
                              </span>
                              {have ? <Pill tone="ok">You have this</Pill> : pkg ? <Pill tone="info">In your package</Pill> : null}
                            </span>
                            <strong className="text-[15px] text-ink">{s.name}</strong>
                            <span className="flex-1 text-[13px] leading-snug text-neutral-600">{s.detail}</span>
                            <span className="flex items-center justify-between gap-2">
                              <strong className="num text-[13.5px] text-ink">{fromText(s, opts)}</strong>
                              <span className="text-[13px] font-bold text-teal-700">Details</span>
                            </span>
                          </Link>
                        );
                      })}
                      {j.key === "equip" && (
                        <div className="flex flex-col gap-2 rounded-[18px] border border-dashed border-neutral-200 p-4 sm:col-span-2">
                          <p className="text-[13px] leading-snug text-neutral-700">
                            Queues, or several people sharing one phone at checkout? Tell us, and we compare a dedicated till with you. We never suggest one because your sales are high.
                          </p>
                          <ReportCheckout businessId={workspace.businessId} places={workspace.places} />
                        </div>
                      )}
                    </div>
                    <p className="border-t border-neutral-100 px-4 py-2.5 text-[12.5px] text-neutral-500 sm:px-5">{j.free}</p>
                  </details>
                );
              })}
            </section>

            {!q && (
              <details className="group rounded-[16px] bg-neutral-50">
                <summary className="tap flex min-h-[48px] cursor-pointer list-none items-center justify-between gap-3 px-4 text-[14px] font-bold text-ink sm:px-5 [&::-webkit-details-marker]:hidden">
                  <span className="flex items-center gap-2.5">
                    <Icon name="clock" size={18} />
                    Coming soon · {COMING.length}
                  </span>
                  <span className="text-[13px] text-teal-700 group-open:hidden">Show</span>
                  <span className="hidden text-[13px] text-teal-700 group-open:inline">Hide</span>
                </summary>
                <ul className="grid grid-cols-1 gap-2.5 px-4 pb-4 sm:grid-cols-2 sm:px-5 xl:grid-cols-4">
                  {COMING.map((c) => (
                    <li key={c.key} className="flex flex-col gap-1 rounded-[14px] bg-white px-3.5 pt-3">
                      <strong className="text-[13.5px] text-ink">{c.name}</strong>
                      <span className="text-[12.5px] text-neutral-600">{c.detail}</span>
                      <NotifyMe businessId={workspace.businessId} serviceKey={c.key} noted={noted.has(c.key)} />
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </>
        )}
      </div>

      {open && d.ready && (
        <ServicePanel
          service={open.s}
          opts={open.opts}
          optIndex={optIndex}
          base={{ job: q ? null : job, q }}
          have={open.s.productSet ? held.has(open.s.productSet) : false}
          inPackage={open.s.productSet ? (inPkg.get(open.s.productSet) ?? null) : null}
          until={open.s.productSet ? (until.get(open.s.productSet) ?? null) : null}
          request={open.opts[optIndex] ? currentFor(requests, open.opts[optIndex].sku) : null}
          businessId={workspace.businessId}
          noted={open.s.cta.kind === "notify" && noted.has(open.s.cta.key)}
        />
      )}
    </ModulePage>
  );
}

function ServicePanel({
  service: s,
  opts,
  optIndex,
  base,
  have,
  inPackage,
  until,
  request,
  businessId,
  noted,
}: {
  service: Service;
  opts: Entry[];
  optIndex: number;
  base: { job: string | null; q: string };
  have: boolean;
  inPackage: { name: string; orderId: string; startBy: string | null; part: string } | null;
  until: string | null;
  request: ReturnType<typeof currentFor>;
  businessId: string;
  noted: boolean;
}) {
  const close = href({ job: base.job, q: base.q });
  const chosen = opts[optIndex] ?? null;
  const price = chosen ? priceOf(chosen) : (s.priceText ?? "By quote");
  const st = request ? requestState(request) : null;
  const untilLabel = until ? new Date(until).toLocaleDateString("en-GB", { timeZone: "Africa/Accra", day: "numeric", month: "short", year: "numeric" }) : null;

  let cta: React.ReactNode;
  if (have) {
    cta = <Link href="/billing" className={btn}>Manage in My Services</Link>;
  } else if (inPackage) {
    cta = <Link href={`/billing/package/${inPackage.orderId}`} className={btn}>See your {inPackage.name} package</Link>;
  } else if (s.cta.kind === "quote" && chosen) {
    cta = <Link href={`/billing/get/${chosen.sku}?from=find`} className={btn}>{s.ctaLabel}</Link>;
  } else if (s.cta.kind === "ask" && chosen) {
    const rule = s.cta.rule && !request ? `?from=${s.cta.rule}` : "";
    cta = (
      <Link href={`/billing/ask/${chosen.sku}${rule}`} className={btn}>
        {!request ? s.ctaLabel : request.status === "quoted" ? "See my quote" : "See my request"}
      </Link>
    );
  } else if (s.cta.kind === "page") {
    cta = <Link href={s.cta.href} className={btn}>{s.ctaLabel}</Link>;
  } else if (s.cta.kind === "notify") {
    cta = (
      <div className="flex flex-col gap-1 rounded-[14px] bg-teal-50 px-4 py-3">
        <span className="text-[13px] text-teal-800">{s.cta.note}</span>
        <NotifyMe businessId={businessId} serviceKey={s.cta.key} noted={noted} />
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-labelledby="svc-title">
      <Link href={close} scroll={false} aria-label="Close the details" className="absolute inset-0 bg-[rgba(10,20,22,0.32)]" />
      <aside className="relative flex h-full w-full flex-col gap-5 overflow-y-auto bg-white px-5 pb-8 pt-5 shadow-[-24px_0_60px_rgba(2,60,55,0.16)] sm:w-[460px] sm:px-7 sm:pt-7">
        <div className="flex items-center justify-between">
          <span className="flex h-11 w-11 items-center justify-center rounded-[14px] bg-teal-50 text-teal-700">
            <Icon name={s.icon} size={22} />
          </span>
          <Link href={close} scroll={false} aria-label="Close" className="tap flex h-11 w-11 items-center justify-center rounded-[12px] bg-neutral-50 text-neutral-700 hover:bg-neutral-100">
            <Icon name="close" size={18} />
          </Link>
        </div>
        <div className="flex flex-col gap-1">
          <h2 id="svc-title" className="font-heading text-[23px] font-extrabold leading-tight text-ink-heading">{s.name}</h2>
          <p className="text-[14.5px] leading-relaxed text-neutral-700">{s.detail}</p>
          {have && (
            <span className="mt-1 self-start">
              <Pill tone="ok">{untilLabel ? `You have this until ${untilLabel}` : "You have this"}</Pill>
            </span>
          )}
          {!have && inPackage && (
            <p className="mt-1 rounded-control bg-teal-50 px-3 py-2 text-[13.5px] text-ink">
              Already paid for in your {inPackage.name} package. {startsWords(inPackage)}
            </p>
          )}
          {st && <span className="mt-1 self-start"><Pill tone={st.tone}>{st.label}</Pill></span>}
        </div>
        <div className="flex flex-col gap-2">
          <span className="text-[11px] font-bold uppercase tracking-eyebrow text-neutral-500">What you get</span>
          <ul className="flex flex-col gap-1.5">
            {s.includes.map((l) => (
              <li key={l} className="flex items-start gap-2 text-[13.5px] text-ink">
                <span className="mt-0.5 flex-none text-teal-700"><Icon name="check" size={16} /></span>
                {l}
              </li>
            ))}
          </ul>
        </div>
        {opts.length > 1 && (
          <div className="flex flex-col gap-2" role="radiogroup" aria-label={s.optionLabel ?? "Options"}>
            <span className="text-[11px] font-bold uppercase tracking-eyebrow text-neutral-500">{s.optionLabel ?? "Options"}</span>
            {opts.map((o, n) => {
              const on = n === optIndex;
              return (
                <Link
                  key={o.sku}
                  href={href({ job: base.job, q: base.q, open: s.key, opt: n })}
                  scroll={false}
                  replace
                  role="radio"
                  aria-checked={on}
                  className={`tap flex min-h-[48px] items-center gap-3 rounded-[14px] border-[1.5px] px-3.5 py-2.5 ${on ? "border-teal-700 bg-teal-50" : "border-neutral-200 bg-white hover:border-teal-brand"}`}
                >
                  <span className={`flex h-[18px] w-[18px] flex-none items-center justify-center rounded-full border-2 ${on ? "border-teal-700" : "border-neutral-300"}`}>
                    <span className={`h-2 w-2 rounded-full ${on ? "bg-teal-700" : "bg-transparent"}`} />
                  </span>
                  <span className="flex-1 text-[13.5px] font-semibold text-ink">{optionLabel(s, o)}</span>
                  <strong className="num text-[13.5px] text-ink">{priceOf(o)}</strong>
                </Link>
              );
            })}
          </div>
        )}
        <div className="flex flex-col gap-1.5 rounded-[14px] bg-neutral-50 px-4 py-3 text-[13px]">
          <span className="flex justify-between gap-3"><span className="text-neutral-700">How you pay</span><strong className="text-right text-ink">{s.how}</strong></span>
          <span className="flex justify-between gap-3"><span className="text-neutral-700">Price</span><strong className="num text-right text-ink">{price}</strong></span>
          <span className="pt-1 text-[12.5px] text-neutral-600">Nothing renews by itself. Pay from your Ascend Balance, or directly by MoMo or card.</span>
        </div>
        <p className="flex items-start gap-2 text-[13px] leading-snug text-neutral-700">
          <span className="mt-0.5 flex-none text-teal-700"><Icon name="shield" size={16} /></span>
          <span><strong>Free way:</strong> {s.free}</span>
        </p>
        <div className="mt-auto pt-2">{cta}</div>
      </aside>
    </div>
  );
}
