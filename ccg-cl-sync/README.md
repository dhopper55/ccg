# CCG ↔ Craigslist Sync

Local, developer-run Python tool that lists Coal Creek Guitars inventory on Craigslist (Denver > for sale > musical instruments) and keeps CCG and the Craigslist account in step. Built like `ccg-fbm-sync`: Playwright drives a real browser (Craigslist has no API), every run pulls fresh data, and nothing is written to CCG except through the Craigslist endpoints (`cl-link`, `cl-remove`, `cl-mark-sold`, `cl-exclude`, `cl-include`, `/api/cl-ignore-list` — `workers/listing-evaluator/src/inventory/craigslist.ts`). Blocked from public access by the site's `_redirects` rule.

## Setup

```
python3 -m venv venv
./venv/bin/pip install -r requirements.txt
./venv/bin/python -m playwright install chromium   # skip if ccg-fbm-sync already did it
```

The CCG login is read from `../ccg-fbm-sync/.env` unless this folder has its own `.env` (see `.env.example`, which also holds the post settings: phone (303) 376-9214, ZIP 80113, area Englewood).

**First run:** a browser opens on Craigslist's login page — log in to the shop's account (the one with the saved card), then press Enter in the terminal. The session is saved to `.cl_session.json` (gitignored; treat it like a password). Delete it to force a fresh login.

## Modes

| Command | What it does |
|---|---|
| `./venv/bin/python add_all.py` | Walks for-sale items with no CL link and no NO answer. Per item: **By owner / By dealer ($5) / NO / Quit**. Posts it, reads the post id, links it in CCG with the post type. Dealer posts are paid with the account's saved card. |
| `./venv/bin/python add_all.py --dry-run` | Fills everything and stops at Craigslist's preview — nothing published, paid or linked. Use this first. |
| `./venv/bin/python approve.py` | Reconcile: gone/flagged posts (sold on CL / clear link), expired dealer posts, live posts for sold items (delete), title/price drift (edit the post), unlinked live posts (link / delete / ignore as personal). |
| `./venv/bin/python renew.py` | Owner posts only: renews live ones Craigslist allows (48h+), reposts expired ones for free (new post id → CCG link updated). Dealer posts are never touched; expired ones are listed so you can repost by hand. `--ask` confirms each. |
| `./venv/bin/python multi.py` | One **multi-item dealer post** from the items **marked** in CCG (2–23). Asks for the 6 CCG numbers to show first (or `--hero a,b,c,d,e,f`) and the title. Hero photo = plain 3x2 collage of those 6 (saved as `last_multi_hero.jpg`); then each item's first photo, in list order (hero 6 first, the rest random), each with a small black "1. Brand Model $price" label at the bottom (the collage has no labels). Description = `multi_post.txt` with `{items}` replaced by `<b>1. Title - $price</b>` + public page link per item. Price box 1234. **Stops at the preview — you publish and pay**, then press Enter; the post id is linked to every item. Items already on Craigslist are left out. |
| `./venv/bin/python delete_all.py` | Hard reset: deletes every live post on the account (type `DELETE ALL`), then clears all CL links and NO answers in CCG. `--limit 1` to test. |

Other flags: `add_all.py --ccg-id <CCG#>` (one item), `add_all.py --undo-no <CCG#>` (forget a NO).

## What goes on the post

- Title: CCG sale title, cut at a word to Craigslist's 70 characters.
- Price (whole dollars), condition (New → new, Like New → like new, Good → good, Fair → fair), make (brand), model.
- Location: ZIP 80113, "Englewood". Contact: CL mail relay + phone with calls and texts.
- Description: the item's sale description + Serial #/Year/Finish lines — same as FBM, no footer.
- Photos: the item's public (non-private) photos, up to 24, re-encoded like the FBM tool (iPhone MPO frame 0, EXIF rotation, 2048px max).

## Craigslist facts this relies on (help pages, 2026-12-01)

- Dealer posts: $5, live 30 days, can't be renewed — only reposted (another $5). Owner posts: free, live 7–45 days; renewable every 48h.
- A bare post id opens the post via `https://denver.craigslist.org/msg/d/x/<id>.html`.

## Status

- **Verified live (2026-12-01, anonymous, nothing published):** the whole posting form for owner and dealer up to the preview — type, category, every field, condition, photo upload (3 test photos), and the dealer preview's "$5.00 USD Total amount charged". Reading a live post's title/price. CCG reads.
- **Not yet seen — first logged-in runs will need tuning:** what follows Publish (dealer payment page, confirmation page / post id), the account postings page, and the manage pages (edit, delete, renew, repost). These are written defensively: when something doesn't match, the tool stops, saves `debug_<step>.html/.png` here, and asks you to finish by hand. The payment step only clicks Pay by itself when the page shows exactly the $5.00 fee and a single pay button; otherwise you finish paying in the browser.
- Suggested first run: `add_all.py --dry-run --ccg-id <one item>`, then one real owner post, then `approve.py` (reads the account page), then one dealer post.
- `tests/test_reconcile.py`: 5 passing.
