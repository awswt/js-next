#!/usr/bin/env python3
"""Deterministically extract Phase 9.7 WP16 limited-shop tables.

The source ``raw_assets/_decoded_tables.pkl`` is strictly read-only.  This
script emits the complete ``shop_limits`` (3,774 waves) and
``shop_limit_items`` (15,096 items) tables to
``data/tables/seed/p97-limited-shops.json`` in stable key order.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import pickle
from pathlib import Path
from typing import Any


JS_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_OUTPUT = JS_ROOT / "data" / "tables" / "seed" / "p97-limited-shops.json"
EXPECTED_COUNTS = {"shop_limits": 3774, "shop_limit_items": 15096}

_PKL_CANDIDATES = [
    Path(os.environ["P97_LIMITED_SHOPS_PKL"]) if os.environ.get("P97_LIMITED_SHOPS_PKL") else None,
    JS_ROOT.parent / "raw_assets" / "_decoded_tables.pkl",
    JS_ROOT.parents[1] / "raw_assets" / "_decoded_tables.pkl" if len(JS_ROOT.parents) > 1 else None,
    Path(r"E:\google\workspace\js\raw_assets\_decoded_tables.pkl"),
]
DEFAULT_SOURCE = next(
    (candidate for candidate in _PKL_CANDIDATES if candidate and candidate.is_file()),
    Path(r"E:\google\workspace\js\raw_assets\_decoded_tables.pkl"),
)


def _int(row: dict[str, Any], key: str, *, table: str, optional: bool = False) -> int | None:
    value = row.get(key)
    if value is None and optional:
        return None
    if isinstance(value, bool) or not isinstance(value, int):
        raise ValueError(f"{table}.{key} must be an integer, got {value!r}")
    return value


def _normalize_limits(rows: Any) -> list[dict[str, int]]:
    if not isinstance(rows, list):
        raise ValueError("shop_limits must be a list")
    out: list[dict[str, int]] = []
    seen: set[int] = set()
    for raw in rows:
        if not isinstance(raw, dict):
            raise ValueError("shop_limits row must be an object")
        row_id = _int(raw, "id", table="shop_limits")
        start = _int(raw, "start_time", table="shop_limits")
        end = _int(raw, "end_time", table="shop_limits")
        assert row_id is not None and start is not None and end is not None
        if row_id <= 0 or start <= 0 or end <= start:
            raise ValueError(f"shop_limits row {row_id} has invalid id/window")
        if row_id in seen:
            raise ValueError(f"duplicate shop_limits.id: {row_id}")
        seen.add(row_id)
        out.append({"id": row_id, "start_time": start, "end_time": end})
    out.sort(key=lambda row: row["id"])
    return out


def _normalize_items(rows: Any, limit_ids: set[int]) -> list[dict[str, int]]:
    if not isinstance(rows, list):
        raise ValueError("shop_limit_items must be a list")
    out: list[dict[str, int]] = []
    seen: set[int] = set()
    for raw in rows:
        if not isinstance(raw, dict):
            raise ValueError("shop_limit_items row must be an object")
        row_id = _int(raw, "id", table="shop_limit_items")
        shop_limit_id = _int(raw, "idshop_limit", table="shop_limit_items")
        treasure_type = _int(raw, "treasure_type", table="shop_limit_items")
        param0 = _int(raw, "param0", table="shop_limit_items", optional=True)
        param1 = _int(raw, "param1", table="shop_limit_items")
        price = _int(raw, "price", table="shop_limit_items")
        original_price = _int(raw, "original_price", table="shop_limit_items")
        quality = _int(raw, "quality", table="shop_limit_items")
        assert (
            row_id is not None
            and shop_limit_id is not None
            and treasure_type is not None
            and param1 is not None
            and price is not None
            and original_price is not None
            and quality is not None
        )
        if row_id <= 0 or shop_limit_id <= 0 or treasure_type <= 0 or param1 < 0 or price <= 0:
            raise ValueError(f"shop_limit_items row {row_id} has invalid numeric fields")
        if original_price < price or quality <= 0:
            raise ValueError(f"shop_limit_items row {row_id} has invalid price/quality")
        if row_id in seen:
            raise ValueError(f"duplicate shop_limit_items.id: {row_id}")
        if shop_limit_id not in limit_ids:
            raise ValueError(
                f"shop_limit_items row {row_id} references missing wave {shop_limit_id}"
            )
        seen.add(row_id)
        normalized: dict[str, int] = {
            "id": row_id,
            "idshop_limit": shop_limit_id,
            "treasure_type": treasure_type,
            "param1": param1,
            "price": price,
            "original_price": original_price,
            "quality": quality,
        }
        if param0 is not None:
            normalized["param0"] = param0
        out.append(normalized)
    out.sort(key=lambda row: row["id"])
    return out


def build_payload(source: Path) -> dict[str, Any]:
    source_bytes = source.read_bytes()
    decoded = pickle.loads(source_bytes)
    if not isinstance(decoded, dict):
        raise ValueError("decoded tables root must be a dict")
    missing = [name for name in EXPECTED_COUNTS if name not in decoded]
    if missing:
        raise ValueError(f"source pickle is missing required tables: {missing}")

    limits = _normalize_limits(decoded["shop_limits"])
    limit_ids = {row["id"] for row in limits}
    items = _normalize_items(decoded["shop_limit_items"], limit_ids)
    for table, expected in EXPECTED_COUNTS.items():
        actual = len(decoded[table])
        if actual != expected:
            raise ValueError(f"{table} expected {expected} rows, got {actual}")
    counts = {"shop_limits": len(limits), "shop_limit_items": len(items)}
    if counts != EXPECTED_COUNTS:
        raise ValueError(f"normalized row counts mismatch: {counts}")

    items_per_wave: dict[int, int] = {}
    for item in items:
        items_per_wave[item["idshop_limit"]] = items_per_wave.get(item["idshop_limit"], 0) + 1
    if set(items_per_wave) != limit_ids:
        raise ValueError("every shop_limits wave must own at least one item")
    if set(items_per_wave.values()) != {4}:
        raise ValueError(f"unexpected items-per-wave distribution: {sorted(set(items_per_wave.values()))}")

    durations = {row["end_time"] - row["start_time"] for row in limits}
    if durations != {86400}:
        raise ValueError(f"unexpected shop_limits durations: {sorted(durations)}")
    ordered = sorted(limits, key=lambda row: row["start_time"])
    if any(
        ordered[index]["end_time"] != ordered[index + 1]["start_time"]
        for index in range(len(ordered) - 1)
    ):
        raise ValueError("shop_limits waves are expected to be contiguous")

    return {
        "version": 1,
        "source": "raw_assets/_decoded_tables.pkl",
        "meta": {
            "wp": "WP16",
            "generator": "scripts/extract/build-p97-limited-shops.py",
            "sourceTableCount": len(decoded),
            "sourceSha256": hashlib.sha256(source_bytes).hexdigest(),
            "requestedTableCount": 2,
            "extractedTableCount": 2,
            "rowTotal": sum(counts.values()),
            "tableCounts": counts,
            "firstWaveId": ordered[0]["id"],
            "lastWaveId": ordered[-1]["id"],
            "firstWaveStartSeconds": ordered[0]["start_time"],
            "lastWaveEndSeconds": ordered[-1]["end_time"],
            "waveDurationSeconds": 86400,
            "itemsPerWave": 4,
        },
        "tables": {
            "shop_limit_items": items,
            "shop_limits": limits,
        },
    }


def serialized(payload: dict[str, Any]) -> str:
    return json.dumps(payload, ensure_ascii=False, indent=2, sort_keys=True) + "\n"


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pkl", type=Path, default=DEFAULT_SOURCE, help="decoded tables pickle")
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT, help="seed JSON output")
    parser.add_argument(
        "--check",
        action="store_true",
        help="verify the output is byte-identical instead of writing it",
    )
    args = parser.parse_args()

    payload = build_payload(args.pkl.expanduser().resolve())
    text = serialized(payload)
    output = args.output.expanduser().resolve()
    if args.check:
        current = output.read_text(encoding="utf-8") if output.exists() else None
        if current != text:
            raise SystemExit(f"stale output: {output}")
        print(f"OK {output} ({len(text.encode('utf-8'))} bytes, idempotent)")
        return 0

    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(text, encoding="utf-8", newline="\n")
    print(
        f"Wrote {output}: {payload['meta']['rowTotal']} rows "
        f"({payload['meta']['tableCounts']})"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
