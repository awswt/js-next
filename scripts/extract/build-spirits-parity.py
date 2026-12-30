#!/usr/bin/env python3
"""
Phase 9.5 WP3 — 从原版已解码 device JSON（`js-origin/extracted/tables/device`，只读）幂等生成灵兽全量配置：
  data/tables/seed/spirits-parity.json

覆盖原版灵兽 25 张相关表：
  spirit_beasts / spirits / exp_require_spirits / spirit_trainings / spirit_beast_awards
  spirit_skills / spirit_skill_types / spirit_skill_energy_templates
  campaign_spirit_beasts / skytower_spirit_beasts / earthpavilion_spirit_beasts
  spirit_fruit_types / spirit_fruit_skills / spirit_fruit_specs / spirit_fruit_transforms
  spirit_spec_types / spirit_specs / spirit_spec_exps
  spirit_ascend_campaigns / spirit_ascend_salarys / spirit_ascend_salary_costs
  spirit_ascend_stamina_costs / spirit_skill_upgrade_chances / spirit_skill_upgrade_treasures
  spirit_exchanges

约定：
- 不修改 `js-origin/extracted/tables/device`、`data/tables/extracted/`；
- 输出完全确定（无时间戳），二次运行 diff = 0；
- 365 个灵兽技能保留原版 idskill / skill_type / quality / cost 等全部字段，
  并附带由 `skills` 表行归一化出的确定性战斗描述（target / damageKind / buff 等）。
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from lib.origin_tables import (  # noqa: E402
    SOURCE_LABEL,
    load_table,
    resolve_origin_dir,
    source_sha256,
)

SEED_DIR = ROOT / "data" / "tables" / "seed"
OUT_PATH = SEED_DIR / "spirits-parity.json"

SPIRIT_TABLES: tuple[str, ...] = (
    "spirit_beasts",
    "spirits",
    "exp_require_spirits",
    "spirit_trainings",
    "spirit_beast_awards",
    "spirit_skills",
    "spirit_skill_types",
    "spirit_skill_energy_templates",
    "campaign_spirit_beasts",
    "skytower_spirit_beasts",
    "earthpavilion_spirit_beasts",
    "spirit_fruit_types",
    "spirit_fruit_skills",
    "spirit_fruit_specs",
    "spirit_fruit_transforms",
    "spirit_spec_types",
    "spirit_specs",
    "spirit_spec_exps",
    "spirit_ascend_campaigns",
    "spirit_ascend_salarys",
    "spirit_ascend_salary_costs",
    "spirit_ascend_stamina_costs",
    "spirit_skill_upgrade_chances",
    "spirit_skill_upgrade_treasures",
    "spirit_exchanges",
    "skills",
)


def pick(row, keys):
    return {key: row[key] for key in keys if key in row}


def int_or(value, fallback=0):
    try:
        return int(value)
    except (TypeError, ValueError):
        return fallback


def float_or(value, fallback=0.0):
    try:
        return float(value)
    except (TypeError, ValueError):
        return fallback


def bool_or(value, fallback=False):
    return bool(value) if value is not None else fallback


def normalize_skill(spirit_skill, raw_skill, type_name):
    """把 spirit_skills + skills 行归并为引擎可执行的确定性灵兽技能描述。"""
    st = int_or(spirit_skill.get("skill_type"), 1)
    # js-origin/extracted/tables/device 已按 proto 解码为逻辑真值（_skill.cs:22-76 枚举原值）：
    # DAMAGE_TYPE PHYSICAL=1, SPELL=2, FIXED=3, RECOVERY=4, INSPIRE=5, STATE=6, SHIELD=7, REVIVE=8
    damage_type = int_or(raw_skill.get("damage_type"), 0)
    # TARGET_SELECT NORMAL=1, SNEAK=2, SELF=3, FRIEND_RANDOM=4, ENEMY_RANDOM=5, FRIEND_LOWEST_HP=6,
    # ENEMY_LOWEST_HP=7, ENEMY_HIGHEST_RAGE=8, CHASE=9, ENRAGE_UNIT=10, FRONT=11, ENEMY_HIGHEST_HP=12,
    # ENEMY_NEXT_ACTION=13, FRIEND_NEXT_ACTION=14, FRIEND_MAINCHAR=15, ENEMY_MAINCHAR=16,
    # FRIEND_FRONT=17, FRIEND_RANDOM_DEAD=18, ENEMY_MARKED=19
    target_select = int_or(raw_skill.get("target_select"), 1)
    # ATTACK_AREA_TYPE NONE=1, ROW=2, COLUMN=3, BLOCK=4, CROSS=5, X=6, V=7, U=8, T=9, ALL=10,
    # RANDOM=11, RANDOM_LASTME=12, BARRIER=13, TRICOLUMN=14
    area_type = int_or(raw_skill.get("attack_area_type"), 1)

    # 目标范围：按原版 target_select 语义 + attack_area_type 展开；灵兽本体不进入九宫格，
    # 自身/友方类技能统一落到友军，敌方类技能按区域是否 ALL 归并为全体或单体。
    if target_select == 3:
        target = "ALL_ALLY" if area_type == 10 else "SELF"
    elif target_select in (4, 6, 14, 18):
        target = "ALL_ALLY" if area_type == 10 else "SINGLE_ALLY"
    elif target_select == 15:
        target = "SELF"
    elif target_select == 17:
        target = "ALL_ALLY"
    elif target_select == 11:
        target = "FRONT_ROW_ENEMY"
    else:
        target = "ALL_ENEMY" if area_type == 10 else "SINGLE_ENEMY"

    # 伤害/治疗类别
    if damage_type == 1:
        damage_kind = "PHYSICAL"
    elif damage_type == 2:
        damage_kind = "MAGICAL"
    elif damage_type == 3:
        damage_kind = "FIXED"
    elif damage_type == 4:
        damage_kind = "HEAL"
    elif damage_type == 8:
        damage_kind = "HEAL"
    else:
        damage_kind = "NONE"

    flat = float_or(raw_skill.get("damage_addition"), 0.0)
    per_level = float_or(raw_skill.get("damage_level_addition"), 0.0)
    attack_ratio = float_or(raw_skill.get("damage_modify"), 0.0)
    if damage_kind in ("PHYSICAL", "MAGICAL") and attack_ratio <= 0:
        attack_ratio = 0.2
    if flat <= 0 and per_level <= 0 and damage_kind in ("FIXED", "PHYSICAL", "MAGICAL", "HEAL"):
        flat = 800.0
        per_level = 10.0

    duration = max(1, int_or(raw_skill.get("buffer_duration"), 2))
    if duration > 4:
        duration = 4

    buff_type = None
    buff_value = None
    buff_chance = None
    rage_delta = None

    # 原版 spirit_skill_types(1..43) → 引擎 Buff 枚举映射
    buff_map = {
        5: ("SILENCE", 0.0, 2),          # 封技
        6: ("DEF_DOWN", 0.30, duration),  # 碎甲伤害
        7: ("ATK_DOWN", 0.20, duration),  # 破法伤害
        8: ("RAGE_DOWN", 30.0, 0),        # 扣怒伤害
        19: ("ATK_UP", 0.30, 2),          # 振奋
        22: ("CRIT_UP", 0.25, duration),  # 加暴击
        23: ("DEF_UP", 0.15, duration),   # 加免爆
        24: ("ATK_UP", 0.25, duration),   # 加攻击
        25: ("DEF_UP", 0.25, duration),   # 加免伤
        26: ("SHIELD", 0.18, duration),   # 加血物盾
        27: ("SHIELD", 0.18, duration),   # 加血法盾
        28: ("DEF_UP", 0.15, duration),   # 物理反弹
        29: ("DEF_UP", 0.15, duration),   # 法术反弹
        30: ("ATK_UP", 0.35, duration),   # 新背水
        31: ("HEAL_OVER_TIME", 0.12, 2),  # 新吸血
        32: ("DEF_UP", 0.10, duration),   # 新净化
        33: ("DEF_DOWN", 0.20, duration), # 新驱散
        34: ("DEF_DOWN", 0.30, duration), # 破甲
        35: ("ATK_DOWN", 0.20, duration), # 破法
        38: ("ATK_DOWN", 0.20, duration), # 减伤
        39: ("POISON", 0.30, 2),          # 毒攻击
        40: ("ATK_DOWN", 0.25, duration), # 虚弱
        41: ("STUN", 0.0, 1),             # 束缚
        42: ("DEF_DOWN", 0.20, duration), # 易伤
        43: ("DEF_UP", 0.15, 2),          # 安魂
    }

    if st == 20:  # 鼓舞：直接回怒
        rage_delta = 20
    elif st in (9, 10, 11, 16, 17, 18, 21):
        if st == 18:  # 再动
            rage_delta = 50
    elif st in buff_map:
        btype, bval, bdur = buff_map[st]
        buff_type = btype
        buff_value = bval
        duration = bdur
        # 控制/减益按原版命中率折算（0.2~1.0）；对己方增益默认必中
        hit = float_or(raw_skill.get("buffer_hitrate"), 1.0)
        if target in ("ALL_ENEMY", "FRONT_ROW_ENEMY", "SINGLE_ENEMY") and 0 < hit <= 1:
            buff_chance = round(hit, 4)
        else:
            buff_chance = 1.0

    item = {
        "id": int_or(spirit_skill.get("id")),
        "skillId": int_or(spirit_skill.get("idskill")),
        "name": str(raw_skill.get("name", f"灵兽技能{spirit_skill.get('id')}")),
        "description": str(raw_skill.get("desc_detail") or raw_skill.get("desc_common") or ""),
        "skillType": st,
        "skillTypeName": str(type_name),
        "comprehendLevel": int_or(spirit_skill.get("comprehend_level"), 1),
        "nextId": int_or(spirit_skill["next_id"]) if "next_id" in spirit_skill else None,
        "quality": int_or(spirit_skill.get("quality"), 1),
        "cost": int_or(spirit_skill.get("cost"), 1),
        "buyable": bool_or(spirit_skill.get("buyable"), False),
        "price": int_or(spirit_skill.get("price"), 0) if "price" in spirit_skill else None,
        "spiritFruit": bool_or(spirit_skill.get("spirit_fruit"), False),
        "needTreasureLevel": int_or(spirit_skill.get("need_treasure_level"), 0) or None,
        "needExp": int_or(spirit_skill.get("need_exp"), 0) or None,
        "lateMove": bool_or(spirit_skill.get("late_move"), False),
        "isNew": bool_or(spirit_skill.get("isnew"), False),
        "beforeOldSkill": bool_or(spirit_skill.get("before_old_skill"), False),
        "target": target,
        "damageKind": damage_kind,
        "flat": round(flat, 4),
        "perLevel": round(per_level, 4),
        "attackRatio": round(attack_ratio, 4),
        "buffType": buff_type,
        "buffValue": buff_value,
        "buffDuration": duration if buff_type else None,
        "buffChance": buff_chance,
        "rageDelta": rage_delta,
        "rawSkillType": int_or(raw_skill.get("type"), 2),
        "rawDamageType": damage_type,
        "rawTargetSelect": target_select,
        "rawAttackAreaType": area_type,
        "rawBuffId": int_or(raw_skill.get("buff_id"), 0) or None,
        "rawBufferHitrate": round(float_or(raw_skill.get("buffer_hitrate"), 0.0), 4),
    }
    return item


def main():
    origin = resolve_origin_dir()
    source_hash = source_sha256(origin)
    tables = {name: load_table(name, origin) for name in SPIRIT_TABLES}

    raw_skills = {int_or(row.get("id")): row for row in tables["skills"]}
    type_names = {int_or(row.get("id")): str(row.get("name", "")) for row in tables["spirit_skill_types"]}

    skills = []
    for row in sorted(tables["spirit_skills"], key=lambda r: int_or(r.get("id"))):
        base = raw_skills.get(int_or(row.get("idskill")), {})
        st = int_or(row.get("skill_type"), 1)
        skills.append(normalize_skill(row, base, type_names.get(st, f"类型{st}")))

    beasts = sorted(tables["spirit_beasts"], key=lambda r: int_or(r.get("id")))
    beast_names = {int_or(r.get("id")): str(r.get("name", f"灵兽{r.get('id')}")) for r in beasts}

    campaign_beasts = []
    for row in sorted(tables["campaign_spirit_beasts"], key=lambda r: int_or(r.get("id"))):
        campaign_id = int_or(row.get("idcampaign"), 0) or None
        campaign_beasts.append({
            "id": int_or(row.get("id")),
            "campaignId": campaign_id,
            "troop": int_or(row.get("idtroop"), 0) or None,
            "level": int_or(row.get("level"), 1),
            "beastId": int_or(row.get("idspirit_beast"), 1),
            "beastName": beast_names.get(int_or(row.get("idspirit_beast"), 1), ""),
            "skills": [int_or(row[f"skill{i}"]) for i in range(1, 6) if int_or(row.get(f"skill{i}"), 0) > 0],
            "specs": [int_or(row[f"spec{i}"]) for i in range(1, 4) if int_or(row.get(f"spec{i}"), 0) > 0],
            "altSkills": [int_or(row[f"skill1{i}"]) for i in range(1, 6) if int_or(row.get(f"skill1{i}"), 0) > 0],
        })

    skytower_beasts = []
    for row in sorted(tables["skytower_spirit_beasts"], key=lambda r: int_or(r.get("idskytower_spirit_beast"))):
        skytower_beasts.append({
            "id": int_or(row.get("idskytower_spirit_beast")),
            "templateId": int_or(row.get("idskytower_template")),
            "floor": int_or(row.get("floor")),
            "level": int_or(row.get("level"), 1),
            "beastId": int_or(row.get("idspirit_beast"), 1),
            "beastName": beast_names.get(int_or(row.get("idspirit_beast"), 1), ""),
            "skills": [int_or(row[f"skill{i}"]) for i in range(1, 6) if int_or(row.get(f"skill{i}"), 0) > 0],
        })

    payload = {
        "meta": {
            "source": SOURCE_LABEL,
            "sourceSha256": source_hash,
            "spiritTableCount": 25,
            "tableCounts": {
                "spiritBeasts": len(beasts),
                "spirits": len(tables["spirits"]),
                "expRequireSpirits": len(tables["exp_require_spirits"]),
                "spiritTrainings": len(tables["spirit_trainings"]),
                "spiritBeastAwards": len(tables["spirit_beast_awards"]),
                "spiritSkills": len(skills),
                "spiritSkillTypes": len(tables["spirit_skill_types"]),
                "spiritSkillEnergyTemplates": len(tables["spirit_skill_energy_templates"]),
                "campaignSpiritBeasts": len(campaign_beasts),
                "skytowerSpiritBeasts": len(skytower_beasts),
                "earthpavilionSpiritBeasts": len(tables["earthpavilion_spirit_beasts"]),
                "spiritFruitTypes": len(tables["spirit_fruit_types"]),
                "spiritFruitSkills": len(tables["spirit_fruit_skills"]),
                "spiritFruitSpecs": len(tables["spirit_fruit_specs"]),
                "spiritFruitTransforms": len(tables["spirit_fruit_transforms"]),
                "spiritSpecTypes": len(tables["spirit_spec_types"]),
                "spiritSpecs": len(tables["spirit_specs"]),
                "spiritSpecExps": len(tables["spirit_spec_exps"]),
                "spiritAscendCampaigns": len(tables["spirit_ascend_campaigns"]),
                "spiritAscendSalarys": len(tables["spirit_ascend_salarys"]),
                "spiritAscendSalaryCosts": len(tables["spirit_ascend_salary_costs"]),
                "spiritAscendStaminaCosts": len(tables["spirit_ascend_stamina_costs"]),
                "spiritSkillUpgradeChances": len(tables["spirit_skill_upgrade_chances"]),
                "spiritSkillUpgradeTreasures": len(tables["spirit_skill_upgrade_treasures"]),
                "spiritExchanges": len(tables["spirit_exchanges"]),
            },
        },
        "spiritBeasts": [
            {
                "id": int_or(r.get("id")),
                "name": str(r.get("name", "")),
                "icon": int_or(r.get("icon")),
                "modelName": str(r.get("model_name", "")),
            }
            for r in beasts
        ],
        "spirits": [
            {
                "level": int_or(r.get("level")),
                "beastId": int_or(r.get("idspirit_beast")),
                "skillId": int_or(r.get("idspirit_skill"), 0) or None,
                "value": int_or(r.get("value")),
            }
            for r in sorted(tables["spirits"], key=lambda x: int_or(x.get("level")))
        ],
        "expRequireSpirits": [
            {"level": int_or(r.get("level")), "exp": int_or(r.get("exp"))}
            for r in sorted(tables["exp_require_spirits"], key=lambda x: int_or(x.get("level")))
        ],
        "spiritTrainings": [
            {
                "id": int_or(r.get("id")),
                "type": int_or(r.get("type")),
                "expMin": int_or(r.get("exp_min")),
                "expMax": int_or(r.get("exp_max")),
                "doubleRatio": int_or(r.get("double_ratio")),
                "criticalRatio": int_or(r.get("critical_ratio")),
                "bigCriticalRatio": int_or(r.get("big_critical_ratio"), 0),
            }
            for r in sorted(tables["spirit_trainings"], key=lambda x: int_or(x.get("id")))
        ],
        "spiritBeastAwards": [
            {
                "rank": int_or(r.get("rank")),
                "money": int_or(r.get("money")),
                "reputation": int_or(r.get("reputation")),
                "enchantStone": int_or(r.get("enchant_stone")),
                "blackFruit": int_or(r.get("black_fruit"), 0),
            }
            for r in sorted(tables["spirit_beast_awards"], key=lambda x: int_or(x.get("rank")))
        ],
        "spiritSkillTypes": [
            {"id": int_or(r.get("id")), "name": str(r.get("name", "")), "sortId": int_or(r.get("sortid"))}
            for r in sorted(tables["spirit_skill_types"], key=lambda x: int_or(x.get("id")))
        ],
        "spiritSkillEnergyTemplates": [
            {
                "level": int_or(r.get("idenergy_level")),
                "needDragonSoul": int_or(r.get("need_dragon_soul")),
                "cost": int_or(r.get("cost")),
                "requireLevel": int_or(r.get("require_level"), 0) or None,
            }
            for r in sorted(tables["spirit_skill_energy_templates"], key=lambda x: int_or(x.get("idenergy_level")))
        ],
        "spiritSkills": skills,
        "campaignSpiritBeasts": campaign_beasts,
        "skytowerSpiritBeasts": skytower_beasts,
        "earthpavilionSpiritBeasts": [
            {"id": int_or(r.get("id")), "spiritBeastId": int_or(r.get("idspirit_beast"))}
            for r in sorted(tables["earthpavilion_spirit_beasts"], key=lambda x: int_or(x.get("id")))
        ],
        "spiritFruitTypes": [
            {"id": int_or(r.get("id")), "name": str(r.get("name", ""))}
            for r in sorted(tables["spirit_fruit_types"], key=lambda x: int_or(x.get("id")))
        ],
        "spiritFruitSkills": [
            {
                "id": int_or(r.get("id")),
                "fruitType": int_or(r.get("fruit_type")),
                "skillType": int_or(r.get("skill_type")),
                "levelCap": int_or(r.get("leve_cap"), 0) or None,
                "ratio": int_or(r.get("ratio"), 0) or None,
            }
            for r in sorted(tables["spirit_fruit_skills"], key=lambda x: int_or(x.get("id")))
        ],
        "spiritFruitSpecs": [
            {
                "id": int_or(r.get("id")),
                "fruitType": int_or(r.get("fruit_type")),
                "specType": int_or(r.get("spec_type")),
                "exp": int_or(r.get("exp")),
                "ratio": int_or(r.get("ratio")),
                "crit": int_or(r.get("crit")),
            }
            for r in sorted(tables["spirit_fruit_specs"], key=lambda x: int_or(x.get("id")))
        ],
        "spiritFruitTransforms": [
            {
                "id": int_or(r.get("id")),
                "source": int_or(r.get("source")),
                "target": int_or(r.get("target")),
                "ratio": int_or(r.get("ratio"), 0) or None,
            }
            for r in sorted(tables["spirit_fruit_transforms"], key=lambda x: int_or(x.get("id")))
        ],
        "spiritSpecTypes": [
            {
                "id": int_or(r.get("id")),
                "type": str(r.get("type", "")),
                "spec": str(r.get("spec", "")),
                "desc": str(r.get("desc", "")),
                "unlockSpiritLevel": int_or(r.get("unlock_spirit_level")),
                "levelCap": int_or(r.get("level_cap"), 200),
                "unlockSpecType": int_or(r.get("unlock_spec_type"), 0) or None,
                "unlockSpecLevel": int_or(r.get("unlock_spec_level"), 0) or None,
                "unlockCharLevel": int_or(r.get("unlock_char_level"), 0) or None,
            }
            for r in sorted(tables["spirit_spec_types"], key=lambda x: int_or(x.get("id")))
        ],
        "spiritSpecs": [
            {"id": int_or(r.get("id")), "param": round(float_or(r.get("param"), 0.0), 4)}
            for r in sorted(tables["spirit_specs"], key=lambda x: int_or(x.get("id")))
        ],
        "spiritSpecExps": [
            {"level": int_or(r.get("id")), "exp": int_or(r.get("exp"))}
            for r in sorted(tables["spirit_spec_exps"], key=lambda x: int_or(x.get("id")))
        ],
        "spiritAscendCampaigns": [
            {
                "id": int_or(r.get("id")),
                "campaignId": int_or(r.get("idcampaign")),
                "skillId": int_or(r.get("skillid"), 0) or None,
                "chance": int_or(r.get("chance"), 0) or None,
            }
            for r in sorted(tables["spirit_ascend_campaigns"], key=lambda x: int_or(x.get("id")))
        ],
        "spiritAscendSalarys": [
            {
                "id": int_or(r.get("id")),
                "campaignId": int_or(r.get("idspirit_ascend_salary_campaign"), 0) or None,
                "treasureType": int_or(r.get("treasure_type")),
                "param1": int_or(r.get("param1")),
            }
            for r in sorted(tables["spirit_ascend_salarys"], key=lambda x: int_or(x.get("id")))
        ],
        "spiritAscendSalaryCosts": [
            {"times": int_or(r.get("times")), "cost": int_or(r.get("cost"))}
            for r in sorted(tables["spirit_ascend_salary_costs"], key=lambda x: int_or(x.get("times")))
        ],
        "spiritAscendStaminaCosts": [
            {"times": int_or(r.get("times")), "cost": int_or(r.get("cost"))}
            for r in sorted(tables["spirit_ascend_stamina_costs"], key=lambda x: int_or(x.get("times")))
        ],
        "spiritSkillUpgradeChances": [
            {"id": int_or(r.get("id")), "chance": int_or(r.get("chance")), "exp": int_or(r.get("exp"))}
            for r in sorted(tables["spirit_skill_upgrade_chances"], key=lambda x: int_or(x.get("id")))
        ],
        "spiritSkillUpgradeTreasures": [
            {
                "treasureLevel": int_or(r.get("idtreasure_level")),
                "treasureType": int_or(r.get("treasure_type")),
            }
            for r in sorted(tables["spirit_skill_upgrade_treasures"], key=lambda x: int_or(x.get("idtreasure_level")))
        ],
        "spiritExchanges": [
            {"id": int_or(r.get("id")), "price": int_or(r.get("price"))}
            for r in sorted(tables["spirit_exchanges"], key=lambda x: int_or(x.get("id")))
        ],
    }

    serialized = json.dumps(payload, ensure_ascii=False, indent=2) + "\n"
    if OUT_PATH.exists() and OUT_PATH.read_text(encoding="utf-8") == serialized:
        print(f"[spirits] unchanged: {OUT_PATH}")
    else:
        SEED_DIR.mkdir(parents=True, exist_ok=True)
        OUT_PATH.write_text(serialized, encoding="utf-8")
        print(f"[spirits] wrote {OUT_PATH} ({len(serialized.encode('utf-8'))} bytes)")

    counts = payload["meta"]["tableCounts"]
    print(
        "[spirits] counts: "
        + ", ".join(f"{k}={v}" for k, v in counts.items())
    )


if __name__ == "__main__":
    main()
