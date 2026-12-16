// Offline scenario tests. Run with node scripts/check-home.mjs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as jsx from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

function read(path, imports = {}) {
  const source = readFileSync(new URL("../" + path + (path.endsWith(".tsx") ? "" : ".ts"), import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const result = {};
  const resolve = name => {
    if (name === "react/jsx-runtime") return jsx;
    if (!(name in imports)) throw new Error("Unexpected dependency " + name);
    return imports[name];
  };
  new Function("exports", "require", outputText)(result, resolve);
  return result;
}

const rules = read("lib/reporting/home-rules");
const attention = read("lib/reporting/attention");
const perms = (...keys) => new Set(keys);
const owner = {
  active: true, role: "owner", businessStatus: "active", businessId: "b", membershipId: "m",
  capabilities: perms("inventory.basic", "shop.orders", "services.bookings", "pos.sell", "pos.tills", "documents.issue", "catalogue.core"),
  permissions: perms("*"),
};
let ctx = owner;
const access = rules.homeAccess(owner, null);
const links = (...args) => rules.shortcuts(access, ...args).map(q => q.href);
assert.equal(links(1, 0, 0, true)[0], "/orders");
assert.equal(links(0, 3, 0, true)[0], "/bookings");
assert.equal(links(0, 0, 0, true)[0], "/pos");
assert.equal(links(0, 0, 1, false)[0], "/documents/new?type=invoice");
assert.equal(links(2, 3, 1, true).length, 4);
assert.equal(rules.homeAccess({ ...owner, active: false }, null), null);
const limited = { ...owner, locationScope: ["main"] };
assert.equal(rules.homeAccess(limited, null), null);
assert.equal(rules.homeAccess(limited, "elsewhere"), null);
assert.equal(rules.homeAccess(limited, "main").orders, false);
const urgent = [1,2,3,4].map(id => ({ id, tone: "red" }));
const ranked = attention.priorities([{ id: "low" }, { id: "orders" }, ...urgent, { id: "orders" }]);
assert.equal(attention.visibleCount(ranked), 4);
assert.deepEqual(ranked.map(r => r.id), [1,2,3,4,"orders","low"]);

const calls = [];
const db = {
  from(table) {
    const q = { table, filters: [] };
    calls.push(q);
    for (const method of ["select","eq","in","not","gte","lt","limit","order"]) {
      q[method] = (...args) => { q.filters.push([method, ...args]); return q; };
    }
    q.count = table === "message" ? 0 : 2;
    q.data = [];
    return q;
  },
};
let core = { salesToday: 45, receivedToday: 12, verifiedReceived: 4, saleCount: 2 };
const { loadDashboard } = read("lib/reporting/dashboard", {
  "server-only": {}, "@/lib/supabase": { supabaseServer: () => db },
  "@/lib/authority/context": { resolveAuthority: async () => ctx },
  "@/lib/domains/inventory": { stockPage: async p => {
    assert.deepEqual(p.placeIds, ["main"]);
    return { counts: { counted: 10, low: 2, out: 4 } };
  } },
  "@/lib/devices/load": { loadDevices: async () => ({ devices: [
    { status: "active", session: {}, lastContactAt: new Date(Date.now() - 2 * 86400000).toISOString() },
  ] }) },
  "@/lib/devices/states": read("lib/devices/states"),
  "@/lib/sales/workspace": { loadAttention: async () => ({ items: [] }) },
  "./core-readers": { coreDashboardFigures: async () => core },
  "./money": { loadOwed: async () => [
    { locationId: "main", outstanding: 8, daysOverdue: 1 },
    { locationId: "other", outstanding: 999, daysOverdue: 1 },
    { locationId: null, origin: "document", document: "INV", outstanding: 12, daysOverdue: 1 },
  ] },
  "./home": { loadHomeFigures: async () => ({ recent: [], days: [] }) },
  "./home-rules": rules, "./attention": attention, "@/lib/money": read("lib/money"),
});
const w = { businessId: "b", personId: "p", placeFilter: "main", locationName: "Main" };
const page = await loadDashboard(w, 14);
assert.deepEqual(page.missing, []);
assert.deepEqual(page.rows, (await loadDashboard(w, "bell")).rows);
assert.equal(page.rows.some(r => r.id === "devices"), true);
assert.equal(page.rows.some(r => r.id === "invoice-due"), true);
assert.equal(JSON.stringify(page.rows).includes("999"), false);
assert.equal(page.metrics.length, 4);
ctx = { ...owner, capabilities: perms("pos.sell", "inventory.basic") };
const retail = await loadDashboard(w, 14);
assert.equal(retail.metrics.find(m => m.label === "Stock needs attention").value, "6");
core = null;
const failed = await loadDashboard(w, 7);
assert.deepEqual(failed.missing, ["Daily totals"]);
assert.ok(!failed.metrics.some(m => m.label.includes("today")));
calls.length = 0;
ctx = { ...owner, role: "cashier" };
const cashier = await loadDashboard(w, 14);
assert.deepEqual(cashier.metrics, []);
assert.deepEqual(cashier.rows, []);
assert.deepEqual(cashier.quick.map(q => q.href), ["/pos"]);
assert.equal(calls.length, 0);
ctx = { ...limited, permissions: perms("bookings.manage_assigned") };
await loadDashboard(w, 14);
assert.ok(calls.length > 0);
for (const q of calls) {
  assert.equal(q.table, "service_booking");
  assert.ok(q.filters.some(([, key, value]) => key === "assigned_membership_id" && value === "m"));
  assert.ok(q.filters.some(([, key, value]) => key === "location_id" && value === "main"));
}
const empty = () => null;
const ui = { "next/link": { default: ({ scroll, ...props }) => jsx.jsx("a", props) }, "@/components/shell/icons": { Icon: empty }, "./icons": { Icon: empty } };
const list = read("components/shell/AttentionList.tsx", { ...ui, "@/lib/reporting/attention": attention });
let overview = page;
const Dashboard = read("app/dashboard/page.tsx", {
  ...ui, "@/lib/supabase": {}, "next/navigation": {},
  "@/lib/auth/session": { currentPersonId: async () => "p" },
  "@/lib/nav/workspace": { currentWorkspace: async () => ({ ...w, personName: "Test", places: [] }) },
  "@/lib/authority/page": { checkPageAccess: async () => {} },
  "@/lib/reporting/dashboard": { loadDashboard: async () => overview },
  "@/lib/money": read("lib/money"), "@/lib/domains/setup": { setupPath: async () => null },
  "@/lib/risk/notice": { riskNotice: async () => null }, "@/lib/reports/attention": { reviewAttention: async () => null },
  "@/components/shell/AttentionList": list, "@/components/risk/RiskBanner": {},
  "@/components/partners/HelpedBy": { HelpedBy: empty }, "@/components/partners/FieldLink": { FieldLink: empty },
}).default;
const render = async () => renderToStaticMarkup(await Dashboard({ searchParams: {} }));
overview = { ...page, figures: { days: [
  { day: "2026-12-01", sales: 9.05, count: 1 },
  { day: "2026-12-02", sales: -10, count: 0 },
] } };
const html = await render();
assert.match(html, /0\.95/);
assert.match(html, /bg-gold-700/);
assert.match(html, /View \d+ more/);
assert.doesNotMatch(html, /Selling now|Ascend Balance|NaN/i);
ctx = { ...owner, capabilities: perms("services.bookings") };
core = { salesToday: 0, receivedToday: 0, saleCount: 0 };
const from = db.from;
db.from = table => {
  const q = from(table);
  if (table === "service_booking") {
    q.count = 1;
    q.data = [{ scheduled_start: new Date().toISOString(), created_at: new Date().toISOString(), status: "confirmed" }];
  }
  return q;
};
overview = await loadDashboard(w, 7);
assert.equal(overview.schedule.length, 7);
assert.equal(overview.schedule[6].count, 1);
const service = await render();
assert.match(service, /Scheduled bookings/);
assert.doesNotMatch(service, /Make a sale|Stock needs attention|Net recorded sales/);
overview = cashier;
assert.doesNotMatch(await render(), /Money received|Owed to you|Business performance|Your next move/);
console.log("Home scenarios and server rendering passed.");
