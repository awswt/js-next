#!/usr/bin/env python3
"""Deterministically extract the 29 Phase 9.7 commercialization/event tables.

The read-only source is the decoded device JSON (``js-origin/extracted/tables/device``).  Running this
script twice must produce byte-identical JSON under
``data/tables/seed/p97-monetization-events.json``.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from lib.origin_tables import (  # noqa: E402
    SOURCE_LABEL,
    load_table,
    resolve_origin_dir,
    source_sha256,
)


EXPECTED_COUNTS: dict[str, int] = {
    "first_recharge_awards": 9,
    "first_recharge_award_news": 9,
    "first_order_bonuss": 8,
    "fund_templates": 2,
    "fund_returns": 32,
    "fund_return_olds": 32,
    "gift_bags": 5,
    "gift_bag_items": 25,
    "gift_bag_olds": 5,
    "gift_bag_item_olds": 22,
    "gift_templates": 28,
    "gift_template_bonuss": 107,
    "recharge_activity_golds": 48,
    "recharge_activity_items": 30,
    "recharge_activity_packages": 195,
    "recharge_activity_singles": 4,
    "consume_activity_templates": 6,
    "consume_activity_bonuss": 12,
    "cost_times_templates": 108,
    "cost_times_bonuss": 126,
    "gold_consume_lotterys": 8,
    "groupon_templates": 11,
    "groupon_new_templates": 40,
    "packgeneral_shops": 1,
    "packgeneral_times": 1,
    "sp_general_event_settings": 2,
    "sp_general_event_type_chances": 4,
    "lottery_event_settings": 1,
    "lottery_event_type_chances": 4,
}

EXPECTED_ROW_TOTAL = 885


def find_source_dir(explicit: str | None) -> Path:
    return resolve_origin_dir(explicit)


def default_output() -> Path:
    return (
        Path(__file__).resolve().parents[2]
        / "data"
        / "tables"
        / "seed"
        / "p97-monetization-events.json"
    )


def build_payload(source: Path) -> dict[str, Any]:
    origin = resolve_origin_dir(source)

    tables: dict[str, list[dict[str, Any]]] = {}
    table_counts: dict[str, int] = {}
    for table, expected_count in EXPECTED_COUNTS.items():
        raw_rows = load_table(table, origin)
        if len(raw_rows) != expected_count:
            raise ValueError(
                f"{table}: expected {expected_count} rows, got {len(raw_rows)}"
            )
        # Row order is semantic for chance tables and mirrored legacy tables;
        # preserve the decoder order exactly.
        tables[table] = raw_rows
        table_counts[table] = len(raw_rows)

    row_total = sum(table_counts.values())
    if row_total != EXPECTED_ROW_TOTAL:
        raise ValueError(
            f"expected {EXPECTED_ROW_TOTAL} total rows, got {row_total}"
        )

    return {
        "schemaVersion": 1,
        "meta": {
            "source": SOURCE_LABEL,
            "sourceSha256": source_sha256(origin),
            "tableCount": len(EXPECTED_COUNTS),
            "tableCounts": table_counts,
            "rowTotal": row_total,
        },
        "tables": tables,
    }


def serialize(payload: dict[str, Any]) -> str:
    return json.dumps(payload, ensure_ascii=False, sort_keys=True, indent=2) + "\n"


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pkl", help=f"decoded device JSON dir (default {SOURCE_LABEL})")
    parser.add_argument("--out", help="output JSON path")
    parser.add_argument(
        "--check",
        action="store_true",
        help="exit non-zero when the output differs; never write",
    )
    args = parser.parse_args()

    source = find_source_dir(args.pkl)
    output = Path(args.out).resolve() if args.out else default_output()
    content = serialize(build_payload(source))

    if args.check:
        if not output.is_file() or output.read_text(encoding="utf-8") != content:
            print(f"[p97-monetization] output differs: {output}")
            return 1
        print(f"[p97-monetization] deterministic check passed: {output}")
        return 0

    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(content, encoding="utf-8", newline="\n")
    payload = json.loads(content)
    print(
        f"[p97-monetization] wrote {output} "
        f"(29 tables, {payload['meta']['rowTotal']} rows)"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
