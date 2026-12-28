#!/usr/bin/env python3
"""
WP11 高阶 PVE 副本群提取脚本（幂等 / 确定性）。

读取（只读）: E:\\google\\workspace\\js\\raw_assets\\_decoded_tables.pkl
输出:        data/tables/seed/wp11-pve.json

覆盖内容包括：
- 原表全量快照 `tables`（WP11 归属 59 表 + battle_types）与 `meta.tableCounts` / `meta.missing`；
- 由原表确定性派生的可玩配置 `config`：
  * dummy          木人巷 32 关（dummy_challenge_settings/templates，10 回合限制）
  * zhenyaota      镇妖塔 200 层（zhenyaota_templates/bounss）
  * trials         试炼塔 46 关（trial_maze_infos/settings/schedules）
  * bagua          八卦塔 5 模板 × 10 层 = 50 层（skytower_*）
  * earthPavilion  地阁 63 阶（earthpavilion_rewards/spirit_beasts）
  * sealMonster    斩妖训练 60 阶（sealmonster_*）
  * lakeTemple     兑泽寺 78 关条件试炼（lake_temple_*）
  * campaignTypes / graves / dongtians / sealDevilCampaigns / anecdotes / heavens 参考目录

约束：
- 绝不修改 raw_assets/ 与 data/tables/extracted/；
- 敌方 heroId 全部对齐 data/tables/seed/heroes.json，ITEM 奖励 itemId 全部对齐 items.json；
- 二次运行输出字节完全一致（无时间戳 / 无随机 / 稳定排序）。
"""
from __future__ import annotations

import argparse
import json
import math
import os
import pickle
import re
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[2]
SEED_DIR = REPO_ROOT / "data" / "tables" / "seed"
DEFAULT_OUT = SEED_DIR / "wp11-pve.json"

PKL_CANDIDATES = [
    Path(os.environ.get("WP11_PKL_PATH", "")) if os.environ.get("WP11_PKL_PATH") else None,
    REPO_ROOT.parent / "raw_assets" / "_decoded_tables.pkl",
    REPO_ROOT.parents[1] / "raw_assets" / "_decoded_tables.pkl" if len(REPO_ROOT.parents) > 1 else None,
    Path(r"E:\google\workspace\js\raw_assets\_decoded_tables.pkl"),
]

# WP11 归属 59 表（P9.5 计划附录 A）+ battle_types（23 种战役类型判定对照）
WP11_TABLES: list[str] = [
    "anecdote_rewards",
    "bagua_activitys",
    "campaign_copy_categorys",
    "campaign_copy_troop_armys",
    "campaign_copy_troops",
    "campaign_copys",
    "campaign_festivals",
    "campaign_fk_bonuss",
    "campaign_signs",
    "campaign_types",
    "campaigns",
    "dongtians",
    "dummy_challenge_settings",
    "dummy_challenge_templates",
    "earthpavilion_rewards",
    "earthpavilion_spirit_beasts",
    "grave_buy_prices",
    "grave_chest_chances",
    "grave_chest_costs",
    "grave_event_bonuss",
    "grave_event_chest_costs",
    "grave_superchest_costs",
    "graves",
    "heaven_campaigns",
    "heaven_drops",
    "heavens",
    "lake_temple_army_specs",
    "lake_temple_bonuss",
    "lake_temple_condition_templates",
    "lake_temple_condition_types",
    "lake_temple_troop_categorys",
    "maze_bg_assets",
    "maze_block_assets",
    "maze_layout_templates",
    "maze_object_settings",
    "maze_resource_items",
    "maze_resources",
    "maze_template_block_settings",
    "maze_worship_exchanges",
    "maze_worship_infos",
    "sealdevil_campaigns",
    "sealmonster_buffs",
    "sealmonster_cds",
    "sealmonster_exps",
    "sealmonster_refresh_golds",
    "server_open_trial_awards",
    "skytower_basic_drops",
    "skytower_challenge_times_buys",
    "skytower_lottery_remove_costs",
    "skytower_reward_chest_items",
    "skytower_settings",
    "skytower_spirit_beasts",
    "skytower_templates",
    "trial_battle_bonuss",
    "trial_maze_infos",
    "trial_maze_schedules",
    "trial_maze_settings",
    "zhenyaota_bounss",
    "zhenyaota_templates",
    "battle_types",
]

COLOR_TAG_RE = re.compile(r"#c=[0-9a-fA-F]{6}|#[nr]|\r|\n")

ARMY_ROLE_HERO_NAMES: list[tuple[str, str]] = [
    ("明月", "明月仙子"),
    ("文和", "贾诩"),
    ("曹军智囊", "郭嘉"),
    ("火神", "祝融"),
    ("孙氏兄妹", "孙策"),
    ("神秘人", "神秘人"),
    ("虎卫双雄", "典韦"),
    ("江东四都督", "周瑜"),
    ("乾天神将", "守卫天神"),
    ("乾天守卫", "众仙"),
    ("妖王", "妖王"),
    ("青龙", "东海龙王"),
    ("白虎", "黄飞虎"),
    ("朱雀", "朱雀"),
    ("玄武", "乌云仙"),
    ("古妖王", "王魔"),
    ("混沌", "战神吕布"),
    ("饕餮", "纣王"),
    ("凶兽骑", "崇黑虎"),
    ("巨兽", "龙须虎"),
    ("恶灵剑仙", "定光仙"),
    ("恶灵法师", "申公豹"),
    ("恶灵枪兵", "魔礼青"),
    ("恶灵之气", "众妖"),
    ("恶灵", "众妖"),
    ("鸟人", "雷震子"),
    ("火灵", "哪吒"),
    ("地灵", "土行孙"),
    ("妖兽", "众妖"),
    ("圆盾兵", "廖化"),
    ("大盾兵", "典韦"),
    ("铁甲大刀兵", "许褚"),
    ("大刀兵", "关平"),
    ("刀兵", "周仓"),
    ("长枪兵", "赵云"),
    ("重枪", "张飞"),
    ("重骑", "马超"),
    ("轻骑兵", "张辽"),
    ("影弓手", "黄忠"),
    ("弓手", "夏侯渊"),
    ("剧毒巫师", "贾诩"),
    ("巫师", "张角"),
    ("乐师", "蔡琰"),
    ("舞娘", "貂蝉"),
    ("医师", "华佗"),
    ("祭酒", "郭嘉"),
]

GUARDIAN_CYCLE_NAMES = [
    "守卫天神",
    "魔礼青",
    "魔礼红",
    "魔礼海",
    "魔礼寿",
    "哪吒",
    "杨戬",
    "雷震子",
    "云霄",
    "琼霄",
    "碧霄",
    "赵公明",
    "闻仲",
    "孔宣",
    "东海龙王",
    "南极仙翁",
]


def _int(value: Any, default: int = 0) -> int:
    try:
        if isinstance(value, bool):
            return int(value)
        if isinstance(value, (int, float)):
            if not math.isfinite(float(value)):
                return default
            return int(round(value))
        if value is None:
            return default
        return int(float(str(value).strip()))
    except (TypeError, ValueError):
        return default


def clean_text(raw: Any, fallback: str, max_len: int = 60) -> str:
    if raw is None:
        return fallback
    text = COLOR_TAG_RE.sub("", str(raw)).strip()
    text = re.sub(r"\s+", " ", text)
    return (text or fallback)[:max_len]


def sanitize(value: Any) -> Any:
    """递归清理不可 JSON 序列化的值；浮点保留 6 位小数保证确定性。"""
    if value is None or isinstance(value, (bool, int, str)):
        return value
    if isinstance(value, float):
        if not math.isfinite(value):
            return None
        rounded = round(value, 6)
        return int(rounded) if rounded.is_integer() else rounded
    if isinstance(value, dict):
        return {str(k): sanitize(v) for k, v in value.items()}
    if isinstance(value, (list, tuple, set)):
        return [sanitize(v) for v in value]
    return str(value)


def stable_rows(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """确定性排序：能按 id 数值排序则排序，否则保持 pkl 原顺序并清理字段。"""
    cleaned = [sanitize(dict(row)) for row in rows]
    if cleaned and all(isinstance(r.get("id"), int) for r in cleaned):
        return sorted(cleaned, key=lambda r: r["id"])
    return cleaned


def resolve_pkl_path(explicit: str | None) -> Path:
    if explicit:
        return Path(explicit)
    for candidate in PKL_CANDIDATES:
        if candidate is not None and candidate.exists():
            return candidate
    raise FileNotFoundError("未找到 raw_assets/_decoded_tables.pkl；请通过 --pkl 或 WP11_PKL_PATH 指定")


def load_seed_refs() -> tuple[dict[str, dict[str, Any]], dict[str, dict[str, Any]], set[str], list[str]]:
    heroes: list[dict[str, Any]] = json.loads((SEED_DIR / "heroes.json").read_text("utf-8"))
    items: list[dict[str, Any]] = json.loads((SEED_DIR / "items.json").read_text("utf-8"))
    hero_by_id = {h["id"]: h for h in heroes}
    hero_by_name = {h["name"]: h for h in heroes}
    item_ids = {i["id"] for i in items}
    pool_ids = sorted(h["id"] for h in heroes if h["id"] != "hero_main")
    return hero_by_id, hero_by_name, item_ids, pool_ids


def resolve_hero_id(
    raw_name: str,
    hero_by_name: dict[str, dict[str, Any]],
    hero_by_id: dict[str, dict[str, Any]],
    pool_ids: list[str],
    cycle_idx: int,
    fallback_id: str,
) -> str:
    cleaned = clean_text(raw_name, "")
    for prefix in ("精英", "英雄", "普通", "组队·"):
        cleaned = cleaned.replace(prefix, "")
    cleaned = re.sub(r"\d+星$", "", cleaned)
    cleaned = re.sub(r"（.*?）", "", cleaned).strip()
    if cleaned in hero_by_name:
        return hero_by_name[cleaned]["id"]
    for kw, target_name in ARMY_ROLE_HERO_NAMES:
        if kw in cleaned and target_name in hero_by_name:
            return hero_by_name[target_name]["id"]
    candidate = pool_ids[cycle_idx % len(pool_ids)]
    return candidate if candidate in hero_by_id else fallback_id


def build_hero_context(hero_by_id: dict[str, dict[str, Any]], hero_by_name: dict[str, dict[str, Any]], pool_ids: list[str]) -> dict[str, Any]:
    guardian_pool = [hero_by_name[n]["id"] for n in GUARDIAN_CYCLE_NAMES if n in hero_by_name]
    if len(guardian_pool) < 8:
        for hid in pool_ids:
            if hid not in guardian_pool:
                guardian_pool.append(hid)
            if len(guardian_pool) >= 12:
                break
    return {
        "hero_by_id": hero_by_id,
        "hero_by_name": hero_by_name,
        "pool_ids": pool_ids,
        "guardian_pool": guardian_pool,
    }


def derive_enemies(
    pkl: dict[str, list[dict[str, Any]]],
    ctx: dict[str, Any],
    campaign_id: int,
    level: int,
    key: int,
    max_enemies: int,
    troop_hint: int | None = None,
) -> list[dict[str, Any]]:
    """从原版 campaign_troop_armys 阵容派生九宫格敌方（无阵容表时退化为确定性武将池轮转）。"""
    max_enemies = max(1, min(6, max_enemies))
    guardian_pool: list[str] = ctx["guardian_pool"]
    pool_ids: list[str] = ctx["pool_ids"]
    hero_by_name = ctx["hero_by_name"]
    hero_by_id = ctx["hero_by_id"]

    rows = [
        r
        for r in pkl.get("campaign_troop_armys", [])
        if _int(r.get("idcampaign")) == campaign_id
        and _int(r.get("level"), 0) >= 0
        and r.get("idarmy") is not None
        and r.get("army_categorys") is not None
    ]
    by_troop: dict[int, list[dict[str, Any]]] = {}
    for r in rows:
        by_troop.setdefault(_int(r.get("idtroop")), []).append(r)

    chosen: list[dict[str, Any]] = []
    if by_troop:
        troop_keys = sorted(by_troop.keys())
        troop_key = troop_hint if (troop_hint is not None and troop_hint in by_troop) else troop_keys[(key - 1) % len(troop_keys)]
        chosen = by_troop[troop_key]
        # 只取带 army_name 的行，避免误用未命名占位
        named = [r for r in chosen if r.get("army_name") or r.get("idname")]
        if named:
            chosen = named
        chosen = sorted(
            chosen,
            key=lambda r: (0 if r.get("captain") else 1, _int(r.get("location"), 99), _int(r.get("id"))),
        )[:max_enemies]

    enemies: list[dict[str, Any]] = []
    used_slots: set[int] = set()
    fallback_id = guardian_pool[key % len(guardian_pool)]
    for idx, army in enumerate(chosen):
        is_cap = bool(army.get("captain"))
        if is_cap and 4 not in used_slots:
            slot = 4
        else:
            slot = next(s for s in [0, 1, 2, 3, 5, 6, 7, 8] if s not in used_slots)
        used_slots.add(slot)
        raw_name = str(army.get("army_name") or army.get("name") or "")
        if is_cap:
            hero_id = guardian_pool[(key + idx) % len(guardian_pool)]
        else:
            hero_id = resolve_hero_id(raw_name, hero_by_name, hero_by_id, pool_ids, key + idx, fallback_id)
        star = 2 if (is_cap and key >= 20) or (key >= 60 and idx == 0) else 1
        enemies.append({"heroId": hero_id, "level": max(1, level), "slot": slot, "star": star})

    if not enemies:
        count = min(max_enemies, 2 if key < 10 else 3)
        for idx in range(count):
            slot = [4, 0, 1, 2, 3, 5][idx] if idx < 6 else idx
            hero_id = guardian_pool[(key + idx) % len(guardian_pool)]
            enemies.append({"heroId": hero_id, "level": max(1, level), "slot": slot, "star": 1})
    return enemies


def map_treasure_reward(treasure_type: int, param: int, item_ids: set[str]) -> dict[str, Any]:
    """把原版 treasure_type / param1 映射为 Reward（只使用 items.json 真实存在的道具）。"""
    qty = max(1, param)
    if treasure_type == 57 and "item_mat_xuantie" in item_ids:
        return {"type": "ITEM", "itemId": "item_mat_xuantie", "amount": max(1, min(20, round(qty / 20)))}
    if treasure_type in (30, 72) and "item_mat_xingchen" in item_ids:
        return {"type": "ITEM", "itemId": "item_mat_xingchen", "amount": max(1, min(20, round(qty / 40)))}
    if treasure_type == 10 and "item_treasure_mibao" in item_ids:
        return {"type": "ITEM", "itemId": "item_treasure_mibao", "amount": max(1, min(5, round(qty / 20)))}
    if treasure_type == 6:
        return {"type": "SPIRIT", "amount": max(10, qty)}
    if treasure_type == 8:
        return {"type": "PLAYER_EXP", "amount": max(20, qty)}
    if treasure_type == 72 and "item_treasure_mibao" in item_ids:
        return {"type": "ITEM", "itemId": "item_treasure_mibao", "amount": 1}
    return {"type": "COPPER", "amount": max(100, qty)}


def stage_common(
    stage_id: str,
    index: int,
    name: str,
    level: int,
    enemies: list[dict[str, Any]],
    first_clear: list[dict[str, Any]],
    repeat: list[dict[str, Any]],
    **extra: Any,
) -> dict[str, Any]:
    stage: dict[str, Any] = {
        "id": stage_id,
        "index": index,
        "name": name,
        "recommendedLevel": max(1, level),
        "recommendedPower": max(100, 400 + level * 60 + index * 25),
        "staminaCost": int(extra.pop("stamina_cost", 0)),
        "enemies": enemies,
        "firstClearRewards": first_clear,
        "repeatRewards": repeat,
    }
    for key, value in extra.items():
        if value is not None:
            stage[key] = value
    return stage


def build_dummy(pkl: dict[str, list[dict[str, Any]]], ctx: dict[str, Any], item_ids: set[str]) -> dict[str, Any]:
    settings = (pkl.get("dummy_challenge_settings") or [{}])[0]
    open_level = max(1, _int(settings.get("user_open_level"), 30))
    max_turn = max(1, _int(settings.get("max_turn"), 10))
    refresh_seconds = max(60, _int(settings.get("refresh_time"), 72000))
    fast_times = max(1, _int(settings.get("fast_challenge_times"), 1))
    camps = {_int(c.get("id")): c for c in pkl.get("campaigns", [])}
    templates = sorted(pkl.get("dummy_challenge_templates", []), key=lambda r: _int(r.get("id")))
    stages: list[dict[str, Any]] = []
    for i, row in enumerate(templates, start=1):
        level = max(open_level, _int(row.get("challenge_level"), open_level))
        cid = _int(row.get("idcampaign"), 0)
        cname = clean_text(camps.get(cid, {}).get("name"), f"第{i}关", 20)
        enemies = derive_enemies(pkl, ctx, cid, level, i, 2 + (1 if i > 10 else 0) + (1 if i > 22 else 0))
        first = [
            {"type": "COPPER", "amount": 600 + level * 45},
            {"type": "SPIRIT", "amount": 40 + level * 3},
            {"type": "ITEM", "itemId": "item_mat_xuantie", "amount": 1 + i // 8},
        ]
        repeat = [
            {"type": "COPPER", "amount": 300 + level * 18},
            {"type": "PLAYER_EXP", "amount": 30 + level * 2},
        ]
        stages.append(
            stage_common(
                f"dummy_{i}",
                i,
                f"木人巷 · 第{i}关 {cname}",
                level,
                enemies,
                first,
                repeat,
                stamina_cost=5 if i > 5 else 0,
                maxTurn=max_turn,
                sourceId=_int(row.get("id"), i),
                sourceCampaignId=cid,
            )
        )
    milestones = [
        {
            "id": "dummy_milestone_1",
            "minDamage": 1000,
            "rewards": [{"type": "COPPER", "amount": 800}, {"type": "SPIRIT", "amount": 60}],
        },
        {
            "id": "dummy_milestone_2",
            "minDamage": 3000,
            "rewards": [{"type": "COPPER", "amount": 2400}, {"type": "SPIRIT", "amount": 180}],
        },
        {
            "id": "dummy_milestone_3",
            "minDamage": 8000,
            "rewards": [{"type": "COPPER", "amount": 6000}, {"type": "ITEM", "itemId": "item_treasure_mibao", "amount": 1}],
        },
    ]
    return {
        "openLevel": open_level,
        "maxTurn": max_turn,
        "refreshSeconds": refresh_seconds,
        "fastChallengeTimes": fast_times,
        "dailyChallengeLimit": 10,
        "sweepDailyLimit": fast_times,
        "sweepStaminaCost": 0,
        "tower": True,
        "damageMilestones": milestones,
        "stages": stages,
    }


def build_zhenyaota(pkl: dict[str, list[dict[str, Any]]], ctx: dict[str, Any]) -> dict[str, Any]:
    templates = [r for r in pkl.get("zhenyaota_templates", []) if r.get("id") is not None and r.get("campaign") is not None]
    templates.sort(key=lambda r: _int(r.get("id")))
    bounss = sorted(pkl.get("zhenyaota_bounss", []), key=lambda r: _int(r.get("id")))
    bonus_by_level: dict[int, dict[str, Any]] = {}
    for row in bounss:
        bonus_by_level[_int(row.get("level"), _int(row.get("id")))] = row
    camps = {_int(c.get("id")): c for c in pkl.get("campaigns", [])}
    floors: list[dict[str, Any]] = []
    for i, row in enumerate(templates, start=1):
        floor = _int(row.get("id"), i)
        level = max(1, _int(row.get("level"), 90))
        cid = _int(row.get("campaign"), 0)
        cname = clean_text(camps.get(cid, {}).get("name"), "镇妖塔", 20)
        troop_hint = _int(row.get("troop"), 0)
        enemy_cap = 2 + (1 if floor > 10 else 0) + (1 if floor > 50 else 0) + (1 if floor > 120 else 0)
        enemies = derive_enemies(pkl, ctx, cid, level, floor, enemy_cap, troop_hint=troop_hint)
        bonus = bonus_by_level.get(floor) or bonus_by_level.get(i) or {}
        ttype = _int(bonus.get("treasure_type"), 0)
        param = max(60, _int(bonus.get("param1"), 0))
        bonus_reward = map_treasure_reward(ttype, param, set())
        first = [
            {"type": "COPPER", "amount": 800 + floor * 55},
            {"type": "SPIRIT", "amount": 60 + floor * 5},
            {"type": "ITEM", "itemId": "item_mat_xuantie", "amount": 1 + min(20, floor // 10)},
            {"type": "HERO_EXP", "amount": 60 + floor * 8},
        ]
        if ttype == 95:
            first.append({"type": "SPIRIT", "amount": max(80, param * 20)})
        elif ttype in (96, 98):
            first.append({"type": "COPPER", "amount": max(150, param * 4)})
        else:
            first.append(bonus_reward)
        repeat = [
            {"type": "COPPER", "amount": 400 + floor * 28},
            {"type": "HERO_EXP", "amount": 30 + floor * 4},
        ]
        floors.append(
            stage_common(
                f"zhenyaota_{floor}",
                floor,
                f"{cname} · 第{floor}层",
                level,
                enemies,
                first,
                repeat,
                stamina_cost=0 if floor <= 3 else 5,
                sourceId=_int(row.get("id"), floor),
                sourceCampaignId=cid,
                sourceLevel=level,
            )
        )
    return {
        "openLevel": 1,
        "dailyChallengeLimit": 20,
        "sweepDailyLimit": 1,
        "sweepStaminaCost": 5,
        "tower": True,
        "floors": floors,
    }


def build_trials(pkl: dict[str, list[dict[str, Any]]], ctx: dict[str, Any]) -> dict[str, Any]:
    infos = sorted(pkl.get("trial_maze_infos", []), key=lambda r: _int(r.get("idtrial_maze"), _int(r.get("id"))))
    settings_by_trial: dict[int, dict[str, Any]] = {}
    for row in pkl.get("trial_maze_settings", []):
        settings_by_trial[_int(row.get("idtrial"), _int(row.get("id")))] = row
    schedule = (pkl.get("trial_maze_schedules") or [{}])[0]
    stages: list[dict[str, Any]] = []
    for i, row in enumerate(infos, start=1):
        tid = _int(row.get("idtrial_maze"), _int(row.get("id"), i))
        # pkl 中存在 id 与 idtrial_maze 错位 1 的行，按顺序索引回退
        setting = settings_by_trial.get(tid) or settings_by_trial.get(i) or {}
        enter_level = max(1, _int(row.get("enter_level"), _int(row.get("level"), 20 + i * 2)))
        level = max(enter_level, 20 + i * 2)
        start_hp = max(1, _int(setting.get("start_hp"), 5))
        god_turn = max(1, _int(setting.get("god_turn_num"), 5))
        turn_limit = max(1, _int(setting.get("turn_limit"), 1))
        enemies = derive_enemies(pkl, ctx, 0, level, i, 2 + (1 if i > 12 else 0) + (1 if i > 30 else 0))
        first = [
            {"type": "COPPER", "amount": 700 + i * 70},
            {"type": "PLAYER_EXP", "amount": 80 + i * 8},
            {"type": "ITEM", "itemId": "item_mat_xingchen", "amount": 1 + i // 10},
        ]
        if i % 5 == 0:
            first.append({"type": "GOLD", "amount": 10 + i // 5})
        repeat = [
            {"type": "COPPER", "amount": 350 + i * 32},
            {"type": "PLAYER_EXP", "amount": 40 + i * 4},
        ]
        stages.append(
            stage_common(
                f"trial_{tid}",
                i,
                clean_text(row.get("name"), f"试炼塔 · 第{i}关", 30),
                level,
                enemies,
                first,
                repeat,
                stamina_cost=5,
                maxTurn=Math_ceil(turn_limit + god_turn, 6),
                startHp=start_hp,
                godTurnNum=god_turn,
                turnLimit=turn_limit,
                sourceId=tid,
                sourceLevel=enter_level,
            )
        )
    return {
        "openLevel": max(1, min((s["recommendedLevel"] for s in stages), default=25)),
        "dailyChallengeLimit": 12,
        "sweepDailyLimit": 1,
        "sweepStaminaCost": 5,
        "tower": True,
        "schedule": {
            "startTimestamp": _int(schedule.get("start_timestamp"), 0),
            "endTimestamp": _int(schedule.get("end_timestamp"), 0),
        },
        "stages": stages,
    }


def Math_ceil(value: int, minimum: int) -> int:
    return max(minimum, int(value))


def build_bagua(pkl: dict[str, list[dict[str, Any]]], ctx: dict[str, Any], item_ids: set[str]) -> dict[str, Any]:
    settings = (pkl.get("skytower_settings") or [{}])[0]
    daily = max(1, _int(settings.get("challenge_times"), 6))
    lottery_num = max(1, _int(settings.get("lottery_item_num"), 5))
    revive_num = max(0, _int(settings.get("give_revive_num"), 1))
    gold_times = max(1, _int(settings.get("gold_challenge_times"), 6))
    remove_costs = [0] + sorted(
        _int(r.get("cost"), 0) for r in pkl.get("skytower_lottery_remove_costs", []) if r.get("cost") is not None
    )[:5]
    buys = [
        {
            "times": _int(r.get("times"), i + 1),
            "needTreasure": _int(r.get("need_treasure"), 0),
            "param": _int(r.get("param1"), 0),
        }
        for i, r in enumerate(sorted(pkl.get("skytower_challenge_times_buys", []), key=lambda x: _int(x.get("times"), _int(x.get("id")))))
    ]
    camps = {_int(c.get("id")): c for c in pkl.get("campaigns", [])}
    basic = {(_int(r.get("idskytower_template")), _int(r.get("floor"))): r for r in pkl.get("skytower_basic_drops", [])}
    chest_by: dict[tuple[int, int], list[dict[str, Any]]] = {}
    for r in pkl.get("skytower_reward_chest_items", []):
        chest_by.setdefault((_int(r.get("idskytower_template")), _int(r.get("floor"))), []).append(r)
    troops_by_camp: dict[int, list[dict[str, Any]]] = {}
    for row in pkl.get("campaign_troops", []):
        troops_by_camp.setdefault(_int(row.get("idcampaign")), []).append(row)

    templates = sorted(pkl.get("skytower_templates", []), key=lambda r: _int(r.get("idskytower_template")))
    template_groups: list[dict[str, Any]] = []
    stages: list[dict[str, Any]] = []
    global_floor = 0
    for tmpl in templates:
        t_idx = _int(tmpl.get("idskytower_template"), 1)
        cid = _int(tmpl.get("idcampaign"), 300)
        cname = clean_text(camps.get(cid, {}).get("name"), f"八卦塔·第{t_idx}重", 24)
        troops = sorted(troops_by_camp.get(cid, []), key=lambda r: _int(r.get("idtroop")))[:10]
        start_floor = global_floor + 1
        for local_idx in range(1, len(troops) + 1):
            global_floor += 1
            troop_row = troops[local_idx - 1]
            level = 60 + (global_floor - 1) * 1
            enemies = derive_enemies(
                pkl,
                ctx,
                cid,
                level,
                global_floor,
                2 + (1 if global_floor > 8 else 0) + (1 if global_floor > 20 else 0) + (1 if global_floor > 35 else 0),
                troop_hint=_int(troop_row.get("idtroop"), local_idx),
            )
            basic_row = basic.get((t_idx, local_idx), {})
            iron = max(1, min(10, _int(basic_row.get("iron_num"), 5) // 5 + t_idx))
            first = [
                {"type": "COPPER", "amount": 1000 + global_floor * 80},
                {"type": "SPIRIT", "amount": 80 + global_floor * 6},
                {"type": "ITEM", "itemId": "item_mat_xuantie", "amount": iron},
            ]
            repeat = [
                {"type": "COPPER", "amount": 500 + global_floor * 40},
                {"type": "SPIRIT", "amount": 40 + global_floor * 3},
            ]
            if global_floor % 5 == 0:
                first.append({"type": "GOLD", "amount": 10})
            chest_pool: list[dict[str, Any]] = []
            for c_idx, c_row in enumerate(chest_by.get((t_idx, local_idx), [])[:6], start=1):
                ttype = _int(c_row.get("idtreasure_type"), 4)
                param = _int(c_row.get("param1"), 100)
                reward = map_treasure_reward(ttype, param, item_ids)
                quality_num = _int(c_row.get("quality"), 3)
                quality = {1: "BLUE", 2: "BLUE", 3: "PURPLE", 4: "GOLD", 5: "RED", 6: "GOD", 7: "GOD"}.get(quality_num, "PURPLE")
                chest_pool.append(
                    {
                        "id": f"bagua_chest_{t_idx}_{local_idx}_{c_idx}",
                        "reward": reward,
                        "weight": max(1, _int(c_row.get("weight"), 8)),
                        "quality": quality,
                        "isSpecial": bool(c_row.get("isspecial")),
                    }
                )
            stages.append(
                stage_common(
                    f"bagua_{global_floor}",
                    global_floor,
                    f"{cname} · 第{local_idx}层",
                    level,
                    enemies,
                    first,
                    repeat,
                    stamina_cost=0 if global_floor <= 3 else 5,
                    chestPool=chest_pool if chest_pool else None,
                    sourceId=_int(tmpl.get("idskytower_template"), t_idx),
                    sourceCampaignId=cid,
                    sourceLevel=level,
                )
            )
        template_groups.append(
            {
                "index": t_idx,
                "name": cname,
                "challengeLevel": _int(tmpl.get("challenge_level"), 60 + (t_idx - 1) * 5),
                "ground": _int(tmpl.get("ground"), 41),
                "startFloor": start_floor,
                "endFloor": global_floor,
                "sourceCampaignId": cid,
            }
        )
    return {
        "openLevel": max(1, min((g["challengeLevel"] for g in template_groups), default=60)),
        "dailyChallengeLimit": daily,
        "sweepDailyLimit": 1,
        "sweepStaminaCost": 5,
        "tower": True,
        "goldChallengeTimes": gold_times,
        "reviveNum": revive_num,
        "lotteryItemNum": lottery_num,
        "removeCosts": remove_costs,
        "challengeTimeBuys": buys,
        "templates": template_groups,
        "stages": stages,
    }


def build_earth_pavilion(pkl: dict[str, list[dict[str, Any]]], ctx: dict[str, Any]) -> dict[str, Any]:
    rows = sorted(pkl.get("earthpavilion_rewards", []), key=lambda r: _int(r.get("level")))
    beasts = sorted(pkl.get("earthpavilion_spirit_beasts", []), key=lambda r: _int(r.get("id")))
    stages: list[dict[str, Any]] = []
    for i, row in enumerate(rows, start=1):
        level = max(20, min(200, 80 + i * 2))
        p1 = max(1, _int(row.get("param1"), 40))
        p5 = max(1, _int(row.get("param5"), 60))
        enemies = derive_enemies(pkl, ctx, 0, level, 500 + i, 2 + (1 if i > 10 else 0) + (1 if i > 30 else 0) + (1 if i > 50 else 0))
        first = [
            {"type": "COPPER", "amount": p1 * 60},
            {"type": "SPIRIT", "amount": p5 * 30},
            {"type": "ITEM", "itemId": "item_treasure_mibao", "amount": 1},
        ]
        repeat = [
            {"type": "COPPER", "amount": p1 * 20},
            {"type": "SPIRIT", "amount": p5 * 10},
        ]
        stages.append(
            stage_common(
                f"earth_{i}",
                i,
                f"地阁 · 第{i}重（原版等级 {_int(row.get('level'), 0)}）",
                level,
                enemies,
                first,
                repeat,
                stamina_cost=5,
                sourceId=_int(row.get("level"), i),
                sourceLevel=_int(row.get("level"), 0),
            )
        )
    return {
        "openLevel": 80,
        "dailyChallengeLimit": 5,
        "sweepDailyLimit": 1,
        "sweepStaminaCost": 0,
        "tower": True,
        "spiritBeastIds": [str(_int(b.get("idspirit_beast"), _int(b.get("id"), 0))) for b in beasts],
        "stages": stages,
    }


def build_seal_monster(pkl: dict[str, list[dict[str, Any]]], ctx: dict[str, Any]) -> dict[str, Any]:
    rows = sorted(pkl.get("sealmonster_exps", []), key=lambda r: _int(r.get("id")))
    buffs = [{"buff": _int(r.get("buff"), 0), "exp": _int(r.get("exp"), 0)} for r in pkl.get("sealmonster_buffs", [])]
    cds = [{"time": _int(r.get("time"), 0), "cd": _int(r.get("cd"), 0)} for r in pkl.get("sealmonster_cds", [])]
    refresh = [
        {"times": _int(r.get("times"), i * 2), **({"gold": _int(r.get("gold"), 0)} if r.get("gold") is not None else {})}
        for i, r in enumerate(sorted(pkl.get("sealmonster_refresh_golds", []), key=lambda x: _int(x.get("times"), _int(x.get("id")))), start=1)
    ]
    stages: list[dict[str, Any]] = []
    for i, row in enumerate(rows, start=1):
        raw_level = max(20, _int(row.get("level"), 20))
        difficult = max(1, _int(row.get("difficult"), 1))
        exp = max(10, _int(row.get("exp"), 60))
        level = max(20, min(200, raw_level))
        enemies = derive_enemies(pkl, ctx, 0, level, 800 + i, 2 + (1 if difficult >= 2 else 0) + (1 if difficult >= 4 else 0))
        first = [
            {"type": "HERO_EXP", "amount": exp * 2},
            {"type": "COPPER", "amount": 400 + raw_level * 4},
        ]
        repeat = [
            {"type": "HERO_EXP", "amount": exp},
            {"type": "COPPER", "amount": 200 + raw_level * 2},
        ]
        stages.append(
            stage_common(
                f"sealmonster_{i}",
                i,
                f"斩妖训练 · 第{i}关（Lv.{raw_level} · 强度{difficult}）",
                level,
                enemies,
                first,
                repeat,
                stamina_cost=5,
                expReward=exp,
                sourceId=_int(row.get("id"), i),
                sourceLevel=raw_level,
            )
        )
    return {
        "openLevel": 27,
        "dailyChallengeLimit": 10,
        "sweepDailyLimit": 0,
        "sweepStaminaCost": 0,
        "tower": True,
        "buffs": buffs,
        "cds": cds,
        "refreshGolds": refresh,
        "stages": stages,
    }


def build_lake_temple(pkl: dict[str, list[dict[str, Any]]], ctx: dict[str, Any], item_ids: set[str]) -> dict[str, Any]:
    bonuss: dict[tuple[int, int], int] = {}
    for r in pkl.get("lake_temple_bonuss", []):
        key = (_int(r.get("idlevel")), _int(r.get("treasure_rank")))
        bonuss[key] = max(1, _int(r.get("treasure_count"), 500))
    cond_types = [
        {"id": _int(r.get("idcond_tyoe"), i + 1), "desc": clean_text(r.get("desc"), f"条件{i + 1}", 60)}
        for i, r in enumerate(sorted(pkl.get("lake_temple_condition_types", []), key=lambda x: _int(x.get("idcond_tyoe"))))
    ]
    specs = [
        {"id": _int(r.get("id"), i + 1), "spec": clean_text(r.get("spec"), "spec", 40), "param": _int(r.get("param"), 0)}
        for i, r in enumerate(sorted(pkl.get("lake_temple_army_specs", []), key=lambda x: _int(x.get("id"))))
    ]
    rows = sorted(pkl.get("lake_temple_condition_templates", []), key=lambda r: _int(r.get("id")))
    stages: list[dict[str, Any]] = []
    for i, row in enumerate(rows, start=1):
        level = max(30, min(200, 30 + i))
        cond_type = _int(row.get("cond_type1"), 1)
        cond_param = _int(row.get("cond_param1"), 1)
        levelup_type = _int(row.get("levelup_cond_type"), 1)
        levelup_param = _int(row.get("levelup_cond_param"), 2)
        max_level = max(1, _int(row.get("max_level"), 999))
        idlevel = ((i - 1) % 100) + 1
        rank = min(10, ((i - 1) // 100) + 1)
        count = bonuss.get((idlevel, rank)) or bonuss.get((idlevel, 1)) or (500 + i * 20)
        enemies = derive_enemies(pkl, ctx, 0, level, 1500 + i, 2 + (1 if cond_type >= 5 else 0) + (1 if cond_type >= 6 else 0))
        first = [
            {"type": "COPPER", "amount": count * 2},
            {"type": "SPIRIT", "amount": max(20, count // 5)},
            {"type": "ITEM", "itemId": "item_mat_xingchen", "amount": 1 + i // 20},
        ]
        repeat = [
            {"type": "COPPER", "amount": count},
            {"type": "SPIRIT", "amount": max(10, count // 10)},
        ]
        stages.append(
            stage_common(
                f"lakedungeon_{i}",
                i,
                f"兑泽寺 · 第{i}关（条件{cond_type}-{cond_param}）",
                level,
                enemies,
                first,
                repeat,
                stamina_cost=5,
                condition={
                    "type": cond_type,
                    "param": cond_param,
                    "levelupType": levelup_type,
                    "levelupParam": levelup_param,
                    "maxLevel": max_level,
                },
                sourceId=_int(row.get("id"), i),
                sourceLevel=level,
            )
        )
    return {
        "openLevel": 30,
        "dailyChallengeLimit": 6,
        "sweepDailyLimit": 0,
        "sweepStaminaCost": 0,
        "tower": True,
        "conditionTypes": cond_types,
        "armySpecs": specs,
        "stages": stages,
    }


def build_reference(pkl: dict[str, list[dict[str, Any]]]) -> dict[str, Any]:
    camps = {_int(c.get("id")): c for c in pkl.get("campaigns", [])}
    return {
        "campaignTypes": [
            {
                "id": _int(r.get("id"), 0),
                "name": clean_text(r.get("name"), "未命名"),
                "desc": clean_text(r.get("desc"), "", 120),
                "chapter": bool(r.get("chapter")),
                "anecdote": bool(r.get("anecdote")),
                "copy": bool(r.get("copy")),
            }
            for r in pkl.get("campaign_types", [])
        ],
        "battleTypes": [
            {"id": _int(r.get("id"), 0), "name": clean_text(r.get("name"), ""), "desc": clean_text(r.get("desc"), "")}
            for r in pkl.get("battle_types", [])
        ],
        "graves": [
            {
                "id": _int(r.get("id")),
                "name": clean_text(r.get("name"), f"皇陵{_int(r.get('id'))}"),
                "sourceCampaignId": _int(r.get("idcampaign")),
                "minLevel": _int(r.get("min_level")),
                "maxLevel": _int(r.get("max_level")),
                "soldierBase": _int(r.get("soldier_base")),
            }
            for r in sorted(pkl.get("graves", []), key=lambda x: _int(x.get("id")))
        ],
        "dongtians": [
            {
                "id": _int(r.get("id")),
                "name": clean_text(r.get("name"), f"洞天{_int(r.get('id'))}"),
                "unlockLevel": _int(r.get("unlock_level")),
                "sourceCampaignId": _int(r.get("idcampaign")),
                "drops": [_int(r.get("drop1")), _int(r.get("drop2")), _int(r.get("drop3"))],
            }
            for r in sorted(pkl.get("dongtians", []), key=lambda x: _int(x.get("id")))
        ],
        "sealDevilCampaigns": [
            {
                "sourceCampaignId": _int(r.get("idcampaign")),
                "stage": _int(r.get("idstage")),
                "step": _int(r.get("idstep")),
                "startLevel": _int(r.get("start_level")),
                "name": clean_text(camps.get(_int(r.get("idcampaign")), {}).get("name"), "封魔战役"),
            }
            for r in sorted(pkl.get("sealdevil_campaigns", []), key=lambda x: (_int(x.get("idcampaign")), _int(x.get("idstep"))))
        ],
        "anecdotes": [
            {
                "id": _int(r.get("id")),
                "days": _int(r.get("days")),
                "awardTypes": [_int(r.get("award1_type")), _int(r.get("award2_type")), _int(r.get("award3_type"))],
                "awardParams": [_int(r.get("award1_param")), _int(r.get("award2_param")), _int(r.get("award3_param"))],
            }
            for r in sorted(pkl.get("anecdote_rewards", []), key=lambda x: _int(x.get("id")))
        ],
        "heavens": [
            {
                "id": _int(r.get("id")),
                "name": clean_text(r.get("name"), "幻境"),
                "visibleLevel": _int(r.get("visible_level")),
                "unlockLevel": _int(r.get("unlock_level")),
                "campaignCount": _int(r.get("campaign_count")),
            }
            for r in sorted(pkl.get("heavens", []), key=lambda x: _int(x.get("id")))
        ],
        "baguaActivities": [
            {"id": _int(r.get("id")), "type": _int(r.get("type"))}
            for r in sorted(pkl.get("bagua_activitys", []), key=lambda x: _int(x.get("id")))
        ],
        "trialBattleBonuss": [
            {
                "level": _int(r.get("level")),
                "expExpr": str(r.get("exp") or ""),
                "moneyExpr": str(r.get("money_amount") or ""),
                "moneyMaxExpr": str(r.get("money_amount_max") or ""),
            }
            for r in pkl.get("trial_battle_bonuss", [])
        ],
        "serverOpenTrialAwards": [
            {"day": _int(r.get("day"), idx * 2), "exp": _int(r.get("exp"))}
            for idx, r in enumerate(pkl.get("server_open_trial_awards", []), start=1)
        ],
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="WP11 PVE 配置表确定性提取")
    parser.add_argument("--pkl", default=None, help="raw_assets/_decoded_tables.pkl 路径（只读）")
    parser.add_argument("--out", default=str(DEFAULT_OUT), help="输出 JSON 路径")
    args = parser.parse_args()

    pkl_path = resolve_pkl_path(args.pkl)
    with pkl_path.open("rb") as handle:
        raw = pickle.load(handle)

    hero_by_id, hero_by_name, item_ids, pool_ids = load_seed_refs()
    ctx = build_hero_context(hero_by_id, hero_by_name, pool_ids)

    tables: dict[str, list[dict[str, Any]]] = {}
    table_counts: dict[str, int] = {}
    missing: list[str] = []
    for name in WP11_TABLES:
        rows = raw.get(name)
        if rows is None:
            missing.append(name)
            tables[name] = []
            table_counts[name] = 0
            continue
        cleaned = stable_rows(list(rows))
        if name == "earthpavilion_rewards":
            def zigzag(value: Any) -> int:
                raw_value = int(value or 0)
                return (raw_value >> 1) ^ -(raw_value & 1)

            decoded = []
            for row in cleaned:
                next_row = dict(row)
                for field in (
                    "reward1", "param1", "reward2", "param2", "reward3", "param3",
                    "reward4", "param4", "reward5", "param5",
                    "level_reward", "level_reward_param0",
                ):
                    if field in next_row:
                        next_row[field] = zigzag(next_row[field])
                decoded.append(next_row)
            cleaned = decoded
        tables[name] = cleaned
        table_counts[name] = len(cleaned)

    config = {
        "dummy": build_dummy(raw, ctx, item_ids),
        "zhenyaota": build_zhenyaota(raw, ctx),
        "trials": build_trials(raw, ctx),
        "bagua": build_bagua(raw, ctx, item_ids),
        "earthPavilion": build_earth_pavilion(raw, ctx),
        "sealMonster": build_seal_monster(raw, ctx),
        "lakeTemple": build_lake_temple(raw, ctx, item_ids),
        **build_reference(raw),
    }

    payload = {
        "version": 1,
        "source": "raw_assets/_decoded_tables.pkl",
        "meta": {
            "wp": "WP11",
            "generator": "scripts/extract/build-wp11-pve.py",
            "sourceTableCount": len(WP11_TABLES),
            "tableCounts": table_counts,
            "totalRows": sum(table_counts.values()),
            "missing": missing,
        },
        "tables": tables,
        "config": config,
    }

    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    serialized = json.dumps(payload, ensure_ascii=False, indent=2, allow_nan=False) + "\n"
    if out_path.exists() and out_path.read_text("utf-8") == serialized:
        print(f"[wp11] unchanged: {out_path} ({len(serialized.encode('utf-8'))} bytes)")
    else:
        out_path.write_text(serialized, encoding="utf-8", newline="\n")
        print(f"[wp11] wrote: {out_path} ({len(serialized.encode('utf-8'))} bytes)")

    print(f"[wp11] tables={len(WP11_TABLES)} rows={sum(table_counts.values())} missing={len(missing)}")
    for mode in ("dummy", "zhenyaota", "trials", "bagua", "earthPavilion", "sealMonster", "lakeTemple"):
        section = config[mode]
        count = len(section.get("stages") or section.get("floors") or [])
        print(f"[wp11] {mode}: {count} stages")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
