"""Thin HTTP client for CCG's Worker API — the Craigslist subset.

Same approach as ccg-fbm-sync/ccg_client.py: logs in fresh each run, session cookie in memory
only. CL writes go only through the Step 1 endpoints (workers/listing-evaluator/src/inventory/
craigslist.ts): cl-link, cl-remove, cl-mark-sold, cl-exclude, cl-include, /api/cl-ignore-list.
"""
from __future__ import annotations

import os
from pathlib import Path

import requests
from dotenv import load_dotenv

HERE = Path(__file__).parent
# Own .env first; fall back to the FBM tool's so the CCG login lives in one place.
load_dotenv(HERE / ".env")
load_dotenv(HERE.parent / "ccg-fbm-sync" / ".env")


class CCGClient:
    def __init__(self) -> None:
        self.base_url = os.environ["CCG_BASE_URL"].rstrip("/")
        self.username = os.environ["CCG_USERNAME"]
        self.password = os.environ["CCG_PASSWORD"]
        self.session = requests.Session()
        self._logged_in = False

    def _ensure_login(self) -> None:
        if self._logged_in:
            return
        resp = self.session.post(
            f"{self.base_url}/api/login",
            json={"username": self.username, "password": self.password},
            timeout=30,
        )
        resp.raise_for_status()
        self._logged_in = True

    def _get(self, path: str, params: dict | None = None, timeout: int = 60) -> requests.Response:
        """GET with retries: a slow connection shouldn't end a run (seen 2026-12-01 on bad wifi)."""
        self._ensure_login()
        for attempt in range(3):
            try:
                return self.session.get(f"{self.base_url}{path}", params=params, timeout=timeout)
            except (requests.ConnectionError, requests.Timeout):
                if attempt == 2:
                    raise
        raise AssertionError("unreachable")

    def _post(self, path: str, body: dict | None = None) -> dict:
        """POST with a retry on a dropped keep-alive connection (browser steps can leave the
        pooled connection idle long enough for the server to close it — seen in ccg-fbm-sync)."""
        self._ensure_login()
        resp = None
        for attempt in range(3):
            try:
                resp = self.session.post(f"{self.base_url}{path}", json=body or {}, timeout=30)
                break
            except (requests.ConnectionError, requests.Timeout):
                if attempt == 2:
                    raise
        assert resp is not None
        if resp.status_code >= 400:
            raise RuntimeError(f"POST {path} failed: {resp.status_code} {resp.text[:300]}")
        return resp.json()

    # ---- inventory reads -------------------------------------------------------------------

    def get_all_inventory(self) -> list[dict]:
        self._ensure_login()
        page, limit, records = 1, 100, []
        while True:
            resp = self._get("/api/inventory", params={"active": "all", "page": page, "limit": limit}, timeout=90)
            resp.raise_for_status()
            data = resp.json()
            batch = data.get("records", [])
            records.extend(batch)
            total_pages = data.get("totalPages")
            if (total_pages is not None and page >= total_pages) or (total_pages is None and len(batch) < limit):
                break
            page += 1
        return records

    def get_item(self, item_id) -> dict:
        """Full edit-form record (GET /api/inventory/:id)."""
        resp = self._get(f"/api/inventory/{item_id}")
        if resp.status_code >= 400:
            raise RuntimeError(f"get item {item_id} failed: {resp.status_code} {resp.text[:200]}")
        data = resp.json()
        return data.get("record", data)

    def public_image_urls(self, record: dict) -> list[str]:
        """Non-private images in display order. Private ones (serials, receipts) never go out."""
        images = record.get("images") or []
        if images:
            urls = [img.get("url") for img in images if img.get("url") and not img.get("isPrivate")]
        else:
            urls = record.get("imageUrls") or []
        return [u if u.startswith("http") else f"{self.base_url}{u}" for u in urls]

    # ---- Craigslist link -------------------------------------------------------------------

    def link(self, item_id, cl_listing_id: str, post_type: str) -> dict:
        return self._post(f"/api/inventory/{item_id}/cl-link", {"clListingId": cl_listing_id, "clPostType": post_type})

    def unlink(self, item_id) -> dict:
        return self._post(f"/api/inventory/{item_id}/cl-remove")

    def relink(self, item_id, cl_listing_id: str, post_type: str) -> dict:
        """After a repost (new post id): clear the old link, then link the new id."""
        self.unlink(item_id)
        return self.link(item_id, cl_listing_id, post_type)

    def mark_sold(self, item_id, sell_notes: str = "Marked sold via ccg-cl-sync tool.") -> dict:
        return self._post(f"/api/inventory/{item_id}/cl-mark-sold", {"sellNotes": sell_notes})

    def exclude(self, item_id) -> dict:
        return self._post(f"/api/inventory/{item_id}/cl-exclude")

    def include(self, item_id) -> dict:
        return self._post(f"/api/inventory/{item_id}/cl-include")

    def ignored_ids(self) -> set[str]:
        resp = self._get("/api/cl-ignore-list")
        resp.raise_for_status()
        return {r["clListingId"] for r in resp.json().get("records", [])}

    def ignore(self, cl_listing_id: str, note: str | None = None) -> dict:
        return self._post("/api/cl-ignore-list", {"clListingId": cl_listing_id, "note": note})

    def admin_url(self, item_id) -> str:
        return f"{self.base_url}/admin/inventory-item?id={item_id}"
