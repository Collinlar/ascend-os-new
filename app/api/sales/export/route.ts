// The free export of the Sales register (Sales spec v1.0, 6.2: ordinary
// export is never sold). One CSV row per sale, with the same period, place,
// view, search and filters as the page. Read only: building it changes no
// record.
//
// Owners and accountants (data.export), as every export is. A member limited
// to some places exports only the place the page shows them.

import { NextRequest, NextResponse } from "next/server";
import { currentPersonId } from "@/lib/auth/session";
import { activeMembership } from "@/lib/auth/active-business";
import { resolveAuthority } from "@/lib/authority/context";
import { withAuthority } from "@/lib/authority/with-authority";
import { currentWorkspace } from "@/lib/nav/workspace";
import { resolveSalesPeriod, todayInAccra } from "@/lib/sales/period";
import { exportRows, loadAttention, readFilters, VIEWS } from "@/lib/sales/workspace";

export const dynamic = "force-dynamic";

const MAX_ROWS = 50000;
const DEFINITION = "Sales register v1 (earned sales; payment state from obligations and allocations)";

const cell = (v: string | number | null | undefined) => {
  const s = v === null || v === undefined ? "" : String(v);
  // Keep a leading =, +, - or @ from being read as a spreadsheet formula.
  const safe = /^[=+\-@\t\r]/.test(s) && !/^-?\d/.test(s) ? `'${s}` : s;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

async function handleGET(request: NextRequest) {
  const personId = await currentPersonId();
  if (!personId) {
    return NextResponse.json({ error: "Your session timed out. Verify your WhatsApp number to continue." }, { status: 401 });
  }
  const membership = await activeMembership<{ business_id: string }>(personId, "business_id");
  if (!membership) return NextResponse.json({ error: "You do not have access to a business yet." }, { status: 403 });
  const ctx = await resolveAuthority(personId, membership.business_id);
  if (!ctx.active || !(ctx.permissions.has("data.export") || ctx.permissions.has("*"))) {
    return NextResponse.json({ error: "Exports are for the owner and the accountant. Ask the owner." }, { status: 403 });
  }
  const workspace = await currentWorkspace().catch(() => null);
  if (!workspace || workspace.businessId !== membership.business_id) {
    return NextResponse.json({ error: "Your session timed out. Verify your WhatsApp number to continue." }, { status: 401 });
  }

  const sp = Object.fromEntries(request.nextUrl.searchParams.entries());
  const filters = readFilters(sp);
  const queue = filters.view !== "all" && filters.view !== "returned";
  const period = resolveSalesPeriod(queue && !sp.period ? { period: "all" } : sp);
  // The place filter is the workspace's own, so a member limited to one
  // place can never ask for another.
  const placeId = workspace.placeFilter;
  const placeName = placeId ? workspace.places.find((p) => p.id === placeId)?.name ?? "This place" : "All places";
  const attention = queue ? await loadAttention(workspace.businessId, placeId) : null;
  if (queue && !attention) {
    return NextResponse.json({ error: "We could not build the export just now. Try again in a moment." }, { status: 503 });
  }

  const generated = new Date();
  const lines: string[] = [
    cell(`Ascend Sales export, ${placeName}, ${period.label}, ${VIEWS.find((v) => v.key === filters.view)?.label ?? "All sales"}${filters.q ? `, search "${filters.q}"` : ""}`),
    cell(`Made ${generated.toLocaleString("en-GB", { timeZone: "Africa/Accra" })} Accra time. ${DEFINITION}.`),
    "",
    ["Date", "Time", "Reference", "Customer", "Channel", "Till or phone", "Items", "Payment", "State", "Currency", "Amount"].join(","),
  ];
  try {
    for await (const chunk of exportRows(workspace.businessId, period, placeId, filters, attention, MAX_ROWS)) {
      if (chunk.stopped) {
        lines.push(cell(`Stopped at ${MAX_ROWS.toLocaleString("en-GB")} sales. Export a shorter period for the rest.`));
        break;
      }
      for (const r of chunk.rows) {
        const d = new Date(r.at);
        lines.push(
          [
            d.toLocaleDateString("en-CA", { timeZone: "Africa/Accra" }),
            d.toLocaleTimeString("en-GB", { timeZone: "Africa/Accra", hour: "2-digit", minute: "2-digit" }),
            r.reference,
            r.customer ?? "Walk-in / not recorded",
            r.channelLabel,
            r.device ?? "",
            r.items,
            r.pay.text,
            r.status,
            r.currency,
            r.total.toFixed(2),
          ]
            .map(cell)
            .join(",")
        );
      }
    }
  } catch {
    return NextResponse.json({ error: "We could not build the export just now. Try again in a moment." }, { status: 503 });
  }

  const name = `ascend-sales-${period.from ?? "all-dates"}-to-${period.to ?? todayInAccra()}.csv`;
  return new NextResponse(`﻿${lines.join("\r\n")}\r\n`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "no-store",
    },
  });
}

export const GET = withAuthority("sales/export", "GET", handleGET);
