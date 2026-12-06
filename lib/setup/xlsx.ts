// Excel (.xlsx) for Bulk Setup, read in the browser with no library: an
// xlsx file is a zip of XML parts. We unzip with the browser's own
// DecompressionStream, take the first sheet that holds a header and at
// least one row, and return its cells as text, the same shape parseCsv
// gives. Text cells keep their leading zeros; numbers come back as Excel
// shows them without float noise; date cells become YYYY-MM-DD.

export type XlsxProblem = "locked" | "not_xlsx" | "unsupported_browser" | "empty";

export class XlsxError extends Error {
  code: XlsxProblem;
  constructor(code: XlsxProblem) {
    super(code);
    this.code = code;
  }
}

interface Entry {
  method: number;
  compressed: number;
  offset: number;
}

function readZip(buf: Uint8Array): Map<string, Entry> {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new XlsxError("not_xlsx");
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out = new Map<string, Entry>();
  const dec = new TextDecoder();
  for (let n = 0; n < count && p + 46 <= buf.length; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true);
    const compressed = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = dec.decode(buf.subarray(p + 46, p + 46 + nameLen));
    const lName = dv.getUint16(local + 26, true);
    const lExtra = dv.getUint16(local + 28, true);
    out.set(name.replace(/^\/+/, ""), { method, compressed, offset: local + 30 + lName + lExtra });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

async function inflate(buf: Uint8Array, e: Entry): Promise<string> {
  const raw = buf.subarray(e.offset, e.offset + e.compressed);
  if (e.method === 0) return new TextDecoder().decode(raw);
  if (e.method !== 8) throw new XlsxError("not_xlsx");
  if (typeof DecompressionStream === "undefined") throw new XlsxError("unsupported_browser");
  const stream = new Blob([raw.slice()]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Response(stream).text();
}

function decode(s: string): string {
  return s
    .replace(/&(lt|gt|quot|apos|amp|#\d+|#x[0-9a-fA-F]+);/g, (_, k: string) => {
      if (k === "lt") return "<";
      if (k === "gt") return ">";
      if (k === "quot") return '"';
      if (k === "apos") return "'";
      if (k === "amp") return "&";
      return String.fromCodePoint(k[1] === "x" ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10));
    })
    .replace(/_x([0-9A-Fa-f]{4})_/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));
}

const attr = (tag: string, name: string): string | null => {
  const m = tag.match(new RegExp(`\\s${name}="([^"]*)"`));
  return m ? decode(m[1]) : null;
};

/** Text of a shared string or inline string, rich runs joined, phonetic hints left out. */
function textOf(xml: string): string {
  const clean = xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "");
  let s = "";
  for (const m of Array.from(clean.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g))) s += decode(m[1]);
  return s;
}

function colIndex(ref: string): number {
  let n = 0;
  for (const ch of ref.replace(/\d+$/, "").toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

const BUILTIN_DATE = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 30, 36, 45, 46, 47, 50, 57]);

function dateStyles(styles: string | null): Set<number> {
  const out = new Set<number>();
  if (!styles) return out;
  const custom = new Map<number, string>();
  for (const m of Array.from(styles.matchAll(/<numFmt\b[^>]*>/g))) {
    const id = Number(attr(m[0], "numFmtId"));
    custom.set(id, attr(m[0], "formatCode") ?? "");
  }
  const xfs = styles.match(/<cellXfs\b[\s\S]*?<\/cellXfs>/)?.[0] ?? "";
  let i = 0;
  for (const m of Array.from(xfs.matchAll(/<xf\b[^>]*>/g))) {
    const id = Number(attr(m[0], "numFmtId") ?? 0);
    const code = (custom.get(id) ?? "").replace(/"[^"]*"|\[[^\]]*\]|\\./g, "");
    if (BUILTIN_DATE.has(id) || (custom.has(id) && /[dy]/i.test(code))) out.add(i);
    i++;
  }
  return out;
}

function serialToDate(v: number, from1904: boolean): string {
  const days = Math.floor(v) + (from1904 ? 1462 : 0);
  const ms = Date.UTC(1899, 11, 30) + days * 86400000;
  return new Date(ms).toISOString().slice(0, 10);
}

/** A number as Excel shows it in General: at most 15 significant digits, no float noise. */
function plainNumber(raw: string): string {
  if (/^-?\d{1,15}$/.test(raw)) return raw;
  const n = Number(raw);
  if (!Number.isFinite(n)) return raw;
  if (Number.isInteger(n) && Math.abs(n) < 1e21) return n.toLocaleString("en-US", { useGrouping: false, maximumFractionDigits: 0 });
  return String(Number(n.toPrecision(15)));
}

function sheetRows(xml: string, shared: string[], dates: Set<number>, from1904: boolean): string[][] {
  const rows: string[][] = [];
  const data = xml.match(/<sheetData\b[\s\S]*?<\/sheetData>/)?.[0] ?? "";
  for (const r of Array.from(data.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g))) {
    const body = r[1] ?? "";
    const row: string[] = [];
    let next = 0;
    for (const c of Array.from(body.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g))) {
      const head = `<c${c[1]}>`;
      const inner = c[2] ?? "";
      const ref = attr(head, "r");
      const at = ref ? colIndex(ref) : next;
      next = at + 1;
      const t = attr(head, "t") ?? "n";
      const v = inner.match(/<v>([\s\S]*?)<\/v>/)?.[1];
      let out = "";
      if (t === "s") out = v != null ? shared[Number(v)] ?? "" : "";
      else if (t === "inlineStr") out = textOf(inner.match(/<is>([\s\S]*?)<\/is>/)?.[1] ?? "");
      else if (t === "str") out = v != null ? decode(v) : "";
      else if (t === "b") out = v === "1" ? "TRUE" : v === "0" ? "FALSE" : "";
      else if (t === "e") out = "";
      else if (v != null && v !== "") {
        const s = Number(attr(head, "s") ?? 0);
        out = dates.has(s) && Number.isFinite(Number(v)) ? serialToDate(Number(v), from1904) : plainNumber(v);
      }
      while (row.length < at) row.push("");
      row[at] = out;
    }
    if (row.some((x) => x.trim() !== "")) rows.push(row);
  }
  const width = rows.reduce((w, r) => Math.max(w, r.length), 0);
  return rows.map((r) => (r.length < width ? [...r, ...Array(width - r.length).fill("")] : r));
}

export interface XlsxSheet {
  name: string;
  rows: string[][];
}

/** The first sheet with a header row and at least one row under it. */
export async function readXlsx(bytes: ArrayBuffer): Promise<XlsxSheet> {
  const buf = new Uint8Array(bytes);
  if (buf.length >= 4 && buf[0] === 0xd0 && buf[1] === 0xcf && buf[2] === 0x11 && buf[3] === 0xe0) throw new XlsxError("locked");
  if (buf.length < 4 || buf[0] !== 0x50 || buf[1] !== 0x4b) throw new XlsxError("not_xlsx");
  const zip = readZip(buf);
  const part = async (name: string) => {
    const e = zip.get(name);
    return e ? inflate(buf, e) : null;
  };
  const workbook = await part("xl/workbook.xml");
  if (!workbook) throw new XlsxError("not_xlsx");
  const [rels, sharedXml, styles] = await Promise.all([part("xl/_rels/workbook.xml.rels"), part("xl/sharedStrings.xml"), part("xl/styles.xml")]);
  const from1904 = /<workbookPr\b[^>]*\sdate1904="(1|true)"/.test(workbook);
  const shared = sharedXml ? Array.from(sharedXml.matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)).map((m) => textOf(m[1] ?? "")) : [];
  const dates = dateStyles(styles);

  const targets = new Map<string, string>();
  for (const m of Array.from((rels ?? "").matchAll(/<Relationship\b[^>]*>/g))) {
    const id = attr(m[0], "Id");
    const target = attr(m[0], "Target");
    if (id && target) targets.set(id, target.startsWith("/") ? target.slice(1) : `xl/${target.replace(/^\.\//, "")}`);
  }
  const sheets = Array.from(workbook.matchAll(/<sheet\b[^>]*>/g)).map((m) => ({
    name: attr(m[0], "name") ?? "Sheet",
    path: targets.get(attr(m[0], "r:id") ?? "") ?? "",
  }));
  for (const s of sheets) {
    const xml = s.path ? await part(s.path) : null;
    if (!xml) continue;
    const rows = sheetRows(xml, shared, dates, from1904);
    if (rows.length >= 2) return { name: s.name, rows };
  }
  throw new XlsxError("empty");
}

/** What to tell the owner when an Excel file cannot be read. */
export function excelProblem(e: unknown): string {
  const code = (e as { code?: XlsxProblem }).code;
  if (code === "locked") return "This Excel file is locked with a password, or it is an older .xls saved as .xlsx. Open it in Excel, remove the password, save it as .xlsx, and choose it again.";
  if (code === "unsupported_browser") return "This browser cannot open Excel files. Update Chrome, or save the file as CSV and choose that.";
  if (code === "empty") return "We could not find products in that workbook. The first row of a sheet should name each column, with one product on each row under it.";
  return "We could not open that Excel file. Save it again as Excel Workbook (.xlsx) or CSV, and choose it again.";
}

