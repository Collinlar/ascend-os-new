"use client";

// Create campaign (Growth, Promotions & Discover Experience spec v1.0,
// sections 6 and 7), from the round 3 design. Four steps, one decision at a
// time: the goal, what to promote and who to reach, the budget, then a
// review of exactly what will be submitted.
//
// - Goals are shown only when Ascend can deliver them for this business.
// - The audience is recommended from the listing itself and can be changed.
//   Discover cannot yet target an exact distance, so no radius is offered.
// - The total is the headline. Charging is per click (0147): being shown is
//   free, and it never spends more than the day's budget or the total.
// - The whole budget has to be in the available Balance, the same figure
//   Billing shows (0204); when it is not, the shortfall is said with ways
//   to close it. The draft is kept while the merchant tops up.
// - The draft is kept on the server under the business (0218), so it
//   follows the merchant to another phone or a cleared browser. The tab
//   keeps its own copy too, for when the connection drops.

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { primaryAction, secondaryAction } from "@/components/shell/Page";
import { Icon } from "@/components/shell/icons";
import { formatGHS } from "@/lib/money";
import { cleanDraft, type CampaignDraft, type SavedDraft } from "@/lib/growth/draft";

export interface CampaignListing {
  id: string;
  name: string;
  kind: "product" | "service" | "shop";
  price: number | null;
  photo: string | null;
  category: string | null;
  categoryLabel: string | null;
  city?: string | null;
}

type Goal = "products" | "bookings" | "walkins";
type Kind = "product" | "service" | "shop" | "location";

const GOALS: Array<{ key: Goal; title: string; line: string }> = [
  { key: "products", title: "Sell more products", line: "Show a product, or your whole Shop, to people looking for it." },
  { key: "bookings", title: "Get more bookings", line: "Show a service to people looking to book it." },
  { key: "walkins", title: "Get more walk-in customers", line: "Show one of your places to people searching in its city." },
];
const STEPS = ["Choose your goal", "Choose what to promote", "Set your budget", "Review and submit"];
const BUDGETS = [10, 20, 50, 100];
// 3 and 5 days from 0206: a smaller first commitment (spec 7.1).
const LENGTHS = [3, 5, 7, 14, 30];
const COST_PER_CLICK = 0.1;
const SHOWN = 20;

type Draft = CampaignDraft;
type SaveState = "idle" | "saving" | "saved" | "device";

/** The same key order every time, so two drafts compare as text. */
function serialize(d: Draft) {
  return JSON.stringify({ goal: d.goal, listingId: d.listingId, placeIds: d.placeIds, interests: d.interests, daily: d.daily, days: d.days, step: d.step });
}

function when(iso: string | null) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  // Accra is on UTC all year. Written out by hand so the server's page and
  // the browser print exactly the same words.
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const hm = `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
  return `${d.getUTCDate()} ${months[d.getUTCMonth()]} at ${hm}`;
}

/** Search words from the listing itself: its name and its category, never
 *  something unrelated (GRX-12). The merchant can change them. */
function suggestTerms(l: CampaignListing | null): string[] {
  if (!l || l.kind === "shop") return l?.categoryLabel ? [l.categoryLabel.toLowerCase().slice(0, 30)] : [];
  const name = l.name.toLowerCase().replace(/\s+/g, " ").trim().slice(0, 30);
  return Array.from(new Set([name, l.categoryLabel?.toLowerCase().slice(0, 30)].filter((x): x is string => Boolean(x))));
}

export default function NewCampaign({
  businessId,
  businessName,
  verified,
  listings,
  places,
  available,
  bringBack,
  initialListing,
  savedDraft = null,
  serverDrafts = false,
}: {
  businessId: string;
  businessName: string;
  verified: boolean;
  listings: CampaignListing[];
  places: Array<{ id: string; name: string; city: string | null }>;
  /** Spendable now, after what other campaigns hold (balance_pots). */
  available: number;
  /** Customer Return, when it can be delivered: it has its own flow. */
  bringBack: { label: string; href: string; line: string } | null;
  initialListing: string | null;
  /** The business's draft from the server (0218), from whichever device saved it. */
  savedDraft?: SavedDraft | null;
  /** False until 0218 runs: the draft then stays in this tab only. */
  serverDrafts?: boolean;
}) {
  const goals = GOALS.filter((g) =>
    g.key === "products" ? listings.some((l) => l.kind !== "service") : g.key === "bookings" ? listings.some((l) => l.kind === "service") : listings.some((l) => l.kind === "shop") && places.length > 0
  );
  const first = listings.find((l) => l.id === initialListing) ?? null;
  const only = goals.length === 1 && !bringBack ? goals[0].key : null;
  const startGoal: Goal | null = first ? (first.kind === "service" ? "bookings" : "products") : only;

  // The server's draft is on the form from the first paint, so a slow
  // phone never shows step 1 and then jumps. Opened from a listing, the
  // listing wins over an older draft.
  const kept = !initialListing && savedDraft?.draft.goal && goals.some((g) => g.key === savedDraft.draft.goal) ? savedDraft.draft : null;
  const keptPlaces = (kept?.placeIds ?? []).filter((id) => places.some((p) => p.id === id));
  const [goal, setGoal] = useState<Goal | null>(kept ? kept.goal : startGoal);
  const [step, setStep] = useState(kept ? Math.max(1, Math.min(kept.step, 3)) : startGoal ? 2 : 1);
  const [listingId, setListingId] = useState<string | null>(kept?.listingId && listings.some((l) => l.id === kept.listingId) ? kept.listingId : first?.id ?? null);
  const [placeIds, setPlaceIds] = useState<string[]>(keptPlaces.length ? keptPlaces : places.slice(0, 1).map((p) => p.id));
  const [interests, setInterests] = useState<string[] | null>(kept?.interests ? kept.interests.slice(0, 8) : null);
  const [customize, setCustomize] = useState(false);
  const [word, setWord] = useState("");
  const [search, setSearch] = useState("");
  const [daily, setDaily] = useState(kept && BUDGETS.includes(kept.daily) ? kept.daily : 10);
  const [days, setDays] = useState(kept && LENGTHS.includes(kept.days) ? kept.days : 7);
  const [estimate, setEstimate] = useState<{ reach_low: number; reach_high: number; clicks_low: number; clicks_high: number; campaigns: number } | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ id: string | null; most: number } | null>(null);
  const draftKey = `ascend:growth-draft:${businessId}`;
  const [restored, setRestored] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [hasDraft, setHasDraft] = useState(Boolean(savedDraft) && !initialListing);
  const [draftNote, setDraftNote] = useState<string | null>(() => {
    if (!kept) return null;
    const at = when(savedDraft?.updatedAt ?? null);
    return at ? `Your draft from ${at}. Pick up where you left off.` : "Your draft is back where you left it.";
  });
  const version = useRef(savedDraft?.version ?? 0);
  // What the server holds now, as text; null until the form has settled.
  const lastSaved = useRef<string | null>(null);
  const saving = useRef(false);
  const queued = useRef<Draft | null>(null);
  // A draft found only in this tab has not reached the server: send it.
  const fromTab = useRef(false);
  // Set by Start over, so a save still on its way cannot bring it back.
  const leaving = useRef(false);

  /** Put a draft on the form, keeping only what still exists for this business. */
  function applyDraft(d: Draft) {
    if (d.goal && goals.some((g) => g.key === d.goal)) setGoal(d.goal);
    if (d.listingId && listings.some((l) => l.id === d.listingId)) setListingId(d.listingId);
    const keep = (d.placeIds ?? []).filter((id) => places.some((p) => p.id === id));
    if (keep.length) setPlaceIds(keep);
    if (d.interests) setInterests(d.interests.slice(0, 8));
    if (BUDGETS.includes(d.daily)) setDaily(d.daily);
    if (LENGTHS.includes(d.days)) setDays(d.days);
    if (d.goal && d.step >= 1 && d.step <= 4) setStep(Math.min(d.step, 3));
  }

  // A draft survives a trip to top up, a new phone and a cleared browser
  // (spec 6.1 and 8.1, GRX-45). The server's copy comes first; the tab's
  // own copy covers a save that never reached the server. Opened from a
  // listing, the listing wins over an older draft.
  useEffect(() => {
    // No draft on the server: the tab's own copy covers a save that never
    // reached it (offline, or before 0218).
    if (!initialListing && !savedDraft) {
      let d: Draft | null = null;
      try {
        const raw = sessionStorage.getItem(draftKey);
        d = raw ? cleanDraft(JSON.parse(raw)) : null;
        fromTab.current = Boolean(d?.goal);
      } catch {
        /* a damaged draft is ignored */
      }
      if (d && d.goal) {
        applyDraft(d);
        setDraftNote("Your draft is back where you left it.");
      }
    }
    setRestored(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function pushDraft(d: Draft) {
    if (leaving.current) return;
    if (saving.current) {
      queued.current = d;
      return;
    }
    saving.current = true;
    setSaveState("saving");
    try {
      const res = await fetch("/api/discover/promote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "save_draft", draft: d, draftVersion: version.current }),
      });
      const out = (await res.json().catch(() => ({}))) as { saved?: boolean; version?: number; draft?: Draft | null };
      if (res.ok && out.saved) {
        version.current = Number(out.version) || version.current;
        lastSaved.current = serialize(d);
        setHasDraft(true);
        setSaveState("saved");
      } else if (res.status === 409 && out.draft) {
        // Another device saved first. Nothing was overwritten: show theirs.
        version.current = Number(out.version) || version.current;
        lastSaved.current = serialize(out.draft);
        queued.current = null;
        applyDraft(out.draft);
        setHasDraft(true);
        setSaveState("saved");
        setDraftNote("This draft was changed on another phone or computer. You are looking at the newest one.");
      } else {
        setSaveState("device");
      }
    } catch {
      setSaveState("device");
    } finally {
      saving.current = false;
      const next = queued.current;
      queued.current = null;
      if (next && serialize(next) !== lastSaved.current) void pushDraft(next);
    }
  }

  useEffect(() => {
    if (done || !restored) return;
    const d: Draft = { goal, listingId, placeIds, interests, daily, days, step };
    const text = serialize(d);
    // Opening the form is not a draft: only a change the merchant makes is.
    if (lastSaved.current === null && !fromTab.current) {
      lastSaved.current = text;
      return;
    }
    fromTab.current = false;
    if (text === lastSaved.current) return;
    try {
      sessionStorage.setItem(draftKey, text);
    } catch {
      /* storage may be full or blocked; the form still works */
    }
    if (!serverDrafts) {
      setSaveState("device");
      return;
    }
    const t = setTimeout(() => void pushDraft(d), 800);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restored, draftKey, goal, listingId, placeIds, interests, daily, days, step, done]);

  // A save that failed offline goes again when the connection returns.
  useEffect(() => {
    if (!serverDrafts || saveState !== "device" || done) return;
    const retry = () => void pushDraft({ goal, listingId, placeIds, interests, daily, days, step });
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverDrafts, saveState, done, goal, listingId, placeIds, interests, daily, days, step]);

  async function startOver() {
    leaving.current = true;
    try {
      sessionStorage.removeItem(draftKey);
    } catch {
      /* nothing to clear */
    }
    if (serverDrafts) {
      await fetch("/api/discover/promote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "discard_draft" }),
      }).catch(() => null);
    }
    window.location.assign("/growth/campaigns/new");
  }

  const forGoal = useMemo(
    () => listings.filter((l) => (goal === "bookings" ? l.kind === "service" : goal === "walkins" ? l.kind === "shop" : l.kind !== "service")).sort((a, b) => (a.kind === "shop" ? -1 : b.kind === "shop" ? 1 : a.name.localeCompare(b.name))),
    [listings, goal]
  );
  const listing = forGoal.find((l) => l.id === listingId) ?? (goal === "walkins" ? forGoal[0] ?? null : null);
  const kind: Kind = goal === "walkins" ? "location" : goal === "bookings" ? "service" : listing?.kind === "shop" ? "shop" : "product";
  const terms = interests ?? suggestTerms(listing);
  const chosenPlaces = places.filter((p) => placeIds.includes(p.id));
  const cities = Array.from(new Set(chosenPlaces.map((p) => p.city).filter((c): c is string => Boolean(c))));
  const where = cities.length ? cities.join(" or ") : "your places' cities";
  const most = daily * days;
  const short = Math.max(0, Math.round((most - available) * 100) / 100);
  // The largest budget that fits what is available, to offer instead.
  const fits = BUDGETS.flatMap((d) => LENGTHS.map((n) => ({ d, n, total: d * n })))
    .filter((x) => x.total <= available)
    .sort((a, b) => b.total - a.total || a.n - b.n)[0];

  const q = search.trim().toLowerCase();
  const matches = q ? forGoal.filter((l) => l.name.toLowerCase().includes(q)) : forGoal;

  useEffect(() => {
    if (step < 3) return;
    let live = true;
    setEstimate(undefined);
    const t = setTimeout(async () => {
      try {
        const res = await fetch("/api/discover/promote", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "estimate", category: listing?.category ?? null, dailyBudget: daily, days }),
        });
        const out = await res.json().catch(() => ({}));
        if (live) setEstimate(out.estimate ?? null);
      } catch {
        if (live) setEstimate(null);
      }
    }, 300);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [step, listing?.category, daily, days]);

  function chooseGoal(g: Goal) {
    if (g !== goal) {
      setListingId(null);
      setInterests(null);
      if (g === "walkins") setPlaceIds((prev) => prev.slice(0, 1));
    }
    setGoal(g);
    setStep(2);
  }
  function chooseListing(id: string) {
    if (id !== listingId) setInterests(null);
    setListingId(id);
  }
  function togglePlace(id: string) {
    if (kind === "location") return setPlaceIds([id]);
    setPlaceIds((prev) => (prev.includes(id) ? (prev.length > 1 ? prev.filter((x) => x !== id) : prev) : [...prev, id]));
  }
  function addWord() {
    const w = word.trim().toLowerCase().slice(0, 30);
    setWord("");
    if (!w || terms.includes(w) || terms.length >= 8) return;
    setInterests([...terms, w]);
  }

  async function submit() {
    if (!listing) return setError("Choose what to promote.");
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/discover/promote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "create_campaign", listingId: listing.id, kind, dailyBudget: daily, days, placeIds, radiusKm: 5, interests: terms }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(out.error ?? "That did not go through. Tap Submit for review again.");
        return;
      }
      try {
        sessionStorage.removeItem(draftKey);
      } catch {
        /* nothing to clear */
      }
      setDone({ id: (out.campaignId as string) ?? null, most: Number(out.most ?? most) });
    } catch {
      setError("We could not reach Ascend just now. Check your connection and tap again.");
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div className="flex max-w-xl flex-col gap-3 rounded-[20px] border border-line-brand bg-white px-6 py-7">
        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-teal-50 text-teal-800">
          <Icon name="clock" size={24} />
        </span>
        <h2 className="font-heading text-[22px] font-extrabold text-ink-heading">Submitted for review</h2>
        <p className="text-[14px] leading-relaxed text-neutral-700">
          Ascend checks it against Discover rules before it runs. Nothing is charged until it is approved and someone clicks. Your available Balance holds {formatGHS(done.most)} for it meanwhile.
        </p>
        <div className="flex flex-wrap gap-2 pt-1">
          <Link href={done.id ? `/growth/campaigns/${done.id}` : "/growth/campaigns"} className={primaryAction}>
            See my campaign
          </Link>
          <Link href="/growth" className={secondaryAction}>
            Back to Growth
          </Link>
        </div>
      </div>
    );
  }

  if (goals.length === 0) {
    return (
      <div className="flex max-w-xl flex-col gap-3 rounded-[20px] border border-line-brand bg-white px-6 py-7">
        <h2 className="font-heading text-[20px] font-extrabold text-ink-heading">Nothing of yours is visible on Discover yet.</h2>
        <p className="text-[14px] leading-relaxed text-neutral-700">
          A campaign promotes something customers can already find. Products with a photo and a price on your live Shop, and services with a price on your booking page, are listed for free.
        </p>
        <div className="flex flex-wrap gap-2">
          <Link href="/growth/visibility" className={primaryAction}>
            Open Visibility
          </Link>
          {bringBack && (
            <Link href={bringBack.href} className={secondaryAction}>
              {bringBack.label}
            </Link>
          )}
        </div>
      </div>
    );
  }

  const goalTitle = GOALS.find((g) => g.key === goal)?.title;

  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="flex min-w-0 flex-col gap-3.5">
        <div className="flex flex-col gap-2" aria-live="polite">
          <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-neutral-600">
            Step {step} of 4 · {STEPS[step - 1]}
          </span>
          <span className="block h-1.5 overflow-hidden rounded-full bg-neutral-100">
            <span className="block h-full rounded-full bg-teal-brand transition-[width] duration-300" style={{ width: `${(step / 4) * 100}%` }} />
          </span>
        </div>

        {(draftNote || hasDraft || saveState !== "idle") && (
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-[14px] bg-neutral-50 px-4 py-2">
            <p className="text-[13.5px] leading-snug text-neutral-700" aria-live="polite">
              {draftNote ?? null}
              {draftNote && saveState !== "idle" ? " " : null}
              {saveState === "saving"
                ? "Saving your draft."
                : saveState === "saved"
                  ? "Draft saved. It is here on any phone or computer you sign in on."
                  : saveState === "device"
                    ? serverDrafts
                      ? "Your draft has not reached your account yet. It is kept on this phone and saves when you are back online."
                      : "Draft kept on this phone for now."
                    : null}
            </p>
            <button type="button" onClick={() => void startOver()} className="tap min-h-[44px] text-[13px] font-semibold text-teal-700">
              Start over
            </button>
          </div>
        )}

        {step === 1 && (
          <Card>
            <H2>What would you like to achieve?</H2>
            <div className="flex flex-col gap-2">
              {goals.map((g) => (
                <button
                  key={g.key}
                  type="button"
                  onClick={() => chooseGoal(g.key)}
                  aria-pressed={goal === g.key}
                  className={`tap flex min-h-[64px] items-center justify-between gap-3 rounded-[14px] border-[1.5px] px-4 py-3 text-left ${goal === g.key ? "border-teal-700 bg-teal-50" : "border-neutral-200 bg-white hover:border-teal-brand"}`}
                >
                  <span className="flex flex-col gap-0.5">
                    <span className="text-[15px] font-bold text-ink">{g.title}</span>
                    <span className="text-[13px] text-neutral-600">{g.line}</span>
                  </span>
                  <Icon name="chev" size={16} />
                </button>
              ))}
              {bringBack && (
                <Link href={bringBack.href} className="tap flex min-h-[64px] items-center justify-between gap-3 rounded-[14px] border-[1.5px] border-neutral-200 bg-white px-4 py-3 hover:border-teal-brand">
                  <span className="flex flex-col gap-0.5">
                    <span className="text-[15px] font-bold text-ink">Bring previous customers back</span>
                    <span className="text-[13px] text-neutral-600">{bringBack.line}</span>
                  </span>
                  <Icon name="chev" size={16} />
                </Link>
              )}
            </div>
          </Card>
        )}

        {step === 2 && goal && (
          <>
            <Card>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <H2>{goal === "walkins" ? "Which place?" : "What would you like to promote?"}</H2>
                {(goals.length > 1 || bringBack) && (
                  <button type="button" onClick={() => setStep(1)} className="tap min-h-[44px] text-[13px] font-semibold text-teal-700">
                    Goal: {goalTitle}. Change it
                  </button>
                )}
              </div>
              {goal === "walkins" ? (
                <div className="flex flex-wrap gap-1.5">
                  {places.map((p) => (
                    <Chip key={p.id} on={placeIds.includes(p.id)} onClick={() => setPlaceIds([p.id])}>
                      {placeIds.includes(p.id) && <Icon name="check" size={14} />}
                      {p.name}
                      {p.city ? `, ${p.city}` : ""}
                    </Chip>
                  ))}
                </div>
              ) : (
                <>
                  {forGoal.length > 8 && (
                    <label className="flex flex-col gap-1">
                      <span className="sr-only">Find what to promote</span>
                      <input
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder={goal === "bookings" ? "Which service?" : "Which product?"}
                        className="min-h-[44px] w-full rounded-control border-[1.5px] border-line-brand bg-white px-3 text-base text-ink placeholder:text-neutral-500 focus:border-teal focus:outline-none"
                      />
                    </label>
                  )}
                  <div role="radiogroup" aria-label="What to promote" className="flex flex-col overflow-hidden rounded-[14px] border border-neutral-100">
                    {matches.slice(0, SHOWN).map((l) => (
                      <button
                        key={l.id}
                        type="button"
                        role="radio"
                        aria-checked={listing?.id === l.id}
                        onClick={() => chooseListing(l.id)}
                        className={`tap flex min-h-[56px] items-center gap-3 border-t border-neutral-100 px-3 py-2 text-left first:border-t-0 ${listing?.id === l.id ? "bg-teal-50" : "bg-white hover:bg-neutral-50"}`}
                      >
                        <Thumb photo={l.photo} name={l.name} size={40} />
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="text-[14px] font-semibold text-ink">{l.name}</span>
                          <span className="text-xs text-neutral-600">{l.kind === "shop" ? "Everything on your Shop" : [l.price !== null ? formatGHS(l.price) : null, l.categoryLabel].filter(Boolean).join(" · ")}</span>
                        </span>
                        {listing?.id === l.id && <Icon name="check" size={16} />}
                      </button>
                    ))}
                    {matches.length === 0 && <p className="px-3 py-3 text-[13px] text-neutral-600">Nothing visible on Discover matches that.</p>}
                  </div>
                  {matches.length > SHOWN && <Hint>Showing {SHOWN} of {matches.length}. Type part of a name to find the rest.</Hint>}
                  <Hint>
                    Only what is visible on Discover can be promoted. Something missing? <Link href="/growth/visibility" className="font-semibold text-teal-700 underline">Check Visibility</Link>.
                  </Hint>
                </>
              )}
            </Card>

            {listing && (
              <Card>
                <H2>Who would you like to reach?</H2>
                <div className="flex flex-col gap-1 rounded-[14px] bg-teal-50 px-4 py-3">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-teal-800">Recommended audience</span>
                  <span className="text-[14.5px] font-semibold text-ink">
                    People searching Discover in {where}
                    {terms.length ? ` for ${terms.slice(0, 3).join(", ")}${terms.length > 3 ? ` and ${terms.length - 3} more` : ""}` : ""}.
                  </span>
                  <span className="text-[12.5px] leading-relaxed text-neutral-700">
                    Taken from {kind === "location" || kind === "shop" ? "your Shop" : listing.name} and {kind === "location" ? "the place you chose" : "where your places are"}. Discover does not know exactly where each customer is yet, so it shows to people searching in those cities, not by distance.
                  </span>
                </div>
                <button type="button" onClick={() => setCustomize((v) => !v)} aria-expanded={customize} className="tap min-h-[44px] self-start text-[13.5px] font-semibold text-teal-700">
                  {customize ? "Hide audience settings" : "Customize audience"}
                </button>
                {customize && (
                  <div className="flex flex-col gap-3">
                    {kind !== "location" && places.length > 1 && (
                      <>
                        <Label>Near which of your places</Label>
                        <div className="flex flex-wrap gap-1.5">
                          {places.map((p) => (
                            <Chip key={p.id} on={placeIds.includes(p.id)} onClick={() => togglePlace(p.id)}>
                              {placeIds.includes(p.id) && <Icon name="check" size={14} />}
                              {p.name}
                              {p.city ? `, ${p.city}` : ""}
                            </Chip>
                          ))}
                        </div>
                      </>
                    )}
                    <Label>What people search for</Label>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {terms.map((w) => (
                        <span key={w} className="inline-flex min-h-[40px] items-center gap-1 rounded-full bg-teal-50 pl-3 pr-1 text-[13px] font-semibold text-teal-800">
                          {w}
                          <button type="button" onClick={() => setInterests(terms.filter((x) => x !== w))} aria-label={`Remove ${w}`} className="tap flex h-9 w-9 items-center justify-center rounded-full">
                            <Icon name="close" size={13} />
                          </button>
                        </span>
                      ))}
                      {terms.length < 8 && (
                        <span className="flex items-center gap-1">
                          <input
                            value={word}
                            onChange={(e) => setWord(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                addWord();
                              }
                            }}
                            maxLength={30}
                            placeholder="What else do they search?"
                            aria-label="Another word people search for"
                            className="min-h-[44px] w-[190px] rounded-full border border-neutral-200 px-3 text-base text-ink placeholder:text-neutral-500 focus:border-teal focus:outline-none"
                          />
                          <button type="button" onClick={addWord} className="tap inline-flex min-h-[44px] items-center gap-1 rounded-full px-2 text-[13px] font-semibold text-teal-700">
                            <Icon name="plus" size={14} />
                            Add word
                          </button>
                        </span>
                      )}
                    </div>
                    <Hint>Use words a customer would type for this. Ascend checks them when it reviews the campaign. We never share anyone&rsquo;s personal data with you.</Hint>
                  </div>
                )}
              </Card>
            )}
          </>
        )}

        {step === 3 && (
          <Card>
            <H2>How much would you like to spend?</H2>
            <Label>A day, at most</Label>
            <div className="flex flex-wrap gap-1.5">
              {BUDGETS.map((b) => (
                <Chip key={b} on={daily === b} onClick={() => setDaily(b)}>
                  {formatGHS(b)}
                </Chip>
              ))}
            </div>
            <Label>For how long</Label>
            <div className="flex flex-wrap gap-1.5">
              {LENGTHS.map((d) => (
                <Chip key={d} on={days === d} onClick={() => setDays(d)}>
                  {d} days
                </Chip>
              ))}
            </div>
            <div className="flex flex-col gap-1 border-t border-neutral-100 pt-3">
              <span className="text-[13px] text-neutral-600">Maximum campaign budget</span>
              <span className="num font-heading text-[34px] font-extrabold leading-none text-ink-heading">{formatGHS(most)}</span>
              <span className="text-[13px] text-neutral-700">
                {formatGHS(daily)} a day for {days} days
              </span>
            </div>
            <p className="text-[13px] leading-relaxed text-neutral-700">
              You pay {formatGHS(COST_PER_CLICK)} each time someone clicks your listing. Being shown is free. It never spends more than {formatGHS(daily)} in a day or {formatGHS(most)} in all, and it can spend less.
            </p>
            <Funding available={available} most={most} short={short} fits={fits} onFit={(d, n) => { setDaily(d); setDays(n); }} />
          </Card>
        )}

        {step === 4 && listing && (
          <Card>
            <H2>Review your campaign</H2>
            <div className="flex flex-col gap-1.5">
              <Row k="Goal" v={goalTitle ?? ""} />
              <Row k="Promoting" v={kind === "location" ? `${chosenPlaces[0]?.name ?? "Your place"}, through your Shop listing` : listing.name} />
              <Row k="Who sees it" v={`People searching in ${where}`} />
              {terms.length > 0 && <Row k="Search words" v={terms.join(", ")} />}
              <Row k="Where" v="Ascend Discover, marked Sponsored" />
              <Row k="When" v={`${days} days from the day Ascend approves it`} />
              <Row k="How you pay" v={`${formatGHS(COST_PER_CLICK)} a click, up to ${formatGHS(daily)} a day`} />
              <Row k="Maximum campaign budget" v={formatGHS(most)} strong />
              <Row k="Paid from" v={`Ascend Balance, ${formatGHS(available)} available`} />
              <Row k="Likely reach" v={estimate === undefined ? "Working out the range..." : estimate ? `${estimate.reach_low.toLocaleString("en-GH")} to ${estimate.reach_high.toLocaleString("en-GH")} impressions` : "Not enough history to estimate yet"} />
            </div>
            <Hint>
              {estimate
                ? `A range from ${estimate.campaigns} similar campaigns in the last 60 days, not a promise.`
                : "Ascend shows a range once there have been enough similar campaigns to base one on."}{" "}
              You can pause it at any time. What it does not spend stays in your Balance.
            </Hint>
            <p className="rounded-control bg-neutral-50 px-3 py-2.5 text-[13px] font-semibold text-ink">Your campaign will not exceed the approved budget. Sales are not guaranteed.</p>
            {short > 0 && <Funding available={available} most={most} short={short} fits={fits} onFit={(d, n) => { setDaily(d); setDays(n); }} />}
            {error && (
              <p role="alert" className="rounded-control bg-danger-tint px-3 py-2 text-[13px] font-semibold text-danger-ink">
                {error}
              </p>
            )}
          </Card>
        )}

        <div className="flex flex-wrap items-center gap-2">
          {step > 1 && !(step === 2 && only && !first) && (
            <button type="button" onClick={() => setStep(step - 1)} className={secondaryAction}>
              Back
            </button>
          )}
          {step === 2 && (
            <button type="button" disabled={!listing || placeIds.length === 0} onClick={() => setStep(3)} className={`${primaryAction} disabled:opacity-60`}>
              Set the budget
            </button>
          )}
          {step === 3 && (
            <button type="button" disabled={short > 0} onClick={() => setStep(4)} className={`${primaryAction} disabled:opacity-60`}>
              Review the campaign
            </button>
          )}
          {step === 4 && (
            <button type="button" onClick={submit} disabled={busy || !listing || short > 0} className={`${primaryAction} disabled:opacity-60`}>
              {busy ? "Sending it to Ascend for review..." : "Submit for review"}
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-3.5 lg:sticky lg:top-[88px]">
        <Card>
          <Label>How customers see it on Discover</Label>
          {listing ? (
            <div className="flex gap-3 rounded-[14px] border border-neutral-100 p-3">
              <Thumb photo={kind === "shop" || kind === "location" ? null : listing.photo} name={kind === "shop" || kind === "location" ? businessName : listing.name} size={64} />
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="self-start rounded-full bg-neutral-100 px-2 py-0.5 text-[11px] font-bold text-neutral-700">Sponsored</span>
                <span className="text-[14px] font-bold text-ink">{kind === "shop" || kind === "location" ? businessName : listing.name}</span>
                <span className="flex flex-wrap items-center gap-x-1.5 text-xs text-neutral-600">
                  {businessName}
                  {verified && <span className="font-semibold text-teal-800">· Verified</span>}
                </span>
                <span className="text-xs text-neutral-600">
                  {[kind === "product" || kind === "service" ? (listing.price != null ? formatGHS(listing.price) : null) : null, kind === "location" ? chosenPlaces[0]?.city : cities[0]].filter(Boolean).join(" · ")}
                </span>
              </span>
            </div>
          ) : (
            <p className="rounded-[14px] border border-dashed border-neutral-200 px-3 py-6 text-center text-[13px] text-neutral-600">Your listing shows here once you choose it.</p>
          )}
          <Hint>{verified ? "Your Verified badge comes from your checks, not from this campaign. " : ""}The Sponsored label is always shown.</Hint>
        </Card>
        {step >= 3 && (
          <Card>
            <Row k="Maximum campaign budget" v={formatGHS(most)} strong />
            <Row k="Available to spend" v={formatGHS(available)} />
          </Card>
        )}
      </div>
    </div>
  );
}

function Funding({
  available,
  most,
  short,
  fits,
  onFit,
}: {
  available: number;
  most: number;
  short: number;
  fits: { d: number; n: number; total: number } | undefined;
  onFit: (daily: number, days: number) => void;
}) {
  if (short <= 0)
    return (
      <p className="flex items-start gap-2 rounded-control bg-success-tint px-3 py-2.5 text-[13px] font-semibold text-success-ink">
        <Icon name="check" size={16} />
        <span>
          Your available Balance of {formatGHS(available)} covers this {formatGHS(most)} budget.
        </span>
      </p>
    );
  return (
    <div className="flex flex-col gap-2 rounded-control bg-gold-100 px-3 py-3">
      <p className="text-[13px] font-semibold text-gold-700">
        Your available Balance is {formatGHS(available)}, so you are {formatGHS(short)} short of this budget. A campaign needs its whole budget available before it is submitted.
      </p>
      <div className="flex flex-wrap gap-2">
        <Link href="/billing/get/top-up" className={`${secondaryAction} min-h-[44px]`}>
          Top up {formatGHS(Math.ceil(short))} or more
        </Link>
        {fits && (
          <button type="button" onClick={() => onFit(fits.d, fits.n)} className={`${secondaryAction} min-h-[44px]`}>
            Use {formatGHS(fits.d)} a day for {fits.n} days ({formatGHS(fits.total)})
          </button>
        )}
      </div>
      <p className="text-xs text-gold-700">This campaign is kept here while you top up.</p>
    </div>
  );
}

function Thumb({ photo, name, size }: { photo: string | null; name: string; size: number }) {
  return (
    <span className="flex flex-none items-center justify-center overflow-hidden rounded-[12px] bg-teal-50 font-heading text-lg font-extrabold text-teal-800" style={{ width: size, height: size }}>
      {photo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={photo} alt="" width={size} height={size} loading="lazy" className="h-full w-full object-cover" />
      ) : (
        name.slice(0, 1)
      )}
    </span>
  );
}
function Card({ children }: { children: React.ReactNode }) {
  return <section className="flex flex-col gap-3 rounded-panel border border-line-brand bg-white p-4 sm:p-[18px]">{children}</section>;
}
function H2({ children }: { children: React.ReactNode }) {
  return <h2 className="font-heading text-[17px] font-bold text-ink-heading">{children}</h2>;
}
function Label({ children }: { children: React.ReactNode }) {
  return <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-600">{children}</span>;
}
function Hint({ children }: { children: React.ReactNode }) {
  return <span className="text-xs leading-relaxed text-neutral-600">{children}</span>;
}
function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={`tap inline-flex min-h-[44px] items-center gap-1.5 rounded-full border-[1.5px] px-3.5 text-[13px] font-semibold ${
        on ? "border-teal-700 bg-teal-50 text-teal-800" : "border-neutral-200 bg-white text-neutral-700 hover:border-teal-brand"
      }`}
    >
      {children}
    </button>
  );
}
function Row({ k, v, strong }: { k: string; v: string; strong?: boolean }) {
  return (
    <span className="flex justify-between gap-3 text-[13.5px]">
      <span className="text-neutral-600">{k}</span>
      <span className={`num text-right ${strong ? "font-extrabold text-ink" : "font-semibold text-ink"}`}>{v}</span>
    </span>
  );
}
