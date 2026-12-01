import sys
from dataclasses import dataclass, field
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import cl_client as cl  # noqa: E402
from reconcile import reconcile  # noqa: E402


@dataclass
class P:
    post_id: str
    title: str
    status: str
    actions: set = field(default_factory=set)


def item(id_, title, cl_id=None, for_sale=True, sold=False, post_type="owner"):
    return {"id": id_, "saleTitle": title, "clListingId": cl_id, "clPostType": post_type if cl_id else None,
            "forSale": for_sale, "isSold": sold, "isActive": True}


def test_buckets():
    items = [
        item(1, "Fender Telecaster", "100"),             # live, for sale
        item(2, "Gibson Les Paul", "200"),               # expired
        item(3, "Boss DS-1", "300"),                     # missing from account
        item(4, "Marshall JCM800", "400", sold=True),    # live but sold
        item(5, "Ibanez Tube Screamer TS9"),             # unlinked, for sale
    ]
    posts = [
        P("100", "Fender Telecaster", "active"),
        P("200", "Gibson Les Paul", "expired"),
        P("400", "Marshall JCM800", "active"),
        P("500", "Ibanez Tube Screamer TS-9", "active"),  # unknown, suggests item 5
        P("600", "Lawnmower", "active"),                  # ignored
        P("700", "Old thing", "deleted"),                 # unlinked + not live: ignored
    ]
    b = reconcile(items, posts, frozenset({"600"}))
    assert [i["id"] for i, _ in b["live"]] == [1]
    assert [i["id"] for i, _ in b["expired"]] == [2]
    assert [(i["id"], p) for i, p in b["gone"]] == [(3, None)]
    assert [i["id"] for i, _ in b["not_for_sale"]] == [4]
    assert [(p.post_id, s["id"] if s else None) for p, s in b["unknown"]] == [("500", 5)]


def test_deleted_post_is_gone():
    b = reconcile([item(1, "X", "100")], [P("100", "X", "deleted")])
    assert len(b["gone"]) == 1


def test_cl_title_cuts_at_word():
    t = cl.cl_title("Fender American Professional II Stratocaster Electric Guitar Rosewood Fingerboard Olympic White w/ Case")
    assert len(t) <= cl.CL_MAX_TITLE and not t.endswith(" ")
    assert cl.cl_title("Short title") == "Short title"


def test_condition_and_price():
    assert cl.cl_condition("Used - Like New") == "20"
    assert cl.cl_condition("") == "40"
    assert cl.cl_price({"salePrice": 499.5}) == 500


def test_description():
    d = cl.cl_description({"saleDescription": "Great amp.", "serialNumber": "123", "yearRange": "unknown", "finish": "Black"})
    assert d == "Great amp.\n\nSerial #: 123\nFinish: Black"


def test_detail_cut_to_32():
    m = cl.cl_detail("Les Paul Custom Figured Blue Widow Custom Shop Edition")
    assert len(m) <= 32 and m == "Les Paul Custom Figured Blue"
    assert cl.cl_detail("Telecaster") == "Telecaster"
    assert len(cl.cl_detail("x" * 40)) == 32
