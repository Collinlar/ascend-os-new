import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState, secondaryAction } from "@/components/shell/Page";
import { Avatar, StatusPill, Timeline, type Tone } from "@/components/shell/Parts";
import { Icon } from "@/components/shell/icons";
import BookingActions from "@/components/services/BookingActions";
import BookingChanges from "@/components/services/BookingChanges";
import { loadBookingMoney } from "@/lib/services/booking-money";
import BookingCustomerCare from "@/components/services/BookingCustomerCare";
import RecordPayment from "@/components/payments/RecordPayment";
import { MODULES } from "@/lib/nav/modules";
import { checkPageAccess } from "@/lib/authority/page";
import { currentWorkspace } from "@/lib/nav/workspace";
import { formatGHS } from "@/lib/money";
import { whatsappLink } from "@/lib/inventory/order-message";
import { loadBooking } from "@/lib/services/booking";
import { bookingRef } from "@/lib/services/booking-link";
import { bookingState, deliveryState, moneyFacts, nextAction, paymentState, SOURCE_LABEL } from "@/lib/services/states";
import { servicesAccess } from "@/lib/services/access";
import { supabaseServer } from "@/lib/supabase";

export const dynamic = "force-dynamic";

// One booking (Services spec v1.0, 6.3): the request or reservation, the
// money and the delivery as three separate facts; the agreed total, what
// has been received and what is outstanding; one next step; then the
// customer, the brief and the history. A pending or failed payment is not
// money received.

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { timeZone: "Africa/Accra", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const localPhone = (e164: string) =>
  e164.startsWith("+233") && e164.length === 13 ? `0${e164.slice(4, 6)} ${e164.slice(6, 9)} ${e164.slice(9)}` : e164;
const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { timeZone: "Africa/Accra", hour: "2-digit", minute: "2-digit" });

export default async function BookingPage({ params }: { params: { id: string } }) {
  await checkPageAccess("/bookings");
  const workspace = await currentWorkspace().catch(() => null);
  if (!workspace) {
    return (
      <ModulePage identity={MODULES.services}>
        <EmptyState title="Sign in to see this booking." detail="We send a code to the WhatsApp number your business is set up with." />
      </ModulePage>
    );
  }
  if (!/^[0-9a-f-]{36}$/i.test(params.id)) notFound();
  const [b, access, sourceRow] = await Promise.all([
    loadBooking(workspace.businessId, params.id).catch(() => null),
    servicesAccess(),
    // Where it came from (0211). Before 0211 there is no column; say nothing.
    supabaseServer()
      .from("service_booking")
      .select("source")
      .eq("id", params.id)
      .eq("business_id", workspace.businessId)
      .maybeSingle()
      .then((r) => (r.error ? null : ((r.data?.source as string | null) ?? null)), () => null),
  ]);
  if (!b) notFound();
  const extras = await loadBookingMoney(workspace.businessId, b.id, b.payments.map((p) => p.id)).catch(() => null);
  // Someone who handles only their own bookings opens only those.
  if (access?.ownOnly && b.providerId !== access.ownOnly) notFound();
  const seeMoney = access?.seeMoney ?? false;

  // Only confirmed money counts as received (spec SX-033). A deposit taken
  // by a pay link is also a payment row; one recorded on the booking alone
  // is not. Count whichever is more, never both.
  const confirmedPaid = b.payments.filter((p) => p.status === "confirmed").reduce((n, p) => n + p.amount, 0);
  const facts = { status: b.status, start: b.start, price: b.price, depositRequired: b.depositRequired, depositPaid: b.depositPaid, received: confirmedPaid };
  const money = moneyFacts(facts);
  const paid = money.received;
  const depositOwed = money.depositOwed;
  const balance = money.outstanding;
  const bState = bookingState(b);
  const dState = deliveryState(b);
  const pState = paymentState(facts);
  const next = nextAction(facts);
  const ref = bookingRef(b.id);
  const first = b.customer.name.split(/\s+/)[0];
  const ask =
    depositOwed > 0.005 && b.customer.phone && ["requested", "quoted", "confirmed"].includes(b.status)
      ? whatsappLink(
          b.customer.phone,
          `Hello ${first}, this is ${b.businessName}. To hold your ${b.service.name}${b.start ? ` on ${when(b.start)}` : ""}, please send the ${formatGHS(depositOwed)} deposit. Thank you.`
        )
      : null;

  return (
    <ModulePage identity={MODULES.services} title={b.service.name}>
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex min-w-0 flex-col gap-4">
          <Link href={b.start ? `/bookings?day=${b.start.slice(0, 10)}` : "/bookings"} className={`${secondaryAction} min-h-[40px] self-start`}>
            <Icon name="back" size={15} />
            Back to the day
          </Link>
          {/* The booking, its three separate states, and the money (spec 6.3). */}
          <section className="flex flex-col gap-4 rounded-[20px] border border-line-brand bg-white px-5 py-5 sm:px-6">
            <span className="flex flex-col gap-1">
              <span className="num text-[11px] font-semibold uppercase tracking-[0.18em] text-neutral-600">
                Booking {ref}
                {sourceRow ? ` · ${SOURCE_LABEL[sourceRow] ?? sourceRow}` : ""}
              </span>
              <h2 className="font-heading text-[22px] font-medium leading-[1.2] text-ink-heading">{b.service.name}</h2>
              <span className="text-[13.5px] text-neutral-700">
                {b.customer.name} · {b.start ? when(b.start) : "No time yet"} · {b.serviceAddress ?? b.placeName ?? "Place not set"}
              </span>
            </span>
            <dl className="grid grid-cols-3 gap-2 rounded-[14px] bg-neutral-100 px-3.5 py-3">
              <State label="Booking" text={bState.text} tone={bState.tone} />
              <State label="Payment" text={seeMoney ? pState.text : "Not shown"} tone={seeMoney ? pState.tone : "mute"} />
              <State label="Delivery" text={dState?.text ?? (b.status === "cancelled" ? "Not happening" : "Not booked yet")} tone={dState?.tone ?? "mute"} />
            </dl>
            {seeMoney && (
              <dl className="grid grid-cols-3 gap-2">
                <Amount label="Agreed total" value={money.agreed === null ? "Not agreed" : formatGHS(money.agreed)} />
                <Amount label="Received" value={formatGHS(paid)} />
                <Amount label="Outstanding" value={balance === null ? (b.status === "cancelled" ? "None" : "Not agreed") : formatGHS(balance)} strong={balance !== null && balance > 0.005} />
              </dl>
            )}
            {next && (
              <div className="flex flex-col gap-2 rounded-[14px] border border-teal-200 bg-teal-50 px-4 py-3">
                <strong className="text-[14px] text-teal-800">Next: {next.label}</strong>
                <span className="text-[13px] leading-relaxed text-teal-800">
                  {next.kind === "review"
                    ? b.start
                      ? "Accept it to confirm the time, or cancel it with a reason. Nothing is booked until you do."
                      : "Agree a time and price with them, then give it a time. A request holds no time and nothing is owed yet."
                    : next.kind === "deposit"
                      ? `The time is held for ${first}. The ${formatGHS(depositOwed)} deposit is not in yet. Ask for it, then record it when it arrives.`
                      : next.kind === "start"
                        ? "Start it when the customer arrives or the work begins."
                        : next.kind === "complete"
                          ? "Mark it done when the work is finished. Any balance stays owed until it is paid."
                          : `The service is done and ${balance !== null ? formatGHS(balance) : "a balance"} is still owed. Record it when it is paid.`}
                </span>
              </div>
            )}
          </section>
          <Card title="Customer and details">
            <div className="flex items-start justify-between gap-3">
              <span className="flex min-w-0 items-center gap-3">
                <Avatar name={b.customer.name} size={42} />
                <span className="flex min-w-0 flex-col gap-0.5">
                  <strong className="truncate font-sans text-[17px] text-ink-heading font-semibold">{b.customer.name}</strong>
                  <span className="text-xs text-neutral-600">
                    {b.visitNumber === 1 ? "First visit" : `Visit ${b.visitNumber}`}
                    {b.customer.phone ? ` · ${localPhone(b.customer.phone)}` : ""}
                  </span>
                </span>
              </span>
              {b.customer.phone && (
                <a href={`https://wa.me/${b.customer.phone.replace("+", "")}`} target="_blank" rel="noopener noreferrer" className={`${secondaryAction} min-h-[44px]`}>
                  Message {first}
                </a>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3 rounded-panel bg-neutral-100 px-4 py-3 sm:grid-cols-4">
              <Fact label="When" value={b.start ? when(b.start) : "Not set"} sub={b.end ? `Until about ${clock(b.end)}` : undefined} />
              <Fact label="With" value={b.providerName ?? "Nobody yet"} />
              <Fact label="Where" value={b.serviceAddress ?? b.placeName ?? "Not set"} sub={b.serviceAddress ? "At their place" : undefined} />
              <Fact
                label="Price"
                value={!seeMoney ? "Not shown" : b.price !== null ? formatGHS(b.price) : "Not agreed"}
                sub={b.kind?.model === "class_session" ? `${b.kind.seats} seat${b.kind.seats === 1 ? "" : "s"}` : b.kind?.travelFee ? `with ${formatGHS(b.kind.travelFee)} travel` : undefined}
              />
            </div>
            <span className="text-xs font-semibold text-neutral-600">History</span>
            <Timeline entries={b.flow.map((f) => ({ id: f.id, title: f.title, detail: [when(f.at), f.detail].filter(Boolean).join(", "), tone: f.tone }))} />
          </Card>
          {b.kind?.request && (
            <Card title="What they asked for">
              <div className="grid grid-cols-2 gap-3 rounded-panel bg-neutral-100 px-4 py-3 sm:grid-cols-4">
                <Fact label="Occasion" value={b.kind.request.occasion || "Not said"} />
                <Fact label="Date" value={b.kind.request.date ? new Date(`${b.kind.request.date}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" }) : "Not said"} />
                <Fact label="People" value={b.kind.request.people || "Not said"} />
                <Fact label="Where" value={b.kind.request.where || "Not said"} />
              </div>
              {b.kind.request.note && <p className="text-[13.5px] text-ink">{b.kind.request.note}</p>}
              {b.kind.request.photos.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {b.kind.request.photos.map((src, i) => (
                    <a key={i} href={src} target="_blank" rel="noopener noreferrer">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={src} alt={`Inspiration photo ${i + 1}`} width={96} height={96} className="h-24 w-24 rounded-[12px] object-cover" />
                    </a>
                  ))}
                </div>
              )}
              {b.kind.quotation ? (
                <p className="text-[13.5px] text-ink">
                  {b.kind.quotation.number ? `Quotation ${b.kind.quotation.number}` : "A draft quotation"} for {formatGHS(b.kind.quotation.total)}
                  {b.kind.quotation.status === "accepted" ? ", accepted." : b.kind.quotation.number ? ", sent. They accept it on their booking link." : ". Send it so they can accept it."}{" "}
                  <Link href={`/documents/${b.kind.quotation.id}`} className="font-semibold text-teal-dark underline">
                    Open it
                  </Link>
                </p>
              ) : (
                <Link href={`/documents/new?type=quotation&from=service_booking:${b.id}`} className={`${secondaryAction} min-h-[40px] self-start`}>
                  Answer with a quotation
                </Link>
              )}
            </Card>
          )}
          {extras?.ready && (
            <Card title="Terms they booked under">
              {extras.terms ? (
                <>
                  <Row k="Change or cancel themselves" v={extras.terms.changeWindowHours === 0 ? "Up to the start" : `Up to ${extras.terms.changeWindowHours} hours before`} />
                  <Row k="Late cancellation" v={extras.terms.lateCancel === "keep" ? "Deposit kept" : extras.terms.lateCancel === "return" ? "Deposit returned" : "You decide"} />
                  <Row k="Did not come" v={extras.terms.noShow === "keep" ? "Deposit kept" : extras.terms.noShow === "return" ? "Deposit returned" : "You decide"} />
                  {extras.terms.note && <span className="text-[13px] text-neutral-700">{extras.terms.note}</span>}
                  <span className="text-[11.5px] text-neutral-600">
                    Version {extras.terms.version || "default"}
                    {extras.terms.takenAt ? `, as at ${new Date(extras.terms.takenAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}` : ""}. Changing your terms later does not change these.
                  </span>
                </>
              ) : (
                <span className="text-[13px] text-neutral-600">This booking was made before terms were recorded, so none are on file. Decide any money question fairly and note why.</span>
              )}
            </Card>
          )}
          {b.notes && (
            <Card title={`Notes for ${b.providerName?.split(/\s+/)[0] ?? "whoever does it"}`}>
              <p className="text-[13.5px] text-ink">{b.notes}</p>
              <span className="text-[12px] text-neutral-600">For your team. The customer never sees these.</span>
            </Card>
          )}
        </div>

        <div className="flex flex-col gap-4">
          {seeMoney && (
            <Card title="Payment">
              {b.depositRequired > 0 && <Row k="Deposit asked for" v={`${formatGHS(Math.min(b.depositPaid, b.depositRequired))} of ${formatGHS(b.depositRequired)}`} />}
              {b.payments.length === 0 && <span className="text-[13px] text-neutral-600">No money recorded yet.</span>}
              {b.payments.map((p) => (
                <span key={p.id} className="flex flex-col gap-0.5 border-t border-neutral-100 pt-2 first:border-t-0 first:pt-0">
                  <Row k={`${p.method}, ${when(p.at)}`} v={formatGHS(p.amount)} />
                  <span className="text-[11.5px] text-neutral-600">
                    {p.status !== "confirmed"
                      ? p.status === "pending" || p.status === "initiated"
                        ? "Being checked. Not counted as received yet."
                        : "Did not go through. Not counted."
                      : p.verification === "provider_confirmed"
                        ? "Confirmed by the payment provider"
                        : p.verification === "customer_confirmed"
                          ? "Confirmed by the customer"
                          : "Recorded by your team"}
                  </span>
                </span>
              ))}
              {extras && extras.parts.some((x) => x.kind === "instalment") && (
                <span className="flex flex-col gap-1.5 border-t border-neutral-100 pt-2">
                  <span className="text-xs font-semibold text-neutral-600">Payment plan</span>
                  {extras.parts.map((x) => (
                    <span key={x.id} className="flex items-center justify-between gap-2 text-[13px]">
                      <span className="text-neutral-700">
                        {x.kind === "deposit" ? "Deposit" : x.kind === "instalment" ? `Part due ${x.dueDate ? new Date(`${x.dueDate}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : ""}` : "Balance at completion"}
                      </span>
                      <span className="num font-semibold text-ink">
                        {x.outstanding <= 0.005 ? `${formatGHS(x.amountDue)} paid` : x.paid > 0.005 ? `${formatGHS(x.paid)} of ${formatGHS(x.amountDue)}` : formatGHS(x.amountDue)}
                      </span>
                    </span>
                  ))}
                </span>
              )}
              {extras && extras.refunds.length > 0 && (
                <span className="flex flex-col gap-1.5 border-t border-neutral-100 pt-2">
                  <span className="text-xs font-semibold text-neutral-600">Refunds through the payment provider</span>
                  {extras.refunds.map((r) => (
                    <span key={r.id} className="flex items-center justify-between gap-2 text-[13px]">
                      <span className="text-neutral-700">{formatGHS(r.amount)}</span>
                      <StatusPill tone={r.status === "completed" ? "ok" : r.status === "failed" ? "bad" : "info"}>
                        {r.status === "completed" ? "Back with the customer" : r.status === "failed" ? "Did not go through" : r.status === "pending" ? "Sent, waiting for the provider" : "Asked for"}
                      </StatusPill>
                    </span>
                  ))}
                  {extras.refunds.some((r) => r.status === "failed") && <span className="text-[12px] text-danger-ink">A refund that did not go through is still owed. The booking stays cancelled.</span>}
                </span>
              )}
              {extras?.moneyDecision === "keep" && (
                <span className="text-[12.5px] text-neutral-700">Deposit kept{extras.moneyNote ? `: ${extras.moneyNote}` : ""}.</span>
              )}
              {balance !== null && <Row k="Outstanding" v={formatGHS(balance)} strong />}
              {balance !== null && balance > 0.005 && ["confirmed", "in_progress", "completed"].includes(b.status) && (
                <RecordPayment source="service_booking" sourceId={b.id} left={depositOwed > 0.005 ? depositOwed : balance} customerFirst={first} />
              )}
              {ask && (
                <a href={ask} target="_blank" rel="noopener noreferrer" className={`${secondaryAction} min-h-[44px] justify-center`}>
                  <Icon name="send" size={15} />
                  Request deposit on WhatsApp
                </a>
              )}
              {ask && <span className="text-[11.5px] text-neutral-600">Opens WhatsApp with the message ready. Sending it is up to you; Ascend does not count it as sent.</span>}
            </Card>
          )}
          <Card title={next && ["review", "start", "complete"].includes(next.kind) ? next.label : "More actions"}>
            <BookingActions bookingId={b.id} status={b.status} providerId={b.providerId} team={b.team} hideCancel={Boolean(extras?.ready)} />
            <BookingChanges
              bookingId={b.id}
              businessId={workspace.businessId}
              itemId={b.itemId}
              status={b.status}
              start={b.start}
              providerId={b.providerId}
              team={b.team}
              manageAll={access?.manageAll ?? false}
              ownMembershipId={access?.ownOnly ?? access?.membershipId ?? null}
              seeMoney={seeMoney}
              paid={paid}
              price={b.price}
              depositRequired={b.depositRequired}
              cancelledBy={b.care?.cancelledBy ?? null}
              moneySettled={Boolean(extras?.moneyDecision) || (b.care?.depositToReturn ?? null) !== null}
              updatedAt={extras?.updatedAt ?? null}
              terms={extras?.terms ?? null}
              parts={extras?.parts ?? []}
              ready={Boolean(extras?.ready)}
              customerFirst={first}
            />
            {!["requested", "quoted", "confirmed", "in_progress"].includes(b.status) && (
              <span className="text-[13px] text-neutral-600">
                {b.status === "cancelled" && b.cancellationReason ? `Cancelled: "${b.cancellationReason}".` : "This booking is finished."}
              </span>
            )}
          </Card>
          {b.care && (
            <Card title={`${first} and this booking`}>
              <BookingCustomerCare
                bookingId={b.id}
                customerFirst={first}
                customerPhone={b.customer.phone}
                businessName={b.businessName}
                serviceName={b.service.name}
                depositToReturn={b.care.depositToReturn}
                depositReturned={b.care.depositReturned}
                returnedHow={b.care.returnedHow}
                cancelledByCustomer={b.care.cancelledBy === "customer"}
                rating={b.care.rating}
              />
            </Card>
          )}
          {b.crm && (
            <Card title={`${first} as a customer`}>
              <Row k="Spent with you" v={formatGHS(b.crm.spent)} />
              <Row k="Bookings" v={String(b.crm.bookings)} />
              {b.crm.owed > 0.005 && <Row k="Owes you" v={formatGHS(b.crm.owed)} />}
              <Link href={`/customers?q=${encodeURIComponent(b.customer.phone ?? b.customer.name)}`} className="text-[13px] font-semibold text-teal-dark underline">
                See {first} in Customers
              </Link>
            </Card>
          )}
        </div>
      </div>
    </ModulePage>
  );
}

function State({ label, text, tone }: { label: string; text: string; tone: Tone }) {
  return (
    <span className="flex min-w-0 flex-col gap-1">
      <dt className="text-[11.5px] font-semibold text-neutral-600">{label}</dt>
      <dd>
        <StatusPill tone={tone}>{text}</StatusPill>
      </dd>
    </span>
  );
}

function Amount({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <span className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-[12px] text-neutral-600">{label}</dt>
      <dd className={`num truncate font-sans text-[19px] font-semibold ${strong ? "text-ink-heading" : "text-ink"}`}>{value}</dd>
    </span>
  );
}

function Card({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 rounded-[20px] border border-line-brand bg-white px-[18px] py-4">
      {title && <h2 className="font-sans text-base font-semibold text-ink-heading">{title}</h2>}
      {children}
    </section>
  );
}

function Fact({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <span className="flex min-w-0 flex-col gap-0.5">
      <span className="text-xs text-neutral-600">{label}</span>
      <strong className="truncate text-[13.5px] text-ink">{value}</strong>
      {sub && <span className="truncate text-xs text-neutral-600">{sub}</span>}
    </span>
  );
}

function Row({ k, v, strong }: { k: string; v: string; strong?: boolean }) {
  return (
    <span className="flex justify-between gap-3 text-[13px]">
      <span className="text-neutral-600">{k}</span>
      <span className={`num ${strong ? "font-bold text-ink" : "text-ink"}`}>{v}</span>
    </span>
  );
}
