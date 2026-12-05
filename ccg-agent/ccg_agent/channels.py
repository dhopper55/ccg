"""Channel queue handlers: listing work for the offline sales channels (OfferUp, Facebook
Marketplace, Craigslist). See ARCHITECTURE.md §3.10.

The agent's main loop drains the queue every `channelPollSeconds` (set in Admin): it claims the
oldest queued event, runs its handler, reports the result, and repeats until the queue is empty.

A handler gets the event and returns a short success message, or raises to fail the event (the
exception message becomes the event's result message in Admin).

Phase 1 (2026-12-05): every handler is a stub. cl_item_update fails on purpose so Requeue can
be tried in Admin.
"""
from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Any, Callable

log = logging.getLogger("ccg_agent.channel")


@dataclass
class ChannelEvent:
    id: str
    type: str
    channel: str
    ccg_number: str
    inventory_item_id: int

    @classmethod
    def from_api(cls, data: dict[str, Any]) -> "ChannelEvent":
        return cls(
            id=str(data["id"]),
            type=str(data["type"]),
            channel=str(data.get("channel") or ""),
            ccg_number=str(data.get("ccgNumber") or ""),
            inventory_item_id=int(data.get("inventoryItemId") or 0),
        )


ChannelHandler = Callable[[ChannelEvent], str]


def _stub(event: ChannelEvent) -> str:
    log.info("Stub: nothing to do yet for %s on %s.", event.type, event.ccg_number)
    return "success"


def _cl_item_update_stub(event: ChannelEvent) -> str:
    raise RuntimeError(f"Simulated Craigslist update failure for {event.ccg_number} (phase 1 stub; requeue to retry).")


# One entry per event type: the "big case statement".
HANDLERS: dict[str, ChannelHandler] = {
    "offerup_item_add": _stub,
    "offerup_item_update": _stub,
    "offerup_item_delete": _stub,
    "fbm_item_add": _stub,
    "fbm_item_update": _stub,
    "fbm_item_delete": _stub,
    "cl_item_add": _stub,
    "cl_item_update": _cl_item_update_stub,
    "cl_item_delete": _stub,
}


def run_event(event: ChannelEvent) -> tuple[bool, str]:
    """Runs one event's handler. Returns (success, message); never raises."""
    handler = HANDLERS.get(event.type)
    if handler is None:
        return False, f"This agent version has no handler for '{event.type}'."
    try:
        return True, handler(event) or "success"
    except Exception as exc:
        log.exception("Channel event %s (%s, %s) failed.", event.id[:8], event.type, event.ccg_number)
        return False, f"{type(exc).__name__}: {exc}"
