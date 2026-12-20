import Link from "next/link";
import { EmptyState, Panel, primaryAction, secondaryAction } from "@/components/shell/Page";
import { ModulePage } from "@/components/shell/Module";
import { Avatar } from "@/components/shell/Parts";
import { Icon } from "@/components/shell/icons";
import AddCustomer from "@/components/customers/AddCustomer";
import { MODULES, customersTabs } from "@/lib/nav/modules";
import { formatGHS } from "@/lib/money";
import { checkPageAccess } from "@/lib/authority/page";
import { customersContext } from "@/lib/customers/context";
import { FILTERS, PAGE_SIZE, loadDirectory, type Directory, type DirectoryFilter, type DirectoryRow } from "@/lib/customers/directory";
import { ACTIVITY_LABEL, MIN_BUYERS_FOR_RATE } from "@/lib/customers/metrics";

export const dynamic = "force-dynamic";

// Customers (Customers, CRM & Customer Lifecycle Experience Specification
// v1.0, 4 and 5). The directory stays the default: who your customers are,
// what they last did, what they have spent and what is next. No dashboard
// in front of it, and no figure the records cannot support: a contact is not
// a buyer, a quotation is not a visit, and six people are too few for a
// percentage.

const FILTER_LABEL: Record<DirectoryFilter, string> = {
  everyone: "Everyone",
  returning: "Returning buyers",
  outstanding: "Outstanding payments",
  followups: "With follow-ups",
  prospects: "Not bought yet",
  offers: "Opted in to offers",
};

const ACCRA = "Africa/Accra";

export default async function Customers({ searchParams }: { searchParams: { q?: string; f?: string; page?: string; add?: string } }) {
  await checkPageAccess("/customers");
  const ctx = await customersContext().catch(() => null);
  if (!ctx) {
    return (
      <ModulePage identity={MODULES.customers}>
        <EmptyState title="Sign in to see your customers." detail="We send a code to the WhatsApp number your business is set up with." />
      </ModulePage>
    );
  }

  const query = (searchParams.q ?? "").slice(0, 80);
  const filter: DirectoryFilter = FILTERS.includes(searchParams.f as DirectoryFilter) ? (searchParams.f as DirectoryFilter) : "everyone";
  const page = Math.max(1, Math.min(10000, Number(searchParams.page) || 1));
  const dir = await loadDirectory(ctx.businessId, { query, filter, page }).catch(() => null);

  const href = (over: { q?: string; f?: DirectoryFilter; page?: number }) => {
    const p = new URLSearchParams();
    const q = over.q ?? query;
    const f = over.f ?? filter;
    if (q) p.set("q", q);
    if (f !== "everyone") p.set("f", f);
    if (over.page && over.page > 1) p.set("page", String(over.page));
    const s = p.toString();
    return s ? `/customers?${s}` : "/customers";
  };

  return (
    <ModulePage
      identity={MODULES.customers}
      tabs={customersTabs("/customers", dir?.summary.overdueFollowups ?? 0)}
      search={{ action: "/customers", placeholder: "Search name, phone or email", defaultValue: query, keep: filter !== "everyone" ? { f: filter } : undefined }}
      action={
        ctx.canManage ? (
          <Link href={`${href({})}${href({}).includes("?") ? "&" : "?"}add=1`} className={primaryAction}>
            <Icon name="plus" size={16} />
            Add customer
          </Link>
        ) : undefined
      }
    >
      {ctx.canManage && <AddCustomer startOpen={searchParams.add === "1"} />}
      {ctx.canManage && (dir?.summary.customers ?? 0) > 0 && (
        <Link href="/customers/import" className="tap mb-3 inline-flex min-h-[44px] items-center gap-1.5 self-start text-[13.5px] font-semibold text-teal-700 hover:text-teal-800">
          <Icon name="file" size={16} />
          Bring in more from a spreadsheet
        </Link>
      )}
      {dir === null ? (
        <EmptyState
          title="We could not open your customers just now."
          detail="Your records are safe. Refresh the page in a moment."
          action={
            <Link href={href({})} className={secondaryAction}>
              Try again
            </Link>
          }
        />
      ) : dir.summary.customers === 0 ? (
        <EmptyState
          title="Your customers will appear here."
          detail="Add a customer, bring your list in from a spreadsheet, or link one when you sell, book or send an invoice. Selling without a name stays possible."
          action={
            ctx.canManage ? (
              <div className="flex flex-col gap-2 sm:flex-row">
                <Link href="/customers?add=1" className={primaryAction}>
                  <Icon name="plus" size={16} />
                  Add customer
                </Link>
                <Link href="/customers/import" className={secondaryAction}>
                  Bring in my customer list
                </Link>
              </div>
            ) : undefined
          }
        />
      ) : (
        <div className="flex flex-col gap-4">
          <Summary dir={dir} href={href} />
          <Attention dir={dir} />
          <section aria-labelledby="directory" className="flex flex-col gap-3">
            <h2 id="directory" className="sr-only">
              Your customers
            </h2>
            <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
              <nav aria-label="Show" className="-mx-4 flex min-w-0 gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden">
                {(["everyone", "returning", "outstanding", ...(dir.current ? (["followups"] as const) : []), "prospects"] as DirectoryFilter[]).map((f) => (
                  <Link
                    key={f}
                    href={href({ f, page: 1 })}
                    aria-current={filter === f ? "page" : undefined}
                    className={`tap flex min-h-[40px] flex-none items-center whitespace-nowrap rounded-full border-[1.5px] px-3.5 text-[13px] font-semibold ${
                      filter === f ? "border-teal bg-teal-50 text-teal-800" : "border-neutral-200 bg-white text-neutral-700 hover:border-teal-brand"
                    }`}
                  >
                    {FILTER_LABEL[f]}
                  </Link>
                ))}
              </nav>
              <p className="flex-none whitespace-nowrap text-[13px] text-neutral-600">
                {dir.total.toLocaleString("en-GH")} {dir.total === 1 ? "customer" : "customers"}
                {query ? ` matching "${query}"` : ""}
                {ctx.placeCount > 1 ? " · across all your places" : ""}
              </p>
            </div>
            {dir.rows.length === 0 ? (
              <EmptyState
                title={query ? "No customers match your search." : "Nobody here right now."}
                detail={query ? "Try part of their name or the last digits of their number." : "Pick Everyone to see the whole list."}
                action={
                  <Link href={href({ q: "", f: "everyone", page: 1 }).replace(/\?q=$/, "")} className={secondaryAction}>
                    Clear filters
                  </Link>
                }
              />
            ) : (
              <Panel>
                <div aria-hidden className={`hidden bg-neutral-50 px-5 py-2.5 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-neutral-500 ${COLS}`}>
                  <span>Customer</span>
                  <span>Last activity</span>
                  <span className="text-right">Recorded spend</span>
                  <span>Next action</span>
                </div>
                <ul>
                  {dir.rows.map((c, i) => (
                    <li key={c.id} className={i > 0 ? "border-t border-neutral-100" : "lg:border-t lg:border-neutral-100"}>
                      <Row c={c} />
                    </li>
                  ))}
                </ul>
              </Panel>
            )}
            {dir.total > PAGE_SIZE && (
              <nav aria-label="Pages" className="flex items-center justify-between gap-3 text-[13px] text-neutral-600">
                <span>
                  {((page - 1) * PAGE_SIZE + 1).toLocaleString("en-GH")} to {Math.min(page * PAGE_SIZE, dir.total).toLocaleString("en-GH")} of {dir.total.toLocaleString("en-GH")}
                </span>
                <span className="flex gap-2">
                  {page > 1 && (
                    <Link href={href({ page: page - 1 })} className={secondaryAction}>
                      Previous
                    </Link>
                  )}
                  {page * PAGE_SIZE < dir.total && (
                    <Link href={href({ page: page + 1 })} className={secondaryAction}>
                      Next
                    </Link>
                  )}
                </span>
              </nav>
            )}
          </section>
          <p className="text-xs leading-relaxed text-neutral-600">
            Ascend counts what was recorded in Ascend. Purchases are completed sales, fulfilled orders, completed bookings and issued invoices, one per sale however it was paid. Orders still waiting, quotations and messages are not purchases.
          </p>
        </div>
      )}
    </ModulePage>
  );
}

// At most four figures, each a way into the list (5.1).
function Summary({ dir, href }: { dir: Directory; href: (o: { f?: DirectoryFilter; page?: number }) => string }) {
  const s = dir.summary;
  const returning =
    s.buyers === 0
      ? { value: "Not yet", sub: "Not enough purchase history yet" }
      : s.buyers < MIN_BUYERS_FOR_RATE
        ? { value: `${s.returningBuyers} of ${s.buyers}`, sub: `buyer${s.buyers === 1 ? "" : "s"} bought more than once` }
        : { value: `${Math.round((s.returningBuyers / s.buyers) * 100)}%`, sub: `${s.returningBuyers} of ${s.buyers} buyers bought more than once` };
  const cards: Array<{ label: string; value: string; sub: string; to: string; warn?: boolean }> = [
    { label: "Customers", value: s.customers.toLocaleString("en-GH"), sub: s.buyers ? `${s.buyers} ${s.buyers === 1 ? "has" : "have"} bought from you` : "None have bought yet", to: href({ f: "everyone", page: 1 }) },
    { label: "Returning buyers", value: returning.value, sub: returning.sub, to: href({ f: "returning", page: 1 }) },
    { label: "Owed to you", value: formatGHS(s.owed), sub: s.owingCustomers ? `${s.owingCustomers} customer${s.owingCustomers === 1 ? "" : "s"}` : "Nobody owes you", to: href({ f: "outstanding", page: 1 }), warn: s.owed > 0 },
    {
      label: "Opted in to offers",
      value: s.optedIn.toLocaleString("en-GH"),
      sub: s.needsChecking ? `${s.needsChecking} more to check with them` : "Recorded with how they agreed",
      to: href({ f: "offers", page: 1 }),
    },
  ];
  return (
    <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
      {cards.map((f) => (
        <Link key={f.label} href={f.to} className="tap flex flex-col gap-[3px] rounded-panel border border-line-brand bg-white px-4 py-3.5 hover:border-teal-brand">
          <span className="text-xs text-neutral-600">{f.label}</span>
          <span className={`num font-heading text-[21px] font-extrabold ${f.warn ? "text-gold-700" : "text-ink-heading"}`}>{f.value}</span>
          <span className="text-[12px] text-neutral-600">{f.sub}</span>
        </Link>
      ))}
    </div>
  );
}

// One line, only when there is something to do (4.1).
function Attention({ dir }: { dir: Directory }) {
  const s = dir.summary;
  const line =
    s.overdueFollowups > 0
      ? { text: `${s.overdueFollowups} follow-up${s.overdueFollowups === 1 ? " is" : "s are"} overdue.`, to: "/customers/follow-ups?view=overdue", cta: "Open follow-ups" }
      : s.owingCustomers > 0
        ? { text: `${s.owingCustomers === 1 ? "A customer owes" : `${s.owingCustomers} customers owe`} you ${formatGHS(s.owed)}.`, to: "/customers?f=outstanding", cta: "See who" }
        : null;
  if (!line) return null;
  return (
    <div className="flex flex-col gap-2 rounded-panel border border-gold-500/40 bg-gold-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-[13.5px] font-semibold text-gold-700">
        <span className="sr-only">Needs your attention: </span>
        {line.text}
      </p>
      <Link href={line.to} className="tap flex min-h-[40px] items-center text-[13.5px] font-bold text-teal-800 underline-offset-2 hover:underline">
        {line.cta}
      </Link>
    </div>
  );
}

function Row({ c }: { c: DirectoryRow }) {
  const next = nextAction(c);
  return (
    <Link href={`/customers/${c.id}`} className={`tap flex items-start gap-3 px-5 py-3 hover:bg-teal-50 lg:items-center ${COLS}`}>
      <span className="flex min-w-0 flex-1 items-center gap-3">
        <Avatar name={c.name} size={34} />
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-[14px] font-semibold text-ink">{c.name}</span>
          <span className="truncate text-xs text-neutral-600">{c.phone ? local(c.phone) : c.email ?? "No number or email"}</span>
          <span className="text-xs text-neutral-600 lg:hidden">
            {activityText(c)}
            {c.spent > 0 ? ` · ${formatGHS(c.spent)}` : ""}
          </span>
          {next && <span className={`text-xs font-semibold lg:hidden ${next.warn ? "text-gold-700" : "text-teal-800"}`}>{next.text}</span>}
        </span>
      </span>
      <span className="hidden text-[13px] text-neutral-700 lg:block">
        <span className="sr-only">Last activity: </span>
        {activityText(c)}
      </span>
      <span className="hidden text-right lg:flex lg:flex-col">
        <span className="sr-only">Recorded spend: </span>
        <span className="num text-[13.5px] font-semibold text-ink">{formatGHS(c.spent)}</span>
        <span className="text-xs text-neutral-600">{c.purchases === 0 ? "No purchases yet" : `${c.purchases} purchase${c.purchases === 1 ? "" : "s"}`}</span>
      </span>
      <span className={`hidden text-[13px] lg:block ${next?.warn ? "font-semibold text-gold-700" : "text-neutral-700"}`}>
        <span className="sr-only">Next action: </span>
        {next?.text ?? "Nothing due"}
      </span>
    </Link>
  );
}

function activityText(c: DirectoryRow): string {
  if (!c.lastActivityAt) return "Nothing recorded yet";
  const what = c.lastActivityKind ? ACTIVITY_LABEL[c.lastActivityKind] ?? "Activity" : "Last seen";
  return `${what}, ${ago(c.lastActivityAt)}`;
}

function nextAction(c: DirectoryRow): { text: string; warn: boolean } | null {
  if (c.nextFollowupTitle) {
    const overdue = c.nextFollowupAt ? new Date(c.nextFollowupAt).getTime() < Date.now() : false;
    const when = c.nextFollowupAt ? (overdue ? "overdue" : dueDay(c.nextFollowupAt)) : "no date";
    return { text: `${c.nextFollowupTitle}, ${when}`, warn: overdue };
  }
  if (c.owed > 0.005) return { text: `Owes ${formatGHS(c.owed)}`, warn: true };
  return null;
}

function ago(iso: string): string {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: ACCRA });
  const then = new Date(iso).toLocaleDateString("en-CA", { timeZone: ACCRA });
  const days = Math.round((new Date(today).getTime() - new Date(then).getTime()) / 864e5);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 30) return `${days} days ago`;
  return new Date(iso).toLocaleDateString("en-GB", { timeZone: ACCRA, day: "numeric", month: "short", year: "numeric" });
}

function dueDay(iso: string): string {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: ACCRA });
  const then = new Date(iso).toLocaleDateString("en-CA", { timeZone: ACCRA });
  if (today === then) return "today";
  return `due ${new Date(iso).toLocaleDateString("en-GB", { timeZone: ACCRA, day: "numeric", month: "short" })}`;
}

// +233 24 771 0932 reads as the number people say: 024 771 0932.
function local(e164: string): string {
  if (e164.startsWith("+233") && e164.length === 13) {
    const d = "0" + e164.slice(4);
    return `${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6)}`;
  }
  return e164;
}

// The table, from 1024px; one stacked row each below that.
const COLS = "lg:grid lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_130px_minmax(0,1fr)] lg:gap-4";
