# CCG ↔ OfferUp Sync

Local, developer-run Python tool that lists Coal Creek Guitars inventory on OfferUp and keeps CCG and the shop's OfferUp listings in step. Built like `ccg-cl-sync`: Playwright drives a real browser (OfferUp has no seller API), every run pulls fresh data, and nothing is written to CCG except through the OfferUp endpoints (`offerup-link`, `offerup-remove`, `offerup-mark-sold`, `offerup-exclude`, `offerup-include`, `/api/offerup-ignore-list`, in `workers/listing-evaluator/src/inventory/offerup.ts`). Blocked from public access by the site's `_redirects` rule.

## Setup

```
python3 -m venv venv
./venv/bin/pip install -r requirements.txt
./venv/bin/python -m playwright install chromium   # only used if Google Chrome isn't installed
```

The CCG login is read from `../ccg-fbm-sync/.env` unless this folder has its own `.env` (see `.env.example`, which also holds the shop's OfferUp user id, `OU_USER_ID=169302299`, the number in offerup.com/p/<id>).

**First run that posts:** a Chrome window opens on OfferUp. If it isn't logged in, log in there (OfferUp emails a one-time code), then press Enter in the terminal. The login is kept in `.ou_profile/` (gitignored; treat it like a password). Delete that folder to force a fresh login. Only one run can use it at a time.

## Modes

| Command | What it does |
|---|---|
| `./venv/bin/python add_all.py --dry-run --ccg-id <CCG#>` | Fills the whole "Post an item" form for one item and stops before **Post item**. Nothing is posted or linked. **Do this first.** |
| `./venv/bin/python add_all.py` | Walks for-sale items with no OfferUp link and no NO answer. Per item: **Post it / NO / Quit**. Posts it, reads the new listing id, links it in CCG. |
| `./venv/bin/python approve.py` | Reconcile: linked listings that are no longer live (sold on OfferUp / clear link), live listings for sold or not-for-sale items (mark sold / archive on OfferUp), title/price drift (opens the listing for you to edit), unlinked live listings (link / archive / ignore as personal). |

Other flags: `add_all.py --ccg-id <CCG#>` (one item), `add_all.py --undo-no <CCG#>` (forget a NO).

## What goes on the listing

- Photos: the item's public (non-private) photos, up to OfferUp's 12, re-encoded like the FBM/CL tools (iPhone MPO frame 0, EXIF rotation, 2048px max).
- Title: the CCG sale title. Price: whole dollars.
- Description: the sale description + Serial #/Year/Finish lines, same as FBM/CL, no footer.
- Category, under Musical instruments: Guitar/Bass → Guitars & Basses; Effects Pedals → Synthesizers & Effects; Keyboards & Synthesizers → Pianos & Keyboards; Percussion → Drums & Percussion; Accessories, Cables, Strings, Tuners, Cases & Bags, Care, Parts → Tuning & Accessories; Amplification and everything else → Other - Musical instruments (OfferUp has no amps subcategory). See `CATEGORY_RULES` in `ou_client.py`.
- Condition: CCG "New" → New; every "Used - …" grade → Used.
- Location: the account's default (Englewood, CO; OfferUp shows it as Sheridan, CO).

## OfferUp facts this relies on (2026-12-04)

- Listing id = the last part of `offerup.com/item/detail/<id>` (a UUID). OfferUp's own numeric `id` in the page data is a different number; CCG stores the UUID.
- Public pages carry their data as JSON (`__NEXT_DATA__`): the item page has title, price and `state` (`LISTED` when live); the shop's profile `offerup.com/p/169302299` lists every live listing. Reading needs no login. Plain HTTP requests are blocked ("Access blocked"); a browser isn't.
- There is no delete. **Archive** (Manage this item → … → Archive) takes a listing down; **Mark sold** is on the same Item Dashboard.

## Status

- **Verified live (2026-12-04, logged out):** reading a listing (title, price, state), reading the shop's profile, a missing listing reading as gone, and spotting the logged-out state. `tests/test_reconcile.py`: 7 passing.
- **Not yet run, so expect tuning on the first logged-in runs:** the post form (seen only in screenshots), reading the id after posting (falls back to finding the new listing on the profile, then to asking you), Mark sold and Archive on the Item Dashboard. These find things by their visible labels, check what they did, and when something doesn't match they save `debug_<step>.html/.png` here and ask you to finish that step in the browser.
- **Not automated:** editing a live listing (approve.py opens it and waits while you edit), and whatever OfferUp asks after Mark sold (e.g. who bought it).
- Suggested first runs: `add_all.py --dry-run --ccg-id <one item>`, then one real post, then `approve.py`.
