"use client";

// Editing one product from the Products list: its photo, name, price,
// category, barcode, low-stock warning and, with Shop, how it shows
// online. Moved out of the old ProductManager unchanged in what it saves
// (PATCH /api/catalogue/items); stock changes now live in Inventory.

import { useRef, useState } from "react";
import BarcodeCapture from "./BarcodeCapture";
import { prepareImage } from "@/lib/images";
import type { CatalogueRow } from "@/lib/catalogue/page";

export default function ProductEditor({
  businessId,
  row,
  sellsOnline,
  onSaved,
  onClose,
}: {
  businessId: string;
  row: CatalogueRow;
  sellsOnline: boolean;
  /** held: saved, but kept off a Shop that is not open yet (lib/shop/opening.ts). */
  onSaved: (row: CatalogueRow, note?: string, held?: boolean) => void;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState(row.name);
  const [price, setPrice] = useState(row.price === null ? "" : String(row.price));
  const [barcode, setBarcode] = useState(row.barcode ?? "");
  const [description, setDescription] = useState(row.description ?? "");
  const [details, setDetails] = useState({ use: row.details?.use ?? "", inside: row.details?.inside ?? "", goodFor: row.details?.goodFor ?? "" });
  const [category, setCategory] = useState(row.category ?? "");
  const [lowStock, setLowStock] = useState(row.lowStockThreshold === null ? "" : String(row.lowStockThreshold));
  const [shopVisible, setShopVisible] = useState(row.shopVisible ?? false);
  const [shopPrice, setShopPrice] = useState(row.shopPriceOverride === null ? "" : String(row.shopPriceOverride));
  const [sizes, setSizes] = useState(row.sizes.map((s, i) => ({ key: i + 1, id: s.id as string | null, name: s.name, delta: s.priceDelta ? String(s.priceDelta) : "" })));
  const [newPhoto, setNewPhoto] = useState<{ base64: string; mediaType: string; preview: string } | null>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const [scanning, setScanning] = useState(false);

  async function saveEdit(row: CatalogueRow) {
    if (name.trim().length < 2) {
      setError("Give the product a name your customers will recognise.");
      return;
    }
    const shopChanged = shopVisible !== (row.shopVisible ?? false) || shopPrice !== (row.shopPriceOverride === null ? "" : String(row.shopPriceOverride));
    setBusy(true);
    setError(null);
    let note: string | undefined;
    try {
      let photoUrl: string | undefined;
      if (newPhoto) {
        const up = await fetch("/api/catalogue/photo", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ businessId, imageBase64: newPhoto.base64, mediaType: newPhoto.mediaType }),
        });
        const upData = await up.json().catch(() => null);
        if (up.ok && upData?.url) photoUrl = upData.url;
        else note = "The new picture did not upload. Everything else saved.";
      }
      const res = await fetch("/api/catalogue/items", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessId,
          itemId: row.itemId,
          name: name.trim(),
          category: category.trim() === "" ? null : category.trim(),
          // Sent only when it changed, so editing a name never needs the right to change prices.
          ...(price !== (row.price === null ? "" : String(row.price)) && price !== "" ? { price: Number(price) } : {}),
          barcode: barcode.trim() === "" ? null : barcode.trim(),
          lowStockThreshold: lowStock.trim() === "" ? null : Number(lowStock),
          ...(photoUrl ? { photoUrl } : {}),
          ...(sellsOnline
            ? {
                description: description.trim() === "" ? null : description.trim(),
                details,
                // Where it sells is sent only when changed here, so editing a
                // price never lists a product on the Shop by itself.
                ...(shopChanged ? { shopVisible, shopPriceOverride: shopPrice.trim() === "" ? null : Number(shopPrice) } : {}),
                sizes: sizes.filter((s) => s.name.trim()).map((s) => ({ id: s.id, name: s.name.trim(), priceDelta: s.delta.trim() === "" ? 0 : Number(s.delta) })),
              }
            : {}),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error ?? "We could not save that. Tap save again.");
        return;
      }
      const held = data?.code === "shop_not_open";
      onSaved(
        {
          ...row,
          name: name.trim(),
          description: sellsOnline ? (description.trim() === "" ? null : description.trim()) : row.description,
          details: sellsOnline ? { use: details.use.trim(), inside: details.inside.trim(), goodFor: details.goodFor.trim() } : row.details,
          category: category.trim() === "" ? null : category.trim(),
          price: price === "" ? row.price : Number(price),
          barcode: barcode.trim() === "" ? null : barcode.trim(),
          lowStockThreshold: lowStock.trim() === "" ? null : Number(lowStock),
          photoUrl: photoUrl ?? row.photoUrl,
          shopVisible: held ? false : sellsOnline && shopChanged ? shopVisible : row.shopVisible,
          shopPriceOverride: sellsOnline && shopChanged ? (shopPrice.trim() === "" ? null : Number(shopPrice)) : row.shopPriceOverride,
          sizes: Array.isArray(data?.sizes) ? data.sizes : row.sizes,
        },
        note,
        held
      );
    } catch {
      setError("We could not reach Ascend just now. Tap save again in a moment.");
    } finally {
      setBusy(false);
    }
  }

  async function toggleActive(row: CatalogueRow) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/catalogue/items", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ businessId, itemId: row.itemId, active: !row.active }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error ?? "We could not change that. Tap again.");
        return;
      }
      onSaved({ ...row, active: !row.active }, row.active ? `${row.name} is archived. Past sales keep it; find it under Archived.` : `${row.name} is selling again.`);
    } catch {
      setError("We could not reach Ascend just now. Tap again in a moment.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <input
        ref={photoInput}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          const prepared = await prepareImage(file).catch(() => null);
          if (!prepared) {
            setError("That photo could not be opened. Try another.");
            return;
          }
          setNewPhoto({ base64: prepared.base64, mediaType: prepared.mediaType, preview: prepared.previewUrl });
        }}
      />
      {scanning && (
        <BarcodeCapture
          title="Scan this product"
          onClose={() => setScanning(false)}
          onCapture={(code) => {
            setBarcode(code.trim());
            setScanning(false);
          }}
        />
      )}
        <div className="space-y-3 border-t border-line-soft bg-surface px-[22px] py-4">
          {/* Photo, replaceable. A blurred shot used to be permanent. */}
          <div className="flex items-center gap-3">
            {newPhoto?.preview ?? row.photoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={newPhoto?.preview ?? (row.photoUrl as string)}
                alt=""
                className="h-16 w-16 rounded-panel object-cover"
              />
            ) : (
              <span className="flex h-16 w-16 items-center justify-center rounded-panel bg-light-grey text-xs text-ink-muted">
                No photo
              </span>
            )}
            <button
              type="button"
              onClick={() => {
                photoInput.current?.click();
              }}
              className="tap rounded-control border border-line px-4 py-2 text-sm font-medium text-ink"
            >
              {row.photoUrl ? "Change photo" : "Add a photo"}
            </button>
          </div>

          <div>
            <label className="text-xs text-ink-muted">Name</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="What your customers call it"
              className="mt-1 w-full rounded-control border border-line px-3 py-2 focus:border-teal focus:outline-none"
            />
          </div>

          <div className="flex gap-2">
            <div className="flex-1">
              <label className="text-xs text-ink-muted">Price in GHS</label>
              <input
                value={price}
                onChange={(e) => setPrice(onlyNumeric(e.target.value))}
                inputMode="decimal"
                placeholder="What do you charge?"
                className="num mt-1 w-full rounded-control border border-line px-3 py-2 focus:border-teal focus:outline-none"
              />
            </div>
            <div className="flex-1">
              <label className="text-xs text-ink-muted">Group</label>
              <input
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="Drinks, Soap"
                className="mt-1 w-full rounded-control border border-line px-3 py-2 focus:border-teal focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="text-xs text-ink-muted">
              Barcode, the number under the bars
            </label>
            <div className="mt-1 flex gap-2">
              <input
                value={barcode}
                onChange={(e) => setBarcode(e.target.value.trim())}
                inputMode="numeric"
                placeholder="Scan or type it so the till can find this"
                className="num flex-1 rounded-control border border-line px-3 py-2 focus:border-teal focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setScanning(true)}
                className="tap shrink-0 rounded-control border border-teal px-4 text-sm font-semibold text-teal-dark"
              >
                Scan
              </button>
            </div>
          </div>

          <div>
            <label className="text-xs text-ink-muted">
              Warn me when the shelf drops to
            </label>
            <input
              value={lowStock}
              onChange={(e) => setLowStock(onlyNumeric(e.target.value))}
              inputMode="decimal"
              placeholder="Leave empty for no warning"
              className="num mt-1 w-full rounded-control border border-line px-3 py-2 focus:border-teal focus:outline-none"
            />
          </div>

          {/* Only a business with Shop sees any of this. */}
          {sellsOnline && (
            <div className="space-y-3 rounded-panel bg-light-grey p-3">
              <p className="text-[11px] font-semibold uppercase tracking-eyebrow text-teal-dark">
                On your Shop
              </p>

              <label className="flex items-start gap-3">
                <input
                  type="checkbox"
                  checked={shopVisible}
                  onChange={(e) => setShopVisible(e.target.checked)}
                  className="mt-1 h-5 w-5 shrink-0 accent-teal"
                />
                <span className="text-sm text-ink">
                  Show this on my Shop
                  <span className="block text-xs text-ink-muted">
                    Turn it off to keep selling at the counter without
                    listing it online.
                  </span>
                </span>
              </label>

              <div>
                <label className="text-xs text-ink-muted">
                  Shop price, if it differs from the counter
                </label>
                <input
                  value={shopPrice}
                  onChange={(e) => setShopPrice(onlyNumeric(e.target.value))}
                  inputMode="decimal"
                  placeholder="Leave empty to use the same price"
                  className="num mt-1 w-full rounded-control border border-line px-3 py-2 focus:border-teal focus:outline-none"
                />
              </div>

              {/* Sizes (decision 6): 250ml and 500ml, S, M and L. They
                  share this product's stock. */}
              <div>
                <p className="text-xs text-ink-muted">Sizes customers choose from</p>
                <div className="mt-1 space-y-2">
                  {sizes.map((s) => (
                    <div key={s.key} className="flex items-center gap-2">
                      <input
                        value={s.name}
                        onChange={(e) => setSizes((prev) => prev.map((x) => (x.key === s.key ? { ...x, name: e.target.value } : x)))}
                        placeholder="250ml, Large, 1B"
                        maxLength={40}
                        aria-label="Size name"
                        className="min-w-0 flex-1 rounded-control border border-line px-3 py-2 text-sm focus:border-teal focus:outline-none"
                      />
                      <input
                        value={s.delta}
                        onChange={(e) => setSizes((prev) => prev.map((x) => (x.key === s.key ? { ...x, delta: e.target.value.replace(/[^\d.-]/g, "") } : x)))}
                        inputMode="decimal"
                        placeholder="+ GHS 0"
                        aria-label={`Extra price for ${s.name || "this size"}`}
                        className="num w-24 rounded-control border border-line px-3 py-2 text-sm focus:border-teal focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setSizes((prev) => prev.filter((x) => x.key !== s.key))}
                        aria-label={`Remove ${s.name || "this size"}`}
                        className="tap rounded-control px-2 text-lg font-bold text-ink-muted"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                  {sizes.length < 12 && (
                    <button
                      type="button"
                      onClick={() => setSizes((prev) => [...prev, { key: Date.now(), id: null, name: "", delta: "" }])}
                      className="tap text-sm font-semibold text-teal-dark"
                    >
                      {sizes.length ? "Add another size" : "Add sizes"}
                    </button>
                  )}
                  {sizes.length > 0 && (
                    <p className="text-[11.5px] text-ink-muted">
                      The extra price is added to the shop price. Customers must pick a size. Sizes share this product&rsquo;s stock.
                    </p>
                  )}
                </div>
              </div>

              <div>
                <label className="text-xs text-ink-muted">
                  What customers read online
                </label>
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={3}
                  placeholder="A line or two about it"
                  className="mt-1 w-full resize-y rounded-control border border-line px-3 py-2 text-sm focus:border-teal focus:outline-none"
                />
              </div>

              {/* Each shows on the product page only when filled. */}
              {(
                [
                  ["use", "How to use it (optional)", "Like: apply from roots to ends, leave 15 minutes, rinse"],
                  ["inside", "What is inside (optional)", "Like: raw shea butter, coconut oil, aloe vera"],
                  ["goodFor", "Good for (optional)", "Like: natural, relaxed and braided hair"],
                ] as Array<["use" | "inside" | "goodFor", string, string]>
              ).map(([key, label, hint]) => (
                <div key={key}>
                  <label className="text-xs text-ink-muted" htmlFor={`detail-${key}`}>
                    {label}
                  </label>
                  <textarea
                    id={`detail-${key}`}
                    value={details[key]}
                    onChange={(e) => setDetails({ ...details, [key]: e.target.value.slice(0, 600) })}
                    rows={2}
                    placeholder={hint}
                    className="mt-1 w-full resize-y rounded-control border border-line px-3 py-2 text-sm focus:border-teal focus:outline-none"
                  />
                </div>
              ))}
            </div>
          )}

          {error && <p role="alert" className="rounded-[12px] bg-danger-tint px-3 py-2 text-[13px] text-danger-ink">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => saveEdit(row)}
              disabled={busy}
              className="tap min-h-[44px] rounded-control bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              {busy ? "Saving your product..." : "Save this product"}
            </button>
            <button
              onClick={() => toggleActive(row)}
              disabled={busy}
              className="tap rounded-control border border-line px-3 py-2 text-sm font-medium text-ink"
            >
              {row.active ? "Archive this product" : "Bring it back"}
            </button>
            <button
              onClick={onClose}
              className="tap px-3 py-2 text-sm font-medium text-ink-muted"
            >
              Cancel
            </button>
          </div>
        </div>
  
    </>
  );
}

function onlyNumeric(value: string): string {
  return value.replace(/[^0-9.]/g, "");
}
