"use client";

// Add products myself (round 8, Products and setup, the first route): one
// product at a time, by hand, free. No photo needed and no AI. The barcode
// (typed, or from a scanner that types it in) and the stock on the shelf
// now go in here too (20 December 2026); a photo is added from Products.
// Saves through the same catalogue call as the photo route, without a
// suggestion, so it never uses a Smart Setup unit.

import { useRef, useState } from "react";
import Link from "next/link";

const input = "min-h-[48px] w-full rounded-control border-[1.5px] border-neutral-200 bg-white px-3 text-[16px] text-ink placeholder:text-neutral-500 focus:border-teal-700 focus:outline-none sm:text-[14.5px]";
const btn = "tap inline-flex min-h-[48px] items-center justify-center rounded-control bg-teal-700 px-5 text-[14.5px] font-bold text-white hover:bg-teal-800 disabled:opacity-60";

export function AddOneProduct({
  businessId,
  categories,
  places = [],
  canStock = false,
}: {
  businessId: string;
  categories: string[];
  places?: Array<{ id: string; name: string }>;
  /** May record stock (inventory.manage); without it the stock field is left out. */
  canStock?: boolean;
}) {
  const nameRef = useRef<HTMLInputElement>(null);
  const stockRef = useRef<HTMLInputElement>(null);
  const [barcode, setBarcode] = useState("");
  const [stock, setStock] = useState("");
  const [place, setPlace] = useState(places.length === 1 ? places[0].id : "");
  const [note, setNote] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [category, setCategory] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<Array<{ id: string; name: string; price: string }>>([]);

  const priceNumber = price.trim() === "" ? undefined : Number(price.replace(/,/g, ""));
  const priceProblem = price.trim() !== "" && !(priceNumber! > 0) ? "Write the price as a number above zero, like 12.50." : null;
  const stockNumber = stock.trim() === "" ? undefined : Number(stock.replace(/,/g, ""));
  const stockProblem = stock.trim() !== "" && !(Number.isFinite(stockNumber) && stockNumber! >= 0) ? "Write the stock as a number, like 24." : null;
  const needsPlace = canStock && (stockNumber ?? 0) > 0 && places.length > 1;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (name.trim().length < 2) return setError("Give the product a name your customers will recognise.");
    if (priceProblem) return setError(priceProblem);
    if (stockProblem) return setError(stockProblem);
    if (needsPlace && !place) return setError("Choose the place this stock is at.");
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      const r = await fetch("/api/shop/catalogue", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          businessId,
          name: name.trim(),
          price: priceNumber,
          category: category.trim(),
          shopVisible: false,
          ...(barcode.trim() ? { barcode: barcode.trim() } : {}),
          ...(canStock && stockNumber !== undefined && stockNumber > 0 ? { openingStock: stockNumber, locationId: place } : {}),
        }),
        signal: AbortSignal.timeout(20000),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) return setError(data.error ?? "That did not go through. Tap save again.");
      setSaved((s) => [{ id: data.itemId, name: name.trim(), price: priceNumber ? `GHS ${priceNumber.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "No price yet" }, ...s]);
      const missing = (data.missing ?? []) as string[];
      if (missing.length) {
        setNote(`${name.trim()} is saved, but its ${missing.join(" and ")} did not go in. Open it in Products to add ${missing.length > 1 ? "them" : "it"}.`);
      }
      setName("");
      setPrice("");
      setBarcode("");
      setStock("");
      nameRef.current?.focus();
    } catch {
      setError("We could not reach Ascend just now. Nothing was saved. Tap save again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,560px)_minmax(0,1fr)]">
      <form onSubmit={save} className="flex flex-col gap-4 rounded-[16px] border border-line-brand bg-white px-5 py-[18px]" noValidate>
        <label className="flex flex-col gap-1.5">
          <span className="text-[13.5px] font-semibold text-ink">What is it called?</span>
          <input ref={nameRef} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoFocus placeholder="Like: Milo 400g tin" className={input} />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-[13.5px] font-semibold text-ink">What do you sell it for? (GHS)</span>
          <input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" placeholder="Like: 45.00" className={input} aria-invalid={!!priceProblem} />
          <span className={`text-[12.5px] ${priceProblem ? "text-danger-ink" : "text-neutral-600"}`}>{priceProblem ?? "Leave it empty if you are not sure yet. Ascend never guesses a price."}</span>
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-[13.5px] font-semibold text-ink">Which group does it belong to? (optional)</span>
          <input value={category} onChange={(e) => setCategory(e.target.value)} list="add-one-categories" maxLength={60} placeholder="Like: Drinks" className={input} />
          <datalist id="add-one-categories">
            {categories.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
          <span className="text-[12.5px] text-neutral-600">It stays filled in for the next product, so a run of drinks is quick.</span>
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-[13.5px] font-semibold text-ink">Barcode on the pack (optional)</span>
          <input
            value={barcode}
            onChange={(e) => setBarcode(e.target.value)}
            // A scanner types the code and presses Enter: move on, do not save yet.
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                stockRef.current?.focus();
              }
            }}
            inputMode="numeric"
            maxLength={60}
            autoComplete="off"
            placeholder="Type it, or scan it with your scanner"
            className={`${input} num`}
          />
        </label>
        {canStock && (
          <div className="flex flex-col gap-3 sm:flex-row">
            <label className="flex flex-1 flex-col gap-1.5">
              <span className="text-[13.5px] font-semibold text-ink">How many do you have now? (optional)</span>
              <input ref={stockRef} value={stock} onChange={(e) => setStock(e.target.value)} inputMode="decimal" placeholder="Like: 24" className={input} aria-invalid={!!stockProblem} />
              <span className={`text-[12.5px] ${stockProblem ? "text-danger-ink" : "text-neutral-600"}`}>{stockProblem ?? "Empty means not counted yet, never zero."}</span>
            </label>
            {needsPlace && (
              <label className="flex flex-1 flex-col gap-1.5">
                <span className="text-[13.5px] font-semibold text-ink">Where is this stock?</span>
                <select value={place} onChange={(e) => setPlace(e.target.value)} className={input}>
                  <option value="">Choose a place</option>
                  {places.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <span className="text-[12.5px] text-neutral-600">It stays chosen for the next product.</span>
              </label>
            )}
          </div>
        )}
        {error && <p role="alert" className="rounded-[12px] bg-danger-tint px-3 py-2 text-[13px] text-danger-ink">{error}</p>}
        {note && <p role="status" className="rounded-[12px] bg-gold-light px-3 py-2 text-[13px] text-ink">{note}</p>}
        <button type="submit" className={btn} disabled={busy}>
          {busy ? "Saving your product..." : "Save and add the next"}
        </button>
        <p className="text-[12.5px] text-neutral-600">Free, always. Add a photo from Products whenever you like.</p>
      </form>

      <section className="flex flex-col gap-3 rounded-[16px] border border-line-brand bg-white px-5 py-[18px]" aria-labelledby="added-now">
        <h2 id="added-now" className="font-heading text-[16px] font-bold text-ink-heading">
          {saved.length === 0 ? "Added just now" : `${saved.length} added just now`}
        </h2>
        {saved.length === 0 ? (
          <p className="text-[13px] text-neutral-600">Each product you save shows here. It is on your till straight away, and stays off your Shop until you choose.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-neutral-100">
            {saved.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-3 py-2 text-[13.5px]">
                <span className="min-w-0 truncate font-semibold text-ink">{s.name}</span>
                <span className="num whitespace-nowrap text-neutral-700">{s.price}</span>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap gap-x-5 gap-y-1 border-t border-neutral-100 pt-3">
          {/* A new owner arrives here straight from signup (Onboarding spec
              5.1). Home holds the rest of their road to a first sale. */}
          {saved.length > 0 && (
            <Link href="/dashboard" className="tap inline-flex min-h-[44px] items-center text-[13.5px] font-bold text-teal-700 hover:text-teal-800">
              See my next step
            </Link>
          )}
          <Link href="/products"className="tap inline-flex min-h-[44px] items-center text-[13.5px] font-bold text-teal-700 hover:text-teal-800">
            See my products
          </Link>
          {/* Spec 11: after a save, never inside the form. */}
          {saved.length > 0 && (
            <Link href="/products/add" className="tap inline-flex min-h-[44px] items-center text-[13.5px] font-bold text-teal-700 hover:text-teal-800">
              Have more products to add? Bring a list or photos
            </Link>
          )}
        </div>
      </section>
    </div>
  );
}
