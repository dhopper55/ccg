import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from PIL import Image  # noqa: E402

import multi  # noqa: E402


class FakeClient:
    base_url = "https://www.coalcreekguitars.com"


def test_money():
    assert multi.money(1245) == "$1,245"
    assert multi.money("399.00") == "$399"
    assert multi.money(19.99) == "$19.99"


def test_public_url():
    item = {"saleUrl": "martin-d-10e", "categoryName": "Cases & Bags"}
    assert multi.public_url(FakeClient(), item) == "https://www.coalcreekguitars.com/guitars-and-gear-for-sale/cases-and-bags/martin-d-10e"
    assert multi.public_url(FakeClient(), {"saleUrl": "", "categoryName": "Guitar"}) is None


def test_body_blocks():
    entries = [
        {"item": {"saleTitle": "Martin GPC-15ME", "salePrice": 1245}, "url": "https://x/a"},
        {"item": {"saleTitle": "Fender PM-3C", "salePrice": 399}, "url": "https://x/b"},
    ]
    body = multi.build_body(entries)
    assert "<b>1. Martin GPC-15ME - $1,245</b>\nhttps://x/a\n\n<b>2. Fender PM-3C - $399</b>\nhttps://x/b" in body
    assert "{items}" not in body and "trade-ins (depending on the item)" in body


def test_collage_grid(tmp_path, monkeypatch):
    monkeypatch.setattr(multi, "HERO_PREVIEW", tmp_path / "hero.jpg")
    paths = []
    for i, color in enumerate(["red", "green", "blue", "white", "black", "yellow"]):
        p = tmp_path / f"{i}.jpg"
        Image.new("RGB", (900 if i % 2 else 600, 600), color).save(p)
        paths.append(str(p))
    with Image.open(multi.build_collage(paths)) as img:
        assert img.size == (3 * multi.TILE + 4 * multi.GUTTER, 2 * multi.TILE + 3 * multi.GUTTER)
    with Image.open(multi.build_collage(paths[:2])) as img:
        assert img.size == (2 * multi.TILE + 3 * multi.GUTTER, multi.TILE + 2 * multi.GUTTER)


def test_label_text_and_box():
    assert multi.label_text({"brand": "Martin", "model": "GPC-15ME", "salePrice": 1245}) == "Martin GPC-15ME $1,245"
    assert multi.label_text({"brand": "Fender", "model": "Fender Telecoustic", "salePrice": 349}) == "Fender Telecoustic $349"
    assert multi.label_text({"saleTitle": "Boss DS-1 Distortion", "salePrice": 40}) == "Boss DS-1 Distortion $40"
    img = multi.draw_label(Image.new("RGB", (1000, 800), "white"), "Martin GPC-15ME $1,245")
    assert img.getpixel((500, 799)) == (0, 0, 0)       # box at bottom center
    assert img.getpixel((5, 799)) == (255, 255, 255)    # not full width
