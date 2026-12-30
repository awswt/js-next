#!/usr/bin/env python3
"""
WP8 progression extractor.

Reads the read-only decoded device JSON tables and emits a deterministic
data/tables/seed/wp8-progression.json pack. Missing source schemas are
reported in meta.missing; no synthetic rows or fields are invented.
Tables carried from the previous seed (device JSON 缺失) are listed in
meta.carried_from_previous_seed so their provenance stays explicit.
"""
from __future__ import annotations

import json
import sys
from collections import Counter
from pathlib import Path
from typing import Any

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from lib.origin_tables import (  # noqa: E402
    SOURCE_LABEL,
    list_tables,
    load_table,
    resolve_origin_dir,
    table_exists,
)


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
    "orange_soul_exchanges",
)

# Present in dbdata.dll schema deltas but absent from the decoded device JSON tables.
OPTIONAL_WP8_TABLES: tuple[str, ...] = (
    "general_shengjie_skill",
    "card_rank_up",
    "general_recruit",
)

# 已解码 device JSON 缺失、但线上服务（WP8 神将培养/兑换/将星/将星录）读取的表：
# 沿用上一版已合入 main 的 seed 包内容（来源为早先解码产物，非合成行），避免重新生成时丢表。
LEGACY_SEED_CARRYOVER_TABLES: tuple[str, ...] = (
    "general_book_guards",
    "divine_trial_stages",
    "divine_general_settings",
    "divine_general_training",
)


def find_source() -> Path:
    return resolve_origin_dir()


def json_clone(value: Any) -> Any:
    """Round-trip through JSON so the emitted rows are guaranteed serializable."""
    return json.loads(json.dumps(value, ensure_ascii=False, allow_nan=False))


def main() -> int:
    origin = find_source()
    available = set(list_tables(origin))

    expected_set = set(EXPECTED_TABLES)
    optional_set = set(OPTIONAL_WP8_TABLES)
    discovered = sorted(
        key
        for key in available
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
        if not table_exists(name, origin):
            table_counts[name] = 0
            missing.append(
                {
                    "table": name,
                    "reason": "已解码 device JSON 未包含该表（dbdata.dll 差集/未下发）",
                }
            )
            continue
        raw_rows = load_table(name, origin)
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

    carried: list[str] = []
    if OUTPUT_PATH.exists():
        try:
            previous = json.loads(OUTPUT_PATH.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            previous = {}
        previous_tables = previous.get("tables") if isinstance(previous, dict) else None
        previous_meta = previous.get("meta") if isinstance(previous, dict) else None
        if isinstance(previous_tables, dict):
            for name in LEGACY_SEED_CARRYOVER_TABLES:
                if name in tables or not isinstance(previous_tables.get(name), list):
                    continue
                tables[name] = previous_tables[name]
                table_counts[name] = len(previous_tables[name])
                carried.append(name)
                if isinstance(previous_meta, dict):
                    pf = previous_meta.get("missingFields")
                    if isinstance(pf, dict) and name in pf:
                        missing_fields[name] = pf[name]

    pack = {
        "schemaVersion": 1,
        "meta": {
            "source": SOURCE_LABEL,
            "tableCount": len(tables),
            "totalRows": sum(len(rows) for rows in tables.values()),
            "tableCounts": table_counts,
            "missing": missing,
            "missingFields": missing_fields,
            # 从旧 seed 沿用的 4 张 device 缺失表（真源待确认，不伪造来源）
            # ref: audit/bugs/2026-12-30-special-feat-backlog-v2-parity-closure-independent-audit.md P2-20
            "carried_from_previous_seed": carried,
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
