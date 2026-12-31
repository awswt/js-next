#!/usr/bin/env python3
"""
Extract the Phase 9.5 WP13 guild / nation / cross-server configuration.

The source pickle is read-only.  Every table, group and row is emitted in a
stable order so running this script twice produces byte-identical JSON.
Tables that exist only as dbdata.dll schemas (or are referenced by the source
but absent from the pickle) are recorded in meta.missing and are never
fabricated.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import pickle
import sys
from pathlib import Path
from typing import Any, Iterable


JS_ROOT = Path(__file__).resolve().parents[2]
_RAW_CANDIDATES = [
    JS_ROOT.parent / "raw_assets",
    JS_ROOT.parent.parent / "raw_assets",
    JS_ROOT.parent.parent.parent / "raw_assets",
]
if os.environ.get("RAW_ASSETS_DIR"):
    _RAW_CANDIDATES.insert(0, Path(os.environ["RAW_ASSETS_DIR"]))
RAW_ASSETS_ROOT = next(
    (candidate for candidate in _RAW_CANDIDATES if (candidate / "_decoded_tables.pkl").exists()),
    _RAW_CANDIDATES[0],
)
DEFAULT_SOURCE = RAW_ASSETS_ROOT / "_decoded_tables.pkl"
DEFAULT_OUTPUT = JS_ROOT / "data" / "tables" / "seed" / "wp13-guild-nation.json"

# 审计脚本 WP13 桶中的 82 张真实表。
CORE_TABLES: dict[str, tuple[str, ...]] = {
    "guild": (
        "guild_babges",
        "guild_campaign_bosss",
        "guild_campaigns",
        "guild_classs",
        "guild_exps",
        "guild_lotterys",
        "guild_message_types",
        "guild_raid_bonuss",
        "guild_raid_win_bonuss",
        "guild_reputations",
        "guild_salary_mods",
        "guild_shop_bonuss",
        "guild_shops",
        "guild_tech_templates",
        "guild_tech_upgrade_requirements",
        "guild_war_bonuss",
    ),
    "nation": (
        "nation_card_sets",
        "nation_card_templates",
        "nation_city_neighbors",
        "nation_city_templates",
        "nation_event_bonuss",
        "nation_event_specials",
        "nation_event_templates",
        "nation_events",
        "nation_fame_remove_costs",
        "nation_kill_bonuss",
        "nation_maps",
        "nation_rank_chest_items",
        "nation_rank_chests",
    ),
    "ladder": (
        "ladder_bonusrank_bonuss",
        "ladder_bonusrank_templates",
        "ladder_consecutive_win_bonuss",
        "ladder_daily_challenge_bounss",
        "ladder_match_types",
        "ladder_ranking_bonuss",
        "ladder_stamina_recovers",
    ),
    "brawl": (
        "brawl_break_bonuss",
        "brawl_heartenings",
        "brawl_rank_bonuss",
        "brawl_streak_bonuss",
        "brawl_streak_spiritbonuss",
        "brawl_win_bonuss",
        "brawl_win_spiritbonuss",
    ),
    "brawl_shared": (
        "bonuslists",
        "bonus_templates",
    ),
    "teamfight": (
        "teamfight_bonuss",
        "teamfight_buffers",
        "teamfight_city_neighbors",
        "teamfight_city_templates",
        "teamfight_maps",
        "teamfight_mines",
        "teamfight_points",
        "teamfight_shops",
        "teamfight_turrets",
    ),
    "assault": (
        "assault_shop_items",
        "assault_stronghold_levels",
        "assault_stronghold_monster_rates",
        "assault_stronghold_monsters",
    ),
    "rescue": (
        "rescue_bonus_templates",
        "rescue_daily_bonuss",
        "rescue_quest_npcs",
        "rescue_quest_templates",
        "rescue_refresh_levelup_chances",
        "rescue_resource_templates",
        "rescue_settingss",
        "rescue_shop_items",
        "rescue_user_armys",
    ),
    "craft": (
        "craft_bonuss",
        "craft_generals",
        "craft_shop_items",
        "craft_support_bonuss",
        "craft_times",
    ),
    "craftworld_bet": (
        "craftworld_bet_bonuss",
        "craftworld_bet_choices",
        "craftworld_bet_point_params",
        "craftworld_bets",
    ),
    "championship_shop": ("hero_shops",),
    "pointrace_pvp": (
        "pointrace_bonuss",
        "pvp_colors",
        "pvp_points",
    ),
    "preset_duel": ("preset_duel_generals",),
}

# 神将榜（arena）直接相关，以及任务明确点名的 god_list 只读透传。
ARENA_TABLES: dict[str, tuple[str, ...]] = {
    "arena": (
        "arena_bonuss",
        "buy_challenge_gold_costs",
        "cooldowns",
    ),
    "god_list_readthrough": (
        "god_list_chengjius",
        "god_list_element_templates",
        "god_list_frame_positions",
        "god_list_line_positions",
        "god_list_slot_generals",
        "god_list_slot_templates",
        "god_list_slot_upgrade_resources",
        "god_list_slot_upgrades",
    ),
}

# 已由 dbdata.dll / 协议层确认、但 _decoded_tables.pkl 中不存在的数据表。
MISSING_TABLES: dict[str, str] = {
    "assault_stronghold_mainchar": "仅 dbdata schema（主角/军师配置），pkl 无表",
    "craft_bonus_special": "仅 dbdata schema（争霸赛特殊奖励），pkl 无表",
    "craft_bonus_special_loop": "仅 dbdata schema（争霸赛循环奖励），pkl 无表",
    "god_list_slot_upgrade_skill": "仅 dbdata schema（WP14 封神榜技能），pkl 无表",
    "ladder_gift": "计划点名的天梯密店表，pkl 无表",
    "nation_city_bonus": "仅 dbdata schema（国战城池加成），pkl 无表",
}

ALIAS_RESOLUTION: dict[str, list[str]] = {
    "chaos": ["brawl_win_bonuss", "brawl_rank_bonuss", "brawl_heartenings"],
    "team": ["teamfight_city_templates", "teamfight_city_neighbors", "teamfight_maps"],
    "fortress": ["assault_stronghold_levels", "assault_stronghold_monsters"],
    "support": ["rescue_quest_templates", "rescue_daily_bonuss", "rescue_shop_items"],
    "championship": ["craft_times", "craft_bonuss", "craftworld_bets", "hero_shops"],
    "points": ["pointrace_bonuss", "pvp_points", "pvp_colors"],
}

# 协议-only 状态参考（只描述状态边界，不冒充静态配置表）。
PROTOCOL_ONLY: dict[str, Any] = {
    "arena": {
        "state": "_character_arena",
        "fields": ["challenge_times", "buy_times", "streak", "rookie_count", "cooldowns"],
        "endpoints": ["/arena/ranking", "/arena/challenge", "/arena/claim", "/arena/history"],
    },
    "guild": {
        "state": ["_guild", "_guild_member", "_guild_apply"],
        "fields": ["level", "exp", "contribution", "reputation", "members", "tech_levels"],
        "endpoints": ["/wp13/guilds", "/wp13/guilds/me", "/wp13/guilds/me/donate"],
    },
    "nation": {
        "state": ["_nation_city", "_nation_user", "_nation_season"],
        "protocols": [
            "cs_crossnation_enter",
            "cs_crossnation_move",
            "cs_crossnation_attack",
            "cs_crossnation_call",
            "cs_crossnation_phantom",
            "cs_crossnation_relive",
            "cs_crossnation_scout",
            "cs_crossnation_settle",
            "cs_crossnation_rank",
        ],
    },
    "ladder": {
        "state": "_ladder_season",
        "fields": ["score", "rank", "streak", "matches_today", "season_key"],
    },
    "brawl": {
        "state": "_brawl_run",
        "fields": ["round_no", "wins", "streak", "score", "hearten_level"],
    },
    "teamfight": {"state": "_teamfight_state", "fields": ["city_owner", "mine", "buff"]},
    "assault": {
        "state": "_assault_state",
        "fields": ["max_level", "score", "stamina", "double_remaining"],
    },
    "rescue": {"state": "_rescue_state", "fields": ["cleared", "tokens", "daily_claims"]},
    "craft": {"state": "_craftworld_bet", "fields": ["bet_id", "choice", "points"]},
    "pointrace": {"state": "_pointrace_state", "fields": ["points", "wins", "fights_today"]},
    "preset_duel": {"state": "_preset_duel_match", "fields": ["pool", "picks", "sequence"]},
}

ROW_SORT_ID_KEYS = ("id", "idlevel", "idrank", "idmap", "tech_level", "day")


def _ordered_row(row: dict[str, Any]) -> dict[str, Any]:
    """Normalize numpy/scalar values and keep a deterministic key order."""
    normalized: dict[str, Any] = {}
    for key in sorted(row.keys()):
        value = row[key]
        if hasattr(value, "item") and callable(value.item):
            value = value.item()
        if isinstance(value, dict):
            normalized[str(key)] = _ordered_row(value)
        elif isinstance(value, (list, tuple)):
            normalized[str(key)] = [
                _ordered_row(item) if isinstance(item, dict) else item for item in value
            ]
        elif isinstance(value, float) and value.is_integer():
            # Keep true integral floats as floats; only converts numpy scalar above.
            normalized[str(key)] = value
        else:
            normalized[str(key)] = value
    return normalized


def _sort_rows(
    rows: Iterable[Any], sort_keys: tuple[str, ...] = ROW_SORT_ID_KEYS
) -> list[Any]:
    ordered = [_ordered_row(row) if isinstance(row, dict) else row for row in rows]

    def key(row: Any) -> tuple[int, Any]:
        if isinstance(row, dict):
            for field in sort_keys:
                value = row.get(field)
                if isinstance(value, (int, float)):
                    return (0, float(value))
                if isinstance(value, str) and value.isdigit():
                    return (0, int(value))
            return (1, json.dumps(row, ensure_ascii=False, sort_keys=True))
        return (1, repr(row))

    ordered.sort(key=key)
    return ordered


# 原版 device 表已 ZigZag 解码，但 raw_assets/_decoded_tables.pkl 中这 8 张 nation 表与 hero_shops 的部分整数字段
# 仍是编码态；提取时还原为 device 真值并先解码后排序，保证重跑脚本与 seed 一致。
ZIGZAG_ENCODED_FIELDS: dict[str, tuple[str, ...]] = {
    "hero_shops": ("param0", "param1"),
    "nation_card_templates": ("type",),
    "nation_city_templates": (
        "battle_score_add",
        "mini_x",
        "mini_y",
        "resource",
        "side",
        "soldier_add",
        "type",
    ),
    "nation_event_bonuss": ("type",),
    "nation_event_specials": ("level", "relive_time"),
    "nation_fame_remove_costs": ("id",),
    "nation_kill_bonuss": ("rank", "reputation"),
    "nation_rank_chest_items": ("param0", "param1"),
    "nation_rank_chests": ("cost", "desc", "id", "require_rank"),
}

ROW_SORT_KEY_OVERRIDES: dict[str, tuple[str, ...]] = {
    "nation_kill_bonuss": ("rank",),
}


def _zigzag_decode(value: Any) -> Any:
    if isinstance(value, bool) or not isinstance(value, int):
        return value
    return (value >> 1) ^ -(value & 1)


def _decode_zigzag_fields(name: str, rows: list[Any]) -> list[Any]:
    fields = ZIGZAG_ENCODED_FIELDS.get(name)
    if not fields:
        return rows
    decoded: list[Any] = []
    for row in rows:
        if isinstance(row, dict):
            row = dict(row)
            for field in fields:
                if field in row:
                    row[field] = _zigzag_decode(row[field])
        decoded.append(row)
    return decoded


def _group_table_map() -> tuple[dict[str, tuple[str, ...]], list[str], list[str]]:
    groups: dict[str, tuple[str, ...]] = {}
    groups.update(CORE_TABLES)
    groups.update(ARENA_TABLES)
    actual = sorted({name for names in groups.values() for name in names})
    read_through = sorted(
        {name for name in ARENA_TABLES["god_list_readthrough"]}
        | {"preset_duel_generals"}
        | {"buy_challenge_gold_costs", "cooldowns"}
    )
    return groups, actual, read_through


def build_payload(source: Path) -> dict[str, Any]:
    raw_bytes = source.read_bytes()
    tables = pickle.loads(raw_bytes)
    if not isinstance(tables, dict):
        raise TypeError("_decoded_tables.pkl 顶层必须是 dict")

    groups, requested_actual, read_through = _group_table_map()
    actual_names = [name for name in requested_actual if name in tables]
    missing_known = sorted(
        set(MISSING_TABLES)
        | {name for name in requested_actual if name not in tables}
    )

    payload_tables: dict[str, list[Any]] = {}
    table_counts: dict[str, int] = {}
    for name in sorted(actual_names):
        rows = tables[name]
        if not isinstance(rows, list):
            raise TypeError(f"表 {name} 不是 list")
        decoded = _decode_zigzag_fields(name, rows)
        payload_tables[name] = _sort_rows(
            decoded, ROW_SORT_KEY_OVERRIDES.get(name, ROW_SORT_ID_KEYS)
        )
        table_counts[name] = len(rows)

    group_tables = {
        group: [name for name in names if name in payload_tables]
        for group, names in sorted(groups.items())
    }
    group_counts = {
        group: {
            "tables": len(names),
            "rows": sum(table_counts[name] for name in names),
        }
        for group, names in group_tables.items()
    }

    return {
        "schemaVersion": 1,
        "meta": {
            "generator": "scripts/extract/build-wp13-guild.py",
            "source": "_decoded_tables.pkl",
            "sourceSha256": hashlib.sha256(raw_bytes).hexdigest(),
            "pklTableCount": len(tables),
            "requestedTableCount": len(requested_actual),
            "extractedTableCount": len(actual_names),
            "extractedRowCount": sum(table_counts.values()),
            "tableCounts": table_counts,
            "groupTables": group_tables,
            "groupCounts": group_counts,
            "missing": missing_known,
            "missingDetails": {name: MISSING_TABLES.get(name, "pkl 中不存在") for name in missing_known},
            "aliasResolution": ALIAS_RESOLUTION,
            "readThrough": read_through,
            "presetDuelGenerals": {
                "count": table_counts.get("preset_duel_generals", 0),
                "readThrough": True,
                "ownerNote": "WP13 数据归属，WP15 执行面板按只读契约消费",
            },
            "protocolOnly": PROTOCOL_ONLY,
            "zigzagDecodedFields": {
                name: list(fields) for name, fields in sorted(ZIGZAG_ENCODED_FIELDS.items())
            },
        },
        "tables": payload_tables,
    }


def serialize(payload: dict[str, Any]) -> str:
    return json.dumps(payload, ensure_ascii=False, indent=2, sort_keys=False) + "\n"


def main() -> int:
    parser = argparse.ArgumentParser(description="Build WP13 guild/nation seed JSON")
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    args = parser.parse_args()

    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")

    payload = build_payload(args.source)
    text = serialize(payload)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    changed = True
    if args.output.exists():
        changed = args.output.read_text(encoding="utf-8") != text
    if changed:
        args.output.write_text(text, encoding="utf-8")

    meta = payload["meta"]
    print(
        json.dumps(
            {
                "output": str(args.output),
                "changed": changed,
                "tables": meta["extractedTableCount"],
                "rows": meta["extractedRowCount"],
                "missing": meta["missing"],
                "presetDuelGenerals": meta["presetDuelGenerals"]["count"],
            },
            ensure_ascii=False,
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
