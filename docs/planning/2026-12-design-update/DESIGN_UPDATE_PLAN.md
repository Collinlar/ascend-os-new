# Round 8: the December design update

Status: approved 5 December 2026 (Reports first; prices loaded as drawn). R1 and R2 done; R3 done; R4 done; R5 done; R6 done; R7 split in two: R7a done; R7b done. Round 8 steps R1 to R7 complete; the AI parts wait for the AI decision.
The Advanced Reporting addendum Collins attached is kept beside this plan:
[Ascend_Advanced_Reporting_and_Decision_Intelligence_Addendum_v1.0.md](Ascend_Advanced_Reporting_and_Decision_Intelligence_Addendum_v1.0.md).

Source: the AscendSME design file (claude.ai artifact 6sYDL7gnSTXZNdNVDDKvPd), the four
artboards Collins linked:

| Link | Page in the design | Modules index |
|------|--------------------|---------------|
| #artboard-c450152c32ca | Ascend Reports | screens 71 to 75 |
| #artboard-4e33494398e1 | Ascend Products and Setup (web and phone) | screens 21 to 37 |
| #artboard-d28213b16d75 | Ascend Services and Billing | screens 76 to 80 |
| #artboard-7e2fe8c62994 | Ascend Business Web Canvas (20 screens) | the whole web app |

## What is new against the app today

### 1. Reports: almost all new

Today `/reports` lists only the Stock Watch and Business Pulse summaries a business bought.
It sits under Services and billing.

The design makes Reports a module of its own, under "Run the business":

- **Basic reports, free for good** (screen 71):
  - net sales after refunds, completed sales, average sale, and money owed with its open invoices;
  - sales by day, with the busiest days named, and the top 5 products;
  - stock: in stock, running low, out, and movements this month;
  - expiry dates, always free;
  - money: unpaid invoices, and mobile money against cash;
  - shift summaries;
  - Today, This week, This month or Custom, filtered by location;
  - free raw export;
  - one calm invitation to Sales & Stock Intelligence, with "Keep using basic reports".
- **Advanced reports by question** (72). Five groups: Stock, Sales, Money, Customers, All together.
  - Each report names the question it answers, such as "What should I stop buying?".
  - A report that lacks data says what to add, for free, instead of selling ("61 products have no cost").
  - The less ready reports are folded away under "More reports when your data is ready".
  - Three ways to buy:
    - one report, GHS 10;
    - Sales & Stock Intelligence, GHS 35 for 30 days;
    - Complete Business Intelligence, GHS 80 for 30 days.
  - Nothing renews by itself.
- **Preview and buy** (73):
  - real facts from the business's own records, such as sales lines, products and stock movements;
  - coverage bars, such as the share of products that have a cost;
  - an illustrative layout with no figures;
  - the scope (location and period);
  - the quote we already use: price held, paid from Balance or directly.
- **A report: Slow and non-moving stock** (74):
  - its sources, coverage and any days not yet synced, stated up front;
  - its findings, and products to review sorted by money tied up;
  - free actions first ("Mark as do not reorder", "Set a discount yourself");
  - optional actions, each needing its own approval;
  - "Read with care" limits;
  - raw data free, plus a PDF.
- **Business Decision Review** (75):
  - three priorities, each with its evidence and an action;
  - each area (sales, stock, money, customers) marked included, partly included or left out;
  - what the review leaves out.

### 2. Products and setup: mostly new

Today `/products/import` is a free, checked CSV import, and setup help is a quote (`setup_starter`,
`setup_migration`).

The design adds a module named "Products and setup" with:

- **Add products your way** (21): five routes, free first.
  - The free routes: add by hand, or the standard template.
  - Bulk Setup, from GHS 25.
  - AI Bulk Setup.
  - Let Ascend do it, by quote.
  - Also: one drop zone, "Recent setup jobs", the Bulk Setup capacity packs, and what you have.
- **Bulk Setup packs:**
  - 250 products for GHS 25, 1,000 for GHS 75, 2,500 for GHS 150, 5,000 for GHS 250, larger by quote;
  - they buy processing capacity, not a product limit;
  - duplicates and failed rows never use capacity;
  - capacity lasts 90 days.
- **Free analysis** (22). Any POS export or spreadsheet is counted and mapped for free:
  - the products, the categories, possible duplicates, missing selling prices, and cartons that need a pack size;
  - the column mapping is saved as a profile;
  - then the recommended pack and its quote.
- **Review before anything goes live** (23):
  - the owner sets missing prices, and we never guess;
  - duplicates are merged and never charged;
  - pack sizes;
  - an import manifest;
  - "Approve without the 14 and price them later".
- **Import report** (24):
  - accepted, skipped and failed counts;
  - stock reconciliation (units in the file against opening stock recorded, as a dated movement);
  - capacity left;
  - where the products appear;
  - next steps.
- **Supplier update** (26): a repeat file matched by SKU and barcode.
  - It shows new products, cost changes (with a selling price rule the owner picks), unchanged rows and conflicts.
  - Nothing is deleted because a file leaves it out.
- **Software-only Counter POS** (25, 33 to 37): mostly built in D4c (the Counter's setup screens). It needs a link from here and the "What this costs" panel.
- **Get ready to sell online** (27) and **AI Bulk Setup from photos and PDFs** (29): both need AI to write product details.
- **Phone versions** (28 to 32): the same routes on the phone, with "finish on a computer" moving the job to the web.

### 3. Services and billing: built in round 5, now redrawn in places

| Tab | What changed |
|-----|--------------|
| What you have | Each free basic shows its live use, such as "Mobile POS on 4 phones" or "46 products, 6 services live". There is a new free line, "One business question a day" (Ask Ascend, once a day), which needs AI. |
| Add to your business | Rebuilt around the job: five job tiles filter the list; a search box; at most two suggestions, each with Not now (14 days, every channel); every service in five folded groups; a side panel with options, price, how you pay and "Free way"; Coming soon folded away with "Tell me when". Today it is filter chips and open lists. |
| Outcome packages | The line-up becomes Customer Return, Get Paid Faster, Run My Team, Stock Watch, Business Pulse, Grow My Business, Protect My Business and Get Started. Each package marks what you already have. Customer Return and Protect My Business are new. Stock Across My Places is not in the design. |
| Customer Return checkout (79) | Quote, then paid, then a draft workflow that sends nothing, then the owner approves it, then it runs: what it sends, when, who receives it, the most it can cost, who approved it, and how to stop it. It uses the customers who agreed to hear from you (`marketing_consent`). |
| Balance and receipts | Close to what is built. The usage meters add the free daily question. |

### 4. Business Web Canvas

This is the overview of the whole web app: 20 screens across four sample businesses. Most of it was built
in D3. What clearly differs from the app:

- **The menu.** Under "Run the business" it shows Office, Products and setup, Inventory and Reports. "Account" holds Services and billing.
- **Reports and Plan and billing** (screens 17 and 18) now point at the two pages above.

I do not have the earlier version of the canvas to compare against. Apart from the menu, I'll check each of
its 20 screens against the app while building, and list anything else that differs in each step's results.

#### Canvas check, 7 December 2026

Each of the 20 screens against the app:

| # | Screen | In the app |
|---|--------|------------|
| 1 to 3 | Home for Mobile POS, Smart POS, several places | Matches: next steps instead of empty charts, the chart once there is history, recent sales, needs attention, quick actions, devices, the place switcher. |
| 4 | Services firm | Matches by capability: no Sell or Inventory without them. The design calls the menu items "Clients and CRM" and "Services and bookings"; the app says Customers and Bookings. |
| 5 | External accountant | The accountant role reads and changes nothing. Outside accountants get records through Sharing, not a login. |
| 6 | First sign-in on the web | Matches: four starting points, only that one set up. |
| 7, 8 | Money before Payments, Activate Payments | **Not built.** Money shows hand-recorded MoMo apart from confirmed payments, but there is no Payments activation (Ghana Card, business evidence, settlement account, partner review). Needs a decision on the payment partner. |
| 9 | Products from the phone | **Fixed:** products without a photo are flagged, with a No photo filter. The design's paid "Smart Setup photos" offer is not built; the free per-product photo is the fix offered. |
| 10 | Second till, from evidence | **Not built:** no Counter suggestion from the peak hour. |
| 11 | Sell, every till and channel | Sales has every channel and Shifts; approvals are in Office, orders in Shop, bookings in Bookings. No separate POS rules tab. |
| 12 | Inventory across shops | Matches: stock by place, transfers, suppliers. No highlighted imbalance line. |
| 13 | Activate CRM | **Not built:** there is no CRM product (pipeline, segments, campaigns). Customer Return covers win-back. |
| 14 | Money | Matches in substance: money in and out, owed to you, you owe, expenses. Settlements and reconciliation are inside those, not tabs. |
| 15 | Locations and devices | Partly: label, status, last sync. No assigned user, app version or Assurance (Assurance is not a product yet). |
| 16 | Team, roles and audit | **Fixed:** the owner's Activity log on Team. The roles grid (who can discount, refund, close shifts) is not drawn as a table. |
| 17, 18 | Plan and billing, Reports | Built in R1 to R7b. |
| 19 | Pipeline | **Not built:** needs CRM. |
| 20 | Documents with a nudge | **Not built:** there is no Advanced Documents product (recurring invoices, automatic reminders). |

## Proposed steps (round 8)

Each step follows the usual loop:

1. Build.
2. Test the migration on PGlite.
3. Live test with ZZ throwaway data.
4. Collins runs the migration.
5. Live test again.
6. Commit.

| Step | What | Migration |
|------|------|-----------|
| R1 | Reports in the menu. Reports becomes a module with Basic reports and Your summaries (today's page); Advanced joins in R2. Basic reports from live records, with period and place filters and the free CSV export. | 0169 (one read-only function) |
| R2 | The advanced report catalogue, grouped by question. Each report gets its ready, needs-data or thin status from real coverage. The three ways to buy go into the price book and are paid through the existing quote and Balance. The first report is Slow and non-moving stock, with "Mark as do not reorder". | 0170 (report SKUs, report runs, a do-not-reorder flag) |
| R3 | The remaining Sales & Stock reports (restock, stock efficiency, sales performance, product performance), plus receivables. Business Decision Review, worked out by rules from the same records, with no AI. | 0171 (five report functions, the review, passes on sale) |
| R4 | Products and setup, Bulk Setup part one: the five routes, upload with a free analysis (columns, duplicates, missing prices, pack sizes), saved mapping, capacity packs and quote, and recent setup jobs. | 0172 (setup jobs, mapping profiles, capacity) |
| R5 | Bulk Setup part two: review and manifest, import in resumable batches, the import report with stock reconciliation, and the link to the Counter setup. | 0173 (approval, batches, opening stock) |
| R6 | Supplier update: matching, cost changes with price rules, and conflicts. | 0174 (supplier cost, changes) |
| R7a | Services and billing part one: the Add tab rebuilt around the job, the new package line-up with Protect My Business, Coming soon with "Tell me when", and the free basics' live use. | 0175 (Tell me when, Protect My Business) |
| R7b | Customer Return: from quote to paid to a draft win-back workflow to the owner's approval to running, with stop. | 0176 (the package, its workflow) |
| Later | The AI parts: AI Bulk Setup from photos and PDFs, Get ready to sell online, "Ask about this report", and One business question a day. Also the phone versions of Products and setup. | |

## Decisions for Collins

1. **Order.** I recommend Reports first (R1 to R3).
   - Basic reports are free, every business benefits, and there is no payment risk.
   - Then Products and setup (R4 to R6), then Services and billing (R7).
2. **Prices.** The design marks every price as a Ghana price test, not approved. I would load them into the price book exactly as drawn:
   - reports: GHS 10, 35 and 80;
   - Bulk Setup: GHS 25, 75, 150 and 250;
   - Customer Return: GHS 265.

   Prices can be changed later in the price book without code. Or you give me approved figures.
3. **AI.** The app has no Claude API key or client today. Those parts wait under "Later" until you decide on the key and the cost. Nothing else depends on them.
4. **Excel files.** The design accepts .xlsx as well as CSV. Reading .xlsx needs one small library (SheetJS, community edition). The other choice is CSV only for now, with "Save as CSV" help.
5. **Stock Across My Places.** It is not in the design's package line-up. Keep it on the page, or drop it from the packages page (it stays buyable in Add to your business)?

## R1 results

Built:
- `0169_basic_reports.sql`: `basic_report_figures(p)`, read only. It works sales out the way Home does.
- `lib/reports/basic.ts`, `app/reports/page.tsx` (Basic reports).
- `app/reports/summaries/page.tsx`: the old `/reports`, moved.
- `app/api/reports/export/route.ts`: the free CSV export.
- The menu entry, the Reports module header and tabs, and the access rules.

Local test on PGlite: 18/18.

Live test before 0169: 13/13 (one wrong check in the test was removed). Covered:
- the menu;
- both tabs;
- a page that degrades when its figures cannot be read;
- the export adding up to net sales, by place;
- an accountant limited to one place;
- a cashier refused;
- bad dates refused.

Live test after 0169 (Collins ran it on 5 December): 21/21. It checked:
- net sales, sales count, average, top products, MoMo and cash, and stock;
- one place alone;
- the place-limited accountant;
- a custom period kept within a year.

One check had matched the sidebar's "Sales" link instead of the figure; it was fixed and re-run.

Screens were checked at 1440px and at 375px:
- nothing scrolls sideways;
- every control is at least 44px.

Two fixes came from that:
- a single day now shows a sentence instead of one bar filling the chart;
- the bottom row has no empty column when expiry is not tracked.

### Choices made while building

1. **"Products and setup" in the menu waits for R4.** Renaming Products now would point the new name at the old screen.
2. **Who can export.** The export needs the data-export permission: the owner and the accountant. Managers can see reports but not export, as the permission catalogue (0074) already says.
3. **Place limits.** A member limited to some places sees and exports only those, and is never offered "All places".
4. **Low and out are counted apart.** Low means some left but at or under its mark; out means none left. (Home counts an empty product as low too.)
5. **The Sales & Stock invitation waits for R2.** The design's invitation on the Basic tab only appears once there is something to buy.
6. **Unsent sales are named.** A till holding unsent sales is named at the top, so missing sales are never read as zero (addendum gate 4).

## R2 results

Built:
- `0170_advanced_reports.sql`:
  - the three ways to buy in the price book (GHS 10, 35, 80), kept out of Add to your business;
  - a report unit as a fourth pack capability, and `settle_ascend_order` (copied whole from 0156) creating it on payment;
  - `report_run`, one kept report per business, place, period and day;
  - `report_coverage(p)`, `slow_stock_figures(p)`, `make_report_run(p)`;
  - `catalogue_item.do_not_reorder`, `set_do_not_reorder(p)`, and `reorder_suggestions` (copied whole from 0135) leaving those products out.
- `lib/reports/advanced.ts`: the catalogue, statuses from coverage, access (pass or units), runs.
- `/reports/advanced` (the catalogue), `/reports/advanced/[report]` (preview and buy), `/reports/advanced/view/[id]` (the report).
- `/api/reports/advanced` (make, do not reorder) and `/api/reports/advanced/raw` (a report's rows, free).
- The Basic tab's one invitation, shown only when the records can support the report.

Local test on PGlite: 40/40.

Live test before 0170: 10/10. The pages hold up and sell nothing until the migration is in.

Live test after 0170 (Collins ran it on 6 December): 35/35. It covered:
- the catalogue, statuses, prices and the folded Customers group;
- the buy page's real facts and coverage bars, and the GHS 10 quote;
- a manager asked to get the owner to buy;
- paying from the Balance, making the report, reopening it free the same day, and a second place refused with nothing charged;
- the report's figures, actions and raw CSV;
- the place-limited accountant kept out of Main's report;
- do not reorder by the manager, refused for the cashier, with its audit row.

Two checks in the test were wrong (the invitation is drawn in the browser; Customers is rightly folded when no sale has a customer) and were fixed.

Screens checked at 1440px and 375px: nothing scrolls sideways, every control is at least 44px. On the phone, "Last sold" and the cost now carry labels.

### Choices made while building

1. **The passes are shown, not sold, until R3.** Only one of the five Sales & Stock reports exists, so both passes are in the price book as "coming" and say "Opens when its reports are ready". R3 switches them on.
2. **One report unit is good for any released report** and does not expire. In R2 that can only be Slow and non-moving stock.
3. **One place at a time.** With several places, an advanced report is made for one place; the design keeps side-by-side places for Multi-location Intelligence.
4. **Who does what.** Buying needs the business-settings permission (the owner). Making a report that is paid for, and its raw data, are for anyone who can see reports (owner, manager, accountant), within their places.
5. **Do not reorder** is offered on the "Stop reordering" and "Review price" rows, needs the stock permission, and only stops reorder suggestions: the product can still be sold and restocked by hand, and it can be undone from the report.
6. **Report PDF** is the browser's Save as PDF, with no PDF library.
7. **"Ask about this report"** waits for the AI decision.
8. **Slow stock needs about 60 days of sales**, otherwise the report says "Not enough history yet" and is not sold.
9. **"Keep using basic reports"** puts the invitation away for 30 days on that device.

## R3 results

Built:
- `0171_more_advanced_reports.sql`:
  - both passes on sale (GHS 35 and GHS 80), and the review on its own at GHS 30 as drawn, with a review unit as a fifth pack capability (`settle_ascend_order` copied whole from 0170);
  - `restock_figures(p)`, `stock_efficiency_figures(p)`, `sales_performance_figures(p)`, `product_performance_figures(p)`, `receivables_figures(p)` and `decision_review_figures(p)`;
  - `make_report_run(p)` redefined for all seven reports and who covers what.
- `components/reports/ReportViews.tsx`: the six report bodies, tables that stack into cards on the phone.
- `lib/reports/views.ts`: labels, and the raw CSV for every report from the same kept figures.
- The buy page lists its ways (one report, Sales & Stock, Complete) with prices; the catalogue's pass cards sell the passes.
- The Basic tab's invitation now reads "Know what to restock, what to stop buying and where your money is tied up." and leads to Advanced reports.
- Until 0171 is in, the six new reports read as coming and nothing about them sells, so nobody pays for a report that cannot be made.

Local test on PGlite: 41/41.

Live test before 0171: 15/15.

Live test after 0171 (Collins ran it on 6 December): 33/33. It covered:
- the catalogue with the passes on sale;
- the Sales & Stock quote at GHS 35, paid from the Balance;
- four reports made in the pass, while receivables and the review were refused under it;
- each report's view and raw CSV;
- the review at GHS 30 paid and made with its unit, and a review unit refused for receivables;
- the place-limited accountant kept out.

Receivables was then checked by buying Complete on the same test business.

Screens checked at 1440px and 375px for all six reports and the catalogue: nothing scrolls sideways. The only control under 44px is the place switcher in the app's top bar, which is not part of R3.

To carry into 0172: two wording slips in the review's stored text when a count is one ("ZZ Water are out", "1 expire within 30 days"). `decision_review_figures` will be redefined there with the singular forms.

### Choices made while building

1. **Both passes go on sale.** All five Sales & Stock reports now exist.
2. **The review is GHS 30 on its own**, as drawn, or in Complete Business Intelligence. A one-report unit does not make a review, and a review unit makes nothing else.
3. **Sales & Stock does not cover receivables or the review.** Those are in Complete only, as the design groups them.
4. **The review picks its three priorities by rules**, from restock, overdue money, expiring stock, slow stock and a sales drop of 10% or more. Expired stock always comes first; the rest are ordered by the money each involves. Each says its evidence and what it is based on.
5. **Money reads "partly included" and customers "left out"** in the review until Gross margin and Customer repeat analysis exist; the review says so.
6. **Products added in the last 60 days are "too new to judge"** in Stock efficiency and are not counted as slow.
7. **Restock pace is the last 30 days of sales**, with no forecasting; the suggestion fills 30 days after stock on order, or uses the product's own reorder quantity.

## R4 results

Built:
- `0172_bulk_setup.sql`:
  - the four Bulk Setup packs as drawn (250 for GHS 25, 1,000 for GHS 75, 2,500 for GHS 150, 5,000 for GHS 250), price tests, kept out of Add to your business;
  - Bulk Setup capacity as a usage pack that lasts 90 days (`settle_ascend_order` copied whole from 0171);
  - `setup_job` and `mapping_profile`, with `save_setup_job(p)` and `cancel_setup_job(p)`;
  - `decision_review_figures` copied whole from 0171 with the two wording fixes for a count of one.
- `lib/setup/bulk.ts`: column guessing (with unit and pack size), the free analysis, the recommended pack.
- `/products/setup`: Add products your way, with five routes (free first), the drop zone, recent setup jobs, the packs and what you have.
- `/products/setup/[id]`: the free analysis, the column mapping you can correct, capacity and a held quote.
- `/api/setup`: analyse, remap, cancel. The standard template at `/ascend-product-template.csv`.
- Products links to the new page; an empty catalogue offers "Bring a spreadsheet or POS export".

Local test on PGlite: 23/23. Live test before 0172: 9/9.

Live test after 0172 (Collins ran it on 6 December): 27/27. It covered:
- the five routes, the template and the packs;
- a cashier refused;
- the free count of a sample export (duplicates, missing price, carton, leading zeros);
- the GHS 25 quote, and GHS 75 when 1,000 is chosen;
- the manager asked to get the owner to buy;
- the same file reopening its job;
- correcting a column, and the saved columns reused by a second file;
- removing a job;
- paying from the Balance, a 90-day pack, and the job then covered;
- nothing created in the catalogue.

Screens checked at 1440px and 375px: nothing scrolls sideways; the only control under 44px is the app's place switcher.

### Choices made while building

1. **The free import stays free and unchanged.** It is the design's "Import my spreadsheet" route: the template, and you match the columns yourself, up to 2,000 rows. Bulk Setup is the paid route for any export, up to 10,000 rows.
2. **CSV only for now.** An Excel file gets "Save as CSV" help, until you decide on xlsx.
3. **AI Bulk Setup** points to products from photos (Smart Setup), which works today; price lists and PDFs wait for the AI decision.
4. **What uses capacity:** only products that would come in. Duplicates (same barcode, same SKU, or the same name when a row has neither), products already in the catalogue by SKU or barcode, rows with problems and rows with no name never do.
5. **The analysis is free and kept as a job,** with the file's cells, so a column can be corrected without bringing the file in again. The same file again reopens its job. Removing a job deletes its rows and keeps its counts.
6. **Saved columns** are found by the file's exact headers and used for the next file with the same headers.
7. **The recommended pack** is the smallest that covers what the file needs beyond capacity you already have; past 5,000 it is a quote.
8. **Who does what:** bringing a file in needs the product permission (owner, manager); buying capacity needs the owner.
9. **The stock place** is chosen when the file is dropped, when a business has more than one place.

## R5 results

Built:
- `0173_bulk_setup_import.sql`:
  - `setup_job` keeps the decisions, the approved manifest (with a version), its summary, the stock cut-off, who approved it, and the report;
  - `catalogue_item.setup_job_id`, so the report finds the products a job created;
  - `setup_batch`: the manifest in batches of 250;
  - `approve_setup_job(p)`: checks rows, permission (stock needs the stock permission), place, cut-off and capacity, then stores the manifest and its batches;
  - `import_setup_batch(p)`: runs the next batch in one transaction, so a batch that is cut off leaves nothing; a finished batch is never run again; capacity is used once per product; opening stock is one opening balance movement per product, dated at the cut-off; the last batch writes the report.
- `lib/setup/review.ts`: the review built from the kept cells and the owner's choices, run on the page and again on the server when approving.
- `/products/setup/[id]/review`: missing prices, duplicates with differing prices, pack size, stock cut-off and place, the manifest as choices change, where products appear, "Approve without the N and price them later".
- `/products/setup/[id]`: "Review before anything goes live" once capacity covers the file; while importing, the batches running with "Pick up where it stopped"; when done, the report (accepted, skipped duplicates, failed, capacity left), stock reconciliation, what still needs you, where products are, and next steps (the Counter, the shop, Products).
- `/api/setup`: approve and import_batch. `/api/setup/report`: the report as CSV, free, one line per row of the file.

Local test on PGlite: 23/23. Live test before 0173: 18/18. Review screen checked at 1440px and 375px before 0173: nothing scrolls sideways, every control 44px or more; the manifest matched the server's count after pricing, choosing a duplicate and a pack size.

Live test after 0173 (Collins ran it on 6 December): 34/34. It covered:
- a future cut-off refused, approval of 4 products in 1 batch, approving twice refused;
- the manifest (the chosen duplicate's price, the owner's price, a carton in pieces with cost per piece) and its summary;
- a product added by hand between review and import failing without a charge;
- the batch finishing the import, and running it again changing nothing;
- 3 products tied to the job, 32 units as opening balances dated at the cut-off, 3 capacity used;
- the report, reconciliation (72 approved, 32 recorded, difference 40), what still needs you, next steps;
- the CSV export with one line per row, refused for a cashier;
- the job listed as done, approval and import in the audit log.

Report screen checked at 1440px and 375px: nothing scrolls sideways, every control 44px or more.

### Choices made while building

1. **Rows left out for a price are added by hand.** They are listed in the report and its export, and never use capacity.
2. **A pack size turns stock and cost into pieces; the selling price stays as written.** The review says to check it is the price of one piece.
3. **No undo for a Bulk Setup import.** Products can be changed or archived one by one; the free import keeps its undo.
4. **Opening stock is dated at the cut-off** the owner gives (now by default, no more than 60 days back), at one place.
5. **Batches of 250,** each saved whole or not at all.
6. **A product added by hand between review and import is not created twice:** that row fails as "Already in your catalogue since the review" and is not charged. Matching is by SKU, barcode or name, as in the free import.
7. **Shop and Discover:** imported products are active, so they show where the shop already shows active products with a price; nothing is published separately.

## R6 results

Built:
- `0174_supplier_update.sql`:
  - `catalogue_item.supplier_cost` (and when), the latest cost a supplier file gave;
  - `supplier_change`, one row per product an update changed or left for changing by hand;
  - `setup_job` keeps when its update was applied and its report;
  - `apply_supplier_update(p)`: the owner's rule, capacity once per change, price history for every moved price, apply what capacity covers and leave the rest by hand.
- `lib/setup/supplier.ts`: matching by SKU and barcode into new products, cost changes, unchanged and conflicts; the margin price worked out as the database does.
- `/products/setup/[id]/update`: the four counts, cost changes with Keep my selling prices or Keep my margin, conflicts, new products leading to the review, capacity with a held quote or "Do the rest by hand, free", then the result with what still needs you.
- The job page offers "Update my costs from this file" when a file holds products you already have and a cost column.
- `/api/setup` supplier_update; `/api/setup/report?kind=update` exports every change, free.

Local test on PGlite: 20/20. Live test before 0174: 12/12. Screen checked at 1440px and 375px: nothing scrolls sideways (cost rows stack on a phone), every control 44px or more; the margin prices on screen matched the database's.

Live test after 0174 (Collins ran it on 6 December): 25/25. It covered:
- the sample list sorted into 2 new, 4 cost changes, 1 unchanged and 1 conflict, with the reason;
- a cashier refused; the manager asked to get the owner to add capacity;
- applying without capacity refused with what is needed; the held GHS 25 quote, paid from the Balance;
- Keep my margin: 4 applied, prices 49.50, 21.20, 34.10 and 66.00, supplier costs set, average cost kept;
- unchanged, conflict and missing products untouched; 4 price history rows; 4 capacity used;
- applying twice refused as already applied (a fix made during the test: it first said no cost differed);
- the result screen, the CSV export, the review then holding only the 2 new products for their prices;
- the audit row.

Result screen checked at 1440px and 375px: nothing scrolls sideways, every control 44px or more.

### Choices made while building

1. **Supplier cost is kept apart from average cost.** A new price list does not change what stock on hand cost; average cost is only filled where it was empty. Margins are kept against the last supplier cost, else the average cost.
2. **Keep my margin rounds up to the next 10 pesewas,** in both directions of cost. A product with no earlier cost keeps its price.
3. **Keep my margin needs the permission to change prices.** Without it, costs can still be updated with prices kept.
4. **Each changed record uses one unit of Bulk Setup capacity;** unchanged rows, conflicts and new products never do here. New products come in through the review, charged there.
5. **Conflicts** (SKU and barcode pointing at different products, the same SKU with a different barcode, a barcode on an archived product, a name match with no code in common, a carton cost with no pack size) wait for the owner and change nothing.
6. **One update per file.** Bring the next price list in as a new file.
7. **Nothing is deleted or archived** because a file leaves a product out.

## R7a results

R7 was split so each migration can be tested on its own: R7a here (0175), Customer Return in R7b (0176).

Built:
- `0175_services_catalogue.sql`:
  - `service_interest`, one row per business and service; `register_service_interest(p)` for whoever manages the business's settings, audited once;
  - Protect My Business: product set, capability and `protect_30d` at GHS 60 for 30 days, with its free way;
  - report summaries take the new kind.
- `lib/reports/build.ts`: the Protect review, built by the relay into Your summaries, from the records themselves. It covers:
  - refunds against the week before, and who made them;
  - sales reversed or cancelled;
  - stock written off or counted down, valued at cost;
  - cash short or over at each close, with the note.
  - What stands out is worked out by plain rules, with no AI, and the review says what it could not see.
- `/billing/add` rebuilt:
  - five job tiles and a search box;
  - at most two suggestions with Not now (moved here from What you have);
  - every service folded under its job, each opening a side panel with its options, price, how you pay, the free way and what it opens;
  - Coming soon folded, with Tell me when.
  - Every price is read from the price book, and it all works by links, with no script needed.
- `lib/billing/services.ts`: the services by job, and what each one opens.
- Outcome packages: Stock Across My Places left the line-up; Protect My Business joined it.
- What you have: the free basics as drawn, each with its live use (phones, products and services live, people and locations, customers).
- `/api/billing` notify_me.

Local test on PGlite: 9/9. Live test before 0175: 18/18. Screens checked at 1440px and 375px: nothing scrolls sideways, every control 44px or more, the panel is full width on a phone.

Live test after 0175 (Collins ran it on 6 December): 33/33. It covered:
- Tell me when: noted once, asking again changes nothing, one audit row, a cashier refused;
- the Protect panel and its GHS 60 quote;
- Protect bought from the Balance and running for 30 days;
- the review built when the summaries page opens: 3 refunds for GHS 180 against 1 the week before, the reversed sale, 4 units written off worth GHS 120 at average cost, short at 2 closes for GHS 45, over at 1;
- the flags in plain sentences, Protect listed as paid, and Add showing "You have this".
- One run before that had a single failure on "asking again changes nothing" that did not come back in direct calls or on the clean rerun.

The Protect summary and panel were checked at 1440px and 375px: nothing scrolls sideways, every control 44px or more.

### Choices made while building

1. **Stock Across My Places** left the packages page, as the design shows. Multi-location inventory is still bought on its own in Add to your business, under Run your team.
2. **Protect My Business** contains:
   - a weekly review of refunds, reversed and cancelled sales, stock written off or counted down, and cash differences at each close;
   - what stands out, written as plain sentences.
   - Needs attention on Home, approvals and security alerts stay free.
3. **Customer messages** shows in Sell more and offers Tell me when until Customer Return arrives in R7b.
4. **One business question a day** is left out until the AI decision.
5. **Prices are the approved price list's,** not the design's planning numbers (for example Done-for-you setup is around GHS 500, not 250).

## R7b results

Built:
- `0176_customer_return.sql`:
  - Customer Return, GHS 265 for 90 days: campaign preparation GHS 25, a 90-day follow-up workflow GHS 90, and 300 WhatsApp messages GHS 150. The quote shows those three lines (`price_book_entry.quote_lines`).
  - Paying makes a draft win-back workflow that sends nothing, and a pack of 300 messages only this workflow uses (`win_back_sends`).
  - `save_win_back`, `approve_win_back`: the owner's choices, approved as seen. Approving also approves the order and starts the 90 days.
  - The generic approve paths refuse it.
  - `win_back_customers`: regulars (two purchases or more) quiet for 30, 60 or 90 days, and which of them can be messaged.
  - `run_win_back`, each relay tick, between 9am and 7pm only:
    - one message, then one follow-up 14 days later if chosen;
    - none to anyone who came back, replied STOP or withdrew consent;
    - nothing at all until WhatsApp approves the message;
    - stops at 90 days or when the messages are used, never charging the Balance;
    - a message WhatsApp fails gives its unit back.
- `/billing/customer-return`:
  - quote, paid, your approval, running;
  - who it could reach and what is in it;
  - the draft with 30, 60 or 90 days (with counts), the offer line, the follow-up choice, the message as it will read, and what happens when you approve;
  - running: what went out, who came back, messages left, recent runs and Stop workflow, which asks once.
- Customer Return appears first on Outcome packages ("Fits you" with the counts), under Sell more in Add, and on Workflows.
- The quote page and What you have send the owner to the draft instead of a one-tap approve.

Local test on PGlite: 28/28. Live test before 0176: 5/5, and the R7a live test still 33/33.

Live test after 0176 (Collins ran it on 6 December): 22/22. It covered:
- the package first and fitting, with 4 regulars inactive and 2 reachable;
- the quote's three lines; paying from the Balance into a draft and a 300-message pack;
- the quote page and What you have sending the owner to the draft, and the generic approve refused;
- the draft with counts, message and facts; a cashier refused; an offer with a link refused;
- approval: the order running and the 90 days from approval; approving twice refused;
- one relay tick sending nothing while WhatsApp has not approved the message;
- the running page, Workflows, Stop, the ended page offering it again, and the audit rows.

**A bug found by this test and fixed:** What you have crashed for any business holding a pack it had no words for. That covered report, review, Bulk Setup and Customer Return packs, a gap since R2. Every pack now has its words, and an unknown one reads as units. No real business held such a pack, so nobody was affected.

The draft and running screens and the packages page were checked at 1440px and 375px: nothing scrolls sideways, every control 44px or more.

### Choices made while building

1. **The 90 days start at approval, not payment,** as the design says. The entitlement moves with it.
2. **The 300 messages are only for Customer Return.** Invoice and booking reminders never use them, and the workflow never uses the Balance. When they run out it stops. Unused messages stay yours after it ends.
3. **Regulars are customers with two purchases or more.** Inactive means no purchase for 30, 60 or 90 days, chosen by the owner. Customers who pass the mark while it runs are added.
4. **At most two messages per customer:** the first, and one follow-up after 14 days to anyone who has not come back. A purchase after the first message counts as coming back.
5. **Sending hours are 9am to 7pm.** The daily marketing limit and any restriction still apply through queue_message.
6. **The offer line is the owner's own words,** up to 120 characters, with no links. The rest of the message is fixed, because WhatsApp approves the wording.
7. **Nothing is sent until WhatsApp approves the two message templates.** The page says so, and no messages are used meanwhile. Submitting them to WhatsApp is a step outside the app.
8. **Approving with nobody reachable is allowed.** The page says so, and customers who qualify later are added.


## Bulk Setup reads Excel (after R7b)

Collins asked for Bulk Setup to accept Excel. No migration: the server already takes headers and cells.

- `lib/setup/xlsx.ts` reads .xlsx in the browser with no library (the zip is opened with the browser's own DecompressionStream, the XML read directly). It loads only when an Excel file is chosen, about 3 KB, and avoids the npm `xlsx` package and its known vulnerabilities.
- It takes the first sheet with a header and at least one row, so a cover or notes sheet is skipped. Text cells keep leading zeros, numbers come back as Excel shows them (0.1+0.2 is 0.3, 13-digit barcodes intact), date cells become YYYY-MM-DD (1900 and 1904 systems), rich text is joined, a formula gives its saved value.
- The file hash is of the file's bytes. .xls, .xlsm, .xlsb, .numbers and .ods get one message to save as .xlsx or CSV; a password-locked or old-format file and a damaged file each get their own.
- Tested: 5,000 rows read in under half a second in Node; on live a ZZ business dropped a two-sheet workbook and got 5 products, 1 duplicate by barcode, 1 missing price, SKU leading zeros kept, and the stored cells equal the reader's output; the three problem files show their messages; 375px and 1440px clean. Cleaned up.
- The free "Import my spreadsheet" path reads .xlsx too, with the same reader and messages (tested on live: 4 new products, SKU 00123 kept, barcode intact, the missing price left empty, the duplicate SKU flagged; 375px clean).

## Products and setup made the way in (after R7b)

Collins saw the old photo page when adding products: the new Products and setup page (R4 to R6) was built but reachable only from one small link on Products.

- **Menu:** "Products and setup" under Run the business, before Inventory, as the design draws it (Office, Products and setup, Inventory, Reports). The longest matching menu item lights up, so a setup page does not light Products too.
- **Its own header and tabs:** "Ascend Setup · Products and setup" with the design's line, and tabs Add products and Counter setup (Devices), on the setup page, a Bulk Setup job, its review and the supplier update.
- **Every Add products button leads there:** Home's quick action, Products' main button, the empty Products and Inventory screens, and the setup checklist. Shop's own Add products and Add from photos keep the photo page.
- **Add products myself:** a form for one product at a time, by hand, free, no photo needed (`/products/add?way=hand`): name, selling price (left empty if unsure, never guessed), group kept for the next product, a list of what was just added. On the till at once, off the Shop until the owner chooses (set_channel_listing, no migration). Never uses a Smart Setup unit.
- **A bug fixed on the way:** saving a product and asking for photo suggestions required the Shop (`shop.storefront`), so a POS-only business could not add a product from the photo page either. Both now need `catalogue.core`, which every selling business holds.
- Tested on live with a POS-only ZZ business: the menu, Home's buttons, the form refusing "abc" as a price, two products saved (GHS 45.50 and no price), both in Products, both hidden from the Shop; 375px and 1440px clean. Cleaned up.
- Still not built, as planned: the phone versions of Products and setup (screens 28 to 32) and the AI parts (AI Bulk Setup from photos and PDFs, Get ready to sell online).

## Products and setup on the phone (screens 28 to 32)

Built into the web app below tablet width, where merchants use Ascend on a phone today (the Expo app in `mobile/` is still at Phase 0). No migration.

- **Add products (28):** the five routes as rows you tap, free first (Add one at a time, Standard template, Bulk Setup, From product photos, Let Ascend do it), a short headline, and "Big file with duplicates or stock for several places? Start here and finish on a computer. It is the same job."
- **Review products (31):** products without a price one at a time: row and SKU, name, category, barcode, cost, opening stock, the price box, Skip or Save price, next, and how many are left. Then Ready to approve (with "Approve without the N and price them later" and "Price the N I skipped"), approved from the phone with the stock counted as of now.
- **Finish on a computer (32):** when duplicates with different prices, cartons without a pack size or more prices than the phone shows are left: the job reference, prices set on the phone, what is left for the computer, the capacity, "Send me the link" (the phone's share sheet, or the link copied) and "Keep going on this phone" (the full review).
- **Saved part-way:** a new `save_draft` action keeps the review's choices in `setup_job.decisions` before approval (the column from 0173, read by nothing before approval). The phone saves each price as it is set; the computer review saves a moment after each change. Either opens where the other stopped.
- From product photos (29) is the Smart Setup page that works today; the Bulk Setup job page (30) already reads well at 375px.
- Tested on live with a ZZ business: two prices set and skipped on the phone, the page reloaded and carried on, the computer review showed the phone's price, the rest priced and approved from the phone (3 in, 66 units reconciled, capacity 250 to 247); a file with a duplicate at two prices handed over to the computer, and Keep going on this phone kept the price and offered the duplicate choice; 375px clean. Cleaned up.
