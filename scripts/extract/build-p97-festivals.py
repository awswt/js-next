#!/usr/bin/env python3
"""Deterministically extract the 11 original festival/CNY/Christmas tables for P9.7 WP17."""

from __future__ import annotations

import argparse
import json
import os
import pickle
from pathlib import Path
from typing import Any

EXPECTED_COUNTS: dict[str, int] = {
    "festival_lottery_settings": 5,
    "festival_lottery_item_templates": 767,
    "chinese_new_year_lottery_items": 300,
    "chinese_new_year_lottery_special_items": 23,
    "christmas_lottery_items": 207,
    "christmas_lottery_extra_items": 112,
    "christmas_lottery_gold_costs": 6,
    "christmas_lottery_times_awards": 18,
    "christmas_recharges": 32,
    "christmas_recharge_chests": 128,
    "christmas_shops": 56,
}


def find_pkl(explicit: str | None) -> Path:
    if explicit:
        candidate = Path(explicit).expanduser().resolve()
        if candidate.is_file():
            return candidate
        raise FileNotFoundError(f"explicit pkl not found: {candidate}")
    env_pkl = os.environ.get("DECODED_TABLES_PKL")
    if env_pkl:
        candidate = Path(env_pkl).expanduser().resolve()
        if candidate.is_file():
            return candidate
        raise FileNotFoundError(f"DECODED_TABLES_PKL not found: {candidate}")
    here = Path(__file__).resolve()
    for parent in here.parents:
        candidate = parent / "raw_assets" / "_decoded_tables.pkl"
        if candidate.is_file():
            return candidate
    raise FileNotFoundError("raw_assets/_decoded_tables.pkl not found; pass --pkl")


def default_output() -> Path:
    return Path(__file__).resolve().parents[2] / "data" / "tables" / "seed" / "p97-festivals.json"


def build_payload(source: Path) -> dict[str, Any]:
    with source.open("rb") as handle:
        decoded = pickle.load(handle)
    if not isinstance(decoded, dict):
        raise TypeError("decoded tables pkl must contain a dict")

    tables: dict[str, list[dict[str, Any]]] = {}
    table_counts: dict[str, int] = {}
    missing: list[dict[str, str]] = []
    for table, expected_count in EXPECTED_COUNTS.items():
        raw_rows = decoded.get(table)
        if raw_rows is None:
            missing.append({"table": table, "reason": f"not found in decoded pkl (expected {expected_count} rows)"})
            tables[table] = []
            table_counts[table] = 0
            continue
        if not isinstance(raw_rows, list):
            raise TypeError(f"{table} must be a list")
        if any(not isinstance(row, dict) for row in raw_rows):
            raise TypeError(f"{table} contains a non-object row")
        if len(raw_rows) != expected_count:
            raise ValueError(f"{table}: expected {expected_count} rows, got {len(raw_rows)}")
        tables[table] = raw_rows
        table_counts[table] = len(raw_rows)

    if missing:
        raise ValueError(f"missing required festival tables: {missing}")
    if sum(table_counts.values()) != 1654:
        raise ValueError(f"unexpected WP17 row total: {sum(table_counts.values())}")
    return {
        "schemaVersion": 1,
        "meta": {
            "source": "raw_assets/_decoded_tables.pkl",
            "tableCounts": table_counts,
            "rowTotal": sum(table_counts.values()),
            "missing": missing,
        },
        "tables": tables,
    }


def serialize(payload: dict[str, Any]) -> str:
    return json.dumps(payload, ensure_ascii=False, sort_keys=True, indent=2) + "\n"


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pkl", help="path to raw_assets/_decoded_tables.pkl")
    parser.add_argument("--out", help="output JSON path")
    parser.add_argument("--check", action="store_true", help="exit non-zero if output differs; do not write")
    args = parser.parse_args()
    source = find_pkl(args.pkl)
    output = Path(args.out).resolve() if args.out else default_output()
    content = serialize(build_payload(source))
    if args.check:
        if not output.is_file() or output.read_text(encoding="utf-8") != content:
            print(f"[wp17] output differs: {output}")
            return 1
        print(f"[wp17] deterministic check passed: {output}")
        return 0
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(content, encoding="utf-8", newline="\n")
    payload = json.loads(content)
    print(f"[wp17] wrote {output} ({len(EXPECTED_COUNTS)} tables, {payload['meta']['rowTotal']} rows)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
