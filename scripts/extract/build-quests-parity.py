#!/usr/bin/env python3
"""Extract WP5 quest/activity/title tables from the decoded original client tables.

The source pickle is opened read-only. Output is deterministic JSON so repeated
runs produce byte-identical files (idempotent extraction).
"""

from __future__ import annotations

import json
import os
import pickle
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[2]
SEED_PATH = REPO_ROOT / "data" / "tables" / "seed" / "quests-parity.json"
DEFAULT_PKL = Path(r"E:\google\workspace\js\raw_assets\_decoded_tables.pkl")
PKL_PATH = Path(os.environ.get("DECODED_TABLES_PKL", DEFAULT_PKL))

TABLE_SPECS: tuple[tuple[str, str, str], ...] = (
    ("quests", "quests", "quests"),
    ("quest_types", "quest_types", "questTypes"),
    ("quest_rewards", "quest_rewards", "questRewards"),
    ("quest_condition_types", "quest_condition_types", "questConditionTypes"),
    ("quest_refresh_types", "quest_refresh_types", "questRefreshTypes"),
    ("quest_reqire_types", "quest_reqire_types", "questRequireTypes"),
    ("newbie_quests", "newbie_quests", "newbieQuests"),
    ("newbie_quest_types", "newbie_quest_types", "newbieQuestTypes"),
    ("activitys", "activitys", "activitys"),
    ("activity_quest_templates", "activity_quest_templates", "activityQuestTemplates"),
    ("activity_ranks", "activity_ranks", "activityRanks"),
    ("activity_rewards", "activity_rewards", "activityRewards"),
    ("activity_rewardrates", "activity_rewardrates", "activityRewardRates"),
    ("activity_treasures", "activity_treasures", "activityTreasures"),
    ("achievements", "achievements", "achievements"),
)

EXPECTED_COUNTS: dict[str, int] = {
    "quests": 159,
    "quest_types": 8,
    "quest_rewards": 166,
    "quest_condition_types": 63,
    "quest_refresh_types": 12,
    "quest_reqire_types": 3,
    "newbie_quests": 22,
    "newbie_quest_types": 12,
    "activitys": 24,
    "activity_quest_templates": 21,
    "activity_ranks": 4,
    "activity_rewards": 6,
    "activity_rewardrates": 110,
    "activity_treasures": 6,
    "achievements": 14,
}


def _sort_rows(table: str, rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    def sort_key(row: dict[str, Any]) -> tuple[int, str]:
        for key in ("id", "idnewbie_quest", "idnewbie_quest_type", "idachievement"):
            value = row.get(key)
            if isinstance(value, int):
                return (value, "")
        return (0, json.dumps(row, ensure_ascii=False, sort_keys=True))

    return sorted(rows, key=sort_key)


def build_payload(tables: dict[str, Any]) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "schemaVersion": 1,
        "source": "_decoded_tables.pkl (read-only)",
        "counts": {},
    }
    for source_key, _raw_key, output_key in TABLE_SPECS:
        rows = tables.get(source_key, [])
        if not isinstance(rows, list):
            raise TypeError(f"{source_key} must be a list, got {type(rows).__name__}")
        expected = EXPECTED_COUNTS[source_key]
        if len(rows) != expected:
            raise ValueError(f"{source_key}: expected {expected} rows, got {len(rows)}")
        payload[output_key] = _sort_rows(source_key, rows)
        payload["counts"][output_key] = len(rows)
    return payload


def save_if_changed(path: Path, payload: dict[str, Any]) -> bool:
    serialized = json.dumps(payload, ensure_ascii=False, indent=2) + "\n"
    if path.exists() and path.read_text(encoding="utf-8") == serialized:
        return False
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(serialized, encoding="utf-8", newline="\n")
    return True


def main() -> int:
    with PKL_PATH.open("rb") as handle:
        decoded = pickle.load(handle)
    if not isinstance(decoded, dict):
        raise TypeError("decoded tables pickle must contain a mapping")
    payload = build_payload(decoded)
    changed = save_if_changed(SEED_PATH, payload)
    status = "wrote" if changed else "unchanged"
    print(f"WP5 quests parity seed {status}: {SEED_PATH}")
    print("counts:", ", ".join(f"{key}={value}" for key, value in payload["counts"].items()))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
