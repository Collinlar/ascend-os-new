# Moving a business: the steps

All 14 businesses moved on 22 December 2026: Sheabutter Boss, BVM Digital, Bold Vision MultiTech,
Seasons Benefits, Tourify, Ankara Global Logistics, Add brand, Flex Digital, BioSPACE,
ELMODONK LUX WASH, Maa U's Kitchen, Things Enterprise, yagi pepper inc and PnU Animal Farms.
CLAS mart was added to the same day (61 products, 33 customers). Left: round 2.

Moving one owner's first business changes the plan code of their next one, because the owner
is then already here. Run a new dry run for the second after the first has moved.

Round 1 only: owner, business, products, services, opening stock, customers, photos,
Shop link, document details and paid access. Round 2 is next.

## Round 2: old invoices, receipts, orders, bookings and expenses

Built and brought over on 22 December 2026: 329 records for 14 businesses, each checked
against the old app. Owners see them after the next deploy of this branch. They arrive as a read-only history (0233), not as documents or
payments, so nothing counts as income or as score evidence. See `ROUND_2_PLAN.md`.

1. Run `supabase/migrations/0233_old_records.sql` in the SQL Editor.
2. `node scripts/move-old-platform.mjs history-check` shows every business and saves
   `scratch/old-platform/history-dry-run.md`. It writes nothing.
3. `node scripts/move-old-platform.mjs history --only="Tourify" --plan=<code> --by="Collins"`.
   Start with a small one, check it, then the rest.
4. The screens (Documents, Older records) come with the next deploy of this branch.

Running step 3 again later adds what is new in the old app and refreshes what nobody has
answered. To take a business's history out:
`node scripts/move-old-platform.mjs history-undo --only="Tourify" --reason="..." --by="Collins"`.
It refuses once anyone has answered an unpaid invoice.

## Once

1. Run `supabase/migrations/0230_old_platform_import.sql` in this project's SQL Editor.
2. Beside `.env.local` in the main project folder, make a file named
   `.env.old-platform.local` with two lines from the **old** project (Settings, API keys):

   ```
   OLD_SUPABASE_URL=
   OLD_SUPABASE_SERVICE_ROLE_KEY=
   ```

   It must be the secret key (service_role), not the public one (anon). The script refuses
   the public one, which sees only part of the data. Git ignores this file. Delete it when the move is finished.

3. Install the photo tool: `npm install --prefix scripts/old-platform`. It is separate from the
   app, so the app's build never includes it. Photos arrive at 800px WebP, the app's own size.

## Each business

1. `node scripts/move-old-platform.mjs` shows a dry run for every business in use, and
   saves it to `scratch/old-platform/dry-run.md`. It writes nothing to either project.
2. Confirm the owner's phone number with them.
3. `node scripts/move-old-platform.mjs move --only="Sheabutter Boss" --plan=<code> --by="Collins"`
   using the plan code from the dry run. If anything changed since, it refuses.
4. Check the Shop link, a few products and the customer count. Then the owner signs in.

To take it out again:
`node scripts/move-old-platform.mjs undo --only="Sheabutter Boss" --reason="..." --by="Collins"`.
This works only until the owner signs in or anything is changed or added. After that it
refuses, so nobody's work is lost.

## When a business is stopped

The dry run says why, and which answer lets it through:

| Answer | Meaning |
|---|---|
| `--accept=shared-phone` | Another old user has this number, and this owner is the right person. |
| `--accept=person-here` | The number belongs to someone here, and they own this business too. |
| `--accept=name-here` | A business here has the same name, and it is a different one. |
| `--accept=new-link` | The old link is taken here, and a new one is fine. |
| `--accept=gift` | Keep the old plan although no payment is recorded. |

`--phone=0XXXXXXXXX` gives the owner a different number from the old one. Never write a
real number in these files.

PreTee Garments, FASYL Technology Ghana, Efe Organics and kenxeno are closed (Collins, 22 December)
and do not move. BVM Digital and Sheabutter Boss use `--accept=gift`.

Several go together with commas. Use the same answers for the dry run and the move: they
are part of the plan code.

## Paid access, confirmed by Collins on 22 December

| Old plan | Kept here until its end date |
|---|---|
| lite | Documents Plus |
| plus | Documents Plus, Advanced Inventory, Customer Return |
| elite | The same as plus, and Complete Business Intelligence, Business Pulse, Automation |

Set in `scripts/old-platform/plan.mjs` (`PLAN_ACCESS`).

## CLAS mart

It is already trading here, so it is only ever added to. Run
`supabase/migrations/0232_old_platform_additions.sql` first, then:

1. `node scripts/move-old-platform.mjs --only="CLAS mart"` shows what would be added.
2. `node scripts/move-old-platform.mjs add --only="CLAS mart" --plan=<code> --by="Collins"`

It adds 61 products (off the Shop, no stock, no low-stock mark), 33 customers, Elite's six
paid parts until 12 April 2027 and the old link `clas-mart`. Ten old products are matched by
hand to ones already here (`SAME_AS` in `scripts/old-platform/plan.mjs`) and left alone. A new
sale or customer here can change the plan code; then look at a new dry run.

`undo --only="CLAS mart"` takes out only what was added, until any of it is counted, sold,
edited or put on the Shop.

## Old links

`/shop/<name>` and `/b/<name>` from the older Ascend open the right page here once this
version is deployed and ascendsme.africa points to it.
