import Link from "next/link";
import DiscoverParticipation from "@/components/discover/DiscoverParticipation";
import { supabaseServer } from "@/lib/supabase";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState } from "@/components/shell/Page";
import { StatusPill, type Tone } from "@/components/shell/Parts";
import ListingReview, { type ReviewListing, type ReportOutcome } from "@/components/discover/ListingReview";
import { MODULES, growthTabs } from "@/lib/nav/modules";
import { currentWorkspace } from "@/lib/nav/workspace";
import { checkPageAccess } from "@/lib/authority/page";
import { REASON_FOR_DESK } from "@/lib/risk/reports";

export const dynamic = "force-dynamic";

// Visibility (Growth, Promotions & Discover Experience spec v1.0, section
// 11): how customers find the business on Discover. A short summary, the
// listings searchable and a page at a time (a supermarket with 5,000
// products never loads them all), and below, only the listings that need
// something, with appeals and closed reports (round 3, P3). Product details
// stay in Products and services in Services: there is no second Discover
// catalogue to keep. Being visible is free and is not a paid placement.

const PAGE = 30;

type ListingState = { text: string; tone: Tone };
function listingState(status: string, needsChange: boolean): ListingState {
  if (status === "eligible") return { text: "Eligible", tone: "ok" };
  if (status === "pending_review") return { text: "Under review", tone: "info" };
  if (status === "suspended" && needsChange) return { text: "Needs changes", tone: "warn" };
  if (status === "suspended") return { text: "Removed", tone: "bad" };
  if (status === "withdrawn") return { text: "Hidden by you", tone: "mute" };
  return { text: "Draft", tone: "mute" };
}

const STATUS_FILTERS: Array<[string, string, string[]]> = [
  ["all", "All", []],
  ["visible", "Eligible", ["eligible"]],
  ["review", "Under review", ["pending_review"]],
  ["issues", "Needs action", ["suspended"]],
  ["hidden", "Hidden by you", ["withdrawn"]],
];

export default async function VisibilityPage({ searchParams }: { searchParams: { q?: string; status?: string; page?: string } }) {
  await checkPageAccess("/growth/visibility");
  const workspace = await currentWorkspace().catch(() => null);
  if (!workspace) {
    return (
      <ModulePage identity={MODULES.growth}>
        <EmptyState title="Sign in to see this." detail="We send a code to the WhatsApp number your business is set up with." />
      </ModulePage>
    );
  }
  const db = supabaseServer();
  const biz = workspace.businessId;
  const preferences = await db.from("discover_preferences").select("products,services").eq("business_id",biz).maybeSingle();
  const q = (searchParams.q ?? "").trim().slice(0, 60);
  const statusKey = STATUS_FILTERS.some(([k]) => k === searchParams.status) ? (searchParams.status as string) : "all";
  const statuses = STATUS_FILTERS.find(([k]) => k === statusKey)![2];
  const page = Math.max(1, Number(searchParams.page) || 1);

  // Counts for the summary: one small query per state, never every row.
  const countOf = (status: string, shop: boolean | null) => {
    let query = db.from("discover_listing").select("id", { count: "exact", head: true }).eq("business_id", biz).eq("status", status);
    if (shop === true) query = query.is("item_id", null);
    if (shop === false) query = query.not("item_id", "is", null);
    return query;
  };

  let list = db
    .from("discover_listing")
    .select(`id, status, city, change_reason, item_id, item:item_id${q ? "!inner" : ""}(name, kind)`, { count: "exact" })
    .eq("business_id", biz)
    .order("status")
    .order("created_at", { ascending: false })
    .range((page - 1) * PAGE, page * PAGE - 1);
  if (statuses.length) list = list.in("status", statuses);
  if (q) list = list.ilike("item.name", `%${q.replace(/[%_,()]/g, " ")}%`);

  const [shopRow, visible, review, issues, hidden, rows, full, reports] = await Promise.all([
    db.from("discover_listing").select("status, change_reason").eq("business_id", biz).is("item_id", null).maybeSingle(),
    db.from("discover_supply").select("listing_id", { count: "exact", head: true }).eq("business_id", biz),
    countOf("pending_review", false),
    countOf("suspended", false),
    countOf("withdrawn", false),
    list,
    db
      .from("discover_listing")
      .select("id, status, suspended_reason, change_reason, flagged_text, flagged_field, resubmitted_at, appealed_at, appeal_note, appeal_evidence, reviewed_at, item:item_id(name, description)")
      .eq("business_id", biz)
      .in("status", ["pending_review", "suspended"])
      .limit(50),
    // Closed outcomes only (decision 5): never who reported, never anything
    // still being looked at.
    db
      .from("customer_report")
      .select("id, reason, status, created_at, reviewed_at, shop_resolved_at, shop_reply, case:case_id(status)")
      .eq("business_id", biz)
      .in("status", ["dismissed", "sorted_by_shop", "case_opened", "added_to_case"])
      .order("created_at", { ascending: false })
      .limit(20),
  ]);

  // Before 0148 there are no review columns: show what there is.
  const reviewRows = (full.error
    ? (await db.from("discover_listing").select("id, status, suspended_reason, appeal_note, reviewed_at, item:item_id(name, description)").eq("business_id", biz).in("status", ["pending_review", "suspended"]).limit(50)).data
    : full.data) as Array<Record<string, unknown>> | null;
  const needing: ReviewListing[] = (reviewRows ?? []).map((l) => {
    const item = l.item as { name: string; description: string | null } | null;
    return {
      id: l.id as string,
      name: item?.name ?? "Your Shop",
      description: item?.description ?? null,
      status: l.status as string,
      reason: (l.suspended_reason as string) ?? null,
      needsChange: Boolean(l.change_reason),
      flagged: (l.flagged_text as string) ?? null,
      flaggedField: (l.flagged_field as string) ?? null,
      resubmitted: Boolean(l.resubmitted_at),
      appealed: Boolean(l.appealed_at) || (l.status === "pending_review" && Boolean(l.appeal_note)),
      evidence: ((l.appeal_evidence ?? []) as Array<{ name: string; size: number }>).map((f) => ({ name: f.name, size: f.size })),
      reviewedAt: (l.reviewed_at as string) ?? null,
    };
  });
  const outcomes: ReportOutcome[] = ((reports.data ?? []) as Array<Record<string, unknown>>)
    .filter((r) => r.status === "dismissed" || r.status === "sorted_by_shop" || (r.case as { status: string } | null)?.status === "resolved")
    .map((r) => ({
      id: r.id as string,
      what: REASON_FOR_DESK[r.reason as string] ?? "A report",
      when: ((r.shop_resolved_at ?? r.reviewed_at ?? r.created_at) as string) ?? null,
      outcome:
        r.status === "sorted_by_shop"
          ? `You replied${r.shop_reply ? `: "${r.shop_reply}"` : ""}. Closed.`
          : r.status === "dismissed"
            ? "Ascend looked into it and closed it."
            : "Ascend reviewed it and closed the case.",
    }));

  const shop = shopRow.data as { status: string; change_reason: string | null } | null;
  const shopState = shop ? listingState(shop.status, Boolean(shop.change_reason)) : null;
  const total = rows.count ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const listed = (rows.data ?? []) as Array<Record<string, unknown>>;
  const href = (p: number, status = statusKey) => {
    const sp = new URLSearchParams({ ...(q ? { q } : {}), ...(status !== "all" ? { status } : {}), ...(p > 1 ? { page: String(p) } : {}) });
    const s = sp.toString();
    return `/growth/visibility${s ? `?${s}` : ""}`;
  };
  const n = (x: { count: number | null }) => x.count ?? 0;

  return (
    <ModulePage identity={MODULES.growth} title="Visibility" tabs={growthTabs("/growth/visibility")}>
      <div className="flex flex-col gap-5">
        {!preferences.error && <DiscoverParticipation businessId={biz} products={preferences.data?.products ?? true} services={preferences.data?.services ?? false} />}
        <section className="flex flex-col gap-4 rounded-[20px] border border-line-brand bg-white px-[18px] py-5 sm:px-6 md:flex-row md:items-end md:gap-10">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <h2 className="font-heading text-[22px] font-extrabold leading-tight text-ink-heading">How customers find you</h2>
            <p className="text-[13.5px] leading-relaxed text-neutral-600">
              Eligible listings appear when your business is active and customers can order or book. Check stock, fulfilment and staff availability if your visible count is lower. Organic visibility is free.
            </p>
          </div>
          <dl className="flex flex-none flex-wrap gap-x-8 gap-y-3">
            <Summary label="Your business" value={shopState ? shopState.text : "Not listed"} tone={shopState?.tone ?? "mute"} />
            <Summary label="Products and services visible" value={visible.error ? "Unavailable" : n(visible).toLocaleString("en-GH")} />
            {n(review) > 0 && <Summary label="Under review" value={n(review).toLocaleString("en-GH")} />}
            {n(issues) > 0 && <Summary label="Need action" value={n(issues).toLocaleString("en-GH")} tone="warn" />}
            {n(hidden) > 0 && <Summary label="Hidden by you" value={n(hidden).toLocaleString("en-GH")} />}
          </dl>
        </section>

        <section className="overflow-hidden rounded-[20px] border border-line-brand bg-white">
          <div className="flex flex-col gap-3 px-[18px] pb-3 pt-4 sm:px-6">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-heading text-base font-bold text-ink-heading">Your listings</h2>
              <span className="text-xs text-neutral-600">Change a name, price or photo in Products or Services; Discover follows.</span>
            </div>
            <form action="/growth/visibility" role="search" className="flex flex-wrap gap-2">
              {statusKey !== "all" && <input type="hidden" name="status" value={statusKey} />}
              <label className="flex min-w-[220px] flex-1">
                <span className="sr-only">Find a listing</span>
                <input
                  name="q"
                  defaultValue={q}
                  placeholder="Which product or service?"
                  className="min-h-[44px] w-full rounded-control border-[1.5px] border-line-brand bg-white px-3 text-base text-ink placeholder:text-neutral-500 focus:border-teal focus:outline-none"
                />
              </label>
              <button type="submit" className="tap inline-flex min-h-[44px] items-center rounded-control border-[1.5px] border-line-brand bg-white px-4 text-[13.5px] font-bold text-teal-800">
                Find it
              </button>
            </form>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Show">
              {STATUS_FILTERS.map(([k, label]) => (
                <Link
                  key={k}
                  href={href(1, k)}
                  aria-current={statusKey === k ? "page" : undefined}
                  className={`tap inline-flex min-h-[40px] items-center rounded-full border-[1.5px] px-3.5 text-[13px] font-semibold ${
                    statusKey === k ? "border-teal-700 bg-teal-50 text-teal-800" : "border-neutral-200 bg-white text-neutral-700"
                  }`}
                >
                  {label}
                </Link>
              ))}
            </div>
          </div>
          {listed.length === 0 ? (
            <p className="border-t border-neutral-100 px-[18px] py-4 text-[13.5px] text-neutral-600 sm:px-6">
              {q || statusKey !== "all"
                ? "No listings match."
                : "Nothing of yours is on Discover yet. Products with a photo and a price on your live Shop, and services with a price on your booking page, are listed for free."}
            </p>
          ) : (
            listed.map((l) => {
              const item = l.item as { name: string; kind: string } | null;
              const st = listingState(l.status as string, Boolean(l.change_reason));
              return (
                <div key={l.id as string} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-neutral-100 px-[18px] py-3 text-[13.5px] sm:px-6">
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="font-semibold text-ink">{item?.name ?? "Your business"}</span>
                    <span className="text-xs text-neutral-600">
                      {item ? (item.kind === "service" ? "Service" : "Product") : "Business"}
                      {l.city ? ` · ${l.city as string}` : ""}
                    </span>
                  </span>
                  <StatusPill tone={st.tone}>{st.text}</StatusPill>
                  {l.status === "eligible" && process.env.DISCOVER_PAID_ENABLED === "true" ? (
                    <Link href={`/growth/campaigns/new?listing=${l.id as string}`} className="tap inline-flex min-h-[44px] items-center text-[13px] font-semibold text-teal-700 underline-offset-2 hover:underline">
                      Promote
                    </Link>
                  ) : l.status === "suspended" || l.status === "pending_review" ? (
                    <a href="#issues" className="tap inline-flex min-h-[44px] items-center text-[13px] font-semibold text-teal-700 underline-offset-2 hover:underline">
                      See what to do
                    </a>
                  ) : null}
                </div>
              );
            })
          )}
          {pages > 1 && (
            <nav aria-label="Pages" className="flex items-center gap-2 border-t border-neutral-100 px-[18px] py-2 text-[13.5px] sm:px-6">
              {page > 1 && (
                <Link href={href(page - 1)} className="tap inline-flex min-h-[44px] items-center px-2 font-semibold text-teal-700">
                  Previous
                </Link>
              )}
              <span className="text-neutral-600">
                Page {page} of {pages} · {total.toLocaleString("en-GH")} listings
              </span>
              {page < pages && (
                <Link href={href(page + 1)} className="tap inline-flex min-h-[44px] items-center px-2 font-semibold text-teal-700">
                  Next
                </Link>
              )}
            </nav>
          )}
        </section>

        <div id="issues" className="scroll-mt-24">
          <ListingReview listings={needing} outcomes={outcomes} title="Listing issues and reviews" empty="No listing needs anything from you right now." />
        </div>
      </div>
    </ModulePage>
  );
}

function Summary({ label, value, tone }: { label: string; value: string; tone?: Tone }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-[12.5px] text-neutral-600">{label}</dt>
      <dd className={`font-heading text-[18px] font-extrabold ${tone === "warn" ? "text-gold-700" : tone === "bad" ? "text-danger-ink" : "text-ink-heading"}`}>{value}</dd>
    </div>
  );
}
