"""Pure CCG <-> Craigslist reconciliation (no I/O) for approve.py.

Inputs: CCG list rows (with clListingId / clPostType / forSale / isSold / isActive), the
account's postings (cl_client.ClPosting-like: post_id, title, status), and the ignore list.

Buckets:
- gone:          item linked, but its post isn't on the account anymore, or is deleted /
                 flagged / removed. -> sold on CL / clear link / leave
- expired:       item linked, post expired. Owner posts are renew.py's job; this bucket is the
                 dealer ones (and owner ones renew.py couldn't do). -> clear link / leave
- not_for_sale:  item linked, post live, but the item is sold / not for sale / inactive.
                 -> delete the post + clear link / leave
- live:          item linked, post live, item for sale. approve.py compares title/price.
- unknown:       a live post nobody links to and not on the ignore list; `suggestion` is a
                 title-similar unlinked for-sale item, if any. -> link / delete / ignore / skip
"""
from __future__ import annotations

import difflib

FUZZY_MATCH_THRESHOLD = 0.6
GONE_STATUSES = {"deleted", "flagged", "removed"}


def item_title(item: dict) -> str:
    return (item.get("saleTitle") or item.get("title") or "").strip()


def is_for_sale(item: dict) -> bool:
    return bool(item.get("forSale")) and not item.get("isSold") and item.get("isActive", True) is not False


def fuzzy_match(title: str, candidates: list[dict], threshold: float = FUZZY_MATCH_THRESHOLD) -> dict | None:
    best, best_ratio = None, 0.0
    for item in candidates:
        ratio = difflib.SequenceMatcher(None, (title or "").lower(), item_title(item).lower()).ratio()
        if ratio > best_ratio:
            best, best_ratio = item, ratio
    return best if best is not None and best_ratio >= threshold else None


def reconcile(items: list[dict], postings: list, ignored_ids: frozenset = frozenset()) -> dict:
    by_post_id = {p.post_id: p for p in postings}
    linked = {str(i["clListingId"]): i for i in items if i.get("clListingId")}
    buckets: dict = {"gone": [], "expired": [], "not_for_sale": [], "live": [], "unknown": []}

    for post_id, item in linked.items():
        posting = by_post_id.get(post_id)
        if posting is None or posting.status in GONE_STATUSES:
            buckets["gone"].append((item, posting))
        elif posting.status == "expired":
            buckets["expired"].append((item, posting))
        elif posting.status == "active":
            buckets["live" if is_for_sale(item) else "not_for_sale"].append((item, posting))
        # pending / draft / unknown: leave alone this run

    unlinked_for_sale = [i for i in items if is_for_sale(i) and not i.get("clListingId")]
    for posting in postings:
        if posting.status != "active" or posting.post_id in linked or posting.post_id in ignored_ids:
            continue
        buckets["unknown"].append((posting, fuzzy_match(posting.title, unlinked_for_sale)))
    return buckets
