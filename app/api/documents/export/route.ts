// The free export of the document register (Documents spec v1.0, 4.2 and
// 13: ordinary export is never sold). One CSV row per document, with the
// same view and search as the All documents page. Read only.
//
// Owners and accountants (data.export), as every export is.

import { NextRequest, NextResponse } from "next/server";
import { currentPersonId } from "@/lib/auth/session";
import { activeMembership } from "@/lib/auth/active-business";
import { resolveAuthority } from "@/lib/authority/context";
import { withAuthority } from "@/lib/authority/with-authority";
import { supabaseServer } from "@/lib/supabase";
import { unknownPriceLines } from "@/lib/documents/states";
import { REGISTER_COLUMNS, REGISTER_VIEWS, TYPE_LABEL, registerScope, type RegisterView } from "@/lib/documents/workspace";

export const dynamic = "force-dynamic";

const MAX_ROWS = 20000;
const PAGE = 1000;

const SOURCE: Record<string, string> = {
  sale: "Till sale",
  shop_order: "Shop order",
  service_booking: "Booking",
  project: "Job",
  stock_order: "Stock order",
};

const cell = (v: string | number | null | undefined) => {
  const s = v === null || v === undefined ? "" : String(v);
  // Keep a leading =, +, - or @ from being read as a spreadsheet formula.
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
  if (!ctx.active || !(ctx.permissions.has("data.export") || ctx.permissions.has("*"))) {
    return NextResponse.json({ error: "Exports are for the owner and the accountant. Ask the owner." }, { status: 403 });
  }

  const sp = request.nextUrl.searchParams;
  const view = (REGISTER_VIEWS.find((v) => v.key === sp.get("view"))?.key ?? "all") as RegisterView;
  const db = supabaseServer();
  const { owedBy, scoped } = await registerScope(businessId, sp.get("q") ?? "");

  const header = ["Number", "Kind", "State", "Started", "Issued", "Due or deliver by", "Customer or supplier", "Came from", "Currency", "Total", "Still owed", "Price note"];
  const out: string[] = [header.join(",")];
  let stopped = false;
  for (let from = 0; ; from += PAGE) {
    if (from >= MAX_ROWS) {
      stopped = true;
      break;
    }
    const { data, error } = await scoped(db.from("document").select(`${REGISTER_COLUMNS}, currency_code`), view)
      .order("created_at", { ascending: false })
      .range(from, from + PAGE - 1);
    if (error) return NextResponse.json({ error: "We could not build the export just now. Try again in a moment." }, { status: 500 });
    const rows = (data ?? []) as Array<Record<string, unknown>>;
    const unknown = await unknownPriceLines(rows.map((d) => ({ id: d.id as string, type: d.type as string, lines: d.lines })));
    for (const d of rows) {
      const party =
        (d.supplier as { name: string } | null)?.name ?? (d.customer as { display_name: string } | null)?.display_name ?? (d.type === "receipt" ? "Walk-in customer" : "");
      const toConfirm = unknown.has(d.id as string);
      const owed = d.type === "invoice" && d.number ? owedBy.get(d.number as string) ?? 0 : null;
      out.push(
        [
          d.number ?? "Draft",
          TYPE_LABEL[d.type as string] ?? d.type,
          d.status,
          String(d.created_at ?? "").slice(0, 10),
          String(d.issued_at ?? "").slice(0, 10),
          d.due_date ?? "",
          party,
          d.converted_from ? "Another document" : d.payment_id ? "A payment" : SOURCE[d.source_entity_type as string] ?? "Made here",
          d.currency_code ?? "GHS",
          toConfirm || d.total === null ? "" : Number(d.total).toFixed(2),
          owed === null ? "" : owed.toFixed(2),
          toConfirm ? "Price to be confirmed" : "",
        ]
          .map((v) => cell(v as string))
          .join(",")
      );
    }
    if (rows.length < PAGE) break;
  }
  if (stopped) out.push(cell(`Stopped at ${MAX_ROWS} documents. Narrow the view or search to export the rest.`));

  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Accra" });
  return new NextResponse(`﻿${out.join("\r\n")}\r\n`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="documents-${view}-${today}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}

export const GET = withAuthority("documents/export", "GET", handleGET);
