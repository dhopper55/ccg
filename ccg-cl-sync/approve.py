"""Reconcile CCG against your Craigslist account, one discrepancy at a time.

Reads every posting on the account page plus CCG's inventory, then walks you through:

- Gone from Craigslist (deleted / flagged / missing) -> sold on CL / clear link / leave
- Expired (dealer posts; owner posts are renew.py's job) -> clear link / leave
- Live on CL but the item is sold or not for sale -> delete the post + clear link / leave
- Live and for sale, but the CL title or price differs from CCG -> edit the post / leave
- Live post nobody links to -> link to the suggested item / delete on CL / ignore (personal) / skip

Nothing changes without your pick.

    ./venv/bin/python approve.py
"""
from __future__ import annotations

from playwright.sync_api import sync_playwright

import cl_client as cl
from ccg_client import CCGClient
from reconcile import item_title, reconcile
from ui import ccg_number, choose, console


def _label(item: dict) -> str:
    return f"CCG-{ccg_number(item)}  {item_title(item)}"


def _gone(client, context, item, posting) -> None:
    state = posting.status if posting else "not on your account"
    console.print(f"\n[bold]{_label(item)}[/bold]\n  CL post {item['clListingId']}: {state}")
    choice = choose("What happened?", ["Sold on Craigslist (mark sold in CCG)", "Removed — clear the link", "Leave as is"])
    if choice.startswith("Sold"):
        result = client.mark_sold(item["id"])
        console.print("  [green]Marked sold.[/green]" + (f" [yellow]GX: {result['gxWarning']}[/yellow]" if result.get("gxWarning") else ""))
        if item.get("fbListingId"):
            console.print("  [yellow]It's still linked on FBM — mark it sold on Facebook.[/yellow]")
    elif choice.startswith("Removed"):
        client.unlink(item["id"])
        console.print("  Link cleared.")


def _expired(client, context, item, posting) -> None:
    kind = item.get("clPostType") or "unknown type"
    console.print(f"\n[bold]{_label(item)}[/bold]\n  CL post {posting.post_id} ({kind}) has expired.")
    if kind == "owner":
        console.print("  (renew.py reposts expired owner posts for free.)")
    choice = choose("Expired post:", ["Leave linked (repost by hand / renew.py)", "Clear the link"])
    if choice.startswith("Clear"):
        client.unlink(item["id"])
        console.print("  Link cleared — the item will show up in add_all.py again.")


def _not_for_sale(client, context, item, posting) -> None:
    why = "sold" if item.get("isSold") else "not for sale"
    console.print(f"\n[bold]{_label(item)}[/bold]\n  Item is {why} in CCG but CL post {posting.post_id} is still live.")
    choice = choose("Craigslist post:", ["Delete it on Craigslist + clear the link", "Leave it"])
    if choice.startswith("Delete"):
        result = cl.manage_action(context, posting.post_id, "delete")
        if result.ok:
            client.unlink(item["id"])
            console.print("  [green]Deleted on Craigslist, link cleared.[/green]")
        else:
            console.print(f"  [red]{result.message}[/red]")


def _check_live(client, context, item, posting) -> bool:
    """Returns True if the post matched CCG (in sync)."""
    record = client.get_item(item["id"])
    want_title, want_price = cl.cl_title(cl.item_title(record)), cl.cl_price(record)
    live = cl.read_live_post(posting.post_id, item.get("clPostType"))
    if live is None:
        console.print(f"  [yellow]{_label(item)}: couldn't read live post {posting.post_id}; skipped the title/price check.[/yellow]")
        return False
    if live["title"] == want_title and live["price"] == want_price:
        return True
    console.print(f"\n[bold]{_label(item)}[/bold]  (CL post {posting.post_id})")
    if live["title"] != want_title:
        console.print(f"  CL title:  {live['title']}\n  CCG title: [green]{want_title}[/green]")
    if live["price"] != want_price:
        console.print(f"  CL price:  ${live['price']}\n  CCG price: [green]${want_price}[/green]")
    if choose("Update the Craigslist post?", ["Edit it to match CCG", "Leave it"]).startswith("Edit"):
        result = cl.edit_posting(context, posting.post_id, title=want_title, price=want_price, body=cl.cl_description(record))
        console.print("  [green]Post updated.[/green]" if result.ok else f"  [red]{result.message}[/red]")
    return False


def _unknown(client, context, posting, suggestion) -> None:
    console.print(f"\n[bold]Craigslist post {posting.post_id}[/bold]: {posting.title or '(no title read)'}")
    console.print(f"  {cl.post_url(posting.post_id)}")
    options = []
    if suggestion:
        console.print(f"  Looks like: {_label(suggestion)}")
        options.append("Link it to that item")
    options += ["Delete it on Craigslist", "Personal item — ignore from now on", "Skip for now"]
    choice = choose("Not linked to any CCG item:", options)
    if choice.startswith("Link"):
        kind = choose("Was it posted by owner or by dealer?", ["owner", "dealer"])
        client.link(suggestion["id"], posting.post_id, kind)
        console.print("  [green]Linked.[/green]")
    elif choice.startswith("Delete"):
        result = cl.manage_action(context, posting.post_id, "delete")
        console.print("  [green]Deleted.[/green]" if result.ok else f"  [red]{result.message}[/red]")
    elif choice.startswith("Personal"):
        client.ignore(posting.post_id, posting.title or None)
        console.print("  Added to the ignore list.")


def run() -> None:
    client = CCGClient()
    console.print("[bold]Fetching CCG inventory...[/bold]")
    items = client.get_all_inventory()
    ignored = frozenset(client.ignored_ids())

    playwright = sync_playwright().start()
    browser, context = cl.open_browser(playwright)
    try:
        console.print("[bold]Reading your Craigslist postings...[/bold]")
        postings = cl.read_account_postings(context)
        console.print(f"  {len(postings)} posting(s) on the account.")
        if not postings and any(i.get("clListingId") for i in items):
            console.print("[red]No postings were read but CCG has linked items — stopping so nothing gets unlinked by mistake.[/red]")
            return
        buckets = reconcile(items, postings, ignored)
        in_sync = 0
        for item, posting in buckets["gone"]:
            _gone(client, context, item, posting)
        for item, posting in buckets["expired"]:
            _expired(client, context, item, posting)
        for item, posting in buckets["not_for_sale"]:
            _not_for_sale(client, context, item, posting)
        for item, posting in buckets["live"]:
            in_sync += _check_live(client, context, item, posting)
        for posting, suggestion in buckets["unknown"]:
            _unknown(client, context, posting, suggestion)
    finally:
        browser.close()
        playwright.stop()

    console.print("\n[bold]Summary[/bold]")
    for name in ("gone", "expired", "not_for_sale", "unknown"):
        console.print(f"  {name.replace('_', ' ')}: {len(buckets[name])}")
    console.print(f"  live: {len(buckets['live'])} ({in_sync} already matching CCG)")


if __name__ == "__main__":
    run()
