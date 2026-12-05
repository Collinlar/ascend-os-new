// Importing products from a spreadsheet (round 6, S4). Three steps:
// check (every row against the file and the catalogue, nothing saved),
// save (the same rows, checked again; a file that changed since its check
// is refused), and undo (until anything from it has sold). Free, and it
// uses no Smart Setup units. The database checks permissions again
// (import_catalogue, undo_catalogue_import, 0162).

import { createHash } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { deniedByDatabase } from "@/lib/authority/denied";
import { currentPersonId } from "@/lib/auth/session";
import { activeMembership } from "@/lib/auth/active-business";
import { supabaseServer } from "@/lib/supabase";
import { withAuthority } from "@/lib/authority/with-authority";
import { MAX_ROWS, checkRows, type Existing, type ImportRow } from "@/lib/catalogue/import";

export const dynamic = "force-dynamic";

interface Body {
  action?: "check" | "save" | "undo";
  businessId?: string;
  fileName?: string;
  rows?: ImportRow[];
  hash?: string;
  locationId?: string;
  importId?: string;
}

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

function cleanRows(raw: unknown): ImportRow[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_ROWS) return null;
  return raw.map((r, k) => {
    const o = (r ?? {}) as Record<string, unknown>;
    return {
      line: Number.isInteger(o.line) ? (o.line as number) : k + 2,
      name: str(o.name, 200),
      category: str(o.category, 200),
      price: str(o.price, 40),
      cost: str(o.cost, 40),
      sku: str(o.sku, 100),
      barcode: str(o.barcode, 100),
      stock: str(o.stock, 40),
      description: str(o.description, 1000),
    };
  });
}

const hashOf = (rows: ImportRow[]) => createHash("sha256").update(JSON.stringify(rows)).digest("hex");

async function existingFor(businessId: string): Promise<Existing> {
  const { data } = await supabaseServer().from("catalogue_item").select("name, sku, barcode, active").eq("business_id", businessId).limit(20000);
  const rows = (data ?? []) as Array<{ name: string; sku: string | null; barcode: string | null; active: boolean }>;
  return {
    skus: new Set(rows.filter((r) => r.active && r.sku).map((r) => r.sku as string)),
    // A barcode is unique even on a switched-off product (0035).
    barcodes: new Set(rows.filter((r) => r.barcode).map((r) => r.barcode as string)),
    names: new Set(rows.filter((r) => r.active).map((r) => r.name.toLowerCase())),
  };
}

async function handlePOST(request: NextRequest) {
  const personId = await currentPersonId();
  if (!personId) return NextResponse.json({ error: "Your session timed out. Verify your WhatsApp number to continue." }, { status: 401 });
  let body: Body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "That file did not reach us. Choose it again." }, { status: 400 });
  }
  const membership = await activeMembership<{ id: string; business_id: string }>(personId, "id, business_id");
  if (!membership || membership.business_id !== body.businessId) {
    return NextResponse.json({ error: "You do not have access to this business." }, { status: 403 });
  }
  const db = supabaseServer();
  const business = membership.business_id;

  if (body.action === "undo") {
    if (!body.importId) return NextResponse.json({ error: "We could not tell which import." }, { status: 422 });
    const { error } = await db.rpc("undo_catalogue_import", { p: { business_id: business, actor_membership_id: membership.id, import_id: body.importId } });
    if (error) {
      const denied = deniedByDatabase(error);
      if (denied) return denied;
      const sold = /already_sold: (\d+)/.exec(error.message);
      if (sold) {
        return NextResponse.json(
          { error: `${sold[1]} product${sold[1] === "1" ? " from this import has" : "s from this import have"} already been sold, so it cannot be undone. Change or switch off products one by one instead.` },
          { status: 409 },
        );
      }
      if (/import_not_saved/.test(error.message)) return NextResponse.json({ error: "This import was already undone." }, { status: 409 });
      return NextResponse.json({ error: "We could not undo that just now. Tap again in a moment." }, { status: 500 });
    }
    return NextResponse.json({ undone: true });
  }

  const rows = cleanRows(body.rows);
  if (!rows) return NextResponse.json({ error: `A file needs a header row and 1 to ${MAX_ROWS.toLocaleString("en-GB")} product rows.` }, { status: 422 });
  const checked = checkRows(rows, await existingFor(business));
  const hash = hashOf(rows);

  if (body.action === "check") {
    const count = (v: string) => checked.filter((r) => r.verdict === v).length;
    return NextResponse.json({ hash, counts: { new: count("new"), skip: count("skip"), problem: count("problem") }, rows: checked });
  }

  if (body.action === "save") {
    if (body.hash !== hash) return NextResponse.json({ error: "The file changed since it was checked. Check it again before saving." }, { status: 409 });
    const fresh = checked.filter((r) => r.verdict === "new");
    if (fresh.length === 0) return NextResponse.json({ error: "Nothing new to bring in. Every row is already here or has a problem." }, { status: 422 });
    const { data, error } = await db.rpc("import_catalogue", {
      p: {
        business_id: business,
        actor_membership_id: membership.id,
        file_name: str(body.fileName, 120),
        file_hash: hash,
        location_id: body.locationId ?? "",
        rows_in_file: String(rows.length),
        rows: fresh.map((r) => ({
          name: r.name,
          category: r.category,
          description: r.description,
          price: r.price === null ? "" : String(r.price),
          cost: r.cost === null ? "" : String(r.cost),
          sku: r.sku,
          barcode: r.barcode,
          stock: r.stock === null ? "" : String(r.stock),
        })),
      },
    });
    if (error) {
      const denied = deniedByDatabase(error);
      if (denied) return denied;
      const said: Array<[RegExp, string, number]> = [
        [/choose_a_place_for_stock/, "Choose the place this stock is at.", 422],
        [/row_invalid: (\d+)/, "One row changed since the check. Check the file again.", 409],
        [/too_many_rows/, `At most ${MAX_ROWS.toLocaleString("en-GB")} products in one file.`, 422],
        [/function .* does not exist|Could not find the function/, "Importing switches on after this week's update.", 503],
      ];
      const hit = said.find(([re]) => re.test(error.message));
      return NextResponse.json({ error: hit?.[1] ?? "We could not save your products just now. Tap again in a moment." }, { status: hit?.[2] ?? 500 });
    }
    return NextResponse.json(data);
  }

  return NextResponse.json({ error: "We could not tell what to do." }, { status: 422 });
}

export const POST = withAuthority("catalogue/import", "POST", handlePOST);
