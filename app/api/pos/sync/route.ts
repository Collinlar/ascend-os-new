// POS terminal sync endpoint. The device posts its dependency-ordered
// outbox; each item is applied idempotently and receives a stable server
// mapping (POS §18.1, POS-SYN-001..006).
//
// Business and location come from the authenticated device, never from the
// request body: a terminal can only ever write to the business it was
// paired with (POS-SYN-003).

import { NextRequest, NextResponse } from "next/server";
import { authenticateDevice } from "@/lib/pos/device-auth";
import { applySyncItems, type SyncItem } from "@/lib/pos/apply-sync";
import { supabaseServer } from "@/lib/supabase";
import { withAuthority } from "@/lib/authority/with-authority";


async function handlePOST(request: NextRequest) {
  const device = await authenticateDevice(request);
  if (!device) {
    // A revoked or unknown till must stop, not retry forever.
    return NextResponse.json(
      { error: "This till is no longer active. Ask the owner to set it up again." },
      { status: 401 }
    );
  }

  let batch: {
    items: SyncItem[];
    // What the till believes it has issued and still holds. Compared with
    // what the server actually received, this is what turns lost sales
    // from silent into reported (POS-013).
    watermark?: { receiptSeqHigh?: number; pendingCount?: number };
  };
  try {
    batch = await request.json();
  } catch {
    return NextResponse.json(
      { error: "That did not go through. Check the sync package and tap retry." },
      { status: 400 }
    );
  }

  const results = await applySyncItems(device, batch.items ?? []);

  // Recorded after the batch, so the counts reflect what just landed.
  let health: unknown = null;
  if (batch.watermark) {
    try {
      const { data } = await supabaseServer().rpc("record_device_watermark", {
        p: {
          device_id: device.deviceId,
          receipt_seq_high: batch.watermark.receiptSeqHigh ?? 0,
          pending_count: batch.watermark.pendingCount ?? 0,
        },
      });
      health = data ?? null;
    } catch {
      // A watermark is a report about the till, never a condition of
      // accepting its sales. Losing it must not fail the sync.
    }
  }

  return NextResponse.json({
    results,
    leaseExpiresAt: device.leaseExpiresAt,
    health,
  });
}

export const POST = withAuthority("pos/sync", "POST", handlePOST);
