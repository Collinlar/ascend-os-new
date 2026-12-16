import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
const api = {};
new Function(
  "exports",
  ts.transpileModule(readFileSync("lib/discover/search.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText,
)(api);
const { search, placements, destination } = api;
const base = {
  business_id: "a",
  business_listing: "root-a",
  business_name: "Local Foods",
  shop_slug: "local",
  item_name: "Jasmine rice",
  kind: "products",
  category_label: "Groceries",
  category: "grocery",
  city: "Accra",
  pickup: true,
  delivery: true,
  areas: ["Tema"],
  price: 40,
  campaign_id: "ad",
};
const offers = Array.from({ length: 6 }, (_, i) => ({
  ...base,
  item_id: String(i),
  listing_id: String(i),
  price: 40 + i,
}));
offers.push({
  ...base,
  business_id: "b",
  business_listing: "root-b",
  business_name: "City Market",
  item_id: "7",
  listing_id: "7",
  price: 25,
  areas: [],
});
offers.push({
  ...base,
  item_name: "Bridal photography",
  kind: "services",
  category_label: "Photography",
  category: "photo",
  item_id: "8",
  listing_id: "8",
  quote: true,
  price: null,
  areas: [],
  city: "East Legon",
});
const find = (p) => search(offers, p, 100);
assert.equal(find({ q: "supermarket" }).offers.length, 7);
assert.equal(find({ q: "rcei" }).offers.length, 0);
assert.equal(find({ q: "rcie" }).offers.length, 7);
assert.equal(find({ q: "wedding photographer in East Legon" }).offers.length, 1);
assert.equal(find({ q: "Local Foods" }).businesses.length, 1);
assert.equal(find({ q: "Local Foods" }).offers.length, 7);
assert.equal(find({ type: "services", mode: "quote" }).offers.length, 1);
assert.equal(find({ type: "services", min: "0" }).offers.length, 0);
assert.equal(find({ type: "products", mode: "delivery", city: "Accra" }).offers.length, 0);
assert.equal(find({ type: "products", mode: "pickup", city: "Tema" }).offers.length, 0);
assert.equal(find({ type: "products", mode: "delivery", city: "Tema" }).offers.length, 6);
assert.equal(find({ type: "products", sort: "low" }).offers[0].price, 25);
assert.equal(find({ type: "products", max: "39" }).offers.length, 1);
assert.equal(
  new Set(
    find({ q: "rice" })
      .offers.slice(0, 2)
      .map((x) => x.business_id),
  ).size,
  2,
);
assert.equal(destination(offers[0]), "/s/local?product=0");
assert.equal(destination(offers.at(-1)), "/b/local?service=8");
assert.equal(destination(find({ q: "Local Foods" }).businesses[0], "services"), "/b/local");
assert.equal(placements(offers, true).filter((x) => x.promoted).length, 1);
assert.ok(placements(offers, false).every((x) => !x.campaign_id));
assert.ok(placements(offers.slice(0, 4), true).every((x) => !x.campaign_id));
console.log("Discover search, location, pricing, diversity, handoff and sponsored limits passed.");

import * as React from "react";
import * as jsx from "react/jsx-runtime";
import * as crypto from "node:crypto";
import { renderToStaticMarkup } from "react-dom/server";
function read(file, deps = {}) {
  const exports = {};
  const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  });
  const imports = { react: React, "react/jsx-runtime": jsx, ...deps };
  new Function("exports", "require", outputText)(exports, (key) => {
    if (!(key in imports)) throw new Error(key);
    return imports[key];
  });
  return exports;
}
process.env.SUPABASE_SERVICE_ROLE_KEY = "offline-fixture";
process.env.DISCOVER_PAID_ENABLED = "true";
let supply = offers;
const db = { from: () => db, select: () => db, order: () => db, range: () => ({ data: supply, count: supply.length }) };
const market = read("lib/discover/marketplace.ts", {
  "server-only": {},
  crypto,
  "@/lib/supabase": { supabaseServer: () => db },
  "./search": api,
});
const cards = read("components/discover/DiscoverResults.tsx", {
  "@/lib/money": read("lib/money.ts"),
  "@/lib/brand/tints": read("lib/brand/tints.ts"),
  "@/lib/discover/search": api,
  "@/components/risk/ReportProblem": { default: () => null },
});
const page = read("app/discover/page.tsx", {
  "next/link": { default: ({ href, children }) => jsx.jsx("a", { href, children }) },
  "@/lib/authority/page": { checkPageAccess: async () => {} },
  "@/lib/discover/marketplace": market,
  "@/components/discover/DiscoverResults": cards,
}).default;
const render = async (searchParams) => renderToStaticMarkup(await page({ searchParams }));
const home = await render({});
assert.match(home, /Products to discover/);
assert.match(home, /Services to explore/);
assert.match(home, /Visit shop/);
assert.match(home, /Sponsored · Why/);
assert.match(home, /\/b\/local\?service=8/);
assert.match(await render({ type: "services" }), /Request a quote/);
assert.match(await render({ q: "missing" }), /No matches/);
const result = await market.marketplace({ q: "rice" });
assert.equal(market.verify(result.metric).results, result.total);
assert.equal(market.verify(result.metric + "x"), null);
assert.ok(!JSON.stringify(market.verify(result.metric)).includes("rice"));
supply = [];
assert.doesNotMatch(await render({}), /Services to explore|Products to discover/);
supply = null;
assert.match(await render({}), /couldn’t load Discover/);
console.log("Discover rendering, empty supply, failures and event signatures passed.");
