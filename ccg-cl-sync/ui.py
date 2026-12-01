"""Shared terminal helpers."""
from __future__ import annotations

from rich.console import Console

console = Console()


def choose(prompt: str, options: list[str]) -> str:
    console.print(f"\n[bold]{prompt}[/bold]")
    for n, option in enumerate(options, 1):
        console.print(f"  {n}. {option}")
    while True:
        choice = input("> ").strip()
        if choice.isdigit() and 1 <= int(choice) <= len(options):
            return options[int(choice) - 1]
        console.print(f"Enter 1-{len(options)}.")


def ccg_number(item: dict) -> str:
    return str(item.get("ccgNumber") or item["id"]).upper().removeprefix("CCG-")


def find_items(items: list[dict], wanted: str) -> list[dict]:
    wanted = wanted.strip().upper().removeprefix("CCG-")
    return [i for i in items if str(i["id"]) == wanted or ccg_number(i) == wanted]
