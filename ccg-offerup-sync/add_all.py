"""List CCG items on OfferUp, one at a time.

Walks every for-sale CCG item with no OfferUp listing id that you haven't answered NO to
(narrowed by the filters below). For each:

  1. Shows the item (title, price, CCG number, admin link, where else it's listed).
  2. Post / NO / Quit (no question with --auto).
     - NO   -> offerup_sync_state = "excluded" in CCG; never asked again (undo: --undo-no).
     - Post -> fills OfferUp's "Post an item" form: up to 12 public photos, CCG title, sale
       description + Serial/Year/Finish lines, price, Musical instruments subcategory (from the
       CCG category), New or Used, Englewood. Then posts it.
  3. Reads the new listing's id and links it in CCG (offerup-link).

Before posting, the shop's public OfferUp profile is read once: an item whose exact title is
already live there is linked to that listing instead of being posted twice.

Ctrl-C any time; the next run picks up where you left off.

    ./venv/bin/python add_all.py
    ./venv/bin/python add_all.py --ccg-id 123456     # just this one item
    ./venv/bin/python add_all.py --dry-run           # fill the form, stop before "Post item"
    ./venv/bin/python add_all.py --undo-no 123456    # forget a NO

    # Unattended batch: all amps up to $1,500 that aren't on Reverb or Gear Exchange, one post
    # about every 2 minutes. A step that would need you skips the item instead (debug_* saved).
    ./venv/bin/python add_all.py --auto --category amplification --max-price 1500 --skip-reverb-gx --interval 120
"""
from __future__ import annotations

import argparse
import random
import time

from playwright.sync_api import sync_playwright

import ou_client as ou
from ccg_client import CCGClient
from reconcile import is_for_sale
from ui import ccg_number, choose, console, find_items


def _price(item: dict) -> float:
    return float(item.get("salePrice") or 0)


def _elsewhere(item: dict) -> str:
    places = [name for name, key in (("FBM", "fbListingId"), ("CL", "clListingId"), ("Reverb", "reverbListingId"))
              if item.get(key)]
    if item.get("salesChannelReverb") and "Reverb" not in places:
        places.append("Reverb")
    if item.get("salesChannelGearExchange") or item.get("gxListingId"):
        places.append("GX")
    if item.get("salesChannelEbay"):
        places.append("eBay")
    return ", ".join(places) or "nowhere else"


def _on_reverb_or_gx(item: dict) -> bool:
    return bool(item.get("reverbListingId") or item.get("salesChannelReverb")
                or item.get("gxListingId") or item.get("salesChannelGearExchange"))


def select_candidates(items: list[dict], *, category: str | None = None, max_price: float | None = None,
                      skip_reverb_gx: bool = False) -> list[dict]:
    """For sale, on the CCG site, not linked, not answered NO, plus the optional filters.
    Highest price first (the bigger items are worth the most attention)."""
    out = []
    for item in items:
        if not is_for_sale(item) or item.get("offerUpListingId") or item.get("offerUpSyncState") == "excluded":
            continue
        if category:
            where = f"{item.get('categoryPath') or ''} {item.get('categoryName') or ''}".lower()
            if category.lower() not in where:
                continue
        if max_price is not None and _price(item) > max_price:
            continue
        if skip_reverb_gx and _on_reverb_or_gx(item):
            continue
        out.append(item)
    return sorted(out, key=_price, reverse=True)


def _post_item(client: CCGClient, browser: ou.OfferUpBrowser, item_id, dry_run: bool) -> str | None:
    """Posts one item; returns the linked listing id, or None."""
    record = client.get_item(item_id)
    title = ou.ou_title(ou.item_title(record))
    category = ou.ou_category(record)
    condition = ou.ou_condition(record.get("condition") or "")
    image_urls = client.public_image_urls(record)
    if not image_urls:
        console.print("  [red]No public photos; OfferUp needs at least one. Skipped.[/red]")
        return None
    console.print(f"  Downloading {min(len(image_urls), ou.OU_MAX_PHOTOS)} photo(s)...")
    image_paths = ou.download_images(image_urls)
    console.print(f"  {len(image_paths)} photo(s) | {category} | {condition} | ${ou.ou_price(record)}")

    result = browser.create_listing(
        title=title,
        description=ou.ou_description(record),
        price=ou.ou_price(record),
        category=category,
        condition=condition,
        image_paths=image_paths,
        dry_run=dry_run,
    )
    if dry_run:
        return None
    if not result.ok:
        console.print(f"  [red]Not posted: {result.message}[/red]")
        return None
    listing_id = result.listing_id
    if not listing_id:
        console.print(f"  [yellow]{result.message} Looking for it on the shop's profile...[/yellow]")
        listing_id = browser.find_new_listing(ou.settings()["user_id"], title)
    if not listing_id:
        if browser.unattended:
            console.print("  [red]Posted, but the new listing wasn't found to link. Link it by hand (OfferUp Listing ID on"
                          " the item); the next run's duplicate check will also find it by title.[/red]")
            return None
        console.print("  Open the listing on OfferUp (My items) and copy its link.")
        listing_id = ou.ask_listing_id("  Paste the listing link or id (or Enter to skip): ")
        if not listing_id:
            console.print("  [red]Not linked in CCG: set OfferUp Listing ID on the item by hand.[/red]")
            return None
    try:
        client.link(item_id, listing_id)
    except Exception as error:
        console.print(
            f"  [red]Posted on OfferUp (id {listing_id}) but linking it in CCG failed: {error}[/red]\n"
            f"  Set OfferUp Listing ID = {listing_id} on the item by hand."
        )
        return None
    console.print(f"  [green]Posted on OfferUp and linked: {ou.item_url(listing_id)}[/green]")
    return listing_id


def run(only_id: str | None = None, dry_run: bool = False, auto: bool = False, category: str | None = None,
        max_price: float | None = None, skip_reverb_gx: bool = False, interval: float = 0,
        limit: int | None = None) -> None:
    client = CCGClient()
    console.print("[bold]Fetching CCG inventory...[/bold]")
    items = client.get_all_inventory()
    candidates = select_candidates(items, category=category, max_price=max_price, skip_reverb_gx=skip_reverb_gx)
    said_no = sum(1 for i in items if is_for_sale(i) and i.get("offerUpSyncState") == "excluded")
    if only_id:
        candidates = find_items(candidates, only_id)
        if not candidates:
            console.print(f"No undecided for-sale item matches {only_id} (with these filters).")
            return
    if limit:
        candidates = candidates[:limit]
    console.print(f"  {len(candidates)} item(s) to do ({said_no} for-sale item(s) already answered NO).")
    if not candidates:
        return
    if auto:
        for item in candidates:
            console.print(f"    CCG-{ccg_number(item):8} ${_price(item):>8.2f}  {ou.item_title(item)[:70]}")

    linked_ids = {str(i["offerUpListingId"]).lower() for i in items if i.get("offerUpListingId")}
    posted = adopted = no = failed = 0
    failures: list[str] = []
    last_post_at = 0.0
    playwright = sync_playwright().start()
    browser = ou.OfferUpBrowser(playwright, unattended=auto)
    try:
        if auto and not dry_run:
            try:
                browser.ensure_logged_in()
            except ou.NeedsHuman:
                console.print("[red]OfferUp isn't logged in. Run once without --auto to log in, then try again.[/red]")
                return
        # Duplicate guard: live listings on the profile that no CCG item links to yet, by title.
        console.print("[bold]Reading the shop's OfferUp profile...[/bold]")
        live_by_title: dict[str, str] = {}
        for listing in browser.read_profile_listings(ou.settings()["user_id"]):
            if listing.state == "LISTED" and listing.listing_id not in linked_ids:
                live_by_title.setdefault(listing.title, listing.listing_id)

        for n, item in enumerate(candidates, 1):
            item_id = item["id"]
            console.rule(f"[{n}/{len(candidates)}]  CCG-{ccg_number(item)}")
            console.print(f"[bold]{ou.item_title(item)}[/bold]")
            console.print(f"  Price ${_price(item):.2f}  |  Also on: {_elsewhere(item)}")
            console.print(f"  {client.admin_url(item_id)}")

            existing = live_by_title.get(ou.ou_title(ou.item_title(item)))
            if existing:
                console.print(f"  Already live on OfferUp with this exact title: {ou.item_url(existing)}")
                if dry_run:
                    continue
                if auto or choose("Link it instead of posting again?", ["Link it", "Skip"]) == "Link it":
                    try:
                        client.link(item_id, existing)
                        adopted += 1
                        live_by_title.pop(ou.ou_title(ou.item_title(item)), None)
                        console.print("  [green]Linked.[/green]")
                    except Exception as error:
                        console.print(f"  [red]Linking failed: {error}[/red]")
                continue

            if not auto:
                choice = choose("List on OfferUp?", ["Post it" + (" (dry run)" if dry_run else ""), "NO (don't ask again)", "Quit"])
                if choice == "Quit":
                    break
                if choice.startswith("NO"):
                    try:
                        client.exclude(item_id)
                        no += 1
                        console.print("  Remembered; won't ask again.")
                    except Exception as error:
                        console.print(f"  [red]Couldn't save the NO ({error}); it'll come up again next run.[/red]")
                    continue

            # Throttle: about `interval` seconds from one post to the next, +/- 20%.
            if interval and last_post_at and not dry_run:
                wait = interval * random.uniform(0.8, 1.2) - (time.time() - last_post_at)
                if wait > 0:
                    console.print(f"  Waiting {wait:.0f}s before posting...")
                    time.sleep(wait)
            last_post_at = time.time()
            try:
                listing_id = _post_item(client, browser, item_id, dry_run)
            except Exception as error:  # e.g. the connection dropped: report it, keep going
                console.print(
                    f"  [red]Stopped on this item: {error.__class__.__name__}: {str(error)[:200]}[/red]\n"
                    "  If it got as far as OfferUp, check My items there before retrying."
                )
                listing_id = None
            if listing_id:
                posted += 1
                linked_ids.add(listing_id)
            elif not dry_run:
                failed += 1
                failures.append(f"CCG-{ccg_number(item)}  {ou.item_title(item)[:60]}")
    finally:
        browser.close()
        playwright.stop()

    console.print("\n[bold]This session[/bold]")
    console.print(f"  Posted on OfferUp and linked: {posted}")
    if adopted:
        console.print(f"  Already on OfferUp, linked:   {adopted}")
    if no:
        console.print(f"  Answered NO:                  {no}")
    if failed:
        console.print(f"  [red]Not posted / not linked:      {failed}[/red]")
        for line in failures:
            console.print(f"    {line}")
        console.print("  (Check debug_* files in this folder; the next run offers these again.)")


def undo_no(ccg_id: str) -> None:
    client = CCGClient()
    matches = find_items(client.get_all_inventory(), ccg_id)
    if not matches:
        console.print(f"No CCG item matches {ccg_id}.")
        return
    client.include(matches[0]["id"])
    console.print(f"CCG-{ccg_number(matches[0])} will be offered again on the next run.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--ccg-id", help="Only this item (internal id or CCG number).")
    parser.add_argument("--dry-run", action="store_true", help="Fill the form but stop before 'Post item'; nothing is posted or linked.")
    parser.add_argument("--undo-no", help="Forget a NO for this item so it's offered again.")
    parser.add_argument("--auto", action="store_true", help="Post every matching item without asking; a step that needs a person skips the item.")
    parser.add_argument("--category", help="Only items whose CCG category contains this text (e.g. amplification).")
    parser.add_argument("--max-price", type=float, help="Only items priced at or under this.")
    parser.add_argument("--skip-reverb-gx", action="store_true", help="Leave out items listed on Reverb or Gear Exchange.")
    parser.add_argument("--interval", type=float, default=0, help="Seconds from one post to the next (+/-20%%), e.g. 120.")
    parser.add_argument("--limit", type=int, help="At most this many items.")
    args = parser.parse_args()
    if args.auto and args.dry_run:
        parser.error("--auto and --dry-run don't go together (a dry run waits for you at each form).")
    if args.undo_no:
        undo_no(args.undo_no)
    else:
        run(only_id=args.ccg_id, dry_run=args.dry_run, auto=args.auto, category=args.category,
            max_price=args.max_price, skip_reverb_gx=args.skip_reverb_gx, interval=args.interval, limit=args.limit)
