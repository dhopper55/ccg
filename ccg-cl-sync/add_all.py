"""List CCG items on Craigslist, one at a time.

Walks every for-sale CCG item with no CL listing id that you haven't answered NO to. For each:

  1. Shows the item (title, price, CCG number, admin link).
  2. Owner / Dealer ($5) / NO / Quit.
     - NO  -> cl_sync_state = "excluded" in CCG; never asked again (undo: --undo-no).
     - Owner or Dealer -> posts it in Denver > for sale > musical instruments (by owner / by
       dealer): CCG title (cut to 70 chars), price, condition, make, model, ZIP + Englewood,
       description = sale description + Serial/Year/Finish lines (no footer), up to 24 public
       photos, CL mail relay + phone with calls and texts. Dealer posts are paid with the card
       saved on the Craigslist account.
  3. Reads the new post id and links it in CCG (cl-link, with the post type).

Ctrl-C any time; the next run picks up where you left off.

    ./venv/bin/python add_all.py
    ./venv/bin/python add_all.py --ccg-id 123456     # just this one item
    ./venv/bin/python add_all.py --dry-run           # fill everything, stop at the preview
    ./venv/bin/python add_all.py --undo-no 123456    # forget a NO
"""
from __future__ import annotations

import argparse

from playwright.sync_api import sync_playwright

import cl_client as cl
from ccg_client import CCGClient
from reconcile import is_for_sale
from ui import ccg_number, choose, console, find_items


def _post_item(client: CCGClient, item_id, post_type: str, dry_run: bool) -> bool:
    record = client.get_item(item_id)
    title = cl.cl_title(cl.item_title(record))
    image_urls = client.public_image_urls(record)
    console.print(f"  Downloading {min(len(image_urls), cl.CL_MAX_PHOTOS)} photo(s)...")
    image_paths = cl.download_images(image_urls)
    console.print(f"  {len(image_paths)} photo(s). Title on CL: {title}")

    # Browser only around the post (Playwright's sync loop + input() prompts don't mix well
    # for long — same pattern as ccg-fbm-sync).
    console.print("  Opening Craigslist...")
    playwright = sync_playwright().start()
    browser, context = cl.open_browser(playwright)
    try:
        result = cl.create_posting(
            context,
            post_type=post_type,
            title=title,
            price=cl.cl_price(record),
            body=cl.cl_description(record),
            make=(record.get("brand") or "").strip(),
            model=(record.get("model") or "").strip(),
            condition=cl.cl_condition(record.get("condition") or ""),
            image_paths=image_paths,
            dry_run=dry_run,
        )
    finally:
        browser.close()
        playwright.stop()

    if dry_run:
        return False
    if not result.ok:
        console.print(f"  [red]Not posted: {result.message}[/red]")
        return False
    post_id = result.post_id
    if not post_id:
        console.print(f"  [yellow]{result.message}[/yellow]")
        console.print("  Find the post on your Craigslist account page; its 'post id' is at the bottom of the post.")
        post_id = cl.ask_post_id("  Paste the post id or any link to the post (or Enter to skip): ")
        if not post_id:
            console.print("  [red]Not linked in CCG — set CL Listing ID on the item by hand, or the next run will offer it again.[/red]")
            return False
    try:
        client.link(item_id, post_id, post_type)
    except Exception as error:
        console.print(
            f"  [red]Posted on CL (id {post_id}) but linking it in CCG failed: {error}[/red]\n"
            f"  Set CL Listing ID = {post_id} on the item by hand."
        )
        return False
    console.print(f"  [green]Posted on Craigslist ({post_type}, id {post_id}) and linked.[/green]")
    return True


def run(only_id: str | None = None, dry_run: bool = False) -> None:
    client = CCGClient()
    console.print("[bold]Fetching CCG inventory...[/bold]")
    items = client.get_all_inventory()
    candidates = [i for i in items if is_for_sale(i) and not i.get("clListingId") and i.get("clSyncState") != "excluded"]
    said_no = sum(1 for i in items if is_for_sale(i) and i.get("clSyncState") == "excluded")
    console.print(f"  {len(candidates)} for-sale item(s) still to decide ({said_no} already answered NO).")
    if only_id:
        candidates = find_items(candidates, only_id)
        if not candidates:
            console.print(f"No undecided for-sale item matches {only_id}.")
            return

    posted = owner = dealer = no = 0
    for n, item in enumerate(candidates, 1):
        item_id = item["id"]
        console.rule(f"[{n}/{len(candidates)}]  CCG-{ccg_number(item)}")
        console.print(f"[bold]{cl.item_title(item)}[/bold]")
        on_fb = "yes" if item.get("fbListingId") else "no"
        console.print(f"  Price ${float(item.get('salePrice') or 0):.2f}  |  FBM: {on_fb}")
        console.print(f"  {client.admin_url(item_id)}")

        choice = choose("List on Craigslist?", ["By owner (free)", "By dealer ($5)", "NO (don't ask again)", "Quit"])
        if choice == "Quit":
            break
        if choice.startswith("NO"):
            try:
                client.exclude(item_id)
                no += 1
                console.print("  Remembered — won't ask again.")
            except Exception as error:
                console.print(f"  [red]Couldn't save the NO ({error}) — it'll come up again next run.[/red]")
            continue
        post_type = "owner" if choice.startswith("By owner") else "dealer"
        try:
            ok = _post_item(client, item_id, post_type, dry_run)
        except Exception as error:  # e.g. the connection dropped — report it, keep going
            console.print(
                f"  [red]Stopped on this item: {error.__class__.__name__}: {str(error)[:200]}[/red]\n"
                "  If it got as far as Craigslist, check your account before retrying."
            )
            ok = False
        if ok:
            posted += 1
            owner += post_type == "owner"
            dealer += post_type == "dealer"

    console.print("\n[bold]This session[/bold]")
    console.print(f"  Posted on Craigslist: {posted} ({owner} owner, {dealer} dealer = ${dealer * 5} in fees)")
    console.print(f"  Answered NO:          {no}")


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
    parser.add_argument("--dry-run", action="store_true", help="Fill everything but stop at the preview; nothing is published or linked.")
    parser.add_argument("--undo-no", help="Forget a NO for this item so it's offered again.")
    args = parser.parse_args()
    if args.undo_no:
        undo_no(args.undo_no)
    else:
        run(only_id=args.ccg_id, dry_run=args.dry_run)
