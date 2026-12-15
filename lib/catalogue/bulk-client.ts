// The browser's side of POST /api/catalogue/bulk, shared by the Products
// list and Categories so both change products the same way.

export type BulkChange = { kind: "category"; value: string | null } | { kind: "shop"; visible: boolean } | { kind: "active"; active: boolean };

export async function bulkPost(businessId: string, body: Record<string, unknown>) {
  const res = await fetch("/api/catalogue/bulk", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ businessId, ...body }),
    signal: AbortSignal.timeout(60000),
  });
  const out = await res.json().catch(() => ({}));
  // The code travels with the message, so a page can tell "your Shop is not
  // open yet" (lib/shop/opening.ts) from a failure.
  if (!res.ok) throw Object.assign(new Error(out.error ?? "That did not go through. Tap again."), { code: out.code as string | undefined });
  return out;
}

/** The ids of every product matching the Products list's filters (up to 5,000). */
export async function matchIds(businessId: string, filters: Record<string, string>): Promise<{ ids: string[]; total: number }> {
  const out = await bulkPost(businessId, { action: "match", filters });
  return { ids: out.ids as string[], total: Number(out.total) };
}

/** Sends one change in batches. The first 50 go alone; if the server
 *  changes them in one call (0201), the rest go 1,000 at a time,
 *  otherwise 50 at a time. `progress` hears how many have been sent.
 *  On a failure part way, the error carries how many were done. */
export async function applyInBatches(
  businessId: string,
  ids: string[],
  change: BulkChange,
  progress?: (sent: number, total: number) => void
): Promise<{ done: number; failed: number }> {
  let done = 0;
  let failed = 0;
  let size = 50;
  for (let i = 0; i < ids.length; ) {
    const batch = ids.slice(i, i + size);
    progress?.(Math.min(i + batch.length, ids.length), ids.length);
    let out;
    try {
      out = await bulkPost(businessId, { action: "apply", ids: batch, change });
    } catch (e) {
      throw Object.assign(new Error(e instanceof Error ? e.message : "That did not go through."), { done, code: (e as { code?: string }).code });
    }
    done += Number(out.done ?? 0);
    failed += Array.isArray(out.failed) ? out.failed.length : 0;
    i += batch.length;
    size = out.mode === "bulk" ? 1000 : 50;
  }
  return { done, failed };
}

/** True when a save was held because the Shop is not open yet. */
export function needsOpening(e: unknown): boolean {
  return (e as { code?: string } | null)?.code === "shop_not_open";
}
