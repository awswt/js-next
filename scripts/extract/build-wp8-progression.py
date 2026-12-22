#!/usr/bin/env python3
"""
WP8 progression extractor.

Reads the read-only decoded table pickle and emits a deterministic
data/tables/seed/wp8-progression.json pack. Missing source schemas are
reported in meta.missing; no synthetic rows or fields are invented.
"""
from __future__ import annotations

import json
import os
import pickle
import sys
from collections import Counter
from pathlib import Path
from typing import Any


REPO_ROOT = Path(__file__).resolve().parents[2]
OUTPUT_PATH = REPO_ROOT / "data" / "tables" / "seed" / "wp8-progression.json"

EXPECTED_TABLES: tuple[str, ...] = (
    "general_book_templates",
    "general_book_user_armys",
    "general_star_params",
    "general_star_categorys",
    "general_star_category_names",
    "general_star_classs",
    "general_star_enemy_numbers",
    "general_star_exp_ratios",
    "general_star_level_chances",
    "general_star_challenge_costs",
    "general_star_refresh_costs",
    "general_star_user_armys",
    "general_shengjie_templates",
    "general_shengjie_alls",
    "general_shengjies",
    "general_shengjie_bags",
    "general_shengjie_sets",
    "general_shengjie_lotterys",
    "general_shengjie_lottery_costs",
    "divine_general_star_starts",
    "divine_general_stars",
    "tech_book_copy_settings",
    "general_upgrades",
    "general_upgrade_exp_consumes",
)

# Present in dbdata.dll schema deltas but absent from _decoded_tables.pkl.
OPTIONAL_WP8_TABLES: tuple[str, ...] = (
    "general_shengjie_skill",
    "card_rank_up",
    "general_recruit",
)


def find_source() -> Path:
    env_path = os.environ.get("WP8_TABLES_PKL")
    candidates = [
        Path(env_path) if env_path else None,
        REPO_ROOT.parent.parent / "raw_assets" / "_decoded_tables.pkl",
        REPO_ROOT / "raw_assets" / "_decoded_tables.pkl",
        Path(r"E:\google\workspace\js\raw_assets\_decoded_tables.pkl"),
    ]
    for candidate in candidates:
        if candidate is not None and candidate.is_file():
            return candidate
    raise FileNotFoundError("未找到只读源 raw_assets/_decoded_tables.pkl")


def json_clone(value: Any) -> Any:
    """Round-trip through JSON so the emitted rows are guaranteed serializable."""
    return json.loads(json.dumps(value, ensure_ascii=False, allow_nan=False))


def main() -> int:
    source = find_source()
    with source.open("rb") as handle:
        decoded = pickle.load(handle)

    if not isinstance(decoded, dict):
        raise TypeError("_decoded_tables.pkl 顶层必须是 dict")

    expected_set = set(EXPECTED_TABLES)
    optional_set = set(OPTIONAL_WP8_TABLES)
    discovered = sorted(
        key
        for key in decoded
        if key not in expected_set
        and key not in optional_set
        and (key.startswith("general_shengjie_") or key in optional_set)
    )
    ordered_names = [*EXPECTED_TABLES, *OPTIONAL_WP8_TABLES, *discovered]

    tables: dict[str, list[Any]] = {}
    table_counts: dict[str, int] = {}
    missing: list[dict[str, str]] = []
    missing_fields: dict[str, list[str]] = {}

    for name in ordered_names:
        raw_rows = decoded.get(name)
        if raw_rows is None:
            table_counts[name] = 0
            missing.append(
                {
                    "table": name,
                    "reason": "源 _decoded_tables.pkl 未包含该表（dbdata.dll 差集/未下发）",
                }
            )
            continue
        if not isinstance(raw_rows, list):
            raise TypeError(f"源表 {name} 必须是 list，实际为 {type(raw_rows).__name__}")
        rows = json_clone(raw_rows)
        tables[name] = rows
        table_counts[name] = len(rows)
        if rows and all(isinstance(row, dict) for row in rows):
            presence = Counter(key for row in rows for key in row.keys())
            sparse = sorted(key for key, count in presence.items() if count < len(rows))
            if sparse:
                missing_fields[name] = sparse

    pack = {
        "schemaVersion": 1,
        "meta": {
            "source": "raw_assets/_decoded_tables.pkl",
            "tableCount": len(tables),
            "totalRows": sum(len(rows) for rows in tables.values()),
            "tableCounts": table_counts,
            "missing": missing,
            "missingFields": missing_fields,
        },
        "tables": tables,
    }

    serialized = json.dumps(pack, ensure_ascii=False, indent=2, allow_nan=False) + "\n"
    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    changed = True
    if OUTPUT_PATH.exists():
        changed = OUTPUT_PATH.read_text(encoding="utf-8") != serialized
    if changed:
        OUTPUT_PATH.write_text(serialized, encoding="utf-8", newline="\n")

    summary = {
        "output": str(OUTPUT_PATH.relative_to(REPO_ROOT)).replace("\\", "/"),
        "changed": changed,
        "tableCount": pack["meta"]["tableCount"],
        "totalRows": pack["meta"]["totalRows"],
        "missing": [item["table"] for item in missing],
        "tableCounts": table_counts,
    }
    json.dump(summary, sys.stdout, ensure_ascii=False, indent=2)
    sys.stdout.write("\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
