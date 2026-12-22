# Pointing ascendsme.africa at the new app

22 December 2026. The build is done (not deployed). The domain has not moved.

## What is true today

- ascendsme.africa is a Netlify site (the older app). Its DNS is also run by Netlify.
- The same DNS holds the email records: Private Email (MX, SPF) and Resend (send., DKIM).
  Never delete the DNS zone. Only move the domain from one site to the other.
- The older app is quiet: 1 of 110 accounts signed in during the last 30 days, none in the
  last 7. The newest record is a receipt from 27 November.
- Of the 14 owners moved, only Collins has signed in here.
- Sign-in codes are sent by hand from Control Center until the WhatsApp key is set.

## What the build does

| Old address | Now |
|---|---|
| `/shop/<name>`, `/b/<name>` | The business. With only a Shop or only bookings, either link opens the one it has |
| `/b/<business id>` | The moved business, found through the import record |
| `/pay/i/<token>` | A page saying the link has closed and to ask for a new invoice |
| `/login`, `/auth`, `/forgot-password`, `/reset-password` | Sign-in |
| `/signup`, `/register` | Start free |
| `/for/...`, `/blog`, `/about`, `/resources` and similar | Home, for now |
| `/tool/...`, `/features`, `/how-it-works`, `/faq` | The matching part of the home page |
| `/directory/...` | The moved business, else Discover |
| `robots.txt`, `sitemap.xml` | Added. The sitemap lists the businesses that are on Discover |

The list is `lib/old-links.mjs`. None of these is a permanent redirect, so a trade page can
be written again at its old address. Still "not found": businesses that did not move, and
ELMODONK and yagi pepper, which have no Shop or bookings here.

## The switch (Collins, in Netlify)

1. New site, Environment variables: if `NEXT_PUBLIC_APP_URL` or `SHOP_PUBLIC_ORIGIN` is
   there, delete it. Links then follow the site's primary domain. Do not set either to the
   new address: Netlify's secret scan can fail the deploy when a set value is in the code.
2. Deploy the new site with this build.
3. Older site, Domain management: write down its own `.netlify.app` address, then remove
   ascendsme.africa and www.ascendsme.africa. Do not touch the DNS zone.
4. New site, Domain management: add ascendsme.africa as the primary domain, with www. Wait
   for the HTTPS certificate.
5. Check: home, sign-in, `/shop/bvm-digital`, `/b/bvm-digital`, a new document link starts
   with ascendsme.africa, and email to an ascendsme.africa address still arrives. If the
   document link still shows the old address, deploy once more.
6. Google Search Console: submit the new sitemap.

To go back: remove the domain from the new site and add it to the older one again.

## Tills and people already signed in

Browsers keep sign-ins, till pairing and unsent offline sales per address. The
`ascend-os-new.netlify.app` address keeps working, so tills already paired there carry on.
Do not redirect it. Move a till only when its offline sales have been sent.

## After

Keep the older app on its own `.netlify.app` address until every owner has signed in. Then
bring over anything newer, switch it off, delete `.env.old-platform.local` and replace its key.
