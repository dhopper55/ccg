"""One Craigslist post that features several CCG items (2–23), built from the items marked in CCG.

    ./venv/bin/python multi.py
    ./venv/bin/python multi.py --hero 891134,387147,123456,234567,345678,456789

Before anything starts it asks (or takes from --hero) the 6 CCG numbers to show first, then the
post title. Then:

  1. Items: every MARKED, for-sale item with a public page and a photo. Items already linked to
     their own Craigslist post are left out (and listed). The 6 hero items come first in the
     order given; the rest follow in random order.
  2. Photos (24 max): a plain 3x2 collage of the hero items' first photos, then each item's first
     public photo in the same order as the list. The collage is also saved here as
     last_multi_hero.jpg so you can look at it.
  3. Description: multi_post.txt with {items} replaced by, per item,
         <b>Sale title - $price</b>
         public page link
     and a blank line between items. Edit multi_post.txt to change the rest of the text.
  4. Craigslist: Denver > musical instruments - by dealer, price box 1234, shop phone. The tool
     stops at the preview — YOU publish and pay in the browser, then press Enter.
  5. Reads the new post id and links it (as dealer) to every item in the post.
"""
from __future__ import annotations

import argparse
import random
import re
import tempfile
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont, ImageOps
from playwright.sync_api import sync_playwright

import cl_client as cl
from ccg_client import CCGClient
from reconcile import is_for_sale, item_title
from ui import ccg_number, choose, console

HERE = Path(__file__).parent
TEMPLATE_FILE = HERE / "multi_post.txt"
HERO_PREVIEW = HERE / "last_multi_hero.jpg"
HERO_COUNT = 6
MAX_ITEMS = cl.CL_MAX_PHOTOS - 1  # one photo slot goes to the collage
MULTI_PRICE = 1234                # Craigslist's price box only takes a number
TILE = 680
GUTTER = 8
# Label on each photo: small black box, white "Brand Model $price", bottom center.
LABEL_FONTS = [
    "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
    "/System/Library/Fonts/Helvetica.ttc",
    "C:/Windows/Fonts/arialbd.ttf",
]
LABEL_TEXT_RATIO = 0.035   # text height as a share of the photo's height
LABEL_MAX_WIDTH = 0.9      # the box never gets wider than this share of the photo


def public_url(client: CCGClient, item: dict) -> str | None:
    """Same rule as the site's own pages (workers/.../shop/db.ts: slugifyShopCategory)."""
    slug = (item.get("saleUrl") or "").strip()
    category = (item.get("categoryName") or "").lower().replace("&", " and ")
    category = re.sub(r"^-+|-+$", "", re.sub(r"[^a-z0-9]+", "-", category))
    if not slug or not category or not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", slug):
        return None
    return f"{client.base_url}/guitars-and-gear-for-sale/{category}/{slug}"


def money(value) -> str:
    amount = float(value or 0)
    return f"${amount:,.0f}" if amount == int(amount) else f"${amount:,.2f}"


def label_text(item: dict) -> str:
    """"Brand Model $price" from the item's Brand / Model fields (model kept short); falls back
    to the start of the title when either is missing."""
    brand = " ".join((item.get("brand") or "").split())
    model = " ".join((item.get("model") or "").split())
    if model.lower().startswith(brand.lower() + " "):
        model = model[len(brand) + 1:]
    name = f"{brand} {cl._shorten(model, 24)}".strip() if brand and model else cl._shorten(item_title(item), 32)
    return f"{name} {money(item.get('salePrice'))}"


def _font(size: int):
    for path in LABEL_FONTS:
        try:
            return ImageFont.truetype(path, size)
        except OSError:
            continue
    return ImageFont.load_default(size=size)


def draw_label(img: Image.Image, text: str) -> Image.Image:
    """Small black box with white text at the bottom center; shrinks the text to fit."""
    img = img.convert("RGB")
    draw = ImageDraw.Draw(img)
    size = max(14, round(img.height * LABEL_TEXT_RATIO))
    while True:
        font = _font(size)
        left, top, right, bottom = draw.textbbox((0, 0), text, font=font)
        pad_x, pad_y = round(size * 0.6), round(size * 0.35)
        box_w, box_h = right - left + 2 * pad_x, bottom - top + 2 * pad_y
        if box_w <= img.width * LABEL_MAX_WIDTH or size <= 10:
            break
        size -= 2
    x0 = (img.width - box_w) // 2
    y0 = img.height - box_h
    draw.rectangle([x0, y0, x0 + box_w, img.height], fill="black")
    draw.text((x0 + pad_x - left, y0 + pad_y - top), text, font=font, fill="white")
    return img


def build_body(entries: list[dict]) -> str:
    template = TEMPLATE_FILE.read_text(encoding="utf-8")
    # Numbered to match the "1. ..." labels on the photos.
    blocks = [
        f"<b>{n}. {item_title(e['item'])} - {money(e['item'].get('salePrice'))}</b>\n{e['url']}"
        for n, e in enumerate(entries, 1)
    ]
    return template.replace("{items}", "\n\n".join(blocks)).strip()


def build_collage(photo_paths: list[str]) -> str:
    """Plain photo grid, no labels (David 2026-12-02): 3 across (fewer if fewer photos), square
    center-cropped tiles, white gutters. Built from the UNlabeled photos. Saved as a JPEG for
    upload and copied to last_multi_hero.jpg."""
    n = len(photo_paths)
    cols = min(3, n)
    rows = (n + cols - 1) // cols
    canvas = Image.new("RGB", (cols * TILE + (cols + 1) * GUTTER, rows * TILE + (rows + 1) * GUTTER), "white")
    for index, path in enumerate(photo_paths):
        with Image.open(path) as img:
            tile = ImageOps.fit(img.convert("RGB"), (TILE, TILE), Image.LANCZOS)
        row, col = divmod(index, cols)
        canvas.paste(tile, (GUTTER + col * (TILE + GUTTER), GUTTER + row * (TILE + GUTTER)))
    out = str(Path(tempfile.mkdtemp(prefix="cl_multi_")) / "photo_00_hero.jpg")
    canvas.save(out, "JPEG", quality=90)
    canvas.save(HERO_PREVIEW, "JPEG", quality=90)
    return out


def collect(client: CCGClient) -> tuple[list[dict], list[str]]:
    """Marked items that can go in the post, plus reasons for the ones left out."""
    entries, left_out = [], []
    for item in client.get_all_inventory():
        if not item.get("isMarked"):
            continue
        label = f"CCG-{ccg_number(item)} {item_title(item)}"
        if not is_for_sale(item):
            left_out.append(f"{label} — not for sale")
        elif item.get("clListingId"):
            left_out.append(f"{label} — already on Craigslist (post {item['clListingId']})")
        elif not (url := public_url(client, item)):
            left_out.append(f"{label} — no public page on the site")
        else:
            entries.append({"item": item, "url": url})
    return entries, left_out


def ask_hero(entries: list[dict], given: str | None) -> list[dict] | None:
    need = min(HERO_COUNT, len(entries))
    by_number = {ccg_number(e["item"]): e for e in entries}
    raw = given
    while True:
        if raw is None:
            raw = input(f"\nCCG numbers to show first ({need}, comma-separated, in order): ")
        wanted = [w.strip().upper().removeprefix("CCG-") for w in raw.split(",") if w.strip()]
        missing = [w for w in wanted if w not in by_number]
        if len(wanted) != need or len(set(wanted)) != need or missing:
            problem = f"not in the marked list: {', '.join(missing)}" if missing else f"need exactly {need} different numbers"
            console.print(f"  [red]{problem}[/red]")
            raw = None
            continue
        return [by_number[w] for w in wanted]


def ask_title() -> str:
    while True:
        title = " ".join(input(f"\nPost title (max {cl.CL_MAX_TITLE} characters): ").split())
        if not title:
            continue
        if len(title) > cl.CL_MAX_TITLE:
            console.print(f"  [yellow]{len(title)} characters — Craigslist allows {cl.CL_MAX_TITLE}. It would be cut to:[/yellow]")
            console.print(f"  {cl.cl_title(title)}")
            if choose("Use that?", ["Yes", "Type a new title"]) != "Yes":
                continue
            title = cl.cl_title(title)
        return title


def run(hero_arg: str | None) -> None:
    client = CCGClient()
    console.print("[bold]Fetching marked CCG items...[/bold]")
    entries, left_out = collect(client)
    for reason in left_out:
        console.print(f"  [yellow]Left out:[/yellow] {reason}")
    if len(entries) < 2:
        console.print(f"[red]Need at least 2 marked for-sale items; found {len(entries)}.[/red]")
        return
    if len(entries) > MAX_ITEMS:
        console.print(f"[red]{len(entries)} items — a post holds at most {MAX_ITEMS} (24 photos, one is the collage). Unmark some.[/red]")
        return

    console.print(f"\n[bold]{len(entries)} item(s) for the post:[/bold]")
    for e in entries:
        console.print(f"  CCG-{ccg_number(e['item'])}  {item_title(e['item'])}  {money(e['item'].get('salePrice'))}")

    hero = ask_hero(entries, hero_arg)
    if hero is None:
        return
    title = ask_title()
    rest = [e for e in entries if e not in hero]
    random.shuffle(rest)
    ordered = hero + rest

    console.print("\n[bold]Order in the post:[/bold]")
    for n, e in enumerate(ordered, 1):
        mark = " (hero)" if n <= len(hero) else ""
        console.print(f"  {n:2}. {item_title(e['item'])} - {money(e['item'].get('salePrice'))}{mark}")
    if choose(f"Build the dealer draft \"{title}\"? ($5 when you publish)", ["Yes", "Quit"]) != "Yes":
        return

    console.print(f"  Downloading {len(ordered)} photo(s)...")
    photos: list[str] = []
    for e in ordered:
        urls = client.public_image_urls(client.get_item(e["item"]["id"]))
        got = cl.download_images(urls[:1]) if urls else []
        if not got:
            console.print(f"  [red]No photo for CCG-{ccg_number(e['item'])} — stopping so photos and list stay in the same order.[/red]")
            return
        photos.append(got[0])
    hero_image = build_collage(photos[: len(hero)])  # before labeling: the collage stays plain
    for path, text in zip(photos, [f"{n}. {label_text(e['item'])}" for n, e in enumerate(ordered, 1)]):
        with Image.open(path) as img:
            labeled = draw_label(img, text)
        labeled.save(path, "JPEG", quality=90)
    console.print(f"  Collage saved to {HERO_PREVIEW}")

    body = build_body(ordered)
    console.print("  Opening Craigslist...")
    playwright = sync_playwright().start()
    browser, context = cl.open_browser(playwright)
    try:
        result = cl.create_posting(
            context,
            post_type="dealer",
            title=title,
            price=MULTI_PRICE,
            body=body,
            make="",
            model="",
            condition="",
            image_paths=[hero_image] + photos,
            human_publish=True,
        )
    finally:
        browser.close()
        playwright.stop()

    post_id = result.post_id
    if not post_id:
        console.print(f"  [yellow]{result.message}[/yellow]")
        post_id = cl.ask_post_id("  Paste the post id or any link to the post (manage link is fine), or Enter to skip linking: ")
        if not post_id:
            console.print("  [red]Nothing linked in CCG. Set CL Listing ID on each item by hand if it published.[/red]")
            return

    linked, failed = 0, []
    for e in ordered:
        try:
            client.link(e["item"]["id"], post_id, "dealer")
            linked += 1
        except Exception as error:
            failed.append(f"CCG-{ccg_number(e['item'])}: {error}")
    console.print(f"\n[green]Linked post {post_id} to {linked} item(s).[/green]")
    for f in failed:
        console.print(f"  [red]Not linked — {f}[/red]")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--hero", help="The 6 CCG numbers to show first, comma-separated, in order.")
    run(parser.parse_args().hero)
