#!/usr/bin/env python3
"""Extract WP15 protocol-only social tables from `_decoded_tables.pkl`.

The script is intentionally read-only outside its output file and fully
deterministic: running it twice produces byte-identical JSON (diff = 0).
"""

from __future__ import annotations

import argparse
import hashlib
import json
import pickle
import sys
from pathlib import Path
from typing import Any


REPO_ROOT = Path(__file__).resolve().parents[2]
OUTPUT_RELATIVE = Path("data/tables/seed/wp15-pvp-social.json")

TABLE_NAMES = (
    "hero_statue_bonuss",
    "icon_templates",
    "preset_duel_generals",
    "battle_value_categorys",
    "battle_value_ranks",
    "battle_values",
)

CATEGORY_META: dict[str, tuple[str, str]] = {
    "startech": ("星灵科技", "startechValue"),
    "equipment": ("装备", "equipValue"),
    "spirit": ("灵兽", "spiritValue"),
    "recruit": ("招募", "generalValue"),
    "artifact": ("法宝", "artifactValue"),
    "amulet": ("护符", "amuletValue"),
    "divinestar": ("神将", "divinestarValue"),
    "armystar": ("主角星阶", "armystarValue"),
}

BATTLE_VALUE_COLUMNS: tuple[tuple[str, str], ...] = (
    ("equip_value", "equipValue"),
    ("aritfact_value", "artifactValue"),
    ("amulet_value", "amuletValue"),
    ("startech_value", "startechValue"),
    ("spirit_value", "spiritValue"),
    ("general_value", "generalValue"),
    ("armystar_value", "armystarValue"),
    ("devinestar_value", "divinestarValue"),
    ("battle_value", "battleValue"),
)


def default_input_path() -> Path:
    candidates = (
        REPO_ROOT / "raw_assets" / "_decoded_tables.pkl",
        REPO_ROOT.parents[1] / "raw_assets" / "_decoded_tables.pkl",
    )
    for candidate in candidates:
        if candidate.exists():
            return candidate
    return candidates[0]


def as_int(value: Any, fallback: int = 0) -> int:
    if value is None:
        return fallback
    try:
        return int(round(float(value)))
    except (TypeError, ValueError):
        return fallback


def as_optional_int(value: Any) -> int | None:
    if value is None or value == "":
        return None
    return as_int(value)


def as_optional_str(value: Any) -> str | None:
    if value is None:
        return None
    text = str(value).strip()
    return text if text else None


def normalize_hero_statues(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    normalized = [
        {
            "id": as_int(row.get("id")),
            "buildingId": as_int(row.get("idbuilding")),
            "treasureType": as_int(row.get("treasure_type")),
            "param1": as_int(row.get("param1")),
        }
        for row in rows
    ]
    return sorted(normalized, key=lambda row: row["id"])


def normalize_icons(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    normalized = [
        {
            "id": str(as_int(row.get("icon"))),
            "icon": as_int(row.get("icon")),
            "name": str(row.get("name") or "英雄"),
            "desc": str(row.get("desc") or ""),
            "defaultOwned": True,
        }
        for row in rows
    ]
    return sorted(normalized, key=lambda row: row["icon"])


def normalize_preset_generals(
    rows: list[dict[str, Any]],
    armys: list[dict[str, Any]],
    army_templates: list[dict[str, Any]],
    general_templates: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    army_by_id = {as_int(row.get("id")): row for row in armys}
    template_by_id = {as_int(row.get("id")): row for row in army_templates}
    general_by_id = {as_int(row.get("id")): row for row in general_templates}

    normalized: list[dict[str, Any]] = []
    for row in sorted(rows, key=lambda item: as_int(item.get("id"))):
        preset_id = as_int(row.get("id"))
        army_id = as_int(row.get("idarmy"))
        general_template_id = as_optional_int(row.get("idgeneral_template"))
        army = army_by_id.get(army_id, {})
        army_template_id = as_int(army.get("idarmy_template"))
        army_template = template_by_id.get(army_template_id, {})
        general = general_by_id.get(general_template_id) if general_template_id is not None else None
        general_name = as_optional_str(general.get("name")) if general else None
        army_name = as_optional_str(army.get("name"))
        army_template_name = as_optional_str(army_template.get("name"))
        display_name = general_name or army_name or f"预设武将 {preset_id}"

        normalized.append(
            {
                "id": preset_id,
                "name": display_name,
                "armyId": army_id,
                "armyTemplateId": army_template_id,
                "generalTemplateId": general_template_id,
                "generalName": general_name,
                "armyName": army_name,
                "armyTemplateName": army_template_name,
                "category": as_int(army.get("category")),
                "level": 60,
                "star": 6,
                "soldier": as_int(army.get("soldier")),
                "attack": as_int(army.get("attack")),
                "defence": as_int(army.get("defence")),
                "spell": as_int(army.get("spell")),
                "strength": as_int(army.get("strength")),
                "leadership": as_int(army.get("leadership")),
                "power": as_int(army.get("power")),
                "activeSkillId": as_optional_str(army.get("activeskill")),
            }
        )
    return normalized


def normalize_value_categories(
    category_rows: list[dict[str, Any]],
    rank_rows: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    rank_by_id = {as_int(row.get("id")): row for row in rank_rows}
    normalized: list[dict[str, Any]] = []
    for row in sorted(category_rows, key=lambda item: as_int(item.get("id"))):
        category_id = as_int(row.get("id"))
        key = str(row.get("name") or "").strip()
        label, value_column = CATEGORY_META.get(key, (key or f"分类{category_id}", "generalValue"))
        rank = rank_by_id.get(category_id, {})
        normalized.append(
            {
                "id": category_id,
                "key": key,
                "label": label,
                "unlock": str(row.get("unlock") or ""),
                "valueColumn": value_column,
                "rankKey": as_optional_str(rank.get("desc")) or key,
                "thresholds": {
                    "b": round(float(rank.get("rank_b", 0.0)), 6),
                    "a": round(float(rank.get("rank_a", 0.0)), 6),
                    "s": round(float(rank.get("rank_s", 0.0)), 6),
                },
            }
        )
    return normalized


def normalize_battle_values(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    normalized: list[dict[str, Any]] = []
    for row in sorted(rows, key=lambda item: as_int(item.get("id"))):
        item: dict[str, Any] = {"id": as_int(row.get("id"))}
        for source_key, target_key in BATTLE_VALUE_COLUMNS:
            item[target_key] = as_int(row.get(source_key))
        normalized.append(item)
    return normalized


def build_payload(decoded: dict[str, Any], source_bytes: bytes) -> dict[str, Any]:
    missing = [name for name in TABLE_NAMES if name not in decoded]
    if missing:
        raise KeyError(f"_decoded_tables.pkl 缺少目标表: {', '.join(missing)}")

    table_counts = {name: len(decoded[name]) for name in TABLE_NAMES}
    return {
        "schemaVersion": 1,
        "meta": {
            "sourceFile": "_decoded_tables.pkl",
            "sourceSha256": hashlib.sha256(source_bytes).hexdigest(),
            "tableCounts": table_counts,
        },
        "heroStatueBonuses": normalize_hero_statues(decoded["hero_statue_bonuss"]),
        "iconTemplates": normalize_icons(decoded["icon_templates"]),
        "presetDuelGenerals": normalize_preset_generals(
            decoded["preset_duel_generals"],
            decoded.get("armys", []),
            decoded.get("army_templates", []),
            decoded.get("general_templates", []),
        ),
        "valueCategories": normalize_value_categories(
            decoded["battle_value_categorys"],
            decoded["battle_value_ranks"],
        ),
        "battleValues": normalize_battle_values(decoded["battle_values"]),
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, default=default_input_path(), help="path to _decoded_tables.pkl")
    parser.add_argument("--output", type=Path, default=REPO_ROOT / OUTPUT_RELATIVE, help="output seed JSON path")
    parser.add_argument("--check", action="store_true", help="fail if the output file would change")
    args = parser.parse_args()

    source_path = args.input.resolve()
    output_path = args.output.resolve()
    source_bytes = source_path.read_bytes()
    decoded = pickle.loads(source_bytes)
    if not isinstance(decoded, dict):
        raise TypeError("_decoded_tables.pkl 根对象必须为 dict")

    payload = build_payload(decoded, source_bytes)
    output_text = json.dumps(payload, ensure_ascii=False, indent=2) + "\n"
    output_path.parent.mkdir(parents=True, exist_ok=True)
    previous = output_path.read_text(encoding="utf-8") if output_path.exists() else None
    changed = previous != output_text
    if changed and not args.check:
        output_path.write_text(output_text, encoding="utf-8", newline="\n")
    if args.check and changed:
        print(f"OUT OF DATE: {output_path}", file=sys.stderr)
        return 1

    summary = {
        "output": str(output_path),
        "changed": changed,
        "tableCounts": payload["meta"]["tableCounts"],
    }
    print(json.dumps(summary, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
