# Handoff: Google listings and other new sales channels

Prepared 2026-12-05. Updated the same day after a first chat that checked the feed from the code side. **Start the new chat in the terminal with Claude in Chrome connected** (`claude --chrome`, or `/chrome` to check). The first chat had no Chrome tools, so it couldn't look at the Google accounts.

## The question

Which more places should Coal Creek Guitars (CCG) list its inventory, and what's the cheapest one to add first? The answer was to start with **Google: free product listings, free local listings and Business Profile products.** They cost nothing, nobody has to answer messages, and they reuse product data CCG already has.

## First job in the new chat: read the Google accounts in Chrome

Use Claude in Chrome (David's signed-in Chrome) to open **Google Merchant Center** and the **Google Business Profile** for the shop in Englewood, CO. **Read only:** change no setting, submit nothing and accept no terms without asking David first. Collect:

1. **Merchant Center account:** does it exist, and is the feed `https://www.coalcreekguitars.com/google-merchant-feed.xml` registered as a data source? When was it last fetched, and was the fetch successful?
2. **Product diagnostics:** how many products are approved, limited and disapproved, and the top issues with their counts. Look especially for **"image not crawlable" / "blocked by robots.txt"** (see the finding below) and anything about the pickup-only items' shipping.
3. **Destinations:** are free listings (Shopping tab and Search) turned on? Are free local listings turned on?
4. **Business Profile:** is it linked to Merchant Center? Does the "Products" tab show anything?
5. **Account-level issues:** website verification and claim, misrepresentation or policy warnings, and whether the shipping and return policies are filled in.

Then compare what Google reports with the findings below before deploying anything.

## Already found on the code side (first chat)

### 1. Likely blocker: robots.txt blocks every product image. Fixed locally, NOT deployed or committed

- Every `image_link` in the feed is `https://www.coalcreekguitars.com/cdn-cgi/image/…/api/inventory-image?key=…`.
- robots.txt (generated in `workers/listing-evaluator/src/shop/sitemap.ts`) blocks `/api/` and `/cdn-cgi/` for `User-agent: *`. That covers Googlebot and Googlebot-Image, so the images can't be crawled. Merchant Center normally disapproves products for this, and it also keeps product photos out of Google Images.
- The fix is in the working copy: two lines, `Allow: /cdn-cgi/image/` and `Allow: /api/inventory-image`, added just after `Allow: /` in `sitemap.ts` (around line 86). Google follows the most specific matching rule, so these longer Allow rules win over the Disallow rules.
- **To do:** confirm in Merchant Center that this is the cause, then (with David's OK) deploy the `listing-evaluator` worker and commit. After deploying, check that `https://www.coalcreekguitars.com/robots.txt` shows the new lines. Note that Cloudflare puts its own managed block at the top of that file.

### 2. The 43 pickup-only items tell Google they ship free

- When an item can't ship (`allowShipping` is false), `renderGoogleMerchantFeedItem` in `src/shop/merchant.ts` writes a `<g:shipping>` entry for the US with service "In-store pickup" and price `0.00 USD`, plus `pickup_method buy` and `pickup_SLA same_day`.
- Google reads that `<g:shipping>` as **free delivery anywhere in the US.** That risks a misrepresentation flag and customers who expect free shipping. These items are mostly amps (20) and cases (12), plus pedalboards, stands, strings and one synth.
- Suggested fix, waiting on David's decision: keep these items out of the online listings (`excluded_destination` Free_listings and Shopping_ads) and show them only in **free local listings**. That needs the local inventory work in plan step 4. The `pickup_*` fields only take effect alongside local inventory data.

### 3. What checked out

- The live feed is valid RSS/XML with **338 items**: 336 in stock, 2 out of stock, 183 new and 155 used.
- Every item has a brand, image, condition and Google product category, and prices are in `NN.NN USD` format. 138 items have a sale price.
- **166 items have a valid GTIN** (the check digit is validated in code). The other 172 are marked `identifier_exists` no.
- `shipping_weight` is on only 2 items. That's fine, because shipping is a fixed price per item.
- **Prices match the pages:** 8 random items' feed price (or sale price) matched the schema.org price on the product page, and Googlebot gets each product page with an InStock status.
- The used-item titles start with "Used …", and descriptions are stripped of HTML and capped at 5,000 characters.

## Background

**Channels already covered:** the CCG site (`/guitars-and-gear-for-sale`), Reverb, Gear Exchange (Sweetwater), eBay (live since 2026-12-04), Facebook Marketplace, the Meta Store feed, Craigslist, OfferUp (live since 2026-12-04) and Nextdoor (manual flag).

**Inventory:** 349 items for sale. 149 are on both Reverb and Gear Exchange.

**CCG is the system of record.** Every channel's link and state lives in CCG's D1 database. Claude applies D1 migrations itself (`d1-add-*.sql` at the repo root, run with wrangler).

**Feed code:**
- `workers/listing-evaluator/src/shop/merchant.ts` holds `handleGoogleMerchantFeed`, `renderGoogleMerchantFeedItem` and `MERCHANT_CENTER_CATEGORY_MAP`.
- The rows come from `dbListGoogleMerchantProducts` in `src/shop/db.ts`.
- It's routed in `src/index.ts` at `/google-merchant-feed.xml` and `/api/shop/google-merchant-feed.xml`, next to the Meta feed (`src/shop/meta-feed.ts`).
- Each item's category comes from its `merchant_center_cat_code` field.

## Plan after the Chrome check

1. Fix what Merchant Center rejects. Start by deploying the robots.txt fix, then whatever the diagnostics show.
2. Turn on free listings and link the Business Profile (David approves each setting change).
3. Local inventory for free local listings: decide on a local inventory feed (store code plus per-item availability), probably a second feed from the same worker. It would also fix finding 2.
4. Find out whether Business Profile "Products" fill in automatically once Merchant Center is linked.
5. Tracking Google status in CCG is probably not needed. The feed is pulled from CCG, so there's no per-item link to keep.

## Other channels (lower priority)

| Channel | Why | Caution |
|---|---|---|
| Mercari | Shipping marketplace; good for pedals and small gear | Fees; competes with eBay for the same items |
| TalkBass classifieds / The Gear Page Emporium | Very engaged bass and boutique-guitar buyers | Both have rules for dealers, often a paid sponsorship; check before posting |
| Etsy | Vintage (20+ years) items only | Narrow fit |
| Whatnot | Live-stream auctions; moves batches of pedals fast | Takes live-streaming time |
| Instagram | New-arrival posts send people to the site and shop | Ongoing effort |

## Ground rules (consistent with the other channel chats)

- Marketplace tools are local Python + Playwright (`ccg-cl-sync`, `ccg-offerup-sync`): CCG holds the link, every write needs a decision, and logins stay on the Mac.
- OfferUp gets items **up to $1,500 that aren't on Reverb or Gear Exchange** (`ccg-offerup-sync/`, commit `89222199`).
- Keep the shop's private details out of requests to outside services.
