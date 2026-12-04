"""Pure CCG <-> OfferUp reconciliation (no I/O) for approve.py.

Inputs: CCG list rows (with offerUpListingId / forSale / isSold / isActive), the live listings
on the shop's public OfferUp profile (ou_client.OuListing-like: listing_id, title, price,
state), and the ignore list.

Buckets:
- gone:          item linked, but its listing isn't live on the profile any more (sold,
                 archived or removed on OfferUp). approve.py reads the listing to say which.
                 -> sold on OfferUp / clear link / leave
- not_for_sale:  item linked, listing live, but the item is sold / not for sale / inactive.
                 -> mark sold on OfferUp / archive it / leave
- live:          item linked, listing live, item for sale. approve.py compares title/price.
- unknown:       a live listing nobody links to and not on the ignore list; `suggestion` is a
                 title-similar unlinked for-sale item, if any. -> link / archive / ignore / skip
"""
from __future__ import annotations

import difflib

FUZZY_MATCH_THRESHOLD = 0.6
LIVE_STATE = "LISTED"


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


def reconcile(items: list[dict], listings: list, ignored_ids: frozenset = frozenset()) -> dict:
    live = {l.listing_id.lower(): l for l in listings if (l.state or LIVE_STATE).upper() == LIVE_STATE}
    linked = {str(i["offerUpListingId"]).lower(): i for i in items if i.get("offerUpListingId")}
    ignored = {i.lower() for i in ignored_ids}
    buckets: dict = {"gone": [], "not_for_sale": [], "live": [], "unknown": []}

    for listing_id, item in linked.items():
        listing = live.get(listing_id)
        if listing is None:
            buckets["gone"].append((item, listing_id))
        else:
            buckets["live" if is_for_sale(item) else "not_for_sale"].append((item, listing))

    unlinked_for_sale = [i for i in items if is_for_sale(i) and not i.get("offerUpListingId")]
    for listing_id, listing in live.items():
        if listing_id in linked or listing_id in ignored:
            continue
        buckets["unknown"].append((listing, fuzzy_match(listing.title, unlinked_for_sale)))
    return buckets
