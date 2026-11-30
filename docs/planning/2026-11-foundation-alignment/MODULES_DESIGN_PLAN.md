# Business modules: one look across Documents, Office, CRM and Services

26 November 2026. For Collins to approve before anything is built. Paystack waits until this is done.

Source: `Ascend Business Modules.dc.html` (v1, "PRDs v3.0 and CRM v2.0, 8 Nov 2026") and the four module files attached: `Ascend Documents Web`, `Ascend Office Web`, `Ascend CRM Web`, `Ascend Services Web`. The index also draws **Shop** (screens 15 to 18) from `Ascend Shop Web`, and the customer's phone screens (4 to 6, 18, 22, 23) from `Ascend Customer Phone`; neither file was attached, so Shop and the phone screens are not in this plan yet.

The short version: the four modules share one frame, and most of it is look and feel Ascend can adopt now, on every module page at once, from data it already has. Inside each module the designs also draw things Ascend does not do yet (a sales pipeline, campaigns to customers, leave, pay links, recurring invoices). As in the v3 move (DESIGN_V3_PLAN, D3 exit gate), a screen shows only what Ascend can back with real data; those features are listed below as separate decisions, not drawn empty.

---

## 1. The frame the four modules share

This is what makes them feel like one product, and it is the part to build first.

1. **Sidebar in groups.** Home; **Sell**: Sales, Shop, Bookings; **Customers and money**: Customers, Documents, Money; **Run the business**: Office, Inventory, Reports. Small uppercase group labels, orange count badges, the business card at the top and the person at the bottom (which Ascend already has).
2. **A top bar on desktop.** Search ("Search documents, customers, amounts", worded per module), the place switcher ("All locations"), help, notifications with a count, and the module's one primary action ("New document", "New booking").
3. **A module header band.** White, under the top bar: a 44px teal tile with the module's icon, the kicker ("Ascend Documents") over the title, one line on the right saying what the module is for ("Create the document. Move the transaction forward. Keep the evidence."), and the module's tabs underlined beneath.
4. **Figures, then work, then a right rail.** Four figure cards in a row; the main list or board on the left; a 300px rail on the right of action cards: "Needs you today" first, with the one button that clears it ("Send 4 reminders on WhatsApp"), then shortcuts.
5. **Shared pieces.** Status pills in six tones (ok, warn, bad, info, mute, teal); filter chips with counts; small grey tags for "came from" ("Services booking", "Shop order"); initials avatars in a colour per person; a vertical timeline (an invoice's evidence trail, a booking's progress, a customer's history); a dark toast after an action.
6. **A gold card for the paid step up** ("Documents Plus", "Office Team Pass"), only where the business does not have it.

Ascend already has most of the parts (v3 tokens, `PageShell`, `Panel`, `FigureRow`, `Pills`, `AttentionList`), so this is mostly assembly.

## 2. Module by module

### Documents (`/documents`)
| Design | Ascend today | |
|---|---|---|
| All documents with "came from", amount, balance, status; filters by type with counts | Built in D3 (numbers, who, due, status, amount; filters) | Add "came from" and balance columns |
| Figures: outstanding, overdue, collected this month, average days to payment | Outstanding and overdue built | Collected and days to pay can be worked out from payments |
| Needs you today: overdue invoices, accepted quotations | Data exists | Build |
| Create a document: quotation, invoice, receipt, purchase order, delivery note, credit note | Quotation and invoice from the page; the rest exist as types or conversions | Build the grid for those Ascend can issue |
| Invoice page: document, payments received, balance, evidence trail | Invoices, payments and evidence exist; no invoice detail page | New page |
| Pay link, "Send reminder", automatic reminders | Not built (pay links need Paystack) | Decision 4 |
| Accepted quotation to agreement, invoice or order | Quotation to invoice exists; agreements do not | Invoice now; agreement later |
| Documents Plus (recurring invoices, signatures) | Not built, not priced | Leave out (decision 5) |

### Office (`/work`, `/team`)
| Design | Ascend today | |
|---|---|---|
| Today: due today, awaiting approval, at risk, team active; priority actions; work in progress; team today; schedule; business pulse | Work page has approvals, tasks, who is in; Home has the figures | Build as Office's first tab |
| Approvals: list by kind, detail with the rule, context and audit trail, approve or reject with a note | Approvals exist (refunds, purchases, expenses, discounts) | Restyle into list and detail |
| Work board: To do, In progress, Waiting, Done, by project | Projects and tasks exist | Board view of what exists |
| People: directory, today's status, attendance this week | Team page and attendance exist | Merge Team into Office as People |
| Leave, staff documents, a time-bound external accountant | Not built (accountants get access through Sharing) | Decision 4 |
| Office Team Pass card | Priced (team_ops_5/15/30), switched on by Ascend | Show for owners without it |

### CRM (`/customers`)
| Design | Ascend today | |
|---|---|---|
| Customers with segments, "came from", last visit, visits, lifetime, can message | Built in D3 (filters, spent, owes, last seen, consent) | Add came from and segment chips |
| Figures: customers, repeat share, inactive 90 days and what they spent, open opportunities | First three computable | Opportunities: decision 4 |
| Customer profile: contact, tags, consent, lifetime, visits, average gap, owes, one history across sales, payments, bookings, documents and messages | History exists as a drawer; no profile page | New page |
| Next action, opportunity, notes, tags | Not built | Decision 4 |
| Pipeline (seven stages) and campaigns to a group | Not built (only Discover promotion campaigns exist) | Decision 4 |

### Services (`/bookings`, `/services`, `/availability`)
| Design | Ascend today | |
|---|---|---|
| Day schedule by staff, coloured by deposit state, no-shows, blocked time | Bookings, deposits, staff assignment and no-shows exist; shown as a list | New day view |
| Requests to review, waiting on deposits | Data exists | Rail cards |
| Booking page: who, when, where, price, how it is going, payments, change it, policy, the customer in CRM | Partly in the bookings list | New page |
| Service setup with price method, deposit, cancellation policy and a live preview | Service catalogue exists | Restyle with preview |
| Classes (6 of 8), "Send pay links", rebooking reminders | Capacity and reminders not built; pay links need Paystack | Decision 4 |

## 3. How to build it

| Step | What | Exit gate |
|---|---|---|
| **M1 Frame** | Sidebar groups and labels; desktop top bar (place switcher, module search, primary action; notifications from the attention list); the module header band; pills, chips, tags, avatars, timeline and toast as shared components | Every module page in the new frame at 1440px and 375px; nav still follows capabilities |
| **M2 Office** | Today, Approvals, Work board, People (Team moves in) | Each tab with the business's own data |
| **M3 Documents** | List with came from and balance, figures, Needs you today, Create a document, invoice page with payments and evidence | Invoice page shows a real part-paid invoice correctly |
| **M4 Services** | Day schedule by staff, booking page, service setup with preview | A real day with deposits and a no-show |
| **M5 CRM** | Segments, figures, customer profile with one history | A real customer's history across till, shop and bookings |

Each step tested on live with throwaway ZZ data, like the inventory work, and no migration unless a figure needs one.

## 4. Decisions for Collins

1. **Order.** *Recommended:* M1 first, then Office, Documents, Services, CRM. Office's Today screen is where an owner starts the day, and approvals already flow there.
2. **Sidebar.** *Recommended:* the design's groups and labels. Three items today have no place in the design: **Products** (into Inventory, as its own tab), **Team** and **Work** (into Office, as People and Work), **Orders** (into Shop once the Shop design arrives; until then it stays under Sell). **Reports** is left out until there is a Reports page.
3. **Top bar.** *Recommended:* the place switcher (CLASmart has two places now), search within the module you are in, the primary action, and notifications from what Home's attention list already knows. A search across everything waits.
4. **Features the designs draw that Ascend does not do.** *Recommended:* left off the screens for now, each its own build later when you ask: sales pipeline and opportunities; campaigns to customers; customer tags, notes and next actions; leave and staff documents; recurring invoices, automatic reminders and signatures (Documents Plus); service agreements; class capacity. Pay links and "Send reminder with pay link" wait for Paystack.
5. **The gold upgrade cards.** *Recommended:* only for something with a price and a way to switch it on: the Office Team Pass yes, Documents Plus no until it exists.
6. **Shop and the customer's phone.** Attach `Ascend Shop Web` and `Ascend Customer Phone` and I will add them as M6.

---

## 5. Approved, and what was built

Collins approved decisions 1 to 6 as recommended on 26 November 2026.

### M1 Frame (done, 26 November 2026)

- **Sidebar groups.** Home; Sell (Sell, Sales, Orders, Shop, Bookings); Customers and money (Customers, Documents, Money); Run the business (Office, Inventory, Promote, Investment readiness); More as before. Work is now **Office**. Team folds into Office as its People tab, and Products into Inventory as its Products tab, whenever the module is there; each still stands alone for a business without the module (`FOLDED_INTO` and `earns()` in `lib/nav/workspace.ts`). The phone's four tabs are picked by how often a screen is needed (`rank`), not by sidebar order, so they are unchanged.
- **Desktop top bar** (`components/shell/TopBar.tsx`): the page's search and primary action (filled by the band through portals), the place switcher, and the bell. No help button: Ascend has no help page yet, and a button to nowhere is worse than none.
- **Place switcher.** Shown only with two or more places. Cookie `ascend_place`, set by `POST /api/business/place`, which accepts only an active place of the open business that the membership reaches (`location_scope`). The workspace resolver checks again on every read, so a forged cookie is ignored. Today it moves the shell's place name and every screen that reads `workspace.locationId`; the module lists follow it as each module is rebuilt.
- **Bell.** `GET /api/attention`, fetched after the page draws and again whenever it is opened. Built from the same rows as Home's "Needs attention" (`lib/reporting/attention.ts`, which Home now uses too).
- **Module header band** (`components/shell/Module.tsx`, identities and tabs in `lib/nav/modules.ts`) on Documents, Customers, Bookings, Services, Availability, Office (Work, People), Inventory (tabs moved up from the page, Products added), Products, Sales, Orders, Money and Shop. Loading skeletons match it.
- **Search and primary action in the bar** where the page could already back them: Customers (search, "Add customer") and Documents (search, "New quotation", "New invoice"). Both open their form through `?add=1` / `?new=`, then clean the address. Inventory's several stock actions stay at the head of the page rather than crowding the bar.
- **Shared pieces** for M2 to M5: `StatusPill` (six tones), `Tag`, `Avatar`, `Timeline` (`components/shell/Parts.tsx`) and `Toast` (`components/shell/Toast.tsx`). The existing `Pills` are already the design's chips with counts.
- `currentWorkspace` is cached per request, since the shell, the page and the band all ask.

Tested on live with a throwaway ZZ business (two places, a cashier limited to one, a sold-out product): 18 of 18 passed, covering the bell, the switcher's refusals, a forged place cookie, the folded sidebar, every band and tab set, and the bar's actions. Checked in the browser at 1440px and 375px with no horizontal scroll. ZZ data removed.

### M2 Office (done, 26 November 2026; 0139 run on live)

Office already had more than section 2 assumed: time off (0061, decided through `approval_request`), jobs with steps (0062), a schedule and a command centre. M2 reorganises them into the design's four tabs, and adds the one thing the board needed.

- **Today** (`/work`). For an owner or manager: the date and place, "N things need you" (requests waiting, tasks overdue, tasks due today), four figures (Due today, Awaiting approval with the GHS waiting, At risk = overdue plus waiting on someone, Team in today), Needs you first with one button each, Jobs in progress with progress bars and who is on them, and a rail: your check in, Team today, On today, the last 7 days, Start something, and the gold Office Team Pass card for an owner without `office.work` (links to Plan and billing, where the passes are priced). For anyone else: their hours, their work, and what they asked for with the answer and the decider's note.
- **Approvals** (`/work/approvals`). List with chips (Waiting, each kind waiting, Decided in the last 30 days) and a detail: who asked and their role, when, the amount or the days off, why it needs a decision (the business's own GHS limit for spending; the till rule for refunds and discounts), what it is tied to (receipt, what came back, the limit, the days), and a timeline. Turning something down needs a note. Staff see only their own requests.
- **Work** (`/work/board`). To do, In progress, Waiting and Done this week, filtered by job and by person, with the job and "came from" tags, due pills (Overdue N days, Due today, Due 27 Nov, Done 23 Nov), the person's initials, and Start, Waiting, Back on it, Done and Reopen on each card. One column at a time on a phone. Staff see their own work and work nobody has; the route refuses moving anyone else's.
- **People** (`/team`). Figures (on the team, checked in now, on time off, time off asked for), the team table with where each person works (only with more than one place), today (in since, off until, not in), the last 7 days (days, finished hours), Roles and Hours in the rail, and "Add someone" in the top bar.
- **Migration 0139** (`0139_task_moves.sql`): `set_task_status` moves a task between the four columns with its event in the same transaction (`office.task.moved`, or `office.task.completed` exactly as `complete_task` writes it), refuses a cancelled task and another business's task. It also adds `approval_request.decision_note`: `decide_approval` wrote the decider's note over the requester's reason, and for a purchase the approval trigger reads that same note to write the purchase order. The route now sends `decide_approval` no note and keeps the decider's words in the new column. Tested locally, 13 of 13.
- The old `WorkBoard`, `CommandCentre` and `Schedule` components are gone; their forms live in `components/office/OfficeForms.tsx`, shared by Today and the board.

Tested on live before 0139 with a throwaway ZZ business (an owner, a staff member, a cashier, a GHS 50 spending rule, a job, three tasks, a spend and a time off request): 31 of 31. After 0139 ran: 38 of 38, adding the moves (Start, Waiting, Done, a staff member refused on someone else's task, a cancelled column refused, one event per move) and the decision note (the reason kept, the note saved and shown to the person who asked). Checked in the browser at 1440px and 375px with no horizontal scroll.

Not built, as decided (decision 4): leave balances ("Leave left"), staff documents, and a time-bound external accountant (Sharing covers an outside accountant). The design's "Business pulse" of sales, bookings and cash is Home's job; Today shows the team's last 7 days instead.

### M3 Documents (done, 26 November 2026; 0140 run on live)

Two things the invoice page needed had no function behind them, and one existing button did not do what it said.

- **"Mark paid, make a receipt" recorded no payment.** It turned an invoice into a draft receipt, but an invoice's balance is worked out from payments (`document_amounts`, 0086), so the invoice stayed owed and kept being chased. Only a pay link could pay an invoice. That button is gone from the screens.
- **Migration 0140** (`0140_invoice_payments.sql`):
  - `record_document_payment` records money taken outside a pay link (cash, MoMo to the merchant's number, bank transfer, card) as a confirmed, `merchant_declared` payment against the invoice. Everything a pay link sets off follows: the receipt (0052), the commerce core's allocation (0083), the financial event (0100), and the invoice's status. Refuses more than is left, a future date, a pay link method, a quotation, a draft, another business's invoice, and a repeated tap (one `client_ref`, one payment). Needs `documents.create`.
  - `send_invoice_reminder` sends one reminder now, counted with the weekly ones (`queue_payment_reminders`, at most six, the same `reminder:<id>:<n>` key so the two never send the same one), not twice within 20 hours, and only counted when it is really on its way.
  - Tested locally: 28 of 28.
- **WhatsApp reminders on live are held.** The `invoice.reminder` WhatsApp template is "submitted" (waiting for Meta), and the email one is "draft". So reminders, including the weekly automatic ones, cannot go by WhatsApp yet. When Ascend cannot send one, the screen says why and offers "Send it from your WhatsApp" with the same words and the invoice link.
- **The list** (`/documents`, now `app/documents/(list)/` so its loading screen does not swallow a document page's 404): four figures (Outstanding, Overdue with the oldest, Collected this month with the pay link share when there is one, Average days to payment over the last 90 days), the table with "came from" (a booking, a shop order, a till sale, a job, "From QUO-0012", "A payment") and the balance, rows that open the document, search that also finds "where it came from", and a rail: Needs you today (overdue invoices with "Send N reminders", accepted quotations with no invoice yet, unsent drafts), Make a document, and How your documents look.
- **The document page** (`/documents/[id]`): the document as the customer sees it (lines, subtotal, paid, credited, balance due), Payment (total, received, balance, the progress fill, each payment with how, when, who recorded it or that the provider confirmed it, its reference and its receipt), Remind and Record a payment, Reminders, linked documents (made from, became, credited by) with the next step (Make the invoice, Make a proforma, Give money back, Send this out), and the Evidence trail built from the records (drafted, made from, issued, sent or not sent on WhatsApp or email, opened by the customer, reminders, payments, credit notes, paid in full). A receipt points back at the invoice it paid.
- Pay links, the QR on the invoice, Documents Plus (recurring invoices) and agreements are left off, as decided.

Tested on live before 0140 with a throwaway ZZ business (a quotation made into an invoice, an invoice 12 days overdue, an accepted quotation, a draft): 27 of 27, and in the browser at 1440px and 375px with no horizontal scroll. After 0140 ran: 40 of 40, adding a part payment by MoMo with its reference and receipt, the same tap twice, more than is left refused with the amount left, the rest in cash to paid in full, the receipt pointing back, a paid invoice not chased, a quotation refused, and a reminder that cannot go by WhatsApp held back with the merchant's own WhatsApp offered and not counted.

**Found while testing:** every `document.issued` WhatsApp message on live fails too ("WhatsApp will not deliver this outside a customer conversation until the template is approved"), so invoices are not reaching customers by WhatsApp; nothing is charged. The document page now has "Send it from your WhatsApp" (route action `share`: a customer link and the words, opened in the merchant's own WhatsApp). `NEXT_PUBLIC_APP_URL` is not set locally; the reminder and share links fall back to the request's own address, but the messages Ascend sends itself use only that setting, so it must be set on Netlify.

### M4 Services (done, 26 November 2026; no migration)

- **Bookings opens on the day** (`/bookings`, now `app/bookings/(list)/` for the same 404 reason as Documents): a column per person with each booking placed at its hour and coloured by where it stands (deposit paid, awaiting deposit, booked, request, no-show, done), agreed time off shown as Away, and a column for bookings nobody has been given. Day before and after, and back to today. On a phone the day is one list in time order. "All bookings" keeps the old list and week view. The rail: bookings this day, deposits in, booked value, no-shows; Requests to answer; Waiting on deposits.
- **Each booking has a page** (`/bookings/[id]`): the customer and their visit number, when and until, with whom, where (place or their address), price; how it has gone (booked, confirmed, started, done, did not come, cancelled with the reason, payments), from its own events; notes for whoever does it; money (deposit, payments, still to pay); who does it, and Accept, Start, Mark done, They did not come, Cancel with a reason; "Ask for the deposit on WhatsApp" from the merchant's own WhatsApp while a deposit is owed; and the customer's spend, bookings and what they owe.
- **Service setup** keeps its editor and adds "What customers see" beside it, updating as the form is filled in. Times are not invented in the preview: customers pick from availability.
- **Fixed:** the booking list's Accept, Start and Mark done buttons called the booking route with PATCH, which it has never accepted, so they did nothing.
- **Not built, as decided:** pay links for deposits ("Send pay links"), class capacity, rebooking reminders, cancellation policies (no such setting exists), and "Complete and take the balance at the till".

Tested on live with a throwaway ZZ salon (two stylists, the owner away from 17:00, a paid deposit, a deposit owed, a done booking, a no-show, a request for tomorrow with nobody assigned): 28 of 28, including Start and Mark done working again, accepting with nobody assigned refused until someone is given it, and cancelling with a reason. Checked in the browser at 1440px and 375px with no horizontal scroll.

### M5 Customers (done, 26 November 2026; no migration)

- **The list** (`/customers`, now `app/customers/(list)/` for the same 404 reason): four figures from the whole customer base whatever the search keeps (Customers; Came back, the share of customers who came more than once; Not seen in 90 days, with what they spent before; Owe you, with how many). Segments: Everyone, Came back, Owe you, Agreed to offers, Not seen in 90 days. The table: customer and number, came from, last visit, visits (till sales, shop orders and bookings; documents are paperwork about those), lifetime, owes you, and how they can be messaged. Rows open the profile. The search now narrows on this side, so the figures stay whole.
- **The profile** (`/customers/[id]`): who they are (number, email, how they first came, customer since, last seen), WhatsApp them from your own phone, New invoice; Offers and messages (their own orders always; offers only when agreed, with when and how it was recorded, from `consent_record`, and the switch for whoever holds `customers.manage`); four figures (spent with you, visits, how often they usually come back, owes you); and one history across till sales, shop orders, bookings, documents, payments and the messages Ascend sent, with filters, each entry opening its booking or document. Receipts made automatically for a sale or a payment are left out, since the sale or payment is already there.
- `customer_history` (0064) returns no ids, so the profile reads the source tables itself, each scoped to the business and the customer.
- **A data quirk to know:** "last seen" (`business_customers`, 0090) takes the latest of sales, orders, bookings and documents by their `created_at`. A till sale's receipt document is created as the sale syncs, so a sale that synced late counts as seen when it synced, not when it happened. Worth fixing in the function one day (use the document's `issued_at`, or leave receipts out).
- **Owe you** comes from the commerce core, so a completed booking nobody has paid for counts as owed, as it does on Money and Home.
- **Not built, as decided:** tags, notes, next actions, the pipeline and opportunities, and campaigns ("Message this group").

Tested on live with a throwaway ZZ business (a customer with a till sale, a finished booking, a part-paid invoice and an agreement to offers; one who came once 100 days ago; one who never came): 23 of 23, including the figures, segments, search, the profile's figures and history with its links, agreeing and opting out, and a customer of another business not found. Checked in the browser at 1440px and 375px with no horizontal scroll.

---

## 6. M6 Shop and the customer's phone (plan, 26 November 2026, for Collins to approve)

Source: `Ascend Shop Web` (Overview, Smart Setup, Orders) and `Ascend Customer Phone` (pay an invoice, waiting for MoMo, paid; the storefront; book a service, booked). Both arrived as bundled pages; the markup was unpacked and read as text.

### What Ascend has, and what it does not

| Design | Ascend today | |
|---|---|---|
| Overview: "Your Shop is live", link, Copy and Preview | Shop page with the link and share | Restyle |
| Figures: revenue 30 days, orders (paid, waiting), checkout to paid, repeat buyers | Revenue and orders from fulfilled orders; repeat buyers can be worked out | "Checkout to paid" needs online payment (Paystack) |
| From visit to paid (visits, viewed a product, started checkout, paid) | Not tracked: no storefront visits or product views are recorded, only Discover's own events | Decision 3 |
| Selling now, with low stock | Shop order lines and stock levels | Build |
| Discover: share of visits from Discover, promote | `discover_event` visits; Promote exists | Build, from Discover's visits only |
| Waiting for you: to pack, payment not confirmed, return requested, ready | Order statuses exist; returns go through refunds (0128) | Build from real statuses |
| Smart Setup: products drafted from photos, prices from POS, publish locked until priced | Not built: no photo-to-product drafting, no photo storage flow | Decision 4 |
| Orders: list by state, order detail with progress, honest payment state | Order list and statuses exist (`advance_shop_order`); payment is "pay on the day" | Restyle, plus decision 2 |
| Customer: pay an invoice with MoMo, approve on phone, paid | The invoice link page exists (`/d/[token]`); no online payment | Restyle; paying waits for Paystack |
| Customer: storefront with Verified label, search, categories, cart, returns line, Report | Storefront, basket and checkout exist (`/s/[slug]`); Report exists; a business has `identity_verification`; no return policy setting | Restyle; Verified only when verified |
| Customer: book a service with a deposit, booked | Booking flow exists (`/b/[slug]`); deposits need online payment | Restyle; paying waits for Paystack |

### Found while reading

**A shop order paid on the day is never recorded as paid.** Checkout says "you pay nothing now", and money changes hands at pickup or delivery. But nothing records that money, and the commerce core counts a confirmed or fulfilled order as owed until a payment says otherwise. So every pay-on-the-day order stays in "Owe you" (Customers, Money, Home) after the customer has paid. This is the same gap Documents had before 0140, and bookings have it too.

### Steps

| Step | What | Exit gate |
|---|---|---|
| **M6a Shop for the business** | Shop tabs: Overview, Orders (moves in from Sell), Products. Overview with real figures, Selling now, Discover, Waiting for you. Orders as list and order page with progress and honest payment state. **Migration 0141**: record a payment against a shop order or a booking at handover (cash, MoMo to the merchant, transfer), as 0140 does for invoices | A real order taken to fulfilled and paid, leaving "Owe you" |
| **M6b The customer's phone** | Restyle the storefront, the invoice page and the booking flow to the phone design: Verified label only for a verified business, search and categories, the cart bar, Report kept. Payment screens show what is true today (pay on the day, or how to pay the business) until Paystack | Each page at 375px against the design, with a real business |

### Decisions for Collins

1. **Order.** *Recommended:* M6a, then M6b.
2. **Recording payment at handover (migration 0141).** *Recommended:* yes, for shop orders and bookings, so pay-on-the-day money stops showing as owed, with a receipt each time.
3. **The visit-to-paid funnel.** *Recommended:* leave it off for now, and show the honest parts (orders placed, confirmed, paid). Counting storefront visits and product views needs a small new table and a tracker on the customer pages; it can be its own step if you want it.
4. **Smart Setup from photos.** *Recommended:* not in M6. It needs photo upload and an AI step that drafts products for the owner to check (Claude API), which is a product of its own. M6 keeps the rule the design shows that Ascend already follows: nothing goes on the Shop without a price. "Use prices from POS" applies already, since Shop and the till share one catalogue.
5. **Customer payment screens.** *Recommended:* restyle them now, but show only what works today. "Pay GHS 2,400" with MoMo and the approve-on-your-phone screen come with Paystack.

Collins approved decisions 1 to 5 as recommended on 26 November 2026.

### M6a Shop for the business (done, 26 November 2026; 0141 run on live)

- **Shop has tabs:** Overview (`/shop`), Orders (`/orders`, now folded into Shop in the sidebar, with Shop taking its place among the phone's tabs and its waiting badge), and Products.
- **Overview:** live or not, "Pay on the day" (true until online payments), "Verified business" only for a business whose identity Ascend has verified; the shop address, products on it, places; four figures from orders and payments (Shop sales over 30 days against the 30 before, orders accepted and waiting, paid in 30 days and what is still to collect, repeat buyers); Selling now with low and out of stock where stock is counted; Waiting for you (to confirm, to pack, ready for pickup, out for delivery, handed over but not recorded as paid); Discover (people who came from Discover in 30 days, and Promote).
- **Orders:** each order shows where its money stands ("Pay on the day", "Part paid", "Paid", "Handed over, not paid"), a filter for handed over but not paid, and a link to its page. The order page: lines, delivery, total, the honest payment line, how it is going (from its own events and payments), the money with "Record what they paid", the next step, and the customer.
- **Migration 0141** (`0141_payment_on_the_day.sql`): `record_order_payment` records money taken on the day against a shop order or a booking, as 0140 does for invoices: a confirmed, `merchant_declared` payment that makes its receipt and stops counting as owed. Needs `orders.manage` or `bookings.manage`. Refuses more than is left, an order not yet confirmed or cancelled, a booking not yet accepted, a pay link method, a future date, another business's record and a repeated tap. Route `payments/record`. Tested locally: 21 of 21, including the commerce core showing nothing outstanding once an order is paid. The booking page offers it too.

Tested on live before 0141 with a throwaway ZZ shop (three orders placed through the storefront's own route: one collected and unpaid, one confirmed, one waiting, one for delivery): 17 of 17, and in the browser at 1440px and 375px with no horizontal scroll. After 0141 ran: 24 of 24, adding GHS 100 by MoMo with its receipt on a collected order, more than is left refused with the amount left, an unconfirmed order refused, the rest in cash to paid, the order page and the overview following, and the customer's "Owe you" dropping to the one order still unpaid. A booking's GHS 455 balance after a GHS 195 deposit was also recorded through the same route, with its receipt.

### M6b The customer's phone (done, 26 November 2026; no migration)

The three customer pages already followed the v3 design closely (the booking flow, the storefront with its cart bar, search, categories and Report, and the invoice link page), so M6b closes the gaps with the phone design rather than rebuilding them.

- **Storefront** (`/s/[slug]`): "Verified business" beside the name, and "Checked by Ascend" in Who you are buying from, only when `business.identity_verification` is `verified`; where they trade (each place by name when there is more than one); a "Book a service" chip to the booking page when the business offers services with a price; "Best seller" on the product that sold most in 30 days, once it has sold at least 3.
- **Invoice page** (`/d/[token]`): the phone design's order. Who it is from (Verified only when verified), the invoice number and Part paid or Paid in full, the balance to pay large with the due date and who it is for, the lines with "Already paid" and "Credited", "See the full invoice" for every line, Paid so far (each payment with its method, date and receipt), and How to pay. **The online Pay button shows only when a Paystack key is configured** (`PAYSTACK_SECRET_KEY`); until then the page says to pay the business directly, with "Ask … how to pay" on WhatsApp when the business has a phone on its document branding. It never shows a button that cannot work.
- **Booking flow** (`/b/[slug]`): unchanged. It already shows price, time, deposit and what is left to pay after, and says plainly that the deposit holds the slot and is settled with the business. The design's "Pay GHS 195 and book" and the MoMo approval screens come with Paystack.

Checked with a throwaway ZZ business at 375px (storefront, invoice part-paid, booking), no horizontal scroll; the Verified label appeared only after the business was marked verified, and went when it was set back. ZZ data removed.

**Still on the list from M6:** the visit-to-paid funnel (decision 3), Smart Setup from photos (decision 4), and online payment screens (Paystack).


---

## 7. Round 2: the improved designs (plan, 26 November 2026, for Collins to approve)

Source: the Claude Design project, now on claude.ai (`AscendSME Mobile App Design`, 32 pages). Compared page by page with what M1 to M6 were built from: **Office, CRM and Services are unchanged.** What is new:

- **Documents** gains two screens: **New document** (index 04) and **How documents look** (index 05).
- **Shop, customer side** (index 19 to 32) is new: storefront, search and filters, product page, cart, guest checkout, waiting for payment, confirmed, order tracking, report a problem, and the same on a laptop.

Paystack stays on hold, so every screen that takes money online (pay link, deposit at checkout, "Approve on your phone", "Paid. Order confirmed.") is shown as it can work today: order now and pay on the day, or pay the business directly.

### Documents: New document

| Design | Ascend today | |
|---|---|---|
| Pick the type: quotation, invoice, proforma, receipt, purchase order, delivery note, credit note | Creates quotation, proforma, invoice, receipt and purchase order; credit notes come from an invoice; delivery notes cannot be created yet | Build the five; credit note from its invoice; delivery note is decision 3 |
| Start from blank, a till sale, a booking, a Shop order, or a copy of a past document | Only blank, and quotation to invoice | Build: the customer and items fill in from what is picked |
| The customer from CRM, with Change | A name and phone typed in | Build a picker over the customer list, with add new |
| Items from the catalogue with quantity steps, often added, prices editable for this document | Catalogue search and lines exist | Restyle as the design |
| Dates and terms, a note on the document | Due date exists; valid until for quotations exists | Build |
| Getting paid: pay link and QR, a 30% deposit, automatic reminders | Reminders exist (weekly while overdue); pay links and deposits need Paystack | Show reminders; the other two wait |
| A live preview of what the customer receives, in the chosen look | No preview | Build, from the same look the PDF uses |
| Send by WhatsApp, email, SMS link or PDF only | Ascend's WhatsApp waits for Meta; email exists; "Send it from your WhatsApp" exists | Build with what works |

### Documents: How documents look

| Design | Ascend today | |
|---|---|---|
| Templates: Classic, Modern, Compact | One look | Build the three, on screen and in the PDF |
| Logo and brand colour | Accent colour exists; no logo | Logo needs an upload (the product photo upload is the pattern) |
| Business details: name and address, phone and email, TIN, pay link and QR | Name, address and phone exist; no TIN field | Add TIN; pay link waits |
| Numbering: prefix per type, next number, add the year | Fixed prefixes with the year (INV-2026-0001), never repeating | Decision 4 |
| Default terms, signature areas on POs, delivery notes and agreements | A footer note exists | Build |
| Free and Documents Plus side by side, with Plus features locked | Documents Plus is not priced or switched on anywhere | Decision 2 |
| Samples: invoice, quotation, receipt (A4 and 80mm), PO, delivery note | PDFs exist for issued documents | Build the samples from the same renderer |

### Shop, customer side

| Design | Ascend today | |
|---|---|---|
| Storefront: verified, where they are, pickup and delivery up front, a promotion, bestsellers, bookable services, trust lines, Report | Storefront with verified (M6b), best seller, Book a service, search, categories, Report | Add pickup and delivery facts, a services row, trust lines; the promotion is decision 5 |
| Pickup "ready in 2 hours", delivery "same day, GHS 30", order before 3pm, returns within 7 days | None of these is a setting today, and checkout never adds a delivery fee | Decision 1 |
| Search and filters: sort, price range, in stock, pickup or delivery today | Search and categories | Build sort, price and in stock; "today" follows decision 1 |
| Product page: sizes, quantity, stock left, fulfilment and returns, who sells it, Report | Product page with stock left | Add the rest; sizes are decision 6 |
| Cart: quantities, "goes well with", checkout as a guest | Basket exists | Add suggestions from what is bought together |
| Guest checkout: pickup place or delivery with GhanaPost GPS, name and phone, an unticked offers opt-in, pay | Pickup or delivery address, name and phone | Add the place to pick up from, GPS or landmark, the opt-in; paying waits |
| Waiting for payment, confirmed | Order placed, confirmed on WhatsApp | Keep "pay on the day" until Paystack |
| Order tracking: paid, packed, ready or out for delivery, the rider, the receipt, report a problem | Not built: a customer cannot see their order after placing it | Build a private order link |
| Report a problem with photos; the shop sees it first, Ascend after 48 hours | Report exists, without photos or the 48-hour rule | Decision 7 |
| Desktop storefront, product page, checkout and confirmation | The storefront is responsive | Adjust to the desktop design |

### Steps

| Step | What | Needs a migration |
|---|---|---|
| **R1 New document** | The full page: type, start from, customer picker, catalogue items, dates and note, live preview, send | No (delivery notes: decision 3) |
| **R2 How documents look** | Templates, logo, colour, details with TIN, numbering, terms, signature areas, samples, and the PDF following the look | Yes: the look's settings, TIN, maybe numbering |
| **R3 Shop settings for the customer side** | Pickup ready time, delivery areas and fee, order cut-off, returns policy, contact line; checkout adds the delivery fee | Yes |
| **R4 The customer's shop** | Storefront facts, search filters, product page, cart suggestions, checkout with pickup place, GPS and opt-in, desktop layouts | No, after R3 |
| **R5 Order tracking and reporting** | A private link to the order (steps, what was paid, the receipt), report with photos and the 48-hour rule | Yes |

### Decisions for Collins

1. **Shop delivery and pickup settings (R3).** *Recommended:* yes. The design's "Free pickup, ready in 2 hours" and "Accra delivery, same day, GHS 30" need the shop to set them, and today a delivery order is charged no delivery fee at all. Set per shop: pickup ready time, delivery areas with a fee each, the cut-off time, and a returns policy line.
2. **Documents Plus.** It is drawn as a paid step (templates, logo, colour, numbering, terms, signatures) but has no price and no way to switch it on. *Recommended:* build the look settings for everyone now, with the Classic template and business details free, and mark the rest "Documents Plus" only once you give it a price. Or tell me the price and I gate it now.
3. **Delivery notes.** *Recommended:* yes, made from an invoice or a Shop order, with ordered and delivered quantities and signature areas, no prices (as drawn).
4. **Numbering.** *Recommended:* let a business choose the prefix (INV-, QUO-, RCT-) and whether the year is shown, keeping the never repeat, never skip rule. Changing the next number by hand stays off: a gap is a red flag in the evidence.
5. **The storefront promotion banner** ("December bridal: free wash with any bridal booking"). There is no shop promotion today. *Recommended:* a simple banner the owner writes (headline, one line, a link to a service or product), built in R3.
6. **Sizes on the product page.** The catalogue has variants underneath, but the storefront does not sell them. *Recommended:* add choosing a variant (size) to the product page, cart and order, since a shop with sizes cannot sell properly without it.
7. **Report with photos and the 48-hour rule.** *Recommended:* yes. Photos through the same upload as product photos; the shop is told first, and the report reaches Ascend's risk desk if it is still open after 48 hours.
8. **Order.** *Recommended:* R1, R2, R3, R4, R5.

Approved by Collins on 26 November 2026, all eight as recommended.

### R1 New document (done, 26 November 2026; no migration)

- `/documents/new` (`components/documents/NewDocument.tsx`, `lib/documents/new.ts`): the seven kinds; start from a till sale, a booking, a Shop order or a copy of a past document, which fills in the customer and lines; a customer picker over the customer list with add new (suppliers for a purchase order); catalogue lines with quantity steps, editable prices and "Often added"; dates and a note; "Getting paid" with reminders on and the pay link and deposit marked as coming with online payments; a live preview in the Classic look; send by WhatsApp, email or PDF only.
- What a start links: an invoice, proforma or receipt started from a sale, order or booking joins that transaction (no second debt); a quotation or purchase order does not; a copy carries no link. Every id is checked against the business.
- Delivery notes (decision 3): made from a sent invoice or a Shop order only; quantities, no prices; PDF prints "Deliver to", ordered and delivered, and "Delivered by" and "Received by customer" lines. Purchase orders print "Deliver by" and "Authorised by" and "Received by supplier".
- Credit notes still start from their invoice ("Give money back"); the page lists sent invoices to open.
- "PDF only" issues without sending anything (`issueDocument` takes the channels).
- Old `/documents?new=` links redirect in `next.config.mjs` (a redirect inside the streamed list page would arrive as a 200). The inline create form on the documents list is gone.
- Tested on live with throwaway ZZ businesses (25 checks), at 1440 and 375, then removed.

### R2 How documents look (done, 26 November 2026; 0142 run on live)

- `/documents/look` (`components/documents/LookEditor.tsx`, `lib/documents/look.ts`): Classic, Modern and Compact; a logo (turned into a JPEG on white in the browser, so the PDF carries it as it is); five colours that each carry white text, or none; name, address, phone, email and TIN on the letterhead; a prefix per kind and whether the year shows, with the next number beside each; default terms; signature areas on or off. A live preview of six kinds of document in the business's own look and catalogue, and a sample PDF (`/api/documents/sample`).
- The PDF draws all three templates (`lib/documents/pdf.ts`), and the New document preview uses the same component (`components/documents/DocumentPreview.tsx`).
- Decision 2: built for everyone, nothing locked. Documents Plus is marked once it has a price.
- **0142**: the settings on `document_branding`; `next_document_number` takes the business's prefix (2 to 6 capitals only) and year choice, never repeating (without the year the count runs on in a series of its own) and never asking for a number by hand; the stamp at issue now keeps the note written on the document. Before 0142 the stamp replaced it, which dropped R1's note on businesses with a saved look (seen on live).
- Until 0142 runs, the page says so and saves only name, address, phone, email, colour and terms.
- The small "How your documents look" panel on the documents list is replaced by a card that opens the page.
- Tested: PGlite 16/16 (0142 applied twice); the three templates rendered and checked by eye; live before 0142, 13 checks; after 0142, 8 more on live (logo upload, Modern PDF with TIN, prefix on a real invoice, the no-year series, signatures off, the note kept), then removed with the test logo.

### R3 Shop settings for the customer side (done, 26 November 2026; 0143 run on live)

- Shop gets a Settings tab (`/shop/settings`, `components/shop/ShopSettingsForm.tsx`), with a live "What customers see" beside it:
  - Pickup: on or off, and the ready time.
  - Delivery: on or off, areas with a fee each, the same-day cut-off, who delivers.
  - Returns (days and a line), and how customers reach the shop.
  - The promotion (decision 5): a headline, one line, an optional link to a product or a service (booking), and an end date.
- **0143**: `shop_settings`, one row per business, and `place_shop_order` checks how the order is fulfilled and adds the area's fee. The server sets the fee, never the browser. A shop with no settings keeps what it had: both offered, no fee. The fee reaches the commerce core (`charges_total`) and the receipt as a Delivery line, as 0083 and 0052 already handled.
- Storefront: the pickup and delivery promises under the intro, the promotion, and the side column's returns and contact (`lib/shop/settings.ts` holds the wording). Checkout asks which area, shows its fee and adds it to the total; with no areas listed the cost is still agreed on WhatsApp. The order page already showed a delivery fee.
- Tested: PGlite 17/17 (0143 applied twice; the fee in the commerce core, the payment settling it, the receipt line); live before 0143, 5 checks that nothing changed; after 0143, 20 on live (saving and refusals, what the storefront says, GHS 45.50 to Tema on a real order, an unlisted area refused, the fee taken from the shop, pickup off refused), then removed.

### R4 The customer's shop (done, 26 November 2026; 0144 run on live)

The plan said R4 needed no migration. It needs a small one: an order could not carry a size, a pickup place or the offers opt-in.

- **Sizes (decision 6)**: the owner adds sizes to a product in the product editor, each with an extra price (`set_item_variants`, 0144). The storefront shows "from" prices, the product page asks for a size, the basket keeps each size as its own line, and the order names it ("Shea butter hair mask, 500ml"). Sizes share the product's stock; counting each size separately is an Inventory change of its own, not built.
- **Product page**: size, quantity, stock left, how it reaches you and returns (R3 settings), who sells it, Report, and "Goes well with".
- **Search filters**: sort (popular, price both ways, newest), price ceilings that split the shop's own list, in stock. "Get it today" is said by the R3 promises rather than filtered.
- **Basket**: sizes, "Goes well with" from what the shop's customers bought together over 90 days, and the delivery line from the settings.
- **Checkout**: where to collect when the shop has more than one place (the order and its stock belong to that place, 0144); GhanaPost GPS, checked and tidied to GA-123-4567; "Send me offers on WhatsApp", unticked, recorded through `record_consent` with the order as evidence when ticked.
- **Storefront**: a "Book with us" row of services with duration and deposit, and trust lines from facts Ascend holds.
- **Laptop layouts**: product page, basket and checkout in two columns.
- Tested: PGlite 20/20 (0144 applied twice); live before 0144, 7 checks; the flow clicked through at 375 and 1440; after 0144, 18 on live (sizes saved and refused twice, two sizes on one order at GHS 365, the size on the order page, pickup at the second place, consent only when ticked), and picking a size clicked through, then removed.

### R5 Order tracking and reporting (done, 26 November 2026; 0145 run on live)

- **The customer's order page** (`/o/[token]`, `lib/shop/tracking.ts`): a private link, stored as a hash like an invoice link, handed back when the order is placed ("Track my order") and made again by the owner from the order page ("Send the tracking link", from their own WhatsApp). It shows where the order is (placed, confirmed, packing, ready or out for delivery, collected or delivered), what is on it with the delivery fee, what was paid, each receipt as a PDF (`/api/order-link/receipt`, only receipts for payments on that order), how to reach the shop, and "Something wrong with this order?".
- **Reports on an order (decision 7)**: the design's six reasons. Damaged, missing, wrong item, never arrived and a return go to the shop first, with up to 3 photos (JPEGs made in the browser, kept in a private `reports` bucket, seen only through short-lived links). A problem with the shop itself goes to Ascend at once. The owner sees it on the order page, with the photos and the deadline, and replies or marks it sorted; the Shop overview counts what is waiting. If it is still with the shop after 48 hours it reaches the risk desk (the relay moves it, and the desk lists it even before the relay runs). The customer can send it on sooner with "Still not sorted", even after the shop marks it sorted. A report with the shop is not a risk signal until it reaches Ascend.
- **The desk** shows an order report's photos, the shop's reply, and why it came (48 hours, or the customer).
- **0145**: `order_access_token`; on `customer_report` the order, photos, the 48-hour deadline, the shop's reply and the new reasons and stages; `reply_customer_report`, `escalate_customer_report`, `escalate_customer_reports`; the desk functions taking overdue reports; the private bucket.
- The order reference the customer sees now matches the shop's (8 characters, was 6).
- Tested: PGlite 24/24 (0145 applied twice; the desk acting on an overdue report as an admin); live before 0145, 5 checks; the owner's order page at 375; after 0145, 27 on live (the page through each step, the receipt from the link, a report with a photo kept private, the reply, "Still not sorted", the desk, a new link from the owner), the page checked at 375, then removed with the photo.

Round 2 is built: R1 to R5, migrations 0142 to 0145 run on live. Nothing deployed yet.

## 8. Round 3: Promotions, and Plans and billing (plan, 27 November 2026, for Collins to approve)

Source: the same Claude Design project, now at a newer version (34 pages). Compared with what round 2 was built from:

- **Up to date, nothing to build:** Documents, Office, CRM, Shop, Services and the customer's phone and Shop pages. Their only change is the sidebar, which gains **Grow › Promotions** and **Account › Plans and billing**.
- **New:** two modules, **Ascend Promotions** (5 screens) and **Ascend Plans and billing** (5 screens). Ascend has older versions of both: `/promote` (Discover listings and simple campaigns) and `/billing` (the v3 D3 page).

### Promotions: what the design asks, and what Ascend has

| Design | Ascend today | |
|---|---|---|
| Overview: seen, clicks, orders and bookings, earned per GHS 1 spent; "from seen to sold"; every campaign with where, budget, spent, results, status | Campaign list with budget, spent, impressions, clicks, orders, bookings (`campaign_performance`) | Restyle; add the funnel, earned per GHS 1, and per-campaign "where" |
| Four promotion types: Product, Service, Shop, Location Boost (the design names six; four are drawn) | A campaign promotes one Discover listing | New: campaign type, and what it points at |
| Who sees it: near which shops, a radius, "people looking for" | No targeting | New: places and radius; search terms from what Discover records (decision 2) |
| Daily budget and length; pay only for days it runs; pause, resume, extend | One total budget, charged per click (GHS 0.10) | Decision 1 |
| Estimate: people reached, most you pay, from similar campaigns in 60 days | None | Show a range only when there is enough history (decision 3) |
| Review before live, "usually within 2 hours" | Listings have review states; campaigns do not | New: a campaign waits for review |
| Results: by day, where orders came from (Shop, till by phone number, each counter), what people searched | Orders and bookings from Discover clicks, Shop only | Add till sales by the customer's phone number within 7 days (decision 4) |
| Listing review: a health claim to fix, a removed product with an appeal and evidence | Suspension with a reason; no claim fix, no listing appeal | Build the fix-and-resubmit and the appeal |
| Reports about the business (anonymous), shown to the owner | Reports go to Ascend; the owner sees order reports (R5) | Show the owner closed outcomes only (decision 5) |
| Suggestions: quiet booking days, products that convert and are in stock, a branch with few visits | None | Build the three rules |
| Ascend Balance: your money and sponsored credit apart, credit used first, scope and expiry, history; top up by MoMo | Balance with promo credit kept distinct; top-up needs Paystack | Build the view; top-up waits for Paystack (decision 6) |

### Plans and billing: what the design asks, and what Ascend has

| Design | Ascend today | |
|---|---|---|
| What you have: every free, paid, device, usage and sponsored product with why and when it ends; low usage and expiries first; the Account Manager | Active on your business, what you bought, Balance (v3 page) | Restyle and extend; the Account Manager is decision 8 |
| Suggestions from the numbers (win-back customers, a recurring invoice, a counter terminal for a busy branch), dismissible | "Worth considering" from the price book | Build the rules; dismissals kept per business |
| The full catalogue: passes, packs, devices, grow and protect | Price book (0065, 0131) | Prices differ or are missing (decision 7) |
| Bundles Start, Grow and Run for 12 months, with credit for what is already paid | None | Decision 7 |
| Buying (CRM automation drawn): term, add-on, pay by MoMo, card or bank, switched on when paid, receipt and VAT invoice | Purchases need Paystack | Decision 6 |
| Usage meters: WhatsApp sends, SMS, Smart Setup, with "add more" | Message sending is metered; no packs to buy | Build the meters; buying waits for Paystack |
| Every purchase from Ascend with receipts, spend this month, payment methods, billing details | What you have bought | Extend |

### Steps

| Step | What | Migration |
|---|---|---|
| **P0 Sidebar** | Grow › Promotions and Account › Plans and billing, as drawn | No |
| **P1 Promotions overview and results** | Funnel, earned per GHS 1, campaign table, results page, Balance view | Small (campaign fields) |
| **P2 New campaign** | Types, places and radius, daily budget and length, estimate, review | Yes |
| **P3 Listing review and reports** | Claim fix and resubmit, listing appeal with evidence, the owner's report outcomes, suggestions | Yes |
| **P4 Plans and billing** | What you have, suggestions, catalogue, bundles, usage, purchases and receipts | Yes (catalogue, dismissals) |
| **P5 Paying Ascend** | Top-ups and purchases by MoMo and card | After Paystack |

### Decisions for Collins

1. **How promotion is charged.** The design says daily budget, charged only for days it runs. Ascend charges per click today. *Recommended:* the design's way: a daily budget, charged at the end of each day for what that day used (clicks at the current rate, never above the daily budget), so "most you will pay" is daily budget × days.
2. **"People looking for".** *Recommended:* the shop picks from the search terms Discover already records for its category near its places; nothing about any one person is used or shown.
3. **Estimates.** *Recommended:* show a range only when there are at least 10 similar campaigns in 60 days; otherwise say there is not enough history yet.
4. **Till sales in results.** *Recommended:* yes: a till sale counts when the customer gave the same phone number within 7 days of a click, as the design says.
5. **Reports shown to the owner.** *Recommended:* the owner sees only closed outcomes (what was reported, what was done), never who reported or anything still being reviewed.
6. **Paying Ascend.** Top-ups and purchases need Paystack, which is on hold. *Recommended:* build every screen now, with "Ask your Account Manager to add it" or bank transfer recorded by Ascend in place of paying in the app, and switch MoMo and card on with Paystack.
7. **Prices.** The design's prices differ from the price book: Documents Plus GHS 360, CRM automation GHS 600, Multi-location inventory GHS 900 (book: Advanced Inventory GHS 120 for 30 days), WhatsApp 500 sends GHS 250, SMS 1,000 GHS 180, Smart Setup 100 GHS 250, Enhanced verification GHS 150, verified reports GHS 150 a month, Smart POS GHS 3,500, Counter Register GHS 2,800, bundles Start, Grow, Run. *Needed from you:* confirm these prices, and whether "GHS 150 a month" fits the "no subscription" promise (the design elsewhere says "paid once"). Documents Plus now has a price, so round 2 decision 2 (lock its features once priced) applies: lock them, or keep them free?
8. **The Account Manager.** The design names one per business ("Ama K.", Book a call). *Recommended:* show the Account Manager only when Ascend has assigned one (admin sets it), else "Talk to Ascend" on WhatsApp.
9. **Order.** *Recommended:* P0, P1, P2, P3, P4; P5 with Paystack.

Approved by Collins on 27 November 2026, all nine as recommended. Prices are the design's (decision 7). Documents Plus is locked in P4, together with a way to get it, so nobody loses a feature they cannot buy.

### P0 Sidebar and P1 Promotions overview (done, 27 November 2026; 0146 run on live)

- **P0**: the sidebar gains **Grow** (Promotions) and **Account** (Plans and billing), in the design's order: Sell, Customers and money, Grow, Run the business, Account.
- **Found while building P1**: Discover recorded only that a promotion was seen and clicked. Nothing connected a click to the visit, order or booking after it, so "From seen to sold", orders and "earned per GHS 1" could not be known. **0146** carries the click through: Discover gives each click a private reference (made by the server), the storefront keeps it for that tab and records the visit, and an order or a booking within 7 days is recorded against the click's campaign at its own amount (`attribute_discover`), once. `promotion_figures` and `promotion_days` give the pages their numbers. Nothing reaches the evidence ledger.
- **Decision 4 cannot be built as approved**: a Discover click is anonymous, so a till sale cannot be matched to it by phone number. Results count Shop orders and bookings, and say so. Asking Discover customers for a number would be its own decision.
- **Pages**: `/promote` (the four figures, From seen to sold, the campaign table with Pause and Resume, the Balance, the Sponsored rule, and the listings with starting a promotion until P2), `/promote/[id]` (results: figures, clicks and orders by day, where orders came from, spend), `/promote/balance` (your money and sponsored credit apart, the credit's programme and end date, history with one line a day for promotion). Sponsored credit is shown as used first. Top-up says how to add money until Paystack (decision 6); there is no admin tool to record a transfer yet (P4 or P5).
- Before 0146 the pages still show every campaign with seen and clicks, and "Not yet" where a figure needs tracing.
- Tested: PGlite 15/15 (0146 applied twice); live before 0146, 11 checks; the three pages at 1440 and 375. after 0146, 13 on live (a click carried to a visit and a GHS 170 order, "GHS 170 from GHS 0.10"), and in the browser a storefront opened with a click's reference recorded the visit and took the reference off the address; then removed.

### P2 New campaign (done, 27 November 2026; 0147 run on live)

- `/promote/new` (`components/discover/NewCampaign.tsx`), as the design draws it: what to promote (Product, Service, Shop or Location Boost; Collection and Spotlight say "Ask Ascend", since grouping products and placing on Discover's home do not exist yet), who should see it (near which shops, 3, 5 or 10 km, and words people look for), a daily budget (GHS 10, 20, 50, 100) and how long (7, 14, 30 days), how it looks on Discover with the Sponsored label (and Verified only when it is), and what to expect: an estimate or "not enough history yet", the most it can cost, the Balance it is charged to, and how many days the Balance covers.
- **0147**: a campaign carries its kind, daily budget, days, places, radius, words and review. `create_campaign` checks the permission (`campaigns.send`), the listing, that the kind fits it, the business's own places (one for a Location Boost), and that the Balance covers one day. `review_campaign` (admin) starts it that day for its length, or declines it with a reason; nothing is charged before it starts.
- **Decision 1**: clicks are still charged one by one, but never past the day's budget (`record_discover_click`); after that the campaign rests until tomorrow and is not shown, so it never pays more than daily budget times days.
- **Decision 2**: a campaign shows when the search matches the listing or one of its words, in its places' cities. A Kumasi branch's boost shows in Kumasi even though the listing itself says Accra (found while testing: Discover first filtered by the listing's own city). Radius is kept for when Discover knows where a customer is.
- **Decision 3**: `promotion_estimate` gives the middle half of reach and clicks per GHS from at least 10 campaigns in the same category over 60 days; otherwise none.
- Review: the admin Discover page lists campaigns waiting, oldest first, with Approve, start today and Decline with the reason. The business sees In review, then Live, or Not approved with Ascend's reason.
- A listing's "Pay to appear higher" is now "Promote this", into the new form, so nothing skips review.
- Tested: PGlite 32/32 (0147 applied twice); live before 0147, 3 checks, and the page at 1440 and 375. after 0147, 18 on live: submitted at most GHS 140, refused past one day of Balance and for a mismatched kind, In review and not on Discover, reviewed by a temporary ZZ admin (removed), shown for its words in Accra and not in Kumasi, GHS 20 spent of 205 clicks and then resting, Not approved with Ascend's reason; then removed.

### P3 Listing review and reports (done, 27 November 2026; 0148 run on live)

- `/promote/review` (`components/discover/ListingReview.tsx`), as the design draws it. Each listing shows where its review stands, ordered Needs a change, Removed, Waiting, then On Discover. A listing that needs a change shows the exact claim highlighted, with "Remove claim and resubmit" or "Edit it myself" followed by "I have edited it, resubmit". A removed listing shows Ascend's reason and an appeal with up to three files (PDF, JPG or PNG, 2 MB each). Reports about the business appear as closed outcomes only (decision 5): never who reported, never anything still being looked at.
- **0148**: Ascend either asks for a change (naming the field and the exact words, which must appear in the text) or removes the listing. Either way the listing comes off Discover and its campaigns pause. `fix_listing` takes the highlighted words out and resubmits, and needs `catalogue.manage`. Appeal files are kept in the private reports bucket and admins see them through signed links. `decide_listing` refuses when the person who removed a listing would also decide its appeal.
- Fixed while building: editing a product put a listing that was waiting for review straight back on Discover, because the refresh only kept suspended listings off. It now keeps waiting ones off too. The admin queue also never showed appeals; it now has Waiting, Off Discover, Listed and Everything.
- Worth promoting on the overview, from the business's own numbers: a service with fewer than 3 bookings in the next 7 days, a product that sold at least 3 in 30 days with stock to sell, and the quietest branch when there are two or more (resume its paused Location Boost, or promote the shop).
- Tested: PGlite 23/23. Live before 0148, 2 checks, and both pages at 1440 and 375 with no sideways scroll; then removed. After 0148, 22 on live: flagged words must be in the text, Needs a change with the claim highlighted, the claim removed and resubmitted, an edit did not relist it, restored from the admin queue; removed, appealed with a PDF (private, signed links only), refused for the reviewer who removed it and decided by a second temporary ZZ admin, the reason shown to the owner; a closed report shown and an open one not; the admins, data and file then removed.

### P4 Plans and billing (done, 27 November 2026; 0149 run on live)

- **Pages**, as the design draws them, under Account › Plans and billing:
  - `/billing` What you have: free, paid and sponsored with why and until when, Coming up (orders waiting for payment, anything ending within 30 days, sponsored credit ending), the Account Manager or Talk to Ascend, and what is not active.
  - `/billing/add` Add to your business: suggestions from the business's own numbers, each dismissible and kept dismissed per business (Documents Plus after 5 or more quotes and invoices in 30 days, Multi-location inventory with 2 or more places, the Office Team Pass with 3 or more people, a Counter Register for a place doing 60 or more sales a day), then everything Ascend offers by Passes, Packs, Devices and Grow and protect.
  - `/billing/bundles` Start, Grow and Run with the comparison and "Count what I already paid for".
  - `/billing/usage` Usage and receipts: messages and promotion paid from the Balance this month, every order and payment to Ascend with its receipt, how the business pays Ascend, billing details.
  - `/billing/get/[sku]` and `/billing/get/top-up`: the checkout, and `/billing/receipt/[id]`, a printable receipt.
- **Prices (decision 7)** are the design's. Each entry now says how it is got: **bought here** (Documents Plus GHS 360, Office Team Pass GHS 600 / 1,200 / 2,400 by team size, Multi-location inventory GHS 900, each for 12 months), **arranged with Ascend** (Smart POS GHS 3,500, Counter Register GHS 2,800, the receipt printer, bundles Grow GHS 1,800 and Run GHS 3,600, setup visits), or **Coming** (CRM automation GHS 600 / 360, WhatsApp 500 sends GHS 250, SMS 1,000 GHS 180, Smart Setup 100 GHS 250, Enhanced verification GHS 150, Verified reports GHS 150 a month). Nothing is sold that Ascend cannot deliver. Bundles are "Ask about" because they carry CRM automation and sends, which are not built. The 30-day inventory pass, product room, the old fixed boosts and annual Assurance are switched off.
- **Paying (decision 6)**: until Paystack, the business asks for something and gets a reference (ASC-XXXXXXXX), pays Ascend by bank transfer or MoMo quoting it, and an Ascend admin records the money on **Control Center › Payments**, which switches it on or adds it to the Balance. A transfer with no order is recorded as a top-up. Each payment needs its bank or MoMo reference, which cannot be used twice. Buying again before a pass ends adds the time from its end date. Promotions' Balance page now links to the top-up.
- **Documents Plus is locked**: without it a document is issued Classic, with no logo or colour, and numbered the standard way with the year; drafts and previews show the same. Details, TIN, footer, terms and signature areas stay free. The look page shows the locked parts with "Get Documents Plus", and saving a Plus setting is refused. Saved Plus settings are kept, so they come back when it is bought. The one business that had set up its own look keeps it until 31 January 2027.
- **Account Manager (decision 8)**: set per business by an admin on the business's page in Control Center; otherwise "Talk to Ascend".
- **For Collins**: two settings on Netlify make the pay step complete. `ASCEND_BANK_DETAILS` (the account the business pays, shown on the checkout) and `ASCEND_SUPPORT_WHATSAPP` (Ascend's WhatsApp number for "WhatsApp Ascend" when there is no Account Manager). Without them the page says Ascend sends the details on WhatsApp.
- Fixed while building: the Control Center overview counted Discover appeals in the shape before P3, so appeals and resubmissions waiting as pending_review were never counted.
- Tested: PGlite 31/31 (0149 applied twice). Live before 0149, 6 checks, and the five pages and the look page at 1440 and 375 with no sideways scroll. After 0149, 29 on live: prices with Coming and Ask, a suggestion hidden with Not for me, a colour refused without Documents Plus while the free details saved, CRM automation not buyable, Documents Plus asked for with a reference, listed on the admin desk, refused to the owner and without a bank reference, recorded by a temporary ZZ admin, then the colour and Modern saved, the purchase and its receipt shown; a top-up reaching the Balance; an order cancelled; an Account Manager shown to the business. Two first-run misses were the test (a shop-only business has no Documents page; bold text split a phrase); the locked look page was then checked on a documents business, in the browser at 375. The one real business with its own look has its grant until 31 January 2027. Admin, data and orders then removed.

## 9. Round 4: the customer's booking page, and the shop on a laptop (plan, 27 November 2026, for Collins to approve)

Source: four pages from the Claude Design project, attached by Collins: `Ascend Shop Customer Phone`, `Ascend Shop Customer Web`, `Ascend Services Customer Phone` and `Ascend Services Customer Web`. They arrived as bundled pages; the markup was unpacked and read as text.

- **Shop, customer side**: the phone screens are the ones round 2 (R4, R5) was built from, and Ascend matches them. The laptop screens add a few things.
- **Services, customer side**: the booking page (`/b/[slug]`) was built in M6b from the older customer phone design (service, day and time, person, details, booked). These two designs go much further: categories, home service, classes, quote-first requests, managing a booking afterwards, and the visit after.

Paystack stays on hold, so every screen that takes money online (pay the deposit now, hold the slot for 10 minutes, pay the balance by MoMo, refund to MoMo) is shown as it can work today: pay on the day, or pay the business directly, as the shop does.

What Ascend already has underneath: a booking can be `fixed_slot`, `request_to_book`, `quote_first`, `class_session`, `field_job` or `project`, its status can be `quoted`, and it can carry a `service_address` (0003). Only fixed slots and requests are used today, and only from the business side.

### Services: what the design asks, and what Ascend has

| Design | Ascend today | |
|---|---|---|
| The list: category chips (Hair, Nails, Bridal, Classes), "Open today until 8pm", "Next free: today 15:30", each service with its price, length and a tag (30% deposit, Pay after, Quote first, seats left) | A list of services with price, length and deposit | Build: categories from the catalogue's own categories; opening hours from the places (R3); next free from the slots already worked out |
| At the salon or At my home, with a travel fee and an area | No home-service setting | Decision 2 |
| A service's page: what it is, where, who does it, the deposit and the change policy | Part of the flow | Restyle |
| Choose a time: the person first, a month to move through, mornings and afternoons, times in Accra | A day picker, then a person | Restyle as drawn |
| "Nothing fits? Tell me if a Saturday morning opens up" | Not built | Decision 5 |
| Your details: name, WhatsApp, home address when at home, a note, the offers opt-in, a summary | Name, phone and a note | Add the opt-in (as the shop does, through `record_consent`) and the summary |
| Pay the deposit now; the slot held for 10 minutes; approve on your phone | Waits for Paystack; the deposit is told as due on the day | Unchanged until Paystack (decision 7) |
| You are booked: number, when, who, where, paid and left, what happens next, Add to calendar, Directions, Manage booking | A simpler booked screen | Build: a calendar file, and a map link from the place's address |
| Manage booking: reschedule with the same person, cancel inside the free window, message the salon | Not built: a customer cannot see a booking after making it | Build a private booking link, like the order link (decision 1) |
| Classes: a date, seats left, book more than one seat | `class_session` exists as a kind; nothing schedules a class | Decision 3 |
| Bridal and events: tell us about the day (occasion, date, people, where, what, photos), then the quotation arrives, then accept and pay the deposit | `quote_first` exists as a kind; quotations exist in Documents | Decision 4 |
| After the visit: the balance, a star rating and a comment only the salon sees, "Book your next visit" with a date | Not built | Decision 6 |
| The laptop page: the list beside the picker, the price and what is paid when, then one confirm page | The phone page, wider | Build the laptop layout |

### Shop: what the laptop design adds

| Design | Ascend today | |
|---|---|---|
| A line across the top (free pickup, same-day delivery, MoMo or card), and a header with Shop all, the categories, Book a service, Track order, Cart | A simpler header | Build; Track order asks for the order's phone number and sends the link again |
| A hero with "Shop bestsellers" and "Book a bridal date", from the shop's promotion (R3) | The promotion as a banner | Restyle on a laptop only |
| Category tiles with how many products each has | Category chips | Build |
| Product page: "How to use", "What is inside", "Good for"; "Buy now" beside Add to cart | One description | Decision 8 |
| A footer: Visit us (each place with its hours), Help, Payments | Trust lines | Build from the places and R3 settings |
| A heart to save a product | Not built | Leave out: there are no customer accounts, by design |
| Tracking shows the rider by name, with Call | Not built | Decision 8 |

### Steps

| Step | What | Migration |
|---|---|---|
| **S1 The booking page, and the shop on a laptop** | Services: categories, open today and next free, the person and month picker with mornings and afternoons, the opt-in and summary, the booked screen with Add to calendar and Directions, the laptop layout. Shop: the laptop header, hero, category tiles, footer, Buy now | Small (the product's three sections and the rider, if decision 8 is yes) |
| **S2 Manage your booking** | A private booking link sent with the booking and from the owner's booking page; reschedule and cancel inside the free window; message the salon; after the visit, the rating and "Book your next visit"; "Nothing fits" requests | Yes (the link, the change window, ratings, requests) |
| **S3 New kinds of booking** | Home service with a travel fee, classes with seats, quote-first requests that become a quotation in Documents. Each needs its business side too (settings on the service, a class schedule, requests to answer) | Yes |
| **Later, with Paystack** | Pay the deposit now with the slot held, pay the balance, refunds to MoMo | After Paystack |

### Decisions for Collins

1. **Changing and cancelling.** The design says free changes up to 24 hours before, and later cancellations and no-shows keep the deposit. No such setting exists. *Recommended:* a setting per business, 24 hours by default. Inside it the customer reschedules or cancels from their link; after it the link says to message the salon. Until Paystack, a deposit is paid to the business directly, so the business returns it: the booking page shows "Deposit to return" and the owner marks it returned.
2. **Home service.** The design limits it to "within 10 km of East Legon, travel GHS 60". Ascend cannot measure the distance to an address yet. *Recommended:* per service, "Also at the customer's home", with a flat travel fee and a line on which areas it covers. A home booking arrives as a request the business accepts, after checking the address.
3. **Classes.** *Recommended:* the owner schedules a class (date, time, place, who teaches, seats), and customers book one or more seats until it is full. Seats left is worked out from the bookings.
4. **Quote-first.** *Recommended:* yes. The request (occasion, date, people, where, what, up to 3 photos) reaches the business's Requests. The owner answers with a quotation made in Documents and linked to the request. The customer sees it on their booking link and accepts it, which books the date with the deposit due.
5. **"Nothing fits".** Telling the customer when a time opens needs Ascend's WhatsApp messages, which wait for Meta's approval. *Recommended:* record the request now and show it to the business, who can message the customer from their own WhatsApp. Ascend sends it automatically once the templates are approved.
6. **Ratings.** *Recommended:* private to the business, as the design says ("only they see your comment"). Not shown on the shop or Discover, and not part of any score for now. Showing ratings publicly would be a decision of its own.
7. **Paying online.** *Recommended:* as the shop: until Paystack the screens say what is true (pay the deposit to the business, or on the day), and switch to MoMo and card when Paystack is on.
8. **The product's sections, and the rider.** *Recommended:* yes to both. The product editor gains three optional fields (How to use, What is inside, Good for), shown only when filled. The owner can name who delivers an order (a name and a phone) when sending it out, and the tracking page shows them with Call.
9. **Order.** *Recommended:* S1, S2, S3.

Approved by Collins on 27 November 2026, all nine as recommended.

### S1 The booking page, and the shop on a laptop (done, 27 November 2026; 0150 run on live)

- **Booking page** (`/b/[slug]`, `components/services/BookingFlow.tsx`), as the design draws it:
  - The business up front: Verified only when Ascend verified it, its categories and places, "Open today until 8pm" from the team's own hours today (Ascend keeps no opening hours), and "Next free" from the shortest service across the next four days.
  - Category chips from the services' own categories; each service with its length, price, and "Deposit GHS 75" or "Pay on the day".
  - The service: where (when there are two or more places; the booking goes to the place picked), the deposit and the rest, who does it.
  - Choose a time: who with (Anyone, or one person, whose own times then show), two weeks of days under the month, Morning and Afternoon, times in Accra; "Continue · tomorrow 10:30".
  - Your details: name, WhatsApp, "Anything we should know?" (kept on the booking for whoever does it, as "From the customer: ..."), and the offers opt-in, unticked, recorded with the booking as evidence.
  - Booked: a BK- reference, when, who and where, the deposit and the rest, what happens next, Add to calendar (a calendar file) and Directions (a map search of the place's address).
  - On a laptop: services in two columns, and the questions beside "Your booking".
  - Not yet: managing the booking (S2), home service and classes (S3), paying online (Paystack).
- **The shop on a laptop**: a line across the top with pickup and delivery; the header with Shop all, the three biggest categories, Book a service and Track order; category tiles with how many products each, and a Book a service tile with how many services and places; "Buy now" beside Add on the product page; a footer with Visit us (each place's address), Help, Paying, and who sells and fulfils.
- **Track order** (`/s/[slug]/track`): the order's reference and the phone it was placed with open a fresh private link to that order. Both are needed, and a wrong pair says nothing about which was wrong.
- **0150 (decision 8)**: a product's How to use, What is inside and Good for (each optional, up to 600 characters, shown only when filled), set in the product editor; and who delivers an order (a name and a phone in full), set by the owner on the order page and shown to the customer on the tracking link with Call.
- Tested: PGlite 5/5 (0150 applied twice). Live before 0150, 17 checks with a throwaway ZZ salon and shop (two places, two services in two categories, the team working 08:00 to 20:00): open until 8pm, next free, categories, a booking at the second place with its note and opt-in, one without either at the first place, the shop footer and Track order with the right and a wrong number, the rider and sections waiting for 0150. The one miss was the test: category tiles show only when a shop has two or more categories. A full booking clicked through at 375, and both pages checked at 1440; then removed. After 0150, 22 on live: the sections saved from the product editor's route and shown on the storefront with the empty one left out, a one-letter rider refused, the rider kept as +233245552290, shown to the customer with Call and on the owner's order page; then removed.

### S2 Manage your booking (done, 27 November 2026; 0151 run on live)

- **The customer's booking link** (`/bk/[token]`, `components/services/BookingManage.tsx`): handed back when they book ("Manage booking", "Keep this page"), and sent again by the owner from the booking page ("Send Efua their booking link", from the owner's own WhatsApp). It shows when, what, with whom and where, what was paid and what is left, Directions, and Message the business on WhatsApp. The stylist's notes are never on it.
- **Changing it (decision 1)**: while the window is open, "Pick a new time" with the same person (their own free times) or "Cancel booking". Inside the window the page says changes are made with the business directly. The window is a setting on Service catalogue, "Changes and cancellations", 24 hours unless the owner picks otherwise (0 hours to a week); the booking page says it. The database checks the window, the time and the state again (`customer_change_booking`); a move may overlap the booking's own old time.
- **A deposit to return**: a cancelled booking with money paid shows "Deposit to return" on the owner's page; the owner returns it directly and marks it (MoMo, cash or bank transfer). That records a refund against the deposit payment, so Money and the customer's record follow (0085's refund path), not just a flag.
- **After the visit (decision 6)**: stars and a comment only the business sees, once per booking, shown on the owner's booking page; and "Book your next visit", which opens the booking page on the same service.
- **"Nothing fits" (decision 5)**: on Choose a time, the customer picks days and mornings, afternoons or any time, with name and WhatsApp. The owner sees "Asked for a time" on Bookings with WhatsApp, Answered and Close.
- **The owner's booking history** shows "Moved by the customer" (with the old time), "Cancelled, by the customer", and "Deposit returned".
- **0151**: `booking_settings`, `booking_access_token`, the change, refund, rating and wish columns and tables, `customer_change_booking`, `return_booking_deposit`, `rate_booking`, `answer_booking_wish`, `set_booking_settings`, `booking_paid`.
- Tested: PGlite 27/27 (0151 applied twice), including the move over its own time, a refused move leaving it where it was, the window, the refund reaching the money core (GHS 75 refunded, nothing left paid). Live before 0151, 5 of 6 (booking without a link, the pages, Nothing fits waiting); the one miss is expected before 0151, when a link says it cannot be opened rather than expired. Then removed. After 0151, 31 on live: the link handed back on booking, a wrong link expired, the notes never shown, moved to another free time and the owner told, a GHS 75 deposit paid, cancelled inside the window, the deposit to return on both sides, marked returned as a refund against the deposit (once), a booking inside 24 hours refused from the link with the page saying so, the window set to 2 hours and said on the booking page, a rating refused before the visit and kept once after, read by the owner, Book your next visit opening on the service, Nothing fits sent, needing a day, shown as Saturday mornings and answered. The cancelled booking's page checked at 375; then removed.

### S3 New kinds of booking (done, 27 November 2026; 0152 run on live)

- **Setting a service up** (Service catalogue, the service editor): "How customers book it": Pick a time, A class, or Quote first. A time can also be "Also at the customer's home", with a travel fee and where you go (decision 2). Quote first has the deposit taken when the quotation is accepted, 30% unless set.
- **Home service**: on the booking page "At my home +GHS 60 · Within Accra" beside the places; the customer gives their address, GhanaPost GPS or a landmark. It arrives as a request at a time that person is free, priced with the travel fee; the owner accepts it from the booking (Accept), which then holds the time. Distance is not measured.
- **Classes (decision 3)**: on Service catalogue, "Classes": schedule a class (day, time, seats, where, who teaches), see seats booked, cancel a class (which cancels its seats, each with what it paid marked to return). On the booking page a class shows seats left; the customer picks a class and how many seats; full means full. A seat holds no one's diary, so the teacher's other bookings are not blocked by seats; the class is planned as the teacher's time. A seat is cancelled from the booking link, never moved.
- **Quote first (decision 4)**: the booking page asks about the day instead of a time (occasion, date, people, where, what you need, up to 3 inspiration photos kept privately). It reaches Requests to answer. The owner's booking page shows what they asked for with the photos and "Answer with a quotation", which opens a new quotation filled from the request; once it is made the booking is quoted, and once issued the customer sees it on their booking link with the total and the deposit, and "Accept the quotation". Accepting confirms the booking at the quotation's total with the deposit due and marks the quotation accepted.
- **0152**: `class_session` and the seats, travel fee, request and quotation columns; `schedule_class`, `cancel_class`, `class_sessions`, `book_class_seats`, `request_home_booking`, `request_quote_booking`, `link_booking_quotation`, `accept_booking_quotation`. The 0068 rule that a live booking needs a provider now applies to any booking that holds a time in someone's diary; a class seat and an accepted quote for a day not yet planned hold none.
- Tested: PGlite 27/27 (0152 applied twice). Live before 0152, 8 checks: the editor keeps each kind and refuses home service without its areas, the booking page tags them, a home visit, a quote request (its photo removed again) and a class say they are coming; the booking page and the quote request form checked at 375. Then removed. After 0152, 28 on live: a class of 3 scheduled from the services page and shown with seats left, 2 seats booked with a link that offers cancel but not move (the first run found the move button only hidden; it is now left out), 2 more refused with 1 left, the seats on the owner's page; a home visit refused without an address, then requested at GHS 180 with travel, waiting on the customer's link, shown to the owner at their place and accepted; a bridal request with a photo, waiting for its quotation, shown to the owner with the photo and on Requests to answer, answered with QUO-2026-0001 for GHS 4,850 from Documents, quoted, shown on the link with the GHS 1,455 deposit, accepted once, confirmed; the class cancelled with its seats. Then removed, photo included.

### P5 Paying Ascend in the app (built 30 November 2026; 0153 run on live; waits for the Paystack key)

Paystack's answers (Paystack brief, section 9) leave merchant payments waiting on four follow-up questions and legal advice. A business paying **Ascend** is different: Ascend's own revenue into Ascend's own Paystack account, no merchant's money, no subaccounts. So P5 goes first.

- **Checkout** (`/billing/get/[sku]`, `/billing/get/top-up`): "Pay GHS 360 by MoMo or card" takes the business to Paystack (MTN MoMo, Telecel Cash, AT Money, card, bank) and back. It switches on the moment Paystack confirms; "Pay by bank transfer instead" keeps the old way. An order already waiting can be paid online from the same page. Back from Paystack, the page asks Paystack what happened before showing anything: paid, still waiting ("refresh in a minute"), did not go through ("nothing was charged"), or a payment Ascend could not match.
- **Confirmation**: Paystack's webhook (`/api/payments/webhook`, told apart by Ascend's `ascpay_` references) or Ascend asking Paystack when the page opens. Both settle through `pay_ascend_order_online`, which switches on only the amount asked, in GHS, once. A different amount, or money for a cancelled order, is never settled by guesswork: the order is marked for a person on the admin Payments desk. Time alone fails nothing; an abandoned payment leaves the order waiting to pay again.
- **One settle**: an admin recording a transfer and an online payment now do exactly the same thing (`settle_ascend_order`), so a pass bought online also adds its year from the end of the last one.
- **Receipts and history** say "MoMo, through Paystack" or "Card, through Paystack"; Usage and receipts shows MoMo or card as available.
- **Without `PAYSTACK_SECRET_KEY`** nothing changes: the screens say MoMo or card is coming, and transfer works as before. The key is the only switch.
- **0153**: online columns on `ascend_order`, `settle_ascend_order`, `record_ascend_payment` through it, `start_ascend_order_online`, `pay_ascend_order_online`, `fail_ascend_order_online`.
- **For Collins**: on Netlify set `PAYSTACK_SECRET_KEY` (the **test** key first, `sk_test_...`); in the Paystack dashboard set the webhook URL to `https://<the app's domain>/api/payments/webhook`. Then Ascend tests the whole loop with Paystack's test cards (Paystack has no MoMo test numbers, so MoMo is proven with one small live payment after switching to the live key).
- Tested: PGlite 17/17 (0153 applied twice: the admin path unchanged through the one settle, online success, a repeated confirmation, a wrong amount, an abandoned try, a card pass adding its year, money for a cancelled order); 0149's 31 still pass. Live before 0153 and without a key, 7 checks: checkout and usage say coming, transfer works, paying online refused plainly, a made-up return reference changes nothing, the webhook refuses without a key and settles nothing. After 0153, 17 on live, with Paystack's confirmation stood in for at the database: an online payment started; a wrong amount sent to a person, the business told not to pay again (the first run found that note shown only while the key is set; it now shows regardless), the admin desk flagging it; the right amount switching Documents Plus on, a repeated confirmation doing nothing, the checkout saying it is on, usage and the receipt saying MoMo through Paystack. Then removed. **Not yet tested against Paystack itself**: no key in this environment.
