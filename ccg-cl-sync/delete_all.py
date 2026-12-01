"""Hard reset: delete EVERY live post on the Craigslist account, then clear all CL links in CCG.

Irreversible on Craigslist (paid dealer posts are not refunded). Shows a preview and requires
typing DELETE ALL. CCG links and NO answers are cleared only after every live post was deleted.

    ./venv/bin/python delete_all.py
    ./venv/bin/python delete_all.py --limit 1    # test: delete one post, leave CCG alone
"""
from __future__ import annotations

import argparse

from playwright.sync_api import sync_playwright

import cl_client as cl
from ccg_client import CCGClient
from ui import console


def run(limit: int | None = None) -> None:
    client = CCGClient()
    playwright = sync_playwright().start()
    browser, context = cl.open_browser(playwright)
    try:
        live = [p for p in cl.read_account_postings(context) if p.is_live]
        console.print(f"[bold]{len(live)} live post(s) on the account:[/bold]")
        for p in live:
            console.print(f"  {p.post_id}  {p.title}")
        if not live:
            return
        if input("\nType DELETE ALL to delete them: ").strip() != "DELETE ALL":
            console.print("Cancelled.")
            return
        deleted = 0
        for p in live[:limit] if limit else live:
            result = cl.manage_action(context, p.post_id, "delete")
            if result.ok:
                deleted += 1
                console.print(f"  [green]Deleted {p.post_id}[/green]")
            else:
                console.print(f"  [red]{p.post_id}: {result.message}[/red]")
    finally:
        browser.close()
        playwright.stop()

    if limit or deleted < len(live):
        console.print(f"\nDeleted {deleted}. CCG left unchanged (test run or not everything was deleted).")
        return
    items = client.get_all_inventory()
    for item in items:
        if item.get("clListingId"):
            client.unlink(item["id"])
        if item.get("clSyncState") == "excluded":
            client.include(item["id"])
    console.print(f"\nDeleted {deleted} post(s); cleared every CL link and NO answer in CCG.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--limit", type=int, help="Delete only this many (test); CCG is not touched.")
    run(limit=parser.parse_args().limit)
