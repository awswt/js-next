"""Phase 7 WT-2 配置表提取脚本：神器/法宝、宝石与套装、符文配置。

数据来源（只读）：
  raw_assets/_decoded_tables.pkl
    - artifact_templates (107) + artifact_forge_infos (163) + artifact_attrib_params (5312)
      + artifact_attributes (33) + artifact_upgrades (32) + artifact_upgrade_advanceds (40)
      + artifact_forge_requirements (55) + specialitys
    - gem_templates (43) + gem_propertys (96) + gem_propertyfulls (49) + gem_suits (796)
      + gem_colors (3) + gem_sockets (8) + gem_grows (4)
    - rune_templates (90) + rune_namess (9) + rune_sets (6) + rune_scores (10) + texts

输出去向：
  data/tables/seed/p7-artifact-gem-rune.json
"""
from __future__ import annotations

import argparse
import json
import pickle
import re
import sys
from pathlib import Path
from typing import Any, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field

from config import RAW_ASSETS_DIR, REPO_ROOT

DEFAULT_OUT_PATH = REPO_ROOT / "data" / "tables" / "seed" / "p7-artifact-gem-rune.json"

QUALITIES = ("BLUE", "PURPLE", "GOLD", "RED", "GOD")
QUALITY_BY_COLOR = {
    1: "BLUE",
    2: "BLUE",
    3: "PURPLE",
    4: "GOLD",
    5: "RED",
    6: "RED",
    7: "GOD",
}
RUNE_QUALITY_MAP = {
    1: "BLUE",
    2: "PURPLE",
    3: "GOLD",
    4: "RED",
    5: "GOD",
}

STAT_KEYS = (
    "HP",
    "ATK",
    "DEF",
    "SPEED",
    "CRIT_RATE",
    "CRIT_DAMAGE",
    "DODGE_RATE",
    "BLOCK_RATE",
)


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class StatBonusModel(StrictModel):
    stat: Literal[STAT_KEYS]
    value: float


class PctBonusModel(StrictModel):
    dmgBonus: float = 0.0
    dmgReduction: float = 0.0
    initRage: float = 0.0


class ArtifactAttribParamModel(StrictModel):
    level: int = Field(ge=1)
    attribKey: str = Field(min_length=1)
    rawParam: int
    bonuses: list[StatBonusModel] = Field(default_factory=list)
    dmgBonus: float = 0.0
    dmgReduction: float = 0.0
    specialTag: Optional[str] = None


class ArtifactForgeTierModel(StrictModel):
    forgeLevel: int = Field(ge=0, le=1)
    name: str = Field(min_length=1, max_length=48)
    description: str = Field(min_length=1, max_length=240)
    icon: int = Field(ge=0)
    quality: Literal[QUALITIES]
    maxLevel: int = Field(ge=1)
    attribParams: list[ArtifactAttribParamModel]


class ArtifactCostModel(StrictModel):
    copper: int = Field(ge=0)
    spirit: int = Field(ge=0)


class ArtifactTemplateModel(StrictModel):
    id: str = Field(min_length=1)
    templateId: int = Field(ge=1)
    name: str = Field(min_length=1, max_length=48)
    description: str = Field(min_length=1, max_length=240)
    icon: int = Field(ge=0)
    quality: Literal[QUALITIES]
    canForge: bool
    maxLevel: int = Field(ge=1)
    forgeMaxLevel: Optional[int] = Field(default=None, ge=1)
    forgeRequiredLevel: int = Field(ge=1)
    unlockCost: ArtifactCostModel
    forgeAscendCost: ArtifactCostModel
    baseTier: ArtifactForgeTierModel
    forgedTier: Optional[ArtifactForgeTierModel] = None


class ArtifactUpgradeCostModel(StrictModel):
    level: int = Field(ge=1)
    copper: int = Field(ge=0)
    spirit: int = Field(ge=0)
    stones: int = Field(ge=0)


class GemPropertyEntryModel(StrictModel):
    id: int = Field(ge=1)
    name: str = Field(min_length=1)
    quality: Literal[QUALITIES]
    colorId: int = Field(ge=0, le=3)
    propertyName: str = Field(min_length=1)
    propertyValue: float
    bonuses: list[StatBonusModel] = Field(default_factory=list)
    dmgBonus: float = 0.0
    dmgReduction: float = 0.0


class GemTemplateModel(StrictModel):
    id: str = Field(min_length=1)
    templateId: int = Field(ge=1)
    name: str = Field(min_length=1, max_length=64)
    quality: Literal[QUALITIES]
    qualityNum: int = Field(ge=2, le=5)
    colorId: int = Field(ge=0, le=3)
    colorName: str = Field(min_length=1)
    socketMask: int = Field(ge=1, le=255)
    propertyIds: list[int] = Field(min_length=1)
    fullPropertyName: Optional[str] = None
    bonuses: list[StatBonusModel] = Field(default_factory=list)
    fullBonuses: list[StatBonusModel] = Field(default_factory=list)
    craftCost: ArtifactCostModel


class GemSocketModel(StrictModel):
    socket: int = Field(ge=0, le=7)
    name: str = Field(min_length=1)


class GemGrowRuleModel(StrictModel):
    quality: Literal[QUALITIES]
    qualityNum: int = Field(ge=2, le=5)
    maxLevel: int = Field(ge=1, le=10)
    growthPerLevelPct: float = Field(ge=0)
    upgradeCopperBase: int = Field(ge=0)
    upgradeSpiritBase: int = Field(ge=0)
    promoteCount: int = Field(ge=2)
    promoteCopper: int = Field(ge=0)


class GemSuitModel(StrictModel):
    id: str = Field(min_length=1)
    suitId: int = Field(ge=1)
    name: str = Field(min_length=1, max_length=64)
    qualityNum: int = Field(ge=0, le=5)
    minGemQuality: Optional[Literal[QUALITIES]] = None
    rank: int = Field(ge=1, le=5)
    propertyName: str = Field(min_length=1)
    propertyValue: float
    blueCount: int = Field(ge=0)
    yellowCount: int = Field(ge=0)
    redCount: int = Field(ge=0)
    mainColor: int = Field(ge=1)
    subColor: int = Field(ge=1)
    socketLimit: Optional[int] = None
    bonuses: list[StatBonusModel] = Field(default_factory=list)
    dmgBonus: float = 0.0
    dmgReduction: float = 0.0


class RuneTypeModel(StrictModel):
    runeType: int = Field(ge=1, le=9)
    name: str = Field(min_length=1)
    specId: int = Field(ge=1)
    specName: str = Field(min_length=1)


class RuneTemplateModel(StrictModel):
    id: str = Field(min_length=1)
    templateId: int = Field(ge=1)
    runeType: int = Field(ge=1, le=9)
    name: str = Field(min_length=1, max_length=48)
    rank: int = Field(ge=1, le=10)
    quality: Literal[QUALITIES]
    specId: int = Field(ge=1)
    rawNum: int = Field(ge=1)
    bonuses: list[StatBonusModel] = Field(default_factory=list)
    dmgBonus: float = 0.0
    dmgReduction: float = 0.0
    craftCost: ArtifactCostModel
    synthCost: ArtifactCostModel


class RuneSetModel(StrictModel):
    id: str = Field(min_length=1)
    setId: int = Field(ge=1)
    requiredCount: int = Field(ge=1, le=8)
    minRank: int = Field(ge=1, le=10)
    dmgBonus: float = Field(ge=0)
    dmgReduction: float = Field(ge=0)


class RuneScoreModel(StrictModel):
    rank: int = Field(ge=1, le=10)
    score: int = Field(ge=1)
    requiredLevel: int = Field(ge=1)


class ArtifactSectionModel(StrictModel):
    templates: list[ArtifactTemplateModel]
    upgradeCosts: list[ArtifactUpgradeCostModel]
    advancedUpgradeCosts: list[ArtifactUpgradeCostModel]
    rawAttribParamCount: int = Field(ge=1)


class GemSectionModel(StrictModel):
    colors: dict[str, str]
    sockets: list[GemSocketModel]
    propertys: list[GemPropertyEntryModel]
    templates: list[GemTemplateModel]
    grows: list[GemGrowRuleModel]
    suits: list[GemSuitModel]


class RuneSectionModel(StrictModel):
    synthCount: int = Field(ge=2)
    maxSlots: int = Field(ge=1, le=8)
    types: list[RuneTypeModel]
    templates: list[RuneTemplateModel]
    sets: list[RuneSetModel]
    scores: list[RuneScoreModel]


class P7TablesModel(StrictModel):
    version: int = 1
    sourceSummary: dict[str, int]
    artifacts: ArtifactSectionModel
    gems: GemSectionModel
    runes: RuneSectionModel


def _txt(value: Any) -> str:
    if value is None:
        return ""
    s = str(value)
    if s.startswith("hex:"):
        return ""
    s = re.sub(r"#c=[0-9a-fA-F]{6};?", "", s)
    return re.sub(r"\s+", " ", s).strip()


def _clip(value: Any, limit: int, fallback: str) -> str:
    s = _txt(value)
    if not s:
        s = fallback
    return s[:limit] if len(s) > limit else s


def _int(value: Any, default: int = 0) -> int:
    try:
        if isinstance(value, bool):
            return int(value)
        if isinstance(value, (int, float)):
            return int(round(value))
        return int(float(str(value)))
    except (TypeError, ValueError):
        return default


def _float(value: Any, default: float = 0.0) -> float:
    try:
        if isinstance(value, (int, float)) and not isinstance(value, bool):
            return float(value)
        return float(str(value))
    except (TypeError, ValueError):
        return default


def _map_spec_to_modern(
    spec_key: str,
    raw_value: float,
    source_kind: Literal["artifact", "gem_prop", "gem_suit"],
) -> tuple[list[StatBonusModel], float, float]:
    """将原版属性键与数值归一化为 js-next 的标准战力/战斗属性增量。"""
    bonuses: list[StatBonusModel] = []
    dmg_bonus = 0.0
    dmg_reduction = 0.0

    if raw_value == 0:
        return bonuses, dmg_bonus, dmg_reduction

    if source_kind == "artifact":
        # 原版法宝攻防血动辄数千~数十万，按 0.08/0.06/0.25 等比收敛至 js-next 数值区间
        if spec_key in ("spec_attack", "spec_spell"):
            bonuses.append(StatBonusModel(stat="ATK", value=max(4.0, round(raw_value * 0.02, 1))))
        elif spec_key == "spec_defence":
            bonuses.append(StatBonusModel(stat="DEF", value=max(3.0, round(raw_value * 0.015, 1))))
        elif spec_key == "spec_hp":
            bonuses.append(StatBonusModel(stat="HP", value=max(30.0, round(raw_value * 0.05, 1))))
        elif spec_key == "spec_initiative":
            bonuses.append(StatBonusModel(stat="SPEED", value=max(2.0, round(raw_value * 0.004, 1))))
        elif spec_key == "spec_crit":
            bonuses.append(StatBonusModel(stat="CRIT_RATE", value=round(min(0.05, raw_value * 0.0005), 4)))
        elif spec_key == "spec_dodge":
            bonuses.append(StatBonusModel(stat="DODGE_RATE", value=round(min(0.05, raw_value * 0.0005), 4)))
        elif spec_key == "spec_block":
            bonuses.append(StatBonusModel(stat="BLOCK_RATE", value=round(min(0.05, raw_value * 0.0005), 4)))
        elif spec_key in ("spec_hit", "spec_heroic", "spec_counter"):
            bonuses.append(StatBonusModel(stat="CRIT_DAMAGE", value=round(min(0.08, raw_value * 0.0004), 4)))
        elif spec_key in ("spec_crit_reduce", "spec_resilience"):
            bonuses.append(StatBonusModel(stat="DEF", value=max(2.0, round(raw_value * 0.25, 1))))
        elif spec_key == "spec_damage":
            dmg_bonus = round(min(0.05, raw_value * 0.002), 4)
        elif spec_key == "spec_protection":
            dmg_reduction = round(min(0.05, raw_value * 0.002), 4)
        elif spec_key == "spec_strength":
            bonuses.append(StatBonusModel(stat="ATK", value=max(2.0, round(raw_value * 2.0, 1))))
        elif spec_key == "spec_leadership":
            bonuses.append(StatBonusModel(stat="HP", value=max(20.0, round(raw_value * 12.0, 1))))
        elif spec_key == "spec_power":
            bonuses.append(StatBonusModel(stat="DEF", value=max(2.0, round(raw_value * 1.5, 1))))
    elif source_kind == "gem_prop":
        if spec_key in ("spec_attack", "spec_spell"):
            bonuses.append(StatBonusModel(stat="ATK", value=round(raw_value * 0.15, 2)))
        elif spec_key == "spec_defence":
            bonuses.append(StatBonusModel(stat="DEF", value=round(raw_value * 0.12, 2)))
        elif spec_key == "spec_hp":
            bonuses.append(StatBonusModel(stat="HP", value=round(raw_value * 1.8, 1)))
        elif spec_key == "spec_initiative":
            bonuses.append(StatBonusModel(stat="SPEED", value=round(raw_value * 0.15, 2)))
        elif spec_key == "spec_crit":
            bonuses.append(StatBonusModel(stat="CRIT_RATE", value=round(raw_value * 0.005, 4)))
        elif spec_key == "spec_crit_reduce":
            bonuses.append(StatBonusModel(stat="BLOCK_RATE", value=round(raw_value * 0.004, 4)))
        elif spec_key == "spec_strength":
            bonuses.append(StatBonusModel(stat="ATK", value=round(raw_value * 8.0, 2)))
        elif spec_key == "spec_leadership":
            bonuses.append(StatBonusModel(stat="HP", value=round(raw_value * 45.0, 1)))
        elif spec_key == "spec_power":
            bonuses.append(StatBonusModel(stat="DEF", value=round(raw_value * 6.0, 2)))
        elif spec_key == "spec_heroic":
            bonuses.append(StatBonusModel(stat="CRIT_DAMAGE", value=round(raw_value * 0.003, 4)))
        elif spec_key == "spec_resilience":
            bonuses.append(StatBonusModel(stat="DODGE_RATE", value=round(raw_value * 0.0008, 4)))
    else:  # gem_suit
        if spec_key in ("spec_attack", "spec_spell"):
            bonuses.append(StatBonusModel(stat="ATK", value=round(raw_value * 0.08, 1)))
        elif spec_key == "spec_defence":
            bonuses.append(StatBonusModel(stat="DEF", value=round(raw_value * 0.07, 1)))
        elif spec_key == "spec_hp":
            bonuses.append(StatBonusModel(stat="HP", value=round(raw_value * 0.8, 1)))
        elif spec_key == "spec_initiative":
            bonuses.append(StatBonusModel(stat="SPEED", value=round(raw_value * 0.03, 2)))
        elif spec_key == "spec_crit":
            bonuses.append(StatBonusModel(stat="CRIT_RATE", value=round(raw_value * 0.0025, 4)))
        elif spec_key == "spec_dodge":
            bonuses.append(StatBonusModel(stat="DODGE_RATE", value=round(raw_value * 0.0025, 4)))
        elif spec_key == "spec_block":
            bonuses.append(StatBonusModel(stat="BLOCK_RATE", value=round(raw_value * 0.0025, 4)))
        elif spec_key in ("spec_hit", "spec_counter"):
            bonuses.append(StatBonusModel(stat="CRIT_RATE", value=round(raw_value * 0.002, 4)))
        elif spec_key == "spec_heroic":
            bonuses.append(StatBonusModel(stat="CRIT_DAMAGE", value=round(raw_value * 0.0005, 4)))
        elif spec_key == "spec_resilience":
            bonuses.append(StatBonusModel(stat="DEF", value=round(raw_value * 0.2, 1)))
        elif spec_key == "spec_strength":
            bonuses.append(StatBonusModel(stat="ATK", value=round(raw_value * 6.0, 1)))
        elif spec_key == "spec_leadership":
            bonuses.append(StatBonusModel(stat="HP", value=round(raw_value * 40.0, 1)))
        elif spec_key == "spec_power":
            bonuses.append(StatBonusModel(stat="DEF", value=round(raw_value * 5.0, 1)))
        elif spec_key == "spec_damage":
            dmg_bonus = round(min(0.18, raw_value * 0.006), 4)
        elif spec_key == "spec_protection":
            dmg_reduction = round(min(0.18, raw_value * 0.006), 4)

    return bonuses, dmg_bonus, dmg_reduction


def build_artifacts(src: dict[str, list[dict[str, Any]]]) -> ArtifactSectionModel:
    attr_map = {r["id"]: str(r.get("name") or "unknown") for r in src.get("artifact_attributes", []) if "id" in r}
    spec_map = {r["id"]: r for r in src.get("specialitys", []) if "id" in r}

    forge_info_by_tid: dict[tuple[int, int], dict[str, Any]] = {}
    for row in src.get("artifact_forge_infos", []):
        tid = _int(row.get("idartifact_template"), 0)
        fl = _int(row.get("forge_level"), 0)
        if tid > 0:
            forge_info_by_tid[(tid, fl)] = row

    aap_by_tid: dict[tuple[int, int], list[dict[str, Any]]] = {}
    raw_aap_rows = src.get("artifact_attrib_params", [])
    for row in raw_aap_rows:
        tid = _int(row.get("idartifact_template"), 0)
        fl = _int(row.get("forge_level"), 0)
        if tid > 0:
            aap_by_tid.setdefault((tid, fl), []).append(row)

    forge_req_by_tid = {
        _int(r.get("idartifact_template"), 0): r
        for r in src.get("artifact_forge_requirements", [])
        if _int(r.get("idartifact_template"), 0) > 0
    }

    def convert_tier_params(tid: int, fl: int) -> list[ArtifactAttribParamModel]:
        entries = sorted(aap_by_tid.get((tid, fl), []), key=lambda x: (_int(x.get("level")), _int(x.get("id"))))
        out: list[ArtifactAttribParamModel] = []
        for entry in entries:
            lv = max(1, _int(entry.get("level"), 1))
            attrib_id = _int(entry.get("attrib"), 0)
            attrib_key = attr_map.get(attrib_id, f"attrib_{attrib_id}")
            param_val = _int(entry.get("param"), 0)
            bonuses, dmg_b, dmg_r = _map_spec_to_modern(attrib_key, float(param_val), "artifact")
            special_tag: Optional[str] = None
            if attrib_key.startswith("spec") and attrib_key[4:].isdigit():
                spec_row = spec_map.get(param_val)
                if spec_row:
                    special_tag = _clip(spec_row.get("name"), 24, f"秘术#{param_val}")
                    eff1 = str(spec_row.get("effect1") or "")
                    eff1_p1 = _float(spec_row.get("effect1_param1"), 0.0)
                    eb, edb, edr = _map_spec_to_modern(eff1, eff1_p1, "artifact")
                    bonuses.extend(eb)
                    dmg_b = round(dmg_b + edb, 4)
                    dmg_r = round(dmg_r + edr, 4)
                else:
                    special_tag = f"神兵秘纹·{param_val}"
                    dmg_b = round(dmg_b + 0.005, 4)
            out.append(
                ArtifactAttribParamModel(
                    level=lv,
                    attribKey=attrib_key,
                    rawParam=param_val,
                    bonuses=bonuses,
                    dmgBonus=dmg_b,
                    dmgReduction=dmg_r,
                    specialTag=special_tag,
                )
            )
        return out

    templates: list[ArtifactTemplateModel] = []
    for row in sorted(src.get("artifact_templates", []), key=lambda r: _int(r.get("idartifact_template"))):
        tid = _int(row.get("idartifact_template"), 0)
        if tid <= 0:
            continue
        base_info = forge_info_by_tid.get((tid, 0))
        if not base_info:
            continue
        base_color = _int(base_info.get("color"), 2)
        base_quality = QUALITY_BY_COLOR.get(base_color, "BLUE")
        base_params = convert_tier_params(tid, 0)
        base_max_lv = max((p.level for p in base_params), default=max(1, _int(base_info.get("maxlevel"), 16) // 2))
        base_name = _clip(base_info.get("name"), 48, f"神器{tid}")
        base_desc = _clip(base_info.get("desc"), 240, f"{base_name}，蕴含上古灵韵。")
        base_icon = max(0, _int(base_info.get("icon"), 0))

        base_tier = ArtifactForgeTierModel(
            forgeLevel=0,
            name=base_name,
            description=base_desc,
            icon=base_icon,
            quality=base_quality,  # type: ignore[arg-type]
            maxLevel=base_max_lv,
            attribParams=base_params,
        )

        can_forge = _int(row.get("max_forge_level"), 0) >= 1 and (tid, 1) in forge_info_by_tid
        forged_tier: Optional[ArtifactForgeTierModel] = None
        forge_max_lv: Optional[int] = None
        if can_forge:
            f_info = forge_info_by_tid[(tid, 1)]
            f_params = convert_tier_params(tid, 1)
            forge_max_lv = max((p.level for p in f_params), default=max(base_max_lv, _int(f_info.get("maxlevel"), 80) // 2))
            f_name = _clip(f_info.get("name"), 48, f"{base_name}·极")
            f_desc = _clip(f_info.get("desc"), 240, base_desc)
            f_quality = QUALITY_BY_COLOR.get(_int(f_info.get("color"), base_color), base_quality)
            forged_tier = ArtifactForgeTierModel(
                forgeLevel=1,
                name=f_name,
                description=f_desc,
                icon=max(0, _int(f_info.get("icon"), base_icon)),
                quality="GOD" if base_quality == "RED" else f_quality,  # type: ignore[arg-type]
                maxLevel=forge_max_lv,
                attribParams=f_params,
            )

        raw_money = _int(row.get("money"), 0)
        raw_rep = _int(row.get("reputation"), 0)
        quality_idx = QUALITIES.index(base_quality)
        unlock_copper = max(500, min(50_000, raw_money // 10 if raw_money > 0 else (quality_idx + 1) * 1500))
        unlock_spirit = max(50, min(8_000, raw_rep // 50 if raw_rep > 0 else (quality_idx + 1) * 150))

        freq = forge_req_by_tid.get(tid)
        req_lv = min(base_max_lv, max(1, _int(freq.get("required_level"), base_max_lv) if freq else base_max_lv))
        ascend_copper = 20_000 if can_forge else 0
        ascend_spirit = 1_200 if can_forge else 0

        templates.append(
            ArtifactTemplateModel(
                id=f"artifact_{tid}",
                templateId=tid,
                name=base_name,
                description=base_desc,
                icon=base_icon,
                quality=base_quality,  # type: ignore[arg-type]
                canForge=can_forge,
                maxLevel=base_max_lv,
                forgeMaxLevel=forge_max_lv,
                forgeRequiredLevel=req_lv,
                unlockCost=ArtifactCostModel(copper=unlock_copper, spirit=unlock_spirit),
                forgeAscendCost=ArtifactCostModel(copper=ascend_copper, spirit=ascend_spirit),
                baseTier=base_tier,
                forgedTier=forged_tier,
            )
        )

    upgrade_costs: list[ArtifactUpgradeCostModel] = []
    for row in sorted(src.get("artifact_upgrades", []), key=lambda r: _int(r.get("level"))):
        lv = max(1, _int(row.get("level"), 1))
        stones = max(0, _int(row.get("stones"), 0))
        upgrade_costs.append(
            ArtifactUpgradeCostModel(
                level=lv,
                copper=0 if lv == 1 else max(200, stones // 2),
                spirit=0 if lv == 1 else max(20, stones // 20),
                stones=stones,
            )
        )

    adv_costs: list[ArtifactUpgradeCostModel] = []
    for row in sorted(src.get("artifact_upgrade_advanceds", []), key=lambda r: _int(r.get("level"))):
        lv = max(1, _int(row.get("level"), 1))
        need_exp = max(0, _int(row.get("need_exp"), 100))
        adv_costs.append(
            ArtifactUpgradeCostModel(
                level=lv,
                copper=need_exp * 5,
                spirit=max(50, need_exp // 2),
                stones=need_exp,
            )
        )

    return ArtifactSectionModel(
        templates=templates,
        upgradeCosts=upgrade_costs,
        advancedUpgradeCosts=adv_costs,
        rawAttribParamCount=len(raw_aap_rows),
    )


def build_gems(src: dict[str, list[dict[str, Any]]]) -> GemSectionModel:
    colors = {"0": "蓝", "1": "黄", "2": "红", "3": "彩"}
    for idx, row in enumerate(src.get("gem_colors", [])):
        cid = _int(row.get("id"), idx)
        cname = _clip(row.get("name"), 8, colors.get(str(cid), "灵"))
        colors[str(cid)] = cname

    sockets: list[GemSocketModel] = []
    for idx, row in enumerate(src.get("gem_sockets", [])):
        sid = _int(row.get("socket"), idx)
        sockets.append(GemSocketModel(socket=sid, name=_clip(row.get("name"), 12, f"孔位{sid + 1}")))
    sockets.sort(key=lambda s: s.socket)

    propertys: list[GemPropertyEntryModel] = []
    prop_by_id: dict[int, GemPropertyEntryModel] = {}
    for row in sorted(src.get("gem_propertys", []), key=lambda r: _int(r.get("id"))):
        pid = _int(row.get("id"), 0)
        if pid <= 0:
            continue
        q_num = _int(row.get("quality"), 2)
        q_str = QUALITY_BY_COLOR.get(q_num, "BLUE")
        cid = _int(row.get("color"), 0)
        pname = str(row.get("property_name") or "spec_attack")
        pval = round(_float(row.get("property_value"), 0.0), 4)
        bonuses, dmg_b, dmg_r = _map_spec_to_modern(pname, pval, "gem_prop")
        entry = GemPropertyEntryModel(
            id=pid,
            name=_clip(row.get("name"), 24, pname),
            quality=q_str,  # type: ignore[arg-type]
            colorId=cid,
            propertyName=pname,
            propertyValue=pval,
            bonuses=bonuses,
            dmgBonus=dmg_b,
            dmgReduction=dmg_r,
        )
        propertys.append(entry)
        prop_by_id[pid] = entry

    full_by_id = {
        _int(r.get("id"), 0): r
        for r in src.get("gem_propertyfulls", [])
        if _int(r.get("id"), 0) > 0
    }

    templates: list[GemTemplateModel] = []
    for row in sorted(src.get("gem_templates", []), key=lambda r: _int(r.get("id"))):
        tid = _int(row.get("id"), 0)
        if tid <= 0:
            continue
        q_num = _int(row.get("quality"), 2)
        q_str = QUALITY_BY_COLOR.get(q_num, "BLUE")
        cid = _int(row.get("color"), 0)
        cname = colors.get(str(cid), "彩")
        prop_ids = [
            _int(row.get(k), 0)
            for k in ("idproperty1", "idproperty2", "idproperty3")
            if _int(row.get(k), 0) > 0
        ]
        resolved_props = [prop_by_id[pid] for pid in prop_ids if pid in prop_by_id]
        bonuses: list[StatBonusModel] = []
        for p in resolved_props:
            bonuses.extend(p.bonuses)
        main_label = "·".join(p.name for p in resolved_props) if resolved_props else "灵韵"
        full_row = full_by_id.get(_int(row.get("idproperty_full"), 0))
        full_bonuses: list[StatBonusModel] = []
        full_name: Optional[str] = None
        if full_row:
            full_name = _clip(full_row.get("name"), 32, "")
            fb, _, _ = _map_spec_to_modern(
                str(full_row.get("property_name") or ""),
                _float(full_row.get("property_value"), 0.0),
                "gem_prop",
            )
            full_bonuses = fb

        craft_copper = {2: 800, 3: 2400, 4: 7200, 5: 20000}.get(q_num, 1000)
        craft_spirit = {2: 60, 3: 180, 4: 540, 5: 1500}.get(q_num, 80)

        templates.append(
            GemTemplateModel(
                id=f"gem_{tid}",
                templateId=tid,
                name=f"{cname}玉·{main_label}",
                quality=q_str,  # type: ignore[arg-type]
                qualityNum=q_num,
                colorId=cid,
                colorName=cname,
                socketMask=max(1, min(255, _int(row.get("socket_limit"), 255))),
                propertyIds=prop_ids,
                fullPropertyName=full_name,
                bonuses=bonuses,
                fullBonuses=full_bonuses,
                craftCost=ArtifactCostModel(copper=craft_copper, spirit=craft_spirit),
            )
        )

    grows: list[GemGrowRuleModel] = []
    for row in sorted(src.get("gem_grows", []), key=lambda r: _int(r.get("quality"))):
        q_num = _int(row.get("quality"), 2)
        q_str = QUALITY_BY_COLOR.get(q_num, "BLUE")
        grows.append(
            GemGrowRuleModel(
                quality=q_str,  # type: ignore[arg-type]
                qualityNum=q_num,
                maxLevel=10,
                growthPerLevelPct=25.0,
                upgradeCopperBase=max(400, _int(row.get("gold_grow"), 60) * 10),
                upgradeSpiritBase=max(30, _int(row.get("shard_count"), 20) * 2),
                promoteCount=3,
                promoteCopper=max(1200, _int(row.get("value"), 200) * 10),
            )
        )

    suits: list[GemSuitModel] = []
    for row in sorted(src.get("gem_suits", []), key=lambda r: _int(r.get("id"))):
        sid = _int(row.get("id"), 0)
        if sid <= 0:
            continue
        q_num = _int(row.get("quality"), 0)
        min_q = QUALITY_BY_COLOR.get(q_num) if q_num > 0 else None
        pname = str(row.get("property_name") or "spec_hp")
        pval = round(_float(row.get("property_value"), 0.0), 4)
        bonuses, dmg_b, dmg_r = _map_spec_to_modern(pname, pval, "gem_suit")
        suits.append(
            GemSuitModel(
                id=f"gem_suit_{sid}",
                suitId=sid,
                name=_clip(row.get("name"), 48, f"宝石共鸣#{sid}"),
                qualityNum=q_num,
                minGemQuality=min_q,  # type: ignore[arg-type]
                rank=max(1, min(5, _int(row.get("rank"), 1))),
                propertyName=pname,
                propertyValue=pval,
                blueCount=max(0, _int(row.get("blue_count"), 0)),
                yellowCount=max(0, _int(row.get("yellow_count"), 0)),
                redCount=max(0, _int(row.get("red_count"), 0)),
                mainColor=max(1, _int(row.get("main_color"), 1)),
                subColor=max(1, _int(row.get("sub_color"), 1)),
                socketLimit=_int(row.get("socket_limit")) if row.get("socket_limit") is not None else None,
                bonuses=bonuses,
                dmgBonus=dmg_b,
                dmgReduction=dmg_r,
            )
        )

    return GemSectionModel(
        colors=colors,
        sockets=sockets,
        propertys=propertys,
        templates=templates,
        grows=grows,
        suits=suits,
    )


def build_runes(src: dict[str, list[dict[str, Any]]]) -> RuneSectionModel:
    texts_by_id = {r["id"]: _txt(r.get("text_chs")) for r in src.get("texts", []) if "id" in r}
    spec_name_map = {
        1: "spec_strength",
        2: "spec_leadership",
        3: "spec_power",
        12: "spec_heroic",
        13: "spec_resilience",
        14: "spec_fixeddamage",
        15: "spec_fixedprotection",
        16: "spec_damage",
        17: "spec_protection",
    }

    types: list[RuneTypeModel] = []
    type_name_by_id: dict[int, str] = {}
    type_spec_by_id: dict[int, int] = {}
    for row in sorted(src.get("rune_templates", []), key=lambda r: (_int(r.get("rune_type")), _int(r.get("rank")))):
        rt = _int(row.get("rune_type"), 0)
        if rt > 0 and rt not in type_spec_by_id:
            type_spec_by_id[rt] = _int(row.get("spec"), 16)

    for row in sorted(src.get("rune_namess", []), key=lambda r: _int(r.get("type"))):
        rt = _int(row.get("type"), 0)
        rname = _clip(texts_by_id.get(_int(row.get("name"), 0)), 24, f"符石#{rt}")
        spec_id = type_spec_by_id.get(rt, 16)
        type_name_by_id[rt] = rname
        types.append(
            RuneTypeModel(
                runeType=rt,
                name=rname,
                specId=spec_id,
                specName=spec_name_map.get(spec_id, f"spec_{spec_id}"),
            )
        )

    scores: list[RuneScoreModel] = []
    score_by_rank: dict[int, int] = {}
    for row in sorted(src.get("rune_scores", []), key=lambda r: _int(r.get("rank"))):
        rk = max(1, min(10, _int(row.get("rank"), 1)))
        sc = max(1, _int(row.get("score"), 24))
        score_by_rank[rk] = sc
        scores.append(RuneScoreModel(rank=rk, score=sc, requiredLevel=max(1, _int(row.get("required_level"), 1))))

    templates: list[RuneTemplateModel] = []
    for row in sorted(src.get("rune_templates", []), key=lambda r: _int(r.get("idrune_template"))):
        tid = _int(row.get("idrune_template"), 0)
        if tid <= 0:
            continue
        rt = _int(row.get("rune_type"), 1)
        rk = max(1, min(10, _int(row.get("rank"), 1)))
        spec_id = _int(row.get("spec"), 16)
        raw_num = max(1, _int(row.get("num"), 1))
        q_str = RUNE_QUALITY_MAP.get(_int(row.get("quality"), 1), "BLUE")
        base_name = type_name_by_id.get(rt, f"符石#{rt}")

        bonuses: list[StatBonusModel] = []
        dmg_b = 0.0
        dmg_r = 0.0
        if spec_id == 16:  # 伤害符石 (2%..40% -> 0.005..0.10)
            dmg_b = round(min(0.12, raw_num * 0.0025), 4)
        elif spec_id == 17:  # 免伤符石
            dmg_r = round(min(0.12, raw_num * 0.0025), 4)
        elif spec_id == 14:  # 固伤符石 -> ATK
            bonuses.append(StatBonusModel(stat="ATK", value=round(raw_num * 0.1, 1)))
        elif spec_id == 15:  # 固免符石 -> DEF
            bonuses.append(StatBonusModel(stat="DEF", value=round(raw_num * 0.08, 1)))
        elif spec_id == 1:  # 武力 -> ATK
            bonuses.append(StatBonusModel(stat="ATK", value=round(raw_num * 3.0, 1)))
        elif spec_id == 2:  # 统帅 -> HP
            bonuses.append(StatBonusModel(stat="HP", value=round(raw_num * 24.0, 1)))
        elif spec_id == 3:  # 智力 -> DEF + ATK
            bonuses.append(StatBonusModel(stat="DEF", value=round(raw_num * 2.0, 1)))
            bonuses.append(StatBonusModel(stat="ATK", value=round(raw_num * 1.5, 1)))
        elif spec_id == 12:  # 英勇 -> CRIT_DAMAGE + CRIT_RATE
            bonuses.append(StatBonusModel(stat="CRIT_DAMAGE", value=round(min(0.4, raw_num * 0.0003), 4)))
            bonuses.append(StatBonusModel(stat="CRIT_RATE", value=round(min(0.08, raw_num * 0.00006), 4)))
        elif spec_id == 13:  # 韧性 -> BLOCK_RATE + DODGE_RATE
            bonuses.append(StatBonusModel(stat="BLOCK_RATE", value=round(min(0.08, raw_num * 0.00006), 4)))
            bonuses.append(StatBonusModel(stat="DODGE_RATE", value=round(min(0.06, raw_num * 0.00004), 4)))

        templates.append(
            RuneTemplateModel(
                id=f"rune_{tid}",
                templateId=tid,
                runeType=rt,
                name=f"{rk}阶·{base_name}",
                rank=rk,
                quality=q_str,  # type: ignore[arg-type]
                specId=spec_id,
                rawNum=raw_num,
                bonuses=bonuses,
                dmgBonus=dmg_b,
                dmgReduction=dmg_r,
                craftCost=ArtifactCostModel(copper=500 * rk, spirit=50 * rk),
                synthCost=ArtifactCostModel(
                    copper=min(50_000, 600 * (2 ** min(rk - 1, 6))),
                    spirit=min(8_000, 60 * (2 ** min(rk - 1, 6))),
                ),
            )
        )

    sets: list[RuneSetModel] = []
    for row in sorted(src.get("rune_sets", []), key=lambda r: _int(r.get("num"))):
        sid = _int(row.get("id"), 0)
        if sid <= 0:
            continue
        p1 = _float(row.get("param1"), 0.0)
        p2 = _float(row.get("param2"), 0.0)
        sets.append(
            RuneSetModel(
                id=f"rune_set_{sid}",
                setId=sid,
                requiredCount=max(1, min(8, _int(row.get("num"), 3))),
                minRank=max(1, min(10, _int(row.get("level"), 5))),
                dmgBonus=round(p1 / 100.0, 4),
                dmgReduction=round(p2 / 100.0, 4),
            )
        )

    return RuneSectionModel(
        synthCount=2,
        maxSlots=8,
        types=types,
        templates=templates,
        sets=sets,
        scores=scores,
    )


def extract_p7_tables(pkl_path: Path, out_path: Path) -> P7TablesModel:
    with pkl_path.open("rb") as fh:
        src: dict[str, list[dict[str, Any]]] = pickle.load(fh)

    artifacts = build_artifacts(src)
    gems = build_gems(src)
    runes = build_runes(src)

    model = P7TablesModel(
        version=1,
        sourceSummary={
            "artifact_templates": len(src.get("artifact_templates", [])),
            "artifact_attrib_params": len(src.get("artifact_attrib_params", [])),
            "gem_templates": len(src.get("gem_templates", [])),
            "gem_propertys": len(src.get("gem_propertys", [])),
            "gem_suits": len(src.get("gem_suits", [])),
            "rune_templates": len(src.get("rune_templates", [])),
            "rune_sets": len(src.get("rune_sets", [])),
        },
        artifacts=artifacts,
        gems=gems,
        runes=runes,
    )

    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(model.model_dump(exclude_none=True), ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return model


def main() -> int:
    parser = argparse.ArgumentParser(description="提取 Phase 7 神器/宝石/符文配置表到 data/tables/seed/p7-artifact-gem-rune.json")
    parser.add_argument("--pkl", type=Path, default=RAW_ASSETS_DIR / "_decoded_tables.pkl")
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT_PATH)
    args = parser.parse_args()

    model = extract_p7_tables(args.pkl, args.out)
    sys.stdout.reconfigure(encoding="utf-8")
    print(
        "[extract_p7_artifact_gem] 提取成功:",
        json.dumps(
            {
                "artifacts": len(model.artifacts.templates),
                "rawAttribParams": model.artifacts.rawAttribParamCount,
                "gemTemplates": len(model.gems.templates),
                "gemPropertys": len(model.gems.propertys),
                "gemSuits": len(model.gems.suits),
                "runeTemplates": len(model.runes.templates),
                "runeSets": len(model.runes.sets),
                "out": str(args.out),
            },
            ensure_ascii=False,
        ),
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
