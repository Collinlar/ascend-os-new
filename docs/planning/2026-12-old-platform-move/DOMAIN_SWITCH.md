# Pointing ascendsme.africa at the new app

22 December 2026. Nothing is built or switched yet.

## What is true today

- ascendsme.africa is a Netlify site (the older app). Its DNS is also run by Netlify.
- The same DNS holds the email records: Private Email (MX, SPF) and Resend (send., DKIM).
  Never delete the DNS zone. Only move the domain from one site to the other.
- The older app is quiet: 1 of 110 accounts signed in during the last 30 days, none in the
  last 7. The newest record is a receipt from 27 November.
- Of the 14 owners moved, only Collins has signed in here.
- Sign-in codes are sent by hand from Control Center until the WhatsApp key is set.

## Before the switch: one small build

| Old address | Here today | Needed |
|---|---|---|
| `/shop/<name>`, `/b/<name>` | Works | Nothing |
| `/signin` | Works | Nothing |
| `/b/<business id>` | Not found | Find the moved business and open its booking page or Shop |
| `/signup`, `/onboarding`, `/forgot-password`, `/tools` | Not all exist | Go to sign-in |
| `/pay/i/<token>` (4 unpaid invoices) | Not found | A page saying to ask the business for a new invoice |
| `/for/...` (about 55), `/tool/...` (8), `/blog`, `/faq`, `/features`, `/how-it-works`, `/why-ascendsme`, `/resources` | Not found | Temporary redirect to the home page, so they can be rebuilt at the same address |
| `/directory/...` | Not found | Temporary redirect to Discover |
| `robots.txt`, `sitemap.xml` | Missing | Add both |

## The switch (Collins, in Netlify)

1. New site, Environment variables: set `NEXT_PUBLIC_APP_URL` to `https://ascendsme.africa`.
   Document and partner links use it. Leave `SHOP_PUBLIC_ORIGIN` unset.
2. Older site, Domain management: write down its own `.netlify.app` address, then remove
   `ascendsme.africa` and `www.ascendsme.africa`. Do not touch the DNS zone.
3. New site, Domain management: add `ascendsme.africa` as the primary domain, with `www`.
   Wait for the HTTPS certificate.
4. Deploy the new site, so step 1 takes effect.
5. Check: home, sign-in, `/shop/bvm-digital`, `/b/bvm-digital`, a document link, and that
   email to an ascendsme.africa address still arrives.

To go back: remove the domain from the new site and add it to the older one again.

## Tills and people already signed in

Browsers keep sign-ins, till pairing and unsent offline sales per address. The
`ascend-os-new.netlify.app` address keeps working, so tills already paired there carry on.
Do not redirect it. Move a till only when its offline sales have been sent.

## After

Keep the older app on its own `.netlify.app` address until every owner has signed in. Then
bring over anything newer, switch it off, delete `.env.old-platform.local` and replace its key.
