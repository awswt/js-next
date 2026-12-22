#!/usr/bin/env python3
"""Build the WP1/WP2 campaign parity seed file from the decoded original tables.

Reads (strictly read-only):
  E:\\google\\workspace\\js\\raw_assets\\_decoded_tables.pkl

Writes (idempotent, deterministic JSON):
  data/tables/seed/campaign-parity.json
  data/tables/seed/campaign-parity-report.json

The generated file contains:
  - 35 campaign_star_awardss
  - 16 campaign_chests + 40 campaign_chest_drops
  - 15 newbie_troop_awards
  - 473 campaign_troop_conditions + 5 campaign_condition_types
  - explicit original equipment ID -> items.json mapping validation
"""
from __future__ import annotations

import argparse
import hashlib
import json
import pickle
import re
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any


WORKTREE_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_SEED_DIR = WORKTREE_ROOT / "data" / "tables" / "seed"
DEFAULT_OUT = DEFAULT_SEED_DIR / "campaign-parity.json"
DEFAULT_REPORT = DEFAULT_SEED_DIR / "campaign-parity-report.json"

CONDITION_KIND_BY_TYPE = {
    0: "MAX_ROUNDS",
    1: "MAX_UNITS",
    2: "REQUIRE_HERO",
    3: "REQUIRE_MAIN_FORM",
    4: "NO_DAMAGE_HERO",
}

BOUNTY_AWARD_TYPE_TO_REWARD = {
    "钱币": "COPPER",
    "金币": "GOLD",
}

CHEST_TREASURE_TYPE_TO_KIND = {
    3: "EQUIPMENT",
    4: "COPPER",
    9: "SPIRIT_FOOD",
}

# Original campaign IDs -> the current 75-chapter stage chapter that carries the
# closest matching story beat. Unmatched early branches are attached to the
# adjacent mainline chapter in the same 三国/封神 arc.
CHEST_CAMPAIGN_CHAPTER = {
    1: 1,   # 废城斩妖 -> 第1章 封印之地（既有兼容主线）
    2: 27,  # 兵伐崇侯虎
    3: 27,  # 黄飞虎过五关（同期封神前置）
    7: 27,  # 张桂芳伐西岐（同期封神前置）
    8: 29,  # 魔家四将西征 -> 魔家四将
    11: 32,  # 闻太师西征
    12: 33,  # 十绝阵（前篇）
    13: 35,  # 九曲天河阵
    30: 34,  # 十绝阵（后篇）
    48: 36,  # 西岐军演（封神会战前）
    50: 28,  # 九龙岛四圣
    51: 31,  # 姜子牙冰封岐山
    52: 35,  # 陆压献计射公明（十绝阵/九曲天河阵段）
    53: 36,  # 决战太师本阵 -> 决战闻太师
}

# All original equipment param IDs referenced by campaign_star_awardss and
# campaign_chest_drops. This is intentionally explicit (no heuristic guessing):
# the source IDs encode an equipment-line slot ending in the equipment_mains id.
EQUIPMENT_ID_TO_MAIN_INDEX = {
    12002: 2,
    12004: 4,
    12006: 6,
    12008: 8,
    12010: 10,
    202040: 4,
    202060: 6,
    205060: 6,
    205080: 8,
    207040: 4,
    207060: 6,
    207080: 8,
    209040: 4,
    209060: 6,
    209080: 8,
    211080: 8,
    402040: 4,
    402060: 6,
    405060: 6,
    405080: 8,
    407040: 4,
    407060: 6,
    407080: 8,
    409040: 4,
    409060: 6,
    409080: 8,
    411080: 8,
    602040: 4,
    605040: 4,
    607040: 4,
    609040: 4,
    802040: 4,
    805040: 4,
    807040: 4,
    809040: 4,
    1002040: 4,
    1005040: 4,
    1007040: 4,
    1009040: 4,
}

# The 473 original troop conditions all belong to off-mainline event/anecdote
# campaigns (idcampaign >= 214). All rows are preserved verbatim with their
# original campaign/troop coordinates. Five representative rows are additionally
# bound to chapter 75 秘境 stages so all five original condition kinds are live
# and verifiable until WP11 imports those extra campaigns.
CONDITION_BINDINGS_BY_SOURCE_ID = {
    570: "stage_75_2",   # MAX_ROUNDS (param0=6)
    22: "stage_75_3",    # MAX_UNITS (param0=6)
    1087: "stage_75_4",  # REQUIRE_HERO (param0=188 -> hero_gen_188)
    24: "stage_75_5",    # REQUIRE_MAIN_FORM (param0=2004)
    584: "stage_75_6",   # NO_DAMAGE_HERO (param0=160 -> hero_gen_160)
}


def clean_text(value: Any) -> str:
    text = "" if value is None else str(value)
    text = re.sub(r"#c=[0-9a-fA-F]{6};?", "", text)
    text = re.sub(r"#b=\d+", "", text)
    return re.sub(r"\s+", " ", text).strip()


def merge_rewards(rewards: list[dict[str, Any]]) -> list[dict[str, Any]]:
    merged: dict[str, dict[str, Any]] = {}
    for reward in rewards:
        key = f"ITEM:{reward.get('itemId', '')}" if reward["type"] == "ITEM" else reward["type"]
        if key in merged:
            merged[key] = {**merged[key], "amount": int(merged[key]["amount"]) + int(reward["amount"])}
        else:
            merged[key] = dict(reward)
    return list(merged.values())


def save_json_idempotent(path: Path, payload: Any) -> bool:
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(payload, ensure_ascii=False, indent=2) + "\n"
    if path.exists() and path.read_text(encoding="utf-8") == text:
        return False
    path.write_text(text, encoding="utf-8")
    return True


def locate_pkl(explicit: Path | None) -> Path:
    if explicit is not None:
        return explicit
    for base in [WORKTREE_ROOT, *WORKTREE_ROOT.parents]:
        candidate = base / "raw_assets" / "_decoded_tables.pkl"
        if candidate.exists():
            return candidate
    raise FileNotFoundError("未找到 raw_assets/_decoded_tables.pkl，请用 --pkl 显式指定")


def load_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def stage_index_from_troop(
    campaign_id: int,
    troop_index: int,
    troops_by_campaign: dict[int, list[dict[str, Any]]],
) -> int:
    troops = sorted(
        troops_by_campaign.get(campaign_id, []),
        key=lambda row: int(row.get("idtroop", row.get("id", 0)) or 0),
    )
    if not troops:
        return min(6, max(1, troop_index))
    ids = [int(row.get("idtroop", row.get("id", 0)) or 0) for row in troops]
    if troop_index in ids:
        pos = ids.index(troop_index)
    else:
        pos = sum(1 for value in ids if value <= troop_index)
        pos = min(max(pos, 0), len(ids) - 1)
    return min(6, 1 + (pos * 6) // len(troops))


def condition_param_label(
    condition_type: int,
    param0: int,
    has_param: bool,
    general_by_id: dict[int, dict[str, Any]],
    hero_by_id: dict[str, dict[str, Any]],
) -> str:
    if not has_param:
        return "未指定"
    if condition_type in (2, 3, 4):
        general = general_by_id.get(param0)
        if general and clean_text(general.get("name")):
            return clean_text(general.get("name"))
        hero = hero_by_id.get(f"hero_gen_{param0}")
        if hero and hero.get("name"):
            return str(hero["name"])
        return f"原版武将#{param0}"
    return str(param0)


def build_payload(
    tables: dict[str, list[dict[str, Any]]],
    items: list[dict[str, Any]],
    stages: list[dict[str, Any]],
    seed_heroes: list[dict[str, Any]],
    source_label: str,
    source_sha256: str,
) -> tuple[dict[str, Any], dict[str, Any]]:
    items_by_id = {str(item["id"]): item for item in items if item.get("id")}
    stages_by_id = {str(stage["id"]): stage for stage in stages if stage.get("id")}
    stage_location: dict[str, tuple[int, int]] = {
        str(stage["id"]): (int(stage["chapter"]), int(stage["index"]))
        for stage in stages
        if stage.get("id")
    }

    general_by_id = {
        int(row["id"]): row
        for row in tables.get("general_templates", [])
        if isinstance(row, dict) and isinstance(row.get("id"), int)
    }
    hero_by_id = {str(hero["id"]): hero for hero in seed_heroes}

    # ------------------------------------------------------------------ #
    # 1) Equipment ID mapping validation + reward mapping helpers
    # ------------------------------------------------------------------ #
    equipment_use: dict[int, set[str]] = defaultdict(set)
    star_equipment_ids = {
        int(row["param"])
        for row in tables.get("campaign_star_awardss", [])
        if row.get("type") == "装备" and row.get("param") is not None
    }
    chest_equipment_ids = {
        int(row["param0"])
        for row in tables.get("campaign_chest_drops", [])
        if int(row.get("idtreasure_type", 0) or 0) == 3 and row.get("param0") is not None
    }
    for equipment_id in star_equipment_ids:
        equipment_use[equipment_id].add("starAward")
    for equipment_id in chest_equipment_ids:
        equipment_use[equipment_id].add("chestDrop")

    required_equipment_ids = star_equipment_ids | chest_equipment_ids
    missing_mapping = sorted(required_equipment_ids - set(EQUIPMENT_ID_TO_MAIN_INDEX))
    if missing_mapping:
        raise ValueError(f"未显式映射的原版装备 ID: {missing_mapping}")
    unused_mapping = sorted(set(EQUIPMENT_ID_TO_MAIN_INDEX) - required_equipment_ids)
    if unused_mapping:
        raise ValueError(f"显式装备映射中存在未被 wp1/wp2 引用的 ID: {unused_mapping}")

    def equipment_item_id(equipment_id: int, context: str) -> str:
        main_index = EQUIPMENT_ID_TO_MAIN_INDEX.get(equipment_id)
        if main_index is None:
            raise ValueError(f"{context}: 未显式映射的原版装备 ID {equipment_id}")
        item_id = f"item_orig_main_{main_index}"
        item = items_by_id.get(item_id)
        if not item:
            raise ValueError(f"{context}: 映射的 items.json 条目不存在 {item_id}")
        if item.get("category") != "EQUIPMENT":
            raise ValueError(f"{context}: 映射目标 {item_id} 不是装备")
        return item_id

    equipment_mappings = [
        {
            "originalEquipmentId": equipment_id,
            "itemId": equipment_item_id(equipment_id, "equipmentMappings"),
            "itemName": str(items_by_id[equipment_item_id(equipment_id, "equipmentMappings")]["name"]),
            "usedBy": sorted(equipment_use[equipment_id]),
        }
        for equipment_id in sorted(required_equipment_ids)
    ]

    # ------------------------------------------------------------------ #
    # 2) campaign_star_awardss (35)
    # ------------------------------------------------------------------ #
    star_awards: list[dict[str, Any]] = []
    for row in sorted(tables.get("campaign_star_awardss", []), key=lambda r: int(r.get("id", 0))):
        source_type = str(row.get("type", "")).strip()
        amount = int(row.get("amount", 0) or 0)
        if amount <= 0:
            raise ValueError(f"star award {row.get('id')} amount 非法: {amount}")
        original_param = int(row["param"]) if row.get("param") is not None else None
        if source_type == "强化石":
            item_id = "item_mat_enhance_stone"
            if item_id not in items_by_id:
                raise ValueError(f"items.json 缺少强化石条目 {item_id}")
        elif source_type == "装备":
            if original_param is None:
                raise ValueError(f"star award {row.get('id')} 缺少装备 param")
            item_id = equipment_item_id(original_param, f"star award {row.get('id')}")
        else:
            raise ValueError(f"star award {row.get('id')} 未知奖励类型: {source_type}")
        star_awards.append(
            {
                "id": str(int(row["id"])),
                "sourceId": int(row["id"]),
                "needStars": int(row["need_stars"]),
                "sourceType": source_type,
                "reward": {"type": "ITEM", "itemId": item_id, "amount": amount},
                "originalParam": original_param,
            }
        )

    # ------------------------------------------------------------------ #
    # 3) campaign_chests (16) + campaign_chest_drops (40)
    # ------------------------------------------------------------------ #
    chest_rows = sorted(tables.get("campaign_chests", []), key=lambda r: int(r.get("id", 0)))
    drop_rows = tables.get("campaign_chest_drops", [])
    drop_group: dict[tuple[int, int], list[dict[str, Any]]] = defaultdict(list)
    for drop in drop_rows:
        drop_group[(int(drop.get("idcampaign", 0)), int(drop.get("idchest", 0)))].append(drop)

    chests: list[dict[str, Any]] = []
    chest_drops: list[dict[str, Any]] = []
    matched_drop_ids: set[int] = set()
    for chest in chest_rows:
        source_id = int(chest["id"])
        campaign_id = int(chest["idcampaign"])
        chest_index = int(chest["idchest"])
        if campaign_id not in CHEST_CAMPAIGN_CHAPTER:
            raise ValueError(f"campaign chest {source_id} 缺少章节映射: idcampaign={campaign_id}")
        chapter = CHEST_CAMPAIGN_CHAPTER[campaign_id]
        if not any(int(stage["chapter"]) == chapter for stage in stages):
            raise ValueError(f"campaign chest {source_id} 映射到的章节不存在: {chapter}")
        chest_id = f"chest_{source_id}"
        own_drops = sorted(
            drop_group.get((campaign_id, chest_index), []),
            key=lambda r: int(r.get("id", 0)),
        )
        if not own_drops:
            raise ValueError(f"宝箱 {chest_id} 没有掉落记录 ({campaign_id}/{chest_index})")
        mapped_rewards: list[dict[str, Any]] = []
        drop_ids: list[str] = []
        for drop in own_drops:
            drop_id = f"chest_drop_{int(drop['id'])}"
            drop_ids.append(drop_id)
            matched_drop_ids.add(int(drop["id"]))
            treasure_type = int(drop.get("idtreasure_type", 0) or 0)
            kind = CHEST_TREASURE_TYPE_TO_KIND.get(treasure_type)
            if kind is None:
                raise ValueError(f"宝箱掉落 {drop_id} 未知 treasure_type: {treasure_type}")
            param0 = int(drop["param0"]) if drop.get("param0") is not None else None
            param1 = int(drop.get("param1", 0) or 0)
            if param1 <= 0:
                raise ValueError(f"宝箱掉落 {drop_id} param1 非法: {drop.get('param1')}")
            if kind == "EQUIPMENT":
                if param0 is None:
                    raise ValueError(f"宝箱掉落 {drop_id} 为装备但缺少 param0")
                reward = {
                    "type": "ITEM",
                    "itemId": equipment_item_id(param0, f"chest drop {drop_id}"),
                    "amount": param1,
                }
            elif kind == "COPPER":
                reward = {"type": "COPPER", "amount": param1}
            elif kind == "SPIRIT_FOOD":
                item_id = "item_consumable_spirit_food"
                if item_id not in items_by_id:
                    raise ValueError(f"items.json 缺少灵兽仙果条目 {item_id}")
                reward = {"type": "ITEM", "itemId": item_id, "amount": param1}
            else:  # pragma: no cover - guarded by CHEST_TREASURE_TYPE_TO_KIND
                raise ValueError(f"未知宝箱掉落映射: {kind}")
            mapped_rewards.append(reward)
            chest_drops.append(
                {
                    "id": drop_id,
                    "sourceId": int(drop["id"]),
                    "chestId": chest_id,
                    "campaignId": campaign_id,
                    "chestIndex": chest_index,
                    "treasureType": treasure_type,
                    "sourceParam0": param0,
                    "sourceParam1": param1,
                    "reward": reward,
                }
            )
        chest_kind = "GOLD" if "金" in str(chest.get("name", "")) else "SILVER"
        chests.append(
            {
                "id": chest_id,
                "sourceId": source_id,
                "campaignId": campaign_id,
                "chapter": chapter,
                "chestIndex": chest_index,
                "name": clean_text(chest.get("name")) or ("金宝箱" if chest_kind == "GOLD" else "银宝箱"),
                "kind": chest_kind,
                "dropIds": drop_ids,
                "rewards": merge_rewards(mapped_rewards),
            }
        )

    unmatched_drops = sorted({int(row["id"]) for row in drop_rows} - matched_drop_ids)
    if unmatched_drops:
        raise ValueError(f"campaign_chest_drops 存在未匹配宝箱的掉落: {unmatched_drops}")
    chest_drops.sort(key=lambda row: int(row["sourceId"]))

    # ------------------------------------------------------------------ #
    # 4) newbie_troop_awards (15)
    # ------------------------------------------------------------------ #
    troops_by_campaign: dict[int, list[dict[str, Any]]] = defaultdict(list)
    for troop in tables.get("campaign_troops", []):
        if troop.get("idcampaign") is not None:
            troops_by_campaign[int(troop["idcampaign"])].append(troop)

    bounties: list[dict[str, Any]] = []
    for row in sorted(tables.get("newbie_troop_awards", []), key=lambda r: int(r.get("id", 0))):
        source_id = int(row["id"])
        campaign_id = int(row["idcampaign"])
        troop_index = int(row["idtroop"])
        if campaign_id not in CHEST_CAMPAIGN_CHAPTER:
            raise ValueError(f"newbie_troop_award {source_id} 缺少章节映射: idcampaign={campaign_id}")
        chapter = CHEST_CAMPAIGN_CHAPTER[campaign_id]
        stage_index = stage_index_from_troop(campaign_id, troop_index, troops_by_campaign)
        stage_id = f"stage_{chapter}_{stage_index}"
        if stage_id not in stages_by_id:
            raise ValueError(f"newbie_troop_award {source_id} 映射到不存在的关卡 {stage_id}")
        award_type = str(row.get("award_type", "")).strip()
        reward_type = BOUNTY_AWARD_TYPE_TO_REWARD.get(award_type)
        if reward_type is None:
            raise ValueError(f"newbie_troop_award {source_id} 未知 award_type: {award_type}")
        amount = int(row.get("award_amount", 0) or 0)
        if amount <= 0:
            raise ValueError(f"newbie_troop_award {source_id} award_amount 非法: {amount}")
        bounties.append(
            {
                "id": f"bounty_{source_id}",
                "sourceId": source_id,
                "campaignId": campaign_id,
                "chapter": chapter,
                "troopIndex": troop_index,
                "stageId": stage_id,
                "description": clean_text(row.get("desc")) or f"击败第{troop_index}部队",
                "sourceAwardType": award_type,
                "sourceAwardParam": int(row["award_param"]) if row.get("award_param") is not None else None,
                "reward": {"type": reward_type, "amount": amount},
            }
        )

    # ------------------------------------------------------------------ #
    # 5) campaign_condition_types (5) + campaign_troop_conditions (473)
    # ------------------------------------------------------------------ #
    raw_condition_types = sorted(
        tables.get("campaign_condition_types", []),
        key=lambda row: int(row.get("id", 0) or 0),
    )
    if [int(row.get("id", 0) or 0) for row in raw_condition_types] != [0, 1, 2, 3, 4]:
        raise ValueError("campaign_condition_types 必须为 id 0..4 共 5 条")

    condition_types: list[dict[str, Any]] = []
    condition_type_by_id: dict[int, dict[str, Any]] = {}
    for row in raw_condition_types:
        type_id = int(row.get("id", 0) or 0)
        kind = CONDITION_KIND_BY_TYPE.get(type_id)
        if kind is None:
            raise ValueError(f"campaign_condition_types 未知 type id: {type_id}")
        item = {
            "id": type_id,
            "name": clean_text(row.get("name")) or kind,
            "kind": kind,
            "descriptionTemplate": clean_text(row.get("desc")) or kind,
            "param0Name": clean_text(row.get("param0_name")) or "参数",
        }
        condition_types.append(item)
        condition_type_by_id[type_id] = item

    special_conditions: list[dict[str, Any]] = []
    bound_kinds: set[str] = set()
    for row in sorted(tables.get("campaign_troop_conditions", []), key=lambda r: int(r.get("id", 0))):
        source_id = int(row["id"])
        condition_type = int(row.get("condition_type", 0) or 0)
        type_def = condition_type_by_id.get(condition_type)
        if type_def is None:
            raise ValueError(f"campaign_troop_condition {source_id} 引用了未知条件类型 {condition_type}")
        has_param = row.get("param0") is not None
        param0 = int(row.get("param0", 0) or 0)
        param_label = condition_param_label(
            condition_type,
            param0,
            has_param,
            general_by_id,
            hero_by_id,
        )
        description = clean_text(type_def["descriptionTemplate"].replace("{0}", param_label))
        stage_id: str | None = CONDITION_BINDINGS_BY_SOURCE_ID.get(source_id)
        chapter: int | None = None
        stage_index: int | None = None
        if stage_id is not None:
            if stage_id not in stage_location:
                raise ValueError(f"condition {source_id} 绑定了不存在的关卡 {stage_id}")
            chapter, stage_index = stage_location[stage_id]
            bound_kinds.add(type_def["kind"])
        special_conditions.append(
            {
                "id": f"condition_{source_id}",
                "sourceId": source_id,
                "campaignId": int(row["idcampaign"]),
                "troopIndex": int(row.get("idtroop", 1) or 1),
                "conditionType": condition_type,
                "kind": type_def["kind"],
                "param0": param0,
                "paramLabel": param_label,
                "description": description,
                "stageId": stage_id,
                "chapter": chapter,
                "stageIndex": stage_index,
            }
        )

    expected_bound_kinds = set(CONDITION_KIND_BY_TYPE.values())
    if bound_kinds != expected_bound_kinds:
        raise ValueError(
            f"五种特殊条件未全部绑定到可玩关卡: missing={sorted(expected_bound_kinds - bound_kinds)}"
        )

    payload: dict[str, Any] = {
        "schemaVersion": 1,
        "source": source_label,
        "counts": {
            "starAwards": len(star_awards),
            "chests": len(chests),
            "chestDrops": len(chest_drops),
            "bounties": len(bounties),
            "conditionTypes": len(condition_types),
            "specialConditions": len(special_conditions),
            "equipmentMappings": len(equipment_mappings),
        },
        "starAwards": star_awards,
        "chests": chests,
        "chestDrops": chest_drops,
        "bounties": bounties,
        "conditionTypes": condition_types,
        "specialConditions": special_conditions,
        "equipmentMappings": equipment_mappings,
    }

    report = {
        "schemaVersion": 1,
        "source": source_label,
        "sourceSha256": source_sha256,
        "counts": payload["counts"],
        "sourceTableCounts": {
            "campaign_star_awardss": len(tables.get("campaign_star_awardss", [])),
            "campaign_chests": len(tables.get("campaign_chests", [])),
            "campaign_chest_drops": len(tables.get("campaign_chest_drops", [])),
            "newbie_troop_awards": len(tables.get("newbie_troop_awards", [])),
            "campaign_troop_conditions": len(tables.get("campaign_troop_conditions", [])),
            "campaign_condition_types": len(tables.get("campaign_condition_types", [])),
        },
        "equipmentMappingValidation": {
            "status": "PASS",
            "starAwardEquipmentIds": len(star_equipment_ids),
            "chestDropEquipmentIds": len(chest_equipment_ids),
            "unionEquipmentIds": len(required_equipment_ids),
            "unmappedEquipmentIds": [],
            "missingItemIds": [],
            "mappings": equipment_mappings,
        },
        "treasureTypeMapping": {
            "3": "EQUIPMENT -> explicit original equipment ID mapping",
            "4": "COPPER",
            "9": "ITEM:item_consumable_spirit_food",
        },
        "conditionProjection": {
            "totalOriginalConditions": len(special_conditions),
            "boundConditions": len(CONDITION_BINDINGS_BY_SOURCE_ID),
            "boundKinds": sorted(bound_kinds),
            "note": (
                "原版 473 条 troop conditions 全部属于外传/活动战役（idcampaign>=214）。"
                "全部原始坐标已保留；另将 5 条代表记录分别绑定到第 75 章 2~6 关，"
                "使原版 5 类条件均可实机验证，待 WP11 接入外传地图后按原 campaign/troop 直接启用。"
            ),
            "bindings": [
                {
                    "conditionSourceId": row["sourceId"],
                    "conditionId": row["id"],
                    "stageId": row["stageId"],
                    "kind": row["kind"],
                }
                for row in special_conditions
                if row["stageId"] is not None
            ],
        },
        "chapterMapping": {
            "chestAndBountyCampaigns": CHEST_CAMPAIGN_CHAPTER,
            "note": "按当前 75 章主线剧情最近章节落点显式映射；无同名章节的早期分支归入同期封神章节。",
        },
    }
    return payload, report


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="生成 WP1/WP2 campaign-parity.json（幂等）")
    parser.add_argument("--pkl", type=Path, default=None, help="只读 _decoded_tables.pkl 路径")
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT, help="输出 campaign-parity.json")
    parser.add_argument("--report", type=Path, default=None, help="输出映射报告 JSON（默认随 --out 同目录）")
    parser.add_argument("--items", type=Path, default=DEFAULT_SEED_DIR / "items.json")
    parser.add_argument("--stages", type=Path, default=DEFAULT_SEED_DIR / "stages.json")
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    report_path = args.report or (args.out.parent / "campaign-parity-report.json")
    pkl_path = locate_pkl(args.pkl)
    raw_bytes = pkl_path.read_bytes()
    source_sha256 = hashlib.sha256(raw_bytes).hexdigest()
    tables = pickle.loads(raw_bytes)
    items = load_json(args.items)
    stages = load_json(args.stages)
    heroes_path = args.items.parent / "heroes.json"
    seed_heroes = load_json(heroes_path) if heroes_path.exists() else []

    payload, report = build_payload(
        tables,
        items,
        stages,
        seed_heroes,
        source_label="raw_assets/_decoded_tables.pkl",
        source_sha256=source_sha256,
    )
    changed = save_json_idempotent(args.out, payload)
    report_changed = save_json_idempotent(report_path, report)

    print(
        json.dumps(
            {
                "counts": payload["counts"],
                "changed": changed,
                "reportChanged": report_changed,
                "output": str(args.out),
                "equipmentMapping": {
                    "status": "PASS",
                    "mappedIds": len(payload["equipmentMappings"]),
                    "starAwardEquipmentIds": len(
                        {
                            row["originalParam"]
                            for row in payload["starAwards"]
                            if row.get("originalParam") is not None
                        }
                    ),
                    "chestDropEquipmentIds": len(
                        {
                            drop["sourceParam0"]
                            for drop in payload["chestDrops"]
                            if drop["treasureType"] == 3
                        }
                    ),
                },
                "conditionBindings": {
                    row["id"]: row["stageId"]
                    for row in payload["specialConditions"]
                    if row["stageId"] is not None
                },
            },
            ensure_ascii=False,
            indent=2,
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
