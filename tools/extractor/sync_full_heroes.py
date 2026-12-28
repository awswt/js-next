"""
将 raw_assets/_decoded_tables.pkl 中的全量有效原版武将与技能同步到 data/tables/seed/，
并生成前端只读视觉目录 apps/client/src/assets/full-hero-catalog.generated.json。

约束：
- 保留 seed/heroes.json 中现有武将（hero_main 与已去重后的原版 hero_gen_<gid>）与 seed/skills.json 中的原有技能；
- 剔除 old* 废弃数据与测试/系统占位行；同名去重映射见 data/tables/seed/hero-dedupe-map.json：
  被移除的 15 行原版占位/同品质脏数据不再补回，跨品质同名武将（如低阶战役版与高阶可收集版）保留；
- 所有输出严格符合 packages/shared/src/schemas/tables.schema.ts 的 Zod 约束。
"""

from __future__ import annotations

import json
import pickle
import re
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
# 兼容主仓与 worktree：原版解码表位于工作区上层 raw_assets/，不在单个 worktree 内。
PKL_CANDIDATES = (
    ROOT.parent / "raw_assets" / "_decoded_tables.pkl",
    ROOT.parent.parent / "raw_assets" / "_decoded_tables.pkl",
)
PKL_PATH = next((path for path in PKL_CANDIDATES if path.exists()), PKL_CANDIDATES[0])
SEED_DIR = ROOT / "data" / "tables" / "seed"
CLIENT_GEN_PATH = ROOT / "apps" / "client" / "src" / "assets" / "full-hero-catalog.generated.json"
DEDUPE_MAP_PATH = SEED_DIR / "hero-dedupe-map.json"

COLOR_TAG_RE = re.compile(r"#c=[0-9a-fA-F]{6}|#n|#r|\r|\n")

SHU_KEYWORDS = (
    "刘备", "关羽", "张飞", "赵云", "马超", "黄忠", "诸葛", "庞统", "姜维", "魏延",
    "法正", "徐庶", "黄月英", "关平", "关兴", "张苞", "关银屏", "马岱", "严颜", "孟获", "祝融", "刘禅",
)
WEI_KEYWORDS = (
    "曹操", "曹丕", "曹植", "曹仁", "曹洪", "曹彰", "夏侯", "张辽", "典韦", "许褚",
    "司马", "郭嘉", "荀彧", "荀攸", "贾诩", "徐晃", "张郃", "于禁", "乐进", "甄姬", "庞德", "蔡文姬",
)
WU_KEYWORDS = (
    "孙权", "孙策", "孙坚", "孙尚香", "周瑜", "陆逊", "吕蒙", "鲁肃", "太史慈", "甘宁",
    "黄盖", "程普", "凌统", "周泰", "大乔", "小乔", "步练师", "丁奉", "徐盛",
)
SHEN_KEYWORDS = (
    "哪吒", "杨戬", "姜子牙", "雷震子", "闻仲", "云霄", "琼霄", "碧霄", "赵公明", "申公豹",
    "女娲", "伏羲", "神农", "轩辕", "蚩尤", "后羿", "嫦娥", "精卫", "刑天", "共工", "祝融",
    "悟空", "孙悟空", "白骨", "二郎", "太乙", "元始", "通天", "燃灯", "孔宣", "金吒", "木吒",
    "妲己", "纣王", "姬发", "姬昌", "黄飞虎", "土行孙", "邓婵玉", "魔礼", "殷郊", "殷洪",
    "玉帝", "王母", "观音", "如来", "青龙", "白虎", "朱雀", "玄武", "麒麟", "凤凰", "鲲鹏",
    "神·", "魔·", "仙·", "圣·", "天帝", "星君", "仙子", "龙王", "判官", "阎罗",
)


def clean_text(raw: Any, fallback: str, max_len: int) -> str:
    if raw is None:
        return fallback
    text = COLOR_TAG_RE.sub("", str(raw)).strip()
    text = re.sub(r"\s+", " ", text)
    if not text:
        return fallback
    return text[:max_len]


def infer_faction(name: str, color: int) -> str:
    for kw in SHU_KEYWORDS:
        if kw in name:
            return "SHU"
    for kw in WEI_KEYWORDS:
        if kw in name:
            return "WEI"
    for kw in WU_KEYWORDS:
        if kw in name:
            return "WU"
    for kw in SHEN_KEYWORDS:
        if kw in name:
            return "SHEN"
    if color >= 6:
        return "SHEN"
    return "QUN"


def map_quality(color: int) -> str:
    if color >= 6:
        return "GOD"
    if color == 5:
        return "RED"
    if color == 4:
        return "GOLD"
    if color == 3:
        return "PURPLE"
    return "BLUE"


def map_hero_class(battle_type: int, type_attack: int, title: str, desc: str) -> str:
    text = f"{title} {desc}"
    if any(k in text for k in ("治疗", "辅助", "回血", "复活", "鼓舞", "舞姬", "医")):
        return "SUPPORT"
    if any(k in text for k in ("护卫", "肉盾", "格挡", "护盾", "坦克", "防御", "铁壁")):
        return "GUARDIAN"
    if any(k in text for k in ("弓", "射", "箭", "狙击", "连射", "远程")):
        return "ARCHER"
    if any(k in text for k in ("法术", "谋士", "术士", "仙法", "雷法", "火攻", "阵法")):
        return "STRATEGIST"
    if battle_type in (2, 6):
        return "GUARDIAN"
    if battle_type in (3, 7):
        return "ARCHER"
    if battle_type in (4, 8) or type_attack == 2:
        return "STRATEGIST"
    if battle_type == 9:
        return "SUPPORT"
    return "WARRIOR"


def map_skill_range(raw_range: int, raw_area: int, damage_type: str, text: str) -> str:
    if damage_type == "HEAL":
        return "HEAL_ALLY"
    if any(k in text for k in ("全体", "全军", "全敌", "所有敌")):
        return "ALL"
    if any(k in text for k in ("一排", "横排", "前排")):
        return "RANK"
    if any(k in text for k in ("一列", "纵列", "贯穿")):
        return "LANE"
    if any(k in text for k in ("后排", "偷袭")):
        return "SINGLE_BACK"
    if raw_area >= 4:
        return "ALL"
    if raw_area == 3:
        return "RANK"
    if raw_area == 2:
        return "LANE"
    if raw_range == 2:
        return "SINGLE_BACK"
    return "SINGLE_FRONT"


def main() -> None:
    with PKL_PATH.open("rb") as fh:
        decoded: dict[str, list[dict[str, Any]]] = pickle.load(fh)

    seed_heroes: list[dict[str, Any]] = json.loads((SEED_DIR / "heroes.json").read_text(encoding="utf-8"))
    seed_skills: list[dict[str, Any]] = json.loads((SEED_DIR / "skills.json").read_text(encoding="utf-8"))

    existing_hero_ids = {h["id"] for h in seed_heroes}
    existing_hero_names = {h["name"] for h in seed_heroes}
    existing_skill_ids = {s["id"] for s in seed_skills}
    dedupe_map = json.loads(DEDUPE_MAP_PATH.read_text(encoding="utf-8"))
    removed_hero_ids = {entry["oldId"] for entry in dedupe_map["entries"]}
    removed_gids = {
        int(entry["oldGid"]) for entry in dedupe_map["entries"] if isinstance(entry.get("oldGid"), int)
    }

    raw_skills_by_id: dict[int, dict[str, Any]] = {}
    for sk in decoded.get("skills", []):
        sid = sk.get("id")
        if isinstance(sid, int):
            raw_skills_by_id[sid] = sk

    new_skills: list[dict[str, Any]] = []
    new_heroes: list[dict[str, Any]] = []

    def ensure_skill(skill_id: str, row: dict[str, Any]) -> None:
        if skill_id in existing_skill_ids:
            return
        existing_skill_ids.add(skill_id)
        new_skills.append(row)

    # 通用职业普攻兜底池（确保所有原版武将都有稳定普攻 + 专属绝技）
    default_normals = {
        "WARRIOR": ("skill_gen_normal_warrior", "破阵斩", "PHYSICAL", "SINGLE_FRONT"),
        "GUARDIAN": ("skill_gen_normal_guardian", "玄盾猛击", "PHYSICAL", "SINGLE_FRONT"),
        "STRATEGIST": ("skill_gen_normal_strategist", "灵符法诀", "MAGICAL", "SINGLE_FRONT"),
        "ARCHER": ("skill_gen_normal_archer", "穿云劲矢", "PHYSICAL", "SINGLE_BACK"),
        "SUPPORT": ("skill_gen_normal_support", "清辉灵拂", "MAGICAL", "SINGLE_FRONT"),
    }
    for cls, (sid, sname, dtype, srange) in default_normals.items():
        ensure_skill(
            sid,
            {
                "id": sid,
                "name": sname,
                "type": "NORMAL",
                "range": srange,
                "damageType": dtype,
                "multiplier": 1.0,
                "rageCost": 0,
                "rageGainOnHit": 50,
                "effects": [],
                "description": f"{cls}标准普攻招式，打击目标并积攒 50 点怒气。",
            },
        )

    quality_scale = {
        "BLUE": (920, 108, 52, 92, 68, 7.5, 3.6, 0.7),
        "PURPLE": (1060, 124, 60, 98, 76, 8.8, 4.2, 0.8),
        "GOLD": (1220, 142, 68, 105, 86, 10.2, 4.8, 0.9),
        "RED": (1380, 162, 76, 112, 96, 11.6, 5.4, 1.0),
        "GOD": (1560, 184, 84, 118, 108, 13.0, 6.0, 1.1),
    }

    for g in decoded.get("general_templates", []):
        gid = g.get("id")
        if not isinstance(gid, int) or gid <= 0:
            continue
        raw_name = clean_text(g.get("name"), "", 24)
        if not raw_name:
            continue
        lower_name = raw_name.lower()
        if (
            lower_name.startswith("old")
            or "测试" in raw_name
            or "test" in lower_name
            or raw_name in ("主角", "系统", "空白", "无")
        ):
            continue

        hero_id = f"hero_gen_{gid}"
        if hero_id in existing_hero_ids:
            continue
        if hero_id in removed_hero_ids:
            continue

        color = int(g.get("color") or 2)
        quality = map_quality(color)
        faction = infer_faction(raw_name, color)
        raw_title = clean_text(g.get("type_def"), "", 28)
        raw_bio = clean_text(g.get("biography"), "", 180)
        hero_class = map_hero_class(
            int(g.get("battle_type") or 1),
            int(g.get("type_attack") or 1),
            raw_title,
            raw_bio,
        )

        title = raw_title or {
            "WARRIOR": "无双猛将",
            "GUARDIAN": "玄甲铁卫",
            "STRATEGIST": "奇门谋圣",
            "ARCHER": "穿云神射",
            "SUPPORT": "妙手灵师",
        }[hero_class]
        bio = raw_bio or f"{raw_name}，{title}。应星穹召唤降临浮空仙城，可历经升阶与封神突破觉醒终极神格。"

        base_hp, base_atk, base_def, base_spd, g_hp, g_atk, g_def, g_spd = quality_scale[quality]
        # 按职业微调基础攻防血速，保留角色特色差异
        if hero_class == "GUARDIAN":
            base_hp = int(base_hp * 1.28)
            base_def = int(base_def * 1.32)
            base_atk = int(base_atk * 0.82)
            base_spd = int(base_spd * 0.88)
        elif hero_class == "STRATEGIST":
            base_hp = int(base_hp * 0.88)
            base_atk = int(base_atk * 1.16)
            base_def = int(base_def * 0.85)
        elif hero_class == "ARCHER":
            base_hp = int(base_hp * 0.9)
            base_atk = int(base_atk * 1.12)
            base_spd = int(base_spd * 1.08)
        elif hero_class == "SUPPORT":
            base_hp = int(base_hp * 0.94)
            base_atk = int(base_atk * 0.96)
            base_spd = int(base_spd * 1.04)

        # 用原版三维属性给出确定性微调（±10%）
        str_val = int(g.get("strength") or 100)
        lead_val = int(g.get("leadership") or 100)
        pow_val = int(g.get("power") or 100)
        base_hp = max(400, int(base_hp * (0.94 + (lead_val % 25) * 0.005)))
        base_atk = max(50, int(base_atk * (0.94 + (str_val % 25) * 0.005)))
        base_def = max(30, int(base_def * (0.94 + (pow_val % 25) * 0.005)))

        normal_skill_id = default_normals[hero_class][0]
        raw_sk_num = g.get("first_skill1") or g.get("skill1")
        raw_sk = raw_skills_by_id.get(int(raw_sk_num)) if isinstance(raw_sk_num, int) else None
        ult_id = f"skill_gen_ult_{gid}"
        if raw_sk:
            ult_name = clean_text(raw_sk.get("name"), f"{raw_name}·无双技", 24)
            ult_desc = clean_text(raw_sk.get("desc"), f"{raw_name}催动无双灵力重创敌军。", 180)
            raw_dtype = int(raw_sk.get("damage_type") or 2)
            dtype = "HEAL" if (raw_dtype == 8 or hero_class == "SUPPORT") else ("MAGICAL" if (raw_dtype == 4 or hero_class == "STRATEGIST") else "PHYSICAL")
            srange = map_skill_range(
                int(raw_sk.get("target_select") or 1),
                int(raw_sk.get("attack_area_type") or 1),
                dtype,
                f"{ult_name} {ult_desc}",
            )
            mult = 1.45 if srange == "ALL" else (1.72 if srange in ("RANK", "LANE") else 2.15)
            if dtype == "HEAL":
                mult = 1.35
        else:
            ult_name = f"{raw_name}·无双破阵"
            ult_desc = f"{raw_name}凝聚灵脉神力，施展专属奥义重创敌阵。"
            dtype = "HEAL" if hero_class == "SUPPORT" else ("MAGICAL" if hero_class == "STRATEGIST" else "PHYSICAL")
            srange = "HEAL_ALLY" if dtype == "HEAL" else ("ALL" if hero_class == "STRATEGIST" else ("RANK" if hero_class == "WARRIOR" else "SINGLE_BACK"))
            mult = 1.45 if srange == "ALL" else 1.85

        effects: list[dict[str, Any]] = []
        if hero_class == "GUARDIAN":
            effects.append({"buffType": "SHIELD", "target": "SELF", "chance": 1.0, "duration": 2, "value": 0.25})
        elif hero_class == "SUPPORT":
            effects.append({"buffType": "ATK_UP", "target": "ALLY", "chance": 1.0, "duration": 2, "value": 0.15})
        elif "雷" in ult_name or "晕" in ult_desc:
            effects.append({"buffType": "STUN", "target": "ENEMY", "chance": 0.3, "duration": 1, "value": 0})
        elif "火" in ult_name or "炎" in ult_name or "灼" in ult_desc:
            effects.append({"buffType": "POISON", "target": "ENEMY", "chance": 0.65, "duration": 2, "value": 0.2})

        ensure_skill(
            ult_id,
            {
                "id": ult_id,
                "name": ult_name,
                "type": "ULTIMATE",
                "range": srange,
                "damageType": dtype,
                "multiplier": mult,
                "rageCost": 100,
                "rageGainOnHit": 0,
                "effects": effects,
                "description": ult_desc,
            },
        )

        hero_row = {
            "id": hero_id,
            "name": raw_name,
            "title": title,
            "faction": faction,
            "heroClass": hero_class,
            "quality": quality,
            "isMainHero": False,
            "base": {
                "hp": base_hp,
                "atk": base_atk,
                "def": base_def,
                "speed": base_spd,
                "critRate": 0.16 if hero_class == "ARCHER" else (0.12 if quality in ("RED", "GOD") else 0.08),
                "critDamage": 1.65 if hero_class == "ARCHER" else 1.55,
                "dodgeRate": 0.08 if hero_class == "ARCHER" else 0.05,
                "blockRate": 0.14 if hero_class == "GUARDIAN" else 0.04,
            },
            "growth": {
                "hp": g_hp,
                "atk": g_atk,
                "def": g_def,
                "speed": g_spd,
            },
            "skillIds": [normal_skill_id, ult_id],
            "avatar": f"avatar_gen_{gid}",
            "model": f"model_gen_{gid}",
            "description": bio,
        }

        existing_hero_ids.add(hero_id)
        existing_hero_names.add(raw_name)
        new_heroes.append(hero_row)

    merged_heroes = seed_heroes + new_heroes
    merged_skills = seed_skills + new_skills

    (SEED_DIR / "heroes.json").write_text(
        json.dumps(merged_heroes, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    (SEED_DIR / "skills.json").write_text(
        json.dumps(merged_skills, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )

    # 更新将谱收集里程碑：适配全量 300+ 名武将阶梯加成
    game_cfg_path = SEED_DIR / "game-config.json"
    game_cfg = json.loads(game_cfg_path.read_text(encoding="utf-8"))
    game_cfg[0]["growth"]["codex"]["tiers"] = [
        {"ownedCount": 5, "atkPct": 1, "hpPct": 1, "defPct": 1},
        {"ownedCount": 12, "atkPct": 2.5, "hpPct": 2.5, "defPct": 2.5},
        {"ownedCount": 30, "atkPct": 5, "hpPct": 5, "defPct": 5},
        {"ownedCount": 60, "atkPct": 8, "hpPct": 8, "defPct": 8},
        {"ownedCount": 120, "atkPct": 12, "hpPct": 12, "defPct": 12},
        {"ownedCount": 200, "atkPct": 18, "hpPct": 18, "defPct": 18},
        {"ownedCount": 300, "atkPct": 25, "hpPct": 25, "defPct": 25},
    ]
    game_cfg_path.write_text(
        json.dumps(game_cfg, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )

    # 生成前端只读全量武将目录（供养成、将谱、3D 战斗与全武将 VFX 派生）
    skills_by_id = {s["id"]: s for s in merged_skills}
    client_catalog = []
    for h in merged_heroes:
        sk_list = []
        for sid in h["skillIds"]:
            sk = skills_by_id.get(sid)
            if not sk:
                continue
            sk_list.append(
                {
                    "id": sk["id"],
                    "name": sk["name"],
                    "kind": "普攻" if sk["type"] == "NORMAL" else ("绝技" if sk["type"] == "ULTIMATE" else "天赋"),
                    "summary": sk["description"],
                }
            )
        client_catalog.append(
            {
                "templateId": h["id"],
                "name": h["name"],
                "title": h["title"],
                "faction": h["faction"],
                "heroClass": h["heroClass"],
                "quality": h["quality"],
                "bio": h["description"],
                "baseStats": h["base"],
                "skills": sk_list,
            }
        )

    CLIENT_GEN_PATH.write_text(
        json.dumps(client_catalog, ensure_ascii=False, separators=(",", ":")) + "\n",
        encoding="utf-8",
    )

    print(f"Synced heroes: {len(merged_heroes)} (added {len(new_heroes)})")
    print(f"Synced skills: {len(merged_skills)} (added {len(new_skills)})")
    print(f"Client catalog: {CLIENT_GEN_PATH} ({CLIENT_GEN_PATH.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main()
