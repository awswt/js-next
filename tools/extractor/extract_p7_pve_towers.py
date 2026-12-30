"""Phase 7 WT-3 配置表提取脚本：
从原版已解码 device JSON（js-origin/extracted/tables/device）提取通天塔（skytower*）、封魔/降魔（sealdevil*/sealmonster*）、
试炼副本（trial*/campaign_copys）标准化 JSON，输出至 data/tables/seed/p7-pve-towers.json。

约束：
- 只读读取 js-origin/extracted/tables/device，严禁修改或提交原版资产；
- 全部敌方 heroId 严格对齐 data/tables/seed/heroes.json；
- 全部 ITEM 类奖励 itemId 严格对齐 data/tables/seed/items.json；
- 同关卡敌方九宫格 slot ∈ [0, 8] 唯一不重复。
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Any

_SCRIPT_DIR = Path(__file__).resolve().parent
if str(_SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(_SCRIPT_DIR))

from config import REPO_ROOT  # noqa: E402

_EXTRACT_DIR = REPO_ROOT / "scripts" / "extract"
if str(_EXTRACT_DIR) not in sys.path:
    sys.path.insert(0, str(_EXTRACT_DIR))

from lib.origin_tables import (  # noqa: E402
    SOURCE_LABEL,
    load_tables,
    resolve_origin_dir,
)

SEED_DIR = REPO_ROOT / "data" / "tables" / "seed"
DEFAULT_OUT_PATH = SEED_DIR / "p7-pve-towers.json"

COLOR_TAG_RE = re.compile(r"#c=[0-9a-fA-F]{6}|#[nr]|\r|\n")

QUALITY_MAP = {
    1: "BLUE",
    2: "BLUE",
    3: "PURPLE",
    4: "GOLD",
    5: "RED",
    6: "GOD",
    7: "GOD",
}

# 原版 1..15 格到现代 3×3 九宫格（0..8：前排 0..2，中排 3..5，后排 6..8）的确定性折叠映射
LOC_TO_SLOT_PREFERRED: dict[int, list[int]] = {
    1: [0, 3, 1, 2, 4, 5, 6, 7, 8],
    2: [1, 0, 2, 4, 3, 5, 7, 6, 8],
    3: [2, 1, 0, 5, 4, 3, 8, 7, 6],
    4: [0, 1, 2, 3, 4, 5, 6, 7, 8],
    5: [2, 1, 0, 5, 4, 3, 8, 7, 6],
    6: [3, 4, 0, 5, 1, 2, 6, 7, 8],
    7: [4, 3, 5, 1, 0, 2, 7, 6, 8],
    8: [5, 4, 3, 2, 1, 0, 8, 7, 6],
    9: [3, 4, 5, 6, 7, 8, 0, 1, 2],
    10: [5, 4, 3, 8, 7, 6, 2, 1, 0],
    11: [6, 7, 3, 8, 4, 5, 0, 1, 2],
    12: [7, 6, 8, 4, 3, 5, 1, 0, 2],
    13: [8, 7, 6, 5, 4, 3, 2, 1, 0],
    14: [6, 7, 8, 3, 4, 5, 0, 1, 2],
    15: [8, 7, 6, 5, 4, 3, 2, 1, 0],
}

# 原版特殊怪物/NPC 兵种名称 → seed/heroes.json 真实存在武将名称的语义映射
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
    ("园盾兵", "廖化"),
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


def clean_text(raw: Any, fallback: str, max_len: int = 120) -> str:
    if raw is None:
        return fallback
    text = COLOR_TAG_RE.sub("", str(raw)).strip()
    text = re.sub(r"\s+", " ", text)
    return (text or fallback)[:max_len]


def _int(val: Any, default: int = 0) -> int:
    try:
        if isinstance(val, bool):
            return int(val)
        if isinstance(val, (int, float)):
            return int(round(val))
        return int(float(str(val)))
    except (TypeError, ValueError):
        return default


def load_seed_indexes() -> tuple[dict[str, dict[str, Any]], dict[str, dict[str, Any]], set[str], list[dict[str, Any]]]:
    heroes: list[dict[str, Any]] = json.loads((SEED_DIR / "heroes.json").read_text("utf-8"))
    items: list[dict[str, Any]] = json.loads((SEED_DIR / "items.json").read_text("utf-8"))
    hero_by_id = {h["id"]: h for h in heroes}
    hero_by_name = {h["name"]: h for h in heroes}
    item_ids = {i["id"] for i in items}
    return hero_by_id, hero_by_name, item_ids, heroes


def pick_slot(preferred_loc: Any, used_slots: set[int], is_captain: bool = False) -> int:
    if is_captain and 4 not in used_slots:
        used_slots.add(4)
        return 4
    loc = _int(preferred_loc, 1)
    candidates = LOC_TO_SLOT_PREFERRED.get(loc, [0, 1, 2, 3, 4, 5, 6, 7, 8])
    for s in candidates:
        if s not in used_slots:
            used_slots.add(s)
            return s
    for s in range(9):
        if s not in used_slots:
            used_slots.add(s)
            return s
    raise RuntimeError("九宫格槽位已满")


def resolve_hero_id(
    raw_name: str,
    hero_by_name: dict[str, dict[str, Any]],
    hero_by_id: dict[str, dict[str, Any]],
    fallback_id: str,
    pool_cycle: list[str] | None = None,
    cycle_idx: int = 0,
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

    if pool_cycle:
        cand = pool_cycle[cycle_idx % len(pool_cycle)]
        if cand in hero_by_id:
            return cand

    return fallback_id


def map_treasure_reward(
    treasure_type: int,
    param1: int,
    item_ids: set[str],
) -> dict[str, Any]:
    qty = max(1, param1)
    if treasure_type == 57:  # 玄铁
        iid = "item_mat_xuantie" if "item_mat_xuantie" in item_ids else next(iter(sorted(item_ids)))
        return {"type": "ITEM", "itemId": iid, "amount": max(1, min(15, round(qty / 20)))}
    if treasure_type == 30:  # 铭石 -> 星辰砂
        iid = "item_mat_xingchen" if "item_mat_xingchen" in item_ids else next(iter(sorted(item_ids)))
        return {"type": "ITEM", "itemId": iid, "amount": max(1, min(12, round(qty / 80)))}
    if treasure_type == 10:  # 强化石 -> 秘宝匣或星辰砂
        iid = "item_treasure_mibao" if "item_treasure_mibao" in item_ids else "item_mat_xingchen"
        return {"type": "ITEM", "itemId": iid, "amount": max(1, min(5, round(qty / 20)))}
    if treasure_type == 6:  # 战魂 -> SPIRIT
        return {"type": "SPIRIT", "amount": max(10, qty)}
    if treasure_type == 8:  # 经验 -> PLAYER_EXP
        return {"type": "PLAYER_EXP", "amount": max(20, qty)}
    # 默认 4: 钱币 -> COPPER
    return {"type": "COPPER", "amount": max(100, qty)}


def build_tower_section(
    pkl: dict[str, list[dict[str, Any]]],
    hero_by_id: dict[str, dict[str, Any]],
    hero_by_name: dict[str, dict[str, Any]],
    item_ids: set[str],
) -> dict[str, Any]:
    settings_row = (pkl.get("skytower_settings") or [{}])[0]
    daily_challenges = max(1, _int(settings_row.get("challenge_times"), 6))

    # 原版剔除成本表（第1次免费或10元宝，依次递增）
    raw_remove_costs = sorted(
        [_int(r.get("cost"), 0) for r in pkl.get("skytower_lottery_remove_costs", []) if r.get("cost") is not None]
    )
    remove_costs = [0] + raw_remove_costs[:5] if raw_remove_costs else [0, 10, 30, 60, 100]

    camps_by_id = {c.get("id"): c for c in pkl.get("campaigns", []) if c.get("id") is not None}
    templates = sorted(pkl.get("skytower_templates", []), key=lambda x: _int(x.get("idskytower_template")))

    # 各座天塔的代表性守关神将池（全部来自 seed/heroes.json）
    guardian_cycle_names = [
        "守卫天神", "魔礼青", "魔礼红", "魔礼海", "魔礼寿",
        "哪吒", "杨戬", "雷震子", "云霄", "琼霄", "碧霄",
        "赵公明", "闻仲", "孔宣", "东海龙王", "南极仙翁",
    ]
    guardian_pool = [hero_by_name[n]["id"] for n in guardian_cycle_names if n in hero_by_name]
    if not guardian_pool:
        guardian_pool = list(hero_by_id.keys())[:10]

    tower_groups: list[dict[str, Any]] = []
    floors: list[dict[str, Any]] = []

    basic_drops_map: dict[tuple[int, int], dict[str, Any]] = {}
    for row in pkl.get("skytower_basic_drops", []):
        basic_drops_map[(_int(row.get("idskytower_template")), _int(row.get("floor")))] = row

    chest_items_map: dict[tuple[int, int], list[dict[str, Any]]] = {}
    for row in pkl.get("skytower_reward_chest_items", []):
        key = (_int(row.get("idskytower_template")), _int(row.get("floor")))
        chest_items_map.setdefault(key, []).append(row)

    troops_by_camp: dict[int, list[dict[str, Any]]] = {}
    for t in pkl.get("campaign_troops", []):
        cid = _int(t.get("idcampaign"))
        if cid in {300, 301, 302, 303, 304}:
            troops_by_camp.setdefault(cid, []).append(t)

    armys_by_camp_troop: dict[tuple[int, int], list[dict[str, Any]]] = {}
    for a in pkl.get("campaign_troop_armys", []):
        cid = _int(a.get("idcampaign"))
        if cid in {300, 301, 302, 303, 304}:
            armys_by_camp_troop.setdefault((cid, _int(a.get("idtroop"))), []).append(a)

    global_floor = 0
    for tmpl in templates:
        t_idx = _int(tmpl.get("idskytower_template"), 1)
        cid = _int(tmpl.get("idcampaign"), 300)
        camp = camps_by_id.get(cid, {})
        t_name = clean_text(camp.get("name"), f"通天塔·第{t_idx}重天", 32)
        tower_groups.append(
            {
                "towerIndex": t_idx,
                "name": t_name,
                "challengeLevel": _int(tmpl.get("challenge_level"), 60 + (t_idx - 1) * 5),
                "ground": _int(tmpl.get("ground"), 41),
                "sourceCampaignId": cid,
            }
        )

        troops = sorted(troops_by_camp.get(cid, []), key=lambda x: _int(x.get("idtroop")))[:10]
        for local_idx, troop in enumerate(troops, start=1):
            global_floor += 1
            tid = _int(troop.get("idtroop"), local_idx)
            raw_armys = armys_by_camp_troop.get((cid, tid), [])
            # 按现代新手可体验曲线缩放等级：1层=2级 -> 50层=65级
            scaled_level = max(2, round(2 + (global_floor - 1) * 1.28))
            enemy_cap = 2 if global_floor <= 2 else (3 if global_floor <= 8 else (4 if local_idx < 10 else 5))

            used_slots: set[int] = set()
            enemies: list[dict[str, Any]] = []
            # 先取 captain，再按位置取护卫，保证 Boss 在场
            sorted_armys = sorted(raw_armys, key=lambda x: (0 if x.get("captain") else 1, _int(x.get("location"), 99)))
            for idx, army in enumerate(sorted_armys[:enemy_cap]):
                is_cap = bool(army.get("captain"))
                slot = pick_slot(army.get("location"), used_slots, is_captain=is_cap)
                raw_aname = str(army.get("army_name") or troop.get("name") or "乾天守卫")
                if is_cap:
                    hero_id = guardian_pool[(global_floor - 1) % len(guardian_pool)]
                else:
                    hero_id = resolve_hero_id(
                        raw_aname,
                        hero_by_name,
                        hero_by_id,
                        guardian_pool[0],
                        pool_cycle=guardian_pool,
                        cycle_idx=global_floor + idx,
                    )
                star = 2 if (is_cap and local_idx >= 5) else 1
                enemies.append({"heroId": hero_id, "level": scaled_level, "slot": slot, "star": star})

            if not enemies:
                enemies.append({"heroId": guardian_pool[0], "level": scaled_level, "slot": 4, "star": 1})

            basic = basic_drops_map.get((t_idx, local_idx), {})
            iron_num = max(1, min(10, _int(basic.get("iron_num"), 5) // 5 + (t_idx - 1)))
            copper_base = 400 + global_floor * 120
            spirit_base = 40 + global_floor * 12

            first_clear_rewards = [
                {"type": "COPPER", "amount": copper_base * 2},
                {"type": "SPIRIT", "amount": spirit_base * 2},
                {"type": "ITEM", "itemId": "item_mat_xuantie", "amount": iron_num},
            ]
            sweep_rewards = [
                {"type": "COPPER", "amount": copper_base},
                {"type": "SPIRIT", "amount": spirit_base},
                {"type": "ITEM", "itemId": "item_mat_xuantie", "amount": max(1, iron_num // 2)},
            ]

            chest_pool: list[dict[str, Any]] = []
            for c_idx, c_item in enumerate(chest_items_map.get((t_idx, local_idx), []), start=1):
                ttype = _int(c_item.get("idtreasure_type"), 4)
                param1 = _int(c_item.get("param1"), 100)
                reward = map_treasure_reward(ttype, param1, item_ids)
                quality = QUALITY_MAP.get(_int(c_item.get("quality"), 3), "PURPLE")
                chest_pool.append(
                    {
                        "id": f"chest_{t_idx}_{local_idx}_{c_idx}",
                        "reward": reward,
                        "weight": max(1, _int(c_item.get("weight"), 8)),
                        "quality": quality,
                        "isSpecial": bool(c_item.get("isspecial")),
                    }
                )

            troop_title = clean_text(troop.get("name"), "乾天守卫", 24)
            floors.append(
                {
                    "floor": global_floor,
                    "towerIndex": t_idx,
                    "towerName": t_name,
                    "name": f"第{global_floor}层 · {troop_title}",
                    "recommendedPower": 900 + global_floor * 420,
                    "staminaCost": 0,
                    "enemies": enemies,
                    "firstClearRewards": first_clear_rewards,
                    "sweepRewards": sweep_rewards,
                    "chestPool": chest_pool,
                    "sourceCampaignId": cid,
                    "sourceTroopId": tid,
                }
            )

    return {
        "dailyFreeChallenges": daily_challenges,
        "sweepStaminaCost": 0,
        "lotteryPickCount": 1,
        "removeCostGoldByCount": remove_costs,
        "towers": tower_groups,
        "floors": floors,
    }


def build_seal_devil_section(
    pkl: dict[str, list[dict[str, Any]]],
    hero_by_id: dict[str, dict[str, Any]],
    hero_by_name: dict[str, dict[str, Any]],
    item_ids: set[str],
) -> dict[str, Any]:
    camps_by_id = {c.get("id"): c for c in pkl.get("campaigns", []) if c.get("id") is not None}
    sd_rows = pkl.get("sealdevil_campaigns", [])
    by_stage: dict[int, list[dict[str, Any]]] = {}
    for row in sd_rows:
        by_stage.setdefault(_int(row.get("idstage"), 1), []).append(row)

    # 8 大封魔 Boss 名称与对应英雄 ID
    boss_meta = {
        1: ("妖王降世", "妖族尊主", "妖王"),
        2: ("白虎魔尊", "西方庚金煞", "黄飞虎"),
        3: ("朱雀焚天", "南方离火劫", "朱雀"),
        4: ("玄武镇渊", "北方玄冥煞", "乌云仙"),
        5: ("青龙啸云", "东方苍穹妖圣", "东海龙王"),
        6: ("古妖灭世", "上古太初妖祖", "王魔"),
        7: ("混沌凶神", "四凶之首", "战神吕布"),
        8: ("饕餮噬灵", "贪噬万灵古兽", "纣王"),
    }

    minion_pool = [
        hero_by_name[n]["id"]
        for n in ("众妖", "龙须虎", "崇黑虎", "蔡琰", "貂蝉", "雷震子", "土行孙", "定光仙")
        if n in hero_by_name
    ]
    if not minion_pool:
        minion_pool = list(hero_by_id.keys())[:6]

    troops_by_camp: dict[int, list[dict[str, Any]]] = {}
    armys_by_camp_troop: dict[tuple[int, int], list[dict[str, Any]]] = {}
    sd_cids = {_int(r.get("idcampaign")) for r in sd_rows}
    for t in pkl.get("campaign_troops", []):
        cid = _int(t.get("idcampaign"))
        if cid in sd_cids:
            troops_by_camp.setdefault(cid, []).append(t)
    for a in pkl.get("campaign_troop_armys", []):
        cid = _int(a.get("idcampaign"))
        if cid in sd_cids:
            armys_by_camp_troop.setdefault((cid, _int(a.get("idtroop"))), []).append(a)

    bosses: list[dict[str, Any]] = []
    for stage_id in sorted(by_stage.keys()):
        steps = sorted(by_stage[stage_id], key=lambda x: _int(x.get("idstep"), 1))
        b_name, b_title, boss_hero_name = boss_meta.get(stage_id, (f"封魔第{stage_id}境", "魔域首领", "妖王"))
        boss_hero_id = resolve_hero_id(boss_hero_name, hero_by_name, hero_by_id, minion_pool[0])
        unlock_level = 1 if stage_id <= 2 else (stage_id - 2) * 10

        waves: list[dict[str, Any]] = []
        for step_row in steps:
            step = _int(step_row.get("idstep"), 1)
            cid = _int(step_row.get("idcampaign"))
            camp = camps_by_id.get(cid, {})
            camp_name = clean_text(camp.get("name"), f"{b_name}·波次{step}", 36)
            diff = {1: "NORMAL", 2: "ELITE", 3: "BOSS"}.get(step, "NORMAL")

            troops = sorted(troops_by_camp.get(cid, []), key=lambda x: _int(x.get("idtroop")))
            boss_troop = troops[-1] if troops else {"idtroop": 1}
            tid = _int(boss_troop.get("idtroop"), 1)
            raw_armys = armys_by_camp_troop.get((cid, tid), [])

            scaled_lv = max(3, (stage_id - 1) * 7 + step * 4)
            used_slots: set[int] = set()
            enemies: list[dict[str, Any]] = []

            # 优先放入 Boss 主体（slot 4 中阵核心）
            used_slots.add(4)
            enemies.append(
                {
                    "heroId": boss_hero_id,
                    "level": scaled_lv + 2,
                    "slot": 4,
                    "star": min(5, 1 + step + (stage_id // 3)),
                }
            )
            sorted_minions = [a for a in raw_armys if not a.get("captain")]
            for m_idx, army in enumerate(sorted_minions[:4]):
                slot = pick_slot(army.get("location"), used_slots, is_captain=False)
                raw_aname = str(army.get("army_name") or "妖兽")
                m_hero_id = resolve_hero_id(
                    raw_aname,
                    hero_by_name,
                    hero_by_id,
                    minion_pool[0],
                    pool_cycle=minion_pool,
                    cycle_idx=stage_id + step + m_idx,
                )
                enemies.append({"heroId": m_hero_id, "level": scaled_lv, "slot": slot, "star": 1})

            copper_reward = 1200 + stage_id * 600 + step * 400
            spirit_reward = 120 + stage_id * 60 + step * 50
            clear_rewards = [
                {"type": "COPPER", "amount": copper_reward},
                {"type": "SPIRIT", "amount": spirit_reward},
                {"type": "ITEM", "itemId": "item_mat_xuantie", "amount": step + (stage_id // 2)},
            ]
            waves.append(
                {
                    "waveIndex": step,
                    "difficulty": diff,
                    "name": camp_name,
                    "recommendedPower": 1200 + (stage_id - 1) * 2800 + step * 1100,
                    "staminaCost": 0,
                    "enemies": enemies,
                    "clearRewards": clear_rewards,
                    "sourceCampaignId": cid,
                }
            )

        bosses.append(
            {
                "id": f"seal_boss_{stage_id}",
                "stageOrder": stage_id,
                "name": b_name,
                "title": b_title,
                "bossHeroId": boss_hero_id,
                "unlockLevel": unlock_level,
                "description": f"源自原版四象封魔第 {stage_id} 阶，共 {len(waves)} 个难度波次；所有伤害均计入每日封魔功勋。",
                "waves": waves,
            }
        )

    # 结合 sealmonster_exps 5 档梯度与养成素材，构造每日累计伤害领奖档位
    damage_tiers = [
        {
            "id": "seal_tier_1",
            "minDamage": 300,
            "label": "初破妖阵",
            "rewards": [{"type": "COPPER", "amount": 2000}, {"type": "SPIRIT", "amount": 150}],
        },
        {
            "id": "seal_tier_2",
            "minDamage": 1500,
            "label": "斩魔立威",
            "rewards": [
                {"type": "COPPER", "amount": 4500},
                {"type": "ITEM", "itemId": "item_mat_xuantie", "amount": 3},
            ],
        },
        {
            "id": "seal_tier_3",
            "minDamage": 6000,
            "label": "降妖除祟",
            "rewards": [
                {"type": "SPIRIT", "amount": 450},
                {"type": "ITEM", "itemId": "item_mat_xingchen", "amount": 3},
            ],
        },
        {
            "id": "seal_tier_4",
            "minDamage": 18000,
            "label": "镇魂封魔",
            "rewards": [
                {"type": "GOLD", "amount": 50},
                {"type": "ITEM", "itemId": "item_treasure_mibao", "amount": 1},
            ],
        },
        {
            "id": "seal_tier_5",
            "minDamage": 50000,
            "label": "无双伏魔",
            "rewards": [
                {"type": "GOLD", "amount": 120},
                {"type": "ITEM", "itemId": "item_mat_xuantie", "amount": 8},
                {"type": "ITEM", "itemId": "item_mat_xingchen", "amount": 6},
            ],
        },
    ]

    return {
        "dailyChallenges": 5,
        "inspireMaxStacks": 5,
        "inspireCostGold": 20,
        "inspireAtkPctPerStack": 10,
        "bosses": bosses,
        "damageTiers": damage_tiers,
    }


def build_trials_section(
    pkl: dict[str, list[dict[str, Any]]],
    hero_by_id: dict[str, dict[str, Any]],
    hero_by_name: dict[str, dict[str, Any]],
    item_ids: set[str],
) -> dict[str, Any]:
    camps_by_id = {c.get("id"): c for c in pkl.get("campaigns", []) if c.get("id") is not None}
    copy_rows = pkl.get("campaign_copys", [])

    # 筛选精英外传（type=2）与经典英雄外传（type=4，非重复星级）
    candidates: list[tuple[int, int, str, str, int]] = []  # (raw_level, cid, name, category, stamina)
    seen_names: set[str] = set()

    troops_by_camp: dict[int, list[dict[str, Any]]] = {}
    for t in pkl.get("campaign_troops", []):
        cid = _int(t.get("idcampaign"))
        troops_by_camp.setdefault(cid, []).append(t)

    for cc in copy_rows:
        cid = _int(cc.get("idcampaign"))
        c = camps_by_id.get(cid)
        if not c:
            continue
        ctype = _int(c.get("idcampaign_type"), -1)
        if ctype not in (2, 4):
            continue
        raw_name = clean_text(c.get("name"), "", 36)
        if not raw_name or "废弃" in raw_name or "test" in raw_name.lower():
            continue
        if ctype == 4 and ("2星" in raw_name or "3星" in raw_name or "4星" in raw_name or "5星" in raw_name):
            continue
        ts = troops_by_camp.get(cid, [])
        if not ts:
            continue
        base_key = re.sub(r"^(精英|英雄)|\d+星$", "", raw_name).strip()
        if base_key in seen_names:
            continue
        seen_names.add(base_key)
        raw_lv = max([_int(t.get("level"), 20) for t in ts])
        category = "ELITE" if ctype == 2 else "HERO"
        stamina = max(5, min(12, _int(cc.get("stamina_consume"), 1) * 5))
        candidates.append((raw_lv, cid, raw_name, category, stamina))

    candidates.sort(key=lambda x: (x[0], x[1]))
    # 取代表性的 24 个经典试炼副本（保证名将匹配精准 + 等级梯度完整）
    prioritized: list[tuple[int, int, str, str, int]] = []
    others: list[tuple[int, int, str, str, int]] = []
    for row in candidates:
        clean_boss = re.sub(r"^(精英|英雄)|\d+星$", "", row[2]).strip()
        if clean_boss in hero_by_name:
            prioritized.append(row)
        else:
            others.append(row)

    selected = (prioritized[:18] + others[:6])[:24]
    selected.sort(key=lambda x: (x[0], x[1]))
    selected_cids = {row[1] for row in selected}

    armys_by_camp_troop: dict[tuple[int, int], list[dict[str, Any]]] = {}
    for a in pkl.get("campaign_troop_armys", []):
        cid = _int(a.get("idcampaign"))
        if cid in selected_cids:
            armys_by_camp_troop.setdefault((cid, _int(a.get("idtroop"))), []).append(a)

    minion_pool = [
        hero_by_name[n]["id"]
        for n in ("廖化", "许褚", "黄忠", "夏侯渊", "蔡琰", "华佗", "郭嘉", "张辽")
        if n in hero_by_name
    ]
    if not minion_pool:
        minion_pool = list(hero_by_id.keys())[:6]

    stages: list[dict[str, Any]] = []
    for idx, (raw_lv, cid, name, category, stamina) in enumerate(selected, start=1):
        ts = sorted(troops_by_camp.get(cid, []), key=lambda x: _int(x.get("idtroop")))
        boss_troop = ts[-1]
        tid = _int(boss_troop.get("idtroop"), 1)
        raw_armys = armys_by_camp_troop.get((cid, tid), [])

        boss_hero_id = resolve_hero_id(name, hero_by_name, hero_by_id, minion_pool[0], pool_cycle=minion_pool, cycle_idx=idx)
        boss_name = hero_by_id[boss_hero_id]["name"]
        scaled_lv = max(3, round(3 + (idx - 1) * 2.5))
        diff = "BOSS" if idx % 6 == 0 else ("ELITE" if category == "ELITE" else "NORMAL")

        used_slots: set[int] = set()
        enemies: list[dict[str, Any]] = []
        used_slots.add(4)
        enemies.append(
            {
                "heroId": boss_hero_id,
                "level": scaled_lv + 1,
                "slot": 4,
                "star": 2 if diff != "NORMAL" else 1,
            }
        )

        sorted_armys = [a for a in raw_armys if not a.get("captain")]
        for a_idx, army in enumerate(sorted_armys[: (2 if idx <= 3 else 4)]):
            slot = pick_slot(army.get("location"), used_slots, is_captain=False)
            raw_aname = str(army.get("army_name") or "精英步兵")
            e_hero_id = resolve_hero_id(
                raw_aname,
                hero_by_name,
                hero_by_id,
                minion_pool[0],
                pool_cycle=minion_pool,
                cycle_idx=idx + a_idx,
            )
            enemies.append({"heroId": e_hero_id, "level": scaled_lv, "slot": slot, "star": 1})

        stages.append(
            {
                "id": f"trial_{cid}",
                "index": idx,
                "name": name,
                "category": category,
                "difficulty": diff,
                "bossHeroId": boss_hero_id,
                "recommendedLevel": max(1, scaled_lv - 2),
                "recommendedPower": 1000 + idx * 950,
                "staminaCost": stamina,
                "dailyLimit": 3,
                "enemies": enemies,
                "firstClearRewards": [
                    {"type": "GOLD", "amount": 30 + idx * 5},
                    {"type": "ITEM", "itemId": "item_mat_xingchen", "amount": 2 + (idx // 6)},
                ],
                "clearRewards": [
                    {"type": "COPPER", "amount": 1000 + idx * 320},
                    {"type": "PLAYER_EXP", "amount": 120 + idx * 25},
                    {"type": "ITEM", "itemId": "item_mat_xuantie", "amount": 1 + (idx // 8)},
                ],
                "description": f"迎战镇守名将「{boss_name}」，每日最多挑战 3 次，产出海量铜钱与星辰砂。",
                "sourceCampaignId": cid,
            }
        )

    return {
        "defaultDailyLimit": 3,
        "stages": stages,
    }


def extract_p7_pve_towers(out_path: Path, source_dir: Path | None = None) -> dict[str, Any]:
    origin = resolve_origin_dir(source_dir)
    pkl: dict[str, list[dict[str, Any]]] = load_tables(origin)

    hero_by_id, hero_by_name, item_ids, _ = load_seed_indexes()
    payload = {
        "version": 1,
        "source": SOURCE_LABEL,
        "tower": build_tower_section(pkl, hero_by_id, hero_by_name, item_ids),
        "sealDevil": build_seal_devil_section(pkl, hero_by_id, hero_by_name, item_ids),
        "trials": build_trials_section(pkl, hero_by_id, hero_by_name, item_ids),
    }

    # 外键闭合自检
    for floor in payload["tower"]["floors"]:
        for enemy in floor["enemies"]:
            assert enemy["heroId"] in hero_by_id, f"通天塔存在无效武将 ID: {enemy['heroId']}"
        for r in floor["firstClearRewards"] + floor["sweepRewards"]:
            if r["type"] == "ITEM":
                assert r["itemId"] in item_ids, f"通天塔存在无效道具 ID: {r['itemId']}"
        for c in floor["chestPool"]:
            if c["reward"]["type"] == "ITEM":
                assert c["reward"]["itemId"] in item_ids, f"通天塔宝箱存在无效道具 ID: {c['reward']['itemId']}"

    for boss in payload["sealDevil"]["bosses"]:
        assert boss["bossHeroId"] in hero_by_id, f"封魔 Boss 无效武将 ID: {boss['bossHeroId']}"
        for w in boss["waves"]:
            for enemy in w["enemies"]:
                assert enemy["heroId"] in hero_by_id, f"封魔波次存在无效武将 ID: {enemy['heroId']}"
            for r in w["clearRewards"]:
                if r["type"] == "ITEM":
                    assert r["itemId"] in item_ids, f"封魔奖励存在无效道具 ID: {r['itemId']}"

    for tier in payload["sealDevil"]["damageTiers"]:
        for r in tier["rewards"]:
            if r["type"] == "ITEM":
                assert r["itemId"] in item_ids, f"封魔档位存在无效道具 ID: {r['itemId']}"

    for stage in payload["trials"]["stages"]:
        assert stage["bossHeroId"] in hero_by_id, f"试炼 Boss 无效武将 ID: {stage['bossHeroId']}"
        for enemy in stage["enemies"]:
            assert enemy["heroId"] in hero_by_id, f"试炼存在无效武将 ID: {enemy['heroId']}"
        for r in stage["firstClearRewards"] + stage["clearRewards"]:
            if r["type"] == "ITEM":
                assert r["itemId"] in item_ids, f"试炼奖励存在无效道具 ID: {r['itemId']}"

    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return payload


def main() -> int:
    parser = argparse.ArgumentParser(description="提取 Phase 7 WT-3 通天塔/封魔/试炼配置表")
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT_PATH, help="输出 JSON 路径")
    args = parser.parse_args()
    payload = extract_p7_pve_towers(args.out)
    sys.stdout.reconfigure(encoding="utf-8")
    print(
        f"[extract_p7_pve_towers] 提取完成: "
        f"towers={len(payload['tower']['towers'])}, "
        f"floors={len(payload['tower']['floors'])}, "
        f"sealDevilBosses={len(payload['sealDevil']['bosses'])}, "
        f"trials={len(payload['trials']['stages'])} -> {args.out}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
