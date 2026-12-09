# Package Builder: building what was parked

Decided by Collins on 9 December 2026: the items ANALYSIS.md section 7 parked under "Not now, and when" are built now, not after the pilots. This is the order, with the reason for each and what done looks like. Each item is one migration (where it needs one), tested in the local Postgres harness against every migration before Collins runs it, then screens, then one look in the browser on a throwaway ZZ business.

Live before this starts: 0186 (packages), Phase 2 (Control Center), Phase 3 (the owner's My Package, built and held locally), and 0187 (replacing an accepted quote that has not been paid, so CLASmart's GHS 2,000 hand-written quote can become a package).

The order follows what a first pilot is most likely to run into, then what needs data from earlier items.

| # | Item | Why at this point | Done when |
|---|---|---|---|
| 1 | **Change orders** | The first thing a pilot asks after paying is "can you add X". Today that is a separate quote with no link to the package. | Ascend quotes an addition against a paid package; paying it adds lines to the same package (same provisioning, same go-live rules); My Package shows the original and each change with its own receipt. |
| 2 | **Line refunds and overlap credits** | Once packages carry several parts, refunding the whole order is too blunt, and a part the owner already pays for separately should be credited, not charged twice. | Ascend refunds one line (a part not yet started is cancelled; one already on stays on unless Ascend chooses to end it), the amount goes back the way it came or to balance; a quote shows "Already yours until..." credits for partial overlaps, not only whole-term ones. |
| 3 | **Milestones and blockers** | "Ready" and "accepted" are the only delivery steps today. A real migration of 1,500 products has stages and waits on the owner. | A package's work has named milestones (agreed in the version); Ascend ticks them and records a blocker ("waiting for your price list") the owner sees on My Package, with the date it started. |
| 4 | **Delivery cost events** | Margin needs the real cost of each package: operator days, travel, devices. | Ascend records cost lines against a package order (who, what, GHS); totals sit beside the price in Control Center. Never shown to the owner. |
| 5 | **Package performance and margin** | Needs 4. | Control Center shows per version: quoted, paid, conversion, average discount from list, delivery days, cost and margin; per package: price, cost, margin. |
| 6 | **Place scope on entitlements** | A business with two places (CLASmart has two) may buy a package for one. | A pass in a package can be limited to chosen places; features check the place; My Package says which places. |
| 7 | **Prospects and claim** | Selling a package to a business before it is on Ascend. | Ascend creates a prospect with a quote and a claim link; the owner signs up through it and the quote is waiting in their new business, ready to pay. |
| 8 | **Sponsored allocations** | A sponsor (bank, programme) pays for packages for its businesses. | A sponsor contract funds a number of packages of a version; Ascend allocates one to a business; paying is done by the sponsor's funds; the owner sees "Paid for by {sponsor}". |
| 9 | **Two-person approval, sales role, approval requests** | Today one admin, with the second-admin rule already waiting in 0186. | A sales role that can draft and quote but not approve; a quote below a set discount asks an admin to approve before it reaches the owner; the request and answer are logged. |
| 10 | **Pricing Playbook** | Needs 4 and 5 with real numbers. | Control Center suggests a list price and floor for a new version from recorded cost and margin targets Collins sets; it only suggests, Collins decides. |

Prices, discount limits and margin targets in any of these are Collins's to set. Nothing here sets a price.
