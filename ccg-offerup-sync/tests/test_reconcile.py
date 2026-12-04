import sys
from dataclasses import dataclass
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import ou_client as ou  # noqa: E402
from reconcile import reconcile  # noqa: E402


@dataclass
class L:
    listing_id: str
    title: str
    price: int | None = 100
    state: str = "LISTED"


def item(id_, title, ou_id=None, for_sale=True, sold=False):
    return {"id": id_, "saleTitle": title, "offerUpListingId": ou_id, "forSale": for_sale, "isSold": sold, "isActive": True}


def test_buckets():
    items = [
        item(1, "Fender Telecaster", "aaa"),            # live, for sale
        item(2, "Boss DS-1", "bbb"),                    # not on the profile any more
        item(3, "Marshall JCM800", "ccc", sold=True),   # live but sold in CCG
        item(4, "Ibanez Tube Screamer TS9"),            # unlinked, for sale
    ]
    listings = [
        L("AAA", "Fender Telecaster"),                  # ids compare case-insensitively
        L("ccc", "Marshall JCM800"),
        L("ddd", "Ibanez Tube Screamer TS-9"),          # unknown, suggests item 4
        L("eee", "Lawnmower"),                          # ignored
        L("fff", "Old thing", state="SOLD"),            # not live: neither unknown nor linked
    ]
    b = reconcile(items, listings, frozenset({"eee"}))
    assert [i["id"] for i, _ in b["live"]] == [1]
    assert [(i["id"], lid) for i, lid in b["gone"]] == [(2, "bbb")]
    assert [i["id"] for i, _ in b["not_for_sale"]] == [3]
    assert [(l.listing_id, s["id"] if s else None) for l, s in b["unknown"]] == [("ddd", 4)]


def test_linked_listing_not_live_is_gone():
    b = reconcile([item(1, "X", "aaa")], [L("aaa", "X", state="SOLD")])
    assert [lid for _, lid in b["gone"]] == ["aaa"]


def test_unknown_without_a_match():
    b = reconcile([], [L("aaa", "Something unrelated")])
    assert [(l.listing_id, s) for l, s in b["unknown"]] == [("aaa", None)]


def test_condition_and_price():
    assert ou.ou_condition("New") == "New"
    assert ou.ou_condition("Used - Like New") == "Used"
    assert ou.ou_condition("") == "Used"
    assert ou.ou_price({"salePrice": 499.6}) == 500
    assert ou.ou_price({"salePrice": "135.00"}) == 135


def test_category():
    assert ou.ou_category({"categoryPath": "Guitar"}) == "Guitars & Basses"
    assert ou.ou_category({"categoryPath": "Bass"}) == "Guitars & Basses"
    assert ou.ou_category({"categoryPath": "Effects Pedals"}) == "Synthesizers & Effects"
    assert ou.ou_category({"categoryPath": "Cases & Bags"}) == "Tuning & Accessories"
    assert ou.ou_category({"categoryPath": "Strings"}) == "Tuning & Accessories"
    assert ou.ou_category({"categoryPath": "Amplification"}) == ou.OTHER_CATEGORY
    assert ou.ou_category({"categoryPath": "Keyboards & Synthesizers"}) == "Pianos & Keyboards"
    assert ou.ou_category({"categoryPath": "Percussion"}) == "Drums & Percussion"
    assert ou.ou_category({"categoryPath": "Packages"}) == ou.OTHER_CATEGORY
    assert ou.ou_category({}) == ou.OTHER_CATEGORY


def test_parse_listing_id():
    uuid = "d9e1d450-8590-3099-9543-67934d78aece"
    assert ou.parse_listing_id(uuid.upper()) == uuid
    assert ou.parse_listing_id(f"https://offerup.com/item/detail/{uuid}") == uuid
    assert ou.parse_listing_id(f"https://offerup.com/item/detail/{uuid}?ref=x") == uuid
    assert ou.parse_listing_id("1870743967") == "1870743967"
    assert ou.parse_listing_id("hello") is None


def test_description():
    d = ou.ou_description({"saleDescription": "Great amp.", "serialNumber": "123", "yearRange": "unknown", "finish": "Black"})
    assert d == "Great amp.\n\nSerial #: 123\nFinish: Black"
