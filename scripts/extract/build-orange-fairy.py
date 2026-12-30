#!/usr/bin/env python3
"""
Q-02 橙将幻境（campaigns.idcampaign_type = 13）配置确定性提取脚本。

真源（只读，js-origin 已解码 device 表；manifest.zigzagDecoded = true，禁止再 ZigZag）:
- campaigns（9 部：258/259/260 关圣帝君、343/344/345 二郎真君、723/725/726 斗姆元君）
- campaign_troops（节点 troopId/name/level/boss/start/next_troops）
- campaign_troop_armys（敌阵；原表为 4×4 十六宫格 location 0..15，按槽位映射/回退折入 3×3 槽位 0..8）
- campaign_troop_conditions（节点挑战条件，这 9 部全部 condition_type=2 指定武将）
- campaign_troop_drops（节点三档奖励 star_level 0/1/2，默认 0）
- campaign_drops（战役宝箱三档奖励 star_level 0/1/2，默认 0；
  证据 FairyUI.cs:130-136 `if (drop.star_level == num)`、FairyUI.cs:179-214）
- general_quests（链表：idgeneral 212/247/1220，questIds 1..5 / 6..10 / 11..15）
- armys / general_templates（敌兵 idarmy → 兵种模板，用于武将模板兜底映射）

输出: data/tables/seed/orange-fairy.json
运行两次输出字节一致；不写时间戳、不依赖环境绝对路径（source.origin 使用相对描述）。
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[2]
SEED_DIR = REPO_ROOT / "data" / "tables" / "seed"
DEFAULT_OUT = SEED_DIR / "orange-fairy.json"
DEFAULT_ORIGIN = REPO_ROOT.parent / "js-origin" / "extracted" / "tables" / "device"
DEFAULT_ORIGIN_LABEL = "js-origin/extracted/tables/device"
HEROES_SEED = SEED_DIR / "heroes.json"

CAMPAIGN_TYPE = 13
CAMPAIGN_IDS = (258, 259, 260, 343, 344, 345, 723, 725, 726)
STAR_LEVELS = (0, 1, 2)

# 产品默认顺序（显式字段，不冒充原版静态表规则）：212 → 247 → 1220。
# 链展示名（审计 P2-5）不再硬编码，构建时从 general_templates 表按 generalTemplateId 取真名
# （212 关圣帝君 / 247 二郎真君 / 1220 斗姆元君，origin_query 核实）。
CHAIN_SPECS: tuple[dict[str, Any], ...] = (
    {
        "id": "guanyu",
        "order": 0,
        "generalTemplateId": 212,
        "goddessHeroId": "hero_gen_212",
        "campaignIds": (258, 259, 260),
    },
    {
        "id": "yangjian",
        "order": 1,
        "generalTemplateId": 247,
        "goddessHeroId": "hero_gen_247",
        "campaignIds": (343, 344, 345),
    },
    {
        "id": "doumuyuanjun",
        "order": 2,
        "generalTemplateId": 1220,
        "goddessHeroId": "hero_gen_1220",
        "campaignIds": (723, 725, 726),
    },
)
PRODUCT_CHAIN_ORDER = tuple(spec["id"] for spec in CHAIN_SPECS)
DEFAULT_OPEN_CHAIN_ID = "guanyu"

# 原版 treasure_types.type → 本工程 Reward（与 packages/shared/src/formulas/wp12-content.ts
# ORIGINAL_TREASURE_REWARD_SPECS 一致）。未登记的 type 直接失败，禁止编造。
WALLET_SPECS: dict[int, str] = {
    4: "COPPER",
    8: "PLAYER_EXP",
}
CURRENCY_SPECS: dict[int, tuple[str, str]] = {
    6: ("practice", "战魂"),
    30: ("stone", "铭石"),
    40: ("soul_orange", "橙魂"),
    46: ("gem_essence", "宝石精华"),
}
ITEM_SPECS: dict[int, tuple[str, str]] = {
    10: ("item_mat_enhance_stone", "强化石"),
    57: ("item_mat_xuantie", "玄铁"),
}

# 【启发式映射，非原版真值（审计 P2-8）】：原版 campaign_troop_armys 仅存 idarmy/captain/
# location/army_name，真实兵种属性在 army_templates 表，本脚本无「兵种模板 → 英雄模板」真值表，
# 故按小兵名称关键词与兵种代表武将推导 enemies[].heroId（与 build-anecdote-elite.py 对齐）。
# 该映射仅用于 seed 预览与九宫格占位；服务端接入 army_templates 真值映射后应替换。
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
    ("火焰策士", "周瑜"),
    ("火焰法师", "周瑜"),
    ("寒冰策士", "陆逊"),
    ("寒冰法师", "陆逊"),
    ("雷霆策士", "张角"),
    ("雷霆法师", "张角"),
    ("雷法", "张角"),
    ("狂风法师", "郭嘉"),
    ("指挥骑兵", "马超"),
    ("指挥骑", "马超"),
    ("仙乐师", "蔡琰"),
    ("天赐神兵", "赵云"),
    ("黄巾力士", "张飞"),
]

FALLBACK_KEYWORDS: list[tuple[str, str]] = [
    ("骑", "马超"),
    ("盾", "典韦"),
    ("刀", "关平"),
    ("枪", "赵云"),
    ("弓", "黄忠"),
    ("策士", "郭嘉"),
    ("法师", "郭嘉"),
    ("乐", "蔡琰"),
    ("舞", "貂蝉"),
    ("医", "华佗"),
    ("妖", "众妖"),
    ("兵", "周仓"),
    ("将", "守卫天神"),
    ("神", "守卫天神"),
    ("星", "众仙"),
    ("辰", "众仙"),
    ("龙", "东海龙王"),
    ("虎", "黄飞虎"),
    ("雀", "朱雀"),
    ("武", "守卫天神"),
]

GENERAL_POOL_FALLBACK = ["守卫天神", "众仙", "魔礼青", "魔礼红", "哪吒", "雷震子"]

SLOT_FALLBACK_ORDER = (0, 1, 2, 3, 5, 6, 7, 8)
CAPTAIN_SLOT = 4
QUALITY_PRIORITY = {"GOD": 0, "RED": 1, "GOLD": 2, "PURPLE": 3, "BLUE": 4, "GREEN": 5, "WHITE": 6}


class BuildError_Runtime(RuntimeError):
    pass


def _int(value: Any, default: int = 0) -> int:
    if value is None or value == "":
        return default
    if isinstance(value, bool):
        return int(value)
    return int(value)


def _bool(value: Any) -> bool:
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        return value != 0
    if isinstance(value, str):
        return value.strip().lower() in ("1", "true", "yes")
    return False


def _clean_text(raw: Any, fallback: str, max_len: int = 120) -> str:
    text = str(raw if raw is not None else "").strip()
    if not text:
        text = fallback
    return text[:max_len]


def load_json(path: Path) -> list[dict[str, Any]]:
    if not path.exists():
        raise BuildError_Runtime(f"缺少原版配置表: {path}")
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, list):
        raise BuildError_Runtime(f"原版配置表不是数组: {path}")
    return [row for row in data if isinstance(row, dict)]


def verify_decoded_manifest(origin_dir: Path) -> None:
    manifest_path = origin_dir.parent / "manifest.json"
    if not manifest_path.exists():
        raise BuildError_Runtime(
            f"未找到 device 解码清单 {manifest_path}；请确认 --origin 指向 extracted/tables/device"
        )
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    if manifest.get("zigzagDecoded") is not True or manifest.get("dataFormatDecoded") is not True:
        raise BuildError_Runtime(
            "device 表尚未标记为 zigzagDecoded/dataFormatDecoded=true，禁止手工再解码"
        )


def parse_next_troops(raw: Any) -> list[int]:
    if raw is None:
        return []
    if isinstance(raw, (list, tuple)):
        return sorted({int(item) for item in raw if str(item).strip()})
    text = str(raw).strip()
    if not text:
        return []
    out: list[int] = []
    for part in text.replace("，", ",").split(","):
        part = part.strip()
        if part:
            out.append(int(part))
    return out


def build_reward(treasure_type: Any, amount: Any, ctx: str) -> dict[str, Any]:
    ttype = _int(treasure_type)
    qty = _int(amount)
    if qty <= 0:
        raise BuildError_Runtime(f"{ctx}: 奖励数量必须为正整数，实际 type={ttype} amount={qty}")
    if ttype in WALLET_SPECS:
        return {"type": WALLET_SPECS[ttype], "amount": qty}
    if ttype in CURRENCY_SPECS:
        currency_id, currency_label = CURRENCY_SPECS[ttype]
        return {
            "type": "CURRENCY",
            "currencyId": currency_id,
            "currencyLabel": currency_label,
            "amount": qty,
        }
    if ttype in ITEM_SPECS:
        item_id, _item_label = ITEM_SPECS[ttype]
        return {"type": "ITEM", "itemId": item_id, "amount": qty}
    raise BuildError_Runtime(f"{ctx}: 未登记的原版 treasure_type={ttype}，禁止编造金币/道具映射")


def load_hero_lookup() -> tuple[dict[str, dict[str, Any]], dict[str, str]]:
    if not HEROES_SEED.exists():
        raise BuildError_Runtime(f"缺少本工程 heroes seed: {HEROES_SEED}")
    heroes = json.loads(HEROES_SEED.read_text(encoding="utf-8"))
    if not isinstance(heroes, list):
        raise BuildError_Runtime("heroes.json 不是数组")
    by_id: dict[str, dict[str, Any]] = {}
    for hero in heroes:
        if isinstance(hero, dict) and isinstance(hero.get("id"), str) and hero.get("id") != "hero_main":
            by_id[hero["id"]] = hero
    by_name: dict[str, str] = {}
    ranked = sorted(
        by_id.values(),
        key=lambda h: (QUALITY_PRIORITY.get(str(h.get("quality", "")), 99), str(h.get("id", ""))),
    )
    for hero in ranked:
        name = str(hero.get("name", "")).strip()
        if name and name not in by_name:
            by_name[name] = str(hero["id"])
    return by_id, by_name


def resolve_enemy_hero(
    army_name: str,
    *,
    army_id: str | None,
    hero_by_name: dict[str, str],
    hero_by_id: dict[str, dict[str, Any]],
    class_representative: dict[int, str],
    armys_by_id: dict[int, dict[str, Any]],
) -> str:
    if army_name in hero_by_name:
        return hero_by_name[army_name]
    for keyword, hero_name in ARMY_ROLE_HERO_NAMES:
        if keyword in army_name and hero_name in hero_by_name:
            return hero_by_name[hero_name]
    # 原版 armys.idarmy → idarmy_template（兵种模板），取同兵种模板的已有武将兜底
    army_id_int = _int(army_id, 0) if army_id not in (None, "") else 0
    if army_id_int:
        army_row = armys_by_id.get(army_id_int)
        if army_row is not None:
            tpl = _int(army_row.get("idarmy_template"), 0)
            if tpl in class_representative:
                return class_representative[tpl]
    for keyword, hero_name in FALLBACK_KEYWORDS:
        if keyword in army_name and hero_name in hero_by_name:
            return hero_by_name[hero_name]
    for fallback_name in GENERAL_POOL_FALLBACK:
        if fallback_name in hero_by_name:
            return hero_by_name[fallback_name]
    # 最后兜底：模板 id 字典序最小
    first_id = sorted(hero_by_id.keys())[0]
    return first_id


def build_class_representative(
    army_ids: set[int],
    armys_by_id: dict[int, dict[str, Any]],
    general_templates: list[dict[str, Any]],
    hero_by_id: dict[str, dict[str, Any]],
) -> dict[int, str]:
    needed_templates: set[int] = set()
    for aid in army_ids:
        row = armys_by_id.get(aid)
        if row is not None:
            tpl = _int(row.get("idarmy_template"), 0)
            if tpl > 0:
                needed_templates.add(tpl)
    # general_templates.id（武将模板 id）对应的兵种模板 == 敌军兵种模板，且本工程名册有该武将
    tpl_to_heroes: dict[int, list[str]] = {}
    for row in general_templates:
        tpl = _int(row.get("idarmy_template"), 0)
        general_id = _int(row.get("id"), 0)
        if tpl <= 0 or general_id <= 0:
            continue
        hero_id = f"hero_gen_{general_id}"
        if hero_id in hero_by_id:
            tpl_to_heroes.setdefault(tpl, []).append(hero_id)
    owners: dict[int, str] = {}
    for tpl in sorted(needed_templates):
        candidates = sorted(tpl_to_heroes.get(tpl, []))
        if candidates:
            owners[tpl] = candidates[0]
    return owners


def assign_slots(army_rows: list[dict[str, Any]]) -> list[tuple[dict[str, Any], int]]:
    if len(army_rows) > 9:
        raise BuildError_Runtime(f"敌阵超过 9 人，无法映射到九宫格: {len(army_rows)}")
    ordered = sorted(
        army_rows,
        key=lambda r: (0 if _bool(r.get("captain")) else 1, _int(r.get("id"))),
    )
    occupied: set[int] = set()
    result: list[tuple[dict[str, Any], int]] = []
    for row in ordered:
        captain = _bool(row.get("captain"))
        loc_raw = row.get("location")
        loc = _int(loc_raw, -1) if loc_raw not in (None, "") else -1
        slot: int | None = None
        if captain and CAPTAIN_SLOT not in occupied:
            slot = CAPTAIN_SLOT
        elif 0 <= loc <= 8 and loc not in occupied:
            slot = loc
        else:
            for candidate in SLOT_FALLBACK_ORDER:
                if candidate not in occupied:
                    slot = candidate
                    break
        if slot is None:
            raise BuildError_Runtime(f"九宫格槽位已满，无法安置: {row}")
        occupied.add(slot)
        result.append((row, slot))
    return result


def build(source_dir: Path, origin_label: str) -> dict[str, Any]:
    verify_decoded_manifest(source_dir)

    table_names = [
        "campaigns",
        "campaign_troops",
        "campaign_troop_armys",
        "campaign_troop_conditions",
        "campaign_troop_drops",
        "campaign_drops",
        "general_quests",
        "armys",
        "general_templates",
    ]
    tables: dict[str, list[dict[str, Any]]] = {
        name: load_json(source_dir / f"{name}.json") for name in table_names
    }

    campaigns_by_id = {_int(row.get("id")): row for row in tables["campaigns"]}
    type13_ids = sorted(
        cid
        for cid, row in campaigns_by_id.items()
        if _int(row.get("idcampaign_type")) == CAMPAIGN_TYPE
    )
    if tuple(type13_ids) != CAMPAIGN_IDS:
        raise BuildError_Runtime(
            f"campaigns.idcampaign_type=13 的战役集合与预期不一致: {type13_ids}"
        )

    troops_by_campaign: dict[int, list[dict[str, Any]]] = {}
    for row in tables["campaign_troops"]:
        cid = _int(row.get("idcampaign"))
        if cid in CAMPAIGN_IDS:
            troops_by_campaign.setdefault(cid, []).append(row)
    armys_by_campaign_troop: dict[tuple[int, int], list[dict[str, Any]]] = {}
    for row in tables["campaign_troop_armys"]:
        cid, tid = _int(row.get("idcampaign")), _int(row.get("idtroop"))
        if cid in CAMPAIGN_IDS:
            armys_by_campaign_troop.setdefault((cid, tid), []).append(row)
    conditions_by_campaign_troop: dict[tuple[int, int], list[dict[str, Any]]] = {}
    for row in tables["campaign_troop_conditions"]:
        cid, tid = _int(row.get("idcampaign")), _int(row.get("idtroop"))
        if cid in CAMPAIGN_IDS:
            conditions_by_campaign_troop.setdefault((cid, tid), []).append(row)
    troop_drops_by_campaign_troop: dict[tuple[int, int], list[dict[str, Any]]] = {}
    for row in tables["campaign_troop_drops"]:
        cid, tid = _int(row.get("idcampaign")), _int(row.get("idtroop"))
        if cid in CAMPAIGN_IDS:
            troop_drops_by_campaign_troop.setdefault((cid, tid), []).append(row)
    campaign_drops_by_campaign: dict[int, list[dict[str, Any]]] = {}
    for row in tables["campaign_drops"]:
        cid = _int(row.get("idcampaign"))
        if cid in CAMPAIGN_IDS:
            campaign_drops_by_campaign.setdefault(cid, []).append(row)

    # general_quests 链：idgeneral = 神将模板 ID（212 / 247 / 1220），每链 5 步
    quests = tables["general_quests"]
    quests_by_id = {_int(row.get("id")): row for row in quests}
    general_templates_by_id = {
        _int(row.get("id")): row for row in tables["general_templates"]
    }
    chains: list[dict[str, Any]] = []
    chain_by_campaign: dict[int, tuple[str, int]] = {}
    for spec in CHAIN_SPECS:
        gid = int(spec["generalTemplateId"])
        chain_quests = sorted(
            (row for row in quests if _int(row.get("idgeneral")) == gid),
            key=lambda row: _int(row.get("id")),
        )
        quest_ids = [_int(row.get("id")) for row in chain_quests]
        if len(quest_ids) != 5:
            raise BuildError_Runtime(
                f"general_quests.idgeneral={gid} 的步骤数应为 5，实际 {quest_ids}"
            )
        final_quest_id = max(quest_ids)
        general_template = general_templates_by_id.get(gid)
        chain_name = _clean_text(
            general_template.get("name") if general_template else None, ""
        )
        if not chain_name:
            raise BuildError_Runtime(
                f"general_templates 缺少 id={gid} 的展示名（链展示名必须取原表真名）"
            )
        campaign_ids = [int(cid) for cid in spec["campaignIds"]]
        for cid in campaign_ids:
            camp = campaigns_by_id[cid]
            camp_name = _clean_text(camp.get("name"), str(cid))
            # 斗姆元君三部在 general_quests 文案中省略了“斗姆元君·”前缀（如《七曜星君》）
            name_aliases = {camp_name}
            if "·" in camp_name:
                name_aliases.add(camp_name.split("·", 1)[1])
            matches = [
                _int(q.get("id"))
                for q in chain_quests
                if _int(q.get("id")) != final_quest_id
                and any(f"《{alias}》" in str(q.get("name", "")) for alias in name_aliases)
            ]
            if len(matches) != 1:
                raise BuildError_Runtime(
                    f"无法由 general_quests 唯一确定战役《{camp_name}》({cid}) 的任务 ID: {matches}"
                )
            chain_by_campaign[cid] = (str(spec["id"]), matches[0])
        chains.append(
            {
                "id": str(spec["id"]),
                "name": chain_name,
                "order": int(spec["order"]),
                "generalTemplateId": gid,
                "goddessHeroId": str(spec["goddessHeroId"]),
                "questIds": quest_ids,
                "finalQuestId": final_quest_id,
                "campaignIds": campaign_ids,
            }
        )
    chains.sort(key=lambda chain: chain["order"])

    hero_by_id, hero_by_name = load_hero_lookup()
    armys_by_id = {_int(row.get("id")): row for row in tables["armys"]}
    used_army_ids: set[int] = set()
    for rows in armys_by_campaign_troop.values():
        for row in rows:
            used_army_ids.add(_int(row.get("idarmy")))
    class_representative = build_class_representative(
        used_army_ids, armys_by_id, tables["general_templates"], hero_by_id
    )

    out_campaigns: list[dict[str, Any]] = []
    for cid in CAMPAIGN_IDS:
        camp = campaigns_by_id[cid]
        camp_name = _clean_text(camp.get("name"), f"campaign_{cid}")
        chain_id, quest_id = chain_by_campaign[cid]
        troop_count = _int(camp.get("troop_count"))
        troop_rows = sorted(troops_by_campaign.get(cid, []), key=lambda row: _int(row.get("idtroop")))
        if len(troop_rows) != troop_count:
            raise BuildError_Runtime(
                f"campaign {cid} troop_count={troop_count} 与 campaign_troops 行数 {len(troop_rows)} 不一致"
            )
        expected_troop_ids = list(range(1, troop_count + 1))
        actual_troop_ids = [_int(row.get("idtroop")) for row in troop_rows]
        if actual_troop_ids != expected_troop_ids:
            raise BuildError_Runtime(
                f"campaign {cid} 节点 idtroop 非连续 1..N: {actual_troop_ids}"
            )

        nodes: list[dict[str, Any]] = []
        for troop_row in troop_rows:
            tid = _int(troop_row.get("idtroop"))
            ctx = f"campaign {cid} troop {tid}"
            level = _int(troop_row.get("level"))
            if level <= 0:
                raise BuildError_Runtime(f"{ctx}: level 非法 {level}")
            army_rows = armys_by_campaign_troop.get((cid, tid), [])
            if not army_rows:
                raise BuildError_Runtime(f"{ctx}: 缺少 campaign_troop_armys 敌阵")
            enemies: list[dict[str, Any]] = []
            for army_row, slot in assign_slots(army_rows):
                army_name = _clean_text(army_row.get("army_name"), "敌兵")
                captain = _bool(army_row.get("captain"))
                army_id = army_row.get("idarmy")
                hero_id = resolve_enemy_hero(
                    army_name,
                    army_id=str(army_id) if army_id is not None else None,
                    hero_by_name=hero_by_name,
                    hero_by_id=hero_by_id,
                    class_representative=class_representative,
                    armys_by_id=armys_by_id,
                )
                enemies.append(
                    {
                        "sourceId": _int(army_row.get("id")),
                        "armyId": _int(army_id),
                        "slot": slot,
                        "captain": captain,
                        "location": _int(army_row.get("location"), -1)
                        if army_row.get("location") not in (None, "")
                        else None,
                        "armyName": army_name,
                        "heroId": hero_id,
                        "name": _clean_text(hero_by_id[hero_id].get("name"), army_name),
                        "level": level,
                        "star": 2 if captain else 1,
                    }
                )
            enemies.sort(key=lambda enemy: enemy["slot"])

            conditions: list[dict[str, Any]] = []
            for cond_row in sorted(
                conditions_by_campaign_troop.get((cid, tid), []),
                key=lambda row: _int(row.get("id")),
            ):
                conditions.append(
                    {
                        "sourceId": _int(cond_row.get("id")),
                        "conditionType": _int(cond_row.get("condition_type")),
                        "param0": _int(cond_row.get("param0")),
                    }
                )

            drop_rows = sorted(
                troop_drops_by_campaign_troop.get((cid, tid), []),
                key=lambda row: _int(row.get("id")),
            )
            reward_tiers: list[dict[str, Any]] = []
            for star_level in STAR_LEVELS:
                tier_rows = [
                    row for row in drop_rows if _int(row.get("star_level"), 0) == star_level
                ]
                if not tier_rows:
                    raise BuildError_Runtime(
                        f"{ctx}: campaign_troop_drops 缺少 star_level={star_level} 的奖励行"
                    )
                rewards: list[dict[str, Any]] = []
                for row in tier_rows:
                    if not _bool(row.get("certain", False)):
                        raise BuildError_Runtime(
                            f"{ctx}: campaign_troop_drops.id={row.get('id')} certain 非必定掉落，无法确定性发奖"
                        )
                    if _int(row.get("param0"), 0) != 0:
                        raise BuildError_Runtime(
                            f"{ctx}: campaign_troop_drops.id={row.get('id')} param0 非 0: {row.get('param0')}"
                        )
                    rewards.append(
                        build_reward(
                            row.get("idtreasure_type"),
                            row.get("param1"),
                            f"{ctx} drop id={row.get('id')}",
                        )
                    )
                reward_tiers.append({"starLevel": star_level, "rewards": rewards})

            nodes.append(
                {
                    "troopId": tid,
                    "name": _clean_text(troop_row.get("name"), f"节点{tid}"),
                    "level": level,
                    "boss": _bool(troop_row.get("boss")),
                    "start": _bool(troop_row.get("start")),
                    "nextTroops": parse_next_troops(troop_row.get("next_troops")),
                    "enemies": enemies,
                    "conditions": conditions,
                    "rewardTiers": reward_tiers,
                }
            )

        chest_rows = sorted(
            campaign_drops_by_campaign.get(cid, []), key=lambda row: _int(row.get("id"))
        )
        chests: list[dict[str, Any]] = []
        for chest_index in STAR_LEVELS:
            rows = [row for row in chest_rows if _int(row.get("star_level"), 0) == chest_index]
            if not rows:
                raise BuildError_Runtime(
                    f"campaign {cid}: campaign_drops 缺少 star_level={chest_index} 的宝箱奖励行"
                )
            rewards = []
            for row in rows:
                if _int(row.get("param0"), 0) != 0:
                    raise BuildError_Runtime(
                        f"campaign {cid}: campaign_drops.id={row.get('id')} param0 非 0: {row.get('param0')}"
                    )
                rewards.append(
                    build_reward(
                        row.get("idtreasure_type"),
                        row.get("param1"),
                        f"campaign {cid} chest {chest_index} drop id={row.get('id')}",
                    )
                )
            chests.append({"index": chest_index, "starBit": 1 << chest_index, "rewards": rewards})

        out_campaigns.append(
            {
                "id": cid,
                "name": camp_name,
                "chainId": chain_id,
                "questId": quest_id,
                "troopCount": troop_count,
                "troops": nodes,
                "chests": chests,
            }
        )

    return {
        "schemaVersion": 1,
        "campaignType": CAMPAIGN_TYPE,
        "source": {
            "origin": origin_label,
            "zigzagDecoded": True,
            "tables": table_names,
        },
        "productChainOrder": list(PRODUCT_CHAIN_ORDER),
        "defaultOpenChainId": DEFAULT_OPEN_CHAIN_ID,
        "meta": {
            "derivationNotes": {
                "enemyHeroMapping": (
                    "启发式推导（审计 P2-8）：原版 campaign_troop_armys 仅存 idarmy/captain/location/"
                    "army_name，兵种属性在 army_templates。enemies[].heroId 由 ARMY_ROLE_HERO_NAMES/"
                    "FALLBACK_KEYWORDS/general_templates 同兵种代表/GENERAL_POOL_FALLBACK 逐级匹配，"
                    "非原版真值；待服务端兵种表→武将真值映射接入后替换。"
                ),
            },
        },
        "chains": chains,
        "campaigns": out_campaigns,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="生成橙将幻境 seed（campaigns.idcampaign_type=13）")
    parser.add_argument("--origin", type=Path, default=DEFAULT_ORIGIN, help="已解码 device 表目录")
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT, help="输出 seed JSON 路径")
    args = parser.parse_args(argv)

    origin_dir: Path = args.origin.resolve()
    out_path: Path = args.out.resolve()
    default_resolved = DEFAULT_ORIGIN.resolve()
    origin_label = DEFAULT_ORIGIN_LABEL if origin_dir == default_resolved else origin_dir.as_posix()

    seed = build(origin_dir, origin_label)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    payload = json.dumps(seed, ensure_ascii=False, indent=2) + "\n"
    out_path.write_text(payload, encoding="utf-8")

    total_nodes = sum(len(c["troops"]) for c in seed["campaigns"])
    print(
        f"[build-orange-fairy] campaigns={len(seed['campaigns'])} chains={len(seed['chains'])} "
        f"nodes={total_nodes} -> {out_path}"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
