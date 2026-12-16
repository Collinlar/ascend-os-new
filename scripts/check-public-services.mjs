// Offline scenario tests. Run with node scripts/check-public-services.mjs.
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


import * as React from "react";
const money = read("lib/money");
const look = read("lib/shop/look");
const dependencies = { react: React, "@/lib/money": money, "@/lib/shop/look": look };
const storefront = read("components/services/ServiceStorefront.tsx", dependencies);
const flow = read("components/services/BookingFlow.tsx", {
  ...dependencies, "./ServiceStorefront": storefront, "@/lib/ids": { newClientRef: () => "ref" },
  "@/lib/brand/tints": read("lib/brand/tints"), "@/lib/discover/ref": {},
});
const appointment = {
  name: "Consultation", id: "one", model: "fixed_slot", providerIds: ["a"],
  price: 1500, durationMinutes: 60, description: "Discuss shipping", photo: "/shipping.jpg",
  terms: ["Our cancellation terms"],
};
const quote = { name: "Design", id: "two", model: "quote_first", price: 0, durationMinutes: 60 };
const render = props => renderToStaticMarkup(React.createElement(flow.default, {
  businessName: "Example", slug: "example", verified: false, shop: true, about: "Our studio",
  look: { ...look.DEFAULT_LOOK, summary: "Our studio", logoUrl: "/logo.jpg" },
  services: [appointment, quote], places: [{ id: "x", name: "East", city: "Accra" }],
  providers: [{ membershipId: "a", name: "Anna" }, { membershipId: "b", name: "Betty" }],
  ...props,
}));
const home = render({});
for (const part of ["Our studio", "/logo.jpg", "Book now", "Pay on the day", "Request a quote",
  "/b/example?service=one", "/s/example", "Manage booking", "No account needed", "Accra"])
  assert.ok(home.includes(part), part);
assert.doesNotMatch(home, /Next free|Free changes|Verified business/);
assert.doesNotMatch(render({shop:false}), /href="\/s\/example"/);
const detail = render({ initialServiceId: "one" });
for (const part of ["Anna", "Share service", "/shipping.jpg", "Our cancellation terms", "Choose a time"])
  assert.ok(detail.includes(part), part);
assert.doesNotMatch(detail, /Betty|Request a quote/);
const request = render({initialServiceId:"two"});
assert.match(request, /Ask for a quotation/);
assert.doesNotMatch(request, /Pay on the day|Free|Choose a time/);
assert.match(storefront.paymentLabel({...appointment, fullPayment:true, depositAmount:1500}), /upfront/);
assert.equal(storefront.paymentLabel({...appointment, price:0}), "Free");
assert.equal(storefront.paymentLabel({...appointment, model:"class_session", depositAmount:200}), "Pay on the day");

const { fitsWindow } = read("lib/services/public-hours");
const window = {location_id:"east", start_time:"09:00:00", end_time:"12:00:00",
  effective_from:"2026-12-16", effective_to:"2026-12-16"};
const fits = (time, branch="east", hours=window) =>
  fitsWindow(hours, branch, time, {duration_minutes:60, buffer_minutes:30, slot_step_minutes:30});
assert.ok(fits("2026-12-16T10:30Z"));
assert.ok(!fits("2026-12-16T11:00Z"));
assert.ok(!fits("2026-12-16T09:15Z"));
assert.ok(!fits("2026-12-16T09:00Z","west"));
assert.ok(!fits("2026-12-17T09:00Z"));
assert.ok(!fits("2026-12-15T09:00Z"));
assert.ok(fits("2026-12-16T09:00Z","west",{...window,location_id:null}));
console.log("Public service rendering, payment labels and schedule windows passed.");
