#!/usr/bin/env python3
"""
WP9 武将成长与门派系统确定性提取脚本。

只读输入：
  <workspace>/raw_assets/_decoded_tables.pkl
输出：
  <repo>/data/tables/seed/wp9-hero-systems.json

约定：
- 不伪造缺失表/字段；缺失项统一写入 meta.missingTables / meta.missingFields。
- 行顺序与对象键顺序稳定，二次执行若内容一致不会改写文件，保证 git diff = 0。
- 保留原表英文字段名与原始数值，不做猜测性补列。
"""

from __future__ import annotations

import json
import math
import os
import pickle
import sys
from pathlib import Path
from typing import Any


REPO_ROOT = Path(__file__).resolve().parents[2]
WORKSPACE_ROOT = REPO_ROOT.parents[1] if REPO_ROOT.parent.name == "worktrees" else REPO_ROOT.parent
DEFAULT_PKL = WORKSPACE_ROOT / "raw_assets" / "_decoded_tables.pkl"
PKL_PATH = Path(os.environ.get("WP9_PKL_PATH", str(DEFAULT_PKL)))
OUTPUT_PATH = REPO_ROOT / "data" / "tables" / "seed" / "wp9-hero-systems.json"


# 34 张 WP9 原版表。requiredFields 仅用于报告“表内关键字段缺失”，不用于补值。
EXPECTED_TABLES: dict[str, tuple[str, ...]] = {
    "general_groups": ("id", "idgroup", "idgen"),
    "general_group_bonuss": ("id",),
    "reputations": ("money", "level"),
    "rank_templates": ("id", "name"),
    "factions": ("contribution_limit", "level"),
    "faction_sides": ("id", "name"),
    "faction_drops": ("id", "faction_side"),
    "talent_templates": ("id", "armyid", "rank"),
    "talent_params": ("id", "cost"),
    "general_quests": ("id", "idgeneral"),
    "general_quest_conditions": ("id", "condition_type"),
    "general_quest_condition_types": ("id", "desc"),
    "general_quest_rewards": ("id", "idgeneral_quest"),
    "premium_quests": ("id", "need_treasure", "award_treasure"),
    "premium_quest_news": ("id",),
    "premium_general_quests": ("idgeneral_template",),
    "premium_purple_gens": ("num", "type", "amount"),
    "purple_gen_frees": ("origin", "idgeneral_template"),
    "general_recruit_costs": ("idcost_type", "desc"),
    "orange_soul_exchanges": ("id", "orange_cost"),
    "general_soul_gate_descs": ("id", "name"),
    "general_soul_grow_modes": ("grow_mode", "cost"),
    "general_soul_grow_rates": ("rate",),
    "general_soul_level_rates": ("idgeneral_soul_level",),
    "general_soul_start_modes": ("type", "price"),
    "general_soul_type_rates": ("soul_gather_level",),
    "training_classs": ("id", "name"),
    "training_events": ("id", "level", "type"),
    "training_slot_buys": ("slot",),
    "training_template_exps": ("idtraining_template", "level", "experience"),
    "training_templates": ("id", "name"),
    "training_types": ("id", "name"),
    "meditation_exps": ("id", "exp"),
    "general_patrol_templates": ("level",),
}

REQUESTED_ALIASES = {
    "condition_types": "general_quest_condition_types",
    "rewards": "general_quest_rewards",
    "general_soul_*": [
        "general_soul_gate_descs",
        "general_soul_grow_modes",
        "general_soul_grow_rates",
        "general_soul_level_rates",
        "general_soul_start_modes",
        "general_soul_type_rates",
    ],
    "training_*": [
        "training_classs",
        "training_events",
        "training_slot_buys",
        "training_template_exps",
        "training_templates",
        "training_types",
    ],
}


def _normalize_value(value: Any, path: str) -> Any:
    if value is None or isinstance(value, (str, bool, int)):
        return value
    if isinstance(value, float):
        if not math.isfinite(value):
            raise ValueError(f"非有限浮点数 {path}: {value!r}")
        return value
    if isinstance(value, list):
        return [_normalize_value(item, f"{path}[{index}]") for index, item in enumerate(value)]
    if isinstance(value, dict):
        return {
            str(key): _normalize_value(value[key], f"{path}.{key}")
            for key in sorted(value.keys(), key=str)
        }
    raise TypeError(f"不支持的 pickle 值类型 {path}: {type(value).__name__}")


def _row_sort_key(row: dict[str, Any]) -> tuple[int, float, str]:
    candidates = [row.get("id"), row.get("level"), row.get("idcost_type")]
    for value in candidates:
        if isinstance(value, bool):
            continue
        if isinstance(value, int):
            return (0, float(value), json.dumps(row, ensure_ascii=False, sort_keys=True, separators=(",", ":")))
        if isinstance(value, str) and value.strip().lstrip("-").isdigit():
            return (0, float(int(value)), json.dumps(row, ensure_ascii=False, sort_keys=True, separators=(",", ":")))
    return (1, 0.0, json.dumps(row, ensure_ascii=False, sort_keys=True, separators=(",", ":")))


def build_payload() -> dict[str, Any]:
    if not PKL_PATH.exists():
        raise FileNotFoundError(f"找不到只读配置表 pickle：{PKL_PATH}")
    with PKL_PATH.open("rb") as handle:
        decoded = pickle.load(handle)
    if not isinstance(decoded, dict):
        raise TypeError("_decoded_tables.pkl 顶层必须是 dict")

    tables: dict[str, list[dict[str, Any]]] = {}
    table_counts: dict[str, int] = {}
    table_columns: dict[str, list[str]] = {}
    missing_tables: list[str] = []
    missing_fields: dict[str, list[str]] = {}

    for table_name, required_fields in EXPECTED_TABLES.items():
        raw_rows = decoded.get(table_name)
        if raw_rows is None:
            missing_tables.append(table_name)
            continue
        if not isinstance(raw_rows, list):
            raise TypeError(f"表 {table_name} 不是 list，而是 {type(raw_rows).__name__}")

        normalized_rows: list[dict[str, Any]] = []
        for index, raw_row in enumerate(raw_rows):
            if not isinstance(raw_row, dict):
                raise TypeError(f"表 {table_name}[{index}] 不是 dict")
            normalized_rows.append(
                {
                    str(key): _normalize_value(raw_row[key], f"{table_name}[{index}].{key}")
                    for key in sorted(raw_row.keys(), key=str)
                    if raw_row.get(key) is not None
                }
            )
        normalized_rows.sort(key=_row_sort_key)
        tables[table_name] = normalized_rows
        table_counts[table_name] = len(normalized_rows)
        table_columns[table_name] = sorted(
            {column for row in normalized_rows for column in row.keys()}
        )

        absent = [field for field in required_fields if not any(field in row for row in normalized_rows)]
        if absent:
            missing_fields[table_name] = absent

    alias_missing: dict[str, str | list[str]] = {}
    for alias, target in REQUESTED_ALIASES.items():
        if isinstance(target, str):
            if target not in tables:
                alias_missing[alias] = target
        else:
            absent = [name for name in target if name not in tables]
            if absent:
                alias_missing[alias] = absent

    return {
        "schemaVersion": 1,
        "source": "raw_assets/_decoded_tables.pkl",
        "meta": {
            "expectedTableCount": len(EXPECTED_TABLES),
            "presentTableCount": len(tables),
            "sourceTotalTableCount": len(decoded),
            "totalRows": sum(table_counts.values()),
            "tableCounts": table_counts,
            "tableColumns": table_columns,
            "missingTables": missing_tables,
            "missingFields": missing_fields,
            "aliases": REQUESTED_ALIASES,
            "unresolvedAliases": alias_missing,
        },
        "tables": tables,
    }


def main() -> int:
    payload = build_payload()
    serialized = json.dumps(payload, ensure_ascii=False, indent=2, allow_nan=False) + "\n"
    previous = OUTPUT_PATH.read_text(encoding="utf-8") if OUTPUT_PATH.exists() else None
    changed = previous != serialized
    if changed:
        OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
        OUTPUT_PATH.write_text(serialized, encoding="utf-8", newline="\n")
    summary = {
        "output": str(OUTPUT_PATH),
        "changed": changed,
        "presentTables": payload["meta"]["presentTableCount"],
        "totalRows": payload["meta"]["totalRows"],
        "missingTables": payload["meta"]["missingTables"],
        "missingFields": payload["meta"]["missingFields"],
        "tableCounts": payload["meta"]["tableCounts"],
    }
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
