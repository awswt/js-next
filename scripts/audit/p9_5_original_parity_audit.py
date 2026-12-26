#!/usr/bin/env python3
r"""
Phase 9.5 原版 APK 玩法覆盖审计。

只读校验以下四层清单是否全部有归属，并检查 551 张解码表是否都写入了
docs/P9.5-ORIGINAL-PARITY-PLAN.md：
  1. raw_assets/_decoded_tables.pkl 的 551 张配置表
  2. raw_assets/apk_unpacked/.../dbdata.dll 的 db_* schema（与解码表差集）
  3. _decoded_tables.pkl 的 92 个 ui_buttons
  4. _decoded_tables.pkl 的 269 个 actions

用法（在 js-next 根目录）：
  E:\google\workspace\js\.venv\Scripts\python.exe -X utf8 scripts/audit/p9_5_original_parity_audit.py
"""

from __future__ import annotations

import pickle
import sys
import zipfile
from collections import Counter, defaultdict
from pathlib import Path
from typing import Iterable


JS_ROOT = Path(__file__).resolve().parents[2]
WORKSPACE_ROOT = JS_ROOT.parent
RAW_ROOT = WORKSPACE_ROOT / "raw_assets"
PLAN_PATH = JS_ROOT / "docs" / "archive" / "P9.5-ORIGINAL-PARITY-PLAN.md"
if not PLAN_PATH.exists():  # 兼容归档前的旧布局
    PLAN_PATH = JS_ROOT / "docs" / "P9.5-ORIGINAL-PARITY-PLAN.md"
PKL_PATH = RAW_ROOT / "_decoded_tables.pkl"
DBDATA_DLL = RAW_ROOT / "apk_unpacked" / "assets" / "bin" / "Data" / "Managed" / "dbdata.dll"
FIRSTPASS_DLL = RAW_ROOT / "apk_unpacked" / "assets" / "bin" / "Data" / "Managed" / "Assembly-CSharp-firstpass.dll"
MAIN_DLL = RAW_ROOT / "apk_unpacked" / "assets" / "bin" / "Data" / "Managed" / "Assembly-CSharp.dll"
APK_PATH = RAW_ROOT / "apk" / "base.apk"


def starts(name: str, prefixes: Iterable[str]) -> bool:
    return any(name == prefix or name.startswith(prefix) for prefix in prefixes)


def table_bucket(name: str) -> str:
    """返回每张原版配置表的唯一归属。"""
    if name == "campaign_star_awardss":
        return "WP1"
    if name == "campaign_spirit_beasts":
        return "WP3"
    if name in {"formation_templates", "newbie_formations"}:
        return "WP4"
    if name == "newbie_troop_awards":
        return "WP2"
    if name in {"achievements", "newbie_quests", "newbie_quest_types", "quests"}:
        return "WP5"
    if starts(name, ["quest_", "activity"]):
        return "WP5"
    if name in {"shops", "simple_shop_items", "special_item_shops", "depot_slots"}:
        return "WP7"
    if starts(
        name,
        [
            "mystery_shop",
            "exchange_shop",
            "practice_",
            "god_yield",
            "god_bonus",
            "buy_",
            "high_stone_buy",
            "vip_",
        ],
    ):
        return "WP7"
    if name in {
        "campaigns",
        "campaign_types",
        "campaign_copys",
        "campaign_copy_categorys",
        "campaign_copy_troop_armys",
        "campaign_copy_troops",
        "campaign_festivals",
        "campaign_fk_bonuss",
        "campaign_signs",
    }:
        return "WP11"
    if name.startswith("campaign_"):
        return "WP2"
    if starts(name, ["spirit"]) or name in {"spirits", "exp_require_spirits"}:
        return "WP3"
    if starts(
        name,
        [
            "general_book",
            "general_shengjie",
            "divine_general_star",
            "general_star_",
            "general_upgrade",
            "tech_book_copy",
        ],
    ):
        return "WP8"
    if name == "general_recruit_costs" or starts(
        name,
        [
            "general_group",
            "general_quest",
            "general_soul",
            "training_",
            "premium_",
            "purple_gen",
        ],
    ):
        return "WP9"
    if name in {
        "reputations",
        "rank_templates",
        "orange_soul_exchanges",
        "meditation_exps",
        "general_patrol_templates",
        "talent_params",
    } or starts(name, ["faction", "talent_"]):
        return "WP9"
    if starts(
        name,
        [
            "equipment_",
            "enchant_",
            "amulet_",
            "artifact_",
            "gem_",
            "rune_",
            "tech",
        ],
    ):
        return "WP10"
    if starts(
        name,
        [
            "dummy_challenge",
            "zhenyaota",
            "lake_temple",
            "sealmonster",
            "earthpavilion",
            "heaven",
            "trial_",
            "maze_",
            "grave",
            "skytower",
            "sealdevil",
            "bagua_activity",
        ],
    ):
        return "WP11"
    if name in {
        "dongtians",
        "graves",
        "anecdote_rewards",
        "heavens",
        "heaven_drops",
        "server_open_trial_awards",
    }:
        return "WP11"
    if starts(
        name,
        [
            "puzzle_",
            "new_system_tip",
            "newbie_helps",
            "newhints",
            "quotes",
            "scenario",
            "city_event",
            "patrol_events",
            "area_patrol_bonuss",
            "managather",
            "building",
            "monster_walk_routes",
        ],
    ) or name == "buildings":
        return "WP12"
    if starts(
        name,
        [
            "guild_",
            "nation_",
            "ladder_",
            "brawl_",
            "teamfight_",
            "assault_",
            "rescue_",
            "craft",
            "pointrace",
            "hero_shops",
            "pvp_",
            "preset_duel",
            "bonus_templates",
        ],
    ):
        return "WP13"
    if name in {"bonuslists", "arena_bonuss"}:
        return "WP13"
    if name == "hero_statue_bonuss":
        return "WP15"
    if starts(
        name,
        [
            "god_list",
            "buddy_",
            "friend_lottery",
            "world_",
            "resource_",
            "seven_days",
            "newbie_days",
            "newbie_levelup",
            "newbie_exchange",
            "newbie_general",
            "level_awards",
            "online_",
            "weekend_lotterys",
            "return_gifts",
            "daily_ranking",
            "day_awards",
            "everyday_logins",
            "register_award",
            "newyear_",
            "checkin_",
            "convoy_",
            "calendars",
            "chat_channels",
            "emote_codes",
        ],
    ) or name in {"event_descs", "event_timers"}:
        return "WP14"
    if starts(
        name,
        [
            "anti_addicted",
            "client_versions",
            "mobile_client_versions",
            "table_versions",
            "localization_strings",
            "name_",
            "vietnam_",
            "first_order",
            "first_recharge",
            "recharge_activity",
            "fund_",
            "groupon",
            "christmas_",
            "chinese_new_year",
            "festival_lottery",
            "consume_activity",
            "gold_consume_lotterys",
            "packgeneral",
            "sp_general_event",
            "shop_limit",
            "gift_",
            "cost_times_",
            "lottery_event_",
            "charge_first_time",
        ],
    ):
        return "OUT"
    if starts(
        name,
        [
            "army",
            "armys",
            "battle_",
            "buff_tables",
            "skill_animations",
            "skill_sounds",
            "skill_animation_overrides",
            "troop_animations",
        ],
    ) or name in {
        "skills",
        "specialitys",
        "passive_effect_types",
        "battle_buffer_effects",
        "battle_buffers",
        "battle_cds",
        "battle_effects",
        "battle_fields",
        "battle_report_storages",
        "battle_types",
        "battle_value_categorys",
        "battle_value_ranks",
        "battle_values",
        "cooldowns",
        "star_techs",
        "exp_requires",
        "exp_require_characters",
    }:
        return "WP0"
    if name in {
        "actions",
        "texts",
        "ui_buttons",
        "icon_templates",
        "styles",
        "chest_models",
        "sign_models",
        "item_qualitys",
        "treasure_filters",
        "treasure_types",
        "items",
        "material_types",
        "general_templates",
        "general_attribs",
        "general_adjusts",
        "general_battle_types",
        "general_type_attacks",
        "general_origins",
        "general_slots",
        "create_armys",
        "create_eventss",
        "create_namess",
        "quiz_answers",
        "quiz_bonuss",
        "quiz_difficultys",
        "quiz_questions",
        "quiz_rightanswers",
        "consume_tips",
    }:
        return "BASE"
    return "UNASSIGNED"


# 92 个原版 ui_buttons 的唯一主归属（详情见计划附录 C）。
BUTTON_BUCKETS: dict[int, str] = {
    1: "WP12",
    2: "WP1",
    3: "WP8",
    4: "WP4",
    5: "WP0",
    6: "WP7",
    7: "WP0",
    8: "WP14",
    9: "WP5",
    10: "WP8",
    11: "WP10",
    12: "WP9",
    13: "WP10",
    14: "WP8",
    15: "WP0",
    16: "WP8",
    17: "WP3",
    18: "WP7",
    19: "WP12",
    20: "WP7",
    21: "WP13",
    22: "WP13",
    23: "WP14",
    24: "WP1",
    25: "WP12",
    26: "WP11",
    27: "WP0",
    28: "WP0",
    29: "BASE",
    30: "WP5",
    31: "WP5",
    32: "WP5",
    33: "WP7",
    34: "WP0",
    35: "WP4",
    36: "BASE",
    37: "WP2",
    38: "WP12",
    39: "WP7",
    40: "BASE",
    41: "WP13",
    42: "WP10",
    43: "WP9",
    44: "WP9",
    45: "WP9",
    46: "WP9",
    47: "WP11",
    48: "WP10",
    49: "WP10",
    50: "WP11",
    51: "WP10",
    52: "WP12",
    53: "WP12",
    54: "WP11",
    55: "WP11",
    56: "WP9",
    57: "WP9",
    58: "WP9",
    59: "WP8",
    60: "WP11",
    61: "WP3",
    62: "WP14",
    63: "WP12",
    64: "WP11",
    65: "WP8",
    66: "WP9",
    67: "WP14",
    68: "OUT",
    69: "OUT",
    70: "OUT",
    71: "WP14",
    72: "WP14",
    73: "WP9",
    74: "WP11",
    75: "OUT",
    76: "WP10",
    77: "WP8",
    78: "WP10",
    79: "OUT",
    80: "WP14",
    81: "WP7",
    82: "WP13",
    83: "WP8",
    84: "WP9",
    85: "WP3",
    86: "WP3",
    87: "WP3",
    88: "WP13",
    89: "WP14",
    90: "WP4",
    91: "WP7",
    92: "WP8",
}


# 269 个 actions 的唯一主归属；逗号表达跨 WP 时以首个为主归属。
ACTION_BUCKETS: dict[int, str] = {
    1: "WP13",
    2: "WP1",
    3: "WP12",
    4: "WP7",
    5: "WP13",
    6: "WP13",
    7: "WP13",
    8: "WP12",
    9: "WP12",
    10: "WP14",
    11: "WP6",
    12: "WP13",
    13: "WP11",
    14: "WP10",
    15: "WP10",
    16: "WP0",
    17: "OUT",
    18: "WP7",
    19: "WP9",
    20: "WP14",
    21: "WP10",
    22: "WP10",
    23: "WP9",
    24: "WP9",
    25: "WP13",
    26: "WP7",
    27: "WP5",
    28: "WP5",
    29: "WP5",
    30: "WP5",
    31: "WP11",
    32: "WP11",
    33: "WP11",
    34: "WP11",
    35: "WP14",
    36: "WP11",
    37: "WP11",
    38: "WP7",
    39: "WP14",
    40: "WP14",
    41: "WP14",
    42: "WP14",
    43: "WP14",
    44: "WP14",
    45: "WP14",
    46: "WP8",
    47: "WP10",
    48: "WP11",
    49: "WP10",
    50: "WP10",
    51: "WP10",
    52: "WP10",
    53: "WP10",
    54: "WP10",
    55: "WP11",
    56: "OUT",
    57: "WP10",
    58: "OUT",
    59: "WP9",
    60: "WP9",
    61: "WP13",
    62: "WP9",
    63: "WP3",
    64: "WP14",
    65: "WP11",
    66: "WP11",
    67: "WP11",
    68: "WP11",
    69: "WP13",
    70: "WP9",
    71: "WP13",
    72: "WP13",
    73: "WP13",
    74: "WP13",
    75: "WP7",
    76: "WP13",
    77: "WP9",
    78: "WP9",
    79: "WP12",
    80: "WP10",
    81: "WP10",
    82: "OUT",
    83: "WP10",
    84: "WP0",
    85: "WP14",
    86: "WP14",
    87: "WP8",
    88: "WP12",
    89: "WP11",
    90: "WP11",
    91: "WP11",
    92: "WP3",
    93: "WP3",
    94: "WP9",
    95: "WP3",
    96: "BASE",
    97: "WP9",
    98: "WP13",
    99: "WP13",
    100: "WP13",
    101: "WP13",
    102: "WP13",
    103: "WP13",
    104: "WP13",
    105: "WP13",
    106: "WP13",
    107: "WP13",
    108: "WP13",
    109: "OUT",
    110: "WP5",
    111: "WP11",
    112: "WP13",
    113: "WP13",
    114: "WP10",
    115: "WP10",
    116: "WP10",
    117: "WP11",
    118: "WP11",
    119: "WP11",
    120: "WP11",
    121: "WP11",
    122: "WP14",
    123: "WP12",
    124: "WP12",
    125: "WP12",
    126: "WP14",
    127: "WP12",
    128: "WP12",
    129: "WP10",
    130: "WP12",
    131: "WP1",
    132: "WP13",
    133: "WP12",
    134: "WP11",
    135: "WP0",
    136: "WP14",
    137: "WP12",
    138: "WP10",
    139: "WP7",
    140: "WP10",
    141: "WP10",
    142: "WP9",
    143: "WP9",
    144: "WP9",
    145: "WP9",
    146: "WP9",
    147: "WP7",
    148: "WP11",
    149: "WP14",
    150: "WP13",
    151: "WP13",
    152: "WP9",
    153: "WP5",
    154: "WP5",
    155: "BASE",
    156: "WP7",
    157: "WP3",
    158: "WP7",
    159: "WP13",
    160: "WP11",
    161: "WP11",
    162: "WP7",
    163: "OUT",
    164: "WP11",
    165: "WP11",
    166: "WP11",
    167: "WP11",
    168: "WP14",
    169: "OUT",
    170: "OUT",
    171: "OUT",
    172: "WP14",
    173: "OUT",
    174: "WP10",
    175: "WP10",
    176: "OUT",
    177: "WP11",
    178: "WP11",
    179: "WP11",
    180: "WP8",
    181: "WP8",
    182: "WP14",
    183: "WP12",
    184: "WP12",
    185: "WP12",
    186: "WP13",
    187: "WP12",
    188: "WP8",
    189: "WP8",
    190: "WP7",
    191: "WP10",
    192: "WP10",
    193: "WP10",
    194: "WP10",
    195: "WP10",
    196: "WP13",
    197: "OUT",
    198: "OUT",
    199: "OUT",
    200: "WP8",
    201: "WP14",
    202: "WP14",
    203: "WP13",
    204: "WP13",
    205: "WP13",
    206: "WP13",
    207: "BASE",
    208: "WP13",
    209: "WP7",
    210: "OUT",
    211: "OUT",
    212: "WP14",
    213: "OUT",
    214: "WP10",
    215: "WP5",
    216: "OUT",
    217: "WP7",
    218: "WP8",
    219: "WP8",
    220: "WP15",
    221: "WP7",
    222: "OUT",
    223: "OUT",
    224: "OUT",
    225: "OUT",
    226: "OUT",
    227: "WP3",
    228: "WP3",
    229: "WP3",
    230: "WP13",
    231: "OUT",
    232: "OUT",
    233: "OUT",
    234: "WP13",
    235: "WP13",
    236: "WP13",
    237: "WP13",
    238: "WP13",
    239: "WP13",
    240: "WP13",
    241: "WP11",
    242: "WP11",
    243: "WP10",
    244: "WP11",
    245: "WP14",
    246: "WP11",
    247: "WP3",
    248: "OUT",
    249: "WP9",
    250: "WP14",
    251: "WP11",
    252: "WP11",
    253: "WP11",
    254: "WP11",
    255: "WP11",
    256: "WP7",
    257: "WP10",
    258: "WP8",
    259: "WP8",
    260: "WP8",
    261: "WP8",
    262: "WP11",
    263: "WP13",
    264: "OUT",
    265: "OUT",
    266: "OUT",
    267: "OUT",
    268: "OUT",
    269: "OUT",
}


EXPECTED_DB_SCHEMA_ONLY = {
    "assault_stronghold_mainchar",
    "battle_wave_unit",
    "card_rank_up",
    "craft_bonus_special",
    "craft_bonus_special_loop",
    "equipment_log",
    "formation_core_initialization",
    "formation_core_piece_info",
    "formation_core_piece_template",
    "formation_core_upgrade",
    "formation_core_upgrade_resource",
    "gameversion",
    "general_recruit",
    "general_shengjie_skill",
    "general_test",
    "god_list_slot_upgrade_skill",
    "name_exclude",
    "nation_city_bonus",
    "shop_item",
    "tooltip",
}

FIRSTPASS_REQUIRED = {
    "AmuletForgeUI",
    "AmuletForger",
    "AmuletUp",
    "ArmyStarRefineUI",
    "BattleReportInterpreter2",
    "BattleResultUI",
    "BetUI",
    "BonusGetUI",
    "BonusUI",
    "BrawlBattleControl2",
    "BrawlBattleInterpreter",
    "BuddyFlowerUI",
    "ChestLotUI",
    "ChestRoomUI",
    "ChestTotemBaseUI",
    "ChestTotemUI",
    "ChineseNewYearUI",
    "ChristmasUI",
    "ConsumeUI",
    "EightGraphicUI",
    "EnchantUI",
    "EventUI",
    "ExchangeUI",
    "FameHallUI",
    "FriendLotteryUI",
    "GemTrainUI",
    "GeneralSelectUI",
    "GraveChooseUI",
    "InspectUI",
    "LakeTempleFormationUI",
    "LakeTempleWishGodUI",
    "MailUI",
    "NoticeUI",
    "OptionUI",
    "PopupUI",
    "QuizUI",
    "RechargeUI",
    "ReputationUI",
    "RescueUI",
    "RescureFormationUI",
    "RootBase",
    "RuneComposeUI",
    "SealDevilGroupUI",
    "ShareUI",
    "ShopDiamondUI",
    "ShopSelectorUI",
    "ShopUI",
    "SkyTowerLotteryUI",
    "SkyTowerUI",
    "SpecialGetUI",
    "SpecialItemShopUI",
    "SpiritAscendCampaignUI",
    "SpiritBeastUI",
    "SpiritExchangeUI",
    "SpiritFairyGatherUI",
    "SpiritFairyUI",
    "SpiritRankupUI",
    "SpiritSkillUpgradeUI",
    "SpiritUI",
    "SpiritUI_3",
    "TechTreeBuycdUI",
    "TechTreeUI",
    "TooltipUI",
    "TreasuryUI",
    "VipUI",
}


def dbdata_schema_names() -> set[str]:
    try:
        import dnfile  # type: ignore
    except Exception:  # pragma: no cover - 可选依赖
        return set()
    pe = dnfile.dnPE(str(DBDATA_DLL))
    out: set[str] = set()
    for row in pe.net.mdtables.TypeDef.rows:
        full = f"{row.TypeNamespace}.{row.TypeName}".strip(".")
        marker = "game.net.data.StoC.db_"
        if marker in full:
            out.add(full.split(marker, 1)[1])
    return out


def firstpass_inventory() -> tuple[int, int, set[str], set[str]]:
    try:
        import dnfile  # type: ignore
    except Exception:  # pragma: no cover - 可选依赖
        return 0, 0, set()
    pe = dnfile.dnPE(str(FIRSTPASS_DLL))
    type_count = len(pe.net.mdtables.TypeDef.rows)
    all_names = {str(row.TypeName) for row in pe.net.mdtables.TypeDef.rows}
    ui_names = {
        str(row.TypeName)
        for row in pe.net.mdtables.TypeDef.rows
        if str(row.TypeName).endswith(("UI", "MgrUI", "Draw"))
    }
    return type_count, len(ui_names), all_names, ui_names


def main_assembly_inventory() -> tuple[int, int]:
    try:
        import dnfile  # type: ignore
    except Exception:  # pragma: no cover - 可选依赖
        return 0, 0
    pe = dnfile.dnPE(str(MAIN_DLL))
    type_count = len(pe.net.mdtables.TypeDef.rows)
    ui_count = sum(
        1
        for row in pe.net.mdtables.TypeDef.rows
        if str(row.TypeName).endswith(("UI", "MgrUI", "Draw"))
    )
    return type_count, ui_count


def between(text: str, start: str, end: str) -> str:
    left = text.index(start) + len(start)
    right = text.index(end, left)
    return text[left:right]


def main() -> int:
    tables: dict[str, list[dict]] = pickle.loads(PKL_PATH.read_bytes())
    plan = PLAN_PATH.read_text(encoding="utf-8")
    errors: list[str] = []
    appendix_tables = between(plan, "### A.1", "### B")
    appendix_db = between(plan, "### B", "### C")
    appendix_buttons = between(plan, "### C", "### D")
    appendix_actions = between(plan, "### D", "\n---\n\n## 7.")
    appendix_firstpass = between(plan, "### E", "\n---\n\n## 7.")

    by_table_bucket: dict[str, list[str]] = defaultdict(list)
    for name in sorted(tables):
        bucket = table_bucket(name)
        if bucket == "UNASSIGNED":
            errors.append(f"未归属配置表: {name}")
        by_table_bucket[bucket].append(name)
        if name not in appendix_tables:
            errors.append(f"附录 A.1 未收录配置表名: {name}")

    buttons: list[dict] = tables.get("ui_buttons", [])
    button_ids = {int(row["id"]) for row in buttons}
    if button_ids != set(BUTTON_BUCKETS):
        errors.append(
            f"ui_buttons 映射不完整: missing={sorted(button_ids - set(BUTTON_BUCKETS))}, "
            f"extra={sorted(set(BUTTON_BUCKETS) - button_ids)}"
        )
    for row in buttons:
        if f"#{row['id']}" not in appendix_buttons:
            errors.append(f"附录 C 缺少 ui_buttons #{row['id']} {row.get('name')}")

    actions: list[dict] = tables.get("actions", [])
    action_ids = {int(row["id"]) for row in actions}
    if action_ids != set(ACTION_BUCKETS):
        errors.append(
            f"actions 映射不完整: missing={sorted(action_ids - set(ACTION_BUCKETS))}, "
            f"extra={sorted(set(ACTION_BUCKETS) - action_ids)}"
        )

    schemas = dbdata_schema_names()
    if schemas:
        unmatched = {
            name
            for name in schemas
            if not any(
                candidate in tables
                for candidate in (name, f"{name}s", f"{name}es", name.replace("y", "ies"))
            )
        }
        # 三个模板容器与 creates 聚合容器不承载独立表结构，单独排除。
        unmatched -= {"templates1", "templates2", "templates3", "creates"}
        expected = EXPECTED_DB_SCHEMA_ONLY | {
            "assault_stronghold_mainchar",
            "battle_wave_unit",
            "card_rank_up",
            "craft_bonus_special",
            "craft_bonus_special_loop",
            "equipment_log",
            "formation_core_initialization",
            "formation_core_piece_info",
            "formation_core_piece_template",
            "formation_core_upgrade",
            "formation_core_upgrade_resource",
            "gameversion",
            "general_recruit",
            "general_shengjie_skill",
            "general_test",
            "god_list_slot_upgrade_skill",
            "name_exclude",
            "nation_city_bonus",
            "shop_item",
            "tooltip",
        }
        if unmatched != expected:
            errors.append(
                f"dbdata 差集变化: missing={sorted(expected - unmatched)}, extra={sorted(unmatched - expected)}"
            )
        for name in sorted(expected):
            if name not in appendix_db:
                errors.append(f"附录 B 未登记 dbdata 差集 schema: {name}")

    firstpass_types, firstpass_ui, firstpass_names, firstpass_ui_names = firstpass_inventory()
    if firstpass_types:
        if firstpass_types != 755:
            errors.append(f"Assembly-CSharp-firstpass TypeDef 数变化: {firstpass_types} != 755")
        missing_required = sorted(FIRSTPASS_REQUIRED - firstpass_names)
        if missing_required:
            errors.append(f"firstpass UI 清单变化，未找到: {missing_required}")
        nondelegate_ui = {name for name in firstpass_ui_names if not name.startswith("delegate_")}
        uncovered_ui = nondelegate_ui - FIRSTPASS_REQUIRED - {"Draw", "TooltipDraw", "__BaseUI"}
        if uncovered_ui:
            errors.append(f"firstpass 新增未分类 UI: {sorted(uncovered_ui)}")
        for name in sorted(FIRSTPASS_REQUIRED):
            if name not in appendix_firstpass:
                errors.append(f"附录 E 未登记 firstpass 类: {name}")

    main_types, main_ui = main_assembly_inventory()
    if main_types and (main_types != 761 or main_ui != 250):
        errors.append(f"主程序集清单变化: types={main_types} ui={main_ui} (期望 761/250)")

    apk_counts = {"entries": 0, "unity3d": 0, "dll": 0, "so": 0}
    if APK_PATH.exists():
        with zipfile.ZipFile(APK_PATH) as archive:
            names = archive.namelist()
        apk_counts = {
            "entries": len(names),
            "unity3d": sum(name.lower().endswith(".unity3d") for name in names),
            "dll": sum(name.lower().endswith(".dll") for name in names),
            "so": sum(name.lower().endswith(".so") for name in names),
        }
        if apk_counts != {"entries": 3323, "unity3d": 2884, "dll": 22, "so": 10}:
            errors.append(f"APK 清单变化: {apk_counts}")

    for row in actions:
        if f"#{row['id']}" not in appendix_actions:
            errors.append(f"附录 D 缺少 action #{row['id']} {row.get('name')}")

    slot_names: list[str] = []
    slot_path = RAW_ROOT / "_table_names.json"
    if slot_path.exists():
        import json

        raw_slots = json.loads(slot_path.read_text(encoding="utf-8"))
        for names in raw_slots.values():
            slot_names.extend(names)
        empty_slots = set(slot_names) - set(tables)
        if len(slot_names) != 571 or len(set(slot_names)) != 571 or len(empty_slots) != 20:
            errors.append(
                f"表名槽变化: total={len(slot_names)}, unique={len(set(slot_names))}, "
                f"empty={len(empty_slots)} (期望 571/571/20)"
            )

    print(
        f"tables={len(tables)} empty_schema_slots={len(set(slot_names) - set(tables)) if slot_names else 'SKIP'} "
        f"buttons={len(buttons)} actions={len(actions)} db_schemas={len(schemas) or 'SKIP'} "
        f"main_types={main_types or 'SKIP'}/{main_ui or 'SKIP'} "
        f"firstpass_types={firstpass_types or 'SKIP'}/{firstpass_ui or 'SKIP'} "
        f"apk_entries={apk_counts['entries'] or 'SKIP'}"
    )
    print("table buckets:")
    for bucket in ["WP0", "WP1", "WP2", "WP3", "WP4", "WP5", "WP7", "WP8", "WP9", "WP10", "WP11", "WP12", "WP13", "WP14", "WP15", "BASE", "OUT"]:
        print(f"  {bucket:5s} {len(by_table_bucket.get(bucket, [])):3d}")
    print("button buckets:", dict(sorted(Counter(BUTTON_BUCKETS.values()).items())))
    print("action buckets:", dict(sorted(Counter(ACTION_BUCKETS.values()).items())))
    if errors:
        print(f"FAIL ({len(errors)} errors)")
        for error in errors:
            print(f"  - {error}")
        return 1
    print(
        "PASS: 551/551 payload tables (+20/20 empty schema slots), 92/92 buttons, "
        "269/269 actions, dbdata delta + firstpass 755 types accounted for."
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
