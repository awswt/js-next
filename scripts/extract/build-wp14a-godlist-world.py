#!/usr/bin/env python3
"""WP14A 幂等提取：封神榜神格 / 世界 16 城与资源点 / 押镖完整化。

只读输入：E:\\google\\workspace\\js\\raw_assets\\_decoded_tables.pkl
输出：data/tables/seed/wp14a-godlist-world.json

规则：
- 不修改原始 pkl，不写入 data/tables/extracted/；
- 输出不含时间戳/机器路径等易变字段，重复执行字节级一致（changed=false）；
- 对缺失表、空行与缺失关键字段如实记录在 meta.missing。
"""
from __future__ import annotations

import argparse
import json
import os
import pickle
from pathlib import Path
from typing import Any


REPO_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_PKL = Path(
    os.environ.get(
        "WP14A_PKL",
        r"E:\google\workspace\js\raw_assets\_decoded_tables.pkl",
    )
)
DEFAULT_OUT = REPO_ROOT / "data" / "tables" / "seed" / "wp14a-godlist-world.json"

GOD_TABLES = [
    "god_list_slot_templates",
    "god_list_element_templates",
    "god_list_slot_upgrades",
    "god_list_slot_upgrade_resources",
    "god_list_slot_generals",
    "god_list_frame_positions",
    "god_list_line_positions",
    "god_list_chengjius",
    "god_list_slot_upgrade_skill",
]
WORLD_TABLES = [
    "world_city_templates",
    "world_city_lucks",
    "world_resource_portals",
    "world_resources",
    "resource_types",
    "resource_templates",
]
CONVOY_TABLES = [
    "convoy_params",
    "convoy_npcs",
    "convoy_npc_chances",
    "convoy_incomes",
    "convoy_rank_awards",
]
ALL_TABLES = GOD_TABLES + WORLD_TABLES + CONVOY_TABLES


def clean_row(row: dict[str, Any]) -> dict[str, Any]:
    """去掉 None 并按字段名排序，保证输出稳定。"""
    return {key: row[key] for key in sorted(row.keys()) if row[key] is not None}


def normalize_rows(
    rows: list[dict[str, Any]],
    table: str,
    missing: list[dict[str, Any]],
    key_fields: tuple[str, ...],
) -> list[dict[str, Any]]:
    normalized: list[dict[str, Any]] = []
    for index, raw in enumerate(rows):
        row = clean_row(raw)
        absent = [field for field in key_fields if field not in row]
        if absent:
            row["row_index"] = index
            reason = "empty_row" if not row or set(row.keys()) == {"row_index"} else f"missing_{'_'.join(absent)}"
            missing.append(
                {
                    "table": table,
                    "rowIndex": index,
                    "reason": reason,
                }
            )
        normalized.append(row)
    return normalized


def build_general_template_map(
    tables: dict[str, Any],
    seed_heroes_path: Path,
    dedupe_map_path: Path,
) -> dict[str, str]:
    """原始 general_templates.id -> 现有 heroes.json 的模板 id（按 gid 匹配，重复行按去重映射收敛）。"""
    if not seed_heroes_path.exists():
        return {}
    heroes = json.loads(seed_heroes_path.read_text(encoding="utf-8"))
    hero_ids = {
        hero["id"]
        for hero in heroes
        if isinstance(hero, dict) and isinstance(hero.get("id"), str)
    }
    gid_remap: dict[int, int] = {}
    if dedupe_map_path.exists():
        dedupe = json.loads(dedupe_map_path.read_text(encoding="utf-8"))
        for entry in dedupe.get("entries", []):
            old_gid = entry.get("oldGid")
            canonical_gid = entry.get("canonicalGid")
            if isinstance(old_gid, int) and isinstance(canonical_gid, int):
                gid_remap[old_gid] = canonical_gid
    mapping: dict[str, str] = {}
    for row in tables.get("general_templates", []):
        raw_id = row.get("id")
        if not isinstance(raw_id, (int, float)):
            continue
        gid = int(raw_id)
        target_gid = gid_remap.get(gid, gid)
        template_id = f"hero_gen_{target_gid}"
        if template_id in hero_ids:
            mapping[str(gid)] = template_id
    return {key: mapping[key] for key in sorted(mapping.keys(), key=lambda value: int(value))}


def build_payload(pkl_path: Path) -> dict[str, Any]:
    with pkl_path.open("rb") as handle:
        tables: dict[str, Any] = pickle.load(handle)

    missing: list[dict[str, Any]] = []
    table_counts: dict[str, int] = {}

    for table in ALL_TABLES:
        if table not in tables or tables[table] is None:
            table_counts[table] = 0
            missing.append({"table": table, "reason": "absent_in_pkl"})
        else:
            rows = tables[table]
            if not isinstance(rows, list):
                raise TypeError(f"{table} 预期为 list，实际为 {type(rows).__name__}")
            table_counts[table] = len(rows)

    god_list = {
        "slot_templates": normalize_rows(
            tables.get("god_list_slot_templates") or [],
            "god_list_slot_templates",
            missing,
            ("id",),
        ),
        "element_templates": normalize_rows(
            tables.get("god_list_element_templates") or [],
            "god_list_element_templates",
            missing,
            ("id",),
        ),
        "slot_upgrades": normalize_rows(
            tables.get("god_list_slot_upgrades") or [],
            "god_list_slot_upgrades",
            missing,
            ("upgrade_id",),
        ),
        "slot_upgrade_resources": normalize_rows(
            tables.get("god_list_slot_upgrade_resources") or [],
            "god_list_slot_upgrade_resources",
            missing,
            ("id", "upgrade_id"),
        ),
        "slot_generals": normalize_rows(
            tables.get("god_list_slot_generals") or [],
            "god_list_slot_generals",
            missing,
            ("id", "slot_id", "general_id"),
        ),
        "frame_positions": normalize_rows(
            tables.get("god_list_frame_positions") or [],
            "god_list_frame_positions",
            missing,
            ("id",),
        ),
        "line_positions": normalize_rows(
            tables.get("god_list_line_positions") or [],
            "god_list_line_positions",
            missing,
            ("id",),
        ),
        "chengjius": normalize_rows(
            tables.get("god_list_chengjius") or [],
            "god_list_chengjius",
            missing,
            ("id",),
        ),
        "slot_upgrade_skill": normalize_rows(
            tables.get("god_list_slot_upgrade_skill") or [],
            "god_list_slot_upgrade_skill",
            missing,
            ("id",),
        ),
    }

    world = {
        "city_templates": normalize_rows(
            tables.get("world_city_templates") or [],
            "world_city_templates",
            missing,
            ("id",),
        ),
        "city_lucks": normalize_rows(
            tables.get("world_city_lucks") or [],
            "world_city_lucks",
            missing,
            ("id",),
        ),
        "resource_portals": normalize_rows(
            tables.get("world_resource_portals") or [],
            "world_resource_portals",
            missing,
            ("id",),
        ),
        "world_resources": normalize_rows(
            tables.get("world_resources") or [],
            "world_resources",
            missing,
            ("id",),
        ),
        "resource_types": normalize_rows(
            tables.get("resource_types") or [],
            "resource_types",
            missing,
            ("id",),
        ),
        "resource_templates": normalize_rows(
            tables.get("resource_templates") or [],
            "resource_templates",
            missing,
            ("id",),
        ),
    }

    convoy = {
        "params": normalize_rows(
            tables.get("convoy_params") or [],
            "convoy_params",
            missing,
            ("id",),
        ),
        "npcs": normalize_rows(
            tables.get("convoy_npcs") or [],
            "convoy_npcs",
            missing,
            ("id",),
        ),
        "npc_chances": normalize_rows(
            tables.get("convoy_npc_chances") or [],
            "convoy_npc_chances",
            missing,
            ("npcnow",),
        ),
        "incomes": normalize_rows(
            tables.get("convoy_incomes") or [],
            "convoy_incomes",
            missing,
            ("level",),
        ),
        "rank_awards": normalize_rows(
            tables.get("convoy_rank_awards") or [],
            "convoy_rank_awards",
            missing,
            ("rank",),
        ),
    }

    derived_map = build_general_template_map(
        tables,
        REPO_ROOT / "data" / "tables" / "seed" / "heroes.json",
        REPO_ROOT / "data" / "tables" / "seed" / "hero-dedupe-map.json",
    )

    return {
        "schemaVersion": 1,
        "source": "raw_assets/_decoded_tables.pkl",
        "meta": {
            "tableCounts": table_counts,
            "totalRows": sum(table_counts.values()),
            "missing": missing,
            "derived": {"generalIdToHeroTemplate": derived_map},
        },
        "godList": god_list,
        "world": world,
        "convoy": convoy,
    }


def write_json_idempotent(path: Path, payload: dict[str, Any]) -> bool:
    serialized = json.dumps(payload, ensure_ascii=False, indent=2) + "\n"
    if path.exists() and path.read_text(encoding="utf-8") == serialized:
        return False
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(serialized, encoding="utf-8", newline="\n")
    return True


def main() -> None:
    parser = argparse.ArgumentParser(description="Build wp14a-godlist-world.json idempotently")
    parser.add_argument("--pkl", type=Path, default=DEFAULT_PKL)
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT)
    args = parser.parse_args()

    payload = build_payload(args.pkl)
    changed = write_json_idempotent(args.out, payload)
    print(
        json.dumps(
            {
                "changed": changed,
                "output": str(args.out),
                "totalRows": payload["meta"]["totalRows"],
                "tableCounts": payload["meta"]["tableCounts"],
                "missing": payload["meta"]["missing"],
                "derivedGeneralMappings": len(payload["meta"]["derived"]["generalIdToHeroTemplate"]),
            },
            ensure_ascii=False,
        )
    )


if __name__ == "__main__":
    main()
