"""Craigslist browser automation (Playwright) for ccg-cl-sync. No Craigslist API exists.

Posting flow, mapped live 2026-12-01 (anonymous walk-through up to the preview, nothing
published):
  post.craigslist.org/c/den
    -> ?s=type     radio name=id: fso = for sale by owner, fsd = for sale by dealer
    -> ?s=cat      radio "musical instruments" (owner value 98, dealer value 184)
    -> ?s=edit     PostingTitle, price, geographic_area, postal, PostingBody, sale_manufacturer,
                   sale_model, condition (10 new / 20 like new / 30 excellent / 40 good /
                   50 fair / 60 salvage), Privacy (C = CL mail relay), show_phone_ok,
                   contact_phone_ok, contact_text_ok, contact_phone, contact_name;
                   button[name=go]. Shows an "Updating posting" overlay before moving on.
    -> ?s=editimage  input[type=file] (plupload), button#doneWithImages
    -> ?s=preview  black "this is an unpublished draft" bar with a Continue button, plus a
                   Publish button at the bottom. Dealer preview shows "$5.00 USD Total amount
                   charged" and "posting will expire in 30 days".
NOT seen yet (need a logged-in account, so they're written defensively and dump the page to
debug_*.html/png when something doesn't match): what comes after Publish (payment page for
dealer posts, confirmation page), the account postings page, and the manage pages
(edit / delete / renew / repost).
"""
from __future__ import annotations

import io
import os
import re
import tempfile
import time
from dataclasses import dataclass, field
from pathlib import Path

import requests
from PIL import Image, ImageOps

HERE = Path(__file__).parent
SESSION_FILE = HERE / ".cl_session.json"

POST_START_URL = "https://post.craigslist.org/c/den"
ACCOUNT_URL = "https://accounts.craigslist.org/login/home"
LOGIN_URL = "https://accounts.craigslist.org/login"
MANAGE_URL = "https://post.craigslist.org/manage/{id}"
# A bare post id resolves through this (Craigslist 301s it to the post) — verified 2026-12-01 —
# but only with the right category code: msg = musical instruments by owner, msd = by dealer
# (the wrong one 404s).
POST_URL = "https://denver.craigslist.org/{code}/d/x/{id}.html"
CATEGORY_CODES = {"owner": "msg", "dealer": "msd"}

POST_TYPE_CODES = {"owner": "fso", "dealer": "fsd"}
CATEGORY_NAME = "musical instruments"
CL_MAX_TITLE = 70
# Craigslist rejects the form above this ("maximum 32 characters", seen live 2026-12-01 on model).
CL_MAX_DETAIL = 32
CL_MAX_PHOTOS = 24
MAX_PHOTO_DIMENSION = 2048
DEALER_FEE = "$5.00"

CONDITION_CODES = {"new": "10", "used - like new": "20", "used - good": "40", "used - fair": "50"}

BROWSER_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/130.0 Safari/537.36"
    ),
    "Accept-Language": "en-US,en;q=0.9",
}


def settings() -> dict:
    return {
        "phone": os.environ.get("CL_PHONE") or "(303) 376-9214",
        "zip": os.environ.get("CL_ZIP") or "80113",
        "area": os.environ.get("CL_AREA") or "Englewood",
        "contact_name": (os.environ.get("CL_CONTACT_NAME") or "").strip(),
    }


# ---- text helpers ----------------------------------------------------------------------------

def _shorten(text: str, limit: int) -> str:
    """Cut at a word boundary to `limit` characters, only if needed."""
    text = " ".join((text or "").split())
    if len(text) <= limit:
        return text
    cut = text[: limit + 1].rsplit(" ", 1)[0] if " " in text[: limit + 1] else text[:limit]
    cut = cut.rstrip(" -–—,;:/|&+")
    if cut.count("(") > cut.count(")"):
        cut = cut[: cut.rfind("(")].rstrip()
    return cut


def cl_title(title: str) -> str:
    """Shortened to Craigslist's 70 characters at a word boundary, only if needed."""
    return _shorten(title, CL_MAX_TITLE)


def cl_detail(text: str) -> str:
    """Make / model, shortened to Craigslist's 32 characters."""
    return _shorten(text, CL_MAX_DETAIL)


def cl_description(record: dict) -> str:
    """Same as FBM: the item's sale description + Serial #/Year/Finish lines, no footer."""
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
    return "\n\n".join(parts) or (record.get("saleTitle") or record.get("title") or "").strip()


def cl_price(record: dict) -> int:
    return int(round(float(record.get("salePrice") or 0)))


def cl_condition(ccg_condition: str) -> str:
    return CONDITION_CODES.get((ccg_condition or "").strip().lower(), "40")


def item_title(item: dict) -> str:
    return (item.get("saleTitle") or item.get("title") or "").strip()


# ---- browser session -------------------------------------------------------------------------

def debug_dump(page, name: str) -> str:
    """Saves the page's HTML + a screenshot for tuning selectors; returns the html path."""
    html_path = HERE / f"debug_{name}.html"
    try:
        html_path.write_text(page.content(), encoding="utf-8")
        page.screenshot(path=str(HERE / f"debug_{name}.png"), full_page=True)
    except Exception:
        pass
    return str(html_path)


def open_browser(playwright):
    """Visible Chromium with the saved Craigslist session; waits for a by-hand login if the
    session is missing or dead, then re-saves it. Caller closes `browser` and stops playwright."""
    browser = playwright.chromium.launch(headless=False)
    context = browser.new_context(storage_state=str(SESSION_FILE)) if SESSION_FILE.exists() else browser.new_context()
    page = context.new_page()

    def logged_in() -> bool:
        page.goto(ACCOUNT_URL, wait_until="domcontentloaded")
        if page.locator("input[type=password]").count():
            return False
        return page.url.startswith("https://accounts.craigslist.org/login/home")

    while not logged_in():
        if not page.url.startswith(LOGIN_URL):
            page.goto(LOGIN_URL, wait_until="domcontentloaded")
        input("\nCraigslist isn't logged in. Log in in the browser window, then press Enter here.")
    context.storage_state(path=str(SESSION_FILE))
    page.close()
    return browser, context


def _step(page) -> str:
    match = re.search(r"[?&]s=([a-z]+)", page.url)
    return match.group(1) if match else ""


def _wait_for_step_change(page, old_step: str, timeout_s: float = 45) -> str:
    deadline = time.time() + timeout_s
    while time.time() < deadline:
        page.wait_for_timeout(500)
        step = _step(page)
        if step != old_step:
            return step
    return _step(page)


def _page_errors(page) -> str:
    try:
        texts = page.locator(".error, .errormsg, .err, .validation-error, [class*=error]:visible").all_inner_texts()
        return " | ".join(t.strip() for t in texts if t.strip())[:400]
    except Exception:
        return ""


# ---- photos ----------------------------------------------------------------------------------

def download_images(image_urls: list[str]) -> list[str]:
    """Same fixes as ccg-fbm-sync: frame 0 of iPhone MPO files, EXIF rotation baked in, long
    edge capped at 2048px. Up to Craigslist's 24 photos."""
    tmp_dir = tempfile.mkdtemp(prefix="cl_post_")
    paths: list[str] = []
    for i, url in enumerate(image_urls[:CL_MAX_PHOTOS]):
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
            img.save(path, "JPEG", quality=90)
        except Exception as error:
            print(f"  Couldn't re-encode image {i}, using the raw file: {error}")
            Path(path).write_bytes(resp.content)
        paths.append(path)
    return paths


def _uploaded_count(page) -> int:
    return page.evaluate(
        """() => document.querySelectorAll(
             '.imgbox img, .imgwrap img, figure img, img[src*="images.craigslist.org"], img[src^="blob:"]'
           ).length"""
    )


def _upload_images(page, paths: list[str]) -> bool:
    if not paths:
        return True
    file_input = page.locator("input[type=file]").first
    file_input.wait_for(state="attached", timeout=20000)
    page.wait_for_timeout(1000)  # let the uploader script finish wiring up the input
    file_input.set_input_files(paths)
    # Retry once if nothing has started showing after a few seconds.
    page.wait_for_timeout(5000)
    if _uploaded_count(page) == 0:
        file_input.set_input_files(paths)
    deadline = time.time() + 30 + 10 * len(paths)
    last = -1
    while time.time() < deadline:
        page.wait_for_timeout(1000)
        count = _uploaded_count(page)
        if count != last:
            last = count
        if count >= len(paths) and not page.locator("#cancelUpload:visible").count():
            return True
    print(f"  [photos] only {last} of {len(paths)} showed as uploaded.")
    return last > 0


# ---- the posting form --------------------------------------------------------------------------

def _check(page, name: str, on: bool = True) -> None:
    box = page.locator(f"input[name={name}]").first
    if box.count() and box.is_visible():
        if box.is_checked() != on:
            box.click()


def _fill_if_present(page, selector: str, value: str) -> None:
    el = page.locator(selector).first
    if el.count() and el.is_visible():
        el.fill(value)


def fill_edit_form(page, *, title: str, price: int, body: str, make: str = "", model: str = "",
                   condition: str = "", full: bool = True, post_type: str = "dealer") -> None:
    """Fills ?s=edit. `full=False` (editing a live post) touches only title, price and body.

    Contact (David 2026-12-01, after an owner post was blocked): dealer posts show the shop
    phone with calls + texts; owner posts are CL mail relay ONLY — no phone, no contact name,
    and no "more ads by this user" link (it would tie the owner post to the dealer posts).
    "Remember contact preferences" is always off so one type's settings never carry into the
    other."""
    page.fill("#PostingTitle", title)
    page.fill("input[name=price]", str(price))
    page.fill("#PostingBody", body)
    if not full:
        return
    s = settings()
    _fill_if_present(page, "#geographic_area", s["area"])
    _fill_if_present(page, "#postal_code", s["zip"])
    _fill_if_present(page, "input[name=sale_manufacturer]", cl_detail(make))
    _fill_if_present(page, "input[name=sale_model]", cl_detail(model))
    if condition:
        # The real <select> is hidden behind a jQuery UI selectmenu: set it directly, then
        # refresh the widget so what's shown matches.
        page.select_option("select[name=condition]", condition, force=True)
        page.evaluate(
            """() => { const s = document.querySelector('select[name=condition]');
                 s.dispatchEvent(new Event('change', { bubbles: true }));
                 if (window.jQuery && jQuery(s).selectmenu) { try { jQuery(s).selectmenu('refresh'); } catch (e) {} } }"""
        )
    relay = page.locator("input[name=Privacy][value=C]")
    if relay.count() and relay.first.is_visible():
        relay.first.check()
    email = page.locator("input[name=FromEMail]").first
    if email.count() and email.is_visible() and not email.input_value().strip():
        input("  Craigslist wants an email address on the form — type it in the browser, then press Enter here.")
    _check(page, "save_contact_preferences", False)
    if post_type == "owner":
        _check(page, "see_my_other", False)
        _check(page, "contact_phone_ok", False)
        _check(page, "contact_text_ok", False)
        _check(page, "show_phone_ok", False)
        # Logged-in accounts autofill these from earlier posts; clear them even if hidden.
        page.evaluate(
            """() => { for (const n of ['contact_phone', 'contact_phone_extension', 'contact_name']) {
                 const el = document.querySelector(`input[name=${n}]`); if (el) el.value = ''; } }"""
        )
        return
    _check(page, "show_phone_ok", True)
    page.wait_for_timeout(300)
    _check(page, "contact_phone_ok", True)
    _check(page, "contact_text_ok", True)
    _fill_if_present(page, "input[name=contact_phone]", s["phone"])
    if s["contact_name"]:
        _fill_if_present(page, "input[name=contact_name]", s["contact_name"])


def _submit_edit(page) -> bool:
    page.locator("button[name=go]").last.click()
    step = _wait_for_step_change(page, "edit")
    if step == "edit":
        # The first click sometimes only shows the "Updating posting" overlay — try once more.
        page.locator("button[name=go]").last.click()
        step = _wait_for_step_change(page, "edit")
    while step == "edit":
        print(f"  [form] Craigslist kept the form open: {_page_errors(page) or 'no error text found'}")
        answer = input("  Fix it in the browser and click continue there, then press Enter here (or type s to skip this item): ")
        if answer.strip().lower() == "s":
            return False
        step = _step(page)
    return True


def _pass_location_steps(page) -> None:
    """A map / location-confirm step can appear between edit and images; just continue."""
    for _ in range(3):
        step = _step(page)
        if step in ("editimage", "preview", ""):
            return
        btn = page.locator("button[name=go], button.continue, button:has-text('continue')").last
        if not btn.count():
            return
        btn.click()
        _wait_for_step_change(page, step, 20)


# ---- after the preview -----------------------------------------------------------------------

_POST_ID_PATTERNS = [
    re.compile(r"post(?:ing)?\s*id[:\s#]*(\d{8,12})", re.I),
    re.compile(r"/manage/(\d{8,12})"),
    re.compile(r"/(\d{8,12})\.html"),
]


def _find_post_id(page) -> str | None:
    try:
        html = page.content()
    except Exception:
        return None
    for pattern in _POST_ID_PATTERNS:
        match = pattern.search(html)
        if match:
            return match.group(1)
    return None


def _looks_like_payment(page) -> bool:
    if _step(page) == "billing" or page.locator("input[type=radio][name=an]").count():
        return True
    text = page.inner_text("body").lower()
    if "receipt" in text or "thanks for posting" in text:
        return False
    return ("card" in text or "payment" in text or "billing" in text) and ("$" in text) and _step(page) != "preview"


def _total_charged(page) -> str | None:
    match = re.search(r"total amount charged:\s*\$\s?([\d,]+\.\d{2})", page.inner_text("body"), re.I)
    return match.group(1) if match else None


def _manual_payment(page, reason: str) -> bool:
    path = debug_dump(page, "payment")
    print(f"  [payment] {reason} (page saved to {path}).")
    input("  Finish paying in the browser yourself, then press Enter here.")
    return True


def _pay_with_saved_card(page) -> bool:
    """Craigslist's billing page (?s=billing, seen live 2026-12-01): "Total amount charged:
    $5.00 USD", radios name=an — the saved card (value pp_..., "(current default card)",
    pre-selected) and value=ccard for a new card — and button[name=go] "Continue posting in
    denver, CO", which charges the card. Pays by itself only when the total is exactly $5.00 and
    a saved card is selected; anything else is handed to David in the browser."""
    total = _total_charged(page)
    if total != DEALER_FEE.lstrip("$"):
        return _manual_payment(page, f"Total charged is {('$' + total) if total else 'not shown'}, not {DEALER_FEE}")
    saved_cards = [r for r in page.locator("input[type=radio][name=an]").all() if (r.get_attribute("value") or "") != "ccard"]
    if not saved_cards:
        return _manual_payment(page, "No saved card on the payment page")
    if not any(r.is_checked() for r in saved_cards):
        saved_cards[0].check()
    button = page.locator("button[name=go]").first
    if not button.count():
        return _manual_payment(page, "No continue button on the payment page")
    print(f"  Paying {DEALER_FEE} with the saved card...")
    button.click()
    page.wait_for_load_state("domcontentloaded")
    page.wait_for_timeout(3000)
    return True


def _publish_from_preview(page, *, allow_payment: bool) -> str | None:
    """On ?s=preview: clicks Publish (falls back to the draft bar's Continue), handles the
    dealer payment page, and returns the new post id if it can be read from what follows."""
    btn = page.locator("button:has-text('publish'), input[type=submit][value*='publish' i]").last
    if not btn.count():
        btn = page.locator("button[name=go]").first
    btn.click()
    page.wait_for_load_state("domcontentloaded")
    page.wait_for_timeout(2500)
    paid = False
    for _ in range(4):
        post_id = _find_post_id(page)
        if post_id:
            return post_id
        if _looks_like_payment(page):
            if not allow_payment:
                path = debug_dump(page, "unexpected_payment")
                print(f"  [payment] Craigslist is asking for payment, which this step shouldn't need (saved to {path}). Not paying.")
                return None
            if paid:
                # Never pay twice for one post.
                _manual_payment(page, "Still on a payment page after paying once — not paying again")
                return _find_post_id(page)
            _pay_with_saved_card(page)
            paid = True
            continue
        page.wait_for_timeout(2000)
    return _find_post_id(page)


# ---- create ----------------------------------------------------------------------------------

@dataclass
class PostResult:
    ok: bool
    post_id: str | None = None
    message: str = ""


def _skip_copy_from_previous(page) -> None:
    """Logged-in accounts get ?s=copyfromanother ("Re-use selected data from your previous
    posting?", seen live 2026-12-01) — always skip it, so the type/category asked for is used."""
    for _ in range(3):
        if _step(page) != "copyfromanother":
            return
        button = page.locator("button:has-text('skip'), input[type=submit][value='skip' i]").first
        if not button.count():
            return
        button.click()
        _wait_for_step_change(page, "copyfromanother", 20)


def _get_to_type_step(page) -> None:
    """Steps through what a logged-in account sees before "for sale by owner / dealer" (seen
    live 2026-12-01): ?s=copyfromanother -> skip; ?s=area ("which city / area", Denver
    preselected) -> make sure Denver is picked, continue. Any other pre-type step (e.g. a
    subarea) -> continue. Stops at ?s=type."""
    for _ in range(6):
        step = _step(page)
        if step == "type" or page.locator("input[name=id][value=fso]").count():
            return
        if step == "copyfromanother":
            _skip_copy_from_previous(page)
            continue
        if step == "area":
            area = page.locator("select").first
            if area.count():
                current = (area.evaluate("s => s.options[s.selectedIndex] ? s.options[s.selectedIndex].text : ''") or "").lower()
                if "denver" not in current:
                    option_value = area.evaluate(
                        "s => { const o = [...s.options].find(o => /denver/i.test(o.text)); return o ? o.value : null; }"
                    )
                    if option_value:
                        area.select_option(option_value)
        button = page.locator("button[name=go], button:has-text('continue'), input[type=submit][value*='continue' i]").first
        if not button.count():
            return
        button.click()
        _wait_for_step_change(page, step, 20)


def create_posting(context, *, post_type: str, title: str, price: int, body: str, make: str,
                   model: str, condition: str, image_paths: list[str], dry_run: bool = False,
                   human_publish: bool = False) -> PostResult:
    """Posts one item in Denver > for sale > musical instruments (by owner or by dealer).
    `dry_run` stops at the preview without publishing (the draft is just abandoned)."""
    page = context.new_page()
    try:
        return _create_posting(page, post_type=post_type, title=title, price=price, body=body, make=make,
                               model=model, condition=condition, image_paths=image_paths, dry_run=dry_run,
                               human_publish=human_publish)
    except Exception as error:
        path = debug_dump(page, "create_error")
        return PostResult(False, message=(
            f"Stopped on an unexpected page ({error.__class__.__name__}; saved to {path}). "
            "Check your Craigslist account before retrying, in case it published."
        ))
    finally:
        page.close()


def _create_posting(page, *, post_type: str, title: str, price: int, body: str, make: str,
                    model: str, condition: str, image_paths: list[str], dry_run: bool,
                    human_publish: bool = False) -> PostResult:
    page.goto(POST_START_URL, wait_until="domcontentloaded")
    _get_to_type_step(page)
    page.check(f"input[name=id][value={POST_TYPE_CODES[post_type]}]")
    page.click("button[name=go]")
    _wait_for_step_change(page, "type", 20)
    _skip_copy_from_previous(page)
    page.get_by_role("radio", name=CATEGORY_NAME, exact=True).check()
    page.click("button[name=go]")
    _wait_for_step_change(page, "cat", 20)
    _skip_copy_from_previous(page)
    if _step(page) != "edit":
        return PostResult(False, message=f"Didn't reach the posting form ({debug_dump(page, 'create_cat')}).")

    fill_edit_form(page, title=title, price=price, body=body, make=make, model=model, condition=condition,
                   post_type=post_type)
    if not _submit_edit(page):
        return PostResult(False, message=f"Form not accepted ({debug_dump(page, 'create_edit')}).")
    _pass_location_steps(page)

    if _step(page) == "editimage":
        if not _upload_images(page, image_paths):
            return PostResult(False, message=f"Photos didn't upload ({debug_dump(page, 'create_images')}).")
        page.locator("#doneWithImages, button:has-text('done with images')").first.click()
        _wait_for_step_change(page, "editimage", 30)

    if _step(page) != "preview":
        return PostResult(False, message=f"Didn't reach the preview ({debug_dump(page, 'create_preview')}).")
    if post_type == "dealer" and DEALER_FEE not in page.inner_text("body"):
        print(f"  [warning] The preview doesn't show the expected {DEALER_FEE} fee.")
    if human_publish:
        # Multi-item posts (multi.py): the tool only builds the draft; David publishes and pays.
        print("\n  The draft is ready in the browser window. Check it over, then click continue/publish")
        print("  and finish paying there.")
        input("  When Craigslist shows 'Thanks for posting' / the receipt, press Enter here. ")
        post_id = _find_post_id(page)
        if post_id:
            return PostResult(True, post_id)
        return PostResult(False, None, "Couldn't read the post id from the page that's open.")
    if dry_run:
        input("  Dry run: stopped at the preview (nothing published). Press Enter to close it.")
        return PostResult(False, message="dry run")

    post_id = _publish_from_preview(page, allow_payment=(post_type == "dealer"))
    if post_id:
        return PostResult(True, post_id)
    path = debug_dump(page, "create_after_publish")
    return PostResult(True, None, f"Published(?) but the post id wasn't on the page ({path}).")


# ---- account postings ------------------------------------------------------------------------

@dataclass
class ClPosting:
    post_id: str
    title: str
    status: str  # active / expired / deleted / flagged / removed / pending / unknown
    actions: set = field(default_factory=set)  # e.g. {"display", "edit", "delete", "renew", "repost"}

    @property
    def is_live(self) -> bool:
        return self.status == "active"


_STATUS_WORDS = ["active", "expired", "deleted", "flagged", "removed", "pending", "draft"]

_ACCOUNT_JS = r"""() => {
  const byId = new Map();
  const idFrom = (s) => { const m = (s || '').match(/(?:manage\/|[?&]postingID=|\/)(\d{8,12})(?:\b|\.html)/); return m ? m[1] : null; };
  const rowOf = (el) => el.closest('tr') || el.closest('li') || el.closest('[class*=posting]') || el.parentElement;
  const add = (id, row, action) => {
    if (!id) return;
    let p = byId.get(id);
    if (!p) { p = { id, rows: new Set(), actions: new Set() }; byId.set(id, p); }
    if (row) p.rows.add(row);
    if (action) p.actions.add(action.trim().toLowerCase());
  };
  document.querySelectorAll('form').forEach((f) => {
    const id = idFrom(f.getAttribute('action'));
    if (!id) return;
    const actionInput = f.querySelector('input[name=action]');
    const btn = f.querySelector('button, input[type=submit]');
    const action = (actionInput && actionInput.value) || (btn && (btn.value || btn.innerText)) || '';
    add(id, rowOf(f), action);
  });
  document.querySelectorAll('a[href]').forEach((a) => {
    const href = a.getAttribute('href');
    const id = idFrom(href);
    if (!id) return;
    const m = href.match(/[?&]action=([a-z]+)/i);
    add(id, rowOf(a), m ? m[1] : null);
  });
  return [...byId.values()].map((p) => {
    const row = [...p.rows][0];
    const text = row ? row.innerText.replace(/\s+/g, ' ').trim() : '';
    let title = '';
    if (row) {
      const t = row.querySelector('.title, td.title, [class*=title] a, a[href*=".html"]');
      title = t ? t.innerText.trim() : '';
    }
    const statusCell = row && row.querySelector('.status, td.status, [class*=status]');
    return { id: p.id, title, status: statusCell ? statusCell.innerText.trim() : '', text, actions: [...p.actions] };
  });
}"""


def _status_from(status_text: str, row_text: str) -> str:
    for source in (status_text, row_text):
        low = (source or "").lower()
        for word in _STATUS_WORDS:
            if word in low:
                return word
    return "unknown"


def read_account_postings(context) -> list[ClPosting]:
    """Every posting on the account's postings page (follows "next" pages). Selectors are
    guesses until the first live run; if nothing is recognized the page is saved for tuning."""
    page = context.new_page()
    postings: dict[str, ClPosting] = {}
    try:
        url: str | None = ACCOUNT_URL
        for _ in range(30):
            if not url:
                break
            page.goto(url, wait_until="domcontentloaded")
            page.wait_for_timeout(1000)
            for raw in page.evaluate(_ACCOUNT_JS):
                actions = {a.split()[0] for a in raw["actions"] if a}
                posting = postings.get(raw["id"]) or ClPosting(raw["id"], raw["title"], _status_from(raw["status"], raw["text"]))
                posting.actions |= actions
                if not posting.title:
                    posting.title = raw["title"]
                postings[raw["id"]] = posting
            nxt = page.locator("a:has-text('next'), a[rel=next]").first
            url = nxt.get_attribute("href") if nxt.count() else None
            if url and url.startswith("/"):
                url = "https://accounts.craigslist.org" + url
        if not postings:
            path = debug_dump(page, "account")
            print(f"  [account] No postings recognized on the account page (saved to {path}).")
        return list(postings.values())
    finally:
        page.close()


# ---- manage actions (delete / renew / repost / edit) ----------------------------------------

_ACTION_WORDS = {
    "delete": re.compile(r"\bdelete\b", re.I),
    "renew": re.compile(r"\brenew\b", re.I),
    "repost": re.compile(r"\brepost\b", re.I),
    "edit": re.compile(r"\bedit\b", re.I),
}
_DONE_WORDS = {
    "delete": re.compile(r"has been deleted|was deleted|\bdeleted\b", re.I),
    "renew": re.compile(r"has been renewed|was renewed|\brenewed\b", re.I),
}


def _click_action(page, action: str) -> bool:
    pattern = _ACTION_WORDS[action]
    candidates = page.locator("button, input[type=submit], a")
    for el in candidates.all():
        try:
            if not el.is_visible():
                continue
            label = (el.inner_text() or el.get_attribute("value") or "").strip()
            if label and pattern.search(label) and len(label) < 40:
                el.click()
                page.wait_for_load_state("domcontentloaded")
                page.wait_for_timeout(1500)
                return True
        except Exception:
            continue
    return False


def manage_action(context, post_id: str, action: str) -> PostResult:
    """delete or renew a posting from its manage page. Clicks a second matching button if
    Craigslist asks to confirm."""
    page = context.new_page()
    try:
        page.goto(MANAGE_URL.format(id=post_id), wait_until="domcontentloaded")
        if not _click_action(page, action):
            return PostResult(False, post_id, f"No '{action}' button on the manage page ({debug_dump(page, f'manage_{action}')}).")
        if not _DONE_WORDS[action].search(page.inner_text("body")):
            _click_action(page, action)  # confirmation step, if any
        if _DONE_WORDS[action].search(page.inner_text("body")):
            return PostResult(True, post_id)
        return PostResult(False, post_id, f"Couldn't confirm the {action} ({debug_dump(page, f'manage_{action}_after')}).")
    finally:
        page.close()


def _finish_edit_flow(page, *, allow_payment: bool) -> str | None:
    """From the edit form through images and preview to publish. Returns the post id shown
    afterwards (for an edit it's the same id; for a repost it's the new one)."""
    if not _submit_edit(page):
        return None
    _pass_location_steps(page)
    if _step(page) == "editimage":
        page.locator("#doneWithImages, button:has-text('done with images')").first.click()
        _wait_for_step_change(page, "editimage", 30)
    if _step(page) == "preview":
        return _publish_from_preview(page, allow_payment=allow_payment)
    return _find_post_id(page)


def edit_posting(context, post_id: str, *, title: str, price: int, body: str) -> PostResult:
    """Edits a live post in place: title, price and description only. Never pays."""
    page = context.new_page()
    try:
        page.goto(MANAGE_URL.format(id=post_id), wait_until="domcontentloaded")
        if not _click_action(page, "edit"):
            return PostResult(False, post_id, f"No 'edit' button ({debug_dump(page, 'manage_edit')}).")
        if _step(page) != "edit":
            _wait_for_step_change(page, _step(page), 15)
        if not page.locator("#PostingTitle").count():
            return PostResult(False, post_id, f"Edit form didn't open ({debug_dump(page, 'manage_edit_form')}).")
        fill_edit_form(page, title=title, price=price, body=body, full=False)
        _finish_edit_flow(page, allow_payment=False)
        live = read_live_post(post_id)
        if live and live.get("title") == title:
            return PostResult(True, post_id)
        return PostResult(False, post_id, f"Edit not confirmed on the live post ({debug_dump(page, 'manage_edit_after')}).")
    finally:
        page.close()


def repost_free(context, post_id: str) -> PostResult:
    """Reposts an expired OWNER post (free). Craigslist gives it a new post id. Refuses to pay
    if a payment page shows up."""
    page = context.new_page()
    try:
        page.goto(MANAGE_URL.format(id=post_id), wait_until="domcontentloaded")
        if not _click_action(page, "repost"):
            return PostResult(False, post_id, f"No 'repost' button ({debug_dump(page, 'manage_repost')}).")
        if page.locator("#PostingTitle").count() or _step(page) == "edit":
            new_id = _finish_edit_flow(page, allow_payment=False)
        else:
            new_id = _find_post_id(page)
        if new_id and new_id != post_id:
            return PostResult(True, new_id)
        return PostResult(False, None, f"Repost not confirmed / new id not found ({debug_dump(page, 'manage_repost_after')}).")
    finally:
        page.close()


# ---- reading a live post (no login) ----------------------------------------------------------

def _codes_for(post_type: str | None) -> list[str]:
    first = CATEGORY_CODES.get(post_type or "", "msg")
    return [first] + [c for c in CATEGORY_CODES.values() if c != first]


def post_url(post_id: str, post_type: str | None = None) -> str:
    """Link to the post. With an unknown post type, checks which category code resolves."""
    if post_type in CATEGORY_CODES:
        return POST_URL.format(code=CATEGORY_CODES[post_type], id=post_id)
    for code in _codes_for(None):
        url = POST_URL.format(code=code, id=post_id)
        try:
            if requests.head(url, headers=BROWSER_HEADERS, timeout=15, allow_redirects=False).status_code in (200, 301, 302):
                return url
        except requests.RequestException:
            break
    return POST_URL.format(code="msg", id=post_id)


def resolve_post_id(text: str) -> str | None:
    """Numeric post id from whatever David pastes: the number itself, a classic link ending in
    /<id>.html, a manage link (accounts/post.craigslist.org/manage/<code>?...), a public
    www.craigslist.org/view/.../<code> link, or just the code. The code also opens the public
    post (www.craigslist.org/view/<code>), whose page shows "post id: N" — seen 2026-12-02."""
    text = (text or "").strip()
    if re.fullmatch(r"\d{8,12}", text):
        return text
    classic = re.search(r"/(\d{8,12})\.html", text)
    if classic:
        return classic.group(1)
    code = re.search(r"/(?:manage|view(?:/d/[^/]+)?)/([A-Za-z0-9]{12,40})(?:[/?#]|$)", text)
    token = code.group(1) if code else (text if re.fullmatch(r"[A-Za-z0-9]{12,40}", text) else None)
    if not token:
        return None
    try:
        resp = requests.get(f"https://www.craigslist.org/view/{token}", headers=BROWSER_HEADERS, timeout=20)
    except requests.RequestException:
        return None
    match = re.search(r"post id:\s*(\d{8,12})", resp.text, re.I) if resp.status_code == 200 else None
    return match.group(1) if match else None


def ask_post_id(prompt: str) -> str:
    """Asks until it gets something that resolves to a post id (or Enter to skip -> '')."""
    while True:
        raw = input(prompt).strip()
        if not raw:
            return ""
        post_id = resolve_post_id(raw)
        if post_id:
            print(f"  Post id {post_id}.")
            return post_id
        print("  Couldn't get a post id from that. Paste the number at the bottom of the post, or the post's link.")


def read_live_post(post_id: str, post_type: str | None = None) -> dict | None:
    """Title and price from the public post page, or None if it isn't up. Tries the post
    type's category code first, then the other one."""
    resp = None
    for code in _codes_for(post_type):
        try:
            resp = requests.get(POST_URL.format(code=code, id=post_id), headers=BROWSER_HEADERS, timeout=20)
        except requests.RequestException:
            return None
        if resp.status_code == 200:
            break
    if resp is None or resp.status_code != 200:
        return None
    html = resp.text
    title_match = re.search(r'id="titletextonly"[^>]*>([^<]*)<', html)
    price_match = re.search(r'class="price"[^>]*>\s*\$([\d,]+)', html)
    if not title_match:
        return None
    from html import unescape
    return {
        "title": unescape(title_match.group(1)).strip(),
        "price": int(price_match.group(1).replace(",", "")) if price_match else None,
    }
