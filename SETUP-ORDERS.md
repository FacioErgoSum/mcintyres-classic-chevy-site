# Taking orders: setup

All keys go in **Netlify → Site configuration → Environment variables**, never in chat or GitHub.
After changing variables, redeploy (Deploys → Trigger deploy).

## 1. Stripe, live payments

1. Stripe Dashboard: finish **Activate payments** (business details, bank account for payouts).
2. Switch the dashboard out of Test mode. Developers → API keys → copy the **Secret key** (`sk_live_…`).
3. Netlify: set `STRIPE_SECRET_KEY` to the `sk_live_…` key.
   Keep a `sk_test_…` key in your local `.env.local` for testing.
   Also set `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` to the matching **Publishable key** (`pk_live_…`, and `pk_test_…`
   locally). Checkout runs on the site's own /checkout page, which needs it to show Stripe's address and card fields.
4. Netlify: set `NEXT_PUBLIC_SITE_URL` to the live address, e.g. `https://mcintyres.netlify.app`.
5. Stripe → Settings → Customer emails: turn on **Successful payments** so customers get a receipt.

## 2. Order emails (Resend)

1. Make a free account at resend.com **with the email address that should get the orders**.
   Until you own a domain, Resend only delivers to that account's own address.
2. Resend → API Keys → Create (sending access). Copy it.
3. Netlify:
   - `RESEND_API_KEY` = the key
   - `ORDER_EMAIL_TO` = that same email address (add more later, comma-separated, once you verify a domain)

## 3. Tell Stripe to call the site when someone pays

1. Stripe (live mode) → Developers → Webhooks → **Add endpoint**
   - Endpoint URL: `https://mcintyres.netlify.app/api/stripe-webhook`
   - Events: `checkout.session.completed` and `checkout.session.async_payment_succeeded`
2. Open the endpoint → **Signing secret** → Reveal → copy (`whsec_…`).
3. Netlify: `STRIPE_WEBHOOK_SECRET` = that value. Redeploy.
4. Do the same in Test mode with its own endpoint and secret if you want test orders to email you
   (the test email is marked **[TEST]**).

## 4. Printful (printed merch)

1. printful.com → Stores → Add store → **Manual order platform / API**.
2. Add the shirts, totes and posters with your designs to that store.
3. Developers (developers.printful.com) → create a **private token** for that store.
4. Netlify: `PRINTFUL_API_TOKEN` = the token. Checkout also uses it to ask Printful for the real shipping
   rate to each address. Without it (or without a size's sync variant id) printed merch ships at a flat
   $6 in the US and $15 elsewhere (`lib/shipping.ts`).
5. Each size in Printful has a **sync variant id**. Put them in the `merch` table's `options`
   (see `golden-star-scraper/supabase/2026-11-merch.sql`).
6. Orders arrive in Printful as **drafts** you confirm with one click.
   Once you trust it, set `PRINTFUL_AUTO_CONFIRM` = `on` and they print and ship by themselves.

## 5. Merch table

Run `golden-star-scraper/supabase/2026-11-merch.sql` in Supabase → SQL Editor.
It adds example items (unpublished). Add photos and publish them; the **Merch** link appears in the menu
once one item is published.

## Optional: sales tax

Stripe Tax can add sales tax automatically (it charges a small fee per transaction).
Turn it on in Stripe → Tax, then set `STRIPE_TAX` = `on` and `NEXT_PUBLIC_STRIPE_TAX` = `on` in Netlify.
Ask your accountant which states you need to collect in.

## What happens on an order

1. Customer pays on Stripe.
2. Stripe calls `/api/stripe-webhook`.
3. Printed merch is sent to Printful.
4. You get an email with the ship-to address, phone, and a ready-made order email for Nick at Golden Star:
   press **Email this order to Nick**, read it over in Gmail, and Send. Golden Star charges the card on file.
   (Golden Star's website checkout kept rejecting addresses, so Nick asked for orders by email, Nov 2026.)
5. The order, its part costs and Stripe's fee are saved for **/admin/orders**. When Golden Star's invoice
   comes in, type its total under the order so the margin is exact.

## Orders & profit page

Run `supabase/2026-12-order-margins.sql` once in Supabase → SQL Editor. Then /admin/orders shows every
order's margin (after sales tax, Stripe's fee and what Golden Star charges) and profit (margin minus the
share reinvested, `REINVEST_SHARE` in `lib/margins.ts`).

Optional Netlify variables for the Golden Star email:
`GOLDEN_STAR_ORDER_EMAIL` (default nicholas@goldenstarauto.com), `GOLDEN_STAR_ORDER_CC` (default
g3chevyparts@gmail.com; set it empty for no Cc), `GOLDEN_STAR_ORDER_FROM` (the Gmail account the button
opens, default macgeoffrey123@gmail.com).
