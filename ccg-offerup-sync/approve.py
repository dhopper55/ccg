"""Reconcile CCG against the shop's OfferUp listings, one discrepancy at a time.

Reads the live listings on the shop's public OfferUp profile (no login needed for that) plus
CCG's inventory, then walks you through:

- Linked but no longer live on OfferUp (sold / archived / removed) -> sold on OfferUp / clear link / leave
- Live on OfferUp but the item is sold or not for sale in CCG -> mark sold there / archive / leave
- Live and for sale, but the OfferUp title or price differs from CCG -> edit it (by hand, the
  tool opens it) / leave
- Live listing nobody links to -> link to the suggested item / archive / ignore (personal) / skip

Nothing changes without your pick. The browser logs in only when a pick needs it.

    ./venv/bin/python approve.py
"""
from __future__ import annotations

from playwright.sync_api import sync_playwright

import ou_client as ou
from ccg_client import CCGClient
from reconcile import item_title, reconcile
from ui import ccg_number, choose, console, find_items


def _label(item: dict) -> str:
    return f"CCG-{ccg_number(item)}  {item_title(item)}"


def _gone(client, browser, item, listing_id) -> None:
    info = browser.read_listing(listing_id)
    state = (info["state"].lower() if info else "not found") + (" (removed)" if info and info["is_removed"] else "")
    console.print(f"\n[bold]{_label(item)}[/bold]\n  OfferUp listing {ou.item_url(listing_id)}\n  Not live any more: {state}")
    options = ["Sold on OfferUp (mark sold in CCG)", "Taken down: clear the link", "Leave as is"]
    if info and info["state"] != "SOLD":
        options = [options[1], options[0], options[2]]
    choice = choose("What happened?", options)
    if choice.startswith("Sold"):
        result = client.mark_sold(item["id"])
        console.print("  [green]Marked sold.[/green]" + (f" [yellow]GX: {result['gxWarning']}[/yellow]" if result.get("gxWarning") else ""))
        for key, where in (("fbListingId", "FBM: mark it sold on Facebook"), ("clListingId", "Craigslist: delete the post"),
                           ("reverbListingId", "Reverb: end the listing")):
            if item.get(key):
                console.print(f"  [yellow]Still linked on {where}.[/yellow]")
    elif choice.startswith("Taken"):
        client.unlink(item["id"])
        console.print("  Link cleared.")


def _not_for_sale(client, browser, item, listing) -> None:
    why = "sold" if item.get("isSold") else "not for sale"
    console.print(f"\n[bold]{_label(item)}[/bold]\n  Item is {why} in CCG but {ou.item_url(listing.listing_id)} is still live.")
    options = ["Mark it sold on OfferUp + clear the link", "Archive it on OfferUp + clear the link", "Leave it"]
    if not item.get("isSold"):
        options = [options[1], options[0], options[2]]
    choice = choose("OfferUp listing:", options)
    if choice.startswith("Leave"):
        return
    result = browser.mark_sold(listing.listing_id) if choice.startswith("Mark") else browser.archive(listing.listing_id)
    if result.ok:
        client.unlink(item["id"])
        console.print(f"  [green]{result.message} Link cleared.[/green]")
    else:
        console.print(f"  [red]{result.message} Link left in place.[/red]")


def _check_live(client, browser, item, listing) -> bool:
    """Returns True if the listing matches CCG (in sync)."""
    record = client.get_item(item["id"])
    want_title, want_price = ou.ou_title(ou.item_title(record)), ou.ou_price(record)
    if listing.title == want_title and listing.price == want_price:
        return True
    console.print(f"\n[bold]{_label(item)}[/bold]  ({ou.item_url(listing.listing_id)})")
    changes = []
    if listing.title != want_title:
        console.print(f"  OfferUp title: {listing.title}\n  CCG title:     [green]{want_title}[/green]")
        changes.append(f"    Title: {want_title}")
    if listing.price != want_price:
        console.print(f"  OfferUp price: ${listing.price}\n  CCG price:     [green]${want_price}[/green]")
        changes.append(f"    Price: {want_price}")
    if choose("Update the OfferUp listing?", ["Edit it to match CCG (I'll open it)", "Leave it"]).startswith("Edit"):
        browser.open_for_edit(listing.listing_id, "\n".join(changes))
        info = browser.read_listing(listing.listing_id)
        if info and info["title"] == want_title and info["price"] == want_price:
            console.print("  [green]OfferUp now matches CCG.[/green]")
        else:
            console.print("  [yellow]OfferUp doesn't match CCG yet (it can take a minute to show).[/yellow]")
    return False


def _unknown(client, browser, items, listing, suggestion) -> None:
    console.print(f"\n[bold]OfferUp listing[/bold]: {listing.title or '(no title read)'}  ${listing.price}")
    console.print(f"  {ou.item_url(listing.listing_id)}")
    options = []
    if suggestion:
        console.print(f"  Looks like: {_label(suggestion)}")
        options.append("Link it to that item")
    options += ["Link it to another CCG item", "Archive it on OfferUp", "Personal item: ignore from now on", "Skip for now"]
    choice = choose("Not linked to any CCG item:", options)
    if choice == "Link it to that item":
        client.link(suggestion["id"], listing.listing_id)
        console.print("  [green]Linked.[/green]")
    elif choice.startswith("Link it to another"):
        wanted = input("  CCG number: ").strip()
        matches = [i for i in find_items(items, wanted) if not i.get("offerUpListingId")] if wanted else []
        if len(matches) == 1:
            client.link(matches[0]["id"], listing.listing_id)
            console.print(f"  [green]Linked to {_label(matches[0])}.[/green]")
        else:
            console.print("  No unlinked CCG item with that number; skipped.")
    elif choice.startswith("Archive"):
        result = browser.archive(listing.listing_id)
        console.print(f"  [green]{result.message}[/green]" if result.ok else f"  [red]{result.message}[/red]")
    elif choice.startswith("Personal"):
        client.ignore(listing.listing_id, listing.title or None)
        console.print("  Added to the ignore list.")


def run() -> None:
    client = CCGClient()
    console.print("[bold]Fetching CCG inventory...[/bold]")
    items = client.get_all_inventory()
    ignored = frozenset(client.ignored_ids())

    playwright = sync_playwright().start()
    browser = ou.OfferUpBrowser(playwright)
    try:
        console.print("[bold]Reading the shop's OfferUp profile...[/bold]")
        listings = browser.read_profile_listings(ou.settings()["user_id"])
        live_count = sum(1 for l in listings if l.state == "LISTED")
        console.print(f"  {live_count} live listing(s).")
        if not live_count and any(i.get("offerUpListingId") for i in items):
            console.print("[red]No live listings were read but CCG has linked items; stopping so nothing gets"
                          " unlinked by mistake.[/red]")
            return
        buckets = reconcile(items, listings, ignored)
        in_sync = 0
        for item, listing_id in buckets["gone"]:
            _gone(client, browser, item, listing_id)
        for item, listing in buckets["not_for_sale"]:
            _not_for_sale(client, browser, item, listing)
        for item, listing in buckets["live"]:
            in_sync += _check_live(client, browser, item, listing)
        for listing, suggestion in buckets["unknown"]:
            _unknown(client, browser, items, listing, suggestion)
    finally:
        browser.close()
        playwright.stop()

    console.print("\n[bold]Summary[/bold]")
    for name in ("gone", "not_for_sale", "unknown"):
        console.print(f"  {name.replace('_', ' ')}: {len(buckets[name])}")
    console.print(f"  live: {len(buckets['live'])} ({in_sync} already matching CCG)")


if __name__ == "__main__":
    run()
