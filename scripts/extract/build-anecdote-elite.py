#!/usr/bin/env python3
"""
Wave 6B · T6B-6 外传 / 精英战役（Ch.30）配置确定性提取脚本。

读取（只读）: js-origin/extracted/tables/device/*.json（原版表 JSON 导出）
输出:        data/tables/seed/anecdote-elite.json

覆盖内容:
- campaigns（idcampaign_type 2 = 精英外传 elite / 4 = 英雄外传 anecdote）共 427 个战役；
- 每个战役的 boss 小队（idtroop=3）阵容 → 九宫格敌方 StageEnemy；
- campaign_drops → 可真实入账的 Reward（复用 @js/shared ORIGINAL_TREASURE_REWARD_SPECS 映射）；
- anecdote_rewards 10 条首通声望奖励（days 领取窗口 + 3 段奖励）；
- heroBuy / auto 常量（原版 MainUI.cs 元宝购买英雄挑战次数、CampaignAuto 托管节奏）。

ZigZag 说明:
- 新版 js-origin 07_decode_tables.py 导出已在 extracted/tables/manifest.json 标记 `zigzagDecoded: true`，
  JSON 中 db_anecdote_reward 的 award{n}_type/award{n}_param/days、db_campaign_troop.level、
  db_campaign_troop_army.id、db_campaign_drop.param1 等 ZigZag 字段已是解码后的逻辑值；
- 旧版未解码导出（无 manifest 或标记为 false）仍按 protobuf 线格式 ZigZag 解码后再套用同一套映射；
- 奖励编号一律使用 treasure_types 的逻辑编号（如 18=声望、45=宝石碎片），与
  packages/shared/src/formulas/wp12-content.ts 的 ORIGINAL_TREASURE_REWARD_SPECS 对齐。

约束:
- 绝不修改原始表；
- 敌方 heroId 全部命中 data/tables/seed/heroes.json，ITEM 奖励 itemId 全部命中 items.json；
- 同一输入二次运行输出字节完全一致（稳定排序、无时间戳、无随机）。
"""
from __future__ import annotations

import argparse
import json
import math
import re
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[2]
SEED_DIR = REPO_ROOT / "data" / "tables" / "seed"
DEFAULT_OUT = SEED_DIR / "anecdote-elite.json"
DEFAULT_SOURCE_DIR = Path(r"E:\google\workspace\js\js-origin\extracted\tables\device")

ELITE_TYPE_ID = 2
ANECDOTE_TYPE_ID = 4
MAX_ENEMIES = 6

COLOR_TAG_RE = re.compile(r"#c=[0-9a-fA-F]{6}|#[nr]|\r|\n")

# 原版 treasure_types 逻辑编号 → 本工程 Reward 映射（与 packages/shared/src/formulas/wp12-content.ts 保持一致）。
# 仅登记外传/精英表实际出现的类型；出现未登记类型时脚本直接失败，禁止静默发空奖。
WALLET_TYPES: dict[int, str] = {
    4: "COPPER",
    5: "SPIRIT",
    7: "GOLD",
    8: "PLAYER_EXP",
    11: "STAMINA",
    66: "FRIENDSHIP",
}
CURRENCY_TYPES: dict[int, tuple[str, str]] = {
    1: ("skill", "技能"),
    6: ("practice", "战魂"),
    12: ("energy", "活力"),
    14: ("jewel", "珠宝"),
    18: ("reputation", "声望"),
    20: ("army_type", "兵种"),
    24: ("weapon_material", "武器矿石"),
    27: ("armor_material", "盔甲矿石"),
    30: ("stone", "铭石"),
    36: ("instance:artifact", "法宝"),
    45: ("gem_shard", "宝石碎片"),
    46: ("gem_essence", "宝石精华"),
    51: ("fruit4", "黑龙珠"),
    60: ("instance:rune", "符石"),
    62: ("anecdote_hero_times", "英雄挑战次数"),
    90: ("god_list_slot", "封神位"),
}
ITEM_TYPES: dict[int, tuple[str, str]] = {
    9: ("item_consumable_spirit_food", "灵兽仙果"),
    10: ("item_mat_enhance_stone", "强化石"),
    57: ("item_mat_xuantie", "玄铁"),
}
# 原表缺失 param1 时的确定性保底数量。
# 口径：js-origin/extracted/tables/device/campaign_drops.json（device 全表 2060 行）
# 按 idtreasure_type 分组后，取所有非零 param1 的全表中位数（已解码真值，缺省/0 不参与中位数）；
# 4=40000 / 6=192 / 8=50000 / 9=10 / 10=300 / 30=4000 / 46=1000 / 57=2000。
# 24/27/51 在全表没有 param1 正值，保留人工保守兜底而非凭空推算。
# ref: audit/bugs/2026-12-30-special-feat-backlog-v2-parity-closure-independent-audit.md P2-19
MISSING_AMOUNT_DEFAULT: dict[int, int] = {
    4: 40000,
    6: 192,
    8: 50000,
    9: 10,
    10: 300,
    24: 10,
    27: 10,
    30: 4000,
    46: 1000,
    51: 1,
    57: 2000,
}

# 原版小兵名称 → 真实武将（与 scripts/extract/build-wp11-pve.py ARMY_ROLE_HERO_NAMES 对齐并补充策士/骑兵系）。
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


def _zz(value: Any, default: int = 0) -> int:
    """旧版未解码导出的 protobuf ZigZag 线格式 varint → 逻辑值：x = (n >> 1) ^ -(n & 1)。"""
    if value is None:
        return default
    n = _int(value, default)
    return (n >> 1) ^ -(n & 1)


def _source_zigzag_decoded(source_dir: Path) -> bool:
    """读取 `extracted/tables/manifest.json` 判断源 JSON 是否已完成 ZigZag 解码。"""
    manifest_path = source_dir.parent / "manifest.json"
    if not manifest_path.is_file():
        return False
    try:
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return False
    return isinstance(manifest, dict) and (
        manifest.get("zigzagDecoded") is True or manifest.get("dataFormatDecoded") is True
    )


def clean_text(raw: Any, fallback: str, max_len: int = 120) -> str:
    if raw is None:
        return fallback
    text = COLOR_TAG_RE.sub("", str(raw)).strip()
    text = re.sub(r"\s+", " ", text)
    return (text or fallback)[:max_len]


def load_json(path: Path) -> list[dict[str, Any]]:
    data = json.loads(path.read_text("utf-8"))
    if not isinstance(data, list):
        raise ValueError(f"{path} 不是 JSON 数组")
    return [dict(row) for row in data if isinstance(row, dict)]


def resolve_reward(treasure_type: int, amount: int, item_ids: set[str], ctx: str) -> dict[str, Any]:
    qty = max(1, amount)
    if treasure_type in WALLET_TYPES:
        return {"type": WALLET_TYPES[treasure_type], "amount": qty}
    if treasure_type in ITEM_TYPES:
        item_id, _label = ITEM_TYPES[treasure_type]
        if item_id not in item_ids:
            raise ValueError(f"{ctx}: 道具 {item_id} 不在 items.json")
        return {"type": "ITEM", "itemId": item_id, "amount": qty}
    spec = CURRENCY_TYPES.get(treasure_type)
    if spec is not None:
        currency_id, label = spec
        return {"type": "CURRENCY", "currencyId": currency_id, "currencyLabel": label, "amount": qty}
    raise ValueError(f"{ctx}: 未登记的 treasure_type={treasure_type}，拒绝生成（避免静默发空奖）")


def merge_rewards(rewards: list[dict[str, Any]]) -> list[dict[str, Any]]:
    merged: dict[tuple[str, str, str], dict[str, Any]] = {}
    for reward in rewards:
        key = (
            str(reward.get("type")),
            str(reward.get("itemId") or reward.get("currencyId") or ""),
            str(reward.get("currencyLabel") or ""),
        )
        existing = merged.get(key)
        if existing is None:
            merged[key] = dict(reward)
        else:
            existing["amount"] = int(existing["amount"]) + int(reward["amount"])
    return list(merged.values())


def resolve_hero_id(
    raw_name: str,
    hero_by_name: dict[str, str],
    pool_ids: list[str],
    cycle_idx: int,
) -> str | None:
    cleaned = clean_text(raw_name, "")
    for prefix in ("精英", "英雄", "普通", "组队·"):
        cleaned = cleaned.replace(prefix, "")
    cleaned = re.sub(r"\d+星$", "", cleaned)
    cleaned = re.sub(r"（.*?）", "", cleaned).strip()
    if cleaned in hero_by_name:
        return hero_by_name[cleaned]
    for kw, target_name in ARMY_ROLE_HERO_NAMES:
        if kw in cleaned and target_name in hero_by_name:
            return hero_by_name[target_name]
    # 关键字族兜底：骑兵 / 弓手 / 法师 / 乐师 / 舞娘 / 医师 / 盾卫 / 枪兵
    role_families: list[tuple[tuple[str, ...], str]] = [
        (("骑",), "马超"),
        (("弓", "弩"), "夏侯渊"),
        (("法", "巫", "策士", "祭酒"), "张角"),
        (("乐",), "蔡琰"),
        (("舞", "姬"), "貂蝉"),
        (("医",), "华佗"),
        (("盾", "卫"), "典韦"),
        (("枪",), "赵云"),
        (("刀", "剑", "斧"), "许褚"),
        (("妖", "兽", "灵", "鬼", "魂", "精", "魔"), "祝融"),
        (("兵", "力士", "神兵"), "张飞"),
    ]
    for keywords, target_name in role_families:
        if any(k in cleaned for k in keywords) and target_name in hero_by_name:
            return hero_by_name[target_name]
    if not cleaned:
        return None
    # 未命名小兵：确定性轮转，保证池内武将合法。
    return pool_ids[cycle_idx % len(pool_ids)] if pool_ids else None


def derive_boss_enemies(
    campaign_id: int,
    level: int,
    boss_troop_id: int,
    armys: list[dict[str, Any]],
    hero_by_name: dict[str, str],
    pool_ids: list[str],
    dec_id: Any = None,
) -> list[dict[str, Any]]:
    dec_id = dec_id or _int
    rows = [
        row
        for row in armys
        if _int(row.get("idcampaign")) == campaign_id
        and _int(row.get("idtroop")) == boss_troop_id
        and row.get("idarmy") is not None
    ]
    if not rows:
        rows = [
            row
            for row in armys
            if _int(row.get("idcampaign")) == campaign_id and row.get("idarmy") is not None
        ]
    rows = [row for row in rows if row.get("army_name") or row.get("idname")]
    rows.sort(key=lambda r: (0 if r.get("captain") else 1, _int(r.get("location"), 99), dec_id(r.get("id"))))
    chosen = rows[:MAX_ENEMIES]

    enemies: list[dict[str, Any]] = []
    used_slots: set[int] = set()
    for idx, row in enumerate(chosen):
        is_captain = bool(row.get("captain"))
        if is_captain and 4 not in used_slots:
            slot = 4
        else:
            slot = next(s for s in [0, 1, 2, 3, 5, 6, 7, 8] if s not in used_slots)
        used_slots.add(slot)
        raw_name = str(row.get("army_name") or row.get("name") or "")
        hero_id = resolve_hero_id(raw_name, hero_by_name, pool_ids, campaign_id + idx)
        if hero_id is None:
            raise ValueError(f"战役 {campaign_id} 第 {idx} 个敌人无法解析 heroId: {raw_name!r}")
        enemies.append(
            {
                "heroId": hero_id,
                "level": max(1, level),
                "slot": slot,
                "star": 2 if is_captain else 1,
            }
        )
    return enemies


def build(source_dir: Path) -> dict[str, Any]:
    input_decoded = _source_zigzag_decoded(source_dir)

    def dec(value: Any, default: int = 0) -> int:
        """ZigZag 字段统一解码：新版已解码直接取整，旧版线格式按 ZigZag 还原。"""
        return _int(value, default) if input_decoded else _zz(value, default)

    heroes = load_json(SEED_DIR / "heroes.json")
    items = load_json(SEED_DIR / "items.json")
    hero_ids = {str(h["id"]) for h in heroes if h.get("id")}
    hero_by_name = {str(h["name"]): str(h["id"]) for h in heroes if h.get("name") and h.get("id")}
    item_ids = {str(i["id"]) for i in items if i.get("id")}
    pool_ids = sorted(h["id"] for h in heroes if h.get("id") and h["id"] != "hero_main")
    for name in GUARDIAN_CYCLE_NAMES:
        if name in hero_by_name and hero_by_name[name] not in pool_ids:
            pool_ids.append(hero_by_name[name])

    campaigns_raw = load_json(source_dir / "campaigns.json")
    campaign_types = {_int(r.get("id")): r for r in load_json(source_dir / "campaign_types.json")}
    campaign_copys = {_int(r.get("idcampaign")): r for r in load_json(source_dir / "campaign_copys.json")}
    campaign_troops = load_json(source_dir / "campaign_troops.json")
    campaign_armys = load_json(source_dir / "campaign_troop_armys.json")
    campaign_drops = load_json(source_dir / "campaign_drops.json")
    anecdote_rewards = load_json(source_dir / "anecdote_rewards.json")

    campaigns: list[dict[str, Any]] = []
    selected = [
        row
        for row in campaigns_raw
        if _int(row.get("idcampaign_type")) in (ELITE_TYPE_ID, ANECDOTE_TYPE_ID)
    ]
    selected.sort(key=lambda r: _int(r.get("id")))

    drops_by_campaign: dict[int, list[dict[str, Any]]] = {}
    for row in campaign_drops:
        drops_by_campaign.setdefault(_int(row.get("idcampaign")), []).append(row)

    troops_by_campaign: dict[int, list[dict[str, Any]]] = {}
    for row in campaign_troops:
        troops_by_campaign.setdefault(_int(row.get("idcampaign")), []).append(row)

    for row in selected:
        campaign_id = _int(row.get("id"))
        type_id = _int(row.get("idcampaign_type"))
        mode = "elite" if type_id == ELITE_TYPE_ID else "anecdote"
        type_row = campaign_types.get(type_id, {})
        name = clean_text(row.get("name"), f"{type_row.get('name') or mode}战役{campaign_id}")
        desc = clean_text(row.get("desc"), "")
        troops = troops_by_campaign.get(campaign_id, [])
        if not troops:
            raise ValueError(f"战役 {campaign_id} 缺少 campaign_troops 配置")
        boss_troop = max(troops, key=lambda t: _int(t.get("idtroop")))
        boss_troop_id = _int(boss_troop.get("idtroop"), 1)
        level = max(1, dec(boss_troop.get("level"), 1))
        enemies = derive_boss_enemies(
            campaign_id, level, boss_troop_id, campaign_armys, hero_by_name, pool_ids, dec
        )
        for enemy in enemies:
            if enemy["heroId"] not in hero_ids:
                raise ValueError(f"战役 {campaign_id} 引用了不存在的武将 {enemy['heroId']}")
        copy_row = campaign_copys.get(campaign_id, {})
        stamina_cost = max(1, _int(copy_row.get("stamina_consume"), 1))
        drop_rows = sorted(drops_by_campaign.get(campaign_id, []), key=lambda r: _int(r.get("id")))
        rewards: list[dict[str, Any]] = []
        for drop in drop_rows:
            treasure_type = _int(drop.get("idtreasure_type"))
            param1 = drop.get("param1")
            if param1 is not None:
                amount = dec(param1, 0)
            else:
                if treasure_type not in MISSING_AMOUNT_DEFAULT:
                    raise ValueError(
                        f"战役 {campaign_id} 掉落类型 {treasure_type} 缺少 param1 且未登记保底数量"
                    )
                amount = MISSING_AMOUNT_DEFAULT[treasure_type]
            rewards.append(
                resolve_reward(treasure_type, amount, item_ids, f"campaign {campaign_id} drop {drop.get('id')}")
            )
        campaigns.append(
            {
                "id": campaign_id,
                "typeId": type_id,
                "mode": mode,
                "name": name,
                "desc": desc,
                "level": level,
                "staminaCost": stamina_cost,
                "bossTroopId": boss_troop_id,
                "enemies": enemies,
                "clearRewards": merge_rewards(rewards),
            }
        )

    reward_configs: list[dict[str, Any]] = []
    for row in sorted(anecdote_rewards, key=lambda r: _int(r.get("id"))):
        reward_id = _int(row.get("id"))
        days = max(1, dec(row.get("days"), 1))
        parts: list[dict[str, Any]] = []
        for index in (1, 2, 3):
            award_type = dec(row.get(f"award{index}_type"))
            if award_type <= 0:
                continue
            raw_param = row.get(f"award{index}_param")
            amount = dec(raw_param, 1) if raw_param is not None else 1
            if amount <= 0:
                amount = 1
            parts.append(
                resolve_reward(award_type, amount, item_ids, f"anecdote_rewards {reward_id} award{index}")
            )
        reward_configs.append({"id": reward_id, "days": days, "rewards": merge_rewards(parts)})

    return {
        "version": 1,
        "meta": {
            "source": "js-origin/extracted/tables/device",
            "campaignCount": len(campaigns),
            "anecdoteCount": sum(1 for c in campaigns if c["mode"] == "anecdote"),
            "eliteCount": sum(1 for c in campaigns if c["mode"] == "elite"),
            "rewardCount": len(reward_configs),
        },
        "heroBuy": {"costGold": 10, "dailyLimit": 100, "dailyFreeTries": 10},
        "auto": {"intervalSec": 30, "finishGoldPerRound": 10},
        "campaigns": campaigns,
        "anecdoteRewards": reward_configs,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Wave 6B 外传/精英战役配置表确定性提取")
    parser.add_argument("--source-dir", default=str(DEFAULT_SOURCE_DIR), help="原版表 JSON 目录（只读）")
    parser.add_argument("--out", default=str(DEFAULT_OUT), help="输出 seed JSON 路径")
    args = parser.parse_args()

    payload = build(Path(args.source_dir))
    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(
        f"wrote {out_path}: campaigns={payload['meta']['campaignCount']} "
        f"(anecdote={payload['meta']['anecdoteCount']}, elite={payload['meta']['eliteCount']}), "
        f"rewards={payload['meta']['rewardCount']}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
