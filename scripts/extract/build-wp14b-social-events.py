#!/usr/bin/env python3
"""Deterministically extract WP14B social, chat, ranking and non-paid event tables.

The source of truth is the decoded reverse-engineering dump
``raw_assets/_decoded_tables.pkl``.  This script never mutates raw assets and only
writes ``data/tables/seed/wp14b-social-events.json``.
"""

from __future__ import annotations

import argparse
import json
import os
import pickle
from pathlib import Path
from typing import Any


EXPECTED_COUNTS: dict[str, int] = {
    # Friend / chat
    "buddy_events": 9,
    "buddy_list_levels": 4,
    "friend_lottery_levels": 5,
    "friend_lottery_items": 135,
    "friend_lottery_chest_amounts": 41,
    "chat_channels": 10,
    "emote_codes": 24,
    # Seven-day / newcomer / growth
    "seven_days_login_bonuss": 7,
    "seven_days_login_bonus_news": 7,
    "newbie_days_awards": 7,
    "newbie_exchange_awards": 4,
    "newbie_levelup_awards": 6,
    "newbie_general_awards": 2,
    "level_awards": 21,
    "day_awards": 7,
    "everyday_logins": 343,
    # Registration
    "register_awards": 7,
    "register_award_templates": 60,
    "register_award_new_templates": 54,
    "register_award_news": 7,
    # Online / lottery / return / new-year / cumulative checkin
    "online_awards_templates": 7,
    "online_lottery_templates": 5,
    "online_lottery_items": 240,
    "online_lottery_ranks": 4,
    "weekend_lotterys": 8,
    "return_gifts": 9,
    "newyear_checkins": 21,
    "newyear_checkin_awards": 63,
    "newyear_return_gifts": 4,
    "checkin_awards": 30,
    "checkin_award_onces": 150,
    # Rank
    "daily_ranking_awards": 20,
    "daily_ranking_requirements": 25,
    "daily_ranking_type_chances": 7,
    "daily_ranking_gold_type_chances": 6,
    "daily_ranking_type_regulars": 5,
    # Shared server clock
    "calendars": 14,
    "event_descs": 5,
    "event_timers": 5,
}

# Original runtime state only: there is no standalone client config row in the 551-table dump.
STATE_ONLY_TABLES: dict[str, str] = {
    "newbie_enchant_award": "角色状态 _character_newbie_enchant_award，非 551 张静态配置表；由服务端状态持久化",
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
    return Path(__file__).resolve().parents[2] / "data" / "tables" / "seed" / "wp14b-social-events.json"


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
            missing.append(
                {
                    "table": table,
                    "reason": f"not found in decoded pkl (expected {expected_count} rows)",
                }
            )
            tables[table] = []
            table_counts[table] = 0
            continue
        if not isinstance(raw_rows, list):
            raise TypeError(f"{table} must be a list")
        if any(not isinstance(row, dict) for row in raw_rows):
            raise TypeError(f"{table} contains a non-object row")
        if len(raw_rows) != expected_count:
            raise ValueError(
                f"{table}: expected {expected_count} rows, got {len(raw_rows)}"
            )
        # Keep source order: several ratio/chance rows are ordered arrays without a sortable rank key.
        tables[table] = raw_rows
        table_counts[table] = len(raw_rows)

    for table, reason in STATE_ONLY_TABLES.items():
        if table not in decoded:
            missing.append({"table": table, "reason": reason})
        else:
            raise ValueError(f"{table} unexpectedly exists in decoded pkl; promote it to EXPECTED_COUNTS")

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
    parser.add_argument(
        "--check",
        action="store_true",
        help="exit non-zero if the output file is missing or differs; do not write",
    )
    args = parser.parse_args()

    source = find_pkl(args.pkl)
    output = Path(args.out).resolve() if args.out else default_output()
    content = serialize(build_payload(source))

    if args.check:
        if not output.is_file() or output.read_text(encoding="utf-8") != content:
            print(f"[wp14b] output differs: {output}")
            return 1
        print(f"[wp14b] deterministic check passed: {output}")
        return 0

    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(content, encoding="utf-8", newline="\n")
    payload = json.loads(content)
    print(
        f"[wp14b] wrote {output} ({len(EXPECTED_COUNTS)} tables, "
        f"{payload['meta']['rowTotal']} rows, {len(payload['meta']['missing'])} state-only/missing)"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
