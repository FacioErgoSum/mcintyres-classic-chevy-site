# McIntyre's Classic Chevy website

Next.js + Tailwind + Supabase + Stripe, hosted on Netlify (same stack as tinycore.cc).
It reads parts from the Supabase database that `golden-star-scraper` fills.

## What's on the site

| Page | What it does |
| --- | --- |
| `/` | Home: three big buttons, McIntyre-Made parts, who we are, how shipping works |
| `/planner` | Project Planner: year, then body style, then area of the car, then the parts that fit |
| `/parts` | Search by name or part number, and planner results (30 at a time, "Show more") |
| `/parts/[handle]` | One part: photos, price, shipping type, what it fits, add to cart |
| `/cart` | Cart with big + and − buttons, shipping and total, then Stripe checkout |
| `/ask` | Question form with photos, saved to Supabase instead of a phone call |
| `/mcintyre-made` | Dad's own parts |
| `/about` | Dad's story from the old Wix site, with the chassis photo |

Fitment (year and body style) is worked out from each part's title in `lib/fitment.ts`.
Dad's corrections override that guess: run `npm run dev` and open http://localhost:3000/review
(the Fitment Check). Each part shows what the site thinks; press **Correct** if it's right, or change the
years, body styles or area and press **Update**. Answers are saved to `data/fitment-review.json`
(with Dad's notes), and the site uses them right away. Commit that file and deploy to put them online.
The review page only works on your own computer; on the live site it's a 404.
Areas of the car come from Golden Star's categories in `lib/areas.ts`.
Shipping is in `lib/shipping.ts`: $20 per order for small parts, $275 per order when anything needs freight.

## Run it on your computer

```bash
npm install
npm run photos                  # downloads the yard photo, chassis photo and Clover logo from the old Wix site
cp .env.example .env.local     # then fill it in (below)
npm run dev                     # open http://localhost:3000
```

### Fast part photos

In the `golden-star-scraper` folder, run `npm install` once (adds the image tool), then `npm run sizes`.
It makes a 400px thumbnail and a 1400px copy of every part photo (WebP, a fraction of the size)
and uploads them with a one-year browser cache. Lists use the thumbnails, part pages the large copy,
and the original is the fallback if a copy is missing.

`.env.local` needs, from Supabase → Project Settings:

- `NEXT_PUBLIC_SUPABASE_URL`: Data API → Project URL
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`: API Keys → **publishable** key (safe in the browser)
- `SUPABASE_SECRET_KEY`: API Keys → **secret** key (server only, for saving questions)
- `STRIPE_SECRET_KEY`: Stripe → Developers → API keys. Use the **test** key `sk_test_...` until launch.

## One-time Supabase steps

1. SQL editor: run `supabase/questions.sql` (the question form's table and private photo bucket).
2. Parts start hidden. To show every Golden Star part that has a price, run:
   ```sql
   update products set is_published = true
   where retail_price is not null and retail_price > 0 and supplier_id = 'golden_star';
   ```
   Hide one again with `update products set is_published = false where handle = '...';`

Customer questions appear in Table Editor → `consult_requests`; their photos are in Storage → `customer-photos`.

## Prices, margins and stock (admin)

Put your emails in `ADMIN_EMAILS` (comma separated) in `.env.local` and in Netlify's environment
variables, then sign in on the site with one of them (Google, Facebook or email; the email must be confirmed).

- **Each part page** gets a box only you see: our price, our cost, Golden Star's retail, the margin
  after card fees, how long ago Golden Star's price and stock were read, and boxes to change the price or stock.
- **/admin/prices** (also linked from your account page) lists every Tri-Five part with the same numbers.
  Sort by margin or by how out of date the stock is, filter to low margins, hand-set prices or stale stock,
  and click a part to edit it. Other makes are searched instead of listed.
- A price you set there is **locked** (`price_locked`), so the next `npm run upload` in the scraper keeps it.
  Press **Unlock** to hand it back to `pricing.js`.
- Stock you set by hand counts as a fresh check until the next `npm run stock`.
- Ages turn amber and red as they get old: stock after 2 and 5 days, Golden Star prices after 8 and 30 days.

Run `supabase/admin-pricing.sql` once so the public can't read the `cost` column (the publishable key
in the browser could read it before).

## Put it online (Netlify)

1. Push this folder to GitHub.
2. Netlify → Add new site → Import from GitHub. Netlify detects Next.js; keep its default build settings.
3. Site settings → Environment variables: add the four values above, plus
   `NEXT_PUBLIC_SITE_URL` = the site's address, starting with https://
4. Test a checkout with Stripe's test card `4242 4242 4242 4242`, then switch to the live key.
5. Point the domain at Netlify when you're ready to replace the old site.
6. Visit counts: Umami (umami.is) is built in and starts counting once the site is on
   `mcintyresclassicchevy.com`. No cookies, so no cookie banner. It only counts the real domain, skips /admin and
   /review, and hides checkout session IDs and shared-list links. To leave your own visits out, open
   the site's browser console once on each device and run `localStorage.setItem('umami.disabled', 1)`.

## What Umami tracks

Page views, plus these events (Umami → Events; click one to see its details). Code: `lib/track.ts`.

| Event | When | Details |
|---|---|---|
| `nav-click` / `footer-click` | Header year/menu links, logo, footer links | `to` |
| `home-click` | Any link on the home page (slides, categories, buttons, McIntyre Made parts) | `to`, `area`, `slide`, `item` |
| `planner-step` | Picking year → body → area in Find parts for my car | `step`, `pick`, `year`, `body` |
| `vin-lookup` / `save-car` | Car number lookup, saving the car | `result`, `year`, `step` |
| `search` | Any search results page | `q`, `results` (0 = nothing found), `corrected`, `filtered` |
| `add-to-cart` / `remove-from-cart` | Cart changes | `item`, `kind`, `qty`, `value`, `from` |
| `pick-color` / `pick-size` | Merch options | `item`, `color` / `size` |
| `begin-checkout` → `address-incomplete` → `shipping-entered` → `pay-click` → `purchase` | Checkout steps | `fields`, `country`, `items`, `value` |
| `checkout-error` | Checkout won't load, shipping fails, or a card is declined | `step`, `message` |
| `freight-quote-click` / `back-in-stock-ask` / `ask-sent` | Questions | `item`, `photos`, `about` |
| `save-to-list-open` / `save-to-list` / `unsave-from-list` / `list-created` | Lists | `item`, `signedIn` |
| `sign-in` / `sign-up` | Accounts | `method` |
| `share` / `contact-click` | Share buttons; email, phone, Facebook, YouTube links | `method`, `what` |

A useful funnel (Umami → Reports → Funnel): `/` → `planner-step` → `add-to-cart` → `begin-checkout` → `purchase`.

## After an order

Stripe emails you and the customer. Place the matching order with Golden Star (the Stripe
payment lists each part), then email the customer the tracking number.
