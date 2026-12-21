"use client";

// Picture Sync (20 December 2026): drop a folder of photos, Ascend finds
// which of your products each one is, you check every pair, and only the
// photos you approve go on. Each approved photo uses one Smart Setup unit
// (the first few are free, 0223), once per product. A photo that matches nothing
// can become a new product from what Ascend reads in it. Prices and stock
// are never touched.
//
// Photos are shrunk on the phone before anything is sent, read two at a
// time, and stored only when approved, so skipped photos cost nothing.

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { prepareImage } from "@/lib/images";
import { sureness, type MatchCandidate, type MatchVia } from "@/lib/catalogue/photo-match";

const btn = "tap inline-flex min-h-[48px] items-center justify-center gap-2 rounded-control bg-teal-700 px-5 text-[14.5px] font-bold text-white hover:bg-teal-800 disabled:opacity-60";
const btn2 = "tap inline-flex min-h-[48px] items-center justify-center gap-2 rounded-control border-[1.5px] border-neutral-200 bg-white px-5 text-[14.5px] font-bold text-teal-700 hover:border-teal-brand disabled:opacity-60";
const select = "min-h-[44px] w-full rounded-control border-[1.5px] border-neutral-200 bg-white px-3 text-[16px] text-ink focus:border-teal-700 focus:outline-none sm:text-[14px]";
const MAX_PHOTOS = 200;
const NEW = "__new__";
const SKIP = "__skip__";

interface Suggestion {
  name: string;
  description: string;
  category: string;
}

type Status = "waiting" | "reading" | "ready" | "saving" | "attached" | "created" | "skipped" | "failed";

interface Photo {
  key: string;
  fileName: string;
  previewUrl: string;
  base64: string;
  mediaType: "image/webp" | "image/jpeg";
  status: Status;
  via: MatchVia | null;
  candidates: MatchCandidate[];
  suggestion: Suggestion | null;
  /** A product id, NEW, SKIP or "" (not chosen yet). */
  choice: string;
  note: string | null;
}

const VIA_WORDS: Record<MatchVia, string> = {
  code: "The SKU or barcode in the file name",
  file_name: "The file name",
  photo: "What Ascend read in the photo",
  none: "No match found",
};

async function post(url: string, body: Record<string, unknown>, ms = 60000) {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(ms) });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

export default function PictureSync({
  businessId,
  products,
  unitsLeft,
  aiOn,
}: {
  businessId: string;
  /** Active products with no photo yet. */
  products: Array<{ id: string; name: string }>;
  unitsLeft: number | null;
  aiOn: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [phase, setPhase] = useState<"choose" | "reading" | "review" | "saving" | "done">("choose");
  const [left, setLeft] = useState<number | null>(unitsLeft);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<string | null>(null);

  const names = useMemo(() => new Map(products.map((p) => [p.id, p.name])), [products]);
  const patch = (key: string, p: Partial<Photo>) => setPhotos((all) => all.map((x) => (x.key === key ? { ...x, ...p } : x)));

  async function take(files: File[]) {
    setError(null);
    const images = files.filter((f) => /^image\//.test(f.type) || /\.(jpe?g|png|webp|heic)$/i.test(f.name));
    if (images.length === 0) return setError("Those are not photos. Choose JPG, PNG or WebP pictures of your products.");
    const usable = images.slice(0, MAX_PHOTOS);
    setPhase("reading");
    const prepared: Photo[] = [];
    for (let i = 0; i < usable.length; i += 1) {
      const f = usable[i];
      setProgress(`Shrinking photo ${i + 1} of ${usable.length} on your phone...`);
      const img = await prepareImage(f).catch(() => null);
      if (!img) continue;
      prepared.push({ key: `${i}-${f.name}`, fileName: f.name, previewUrl: img.previewUrl, base64: img.base64, mediaType: img.mediaType, status: "waiting", via: null, candidates: [], suggestion: null, choice: "", note: null });
    }
    if (prepared.length === 0) {
      setPhase("choose");
      setProgress(null);
      return setError("We could not open those photos. HEIC photos from an iPhone open once saved as JPG.");
    }
    setPhotos(prepared);
    if (images.length > MAX_PHOTOS) setError(`We took the first ${MAX_PHOTOS} photos. Bring the rest after these.`);
    await readAll(prepared);
  }

  async function readOne(p: Photo): Promise<void> {
    patch(p.key, { status: "reading" });
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const r = await post("/api/catalogue/photo-sync", { action: "match", businessId, fileName: p.fileName, imageBase64: p.base64, mediaType: p.mediaType }).catch(() => null);
      if (r?.ok) {
        const d = r.data as { via: MatchVia; candidates: MatchCandidate[]; suggestion: Suggestion | null; outOfUnits?: boolean; aiOff?: boolean };
        const top = d.candidates[0];
        const sure = top && (d.via === "code" || d.via === "file_name" || top.score >= 0.6);
        patch(p.key, {
          status: "ready",
          via: d.via,
          candidates: d.candidates,
          suggestion: d.suggestion,
          choice: sure ? top.id : "",
          note: d.outOfUnits ? "Your photo capacity is used up, so Ascend did not read this photo. Choose its product yourself." : d.aiOff ? "Choose its product yourself." : null,
        });
        return;
      }
      // Busy: wait a little and try once more, rather than failing a folder.
      if (r?.status === 429 && attempt === 0) {
        await new Promise((ok) => setTimeout(ok, 20000));
        continue;
      }
      patch(p.key, { status: "ready", via: "none", candidates: [], suggestion: null, choice: "", note: (r?.data as { error?: string })?.error ?? "We could not read this photo. Choose its product yourself, or skip it." });
      return;
    }
  }

  async function readAll(list: Photo[]) {
    let next = 0;
    let done = 0;
    const worker = async () => {
      while (next < list.length) {
        const p = list[next++];
        await readOne(p);
        done += 1;
        setProgress(`Finding your products in the photos: ${done} of ${list.length}...`);
      }
    };
    setProgress(`Finding your products in the photos: 0 of ${list.length}...`);
    await Promise.all([worker(), worker()]);
    setProgress(null);
    setPhase("review");
  }

  const chosenBy = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of photos) if (p.choice && p.choice !== NEW && p.choice !== SKIP) m.set(p.choice, p.key);
    return m;
  }, [photos]);

  const toAttach = photos.filter((p) => p.status === "ready" && p.choice && p.choice !== SKIP);
  const needsChoice = photos.filter((p) => p.status === "ready" && !p.choice).length;

  async function saveAll() {
    setError(null);
    setPhase("saving");
    let unitsGone = false;
    for (let i = 0; i < toAttach.length; i += 1) {
      const p = toAttach[i];
      if (unitsGone) break;
      setProgress(`Putting photo ${i + 1} of ${toAttach.length} on its product...`);
      patch(p.key, { status: "saving" });
      const up = await post("/api/catalogue/photo", { businessId, imageBase64: p.base64, mediaType: p.mediaType }, 30000).catch(() => null);
      const url = (up?.data as { url?: string })?.url;
      if (!up?.ok || !url) {
        patch(p.key, { status: "failed", note: (up?.data as { error?: string })?.error ?? "This photo did not upload. Try it again." });
        continue;
      }
      if (p.choice === NEW) {
        const s = p.suggestion!;
        const r = await post("/api/shop/catalogue", { businessId, name: s.name, description: s.description, category: s.category, photoUrl: url, media: [url], aiSuggestion: s, shopVisible: false }).catch(() => null);
        if (r?.ok) {
          patch(p.key, { status: "created", note: `Added as ${s.name}, with no price yet.` });
          setLeft((l) => (l === null ? l : Math.max(0, l - 1)));
        } else patch(p.key, { status: "failed", note: (r?.data as { error?: string })?.error ?? "We could not make this product. Try it again." });
        continue;
      }
      const r = await post("/api/catalogue/photo-sync", {
        action: "attach",
        businessId,
        itemId: p.choice,
        photoUrl: url,
        description: p.suggestion?.description ?? "",
        category: p.suggestion?.category ?? "",
      }).catch(() => null);
      if (r?.ok) {
        const d = r.data as { left?: number | null; filled?: { description: boolean } };
        patch(p.key, { status: "attached", note: d.filled?.description ? "Its empty description was filled in too." : null });
        if (typeof d.left === "number") setLeft(d.left);
      } else if (r?.status === 402) {
        unitsGone = true;
        patch(p.key, { status: "ready", note: "Your photo capacity ran out before this one." });
        setLeft(0);
      } else {
        patch(p.key, { status: "failed", note: (r?.data as { error?: string })?.error ?? "We could not attach this photo. Try it again." });
      }
    }
    setProgress(null);
    setPhase(unitsGone ? "review" : "done");
    if (unitsGone) setError("Your photo capacity is used up. The photos still waiting stay here: get more capacity, then attach them.");
  }

  const attached = photos.filter((p) => p.status === "attached").length;
  const created = photos.filter((p) => p.status === "created").length;
  const failed = photos.filter((p) => p.status === "failed");

  if (phase === "choose") {
    return (
      <section className="flex max-w-[720px] flex-col gap-4 rounded-[16px] border border-line-brand bg-white px-5 py-5">
        <div className="flex flex-col gap-1.5">
          <h2 className="font-heading text-[22px] font-bold leading-tight text-ink-heading">
            {products.length === 0 ? "Every product has a photo." : `${products.length.toLocaleString("en-GB")} of your products have no photo.`}
          </h2>
          <p className="text-[14px] text-neutral-700">
            Choose their photos, as many as {MAX_PHOTOS} at a time, in any order and with any names. Ascend finds which product each one is. You check every pair before anything
            changes.
          </p>
        </div>
        <input
          ref={input}
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp,image/heic,.heic"
          className="sr-only"
          aria-label="Choose your product photos"
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = "";
            if (files.length) void take(files);
          }}
        />
        <button type="button" className={`${btn} self-start`} disabled={products.length === 0} onClick={() => input.current?.click()}>
          Choose my product photos
        </button>
        <ul className="flex flex-col gap-1 text-[13px] text-neutral-700">
          <li>Photos named by SKU or barcode, like 6001234500017.jpg, match straight away.</li>
          <li>Each photo you approve uses one photo product. {left === null ? "" : left > 0 ? `${left.toLocaleString("en-GB")} left.` : "You have none left."}</li>
          <li>A photo that matches nothing can become a new product. Prices and stock are never changed.</li>
        </ul>
        {left !== null && left <= 0 && (
          <Link href="/billing/get/smart_setup_10" className="tap inline-flex min-h-[44px] items-center self-start text-[13.5px] font-bold text-teal-700 hover:text-teal-800">
            Get more photo products
          </Link>
        )}
        {!aiOn && <p className="text-[13px] text-neutral-700">Photo reading is off on this site, so only file names are matched. You can choose the rest yourself.</p>}
        {error && <p role="alert" className="rounded-[12px] bg-danger-tint px-3 py-2 text-[13px] text-danger-ink">{error}</p>}
      </section>
    );
  }

  return (
    <div className="flex max-w-[860px] flex-col gap-3">
      {progress && (
        <p role="status" aria-live="polite" className="rounded-[12px] bg-teal-50 px-3.5 py-2.5 text-[13.5px] font-semibold text-teal-800">
          {progress}
        </p>
      )}
      {phase === "done" && (
        <section className="flex flex-col gap-2 rounded-[16px] border border-line-brand bg-white px-5 py-[18px]">
          <h2 className="font-heading text-[20px] font-bold text-ink-heading">
            {attached === 1 ? "1 photo is on its product." : `${attached.toLocaleString("en-GB")} photos are on their products.`}
          </h2>
          <p className="text-[13.5px] text-neutral-700">
            {created > 0 ? `${created} new product${created === 1 ? "" : "s"} made from photos, with no price yet: add prices in Products. ` : ""}
            {failed.length > 0 ? `${failed.length} did not go on; they are listed below.` : ""}
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Link href="/products" className={btn}>
              See my products
            </Link>
            <button type="button" className={btn2} onClick={() => window.location.reload()}>
              Match more photos
            </button>
          </div>
        </section>
      )}
      {phase === "review" && (
        <section className="flex flex-col gap-2 rounded-[16px] border border-line-brand bg-white px-5 py-[18px]">
          <h2 className="font-heading text-[18px] font-bold text-ink-heading">Check each pair</h2>
          <p className="text-[13.5px] text-neutral-700">
            {toAttach.length} ready to go on{needsChoice ? `, ${needsChoice} waiting for you to choose` : ""}. Only the ones you keep use a photo product
            {left === null ? "." : `: ${left.toLocaleString("en-GB")} left.`}
          </p>
          {error && <p role="alert" className="rounded-[12px] bg-gold-light px-3 py-2 text-[13px] text-ink">{error}</p>}
          {left !== null && left < toAttach.length && (
            <Link href="/billing/get/smart_setup_100" className="tap inline-flex min-h-[44px] items-center self-start text-[13.5px] font-bold text-teal-700 hover:text-teal-800">
              You have {left} left for {toAttach.length} photos. Get more capacity
            </Link>
          )}
          <button type="button" className={`${btn} self-start`} disabled={toAttach.length === 0} onClick={saveAll}>
            {toAttach.length === 1 ? "Put this photo on its product" : `Put these ${toAttach.length} photos on their products`}
          </button>
        </section>
      )}

      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {photos.map((p) => {
          const others = new Set(Array.from(chosenBy.entries()).filter(([, k]) => k !== p.key).map(([id]) => id));
          const editable = p.status === "ready" && phase === "review";
          const top = p.candidates[0];
          return (
            <li key={p.key} className="flex gap-3 rounded-[16px] border border-line-brand bg-white p-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.previewUrl} alt={`Photo ${p.fileName}`} width={88} height={88} className="h-[88px] w-[88px] flex-none rounded-[12px] bg-neutral-100 object-cover" />
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <span className="truncate text-[12px] text-neutral-600">{p.fileName}</span>
                {p.status === "waiting" || p.status === "reading" ? (
                  <span className="text-[13px] text-neutral-700">{p.status === "reading" ? "Looking for this product..." : "Next in line"}</span>
                ) : p.status === "attached" || p.status === "created" ? (
                  <span className="text-[13.5px] font-semibold text-teal-800">
                    {p.status === "attached" ? `On ${names.get(p.choice) ?? "its product"}` : p.note}
                    {p.status === "attached" && p.note ? <span className="block text-[12.5px] font-normal text-neutral-700">{p.note}</span> : null}
                  </span>
                ) : p.status === "saving" ? (
                  <span className="text-[13px] text-neutral-700">Putting it on...</span>
                ) : (
                  <>
                    {p.suggestion && <span className="text-[12.5px] text-neutral-700">Ascend sees: {p.suggestion.name}</span>}
                    <label className="flex flex-col gap-1">
                      <span className="sr-only">Which product is this?</span>
                      <select className={select} value={p.choice} disabled={!editable} onChange={(e) => patch(p.key, { choice: e.target.value })}>
                        <option value="">Which product is this?</option>
                        {p.candidates.filter((c) => !others.has(c.id)).map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} ({sureness(c.score)})
                          </option>
                        ))}
                        {p.suggestion && <option value={NEW}>Make it a new product: {p.suggestion.name}</option>}
                        <option value={SKIP}>Skip this photo</option>
                        <optgroup label="All products with no photo">
                          {products
                            .filter((x) => !others.has(x.id) && !p.candidates.some((c) => c.id === x.id))
                            .map((x) => (
                              <option key={x.id} value={x.id}>
                                {x.name}
                              </option>
                            ))}
                        </optgroup>
                      </select>
                    </label>
                    {top && p.via && p.choice === top.id && <span className="text-[12px] text-neutral-600">Matched by: {VIA_WORDS[p.via]}</span>}
                    {p.note && <span className={`text-[12.5px] ${p.status === "failed" ? "text-danger-ink" : "text-neutral-700"}`}>{p.note}</span>}
                  </>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
