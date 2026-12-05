// The free raw export of a period's sales (round 8, R1; Advanced Reporting
// addendum, section 2: ordinary export is never sold). One CSV row per sale
// line, and one per refund, credit, return or late reversal, so the file adds
// up to the Net sales the Basic tab shows. Read only.
//
// Owners and accountants (data.export). A member limited to some places
// exports only those places, whatever the address asks for.

import { NextRequest, NextResponse } from "next/server";
import { currentPersonId } from "@/lib/auth/session";
import { activeMembership } from "@/lib/auth/active-business";
import { resolveAuthority } from "@/lib/authority/context";
import { withAuthority } from "@/lib/authority/with-authority";
import { supabaseServer } from "@/lib/supabase";
import { CHANNEL_LABEL } from "@/lib/reporting/home";

export const dynamic = "force-dynamic";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
// Enough for a busy shop's year; past it the file says it stopped.
const MAX_SALES = 50000;
const PAGE = 1000;

const cell = (v: string | number | null | undefined) => {
  const s = v === null || v === undefined ? "" : String(v);
  // Quote anything with a comma, quote or line break, and keep a leading
  // =, +, - or @ from being read as a spreadsheet formula.
  const safe = /^[=+\-@]/.test(s) && !/^-?\d/.test(s) ? `'${s}` : s;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

async function handleGET(request: NextRequest) {
  const personId = await currentPersonId();
  if (!personId) {
    return NextResponse.json({ error: "Your session timed out. Verify your WhatsApp number to continue." }, { status: 401 });
  }
  const membership = await activeMembership<{ business_id: string }>(personId, "business_id");
  if (!membership) return NextResponse.json({ error: "You do not have access to a business yet." }, { status: 403 });
  const businessId = membership.business_id;
  const ctx = await resolveAuthority(personId, businessId);
  if (!ctx.active || !ctx.permissions.has("data.export")) {
    return NextResponse.json({ error: "Exports are for the owner and the accountant. Ask the owner." }, { status: 403 });
  }

  const sp = request.nextUrl.searchParams;
  const from = sp.get("from") ?? "";
  const to = sp.get("to") ?? "";
  if (!DAY.test(from) || !DAY.test(to) || to < from) {
    return NextResponse.json({ error: "Choose a start and end date for the export." }, { status: 400 });
  }
  if ((Date.parse(to) - Date.parse(from)) / 864e5 > 366) {
    return NextResponse.json({ error: "An export can cover up to a year at a time." }, { status: 400 });
  }

  const db = supabaseServer();
  const { data: placeRows } = await db.from("location").select("id, name").eq("business_id", businessId);
  const placeName = new Map((placeRows ?? []).map((p) => [p.id as string, (p.name as string | null) ?? "Main place"]));
  const scope = ctx.locationScope && ctx.locationScope.length > 0 ? ctx.locationScope : null;
  const asked = sp.get("place");
  if (asked && (!placeName.has(asked) || (scope && !scope.includes(asked)))) {
    return NextResponse.json({ error: "That place is not one you can export." }, { status: 403 });
  }
  const places: string[] | null = asked ? [asked] : scope;

  const start = `${from}T00:00:00Z`;
  const endDay = new Date(Date.parse(`${to}T00:00:00Z`) + 864e5).toISOString();

  // Sales earned in the period, a page at a time.
  const sales: Array<{ id: string; earned_at: string; channel: string; location_id: string | null }> = [];
  let stopped = false;
  for (let offset = 0; ; offset += PAGE) {
    let q = db
      .from("commercial_transaction")
      .select("id, earned_at, channel, location_id")
      .eq("business_id", businessId)
      .gte("earned_at", start)
      .lt("earned_at", endDay)
      .not("status", "in", "(draft,cancelled,reversed)")
      .order("earned_at", { ascending: true })
      .order("id", { ascending: true })
      .range(offset, offset + PAGE - 1);
    if (places) q = q.in("location_id", places);
    const { data, error } = await q;
    if (error) return NextResponse.json({ error: "We could not read your sales just now. Try again in a moment." }, { status: 503 });
    sales.push(...((data ?? []) as typeof sales));
    if (!data || data.length < PAGE) break;
    if (sales.length >= MAX_SALES) {
      stopped = true;
      break;
    }
  }

  const rows: string[] = [["Date", "Time", "Type", "Channel", "Place", "Product", "Quantity", "Unit price", "Amount (GHS)", "Sale reference"].join(",")];
  const when = (iso: string) => {
    const d = new Date(iso);
    return [d.toLocaleDateString("en-CA", { timeZone: "Africa/Accra" }), d.toLocaleTimeString("en-GB", { timeZone: "Africa/Accra", hour: "2-digit", minute: "2-digit" })];
  };
  const byId = new Map(sales.map((s) => [s.id, s]));

  for (let i = 0; i < sales.length; i += 200) {
    const ids = sales.slice(i, i + 200).map((s) => s.id);
    for (let offset = 0; ; offset += PAGE) {
      const { data, error } = await db
        .from("transaction_line")
        .select("transaction_id, line_number, description, quantity, unit_price, line_total, item:item_id(name)")
        .in("transaction_id", ids)
        .order("transaction_id")
        .order("line_number")
        .range(offset, offset + PAGE - 1);
      if (error) return NextResponse.json({ error: "We could not read your sales just now. Try again in a moment." }, { status: 503 });
      for (const l of (data ?? []) as unknown as Array<{ transaction_id: string; description: string | null; quantity: number; unit_price: number; line_total: number; item: { name: string } | null }>) {
        const s = byId.get(l.transaction_id)!;
        const [d, t] = when(s.earned_at);
        rows.push(
          [d, t, "Sale", CHANNEL_LABEL[s.channel] ?? s.channel, s.location_id ? placeName.get(s.location_id) ?? "" : "", l.item?.name ?? l.description ?? "Item", Number(l.quantity), Number(l.unit_price), Number(l.line_total), s.id.slice(0, 8)]
            .map(cell)
            .join(",")
        );
      }
      if (!data || data.length < PAGE) break;
    }
  }

  // What came off in the period: refunds, credits and returns, and
  // reversals of sales earned before the day they were reversed.
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await db
      .from("commerce_adjustment")
      .select("kind, amount, reason, occurred_at, transaction_id, sale:transaction_id(earned_at, channel, location_id)")
      .eq("business_id", businessId)
      .in("kind", ["refund", "credit", "return", "reversal"])
      .gte("occurred_at", start)
      .lt("occurred_at", endDay)
      .order("occurred_at")
      .range(offset, offset + PAGE - 1);
    if (error) return NextResponse.json({ error: "We could not read your refunds just now. Try again in a moment." }, { status: 503 });
    for (const a of (data ?? []) as unknown as Array<{ kind: string; amount: number; reason: string | null; occurred_at: string; transaction_id: string; sale: { earned_at: string | null; channel: string; location_id: string | null } | null }>) {
      if (!a.sale) continue;
      if (places && (!a.sale.location_id || !places.includes(a.sale.location_id))) continue;
      if (a.kind === "reversal" && !(a.sale.earned_at && a.sale.earned_at.slice(0, 10) < a.occurred_at.slice(0, 10))) continue;
      const [d, t] = when(a.occurred_at);
      const type = { refund: "Refund", credit: "Credit", return: "Return", reversal: "Reversal" }[a.kind] ?? a.kind;
      rows.push(
        [d, t, type, CHANNEL_LABEL[a.sale.channel] ?? a.sale.channel, a.sale.location_id ? placeName.get(a.sale.location_id) ?? "" : "", a.reason ?? "", "", "", -Number(a.amount), a.transaction_id.slice(0, 8)]
          .map(cell)
          .join(",")
      );
    }
    if (!data || data.length < PAGE) break;
  }

  if (stopped) rows.push(cell(`Stopped at ${MAX_SALES.toLocaleString("en-GB")} sales. Export a shorter period for the rest.`));

  const name = `ascend-sales-${from}-to-${to}.csv`;
  return new NextResponse("﻿" + rows.join("\r\n") + "\r\n", {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${name}"`,
      "cache-control": "no-store",
    },
  });
}

export const GET = withAuthority("reports/export", "GET", handleGET);
