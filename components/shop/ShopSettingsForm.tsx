"use client";

// Shop settings (Shop spec v1.0, 11): four sections, Shop details, Orders
// and payments, Pickup and delivery, Policies. What the storefront promises
// a customer before they order, and what checkout charges for delivery. The
// preview on the right is the storefront's own wording, so the owner sees
// exactly what a customer will read. The promotion moved to Storefront.
//
// Delivery is one of three choices, never implied: within the areas listed,
// by arrangement (availability and cost confirmed per order), or off. An
// empty area list no longer reads as "delivery everywhere".

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/shell/icons";
import { primaryAction, secondaryAction } from "@/components/shell/Page";
import { Toast, useToast } from "@/components/shell/Toast";
import { fulfilmentFacts, type ShopSettings } from "@/lib/shop/settings";

const READY: Array<[number | null, string]> = [
  [null, "No promise"],
  [30, "30 minutes"],
  [60, "1 hour"],
  [120, "2 hours"],
  [240, "4 hours"],
  [1440, "Next day"],
];
const RETURNS: Array<[number | null, string]> = [
  [null, "Not said"],
  [0, "No returns"],
  [3, "3 days"],
  [7, "7 days"],
  [14, "14 days"],
  [30, "30 days"],
];

type DeliveryMode = "areas" | "arrangement" | "off";
const MODES: Array<{ key: DeliveryMode; title: string; detail: string }> = [
  { key: "areas", title: "Within selected areas", detail: "Set the places you deliver to and the fee for each." },
  { key: "arrangement", title: "Delivery by arrangement", detail: "Confirm availability and cost with each customer." },
  { key: "off", title: "Pickup only", detail: "Customers collect from your selected places." },
];

interface Area {
  key: number;
  name: string;
  fee: string;
  /** The shop this area is served from; "" for the delivery shop. */
  placeId: string;
}
let nextKey = 1;

export default function ShopSettingsForm({
  businessId,
  ready,
  initial,
  places,
  placeOptions = [],
  shopUrl,
  addressSlot,
  ordersSlot,
}: {
  businessId: string;
  ready: boolean;
  initial: ShopSettings;
  places: string[];
  /** The business's open places, to choose where deliveries go out from (0178). */
  placeOptions?: Array<{ id: string; name: string }>;
  shopUrl: string | null;
  /** The address editor, which saves on its own (0209). */
  addressSlot?: React.ReactNode;
  /** Pause and the unanswered rule, which save on their own (0209). */
  ordersSlot?: React.ReactNode;
}) {
  const router = useRouter();
  const toast = useToast(4000);
  const [pickupEnabled, setPickupEnabled] = useState(initial.pickupEnabled);
  const [readyMinutes, setReadyMinutes] = useState<number | null>(initial.pickupReadyMinutes);
  const [mode, setMode] = useState<DeliveryMode>(!initial.deliveryEnabled ? "off" : initial.deliveryAreas.length ? "areas" : "arrangement");
  const deliveryEnabled = mode !== "off";
  const [areas, setAreas] = useState<Area[]>(() =>
    initial.deliveryAreas.length ? initial.deliveryAreas.map((a) => ({ key: nextKey++, name: a.name, fee: String(a.fee), placeId: a.placeId ?? "" })) : []
  );
  // Where deliveries go out from: "" is the first place (0178).
  const [deliveryPlace, setDeliveryPlace] = useState(initial.deliveryPlaceId ?? "");
  const severalPlaces = placeOptions.length > 1;
  const [cutoff, setCutoff] = useState(initial.deliveryCutoff ?? "");
  const [deliveryNote, setDeliveryNote] = useState(initial.deliveryNote);
  const [returnsDays, setReturnsDays] = useState<number | null>(initial.returnsDays);
  const [returnsNote, setReturnsNote] = useState(initial.returnsNote);
  const [contact, setContact] = useState(initial.contactLine);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const touch = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setDirty(true);
  };

  const draft: ShopSettings = {
    pickupEnabled,
    pickupReadyMinutes: readyMinutes,
    deliveryEnabled,
    deliveryAreas: (mode === "areas" ? areas : [])
      .filter((a) => a.name.trim())
      .map((a) => ({ name: a.name.trim(), fee: Number(a.fee) || 0, placeId: a.placeId || null })),
    deliveryPlaceId: deliveryPlace || null,
    deliveryCutoff: cutoff || null,
    deliveryNote,
    returnsDays,
    returnsNote,
    contactLine: contact,
    promo: initial.promo,
    saved: true,
  };
  const facts = fulfilmentFacts(draft, places.length > 1 ? places : []);

  async function save() {
    setError(null);
    if (!pickupEnabled && !deliveryEnabled) return setError("Keep pickup or delivery on, or customers have no way to get their order.");
    if (mode === "areas" && !areas.some((a) => a.name.trim()))
      return setError("Add at least one area you deliver to, or choose Delivery by arrangement.");
    const missingFee = mode === "areas" && areas.find((a) => a.name.trim() && a.fee.trim() === "");
    if (missingFee) return setError(`Add the delivery fee for ${missingFee.name.trim()}. Type 0 if it is free.`);
    setBusy(true);
    try {
      const res = await fetch("/api/shop/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessId,
          pickupEnabled,
          pickupReadyMinutes: readyMinutes,
          deliveryEnabled,
          deliveryAreas: draft.deliveryAreas,
          ...(severalPlaces ? { deliveryPlaceId: deliveryPlace || null } : {}),
          deliveryCutoff: cutoff || null,
          deliveryNote,
          returnsDays,
          returnsNote,
          contactLine: contact,
        }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(out.error ?? "That did not save. Check the details and tap again.");
        return;
      }
      setDirty(false);
      toast.show("Saved. Your storefront and checkout use these now.");
      router.refresh();
    } catch {
      setError("We could not reach Ascend just now. Check your connection and tap again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="flex min-w-0 flex-col gap-3.5">
        {!ready && (
          <p className="rounded-panel bg-gold-100 px-4 py-3 text-[13px] font-semibold text-gold-700" role="status">
            These settings switch on after this week&rsquo;s update. Until then your Shop offers pickup, and delivery by arrangement.
          </p>
        )}

        <Section
          title="Shop details"
          summary={[shopUrl ? shopUrl.replace(/^https?:\/\//, "") : "Address being prepared", contact.trim() ? "Contact line set" : "No contact line yet"].join(" · ")}
          warn={!contact.trim()}
        >
          {addressSlot ?? (
            <>
              <Label>Your Shop address</Label>
              <span className="num break-all rounded-control bg-light-grey px-3 py-2 text-[13.5px] text-ink">{shopUrl ? shopUrl.replace(/^https?:\/\//, "") : "Being prepared"}</span>
              <Hint>Your address stays the same, so links and QR codes you have shared keep working. Changing it opens after this week&rsquo;s update.</Hint>
            </>
          )}
          <Field label="How customers reach you" value={contact} onChange={touch(setContact)} max={160} placeholder="WhatsApp 024 000 0000, open 8am to 8pm" />
          <Hint>Customers see this on your Shop. Use a number you are happy to share publicly.</Hint>
        </Section>

        <Section title="Orders and payments" summary="You confirm each order · Customers pay on pickup or delivery">
          <Fact icon="check" title="You confirm each order" detail="New orders wait for your answer. Orders waiting three days or more ask you to check price and stock again before you confirm." />
          <Fact icon="wallet" title="Customers pay on pickup or delivery" detail="An order stays unpaid until you record the money on it. Mobile Money and cash both count once you record them." />
          <Hint>Online payments on your Shop are not available yet. When they are, you will switch them on here, after your business is verified.</Hint>
          {ordersSlot}
        </Section>

        <Section
          title="Pickup and delivery"
          summary={[pickupEnabled ? "Pickup on" : "Pickup off", mode === "off" ? "Delivery off" : mode === "arrangement" ? "Delivery by arrangement" : `Delivery to ${draft.deliveryAreas.length} area${draft.deliveryAreas.length === 1 ? "" : "s"}`].join(" · ")}
          open
        >
        <div className="flex flex-col gap-3">
          <Head title="Pickup" on={pickupEnabled} onFlip={() => touch(setPickupEnabled)(!pickupEnabled)} />
          {pickupEnabled ? (
            <>
              <Label>Ready for pickup in</Label>
              <div className="flex flex-wrap gap-1.5">
                {READY.map(([v, l]) => (
                  <Chip key={l} on={readyMinutes === v} onClick={() => touch(setReadyMinutes)(v)}>
                    {l}
                  </Chip>
                ))}
              </div>
              <Hint>
                {places.length > 1 ? `Customers pick ${places.join(" or ")}.` : places.length === 1 ? `Collected from ${places[0]}.` : "Collected from your shop."} Pickup is always free.
              </Hint>
            </>
          ) : (
            <Hint>Customers cannot choose pickup.</Hint>
          )}
        </div>

        <div className="flex flex-col gap-3 border-t border-neutral-100 pt-3">
          <H2>How do you deliver?</H2>
          <div role="radiogroup" aria-label="How you deliver" className="flex flex-col gap-2">
            {MODES.map((m) => (
              <button
                key={m.key}
                type="button"
                role="radio"
                aria-checked={mode === m.key}
                onClick={() => touch(setMode)(m.key)}
                className={`tap flex min-h-[52px] items-start gap-3 rounded-control border-[1.5px] px-3.5 py-2.5 text-left ${mode === m.key ? "border-teal-700 bg-teal-50" : "border-neutral-200 bg-white hover:border-teal-brand"}`}
              >
                <span aria-hidden className={`mt-1 flex h-4 w-4 flex-none items-center justify-center rounded-full border-2 ${mode === m.key ? "border-teal-700" : "border-neutral-400"}`}>
                  {mode === m.key && <span className="h-2 w-2 rounded-full bg-teal-700" />}
                </span>
                <span className="flex flex-col">
                  <span className="text-[14px] font-bold text-ink">{m.title}</span>
                  <span className="text-[12.5px] text-neutral-600">{m.detail}</span>
                </span>
              </button>
            ))}
          </div>
          {mode === "arrangement" && (
            <Hint>Customers are told delivery availability and cost will be confirmed by you. Agree the total with them before they pay.</Hint>
          )}
          {deliveryEnabled ? (
            <>
              {mode === "areas" && (
              <>
              <Label>Where you deliver, and the fee</Label>
              <div className="flex flex-col gap-2">
                {areas.map((a) => (
                  <div key={a.key} className="flex flex-col gap-1.5">
                  <div className="flex items-center gap-2">
                    <input
                      value={a.name}
                      onChange={(e) => touch(setAreas)(areas.map((x) => (x.key === a.key ? { ...x, name: e.target.value } : x)))}
                      placeholder="Which area? Accra, East Legon, Tema..."
                      aria-label="Delivery area"
                      maxLength={40}
                      className="min-h-[44px] min-w-0 flex-1 rounded-control border border-neutral-200 px-3 text-base text-ink placeholder:text-neutral-500 focus:border-teal focus:outline-none sm:text-[13.5px]"
                    />
                    <label className="flex min-h-[44px] w-[120px] flex-none items-center gap-1.5 rounded-control border border-neutral-200 px-3 focus-within:border-teal">
                      <span className="text-[12.5px] font-semibold text-neutral-600">GHS</span>
                      <input
                        value={a.fee}
                        onChange={(e) => touch(setAreas)(areas.map((x) => (x.key === a.key ? { ...x, fee: e.target.value.replace(/[^\d.]/g, "") } : x)))}
                        inputMode="decimal"
                        placeholder="30"
                        aria-label={`Delivery fee for ${a.name || "this area"}`}
                        className="num min-w-0 flex-1 bg-transparent text-base text-ink placeholder:text-neutral-500 focus:outline-none sm:text-[13.5px]"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => touch(setAreas)(areas.filter((x) => x.key !== a.key))}
                      aria-label={`Remove ${a.name || "this area"}`}
                      className="tap flex h-11 w-10 flex-none items-center justify-center rounded-control text-neutral-600 hover:bg-neutral-100"
                    >
                      <Icon name="close" size={16} />
                    </button>
                  </div>
                  {severalPlaces && (
                    <label className="flex items-center gap-2 pl-1 text-[13.5px] text-neutral-600">
                      <span className="flex-none">Sent from</span>
                      <select
                        value={a.placeId}
                        onChange={(e) => touch(setAreas)(areas.map((x) => (x.key === a.key ? { ...x, placeId: e.target.value } : x)))}
                        aria-label={`Which shop delivers to ${a.name || "this area"}`}
                        className="min-h-[44px] min-w-0 flex-1 rounded-control border border-neutral-200 bg-white px-2.5 text-base text-ink focus:border-teal focus:outline-none sm:text-[13.5px]"
                      >
                        <option value="">{placeOptions.find((p) => p.id === deliveryPlace)?.name ?? placeOptions[0]?.name}, your delivery shop</option>
                        {placeOptions.map((p) => (
                          <option key={p.id} value={p.id}>{p.name}</option>
                        ))}
                      </select>
                    </label>
                  )}
                  </div>
                ))}
                {areas.length < 20 && (
                  <button
                    type="button"
                    onClick={() => touch(setAreas)([...areas, { key: nextKey++, name: "", fee: "", placeId: "" }])}
                    className="tap flex min-h-[44px] items-center gap-2 self-start rounded-control px-1 text-[13.5px] font-semibold text-teal-700"
                  >
                    <Icon name="plus" size={16} />
                    {areas.length ? "Add another area" : "Add a delivery area"}
                  </button>
                )}
              </div>
              <Hint>Checkout asks which area and adds its fee to the order. Areas you do not list are not offered.</Hint>
              </>
              )}
              {severalPlaces && (
                <label className="flex flex-col gap-1.5">
                  <Label>Deliveries go out from</Label>
                  <select
                    value={deliveryPlace}
                    onChange={(e) => touch(setDeliveryPlace)(e.target.value)}
                    className="min-h-[44px] rounded-control border border-neutral-200 bg-white px-3 text-base text-ink focus:border-teal focus:outline-none sm:text-[13.5px]"
                  >
                    <option value="">{placeOptions[0].name}</option>
                    {placeOptions.slice(1).map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                  <Hint>
                    {mode === "areas" && areas.length
                      ? "Each area can be sent from its own shop. Stock for a delivery is taken from the shop that sends it."
                      : "Stock for a delivery is taken from this shop."}
                  </Hint>
                </label>
              )}
              <div className="grid gap-2.5 sm:grid-cols-2">
                <label className="flex flex-col gap-1.5">
                  <Label>Same day if ordered before</Label>
                  <input
                    type="time"
                    value={cutoff}
                    onChange={(e) => touch(setCutoff)(e.target.value)}
                    className="min-h-[44px] w-full rounded-control border border-neutral-200 px-3 text-base text-ink focus:border-teal focus:outline-none sm:text-[13.5px]"
                  />
                </label>
                <label className="flex flex-col gap-1.5">
                  <Label>Who delivers</Label>
                  <input
                    value={deliveryNote}
                    onChange={(e) => touch(setDeliveryNote)(e.target.value)}
                    maxLength={160}
                    placeholder="Our own rider, or Bolt for far areas"
                    className="min-h-[44px] w-full rounded-control border border-neutral-200 px-3 text-base text-ink placeholder:text-neutral-500 focus:border-teal focus:outline-none sm:text-[13.5px]"
                  />
                </label>
              </div>
            </>
          ) : (
            <Hint>Customers cannot choose delivery. {pickupEnabled ? "Your Shop shows pickup only." : ""}</Hint>
          )}
        </div>
        </Section>

        <Section title="Policies" summary={facts.returns ?? "Returns not stated"} warn={returnsDays === null && !returnsNote.trim()}>
          <Label>Returns</Label>
          <div className="flex flex-wrap gap-1.5">
            {RETURNS.map(([v, l]) => (
              <Chip key={l} on={returnsDays === v} onClick={() => touch(setReturnsDays)(v)}>
                {l}
              </Chip>
            ))}
          </div>
          <Field label="Anything about returns" value={returnsNote} onChange={touch(setReturnsNote)} max={200} placeholder="Unopened items only, with the receipt" />
          <Hint>Customers see your returns line before they order. It cannot take away rights customers have under Ghanaian law.</Hint>
        </Section>

        {error && (
          <p role="alert" className="rounded-control bg-danger-tint px-3 py-2.5 text-[13px] font-semibold text-danger-ink">
            {error}
          </p>
        )}
        <button type="button" onClick={save} disabled={busy || !dirty || !ready} className={`${primaryAction} min-h-[46px] justify-center disabled:opacity-60`}>
          {busy ? "Saving your Shop settings..." : dirty ? "Save my Shop settings" : "All changes saved"}
        </button>
      </div>

      {/* What a customer reads, in the storefront's words */}
      <div className="flex min-w-0 flex-col gap-3 lg:sticky lg:top-[88px]">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-600">What customers see</span>
          {shopUrl && (
            <a href={shopUrl} target="_blank" rel="noopener noreferrer" className={`${secondaryAction} min-h-[36px] px-3 text-[12.5px]`}>
              Open my storefront
            </a>
          )}
        </div>
        <div className="flex flex-col rounded-[18px] border border-line-brand bg-white">
          {facts.pickup && <Fact icon="store" title={facts.pickup.title} detail={facts.pickup.detail} />}
          {facts.delivery && <Fact icon="send" title={facts.delivery.title} detail={facts.delivery.detail} />}
          {facts.returns && <Fact icon="swap" title="Returns" detail={facts.returns} />}
          {contact.trim() && <Fact icon="phone" title="Reach the shop" detail={contact.trim()} />}
        </div>
        {deliveryEnabled && draft.deliveryAreas.length > 0 && (
          <div className="flex flex-col gap-1.5 rounded-[18px] border border-line-brand bg-white px-4 py-3.5">
            <span className="text-[13px] font-bold text-ink">At checkout</span>
            {draft.deliveryAreas.map((a) => (
              <span key={a.name} className="flex justify-between text-[13px] text-neutral-700">
                <span>{a.name}</span>
                <span className="num font-semibold">{a.fee ? `GHS ${a.fee.toLocaleString("en-GH", { maximumFractionDigits: 2 })}` : "Free"}</span>
              </span>
            ))}
          </div>
        )}
      </div>
      <Toast message={toast.message} />
    </div>
  );
}

function Fact({ icon, title, detail }: { icon: Parameters<typeof Icon>[0]["name"]; title: string; detail: string }) {
  return (
    <div className="flex items-start gap-3 border-b border-neutral-100 px-4 py-3 last:border-b-0">
      <span className="mt-0.5 flex h-8 w-8 flex-none items-center justify-center rounded-[10px] bg-teal-50 text-teal-800">
        <Icon name={icon} size={16} />
      </span>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="text-[13.5px] font-bold text-ink">{title}</span>
        <span className="text-[12.5px] text-neutral-600">{detail}</span>
      </span>
    </div>
  );
}
// One expandable section (spec 11): a summary of what is set, and a mark
// where something needs attention, so the owner opens only what matters.
function Section({ title, summary, warn, open, children }: { title: string; summary: string; warn?: boolean; open?: boolean; children: React.ReactNode }) {
  return (
    <details open={open} className="group rounded-panel border border-line-brand bg-white">
      <summary className="tap flex min-h-[56px] cursor-pointer list-none items-center gap-3 px-4 py-3 sm:px-[18px] [&::-webkit-details-marker]:hidden">
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex items-center gap-2 font-sans text-[16px] font-semibold text-ink-heading">
            {title}
            {warn && <span aria-label="needs attention" className="h-2 w-2 rounded-full bg-gold" />}
          </span>
          <span className="truncate text-[12.5px] text-neutral-600">{summary}</span>
        </span>
        <span aria-hidden className="text-neutral-500 transition-transform group-open:rotate-90">
          <Icon name="chev" size={16} />
        </span>
      </summary>
      <div className="flex flex-col gap-3 border-t border-neutral-100 px-4 pb-4 pt-3 sm:px-[18px]">{children}</div>
    </details>
  );
}
function H2({ children }: { children: React.ReactNode }) {
  return <h2 className="font-sans text-[16px] font-semibold text-ink-heading">{children}</h2>;
}
function Label({ children }: { children: React.ReactNode }) {
  return <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-600">{children}</span>;
}
function Hint({ children }: { children: React.ReactNode }) {
  return <span className="text-xs leading-relaxed text-neutral-600">{children}</span>;
}
function Head({ title, on, onFlip }: { title: string; on: boolean; onFlip: () => void }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <H2>{title}</H2>
      <button type="button" role="switch" aria-checked={on} aria-label={`Offer ${title.toLowerCase()}`} onClick={onFlip} className="tap flex min-h-[44px] items-center gap-2 text-[12.5px] font-semibold text-neutral-700">
        {on ? "Offered" : "Not offered"}
        <span aria-hidden className={`flex h-[22px] w-[38px] flex-none items-center rounded-full p-0.5 ${on ? "justify-end bg-teal" : "justify-start bg-neutral-300"}`}>
          <span className="h-[18px] w-[18px] rounded-full bg-white shadow-sm" />
        </span>
      </button>
    </div>
  );
}
function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={`tap inline-flex min-h-[40px] items-center rounded-full border-[1.5px] px-3.5 text-[13px] font-semibold ${on ? "border-teal-700 bg-teal-50 text-teal-800" : "border-neutral-200 bg-white text-neutral-700 hover:border-teal-brand"}`}
    >
      {children}
    </button>
  );
}
function Field({ label, value, onChange, placeholder, max }: { label: string; value: string; onChange: (v: string) => void; placeholder: string; max: number }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-[12.5px] font-semibold text-neutral-700">{label}</span>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        maxLength={max}
        placeholder={placeholder}
        className="min-h-[44px] w-full rounded-control border border-neutral-200 px-3 text-base text-ink placeholder:text-neutral-500 focus:border-teal focus:outline-none sm:text-[13.5px]"
      />
    </label>
  );
}
