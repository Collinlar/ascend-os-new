// Free exports from Money (Ascend Money spec v1.0, sections 6 and 12.2;
// MO48): the same records, period, place and filters the page shows, as CSV.
//
//   ?what=transactions   money that moved (cash basis) in the period, with
//                        the direction filter; one row per movement
//   ?what=bills          bills and unpaid supplier deliveries as of today, or
//                        as of ?asof (a past day)
//   ?what=owed           what customers owe, as of today
//
// Owners and accountants (data.export), as every export is. The place is the
// workspace's own, so a member limited to one place never exports another.
// Read only.

import { NextRequest, NextResponse } from "next/server";
import { currentPersonId } from "@/lib/auth/session";
import { activeMembership } from "@/lib/auth/active-business";
import { resolveAuthority } from "@/lib/authority/context";
import { withAuthority } from "@/lib/authority/with-authority";
import { currentWorkspace } from "@/lib/nav/workspace";
import { METHOD_LABEL } from "@/lib/reporting/home";
import { KIND_LABEL, loadCategoryLabels, loadMovements, loadOwed, loadSupplierDebts } from "@/lib/reporting/money";
import { loadBills } from "@/lib/reporting/money-bills";
import { resolvePeriod, todayInAccra } from "@/lib/reporting/money-period";
import { supabaseServer } from "@/lib/supabase";
import { movementLabel, sureness } from "@/components/money/parts";

export const dynamic = "force-dynamic";

const PAGE = 500;
const MAX_ROWS = 50000;

const cell = (v: string | number | null | undefined) => {
  const s = v === null || v === undefined ? "" : String(v);
  // Keep a leading =, +, - or @ from being read as a spreadsheet formula.
  const safe = /^[=+\-@\t\r]/.test(s) && !/^-?\d/.test(s) ? `'${s}` : s;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
const row = (xs: Array<string | number | null | undefined>) => xs.map(cell).join(",");
const accraDay = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "Africa/Accra" });
const accraTime = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { timeZone: "Africa/Accra", hour: "2-digit", minute: "2-digit" });

const BILL_STATE: Record<string, string> = {
  outstanding: "Not paid yet",
  part_paid: "Part paid",
  overdue: "Overdue",
  disputed: "Disputed",
  paid: "Paid",
  cancelled: "Cancelled",
};

async function handleGET(request: NextRequest) {
  const personId = await currentPersonId();
  if (!personId) return NextResponse.json({ error: "Your session timed out. Verify your WhatsApp number to continue." }, { status: 401 });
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
  const what = sp.what;
  const b = workspace.businessId;
  const place = workspace.placeFilter;
  const placeName = place ? workspace.places.find((p) => p.id === place)?.name ?? "This place" : "All places";
  const placeOf = new Map(workspace.places.map((p) => [p.id, p.name]));
  const today = todayInAccra();
  const made = `Made ${new Date().toLocaleString("en-GB", { timeZone: "Africa/Accra" })} Accra time.`;
  const lines: string[] = [];
  let name = "";

  try {
    if (what === "transactions") {
      const period = resolvePeriod(sp, today);
      const dir = sp.dir === "in" || sp.dir === "out" ? sp.dir : null;
      const categories = await loadCategoryLabels(b);
      lines.push(cell(`Ascend Money transactions, ${placeName}, ${period.label}${dir ? (dir === "in" ? ", money in" : ", money out") : ""}`));
      lines.push(cell(`${made} Recorded money that moved (cash basis). Payouts from MoMo or card to your bank are not money in again. Amounts owed are not here.`));
      lines.push("");
      lines.push(row(["Date", "Time", "Activity", "Kind", "Category", "Customer or payee", "How", "How sure", "Place", "Reference", "Currency", "Amount"]));
      const refs = new Map<string, string>();
      let before: string | null = null;
      let count = 0;
      for (;;) {
        const rows = await loadMovements(b, period.from, period.to, { place, direction: dir, before, limit: PAGE });
        if (!rows) throw new Error("movements");
        if (rows.length) {
          const { data } = await supabaseServer().from("financial_event").select("id, reference:detail->>reference").in("id", rows.map((r) => r.id));
          for (const x of data ?? []) if (x.reference) refs.set(x.id as string, String(x.reference));
        }
        for (const r of rows) {
          lines.push(
            row([
              accraDay(r.at),
              accraTime(r.at),
              movementLabel({ ...r, customerName: null, counterparty: null }, categories),
              KIND_LABEL[r.kind] ?? r.kind,
              r.category ? categories.get(r.category) ?? r.category : "",
              r.customerName ?? r.counterparty ?? "",
              r.method ? METHOD_LABEL[r.method] ?? r.method : "",
              sureness(r).text,
              r.locationId ? placeOf.get(r.locationId) ?? "" : "Not tied to a place",
              refs.get(r.id) ?? "",
              "GHS",
              (r.direction === "out" ? -r.amount : r.amount).toFixed(2),
            ])
          );
        }
        count += rows.length;
        if (rows.length < PAGE) break;
        if (count >= MAX_ROWS) {
          lines.push(cell(`Stopped at ${MAX_ROWS.toLocaleString("en-GB")} rows. Export a shorter period for the rest.`));
          break;
        }
        before = `${rows[rows.length - 1].at}|${rows[rows.length - 1].id}`;
      }
      name = `ascend-money-${period.from}-to-${period.to}.csv`;
    } else if (what === "bills") {
      const asOf = sp.asof && /^\d{4}-\d{2}-\d{2}$/.test(sp.asof) && sp.asof < today ? sp.asof : null;
      const [bills, debts, categories] = await Promise.all([loadBills(b, place, today, asOf), loadSupplierDebts(b, place, asOf), loadCategoryLabels(b)]);
      if (!debts) throw new Error("debts");
      lines.push(cell(`Ascend Bills to pay, ${placeName}, as of ${asOf ?? today}${asOf ? " (end of that day)" : ""}`));
      lines.push(cell(`${made} Bills recorded in Money and stock deliveries received and not paid. Paid and cancelled bills are listed with nothing left to pay.`));
      lines.push("");
      lines.push(row(["Who is owed", "For", "Came on", "Due", "Place", "Reference", "State", "Currency", "Amount", "Paid", "Left to pay"]));
      for (const x of bills ?? []) {
        lines.push(row([x.payee, categories.get(x.category) ?? x.category, x.issuedOn, x.dueOn ?? "", x.place ?? "Not tied to a place", x.reference ?? "", BILL_STATE[x.state], "GHS", x.amount.toFixed(2), x.paid.toFixed(2), x.outstanding.toFixed(2)]));
      }
      for (const d of debts) {
        for (const x of d.deliveries) {
          lines.push(row([d.supplier ?? "No supplier named", "Stock delivery", accraDay(x.receivedAt), "", x.place, x.reference ?? "", "Not paid yet", "GHS", x.total.toFixed(2), "0.00", x.total.toFixed(2)]));
        }
      }
      if (bills === null) lines.push(cell("Bills recorded in Money could not be read; only stock deliveries are listed."));
      name = `ascend-bills-to-pay-${asOf ?? today}.csv`;
    } else if (what === "owed") {
      const rows = await loadOwed(b, place);
      if (!rows) throw new Error("owed");
      lines.push(cell(`Ascend Owed to you, ${placeName}, as of ${today}`));
      lines.push(cell(`${made} Valid amounts customers still owe: what was due, less credits and confirmed payments. Drafts and cancelled invoices are not here.`));
      lines.push("");
      lines.push(row(["Customer", "Invoice or reference", "From", "Due", "Days overdue", "Currency", "Owed"]));
      const ORIGIN: Record<string, string> = { sale: "Till sale on credit", shop_order: "Shop order", service_booking: "Booking", document: "Invoice" };
      for (const r of rows) {
        lines.push(row([r.customer ?? "No customer named", r.document ?? "", ORIGIN[r.origin] ?? r.origin, r.dueDate ?? "", r.daysOverdue ?? "", "GHS", r.outstanding.toFixed(2)]));
      }
      name = `ascend-owed-to-you-${today}.csv`;
    } else {
      return NextResponse.json({ error: "Pick what to download: transactions, bills or what you are owed." }, { status: 422 });
    }
  } catch {
    return NextResponse.json({ error: "We could not build the export just now. Try again in a moment." }, { status: 503 });
  }

  return new NextResponse(`﻿${lines.join("\r\n")}\r\n`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "no-store",
    },
  });
}

export const GET = withAuthority("money/export", "GET", handleGET);
