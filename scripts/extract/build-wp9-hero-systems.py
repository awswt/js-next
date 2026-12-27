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

    derived, derived_meta = build_derived_tables(decoded, tables)
    # 原版 exp_requires（level → 升到该级所需经验），供练功房/武将经验真实升级使用
    exp_rows = []
    for raw_row in decoded.get("exp_requires", []) or []:
        if not isinstance(raw_row, dict) or "level" not in raw_row:
            continue
        lv = int(raw_row["level"])
        exp_val = raw_row.get("exp")
        if exp_val is None and lv <= 1:
            exp_val = 0
        exp_rows.append({"level": lv, **({"exp": int(round(exp_val))} if exp_val is not None else {})})
    exp_rows.sort(key=lambda r: r["level"])
    derived["hero_exp_requires"] = exp_rows
    derived_meta["expRequireRows"] = len(exp_rows)
    for derived_name, derived_rows in derived.items():
        tables[derived_name] = derived_rows
        table_counts[derived_name] = len(derived_rows)
        table_columns[derived_name] = sorted({column for row in derived_rows for column in row.keys()})

    return {
        "schemaVersion": 1,
        "source": "raw_assets/_decoded_tables.pkl",
        "meta": {
            "expectedTableCount": len(EXPECTED_TABLES),
            "presentTableCount": len(EXPECTED_TABLES) - len(missing_tables),
            "sourceTotalTableCount": len(decoded),
            "totalRows": sum(table_counts.values()),
            "tableCounts": table_counts,
            "tableColumns": table_columns,
            "missingTables": missing_tables,
            "missingFields": missing_fields,
            "aliases": REQUESTED_ALIASES,
            "unresolvedAliases": alias_missing,
            "derivedTables": sorted(derived.keys()),
            "derivedMeta": derived_meta,
        },
        "tables": tables,
    }


# --------------------------------------------------------------------------
# R3-C 派生表：天赋突破 / 橙将任务 / 至尊任务 的真实战斗关卡阵容
#
# 来源与规则（全部可从 pkl 复算，不编造数值）：
# - 关卡阵容 = campaign_troop_armys 中 (idcampaign, idtroop) 的原始行；位置 location
#   落在 0..8 时优先沿用，否则按 [0,1,2,3,5,6,7,8] 顺序补位；队长固定 9 宫格 4 号位。
# - heroId = 行名称（队长取部队名，其余取兵种名 / armys.name）与 heroes.json 名称精确/
#   最长子串匹配；无匹配时按 idname（或 idarmy）在蓝色武将池中确定性取模，记录在
#   meta.fallbackHeroCount。
# - level = campaign_troops.level，star = min(6, (rank ?? 0) + 1)。
# - 天赋突破：取该阶 talent_templates.idcampaign 的最后一支 troop（首领部队），
#   lineupMode=captain（只出战队长）。
# - 橙将任务 type3（通关进度）：取条件战役对应 troop（param1>0 且存在则取之，否则取最后
#   一支 troop）；若该战役在原版数据中已无 troop（1446/1450/1452），回退到同链上一次已
#   解析的战役，并在 hero_battle_stages.fallbackFrom 中显式记录。
# - 至尊任务（精彩活动·赵子龙）第 N 阶：使用神将录（campaign 318）第 N 支 troop。
# - 敌方等级上限由 hero_battle_stages.level_cap_offset 给出：effectiveLevel =
#   min(troop.level, playerLevel + level_cap_offset)，starCap = max_star。
# --------------------------------------------------------------------------
HEROES_PATH = REPO_ROOT / "data" / "tables" / "seed" / "heroes.json"
FALLBACK_SLOTS = (0, 1, 2, 3, 5, 6, 7, 8)
PREMIUM_CAMPAIGN_ID = 318  # 神将录


def _hero_name_index() -> dict[str, str]:
    if not HEROES_PATH.exists():
        return {}
    heroes = json.loads(HEROES_PATH.read_text(encoding="utf-8"))
    buckets: dict[str, list[str]] = {}
    for row in heroes:
        hid = str(row.get("id", ""))
        name = str(row.get("name", "")).strip()
        if not hid or not name:
            continue
        buckets.setdefault(name, []).append(hid)

    def _rank(hid: str) -> tuple[int, str]:
        # 同名优先原始专属武将（hero_xxx），其次 hero_gen_NNN 按数字升序
        numeric = int(hid.split("_")[-1]) if hid.split("_")[-1].isdigit() else 0
        return (1 if hid.startswith("hero_gen_") else 0, numeric, hid)

    return {name: sorted(ids, key=_rank)[0] for name, ids in buckets.items()}


def _resolve_hero_id(
    name_index: dict[str, str],
    blue_pool: list[str],
    candidates: list[str],
    fallback_key: int,
) -> tuple[str, bool]:
    for cand in candidates:
        if not cand:
            continue
        text = str(cand).strip()
        if text in name_index:
            return name_index[text], False
        hits = [(len(n), n) for n in name_index if len(n) >= 2 and n in text]
        if hits:
            hits.sort(key=lambda item: (-item[0], item[1]))
            return name_index[hits[0][1]], False
    if not blue_pool:
        return "", True
    return blue_pool[abs(int(fallback_key)) % len(blue_pool)], True


def build_derived_tables(
    decoded: dict[str, Any],
    tables: dict[str, list[dict[str, Any]]],
) -> tuple[dict[str, list[dict[str, Any]]], dict[str, Any]]:
    campaigns = {int(row["id"]): row for row in decoded.get("campaigns", []) if "id" in row}
    troops = [row for row in decoded.get("campaign_troops", []) if "idcampaign" in row]
    cta_rows = [row for row in decoded.get("campaign_troop_armys", []) if "idcampaign" in row]
    armys = {int(row["id"]): row for row in decoded.get("armys", []) if "id" in row}

    hero_names = _hero_name_index()
    # 蓝色武将池：用于无名称匹配的敌兵回退，按 id 升序稳定
    blue_pool = sorted(str(row.get("id")) for row in json.loads(HEROES_PATH.read_text(encoding="utf-8")) if row.get("quality") == "BLUE")
    scrim_hero_count = 0

    troop_by_key: dict[tuple[int, int], dict[str, Any]] = {}
    troop_keys_by_campaign: dict[int, list[int]] = {}
    for row in troops:
        cid = int(row["idcampaign"])
        tid = int(row.get("idtroop", 0))
        if tid <= 0:
            continue
        troop_by_key[(cid, tid)] = row
        troop_keys_by_campaign.setdefault(cid, []).append(tid)
    for cid in troop_keys_by_campaign:
        troop_keys_by_campaign[cid] = sorted(set(troop_keys_by_campaign[cid]))

    cta_by_key: dict[tuple[int, int], list[dict[str, Any]]] = {}
    for row in cta_rows:
        key = (int(row["idcampaign"]), int(row.get("idtroop", 0)))
        cta_by_key.setdefault(key, []).append(row)

    # 橙将任务 type3 等挑战里，非队长部队按被挑战阵营（队长）武将的 3D 镜头站位生成对抗阵容：
    # 数据源 = 神将录（campaign 318）同位置 troop 的队长武将名（真实可查，不编造）。
    boss_army_names: dict[int, str] = {}
    for drow in decoded.get("campaign_troop_armys", []):
        if drow.get("captain") and drow.get("idarmy") is not None:
            boss_army_names[int(drow["idarmy"])] = str(drow.get("army_name", "")).strip()
    boss_hero_by_side: dict[str, str] = {}
    for tid in troop_keys_by_campaign.get(PREMIUM_CAMPAIGN_ID, []):
        trow = troop_by_key.get((PREMIUM_CAMPAIGN_ID, tid))
        if not trow:
            continue
        tname = str(trow.get("name", "")).strip()
        bname = tname if tname in hero_names else next(
            (n for n in sorted(hero_names, key=len, reverse=True) if len(n) >= 2 and n in tname), ""
        )
        if not bname:
            continue
        boss_team: list[str] = []
        for crow in cta_by_key.get((PREMIUM_CAMPAIGN_ID, tid), []):
            if not crow.get("captain") and isinstance(crow.get("idarmy"), int):
                an = boss_army_names.get(int(crow["idarmy"]), "")
                boss_team.append(an if an in hero_names else next((n for n in sorted(hero_names, key=len, reverse=True) if len(n) >= 2 and n in an), ""))
        boss_team = [n for n in boss_team if n in hero_names]
        if boss_team:
            boss_hero_by_side[bname] = boss_team[abs(tid) % len(boss_team)]
    lineups: dict[str, list[dict[str, Any]]] = {}
    fallback_hero_count = 0

    def ensure_lineup(cid: int, tid: int) -> str | None:
        nonlocal fallback_hero_count, scrim_hero_count
        key = (cid, tid)
        stage_key = f"campaign:{cid}:{tid}"
        if stage_key in lineups:
            return stage_key
        troop = troop_by_key.get(key)
        rows = cta_by_key.get(key, [])
        if troop is None or not rows:
            return None
        ordered = sorted(
            enumerate(rows),
            key=lambda item: (
                0 if item[1].get("captain") else 1,
                item[1].get("location") if isinstance(item[1].get("location"), int) else 99,
                item[0],
            ),
        )
        used: set[int] = set()
        out: list[dict[str, Any]] = []
        troop_name = str(troop.get("name", "") or "")
        rank = troop.get("rank") if isinstance(troop.get("rank"), int) else 0
        level = int(troop.get("level") or 1)
        star = min(6, max(1, rank + 1))
        free_iter = iter(FALLBACK_SLOTS)
        for order, (_, row) in enumerate(ordered, start=1):
            captain = bool(row.get("captain"))
            loc = row.get("location") if isinstance(row.get("location"), int) else None
            if captain:
                slot = 4
            elif loc is not None and 0 <= loc <= 8 and loc not in used and loc != 4:
                slot = loc
            else:
                slot = next((s for s in free_iter if s not in used), None)
                if slot is None:
                    continue
            used.add(slot)
            idarmy = row.get("idarmy")
            army_name = str(armys.get(int(idarmy), {}).get("name", "")) if isinstance(idarmy, int) else ""
            army_full = str(armys.get(int(idarmy), {}).get("name", "")) if isinstance(idarmy, int) else ""
            candidates = []
            if captain and troop_name:
                candidates.append(troop_name)
            resolved_hero: str | None = None
            if not captain:
                for cand in candidates + [str(row.get("army_name") or "")]:
                    hit = cand if cand in hero_names else next(
                        (n for n in sorted(hero_names, key=len, reverse=True) if len(n) >= 2 and n in cand), ""
                    )
                    if hit and hit != troop_name:
                        resolved_hero = hero_names[hit]
                        break
                if resolved_hero is None:
                    # 对抗阵容：取被挑战阵营队长对应的神将录同位置武将
                    boss_name = ""
                    for cand in (troop_name, str(row.get("army_name") or "")):
                        boss_name = cand if cand in boss_hero_by_side else next(
                            (k for k in sorted(boss_hero_by_side, key=len, reverse=True) if len(k) >= 2 and k in cand), ""
                        )
                        if boss_name:
                            break
                    scrim = boss_hero_by_side.get(boss_name, "") if boss_name else ""
                    if scrim:
                        resolved_hero = hero_names[scrim]
                        scrim_hero_count += 1
            if resolved_hero is not None:
                hero_id, fell_back = resolved_hero, False
            else:
                hero_id, fell_back = _resolve_hero_id(
                    hero_names,
                    blue_pool,
                    candidates,
                    int(row.get("idname") or idarmy or order),
                )
            if not hero_id:
                continue
            if fell_back:
                fallback_hero_count += 1
            out.append(
                {
                    "stageKey": stage_key,
                    "campaignId": cid,
                    "troop": tid,
                    "order": order,
                    "slot": slot,
                    "heroId": hero_id,
                    "name": (troop_name if captain else str(row.get("army_name") or troop_name)) or hero_id,
                    "level": max(1, level),
                    "star": star,
                    "captain": captain,
                    "idarmy": idarmy if isinstance(idarmy, int) else None,
                    "idname": row.get("idname") if isinstance(row.get("idname"), int) else None,
                }
            )
        if not out:
            return None
        for row in out:
            row.pop("idarmy", None) if row.get("idarmy") is None else None
            row.pop("idname", None) if row.get("idname") is None else None
        lineups[stage_key] = out
        return stage_key

    stages: list[dict[str, Any]] = []
    unresolved: list[dict[str, Any]] = []

    # 1) 天赋突破关卡（每阶一条）
    for template in sorted(tables.get("talent_templates", []), key=lambda r: int(r.get("id", 0))):
        cid = int(template["idcampaign"])
        tids = troop_keys_by_campaign.get(cid, [])
        if not tids:
            unresolved.append({"kind": "talent", "refId": str(template["id"]), "reason": f"campaign {cid} 无 troop"})
            continue
        stage_key = ensure_lineup(cid, tids[-1])
        if stage_key is None:
            unresolved.append({"kind": "talent", "refId": str(template["id"]), "reason": f"campaign {cid} 无阵容"})
            continue
        stages.append(
            {
                "kind": "talent",
                "refId": str(int(template["id"])),
                "stageKey": stage_key,
                "originCampaignId": cid,
                "resolvedCampaignId": cid,
                "lineupMode": "captain",
                "maxUnits": max(1, len(lineups[stage_key])),
                "levelCapOffset": 0,
                "maxStar": 6,
                "victoryReputation": 0,
                "victoryReputationPerRank": 20,
            }
        )

    # 2) 橙将任务条件 type 3（通关进度）关卡
    conditions = {int(row["id"]): row for row in tables.get("general_quest_conditions", []) if "id" in row}
    last_resolved_by_chain: dict[int, tuple[int, int]] = {}
    for quest in sorted(tables.get("general_quests", []), key=lambda r: int(r.get("id", 0))):
        qid = int(quest["id"])
        cond = conditions.get(qid * 2)
        if cond is None or int(cond.get("condition_type", 0)) != 3:
            continue
        chain = int(quest.get("idgeneral", 0))
        cid = int(cond.get("param0", 0))
        troop_param = int(cond.get("param1", 0) or 0)
        tids = troop_keys_by_campaign.get(cid, [])
        fallback_from: int | None = None
        if tids:
            tid = troop_param if troop_param in tids else tids[-1]
        else:
            prev = last_resolved_by_chain.get(chain)
            if prev is None:
                unresolved.append({"kind": "general_quest", "refId": str(qid), "reason": f"campaign {cid} 无 troop"})
                continue
            fb_cid, tid = prev
            fallback_from = fb_cid
            cid_used = fb_cid
            stage_key = ensure_lineup(cid_used, tid)
            if stage_key is None:
                unresolved.append({"kind": "general_quest", "refId": str(qid), "reason": f"campaign {cid_used} 无阵容"})
                continue
            row = {
                "kind": "general_quest",
                "refId": str(qid),
                "stageKey": stage_key,
                "originCampaignId": int(cond.get("param0", 0)),
                "resolvedCampaignId": cid_used,
                "fallbackFrom": fallback_from,
                "lineupMode": "full",
                "maxUnits": 6,
                "levelCapOffset": 2,
                "maxStar": 4,
                "victoryReputation": 50 + qid * 10,
                "victoryReputationPerRank": 0,
            }
            stages.append(row)
            continue
        stage_key = ensure_lineup(cid, tid)
        if stage_key is None:
            unresolved.append({"kind": "general_quest", "refId": str(qid), "reason": f"campaign {cid}:{tid} 无阵容"})
            continue
        last_resolved_by_chain[chain] = (cid, tid)
        stages.append(
            {
                "kind": "general_quest",
                "refId": str(qid),
                "stageKey": stage_key,
                "originCampaignId": cid,
                "resolvedCampaignId": cid,
                "lineupMode": "full",
                "maxUnits": 6,
                "levelCapOffset": 2,
                "maxStar": 4,
                "victoryReputation": 50 + qid * 10,
                "victoryReputationPerRank": 0,
            }
        )

    # 3) 至尊任务（精彩活动·赵子龙）：第 N 阶 → 神将录第 N 支 troop
    premium_ids = sorted(
        {int(row["id"]) for row in tables.get("premium_quests", []) if "id" in row}
        | {int(row["id"]) for row in tables.get("premium_quest_news", []) if "id" in row}
    )
    premium_troops = troop_keys_by_campaign.get(PREMIUM_CAMPAIGN_ID, [])
    for index, qid in enumerate(premium_ids, start=1):
        if index > len(premium_troops):
            unresolved.append({"kind": "premium_quest", "refId": str(100000 + qid), "reason": "神将录 troop 不足"})
            continue
        tid = premium_troops[index - 1]
        stage_key = ensure_lineup(PREMIUM_CAMPAIGN_ID, tid)
        if stage_key is None:
            unresolved.append({"kind": "premium_quest", "refId": str(100000 + qid), "reason": f"campaign {PREMIUM_CAMPAIGN_ID}:{tid} 无阵容"})
            continue
        stages.append(
            {
                "kind": "premium_quest",
                "refId": str(100000 + qid),
                "stageKey": stage_key,
                "originCampaignId": PREMIUM_CAMPAIGN_ID,
                "resolvedCampaignId": PREMIUM_CAMPAIGN_ID,
                "lineupMode": "full",
                "maxUnits": 5,
                "levelCapOffset": 2,
                "maxStar": 4,
                "victoryReputation": 0,
                "victoryReputationPerRank": 0,
            }
        )

    stage_order = {"talent": 0, "general_quest": 1, "premium_quest": 2}
    stages.sort(key=lambda s: (stage_order.get(s["kind"], 9), int(s["refId"])))
    lineup_rows: list[dict[str, Any]] = []
    for stage_key in sorted(lineups.keys(), key=lambda k: tuple(int(p) for p in k.split(":" )[1:])):
        lineup_rows.extend(lineups[stage_key])

    meta = {
        "lineupStages": len(lineups),
        "lineupRows": len(lineup_rows),
        "battleStages": len(stages),
        "talentStages": sum(1 for s in stages if s["kind"] == "talent"),
        "generalQuestStages": sum(1 for s in stages if s["kind"] == "general_quest"),
        "premiumQuestStages": sum(1 for s in stages if s["kind"] == "premium_quest"),
        "fallbackHeroCount": fallback_hero_count,
        "scrimmageHeroCount": scrim_hero_count,
        "scrimmageRule": "非队长部队按被挑战阵营队长对应的神将录（campaign 318）同位置 troop 武将匹配；匹配不到才走 blue_pool 回退并计入 fallbackHeroCount",
        "unresolved": unresolved,
        "rules": {
            "slotOrder": [4, *FALLBACK_SLOTS],
            "talent": "最后一支 troop 的队长单独出战，等级上限=玩家等级+0，星级上限 6",
            "generalQuest": "最后一支 troop 全员（最多 6 人），等级上限=玩家等级+2，星级上限 4；缺失战役回退同链上一场并记录 fallbackFrom",
            "premiumQuest": "神将录（campaign 318）第 N 支 troop 全员（最多 5 人），等级上限=玩家等级+2，星级上限 4",
        },
    }
    return {"hero_stage_lineups": lineup_rows, "hero_battle_stages": stages}, meta


def _hero_name_index_buckets() -> list[tuple[str, int]]:
    return []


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
