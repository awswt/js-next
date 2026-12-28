#!/usr/bin/env python3
"""Wave 6B · T6B-8 天界征战 / 无限幻境 种子导出。

从原版设备表 `heavens.json` / `heaven_campaigns.json` / `heaven_drops.json` /
`campaign_troops.json` / `campaign_troop_armys.json` / `army_names.json` 派生
确定性关卡数据，输出 `data/tables/seed/heaven-campaigns.json`。

用法:
    python scripts/extract/build-heaven-campaigns.py [--origin DIR] [--out FILE]
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[2]
SEED_DIR = REPO_ROOT / "data" / "tables" / "seed"


def _default_origin() -> Path:
    env = os.environ.get("HEAVEN_ORIGIN_DIR")
    if env:
        return Path(env)
    candidates = [
        REPO_ROOT.parent.parent / "js-origin" / "extracted" / "tables" / "device",
        REPO_ROOT.parent / "js-origin" / "extracted" / "tables" / "device",
        Path("E:/google/workspace/js/js-origin/extracted/tables/device"),
    ]
    for candidate in candidates:
        if (candidate / "heavens.json").exists():
            return candidate
    raise FileNotFoundError("未找到原版设备表目录；请通过 --origin 或 HEAVEN_ORIGIN_DIR 指定")


ARMY_ROLE_HERO_NAMES: list[tuple[str, str]] = [
    ("乾天神将", "守卫天神"),
    ("乾天守卫", "众仙"),
    ("青龙", "东海龙王"),
    ("白虎", "黄飞虎"),
    ("朱雀", "朱雀"),
    ("玄武", "乌云仙"),
    ("鸟人", "雷震子"),
    ("火灵", "哪吒"),
    ("重骑", "马超"),
    ("轻骑兵", "张辽"),
    ("长枪兵", "赵云"),
    ("影弓手", "黄忠"),
    ("圆盾兵", "廖化"),
    ("大盾兵", "典韦"),
    ("大刀兵", "关平"),
    ("刀兵", "周仓"),
    ("弓手", "夏侯渊"),
    ("医师", "华佗"),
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
        return int(value)
    except (TypeError, ValueError):
        return default


def clean_text(raw: Any) -> str:
    text = re.sub(r"#c=[0-9a-fA-F]{6}|#[nr]|\r|\n", "", str(raw or ""))
    return text.strip()


def resolve_hero_id(raw_name: str, hero_by_name: dict[str, dict[str, Any]], pool_ids: list[str], cycle_idx: int) -> str:
    cleaned = clean_text(raw_name)
    for prefix in ("精英", "英雄", "普通", "组队·"):
        cleaned = cleaned.replace(prefix, "")
    cleaned = re.sub(r"\d+星$", "", cleaned)
    cleaned = re.sub(r"（.*?）", "", cleaned).strip()
    if cleaned in hero_by_name:
        return hero_by_name[cleaned]["id"]
    for kw, target in ARMY_ROLE_HERO_NAMES:
        if kw in cleaned and target in hero_by_name:
            return hero_by_name[target]["id"]
    return pool_ids[cycle_idx % len(pool_ids)]


def load_refs() -> tuple[dict[str, dict[str, Any]], set[str], list[str], dict[int, str]]:
    heroes = json.loads((SEED_DIR / "heroes.json").read_text("utf-8"))
    items = json.loads((SEED_DIR / "items.json").read_text("utf-8"))
    hero_by_name = {h["name"]: h for h in heroes}
    item_ids = {i["id"] for i in items}
    pool_ids = sorted(h["id"] for h in heroes if h["id"] != "hero_main")
    return hero_by_name, item_ids, pool_ids, {}


def guardian_pool(hero_by_name: dict[str, dict[str, Any]], pool_ids: list[str]) -> list[str]:
    pool = [hero_by_name[n]["id"] for n in GUARDIAN_CYCLE_NAMES if n in hero_by_name]
    for hid in pool_ids:
        if len(pool) >= 12:
            break
        if hid not in pool:
            pool.append(hid)
    return pool


def build_enemies(
    origin: Path,
    hero_by_name: dict[str, dict[str, Any]],
    pool_ids: list[str],
    guardians: list[str],
    campaign_id: int,
    layer: int,
    count: int,
    enemy_level: int,
    troops_by_campaign: dict[int, list[dict[str, Any]]],
    army_rows: dict[int, list[dict[str, Any]]],
    army_names: dict[int, str],
) -> list[dict[str, Any]]:
    troop_keys = sorted(_int(t.get("idtroop")) for t in troops_by_campaign.get(campaign_id, []))
    troop_key = troop_keys[(layer - 1) % len(troop_keys)] if troop_keys else layer
    rows = [r for r in army_rows.get(campaign_id, []) if _int(r.get("idtroop")) == troop_key]
    named = [r for r in rows if r.get("idname") and r.get("idarmy") is not None]
    if not named:
        named = [r for r in rows if r.get("idarmy") is not None]
    named.sort(key=lambda r: (0 if r.get("captain") else 1, _int(r.get("location"), 99), _int(r.get("id"))))

    enemies: list[dict[str, Any]] = []
    used_slots: set[int] = set()
    used_heroes: set[str] = set()

    def unique_hero(candidate: str, idx: int) -> str:
        if candidate not in used_heroes:
            return candidate
        for offset in range(1, len(guardians) + 1):
            alt = guardians[(layer + idx + offset) % len(guardians)]
            if alt not in used_heroes:
                return alt
        return candidate

    for idx, row in enumerate(named[:count]):
        is_captain = bool(row.get("captain"))
        if is_captain and 4 not in used_slots:
            slot = 4
        else:
            slot = next(s for s in [0, 1, 2, 3, 5, 6, 7, 8] if s not in used_slots)
        used_slots.add(slot)
        name = str(row.get("army_name") or army_names.get(_int(row.get("idname")), ""))
        if is_captain and not clean_text(name):
            hero_id = guardians[(layer + idx) % len(guardians)]
        else:
            hero_id = resolve_hero_id(name, hero_by_name, pool_ids, layer * 3 + idx)
        hero_id = unique_hero(hero_id, idx)
        used_heroes.add(hero_id)
        enemies.append({"heroId": hero_id, "level": enemy_level, "slot": slot, "star": 2 if is_captain else 1})

    fill = 0
    while len(enemies) < count:
        slot = next(s for s in [4, 0, 1, 2, 3, 5, 6, 7, 8] if s not in used_slots)
        used_slots.add(slot)
        hero_id = unique_hero(guardians[(layer + fill) % len(guardians)], len(enemies))
        used_heroes.add(hero_id)
        enemies.append({"heroId": hero_id, "level": enemy_level, "slot": slot, "star": 1})
        fill += 1
    return enemies


def heaven1_rewards(layer: int, item_ids: set[str]) -> list[dict[str, Any]]:
    rewards: list[dict[str, Any]] = [
        {"type": "COPPER", "amount": 4000 + 2000 * layer},
        {"type": "SPIRIT", "amount": 60 + 20 * layer},
    ]
    if "item_mat_enhance_stone" in item_ids:
        rewards.append({"type": "ITEM", "itemId": "item_mat_enhance_stone", "amount": 1 + (layer % 3)})
    equipment_cycle = ["item_orig_main_18", "item_orig_acc_11", "item_orig_main_24", "item_orig_acc_31"]
    equipment_id = equipment_cycle[(layer - 1) % len(equipment_cycle)]
    if equipment_id in item_ids:
        rewards.append({"type": "ITEM", "itemId": equipment_id, "amount": 1})
    return rewards


def heaven2_rewards(layer: int) -> list[dict[str, Any]]:
    return [
        {"type": "COPPER", "amount": 3000 + 3000 * layer},
        {"type": "SPIRIT", "amount": 80 + 60 * layer},
        {"type": "HERO_EXP", "amount": 300 + 200 * layer},
    ]


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--origin", default=None)
    parser.add_argument("--out", default=str(SEED_DIR / "heaven-campaigns.json"))
    args = parser.parse_args()

    origin = Path(args.origin) if args.origin else _default_origin()
    heavens = json.loads((origin / "heavens.json").read_text("utf-8"))
    heaven_campaigns = json.loads((origin / "heaven_campaigns.json").read_text("utf-8"))
    heaven_drops = json.loads((origin / "heaven_drops.json").read_text("utf-8"))
    troops = json.loads((origin / "campaign_troops.json").read_text("utf-8"))
    army_rows_raw = json.loads((origin / "campaign_troop_armys.json").read_text("utf-8"))
    army_names_raw = json.loads((origin / "army_names.json").read_text("utf-8"))

    hero_by_name, item_ids, pool_ids, _ = load_refs()
    guardians = guardian_pool(hero_by_name, pool_ids)
    army_names = {_int(n.get("id")): clean_text(n.get("text_chs")) for n in army_names_raw}
    troops_by_campaign: dict[int, list[dict[str, Any]]] = {}
    for t in troops:
        troops_by_campaign.setdefault(_int(t.get("idcampaign")), []).append(t)
    army_rows: dict[int, list[dict[str, Any]]] = {}
    for r in army_rows_raw:
        army_rows.setdefault(_int(r.get("idcampaign")), []).append(r)

    gold_reset_cost = {1: 50, 2: 20}
    out_heavens: list[dict[str, Any]] = []
    for heaven in sorted(heavens, key=lambda h: _int(h.get("id"))):
        heaven_id = _int(heaven.get("id"))
        rows = sorted(
            [c for c in heaven_campaigns if _int(c.get("idheaven")) == heaven_id],
            key=lambda c: _int(c.get("level")),
        )
        layers: list[dict[str, Any]] = []
        for row in rows:
            level = _int(row.get("level"))
            campaign_id = _int(row.get("idcampaign"))
            if heaven_id == 2:
                enemy_level = 10 + (level - 1) * 3
                count = 3
                rewards = heaven2_rewards(level)
            else:
                enemy_level = 22 + (level - 1) * 3
                count = min(5, 3 + (level - 1) // 3)
                rewards = heaven1_rewards(level, item_ids)
            enemies = build_enemies(
                origin,
                hero_by_name,
                pool_ids,
                guardians,
                campaign_id,
                level,
                count,
                enemy_level,
                troops_by_campaign,
                army_rows,
                army_names,
            )
            layers.append(
                {
                    "level": level,
                    "campaignId": campaign_id,
                    "name": f"{clean_text(heaven.get('name'))}·第{level}层",
                    "recommendedLevel": enemy_level,
                    "enemies": enemies,
                    "rewards": rewards,
                }
            )
        out_heavens.append(
            {
                "id": heaven_id,
                "name": clean_text(heaven.get("name")),
                "unlockLevel": max(1, _int(heaven.get("unlock_level"))),
                "campaignCount": _int(heaven.get("campaign_count")) or len(layers),
                "goldResetCost": gold_reset_cost.get(heaven_id, 50),
                "layers": layers,
            }
        )

    # 校验掉落来源：每个 heaven 至少有 heaven_drops 记录（仅作一致性断言，避免静默丢失）。
    drop_heavens = {_int(d.get("idheaven")) for d in heaven_drops}
    for heaven in out_heavens:
        if heaven["id"] not in drop_heavens:
            raise ValueError(f"heaven_drops 缺少 heaven {heaven['id']}")

    payload = {"version": 1, "source": "heavens+heaven_campaigns+heaven_drops+campaign_troops", "heavens": out_heavens}
    out_path = Path(args.out)
    out_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"wrote {out_path} heavens={len(out_heavens)} layers={sum(len(h['layers']) for h in out_heavens)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
