// Offline scenario tests. Run with node scripts/check-storefront.mjs.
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
const shared = {
  react: React,
  "@/lib/money": money,
  "@/lib/shop/look": look,
  "@/lib/shop/settings": read("lib/shop/settings"),
  "@/lib/shop/stock-by-place": read("lib/shop/stock-by-place"),
  "./storefront-parts": read("components/shop/storefront-parts.tsx", { "@/lib/brand/tints": read("lib/brand/tints") }),
  "@/components/risk/ReportProblem": { default: () => null },
};
const storefront = read("components/shop/Storefront.tsx", {
  ...shared,
  "./StoreBrowse": read("components/shop/StoreBrowse.tsx", shared),
  "./ProductDetail": read("components/shop/ProductDetail.tsx", shared),
  "./Basket": {}, "./Checkout": {}, "./OrderPlaced": {},
  "@/lib/ids": { newClientRef: () => "ref" },
  "@/lib/discover/ref": {}, "@/lib/shop/visit-client": {},
});
const shop = {
  slug: "test", look: look.DEFAULT_LOOK, businessName: "Example", places: [], products: [
    { id: "sold", name: "Unavailable", price: 10, left: 0 },
    { id: "oil", name: "Cooking oil", price: 12, description: "</script><script>bad()</script>" },
  ],
};
const booking = { bookable: true, serviceCount: 1, services: [{ name: "Consultation", price: 20, id: "consult" }] };
const render = props => renderToStaticMarkup(jsx.jsx(storefront.default, { ...shop, ...props }));
const retail = render({});
assert.ok(retail.indexOf("?product=oil") < retail.indexOf("?product=sold"));
assert.match(retail, /Sold out/);
assert.doesNotMatch(retail, /Book a service/);
const services = render({ ...booking, products: [] });
assert.match(services, /\/b\/test\?service=consult/);
assert.doesNotMatch(services, /basket|Search products|Track order|Payment/i);
const mixed = render({ ...booking, look: { ...look.DEFAULT_LOOK, layout: "services" } });
assert.ok(mixed.indexOf("Book with us") < mixed.indexOf("Search products"));
assert.match(render({ initialProductId: "oil" }), /Share product/);
assert.doesNotMatch(render({ initialProductId: "oil", previewing: true }), /Share product/);
const server = {
  "@/lib/shop/public-storefront": { loadShop: async () => shop },
  "@/lib/shop/public-url": { shopUrlFor: () => "https://example.com/s/test" },
};
const page = read("app/s/[slug]/page.tsx", {
  ...server, "@/components/shop/Storefront": storefront,
  "next/navigation": { notFound: () => { throw Error("404"); } },
});
const route = { params: { slug: "test" }, searchParams: { product: "oil" } };
const metadata = await page.generateMetadata(route);
assert.equal(metadata.alternates.canonical, "https://example.com/s/test?product=oil");
assert.equal(metadata.openGraph.title, "Cooking oil · Example");
assert.doesNotMatch(renderToStaticMarkup(await page.default(route)), /<script>bad/);
assert.equal((await page.generateMetadata({ ...route, searchParams: { preview: "x" } })).robots.index, false);
await assert.rejects(page.default({ ...route, searchParams: { product: "hidden" } }), /404/);
const sitemap = read("app/s/[slug]/sitemap.xml/route", server);
assert.match(await (await sitemap.GET(null, route)).text(), /test\?product=oil/);
const checkout = read("components/shop/Checkout.tsx", shared);
const order = {
  businessName: shop.businessName, itemCount: 1, subtotal: 12, customerName: "", phone: "",
  address: "", area: "", places: [], placeOptions: [], gps: "", placing: false, offers: false,
  settings: shared["@/lib/shop/settings"].DEFAULT_SETTINGS,
};
const checkoutHtml = props => renderToStaticMarkup(jsx.jsx(checkout.default, { ...order, ...props }));
const pending = checkoutHtml({ fulfilment: "merchant_delivery", deliveryFee: null });
assert.match(pending, /Product subtotal/);
assert.match(pending, /delivery fee pending/);
assert.doesNotMatch(pending, /To pay on the day/);
assert.match(checkoutHtml({ fulfilment: "pickup", deliveryFee: 0 }), /Pay on collection/);
assert.match(checkoutHtml({ fulfilment: "merchant_delivery", deliveryFee: 5, area: "East",
  settings: { ...order.settings, deliveryAreas: [{ name: "East", fee: 5 }] } }), /To pay on the day/);
console.log("Storefront rendering, booking, checkout, product links, metadata and sitemap passed.");
