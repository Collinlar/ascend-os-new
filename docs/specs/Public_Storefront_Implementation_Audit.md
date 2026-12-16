# Public storefront implementation audit

16 December 2026 · Local code review and offline checks

The [v1.0 proposal](Ascend_Public_Storefront_Consumer_Commerce_and_Business_Identity_Experience_Specification_v1.0.md) remains a proposal. This audit covers the web Shop and does not certify production readiness.

## Public routes and data

| Surface | Source and behavior | Follow-up |
| --- | --- | --- |
| `/s/{slug}` | `openShop` requires the storefront capability. The shared server loader uses active catalogue items with visible Shop listings and a price. Published appearance and nonempty collections feed the browser. | Check renamed slugs and expired links with real merchants. |
| `/s/{slug}?product={id}` | The item must be in that Shop's public result. Product previews are rejected. Metadata, structured offers and the per-Shop `sitemap.xml` use the public address. | Test previews in WhatsApp and inspect crawler responses on the deployment hostname. |
| `/b/{slug}?service={id}` | Services require the booking capability. Booking handles provider and slot selection separately. | Test no availability, deposits and a successful booking. |
| `/api/shop/orders` | The guest request sends quantities, item and variant IDs, contact details, fulfillment choice and a retry reference. The API checks the Shop and pause state. Migration 0178 reprices visible items, validates variants, records a pending order and writes reservation movements for tracked stock at a location. | Exercise lost responses, two buyers competing for the final unit, simultaneous POS sales, price changes and cancellation releases in staging. |
| `/s/{slug}/track` | Recovery uses the order reference and phone number. The order API also issues a private tracking link. The recovery page opts out of indexing. | Check incorrect credentials, expired tokens and merchant state changes on a second device. |

The checkout supports payment on collection or delivery. A pending delivery charge remains separate from the product subtotal. WhatsApp communication alone does not advance the order. Fulfillment and payment remain separate in `lib/shop/order-state.ts`. No payment provider or new payment state was introduced.

## Rollout and limits

- Apply `supabase/migrations/0218_storefront_layout.sql` before using the layout selector. Verify draft, discard, publish and stale revisions. Existing Shops default to automatic layout.
- Run `npm run check` and `node scripts/check-storefront.mjs`. The latter renders fixture data offline. It does not exercise browser navigation, a payment provider or database transactions.
- Review the existing browser projection of per-location availability before wider launch. Structured data reports availability only. The browser still receives quantities for basket validation. Raw sales volumes and unrelated suggestion IDs have been removed from product data.
- The grid renders 40 results at a time. Search operates on the loaded catalogue. Server pagination, large catalogue query limits and image transfer sizes still need measurement. A basket lives in the current page and does not survive a reload.
- Test small screens, zoom, slow connections, keyboard focus and browser back navigation. Verify reporting, moderation and abuse controls before launch.
