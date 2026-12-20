import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState } from "@/components/shell/Page";
import { Icon } from "@/components/shell/icons";
import { BalanceCard } from "@/components/commercial/Kit";
import { QuoteSheet } from "@/components/commercial/QuoteSheet";
import { CancelOrder, PayOnline } from "@/components/billing/BillingActions";
import { MappingEditor, RemoveJob } from "@/components/setup/BulkSetup";
import { ImportRunner } from "@/components/setup/BulkReview";
import { MODULES, productsTabs } from "@/lib/nav/modules";
import { currentWorkspace, earns } from "@/lib/nav/workspace";
import { checkPageAccess } from "@/lib/authority/page";
import { resolveAuthority } from "@/lib/authority/context";
import { activeMembership } from "@/lib/auth/active-business";
import { bankDetails, ghs, loadBilling } from "@/lib/billing/load";
import { openQuote, type QuoteResult } from "@/lib/billing/quote";
import { confirmOnlinePayment, onlinePaymentsReady } from "@/lib/billing/pay-online";
import { BULK_LABEL, PACKS, recommendPack } from "@/lib/setup/bulk";
import { loadJob, loadOutcome, loadSetupAccess, type JobOutcome } from "@/lib/setup/load";

export const dynamic = "force-dynamic";

// A product list's assessment (spec v1.0, section 7.2 to 7.4; first built
// as the Bulk Setup job, round 8, R4). Coverage the business already owns
// comes first; a price shows only for a real shortfall, as one recommended
// pack with the others a tap away. The free way is adding products one at
// a time by hand; there is no free import of a spreadsheet (20 Dec 2026).
//
// The free analysis (round 8, R4), from the December
// design (Ascend Products and Setup, screen 22). What the file holds,
// counted; how its columns map, saved for next time; the capacity it needs
// and the pack that covers it, with a held quote. Prices are never guessed,
// duplicates never use capacity, and nothing is created here. Then (R5,
// screen 24) the import running batch by batch, and its report.

const card = "flex flex-col gap-3 rounded-[16px] border border-line-brand bg-white px-5 py-[18px]";
const n = (v: number) => v.toLocaleString("en-GB");
const s = (v: number, one: string, many = `${one}s`) => `${n(v)} ${v === 1 ? one : many}`;

export default async function SetupJobPage({ params, searchParams }: { params: { id: string }; searchParams: { pack?: string; paid?: string } }) {
  await checkPageAccess("/products/setup");
  const workspace = await currentWorkspace().catch(() => null);
  if (!workspace) redirect("/signin");
  const ctx = await resolveAuthority(workspace.personId, workspace.businessId).catch(() => null);
  if (!ctx || !ctx.permissions.has("catalogue.manage")) {
    return (
      <ModulePage identity={MODULES.products} title="Your product list">
        <EmptyState title="Product lists are for whoever manages your products." detail="Ask the owner if you need to see it." />
      </ModulePage>
    );
  }
  const job = await loadJob(workspace.businessId, params.id);
  if (!job || job.status === "cancelled") notFound();
  const a = job.analysis;

  const online = onlinePaymentsReady();
  let came: Awaited<ReturnType<typeof confirmOnlinePayment>> | null = null;
  if (online && searchParams.paid) came = await confirmOnlinePayment(searchParams.paid);

  const [access, billing, outcome] = await Promise.all([
    loadSetupAccess(workspace.businessId),
    loadBilling(workspace.businessId),
    job.status === "importing" || job.status === "done" ? loadOutcome(workspace.businessId, job.id) : Promise.resolve(null),
  ]);
  const needed = job.capacityNeeded;
  const covered = needed <= access.bulkLeft;
  const rec = recommendPack(needed, access.bulkLeft);
  const tooBig = !covered && rec === null;
  const choices = access.packs.filter((p) => p.price !== null && p.units >= needed - access.bulkLeft);
  const chosen = choices.find((p) => p.sku === searchParams.pack) ?? choices.find((p) => p.sku === rec?.sku) ?? null;
  const waiting = billing.orders.find((o) => o.status === "waiting" && o.sku !== null && PACKS.some((p) => p.sku === o.sku));
  const canBuy = ctx.permissions.has("business.settings");
  const open = job.status === "analysed";
  const returnPath = `/products/setup/${job.id}`;

  let quoted: QuoteResult | null = null;
  if (open && access.ready && !covered && chosen && !waiting && canBuy) {
    const m = await activeMembership<{ id: string; business_id: string }>(workspace.personId, "id, business_id");
    quoted = m && m.business_id === workspace.businessId ? await openQuote(workspace.businessId, m.id, chosen.sku) : null;
  }
  const quote = quoted && quoted.ok ? quoted.quote : null;
  const bank = bankDetails();
  const placeName = job.locationId ? workspace.places.find((p) => p.id === job.locationId)?.name ?? null : null;
  const unused = job.headers.map((h, i) => [h, i] as const).filter(([, i]) => !Object.values(job.mapping).includes(i)).map(([h, i]) => h || `Column ${i + 1}`);
  const brought = new Date(job.createdAt);
  const broughtLabel = `${brought.toLocaleDateString("en-GB", { timeZone: "Africa/Accra", day: "numeric", month: "short" })}, ${brought.toLocaleTimeString("en-GB", { timeZone: "Africa/Accra", hour: "2-digit", minute: "2-digit" })}`;

  return (
    <ModulePage identity={MODULES.products} title="Your product list" tabs={productsTabs("history", true)}>
      <div className="flex flex-col gap-4">
        <section className="flex flex-col gap-2 rounded-[16px] border border-neutral-200 bg-white px-5 py-4 sm:flex-row sm:items-center sm:gap-4">
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <strong className="truncate text-[15px] text-ink">{job.fileName ?? "Your file"}</strong>
            <span className="text-[12.5px] text-neutral-600">
              {job.reference} · {job.fileBytes > 0 ? `${Math.max(1, Math.round(job.fileBytes / 1024))} KB · ` : ""}brought in {broughtLabel}
              {placeName ? ` · stock at ${placeName}` : ""}
            </span>
          </span>
          <span className={`self-start rounded-full px-2.5 py-0.5 text-[12px] font-bold sm:self-auto ${job.status === "importing" ? "bg-info-light text-info-ink" : "bg-success-tint text-success-ink"}`}>
            {job.status === "done" ? "Imported" : job.status === "importing" ? "Importing" : "Assessment complete"}
          </span>
        </section>

        {came && came !== "paid" && (
          <p role="status" className="rounded-[12px] bg-gold-100 px-3.5 py-2.5 text-[13.5px] text-gold-700">
            {came === "failed" ? "That payment did not go through. Nothing was charged. Try again, or pay by transfer." : "If you approved it on your phone, your capacity is ready as soon as Paystack confirms. Refresh in a minute."}
          </p>
        )}

        {job.status === "importing" && outcome ? (
          <ImportRunner businessId={workspace.businessId} jobId={job.id} total={outcome.batches.total} done={outcome.batches.done} />
        ) : job.status === "done" && outcome ? (
          <ImportReport
            reference={job.reference}
            jobId={job.id}
            o={outcome}
            capacityLeft={access.bulkLeft}
            capacityUntil={access.bulkUntil}
            placeName={placeName}
            counter={earns(workspace.capabilities, "/devices") && ctx.permissions.has("staff.manage")}
          />
        ) : job.status !== "analysed" ? (
          <EmptyState title="We could not read this import just now." detail="Refresh in a moment." />
        ) : !a ? (
          <EmptyState title="We could not read the count for this file." detail="Remove it and drop the file again." />
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {(
                [
                  ["Products found", n(a.products), `In ${s(a.columns, "column")}${a.noName > 0 ? `, ${n(a.noName)} rows with no name` : ""}`, false],
                  ["Categories found", n(a.categories), a.topCategory ? `${a.topCategory} is the largest` : "No category column", false],
                  ["Possible duplicates", n(a.duplicates), a.duplicates === 0 ? "None found" : [a.duplicateBy.barcode && "same barcode", a.duplicateBy.sku && "same SKU", a.duplicateBy.name && "same name"].filter(Boolean).join(", ") + " twice", a.duplicates > 0],
                  ["Missing selling prices", n(a.missingPrices), a.missingPrices > 0 ? "You set these, we never guess" : "Every product has a price", a.missingPrices > 0],
                ] as Array<[string, string, string, boolean]>
              ).map(([k, v, sub, warn]) => (
                <div key={k} className="flex flex-col gap-1 rounded-[16px] border border-line-brand bg-white px-4 py-3">
                  <span className="text-[12.5px] text-neutral-600">{k}</span>
                  <span className="num font-heading text-[24px] font-bold leading-tight text-ink-heading">{v}</span>
                  <span className={`text-[12px] ${warn ? "text-gold-700" : "text-neutral-600"}`}>{sub}</span>
                </div>
              ))}
            </div>
            {(a.alreadyHere > 0 || a.problems > 0 || a.packsNeeded > 0) && (
              <ul className="flex flex-col gap-1 rounded-[12px] bg-neutral-50 px-4 py-3 text-[13px] text-neutral-700">
                {a.alreadyHere > 0 && <li>{s(a.alreadyHere, "product is", "products are")} already in your catalogue by SKU, barcode or name. They are left as they are and never use capacity.</li>}
                {a.problems > 0 && <li>{s(a.problems, "row has", "rows have")} a number we cannot read or a cell that starts like a formula. You can fix them at review; they never use capacity.</li>}
                {a.packsNeeded > 0 && <li>{s(a.packsNeeded, "carton needs", "cartons need")} a pack size before it can be sold by the piece.</li>}
              </ul>
            )}

            {open && a.alreadyHere > 0 && job.mapping.cost !== undefined && (
              <section className="flex flex-col gap-2 rounded-[16px] border border-line-brand bg-white px-5 py-4 sm:flex-row sm:items-center sm:gap-4">
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <strong className="text-[14.5px] text-ink">A price list from your supplier?</strong>
                  <span className="text-[13px] text-neutral-700">{s(a.alreadyHere, "product in this file is", "products in this file are")} already yours. See which costs changed and choose what happens to your selling prices.</span>
                </span>
                <Link href={`/products/setup/${job.id}/update`} className="tap inline-flex min-h-[44px] items-center justify-center rounded-control border-[1.5px] border-neutral-200 bg-white px-4 text-[13.5px] font-bold text-teal-700 hover:border-teal-brand">
                  Update my costs from this file
                </Link>
              </section>
            )}

            <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_400px]">
              <div className="flex min-w-0 flex-col gap-4">
                <section className={card} aria-labelledby="columns">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 id="columns" className="font-heading text-[16px] font-bold text-ink-heading">How your columns map</h3>
                    <span className="text-[12.5px] text-neutral-600">Saved for the next file with the same columns</span>
                  </div>
                  {a.fields.length === 0 ? (
                    <p className="text-[13.5px] text-gold-700">We could not tell which column holds the product name. Choose it below.</p>
                  ) : (
                    <ul className="flex flex-col divide-y divide-neutral-100">
                      {a.fields.map((f) => (
                        <li key={f.field} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 py-2.5 text-[13.5px] sm:grid-cols-[minmax(0,1fr)_16px_minmax(0,1fr)_minmax(0,1.4fr)]">
                          <span className="justify-self-start truncate rounded-[7px] bg-neutral-100 px-2 py-0.5 text-[12.5px] font-semibold text-neutral-700">{f.column || "Unnamed column"}</span>
                          <span aria-hidden className="hidden text-neutral-500 sm:inline">→</span>
                          <strong className="text-ink">{BULK_LABEL[f.field]}</strong>
                          <span className={`col-span-2 text-[12.5px] sm:col-span-1 ${f.warn ? "text-gold-700" : "text-success-ink"}`}>{f.note}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {unused.length > 0 && <p className="text-[12.5px] text-neutral-600">Not used: {unused.join(", ")}.</p>}
                  <MappingEditor businessId={workspace.businessId} jobId={job.id} headers={job.headers} mapping={job.mapping} open={open} />
                </section>

                <section className={card} aria-labelledby="does">
                  <h3 id="does" className="font-heading text-[16px] font-bold text-ink-heading">What Ascend does when it prepares your list</h3>
                  <ul className="grid grid-cols-1 gap-2 text-[13.5px] text-ink sm:grid-cols-2">
                    {[
                      "Maps every column and saves the mapping",
                      "Groups duplicates for you to keep or merge",
                      a.categories > 0 ? `Organises your ${s(a.categories, "category", "categories")}` : "Keeps your categories as you name them",
                      "Records opening stock as a dated movement",
                      "Imports safely in batches, picks up if cut off",
                      "Gives you a report that matches what went in",
                    ].map((t) => (
                      <li key={t} className="flex items-start gap-2">
                        <span className="text-teal-700"><Icon name="check" size={16} /></span>
                        {t}
                      </li>
                    ))}
                  </ul>
                  <p className="text-[12.5px] text-neutral-600">No AI is used for a clean spreadsheet. Your catalogue then works in the Counter, Mobile POS, Shop and Discover without paying again.</p>
                </section>
              </div>

              <div className="flex flex-col gap-4">
                <section className={card} aria-labelledby="capacity">
                  {covered ? (
                    <>
                      <span className="text-[11px] font-bold uppercase tracking-eyebrow text-teal-800">{needed === 0 ? "Nothing to prepare" : "Already covered"}</span>
                      <h3 id="capacity" className="font-heading text-[18px] font-bold leading-snug text-ink-heading">
                        {needed === 0 ? "Nothing in this file needs preparing." : access.fromPackage ? "Your package covers this setup." : "Your available capacity covers this."}
                      </h3>
                      {needed === 0 ? (
                        <p className="text-[13.5px] text-neutral-700">Every row is a duplicate, already in your catalogue, or has a problem to fix.</p>
                      ) : (
                        <dl className="flex flex-col divide-y divide-neutral-100 text-[13.5px]">
                          {(
                            [
                              ["Available capacity", n(access.bulkLeft)],
                              ["Estimated use", n(needed)],
                              ["Additional payment", ghs(0)],
                            ] as Array<[string, string]>
                          ).map(([k, v]) => (
                            <div key={k} className="flex items-center justify-between gap-3 py-2">
                              <dt>{k}</dt>
                              <dd className="num font-bold text-ink">{v}</dd>
                            </div>
                          ))}
                        </dl>
                      )}
                      {access.fromPackage && needed > 0 && <p className="text-[12.5px] text-neutral-600">Included in your {access.fromPackage}. Only products you accept use it.</p>}
                    </>
                  ) : (
                    <>
                      <span className="text-[11px] font-bold uppercase tracking-eyebrow text-neutral-500">Optional</span>
                      <h3 id="capacity" className="font-heading text-[18px] font-bold leading-snug text-ink-heading">
                        {access.bulkLeft > 0
                          ? `You already have ${s(access.bulkLeft, "product", "products")} covered. You need ${n(needed - access.bulkLeft)} more.`
                          : "Let Ascend prepare your product list."}
                      </h3>
                      <p className="text-[13.5px] text-neutral-700">
                        {access.bulkLeft > 0
                          ? "Ascend uses what you have first. Only products you accept use capacity; duplicates, products already here and rows with problems never do."
                          : "Ascend maps your columns, groups duplicates, flags missing prices and reconciles stock before anything goes live. Only products you accept use capacity."}
                      </p>
                    </>
                  )}
                  {open && covered && job.mapping.name !== undefined && (needed > 0 || a.missingPrices > 0) ? (
                    <Link href={`/products/setup/${job.id}/review`} className="tap inline-flex min-h-[48px] items-center justify-center gap-2 rounded-control bg-teal-700 px-5 text-[14.5px] font-bold text-white hover:bg-teal-800">
                      Prepare my products
                    </Link>
                  ) : null}
                  {covered ? null : tooBig ? (
                    <div className="flex flex-col gap-2 rounded-[12px] bg-gold-100 px-3.5 py-3 text-[13px] text-gold-700">
                      <span>This file needs more than 5,000. Larger catalogues are by quote, or split the file in two.</span>
                      {canBuy && (
                        <Link href="/products/add/help?from=T02" className="tap inline-flex min-h-[44px] items-center self-start font-bold text-teal-700">
                          Ask Ascend for a quote
                        </Link>
                      )}
                    </div>
                  ) : !access.ready ? (
                    <p className="text-[13.5px] text-neutral-700">Ascend&apos;s preparation switches on after this week&apos;s update.</p>
                  ) : chosen ? (
                    <div className="flex flex-col gap-2">
                      <div className="flex items-center gap-3 rounded-[14px] border-[1.5px] border-teal-700 bg-teal-50 px-3.5 py-3">
                        <span className="flex flex-1 flex-col">
                          <span className="text-[11.5px] font-bold text-teal-800">{chosen.sku === rec?.sku ? "Recommended" : "Your choice"}</span>
                          <strong className="text-[14px] text-ink">{n(chosen.units)} products</strong>
                          <span className="text-[12px] text-neutral-600">{n(chosen.units - (needed - access.bulkLeft))} left over after this file, kept for your next list</span>
                        </span>
                        <strong className="num font-heading text-[20px] text-ink-heading">{ghs(chosen.price as number)}</strong>
                      </div>
                      {choices.length > 1 && (
                        <details className="group">
                          <summary className="tap inline-flex min-h-[44px] cursor-pointer list-none items-center text-[13px] font-bold text-teal-700 hover:text-teal-800">
                            See other pack sizes
                          </summary>
                          <div className="flex flex-col gap-2" role="list">
                            {choices
                              .filter((p) => p.sku !== chosen.sku)
                              .map((p) => (
                                <Link
                                  key={p.sku}
                                  role="listitem"
                                  href={`?pack=${p.sku}`}
                                  scroll={false}
                                  className="tap flex min-h-[52px] items-center gap-3 rounded-[14px] border-[1.5px] border-neutral-200 bg-white px-3.5 py-2 hover:border-teal-brand"
                                >
                                  <span className="flex flex-1 flex-col">
                                    <strong className="text-[13.5px] text-ink">{n(p.units)} products</strong>
                                    <span className="text-[12px] text-neutral-600">{n(p.units - (needed - access.bulkLeft))} left over after this file</span>
                                  </span>
                                  {p.sku === rec?.sku && <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[11.5px] font-bold text-teal-800">Recommended</span>}
                                  <strong className="num text-[13.5px] text-ink">{ghs(p.price as number)}</strong>
                                </Link>
                              ))}
                          </div>
                        </details>
                      )}
                    </div>
                  ) : null}
                  {/* No free import of a spreadsheet (20 December 2026). The
                      quote below names the free way: one at a time by hand. */}
                </section>

                {!covered && !tooBig && access.ready && open && (
                  waiting ? (
                    <section className={card}>
                      <h3 className="font-heading text-[16px] font-bold text-ink-heading">Waiting for your payment</h3>
                      {online && waiting.onlineStatus !== "needs_a_person" && (
                        <PayOnline businessId={workspace.businessId} orderId={waiting.id} returnPath={returnPath} label={`Pay ${ghs(waiting.amount)} by MoMo or card`} />
                      )}
                      <div>
                        <span className="text-[11px] font-bold uppercase tracking-eyebrow text-neutral-500">Your reference</span>
                        <p className="num font-mono text-[22px] font-bold text-ink-heading">{waiting.reference}</p>
                      </div>
                      <p className="text-[13.5px] text-ink">
                        Pay <strong>{ghs(waiting.amount)}</strong> to Ascend with <strong>{waiting.reference}</strong> as the reference. Your capacity is ready as soon as Ascend records the money.
                      </p>
                      {bank && <p className="whitespace-pre-line rounded-[12px] bg-neutral-50 px-3 py-2 text-[13px] text-ink">{bank}</p>}
                      <CancelOrder businessId={workspace.businessId} orderId={waiting.id} />
                    </section>
                  ) : !canBuy ? (
                    <section className={card}>
                      <h3 className="font-heading text-[16px] font-bold text-ink-heading">Ask the owner to get capacity</h3>
                      <p className="text-[13.5px] text-neutral-700">The count, the columns and the file are kept here for them.</p>
                    </section>
                  ) : quote && chosen ? (
                    <>
                      <QuoteSheet
                        businessId={workspace.businessId}
                        quote={{
                          id: quote.id,
                          reference: quote.reference,
                          title: "Product preparation quote",
                          lines: [{ label: `Ascend prepares up to ${n(chosen.units)} products`, amount: quote.amount, detail: "Capacity for 90 days" }],
                          amount: quote.amount,
                          heldUntil: quote.heldUntil,
                          terms: quote.terms,
                          freeAlternative: quote.freeAlternative,
                          freeAlternativeHref: quote.freeAlternativeHref,
                        }}
                        ownAvailable={billing.balance.ownAvailable}
                        sponsored={billing.balance.sponsored}
                        online={online}
                        returnPath={returnPath}
                      />
                      <BalanceCard
                        b={{ available: billing.balance.available, own: billing.balance.own, sponsored: billing.balance.sponsored, reserved: billing.balance.reserved, sponsorUntil: billing.balance.sponsor?.until ?? null }}
                        compact
                      />
                    </>
                  ) : (
                    <section className={card}>
                      <h3 className="font-heading text-[16px] font-bold text-ink-heading">We could not hold a price just now</h3>
                      <p className="text-[13.5px] text-neutral-700">Refresh in a moment. Your count is kept.</p>
                    </section>
                  )
                )}

                {open && <RemoveJob businessId={workspace.businessId} jobId={job.id} />}
              </div>
            </div>
          </>
        )}

      </div>
    </ModulePage>
  );
}

// The import report (screen 24): what came in, what was left out and why,
// the stock it recorded against the file, and where the products now are.
function ImportReport({ reference, jobId, o, capacityLeft, capacityUntil, placeName, counter }: { reference: string; jobId: string; o: JobOutcome; capacityLeft: number; capacityUntil: string | null; placeName: string | null; counter: boolean }) {
  const r = o.report;
  const sm = o.summary;
  const accepted = r.accepted ?? 0;
  const failed = r.failed ?? 0;
  const fileUnits = sm.stockUnits ?? 0;
  const diff = Math.round((fileUnits - o.stockRecorded) * 1000) / 1000;
  const day = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-GB", { timeZone: "Africa/Accra", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "");
  const until = capacityUntil ? new Date(capacityUntil).toLocaleDateString("en-GB", { timeZone: "Africa/Accra", day: "numeric", month: "short" }) : null;
  const left = [
    ...(sm.heldRows ?? []).map((x) => ({ ...x, kind: "Price it by hand" })),
    ...(r.failed_rows ?? []).map((x) => ({ line: Number(x.line), name: x.name, why: x.why, kind: "Failed" })),
  ];
  return (
    <>
      <section className="flex flex-col gap-3 rounded-[16px] border border-line-brand bg-teal-50 px-5 py-4 sm:flex-row sm:items-center sm:gap-4">
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <strong className="font-heading text-[18px] text-ink-heading">
            Imported in {s(r.batches ?? o.batches.total, "batch", "batches")}
          </strong>
          <span className="text-[13px] text-neutral-700">{reference} · finished {day(o.doneAt)}. This report matches what went in, line by line.</span>
        </span>
        <a href={`/api/setup/report?id=${jobId}`} className="tap inline-flex min-h-[44px] items-center justify-center gap-2 rounded-control border-[1.5px] border-neutral-200 bg-white px-4 text-[13.5px] font-bold text-teal-700 hover:border-teal-brand">
          <Icon name="download" size={16} />
          Export the report, free
        </a>
      </section>

      {/* Picture Sync (20 December 2026): the photos come next, once. */}
      {accepted > 0 && (
        <section className="flex flex-col gap-2 rounded-[16px] border border-line-brand bg-white px-5 py-4 sm:flex-row sm:items-center sm:gap-4">
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <strong className="font-heading text-[16px] text-ink-heading">Now add their photos</strong>
            <span className="text-[13px] text-neutral-700">Bring all the pictures at once, named any way. Ascend finds which product each one is, and you check every pair.</span>
          </span>
          <Link href="/products/photos" className="tap inline-flex min-h-[48px] items-center justify-center rounded-control bg-teal-700 px-5 text-[14px] font-bold text-white hover:bg-teal-800">
            Add the photos for these products
          </Link>
        </section>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {(
          [
            ["Accepted and live", n(accepted), "In your catalogue now", false],
            ["Skipped duplicates", n(sm.duplicates ?? 0), "Not charged", false],
            ["Failed", n(failed), failed > 0 ? "Never charged, listed below" : "None", failed > 0],
            ["Capacity left", n(capacityLeft), until ? `Usable until ${until}` : "Usable for 90 days from purchase", false],
          ] as Array<[string, string, string, boolean]>
        ).map(([k, v, sub, warn]) => (
          <div key={k} className="flex flex-col gap-1 rounded-[16px] border border-line-brand bg-white px-4 py-3">
            <span className="text-[12.5px] text-neutral-600">{k}</span>
            <span className="num font-heading text-[24px] font-bold leading-tight text-ink-heading">{v}</span>
            <span className={`text-[12px] ${warn ? "text-gold-700" : "text-neutral-600"}`}>{sub}</span>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_400px]">
        <div className="flex min-w-0 flex-col gap-4">
          {fileUnits > 0 || o.stockRecorded > 0 ? (
            <section className={card} aria-labelledby="recon">
              <h3 id="recon" className="font-heading text-[16px] font-bold text-ink-heading">Stock reconciliation</h3>
              <dl className="flex flex-col divide-y divide-neutral-100 text-[13.5px]">
                {(
                  [
                    ["Units approved from your file", n(fileUnits)],
                    ["Opening stock recorded", n(o.stockRecorded)],
                    ["Difference", n(diff)],
                  ] as Array<[string, string]>
                ).map(([k, v]) => (
                  <div key={k} className="flex items-center justify-between gap-3 py-2">
                    <dt>{k}</dt>
                    <dd className={`num font-bold ${k === "Difference" && diff !== 0 ? "text-gold-700" : "text-ink"}`}>{v}</dd>
                  </div>
                ))}
              </dl>
              <p className="text-[12.5px] text-neutral-600">
                Recorded as an opening stock movement dated {day(o.cutoffAt)}{placeName ? ` at ${placeName}` : ""}.
                {diff !== 0 ? " The difference is the stock on rows that failed." : " Every unit is accounted for."}
              </p>
            </section>
          ) : null}

          {left.length > 0 && (
            <section className={card} aria-labelledby="left">
              <h3 id="left" className="font-heading text-[16px] font-bold text-ink-heading">Still needs you</h3>
              <ul className="flex flex-col divide-y divide-neutral-100">
                {left.slice(0, 30).map((x) => (
                  <li key={`${x.kind}${x.line}`} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 py-2 text-[13.5px]">
                    <span className="min-w-0">
                      <strong className="text-ink">{x.name}</strong>
                      <span className="text-neutral-600"> · line {x.line} · {x.why}</span>
                    </span>
                    <span className={`rounded-full px-2 py-0.5 text-[12px] font-bold ${x.kind === "Failed" ? "bg-gold-100 text-gold-700" : "bg-neutral-100 text-neutral-700"}`}>{x.kind}</span>
                  </li>
                ))}
              </ul>
              {left.length > 30 && <p className="text-[12.5px] text-neutral-600">And {n(left.length - 30)} more in the export.</p>}
              <Link href="/products" className="tap inline-flex min-h-[44px] items-center self-start text-[13.5px] font-bold text-teal-700 hover:text-teal-800">Add them on Products</Link>
            </section>
          )}

          {((sm.already ?? 0) > 0 || (sm.problems ?? 0) > 0 || (sm.noName ?? 0) > 0) && (
            <ul className="flex flex-col gap-1 rounded-[12px] bg-neutral-50 px-4 py-3 text-[13px] text-neutral-700">
              {(sm.already ?? 0) > 0 && <li>{s(sm.already ?? 0, "product was", "products were")} already in your catalogue and left as they were.</li>}
              {(sm.problems ?? 0) > 0 && <li>{s(sm.problems ?? 0, "row was", "rows were")} left out for a number we could not read. The export says which.</li>}
              {(sm.noName ?? 0) > 0 && <li>{s(sm.noName ?? 0, "row had", "rows had")} no name.</li>}
            </ul>
          )}
        </div>

        <div className="flex flex-col gap-4">
          <section className={card} aria-labelledby="where">
            <h3 id="where" className="font-heading text-[16px] font-bold text-ink-heading">Where your products are</h3>
            <p className="flex justify-between gap-3 text-[13px]"><span>Counter and Mobile POS</span><span className="rounded-full bg-success-tint px-2 py-0.5 text-[12px] font-bold text-success-ink">Live now</span></p>
            <p className="flex justify-between gap-3 text-[13px]"><span>Shop and Discover</span><span className="rounded-full bg-neutral-100 px-2 py-0.5 text-[12px] font-bold text-neutral-700">When your shop is open</span></p>
          </section>
          <section className={card} aria-labelledby="next">
            <h3 id="next" className="font-heading text-[16px] font-bold text-ink-heading">Next</h3>
            {counter && (
              <Link href="/devices" className="tap flex min-h-[48px] items-center justify-between gap-3 rounded-[12px] bg-neutral-50 px-3.5 text-[13.5px] font-bold text-teal-700 hover:bg-teal-50">
                Set up the Counter and make a test sale
                <Icon name="chev" size={16} />
              </Link>
            )}
            <Link href="/shop" className="tap flex min-h-[48px] items-center justify-between gap-3 rounded-[12px] bg-neutral-50 px-3.5 text-[13.5px] font-bold text-teal-700 hover:bg-teal-50">
              Get more products ready to sell online
              <Icon name="chev" size={16} />
            </Link>
            <Link href="/products" className="tap flex min-h-[48px] items-center justify-between gap-3 rounded-[12px] bg-neutral-50 px-3.5 text-[13.5px] font-bold text-teal-700 hover:bg-teal-50">
              See your products
              <Icon name="chev" size={16} />
            </Link>
          </section>
        </div>
      </div>
    </>
  );
}
