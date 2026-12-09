# On-screen check: places, tills and the shop

For commits `379e4aa`, `0a6bac0`, `5ccb940`, `98babbb` and `f4ecfeb`.
Do it on a phone (375px wide) first, then glance at a laptop.
Tick each box as you go. If a screen does not match "You should see", note the step number and what you saw instead.

---

## 0. Before you start

- [ ] Run migration **0177** (`0177_figures_by_place.sql`) before or with the deploy. Without it, Home and Sales say they could not load once a single place is picked.
- [ ] Run migration **0178** (`0178_delivery_place.sql`). This one is safe to run late: until it runs, deliveries keep leaving from the first place.
- [ ] Push the five commits and wait for the deploy to finish.
- [ ] Use a throwaway business named **ZZ Places Check** with two places, **Osu** (first) and **Kumasi**. Add two products: **Shito** and **Kenkey**.
- [ ] Stock: Osu has 0 Shito and 10 Kenkey. Kumasi has 5 Shito and 0 Kenkey.
- [ ] Turn the shop on with collecting in person and delivery, and two delivery areas: **East Legon** and **Asokwa**.

---

## 1. Devices

1. [ ] Make a pairing code for **Osu**.
   You should see: it asks which place first, and the code card names the till **Till 1**.
2. [ ] Make a pairing code for **Kumasi**.
   You should see: the code card says **Till 1** as well, not "Till 2" or "Till 3".
3. [ ] Pair a phone with the Osu code. On Devices, tap **Rename** on that till and call it **Front counter**.
   You should see: the new name straight away. The till picks it up on its next catalogue pull.
4. [ ] Rename the Kumasi till to **Front counter** too.
   You should see: it is accepted, because the name is only taken at Osu.
5. [ ] Make a second Osu till and try to rename it **Front counter**.
   You should see: "Another till is already called Front counter at this place. Pick a different name."
6. [ ] Try an empty name, then one over 40 letters.
   You should see: both refused with a plain message.
7. [ ] Tap **Stop this till** on the second Osu till and confirm.
   You should see: it drops out of the list, and a link **Show 1 stopped till** appears. Tap it to see the till, and **Hide stopped tills** to tuck it away.
8. [ ] Make a new Osu pairing code.
   You should see: it takes the lowest free number at Osu (Till 2 again, since the stopped till's number is free).
9. [ ] Sign in as a cashier, not a manager, and look at Devices.
   You should see: no Rename button, or a refusal saying only the owner or a manager can rename a till.

---

## 2. The place switcher

Make one sale at the Osu till (2 Kenkey) and one at the Kumasi till (1 Shito) before this section.

1. [ ] Open the switcher at the top.
   You should see: **All places** first, then Osu and Kumasi.
2. [ ] With **All places** chosen, open **Home**.
   You should see: "· All places" by the heading. Sales today counts both sales, and the till list shows tills from both places.
3. [ ] Choose **Osu**, then open Home again.
   You should see: only the Osu sale in the money figures, only Osu's tills, and low or out of stock for Osu only (Shito out).
4. [ ] Choose **Kumasi**.
   You should see: only the Kumasi sale and Kumasi's tills, with Kenkey out of stock.
5. [ ] Open **Sales** with Kumasi chosen.
   You should see: today and the last 7 days, best sellers, payment mix, latest sales, the sales list and shifts, all Kumasi only. A note says "Showing Kumasi only. Invoices belong to no one place, so they show under All places."
6. [ ] Open **Products** with Kumasi chosen.
   You should see: Kumasi's stock (5 Shito, 0 Kenkey). Adjust Shito by +1 and check it lands on Kumasi, not Osu.
7. [ ] Choose **All places** and open Products.
   You should see: "Stock here is for Osu. Pick a place at the top to see and adjust its stock, or open Inventory to see every place side by side." The link goes to Inventory.
8. [ ] Choose Osu and open **Money**.
   You should see: "Money covers all your places, because payouts, your Ascend Balance and invoices are not tied to one shop." with a link **See Osu in Reports** that opens Reports filtered to Osu.
9. [ ] Sign in as a member limited to Kumasi.
   You should see: no "All places" choice, and only Kumasi's figures everywhere.

---

## 3. Shop settings

1. [ ] Open **Shop settings**.
   You should see: **Deliveries go out from**, set to Osu. Each delivery area has a **Sent from** choice.
2. [ ] Leave "Deliveries go out from" on Osu. Set **Asokwa** to be sent from **Kumasi**, and leave East Legon unset. Save.
   You should see: it saves, and the choices are still there when you reload.
3. [ ] Close the Kumasi place for a moment and look at Shop settings again.
   You should see: Kumasi is not offered. Open it again before carrying on.
4. [ ] On a business with only one place, open Shop settings.
   You should see: no "Deliveries go out from" and no "Sent from". Nothing else changes.

---

## 4. The shop page (as a customer, on a phone, signed out)

1. [ ] Open the shop.
   You should see: both Shito and Kenkey can be added. Neither shows as sold out, because one of the shops has each.
2. [ ] Add 3 Shito. Go to checkout and choose to collect in person at **Osu**.
   You should see: an amber note "Osu has less than your basket.", the line "Shito: none left, you have 3", a **Take what Osu has** button, and "or pick another place to collect from above." The order button reads "Osu does not have all of it" and cannot be tapped.
3. [ ] Switch to collecting at **Kumasi**.
   You should see: the note disappears and you can order. Place the order.
   Then check: Kumasi's Shito drops by 3 (held), Osu does not change, and the sale shows under Kumasi on Sales.
4. [ ] New basket: 2 Kenkey, delivered to **Asokwa**.
   You should see: before an area is picked, no note. Once Asokwa is picked: "Deliveries go out from Kumasi, and it has less than your basket." with "Kenkey: none left, you have 2".
5. [ ] Tap **Take what Kumasi has**.
   You should see: Kenkey is taken out. With the basket now empty, you are sent back to the basket.
6. [ ] New basket: 2 Kenkey, delivered to **East Legon** (no shop of its own).
   You should see: no note, because it goes out from Osu, which has Kenkey. Place the order and check Osu's Kenkey and Osu's figures take it.
7. [ ] Set "Deliveries go out from" to **Kumasi**, then repeat step 6.
   You should see: now East Legon is short, naming Kumasi.
8. [ ] Close Kumasi, then try a delivery to Asokwa.
   You should see: it falls back to Osu rather than failing.

---

## 5. Afterwards

- [ ] Note anything that looked wrong, with its step number, and send it over.
- [ ] Remove the ZZ Places Check business the usual way.
