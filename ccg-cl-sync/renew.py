"""Renew OWNER posts, one at a time. Dealer posts are never touched.

For every CCG item linked to a Craigslist post with post type "owner":
  - still live and Craigslist offers "renew" (48h+ since posting / last renew) -> renews it
    (moves it back to the top; same post id).
  - expired -> reposts it for free. Craigslist gives the repost a NEW post id, so the CCG link
    and posted date are updated. If Craigslist asks for payment, it stops and doesn't pay.
Expired DEALER posts are listed at the end so you can repost them by hand ($5 each).

    ./venv/bin/python renew.py
    ./venv/bin/python renew.py --ask     # confirm each one before acting
"""
from __future__ import annotations

import argparse

from playwright.sync_api import sync_playwright

import cl_client as cl
from ccg_client import CCGClient
from reconcile import is_for_sale, item_title
from ui import ccg_number, choose, console


def run(ask: bool = False) -> None:
    client = CCGClient()
    items = [i for i in client.get_all_inventory() if i.get("clListingId")]
    owner_items = [i for i in items if i.get("clPostType") == "owner" and is_for_sale(i)]
    dealer_items = {str(i["clListingId"]): i for i in items if i.get("clPostType") == "dealer"}
    console.print(f"{len(owner_items)} for-sale item(s) linked to owner posts.")

    renewed = reposted = failed = 0
    expired_dealer = []
    playwright = sync_playwright().start()
    browser, context = cl.open_browser(playwright)
    try:
        postings = {p.post_id: p for p in cl.read_account_postings(context)}
        for post_id, posting in postings.items():
            if posting.status == "expired" and post_id in dealer_items:
                expired_dealer.append(dealer_items[post_id])

        for item in owner_items:
            post_id = str(item["clListingId"])
            posting = postings.get(post_id)
            label = f"CCG-{ccg_number(item)}  {item_title(item)}"
            if posting is None:
                console.print(f"  [yellow]{label}: post {post_id} isn't on the account (run approve.py).[/yellow]")
                continue
            if posting.status == "active" and "renew" in posting.actions:
                action = "renew"
            elif posting.status == "expired":
                action = "repost"
            else:
                continue  # live but not renewable yet, or deleted/flagged (approve.py's job)

            console.print(f"\n[bold]{label}[/bold]  post {post_id} ({posting.status}) -> {action}")
            if ask and choose(f"{action.capitalize()} it?", ["Yes", "Skip"]) == "Skip":
                continue
            if action == "renew":
                result = cl.manage_action(context, post_id, "renew")
                if result.ok:
                    renewed += 1
                    console.print("  [green]Renewed.[/green]")
                else:
                    failed += 1
                    console.print(f"  [red]{result.message}[/red]")
            else:
                result = cl.repost_free(context, post_id)
                if not result.ok:
                    failed += 1
                    console.print(f"  [red]{result.message}[/red]")
                    continue
                try:
                    client.relink(item["id"], result.post_id, "owner")
                    reposted += 1
                    console.print(f"  [green]Reposted as {result.post_id}; CCG link updated.[/green]")
                except Exception as error:
                    failed += 1
                    console.print(f"  [red]Reposted as {result.post_id} but updating CCG failed: {error}. Set CL Listing ID = {result.post_id} by hand.[/red]")
    finally:
        browser.close()
        playwright.stop()

    console.print("\n[bold]Summary[/bold]")
    console.print(f"  Renewed: {renewed}   Reposted (free): {reposted}   Failed: {failed}")
    if expired_dealer:
        console.print(f"\n[bold]Expired dealer posts — repost by hand ($5 each):[/bold]")
        for item in expired_dealer:
            console.print(f"  CCG-{ccg_number(item)}  {item_title(item)}  (post {item['clListingId']})")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--ask", action="store_true", help="Confirm each renew / repost.")
    run(ask=parser.parse_args().ask)
