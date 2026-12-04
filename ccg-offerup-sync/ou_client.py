"""OfferUp browser automation (Playwright) for ccg-offerup-sync. OfferUp has no seller API.

What's known (2026-12-04):
- Reading needs NO login. Every public OfferUp page carries its data as JSON in
  <script id="__NEXT_DATA__"> (props.pageProps.initialApolloState.ROOT_QUERY):
    item page  offerup.com/item/detail/<listingId>  -> key 'listing({"listingId":...})' with
               title, price ("135"), state ("LISTED"), isRemoved, condition, postDate
    profile    offerup.com/p/<userId>               -> key 'userListings:{"userId":...}' with
               listings[] (listingId, title, price, state) and pageCursor (null = all shown)
  Verified with headless Chrome against the shop's first listing. Plain HTTP requests (no
  browser) get an "Access blocked" page, so reads go through the browser too.
- Posting needs a login (Post shows a sign-up / log-in box when logged out). The login lives in a
  browser profile kept in .ou_profile/ (gitignored; treat it like a password). Log in once by
  hand (OfferUp emails a one-time code); later runs reuse it.
- The post form (seen in screenshots, logged in): Post -> "Sell an item" opens a "Post an item"
  dialog: photos (up to 12, "0 / 12 photos" counter), Title, Description (Optional), Price,
  Category ("Choose a category" opens "Select a category" with a search box; Musical
  instruments has subcategories), Condition chips (New / Refurbished / Open Box / Used /
  Broken), Location (defaults to the account's), "Post item". After posting: a "listing is
  live" dialog with an app QR code, then "Posted!" with "View listing".
- Owner tools: the item page shows "Manage this item" -> Item Dashboard with "Mark sold",
  "Sell faster" and a "..." menu (Share, Archive). There is no delete; Archive takes a listing
  down.
NOT seen as HTML yet (only screenshots), so the form steps find fields by their visible labels,
check what they did, and when something doesn't match they save debug_<step>.html/.png here and
ask you to finish that step in the browser.
"""
from __future__ import annotations

import io
import json
import os
import re
import tempfile
import time
from dataclasses import dataclass
from pathlib import Path

import requests
from PIL import Image, ImageOps

HERE = Path(__file__).parent
PROFILE_DIR = HERE / ".ou_profile"

HOME_URL = "https://offerup.com/"
ITEM_URL = "https://offerup.com/item/detail/{id}"
PROFILE_URL = "https://offerup.com/p/{user}"
LISTING_ID_RE = re.compile(r"offerup\.com/item/detail/([A-Za-z0-9-]{4,64})", re.I)
UUID_RE = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$", re.I)

OU_MAX_PHOTOS = 12
# Smaller than the FBM/CL tools' 2048px: OfferUp shows photos well under this, and smaller files
# finish uploading sooner (posting while uploads run fails, see NetworkLog.wait_for_uploads).
MAX_PHOTO_DIMENSION = 1600
PHOTO_QUALITY = 85
VIEWPORT = {"width": 1400, "height": 1000}
# Englewood, CO (the shop's ZIP is 80113). Reported as the browser's location.
SHOP_GEOLOCATION = {"latitude": 39.6478, "longitude": -104.9878}
TOP_CATEGORY = "Musical instruments"
OTHER_CATEGORY = "Other - Musical instruments"

# CCG category path (lower-case) keyword -> OfferUp subcategory under Musical instruments.
# First match wins, so accessories (which can mention "guitar") come before instruments.
CATEGORY_RULES: list[tuple[tuple[str, ...], str]] = [
    (("amplif", "amp ", "amps"), OTHER_CATEGORY),
    (("accessor", "cable", "string", "tuner", "case", "bag", "care", "maintenance", "part", "repair", "strap"),
     "Tuning & Accessories"),
    (("pedal", "effect"), "Synthesizers & Effects"),
    (("guitar", "bass"), "Guitars & Basses"),
    (("keyboard", "synth", "piano"), "Pianos & Keyboards"),
    (("percussion", "drum"), "Drums & Percussion"),
    (("microphone",), "Microphones"),
]


def settings() -> dict:
    return {
        "user_id": (os.environ.get("OU_USER_ID") or "169302299").strip(),
        "zip": (os.environ.get("OU_ZIP") or "80113").strip(),
    }


# ---- text helpers ----------------------------------------------------------------------------

def item_title(item: dict) -> str:
    return (item.get("saleTitle") or item.get("title") or "").strip()


def ou_title(title: str) -> str:
    return " ".join((title or "").split())


def ou_description(record: dict) -> str:
    """Same as Craigslist/FBM: the item's sale description + Serial #/Year/Finish lines."""
    text = (record.get("saleDescription") or "").strip()
    details = [
        f"{label}: {value}"
        for label, value in (
            ("Serial #", (record.get("serialNumber") or "").strip()),
            ("Year", (record.get("yearRange") or "").strip()),
            ("Finish", (record.get("finish") or "").strip()),
        )
        if value and value.lower() != "unknown"
    ]
    parts = [p for p in (text, "\n".join(details)) if p]
    return "\n\n".join(parts) or item_title(record)


def ou_price(record: dict) -> int:
    return int(round(float(record.get("salePrice") or 0)))


def ou_condition(ccg_condition: str) -> str:
    """CCG "New" -> New; every "Used - ..." grade (and blank) -> Used."""
    return "New" if (ccg_condition or "").strip().lower() == "new" else "Used"


def ou_category(record: dict) -> str:
    path = " ".join(
        str(record.get(k) or "") for k in ("categoryPath", "categoryName", "secondaryCategoryPath")
    ).lower() + " "
    for keywords, category in CATEGORY_RULES:
        if any(k in path for k in keywords):
            return category
    return OTHER_CATEGORY


def parse_listing_id(raw: str) -> str | None:
    value = (raw or "").strip()
    if not value:
        return None
    match = LISTING_ID_RE.search(value)
    if match:
        return match.group(1).lower()
    if UUID_RE.match(value):
        return value.lower()
    if re.fullmatch(r"\d{4,20}", value):
        return value
    return None


def item_url(listing_id: str) -> str:
    return ITEM_URL.format(id=listing_id)


def ask_listing_id(prompt: str) -> str | None:
    while True:
        raw = input(prompt).strip()
        if not raw:
            return None
        listing_id = parse_listing_id(raw)
        if listing_id:
            return listing_id
        print("  That isn't an OfferUp listing id or offerup.com/item/detail/... link. Try again, or Enter to skip.")


# ---- photos ----------------------------------------------------------------------------------

def download_images(image_urls: list[str]) -> list[str]:
    """Same fixes as the FBM and Craigslist tools: frame 0 of iPhone MPO files, EXIF rotation
    baked in, long edge capped at 1600px (well under OfferUp's 10 MB). Up to 12 photos."""
    tmp_dir = tempfile.mkdtemp(prefix="ou_post_")
    paths: list[str] = []
    for i, url in enumerate(image_urls[:OU_MAX_PHOTOS]):
        try:
            resp = requests.get(url, timeout=30)
            resp.raise_for_status()
        except requests.RequestException as error:
            print(f"  Couldn't download image {i} ({url}): {error}")
            continue
        path = str(Path(tmp_dir) / f"photo_{i:02d}.jpg")
        try:
            img = Image.open(io.BytesIO(resp.content))
            img.seek(0)
            img = ImageOps.exif_transpose(img)
            if img.mode != "RGB":
                img = img.convert("RGB")
            img.thumbnail((MAX_PHOTO_DIMENSION, MAX_PHOTO_DIMENSION), Image.LANCZOS)
            img.save(path, "JPEG", quality=PHOTO_QUALITY)
        except Exception as error:
            print(f"  Couldn't re-encode image {i}, using the raw file: {error}")
            Path(path).write_bytes(resp.content)
        paths.append(path)
    return paths


# ---- browser ---------------------------------------------------------------------------------

def debug_dump(page, name: str) -> str:
    """Saves the page's HTML + a screenshot for tuning selectors; returns the html path."""
    html_path = HERE / f"debug_{name}.html"
    try:
        html_path.write_text(page.content(), encoding="utf-8")
        page.screenshot(path=str(HERE / f"debug_{name}.png"), full_page=True)
    except Exception:
        pass
    return str(html_path)


class NeedsHuman(Exception):
    """Unattended run hit something that needs a person (the message says what)."""


class OfferUpBrowser:
    """A visible browser on the .ou_profile profile. Reads work logged out; call
    ensure_logged_in() before anything that changes the account.

    unattended=True (add_all.py --auto): instead of waiting at a prompt, a step that needs a
    person raises NeedsHuman; create_listing turns that into a failed PostResult."""

    def __init__(self, playwright, unattended: bool = False) -> None:
        self.unattended = unattended
        PROFILE_DIR.mkdir(exist_ok=True)
        # The page follows the real window (no fixed viewport): a fixed one taller than the
        # window cut off OfferUp's login / verification dialogs with no way to scroll to their
        # buttons (2026-12-04). Playwright's default --no-sandbox only adds a warning bar here.
        options = dict(
            headless=False,
            no_viewport=True,
            args=[f"--window-size={VIEWPORT['width']},{VIEWPORT['height']}", "--hide-crash-restore-bubble"],
            ignore_default_args=["--no-sandbox"],
            # OfferUp asks for the browser's location; answer with the shop's, no prompt.
            geolocation=SHOP_GEOLOCATION,
            permissions=["geolocation"],
        )
        try:
            # Installed Google Chrome when there is one: looks like an ordinary browser.
            self.context = playwright.chromium.launch_persistent_context(str(PROFILE_DIR), channel="chrome", **options)
        except Exception as error:
            if "user data directory is already in use" in str(error) or "SingletonLock" in str(error):
                raise RuntimeError("The OfferUp browser profile is already open in another run of this tool.") from error
            self.context = playwright.chromium.launch_persistent_context(str(PROFILE_DIR), **options)
        self._logged_in = False

    def pause(self, prompt: str) -> str:
        if self.unattended:
            raise NeedsHuman(" ".join(prompt.split()))
        return input(prompt)

    def close(self) -> None:
        try:
            self.context.close()
        except Exception:
            pass

    def page(self):
        return self.context.pages[0] if self.context.pages else self.context.new_page()

    # -- login --

    def _shows_log_in(self, page) -> bool:
        try:
            page.wait_for_timeout(1500)
            return page.locator("header").get_by_text("Log in", exact=True).first.is_visible()
        except Exception:
            return False

    def ensure_logged_in(self) -> None:
        if self._logged_in:
            return
        page = self.page()
        page.goto(HOME_URL, wait_until="domcontentloaded")
        while self._shows_log_in(page):
            self.pause("\nOfferUp isn't logged in. Log in in the browser window (OfferUp emails a code),"
                  " then press Enter here.")
            page.goto(HOME_URL, wait_until="domcontentloaded")
        self._logged_in = True

    # -- public reads (no login needed) --

    def _root_query(self, page, url: str) -> dict:
        page.goto(url, wait_until="domcontentloaded")
        raw = page.locator("script#__NEXT_DATA__").first.text_content(timeout=20000) or "{}"
        state = json.loads(raw).get("props", {}).get("pageProps", {}).get("initialApolloState", {}) or {}
        root = state.get("ROOT_QUERY", {}) or {}

        def resolve(value):
            if isinstance(value, dict) and set(value) == {"__ref"}:
                return resolve(state.get(value["__ref"], {}))
            if isinstance(value, list):
                return [resolve(v) for v in value]
            return value

        return {key: resolve(value) for key, value in root.items()}

    def read_listing(self, listing_id: str) -> dict | None:
        """{listing_id, title, price, state, is_removed} from the public item page, or None when
        OfferUp has no such listing any more."""
        page = self.page()
        try:
            root = self._root_query(page, item_url(listing_id))
        except Exception:
            return None
        for key, value in root.items():
            if key.startswith("listing(") and isinstance(value, dict) and value.get("listingId"):
                return {
                    "listing_id": str(value["listingId"]).lower(),
                    "title": ou_title(value.get("title") or ""),
                    "price": _price_int(value.get("price")),
                    "state": str(value.get("state") or "").upper(),
                    "is_removed": bool(value.get("isRemoved")),
                }
        return None

    def read_profile_listings(self, user_id: str) -> list["OuListing"]:
        """Every listing on the shop's public profile (OfferUp shows live ones there)."""
        page = self.page()
        root = self._root_query(page, PROFILE_URL.format(user=user_id))
        block = next((v for k, v in root.items() if k.startswith("userListings")), None)
        if not isinstance(block, dict):
            debug_dump(page, "profile")
            raise RuntimeError("Couldn't find the listings on the OfferUp profile page (saved debug_profile.*).")
        found: dict[str, OuListing] = {}
        for row in block.get("listings") or []:
            if isinstance(row, dict) and row.get("listingId"):
                listing = OuListing(str(row["listingId"]).lower(), ou_title(row.get("title") or ""),
                                    _price_int(row.get("price")), str(row.get("state") or "").upper())
                found[listing.listing_id] = listing
        if block.get("pageCursor"):
            # More than one page: scroll so the page loads the rest, then read every item link.
            last = -1
            for _ in range(60):
                page.mouse.wheel(0, 4000)
                page.wait_for_timeout(1200)
                ids = {m.group(1).lower() for m in LISTING_ID_RE.finditer(" ".join(
                    page.eval_on_selector_all("a[href*='/item/detail/']", "els => els.map(e => 'offerup.com' + new URL(e.href).pathname)")))}
                if len(ids) == last:
                    break
                last = len(ids)
            for listing_id in sorted(ids - set(found)):
                info = self.read_listing(listing_id)
                if info:
                    found[listing_id] = OuListing(listing_id, info["title"], info["price"], info["state"])
        return list(found.values())

    # -- posting --

    def create_listing(self, *, title: str, description: str, price: int, category: str, condition: str,
                       image_paths: list[str], dry_run: bool) -> "PostResult":
        self.ensure_logged_in()
        try:
            return self._create_listing(title=title, description=description, price=price, category=category,
                                        condition=condition, image_paths=image_paths, dry_run=dry_run)
        except NeedsHuman as stop:
            _close_dialog(self.page())
            return PostResult(False, None, f"Skipped (needs a person): {stop}")

    def _create_listing(self, *, title: str, description: str, price: int, category: str, condition: str,
                        image_paths: list[str], dry_run: bool) -> "PostResult":
        page = self.page()
        page.goto(HOME_URL, wait_until="domcontentloaded")
        _dismiss_cookie_banner(page)
        dialog = _open_post_dialog(page)
        if dialog is None:
            debug_dump(page, "open_form")
            self.pause("  Couldn't open the 'Post an item' form (saved debug_open_form.*). Open it in the browser"
                  " (Post > Sell an item), then press Enter here.")
            dialog = _post_dialog(page)
            if dialog is None:
                return PostResult(False, None, "The post form never opened.")

        network = NetworkLog(page)  # from the photos on: OfferUp may upload them as soon as they're added
        steps = [
            ("photos", lambda: _upload_photos(page, dialog, image_paths)),
            ("title", lambda: _fill_field(dialog, "input#title", title)),
            ("description", lambda: _fill_field(dialog, "textarea#description", description)),
            ("price", lambda: _fill_field(dialog, "input#price", str(price), digits_only=True)),
            ("category", lambda: _choose_category(page, dialog, category)),
            ("condition", lambda: _choose_condition(dialog, condition)),
            ("location", lambda: _set_location(page, dialog, settings()["zip"])),
        ]
        for name, step in steps:
            try:
                ok = step()
            except Exception as error:
                print(f"  [{name}] {error.__class__.__name__}: {str(error)[:200]}")
                ok = False
            if not ok:
                debug_dump(page, name)
                if self.unattended:
                    network.stop()  # about to give up on this item
                answer = self.pause(f"  The {name} step didn't work (saved debug_{name}.*). Do it in the browser, then press"
                               " Enter here (or type s to skip this item): ")
                if answer.strip().lower() == "s":
                    network.stop()
                    _close_dialog(page)
                    return PostResult(False, None, f"Skipped at the {name} step.")

        if dry_run:
            input("  Dry run: the form is filled but NOT posted. Look it over in the browser, then press Enter to"
                  " close it.")
            network.stop()
            _close_dialog(page)
            return PostResult(False, None, "Dry run, nothing posted.")

        post_button = dialog.locator("[data-testid='PostItemFooter']").get_by_role("button", name=re.compile(r"^\s*Post item\s*$", re.I))
        listing_id = None
        try:
            for attempt in range(3):
                print("  Waiting for the photo uploads to finish...")
                network.wait_for_uploads()
                if not post_button.count():
                    debug_dump(page, "post_button")
                    self.pause("  Couldn't find 'Post item' (saved debug_post_button.*). Click it in the browser, then press Enter.")
                else:
                    post_button.first.click()
                outcome, listing_id = _wait_for_posted(page)
                if outcome != "upload_failed":
                    break
                print(f"  OfferUp: \"Upload failed\" (try {attempt + 1} of 3).")
                _dismiss_upload_failed(page)
                page.wait_for_timeout(3000)  # OfferUp starts re-uploading; the loop waits for that
        finally:
            network.stop()
        if outcome not in ("posted", "live"):
            network.save("post")
        if outcome == "upload_failed":
            network.save("post")
            debug_dump(page, "upload_failed")
            self.pause("  OfferUp kept saying \"Upload failed\" (saved debug_upload_failed.* and debug_network_post.txt)."
                  " Try Post item in the browser yourself; press Enter when it's posted, or close the form and"
                  " press Enter to skip.")
            outcome, listing_id = _wait_for_posted(page, timeout_s=15)
            if outcome not in ("posted", "live"):
                return PostResult(False, None, "Upload failed on OfferUp; not posted.")
        if listing_id:
            return PostResult(True, listing_id, "Posted.")
        return PostResult(True, None, "Posted (probably), but the tool couldn't read the new listing's id.")

    def find_new_listing(self, user_id: str, title: str) -> str | None:
        """Fallback after posting: the newest profile listing with exactly this title."""
        for attempt in range(3):
            try:
                matches = [l for l in self.read_profile_listings(user_id) if l.title == ou_title(title)]
            except Exception:
                matches = []
            if len(matches) == 1:
                return matches[0].listing_id
            time.sleep(5)
        return None

    # -- owner actions on a live listing --

    def _open_dashboard(self, listing_id: str):
        self.ensure_logged_in()
        page = self.page()
        page.goto(item_url(listing_id), wait_until="domcontentloaded")
        manage = page.get_by_role("button", name=re.compile(r"Manage this item", re.I))
        if not manage.count():
            manage = page.get_by_role("link", name=re.compile(r"Manage this item", re.I))
        try:
            manage.first.click(timeout=15000)
            page.get_by_text(re.compile(r"Mark sold", re.I)).first.wait_for(timeout=20000)
            return page
        except Exception:
            debug_dump(page, "dashboard")
            return None

    def mark_sold(self, listing_id: str) -> "ActionResult":
        """Item Dashboard -> Mark sold. OfferUp may then ask who bought it; that part is left to
        you in the browser. Checks the public page afterwards."""
        page = self._open_dashboard(listing_id)
        if page is None:
            input(f"  Couldn't open the item's dashboard (saved debug_dashboard.*). Mark it sold by hand:\n"
                  f"  {item_url(listing_id)}  -> Manage this item -> Mark sold. Press Enter when done.")
        else:
            page.get_by_role("button", name=re.compile(r"^\s*Mark sold\s*$", re.I)).first.click()
            input("  Finish marking it sold in the browser (OfferUp may ask who bought it), then press Enter here.")
        return self._check_gone(listing_id, "marked sold")

    def archive(self, listing_id: str) -> "ActionResult":
        """Item Dashboard -> "..." -> Archive (OfferUp's only way to take a listing down)."""
        page = self._open_dashboard(listing_id)
        done = False
        if page is not None:
            try:
                more = page.get_by_role("button", name=re.compile(r"more|options|…|\.\.\.", re.I))
                if not more.count():
                    more = page.locator("button:has-text('•••'), button:has-text('...')")
                more.first.click(timeout=10000)
                page.get_by_text("Archive", exact=True).first.click(timeout=10000)
                page.wait_for_timeout(1500)
                confirm = page.get_by_role("dialog").get_by_role("button", name=re.compile(r"^\s*Archive\s*$", re.I))
                if confirm.count():
                    confirm.first.click()
                page.wait_for_timeout(3000)
                done = True
            except Exception:
                debug_dump(page, "archive")
        if not done:
            input(f"  Couldn't archive it automatically (saved debug_archive.*). Archive it by hand:\n"
                  f"  {item_url(listing_id)}  -> Manage this item -> ... -> Archive. Press Enter when done.")
        return self._check_gone(listing_id, "archived")

    def open_for_edit(self, listing_id: str, changes: str) -> "ActionResult":
        """Editing isn't automated yet: opens the listing and waits while you change it."""
        self.ensure_logged_in()
        page = self.page()
        page.goto(item_url(listing_id), wait_until="domcontentloaded")
        input(f"  Edit it in the browser (Manage this item, or My items -> Edit):\n{changes}\n  Press Enter when saved.")
        return ActionResult(True, "Edited by hand.")

    def _check_gone(self, listing_id: str, what: str) -> "ActionResult":
        info = self.read_listing(listing_id)
        if info is None or info["state"] != "LISTED" or info["is_removed"]:
            return ActionResult(True, f"OfferUp shows it {what} ({info['state'] if info else 'gone'}).")
        return ActionResult(False, "OfferUp still shows the listing as live.")


@dataclass
class OuListing:
    listing_id: str
    title: str
    price: int | None
    state: str


@dataclass
class PostResult:
    ok: bool
    listing_id: str | None
    message: str


@dataclass
class ActionResult:
    ok: bool
    message: str


def _price_int(value) -> int | None:
    try:
        return int(round(float(str(value).replace("$", "").replace(",", ""))))
    except (TypeError, ValueError):
        return None


# ---- post form helpers -------------------------------------------------------------------------

def _dismiss_cookie_banner(page) -> None:
    try:
        ok = page.get_by_role("button", name="Ok", exact=True)
        if ok.count() and ok.first.is_visible():
            ok.first.click()
    except Exception:
        pass


def _post_dialog(page):
    dialog = page.get_by_role("dialog").filter(has_text="Post an item")
    try:
        dialog.first.wait_for(state="visible", timeout=15000)
        return dialog.first
    except Exception:
        return None


def _open_post_dialog(page):
    """Post -> "Sell an item". Once (2026-12-04, mid-batch) the menu didn't open on the first
    click, so: up to three tries, reloading the home page between them."""
    for attempt in range(3):
        if attempt:
            page.goto(HOME_URL, wait_until="domcontentloaded")
            page.wait_for_timeout(3000)
            _dismiss_cookie_banner(page)
        try:
            page.get_by_role("button", name=re.compile(r"^\s*Post\b", re.I)).first.click(timeout=15000)
            page.get_by_text("Sell an item", exact=True).first.click(timeout=10000)
        except Exception:
            continue
        dialog = _post_dialog(page)
        if dialog is not None:
            return dialog
    return None


def _close_dialog(page) -> None:
    try:
        page.keyboard.press("Escape")
    except Exception:
        pass


def _photo_count(dialog) -> int | None:
    match = re.search(r"(\d+)\s*/\s*12\s*photos", dialog.inner_text() or "")
    return int(match.group(1)) if match else None


def _upload_photos(page, dialog, paths: list[str]) -> bool:
    if not paths:
        return True
    file_input = dialog.locator("[data-testid='PostItemForm.MediaField'] input[type=file]").first
    if not file_input.count():
        file_input = page.locator("input[type=file]").first
    file_input.wait_for(state="attached", timeout=15000)
    try:
        file_input.set_input_files(paths)
    except Exception as error:
        if "multiple" not in str(error).lower():
            raise
        for path in paths:  # an input that takes one file at a time
            page.locator("input[type=file]").first.set_input_files(path)
            page.wait_for_timeout(1500)
    deadline = time.time() + 30 + 5 * len(paths)
    count = None
    while time.time() < deadline:
        page.wait_for_timeout(1000)
        count = _photo_count(dialog)
        if count is not None and count >= len(paths):
            return True
    print(f"  [photos] the form shows {count} of {len(paths)} photos.")
    return False


# Field selectors, from the live form's HTML (debug_price.html, 2026-12-04): each field sits in a
# data-testid="PostItemForm.<Name>Field" container; the inputs have ids.
FIELD = "[data-testid='PostItemForm.{name}Field']"
CONDITION_TEST_IDS = {"New": "NEW", "Refurbished": "REFURBISHED", "Open Box": "OPEN_BOX", "Used": "USED", "Broken": "BROKEN"}


def _fill_field(dialog, selector: str, value: str, *, digits_only: bool = False) -> bool:
    field = dialog.locator(selector).first
    if not field.count():
        return False
    field.scroll_into_view_if_needed()
    field.fill(value)
    dialog.page.wait_for_timeout(300)
    got = field.input_value()
    if digits_only:  # the price box reformats "89" as "$89" (and maybe "1,234")
        return re.sub(r"\D", "", got) == re.sub(r"\D", "", value)
    return " ".join(got.split()) == " ".join(value.split())


def _category_button(dialog):
    return dialog.locator(FIELD.format(name="Category") + " button").first


def _category_shown(dialog) -> str:
    try:
        return " ".join(_category_button(dialog).inner_text().split())
    except Exception:
        return ""


def _choose_category(page, dialog, category: str) -> bool:
    button = _category_button(dialog)
    if not button.count():
        return False
    # OfferUp suggests a category from the title and keeps the button disabled while it does.
    for _ in range(30):
        if button.get_attribute("aria-disabled") != "true":
            break
        page.wait_for_timeout(500)
    if category in _category_shown(dialog):
        return True
    button.scroll_into_view_if_needed()
    button.click()
    picker = page.get_by_role("dialog").filter(has_text="Select a category").last
    try:
        picker.wait_for(state="visible", timeout=10000)
    except Exception:
        # Opening it on a suggested category may go straight to that category's list.
        picker = page.get_by_role("dialog").last

    def pick(text: str) -> bool:
        option = picker.get_by_text(text, exact=True)
        try:
            option.first.wait_for(state="visible", timeout=5000)
        except Exception:
            return False
        option.first.scroll_into_view_if_needed()
        option.first.click()
        page.wait_for_timeout(800)
        return True

    # Already in the Musical instruments list? Pick it. Otherwise search for the subcategory;
    # if the search doesn't list it, go through "Musical instruments".
    if not pick(category):
        search = picker.locator("input").first
        if search.count():
            search.fill(category.split(" & ")[0].split(" - ")[-1])
        if not pick(category):
            if search.count():
                search.fill(TOP_CATEGORY)
            if not pick(TOP_CATEGORY) or not pick(category):
                return False
    page.wait_for_timeout(800)
    return category in _category_shown(dialog)


def _condition_chip(dialog, name: str):
    chip = dialog.locator(f"[data-testid='PostItemForm.ConditionField.{CONDITION_TEST_IDS[name]}']")
    return chip.first if chip.count() else None


def _selected_condition(dialog) -> str | None:
    """The chip with the "chipActive" class (the empty form already has Used selected, so
    clicking blindly could switch it off)."""
    for name in CONDITION_TEST_IDS:
        chip = _condition_chip(dialog, name)
        if chip is not None and "chipActive" in (chip.get_attribute("class") or ""):
            return name
    return None


def _choose_condition(dialog, condition: str) -> bool:
    chip = _condition_chip(dialog, condition)
    if chip is None:
        return False
    if _selected_condition(dialog) != condition:
        chip.scroll_into_view_if_needed()
        chip.click()
        dialog.page.wait_for_timeout(500)
    return _selected_condition(dialog) == condition


def _location_shown(dialog) -> str:
    try:
        return " ".join(dialog.locator(FIELD.format(name="Location") + " p").first.inner_text().split())
    except Exception:
        return ""


LOCATION_PICKER = "[data-testid='PostItemForm.LocationField.LocationPickerDialog']"


def _set_location(page, dialog, zip_code: str) -> bool:
    """Location is blank ("-") on a browser profile that has never set one. "Set location"
    opens "Set my location" (HTML seen 2026-12-04): a search combobox with suggestions, a map,
    a "Use my current location" button, an error line ("Oops! We could not pinpoint that
    location.") and Apply. Tries the ZIP's first suggestion, then the current-location button
    (the browser reports Englewood, see SHOP_GEOLOCATION). Checked by the field no longer
    showing "-"."""
    if _location_shown(dialog) not in ("", "-"):
        return True
    dialog.locator(FIELD.format(name="Location")).get_by_text("Set location").first.click()
    picker = page.locator(LOCATION_PICKER)
    picker.locator("[role=dialog]").first.wait_for(state="visible", timeout=10000)
    error = picker.locator("[data-testid$='-ErrorMessage']")
    apply = picker.locator("[data-testid$='-PrimaryActionButton']").first

    def error_showing() -> bool:
        return error.count() > 0 and error.first.is_visible()

    def dismiss_error() -> None:
        close = picker.locator("[data-testid$='-ErrorMessageCloseButton']")
        if close.count() and close.first.is_visible():
            close.first.click()

    def apply_and_check() -> bool:
        page.wait_for_timeout(1500)
        if error_showing():
            return False
        apply.click()
        page.wait_for_timeout(2000)
        return _location_shown(dialog) not in ("", "-")

    # 1. Type the ZIP and take the first suggestion from the dropdown.
    box = picker.locator("input[role=combobox]").first
    box.fill("")
    box.type(zip_code, delay=80)
    option = page.locator("[role=option]").first
    try:
        option.wait_for(state="visible", timeout=8000)
        option.click()
        if apply_and_check():
            return True
    except Exception:
        pass
    # 2. "Use my current location" (the context reports the shop's coordinates).
    if _location_shown(dialog) in ("", "-") and picker.locator("[role=dialog]").first.is_visible():
        dismiss_error()
        picker.locator("[data-testid$='-CurrentLocationButton']").first.click()
        page.wait_for_timeout(3000)
        if apply_and_check():
            return True
    return _location_shown(dialog) not in ("", "-")


UPLOAD_HOST = "ou-thumbor-images.s3.amazonaws.com"


class NetworkLog:
    """Records failed / error requests while posting, and tracks the photo uploads.

    OfferUp uploads each photo (a PUT to its S3 bucket) as soon as it's added to the form.
    Clicking "Post item" while any are still running cancels them (ERR_ABORTED) and OfferUp
    shows "Upload failed" (debug_network_post.txt, 2026-12-04), so the tool waits for them."""

    def __init__(self, page) -> None:
        self.page = page
        self.lines: list[str] = []
        self.pending: set = set()
        self.uploaded = 0

        def on_request(r):
            if r.method in ("POST", "PUT"):
                self.lines.append(f"-> {r.method} {r.url[:300]}")
            if r.method == "PUT" and UPLOAD_HOST in r.url:
                self.pending.add(r)

        def on_finished(r):
            if r in self.pending:
                self.pending.discard(r)
                self.uploaded += 1

        def on_failed(r):
            self.lines.append(f"FAILED ({r.failure}) {r.method} {r.url[:300]}")
            self.pending.discard(r)

        self._on_request = on_request
        self._on_finished = on_finished
        self._on_failed = on_failed
        self._on_response = lambda r: r.status >= 400 and self.lines.append(f"{r.status} {r.request.method} {r.url[:300]}")
        page.on("request", self._on_request)
        page.on("requestfinished", self._on_finished)
        page.on("requestfailed", self._on_failed)
        page.on("response", self._on_response)

    def wait_for_uploads(self, timeout_s: float = 180) -> bool:
        """True once no photo upload has been running for 3 seconds in a row."""
        deadline = time.time() + timeout_s
        quiet_since = None
        while time.time() < deadline:
            if self.pending:
                quiet_since = None
            elif quiet_since is None:
                quiet_since = time.time()
            elif time.time() - quiet_since >= 3:
                return True
            self.page.wait_for_timeout(500)
        print(f"  [photos] {len(self.pending)} upload(s) still running after {timeout_s:.0f}s.")
        return False

    def stop(self) -> None:
        for event, handler in (("response", self._on_response), ("requestfailed", self._on_failed),
                               ("request", self._on_request), ("requestfinished", self._on_finished)):
            try:
                self.page.remove_listener(event, handler)
            except Exception:
                pass

    def save(self, name: str) -> None:
        (HERE / f"debug_network_{name}.txt").write_text("\n".join(self.lines) or "(nothing recorded)", encoding="utf-8")


def _upload_failed_showing(page) -> bool:
    try:
        return page.get_by_text("Upload failed", exact=True).first.is_visible()
    except Exception:
        return False


def _dismiss_upload_failed(page) -> None:
    ok = page.get_by_role("dialog").filter(has_text="Upload failed").get_by_role("button", name="OK", exact=True)
    try:
        ok.first.click(timeout=5000)
    except Exception:
        page.keyboard.press("Escape")


def _wait_for_posted(page, timeout_s: float = 90) -> tuple[str, str | None]:
    """After "Post item": closes the app-QR dialog, clicks "View listing", reads the id from the
    address bar. Returns ("posted", id), ("live", None) when OfferUp said the item is live but
    the id couldn't be read, ("upload_failed", None) when OfferUp shows its "Upload failed"
    dialog, or ("timeout", None). For "live" and "timeout" the caller looks for the new listing
    on the shop's profile."""
    deadline = time.time() + timeout_s
    app_tries = 0
    while time.time() < deadline:
        page.wait_for_timeout(1000)
        match = LISTING_ID_RE.search(page.url)
        if match:
            return "posted", match.group(1).lower()
        if _upload_failed_showing(page):
            return "upload_failed", None
        view = page.get_by_role("button", name=re.compile(r"View listing", re.I))
        if not view.count():
            view = page.get_by_role("link", name=re.compile(r"View listing", re.I))
        if view.count() and view.first.is_visible():
            href = view.first.get_attribute("href") or ""
            match = LISTING_ID_RE.search(href) or LISTING_ID_RE.search("offerup.com" + href)
            if match:
                return "posted", match.group(1).lower()
            view.first.click()
            continue
        app_box = page.get_by_role("dialog").filter(has_text=re.compile(r"Get the free|item is live", re.I))
        if app_box.count() and app_box.last.is_visible():
            # "Get the free OfferUp app / Your item is live" (seen 2026-12-04): Escape doesn't close
            # it; its X is an icon-only button. If it won't close, the item is live anyway: the
            # caller finds the new listing on the shop's profile.
            app_tries += 1
            if app_tries > 4:
                return "live", None
            _click_icon_button(app_box.last)
            continue
    debug_dump(page, "after_post")
    return "timeout", None


def _click_icon_button(container) -> bool:
    """Clicks the first visible button with no text (a dialog's X)."""
    buttons = container.get_by_role("button")
    for i in range(buttons.count()):
        button = buttons.nth(i)
        try:
            if button.is_visible() and not button.inner_text().strip():
                button.click()
                return True
        except Exception:
            continue
    container.page.keyboard.press("Escape")
    return False
