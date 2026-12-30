"""P1-6 配置表正式提取脚本：原版 db_template1~3 → 标准化 JSON（pydantic 强校验）。

数据来源（只读）：
  js-origin/extracted/tables/device    由原版 db_template1~3.unity3d 解码得到的 551 张表（已解码 JSON）；
  raw_assets/_all_fields.json 等       protobuf 字段定义（当 pkl 不存在时由本脚本内置解码器现场重建）。

输出去向（Git 忽略）：
  js-next/data/tables/extracted/*.json 字段名与 packages/shared/src/schemas/tables.schema.ts 的 Zod Schema 一一对应。

说明：原版表与现代化 Schema 不同构的字段（如武将基础攻防血速、技能倍率语义、建筑 6 大类型）
采用确定性映射 + 安全默认值，并在 extraction-report.json 中记录来源与原值，不编造原版未提供的细粒度数值。
"""
from __future__ import annotations

import argparse
import json
import struct
import sys
from pathlib import Path
from typing import Any, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, model_validator

_SCRIPT_DIR = Path(__file__).resolve().parent
if str(_SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(_SCRIPT_DIR))

from config import EXTRACTED_TABLES_DIR, RAW_ASSETS_DIR, REPO_ROOT  # noqa: E402

_EXTRACT_DIR = REPO_ROOT / "scripts" / "extract"
if str(_EXTRACT_DIR) not in sys.path:
    sys.path.insert(0, str(_EXTRACT_DIR))

from lib.origin_tables import (  # noqa: E402
    SOURCE_LABEL as ORIGIN_SOURCE_LABEL,
    load_tables as load_decoded_tables,
    resolve_origin_dir,
)

# --------------------------------------------------------------------------- #
# 1. 数据层（读取已解码 device JSON；保留 UnityPy 现场解码函数作历史参考）
# --------------------------------------------------------------------------- #


def _read_varint(buf: bytes, i: int, end: Optional[int] = None) -> tuple[int, int]:
    end = len(buf) if end is None else end
    shift = 0
    val = 0
    while True:
        c = buf[i]
        val |= (c & 0x7F) << shift
        i += 1
        if c < 0x80:
            return val, i
        shift += 7
        if shift > 70 or i >= end:
            raise ValueError("invalid protobuf varint")


def _top_fields(buf: bytes) -> dict[int, list[bytes | int]]:
    i = 0
    out: dict[int, list[bytes | int]] = {}
    while i < len(buf):
        key, i = _read_varint(buf, i)
        fn, wt = key >> 3, key & 7
        if wt == 2:
            ln, i = _read_varint(buf, i)
            out.setdefault(fn, []).append(buf[i : i + ln])
            i += ln
        elif wt == 0:
            v, i = _read_varint(buf, i)
            out.setdefault(fn, []).append(v)
        elif wt == 5:
            out.setdefault(fn, []).append(buf[i : i + 4])
            i += 4
        elif wt == 1:
            out.setdefault(fn, []).append(buf[i : i + 8])
            i += 8
        else:
            raise ValueError(f"unsupported wire type {wt} at {i}")
    return out


def _decode_record(buf: bytes, fdefs: list[dict[str, Any]]) -> dict[str, Any]:
    res: dict[str, Any] = {}
    by_tag = {f["tag"]: f for f in fdefs if f.get("tag")}
    i = 0
    while i < len(buf):
        key, i = _read_varint(buf, i)
        fn, wt = key >> 3, key & 7
        f = by_tag.get(fn)
        if wt == 0:
            v, i = _read_varint(buf, i)
            if f and f["type"] == "bool":
                v = bool(v)
            elif f and f["type"] in ("int", "long") and v >= (1 << 63):
                v = v - (1 << 64)
        elif wt == 5:
            raw = buf[i : i + 4]
            i += 4
            v = struct.unpack("<f", raw)[0] if (f and f["type"] == "float") else struct.unpack("<i", raw)[0]
        elif wt == 1:
            raw = buf[i : i + 8]
            i += 8
            v = struct.unpack("<d", raw)[0] if (f and f["type"] == "double") else struct.unpack("<q", raw)[0]
        elif wt == 2:
            ln, i = _read_varint(buf, i)
            raw = buf[i : i + ln]
            i += ln
            v = raw.decode("utf-8", "replace") if (f and f["type"] == "string") else "hex:" + raw.hex()
        else:
            raise ValueError(f"unsupported wire type {wt} at fn {fn}")
        res[f["name"] if f else f"__unknown_{fn}"] = v
    return res


def _decode_from_bundles() -> dict[str, list[dict[str, Any]]]:
    import UnityPy  # 延迟导入：pkl 已存在时无需 UnityPy

    names = json.loads((RAW_ASSETS_DIR / "_table_names.json").read_text(encoding="utf-8"))
    prop_types = json.loads((RAW_ASSETS_DIR / "_prop_types_map.json").read_text(encoding="utf-8"))
    all_fields = json.loads((RAW_ASSETS_DIR / "_all_fields.json").read_text(encoding="utf-8"))
    f2t: dict[int, str] = {}
    offsets = {"db_templates1": 0, "db_templates2": 200, "db_templates3": 400}
    for key, lst in names.items():
        base = offsets[key]
        for idx, tname in enumerate(lst):
            f2t[base + idx + 1] = tname

    tables: dict[str, list[dict[str, Any]]] = {}
    for bundle in ("db_template1.unity3d", "db_template2.unity3d", "db_template3.unity3d"):
        env = UnityPy.load(str(RAW_ASSETS_DIR / "external_assets" / bundle))
        raw = None
        for obj in env.objects:
            if obj.type.name == "TextAsset":
                script = obj.read().m_Script
                raw = script.encode("utf-8", "surrogateescape") if isinstance(script, str) else bytes(script)
                break
        if raw is None:
            raise RuntimeError(f"{bundle} 中未找到 TextAsset")
        for fn, recs in _top_fields(raw).items():
            tname = f2t.get(fn)
            if not tname or not all(isinstance(r, bytes) for r in recs):
                continue
            pt = prop_types.get(tname, "")
            rt = pt[pt.find("<") + 1 : pt.rfind(">")] if "<" in pt else ""
            fdefs = all_fields.get(rt, [])
            tables[tname] = [_decode_record(r, fdefs) for r in recs]  # type: ignore[arg-type]
    return tables


def load_tables() -> tuple[dict[str, list[dict[str, Any]]], str]:
    origin = resolve_origin_dir()
    return load_decoded_tables(origin), f"{ORIGIN_SOURCE_LABEL} (已解码 device JSON 真源)"


# --------------------------------------------------------------------------- #
# 2. Pydantic 模型（镜像 tables.schema.ts 的 Zod Schema）
# --------------------------------------------------------------------------- #

FACTIONS = ("WEI", "SHU", "WU", "QUN", "SHEN")
HERO_CLASSES = ("WARRIOR", "STRATEGIST", "GUARDIAN", "ARCHER", "SUPPORT")
QUALITIES = ("BLUE", "PURPLE", "GOLD", "RED", "GOD")
SKILL_TYPES = ("NORMAL", "ULTIMATE", "PASSIVE")
SKILL_RANGES = ("SINGLE_FRONT", "SINGLE_BACK", "RANK", "LANE", "ALL", "HEAL_ALLY", "BUFF_ALLY", "SELF")
DAMAGE_TYPES = ("PHYSICAL", "MAGICAL", "HEAL", "NONE")
BUFF_TARGETS = ("SELF", "ALLY", "ENEMY")
BUFF_TYPES = (
    "ATK_UP", "ATK_DOWN", "DEF_UP", "DEF_DOWN", "CRIT_UP", "CRIT_DOWN", "DODGE_UP", "DODGE_DOWN",
    "SHIELD", "RAGE_UP", "RAGE_DOWN", "HEAL_OVER_TIME", "POISON", "STUN", "SILENCE",
)
BUILDING_TYPES = ("MAIN_HALL", "BARRACKS", "BANK", "SPIRIT_SPRING", "FORGE", "RECRUIT_HALL")
BUILDING_EFFECT_KINDS = (
    "MAX_HERO_LEVEL", "MAX_BUILDING_LEVEL", "DEPLOY_SLOTS", "ARMY_ATK_PCT", "ARMY_DEF_PCT", "ARMY_HP_PCT",
    "COPPER_PER_HOUR", "SPIRIT_PER_HOUR", "EQUIP_ENHANCE_PCT", "RECRUIT_DISCOUNT_PCT", "UNLOCK_FEATURE",
)
EQUIPMENT_SLOTS = ("WEAPON", "ARMOR", "ACCESSORY", "MOUNT")
ITEM_CATEGORIES = ("EQUIPMENT", "MATERIAL", "CONSUMABLE", "TREASURE")
STAT_KEYS = ("HP", "ATK", "DEF", "SPEED", "CRIT_RATE", "CRIT_DAMAGE", "DODGE_RATE", "BLOCK_RATE")
REWARD_TYPES = ("COPPER", "GOLD", "SPIRIT", "STAMINA", "FRIENDSHIP", "PLAYER_EXP", "HERO_EXP", "ITEM")
STAGE_DIFFICULTIES = ("NORMAL", "ELITE", "BOSS")
STAR_SPIRIT_SCOPES = ("ALL_HEROES", "MAIN_HERO")
TECH_CATEGORIES = ("MILITARY", "ECONOMY", "SPIRIT")
TECH_BONUS_KINDS = (
    "ARMY_ATK_PCT", "ARMY_DEF_PCT", "ARMY_HP_PCT", "COPPER_PRODUCTION_PCT", "SPIRIT_PRODUCTION_PCT",
    "HERO_EXP_PCT", "CRIT_RATE_PCT", "RAGE_START",
)


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Reward(StrictModel):
    type: Literal[REWARD_TYPES]
    amount: int = Field(gt=0)
    itemId: Optional[str] = Field(default=None, min_length=1)

    @model_validator(mode="after")
    def _check_item(self) -> "Reward":
        if self.type == "ITEM" and not self.itemId:
            raise ValueError("ITEM 类型奖励必须提供 itemId")
        if self.type != "ITEM" and self.itemId:
            raise ValueError("仅 ITEM 类型奖励可以携带 itemId")
        return self


# 用 create_model 避开 Python 关键字 `def` 与 `class` 的冲突
from pydantic import create_model  # noqa: E402

HeroBaseStats = create_model(  # type: ignore[misc,assignment]
    "HeroBaseStats",
    __base__=StrictModel,
    hp=(int, Field(gt=0)),
    atk=(int, Field(gt=0)),
    **{"def": (int, Field(gt=0))},
    speed=(int, Field(gt=0)),
    critRate=(float, Field(ge=0, le=1)),
    critDamage=(float, Field(ge=1, le=5)),
    dodgeRate=(float, Field(ge=0, le=1)),
    blockRate=(float, Field(ge=0, le=1)),
)


class HeroGrowth(StrictModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)
    hp: float = Field(ge=0)
    atk: float = Field(ge=0)
    def_: float = Field(ge=0, alias="def")
    speed: float = Field(ge=0)


class HeroRow(StrictModel):
    id: str = Field(min_length=1)
    name: str = Field(min_length=1, max_length=32)
    title: str = Field(min_length=1, max_length=32)
    faction: Literal[FACTIONS]
    heroClass: Literal[HERO_CLASSES]
    quality: Literal[QUALITIES]
    isMainHero: bool = False
    base: HeroBaseStats  # type: ignore[valid-type]
    growth: HeroGrowth
    skillIds: list[str] = Field(min_length=1)
    avatar: str = Field(min_length=1)
    model: str = Field(min_length=1)
    description: str = Field(min_length=1, max_length=200)


class SkillEffect(StrictModel):
    buffType: Literal[BUFF_TYPES]
    target: Literal[BUFF_TARGETS]
    value: float
    duration: int = Field(ge=0)
    chance: float = Field(ge=0, le=1)


class SkillRow(StrictModel):
    id: str = Field(min_length=1)
    name: str = Field(min_length=1, max_length=32)
    type: Literal[SKILL_TYPES]
    range: Literal[SKILL_RANGES]
    damageType: Literal[DAMAGE_TYPES]
    multiplier: float = Field(ge=0)
    maxTargets: Optional[int] = Field(default=None, gt=0)
    rageCost: int = Field(ge=0)
    rageGainOnHit: int = Field(ge=0)
    effects: list[SkillEffect] = Field(default_factory=list)
    description: str = Field(min_length=1, max_length=200)

    @model_validator(mode="after")
    def _rules(self) -> "SkillRow":
        if self.type == "ULTIMATE" and self.rageCost != 100:
            raise ValueError("无双技 rageCost 必须为 100")
        if self.type != "ULTIMATE" and self.rageCost != 0:
            raise ValueError("非无双技 rageCost 必须为 0")
        if self.damageType != "NONE" and self.multiplier <= 0:
            raise ValueError("造成伤害/治疗时 multiplier 必须大于 0")
        if self.range in ("HEAL_ALLY", "BUFF_ALLY") and self.damageType not in ("HEAL", "NONE"):
            raise ValueError("我方辅助技能只能是 HEAL 或 NONE")
        return self


class StageEnemy(StrictModel):
    heroId: str = Field(min_length=1)
    level: int = Field(gt=0)
    slot: int = Field(ge=0, le=8)
    star: int = Field(default=1, gt=0)


class StageRow(StrictModel):
    id: str = Field(min_length=1)
    chapter: int = Field(gt=0)
    chapterName: str = Field(min_length=1, max_length=32)
    index: int = Field(gt=0)
    name: str = Field(min_length=1, max_length=32)
    difficulty: Literal[STAGE_DIFFICULTIES]
    recommendedPower: int = Field(gt=0)
    staminaCost: int = Field(gt=0)
    enemies: list[StageEnemy] = Field(min_length=1)
    unlockAfter: Optional[str] = Field(default=None, min_length=1)
    firstClearRewards: list[Reward] = Field(min_length=1)
    clearRewards: list[Reward] = Field(min_length=1)
    description: str = Field(min_length=1, max_length=200)


class BuildingEffect(StrictModel):
    kind: Literal[BUILDING_EFFECT_KINDS]
    value: float


class BuildingLevel(StrictModel):
    level: int = Field(gt=0)
    upgradeCostCopper: int = Field(ge=0)
    upgradeTimeSec: int = Field(ge=0)
    productionPerHour: dict[str, int]
    effects: list[BuildingEffect]

    @model_validator(mode="after")
    def _check_prod(self) -> "BuildingLevel":
        for k, v in self.productionPerHour.items():
            if not k or v < 0:
                raise ValueError("productionPerHour 键非空且值非负整数")
        return self


class BuildingRow(StrictModel):
    id: str = Field(min_length=1)
    name: str = Field(min_length=1, max_length=32)
    type: Literal[BUILDING_TYPES]
    description: str = Field(min_length=1, max_length=200)
    maxLevel: int = Field(gt=0)
    levels: list[BuildingLevel] = Field(min_length=1)
    icon: str = Field(min_length=1)

    @model_validator(mode="after")
    def _check_levels(self) -> "BuildingRow":
        if len(self.levels) != self.maxLevel:
            raise ValueError("levels 数量必须等于 maxLevel")
        for i, lv in enumerate(self.levels):
            if lv.level != i + 1:
                raise ValueError("等级必须从 1 开始连续递增")
        return self


class StatBonus(StrictModel):
    stat: Literal[STAT_KEYS]
    value: float


class ItemRow(StrictModel):
    id: str = Field(min_length=1)
    name: str = Field(min_length=1, max_length=32)
    category: Literal[ITEM_CATEGORIES]
    quality: Literal[QUALITIES]
    slot: Optional[Literal[EQUIPMENT_SLOTS]] = None
    bonuses: list[StatBonus]
    basePrice: int = Field(ge=0)
    stackable: bool = False
    enhanceGrowthPct: float = Field(ge=0, le=100)
    icon: str = Field(min_length=1)
    description: str = Field(min_length=1, max_length=200)

    @model_validator(mode="after")
    def _check_slot(self) -> "ItemRow":
        if self.category == "EQUIPMENT" and not self.slot:
            raise ValueError("EQUIPMENT 必须指定 slot")
        if self.category != "EQUIPMENT" and self.slot:
            raise ValueError("非装备道具不可指定 slot")
        return self


class StarSpiritLevel(StrictModel):
    level: int = Field(gt=0)
    spiritCost: int = Field(gt=0)
    bonuses: list[StatBonus]


class StarSpiritRow(StrictModel):
    id: str = Field(min_length=1)
    name: str = Field(min_length=1, max_length=32)
    constellation: str = Field(min_length=1, max_length=32)
    tier: int = Field(gt=0)
    scope: Literal[STAR_SPIRIT_SCOPES]
    maxLevel: int = Field(gt=0)
    levels: list[StarSpiritLevel] = Field(min_length=1)
    prerequisiteId: Optional[str] = Field(default=None, min_length=1)
    icon: str = Field(min_length=1)
    description: str = Field(min_length=1, max_length=200)


class TechLevel(StrictModel):
    level: int = Field(gt=0)
    copperCost: int = Field(ge=0)
    requiredMainHallLevel: int = Field(gt=0)
    researchTimeSec: int = Field(ge=0)


class TechTreeRow(StrictModel):
    id: str = Field(min_length=1)
    name: str = Field(min_length=1, max_length=32)
    category: Literal[TECH_CATEGORIES]
    maxLevel: int = Field(gt=0)
    bonusKind: Literal[TECH_BONUS_KINDS]
    valuePerLevel: float
    levels: list[TechLevel] = Field(min_length=1)
    prerequisiteId: Optional[str] = Field(default=None, min_length=1)
    icon: str = Field(min_length=1)
    description: str = Field(min_length=1, max_length=200)


TABLES_OUT = ("heroes", "skills", "stages", "buildings", "items", "star-spirits", "tech-tree")


# --------------------------------------------------------------------------- #
# 3. 转换层（原版行 → 标准化 Schema）
# --------------------------------------------------------------------------- #


def _txt(value: Any) -> str:
    """清洗展示文案：去富文本颜色标签、折叠空白。"""
    if value is None:
        return ""
    s = str(value)
    if s.startswith("hex:"):
        return ""
    import re

    s = re.sub(r"#c=[0-9a-fA-F]{6};?", "", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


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


QUALITY_BY_COLOR = {1: "BLUE", 2: "BLUE", 3: "PURPLE", 4: "GOLD", 5: "RED", 6: "RED", 7: "GOD"}
CLASS_BY_BATTLE_TYPE = {2: "SUPPORT", 4: "ARCHER", 6: "SUPPORT", 8: "GUARDIAN", 10: "WARRIOR", 12: "STRATEGIST"}
CLASS_BY_ATTACK_TYPE = {2: "SUPPORT", 4: "WARRIOR", 6: "SUPPORT", 8: "STRATEGIST"}
DAMAGE_TYPE_MAP = {2: "PHYSICAL", 4: "MAGICAL", 6: "PHYSICAL", 8: "HEAL", 10: "NONE", 12: "NONE", 14: "NONE", 16: "NONE"}


def build_skills(src: dict[str, list[dict[str, Any]]], report: dict[str, Any]) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for r in src.get("skills", []):
        sid = r.get("id")
        if sid is None:
            continue
        raw_type = _int(r.get("type"), 2)
        stype = {2: "NORMAL", 4: "ULTIMATE", 6: "PASSIVE"}.get(raw_type, "NORMAL")
        dtype = DAMAGE_TYPE_MAP.get(_int(r.get("damage_type"), 12), "NONE")
        target = _int(r.get("target_select"), 2)
        area = _int(r.get("attack_area_type"), 2)

        if target == 6:  # 己方单位
            if stype == "PASSIVE":
                rng = "SELF"
            elif dtype == "HEAL":
                rng = "HEAL_ALLY" if area in (8, 10, 20) else "SELF"
            elif dtype == "NONE":
                rng = "BUFF_ALLY"
            else:
                rng = "SELF"
        else:
            if area == 20 or target == 10:
                rng = "ALL"
            elif area == 4:
                rng = "RANK"
            elif area == 6:
                rng = "LANE"
            elif target in (4, 8, 14, 24):
                rng = "SINGLE_BACK"
            else:
                rng = "SINGLE_FRONT"

        dm = _float(r.get("damage_modify"), 0.0)
        if dtype == "NONE":
            mult = 0.0
        else:
            mult = dm if dm > 0 else 1.0
        mult = round(max(mult, 0.01 if dtype != "NONE" else 0.0), 4)

        name = _clip(r.get("name"), 32, f"技能{sid}")
        desc = _clip(r.get("desc_detail") or r.get("desc_common"), 200, name)
        rows.append(
            {
                "id": f"skill_{sid}",
                "name": name,
                "type": stype,
                "range": rng,
                "damageType": dtype,
                "multiplier": mult,
                "rageCost": 100 if stype == "ULTIMATE" else 0,
                "rageGainOnHit": 50 if stype == "NORMAL" else 0,
                "effects": [],  # 首批：原版 buff_id → 现代 Buff 枚举的语义映射留待 Phase 2 校准，不臆造
                "description": desc,
            }
        )
    report["skills"] = {
        "source": "skills",
        "rows": len(rows),
        "mapping": "type 2/4/6→NORMAL/ULTIMATE/PASSIVE；damage_type 2/4/8→PHYSICAL/MAGICAL/HEAL，其余→NONE；target_select+attack_area_type→range；倍率取 damage_modify，缺省 1.0；无双技 rageCost 归一为 100；effects 首批为空数组",
    }
    return rows


def build_heroes(
    src: dict[str, list[dict[str, Any]]], valid_skill_ids: set[str], report: dict[str, Any]
) -> list[dict[str, Any]]:
    gens = [r for r in src.get("general_templates", []) if "id" in r and isinstance(r.get("id"), int)]
    gens.sort(key=lambda r: _int(r.get("id")))
    selected: list[dict[str, Any]] = [r for r in src.get("general_templates", []) if "id" not in r][:1]
    selected += gens[:30]
    fallback_skill = "skill_2" if "skill_2" in valid_skill_ids else next(iter(sorted(valid_skill_ids)), "")

    rows: list[dict[str, Any]] = []
    derived = 0
    for r in selected:
        is_main = "id" not in r
        gid = "main" if is_main else str(r["id"])
        strength = _int(r.get("strength"), 100)
        leadership = _int(r.get("leadership"), 100)
        power = _int(r.get("power"), 100)
        raw_attack = _int(r.get("base_attack"), 0)
        raw_defence = _int(r.get("base_defence"), 0)

        # 原版 general_templates 不含现代 hp/atk/def/speed，按三维属性做确定性基线推导（见 report）
        if raw_attack <= 0 or raw_defence <= 0:
            derived += 1
        hp = max(1, 600 + leadership * 8 + power * 3)
        atk = raw_attack if raw_attack > 0 else max(1, 60 + strength + power)
        defence = raw_defence if raw_defence > 0 else max(1, 40 + (power * 3) // 4 + strength // 6)
        speed = max(1, 90 + (power % 30))

        skill_ids: list[str] = []
        for key in ("skill1", "first_skill1"):
            v = r.get(key)
            if v is not None and f"skill_{v}" in valid_skill_ids and f"skill_{v}" not in skill_ids:
                skill_ids.append(f"skill_{v}")
        if not skill_ids and fallback_skill:
            skill_ids.append(fallback_skill)

        quality = QUALITY_BY_COLOR.get(_int(r.get("color"), 3), "PURPLE")
        hero_class = CLASS_BY_BATTLE_TYPE.get(_int(r.get("battle_type"), 0)) or CLASS_BY_ATTACK_TYPE.get(
            _int(r.get("type_attack"), 0), "WARRIOR"
        )
        name = _clip(r.get("name"), 32, f"武将{gid}")
        title = _clip(r.get("type_def"), 32, f"{name}·原版将领")
        desc = _clip(r.get("biography"), 200, title)
        rows.append(
            {
                "id": f"hero_gen_{gid}",
                "name": name,
                "title": title,
                "faction": "SHEN" if is_main else "QUN",
                "heroClass": hero_class,
                "quality": quality,
                "isMainHero": is_main,
                "base": {
                    "hp": hp,
                    "atk": atk,
                    "def": defence,
                    "speed": speed,
                    "critRate": 0.1,
                    "critDamage": 1.5,
                    "dodgeRate": 0.05,
                    "blockRate": 0.05,
                },
                "growth": {"hp": 80.0, "atk": 8.0, "def": 4.0, "speed": 0.5},
                "skillIds": skill_ids,
                "avatar": f"avatar_gen_{gid}",
                "model": f"model_gen_{gid}",
                "description": desc,
            }
        )
    report["heroes"] = {
        "source": "general_templates",
        "rows": len(rows),
        "mapping": "主角行(id 缺失, idarmy_template=1) + id 最小的前 30 名将领；color→quality；battle_type/type_attack→heroClass；strength/leadership/power/base_attack/base_defence→基础攻防血速（缺失字段确定性推导）；原版无阵营字段，非主角统一 QUN 占位；growth 为统一线性默认值；skill1/first_skill1→skillIds",
        "derived_base_stats_rows": derived,
    }
    return rows


def build_stages(
    src: dict[str, list[dict[str, Any]]], hero_ids: list[str], report: dict[str, Any]
) -> list[dict[str, Any]]:
    default_hero = hero_ids[0]
    hero_set = set(hero_ids)
    campaigns = sorted(
        [c for c in src.get("campaigns", []) if isinstance(c.get("id"), int)], key=lambda c: c["id"]
    )[:3]
    troops_all = src.get("campaign_troops", [])
    armys_all = src.get("campaign_troop_armys", [])

    rows: list[dict[str, Any]] = []
    prev_id: Optional[str] = None
    for camp in campaigns:
        cid = _int(camp.get("id"))
        cname = _clip(camp.get("name"), 32, f"第{cid}章")
        cdesc = _clip(camp.get("desc"), 120, cname)
        troops = sorted(
            [t for t in troops_all if _int(t.get("idcampaign")) == cid], key=lambda t: _int(t.get("idtroop"), _int(t.get("id")))
        )[:6]
        for idx, troop in enumerate(troops, start=1):
            tid = _int(troop.get("idtroop"), _int(troop.get("id")))
            level = max(1, _int(troop.get("level"), idx))
            difficulty = "BOSS" if idx == len(troops) else ("ELITE" if idx % 3 == 0 else "NORMAL")
            enemies: list[StageEnemy] = []
            seen_slots: set[int] = set()
            for a in armys_all:
                if _int(a.get("idcampaign")) != cid or _int(a.get("idtroop")) != tid:
                    continue
                slot = len(enemies)
                if slot > 8:
                    break
                gid = None
                for key in ("idgeneral", "captain", "idarmy", "idarmy_template"):
                    if a.get(key) is not None:
                        gid = a.get(key)
                        break
                cand = f"hero_gen_{gid}" if gid is not None else ""
                hero_id = cand if cand in hero_set else default_hero
                if slot in seen_slots:
                    continue
                seen_slots.add(slot)
                enemies.append(StageEnemy(heroId=hero_id, level=level, slot=slot, star=2 if difficulty == "BOSS" else 1))
            if not enemies:
                enemies.append(StageEnemy(heroId=default_hero, level=level, slot=0, star=1))

            sid = f"stage_{cid}_{idx}"
            stage = StageRow(
                id=sid,
                chapter=cid,
                chapterName=cname,
                index=idx,
                name=_clip(troop.get("message"), 32, f"{cname}·第{idx}战"),
                difficulty=difficulty,
                recommendedPower=500 + level * 150,
                staminaCost=5 if difficulty == "NORMAL" else (6 if difficulty == "ELITE" else 8),
                enemies=enemies,
                unlockAfter=prev_id,
                firstClearRewards=[Reward(type="COPPER", amount=300 + level * 20)],
                clearRewards=[Reward(type="COPPER", amount=180 + level * 10)],
                description=_clip(f"{cdesc}（{cname} 第 {idx} 战）", 200, cname),
            )
            rows.append(stage.model_dump())
            prev_id = sid
    report["stages"] = {
        "source": "campaigns + campaign_troops + campaign_troop_armys",
        "rows": len(rows),
        "chapters": [_int(c.get("id")) for c in campaigns],
        "mapping": "取 id 最小 3 个战役、每战役前 6 个据点；难度按序号归一（每章末战 BOSS、每 3 战 ELITE）；敌方 idarmy/captain/idgeneral 能对上 general_templates 则引用，否则回退主角占位以保证外键闭合；奖励与推荐战力为归一默认值（原版掉落 idtreasure_type 语义未映射）",
    }
    return rows


def _pick_buildings(bs: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    used: set[Any] = set()
    out: dict[str, dict[str, Any]] = {}
    keywords = {
        "MAIN_HALL": ("府邸", "大殿", "主殿"),
        "BARRACKS": ("兵营", "校武", "军营"),
        "BANK": ("药材铺", "钱庄", "商铺", "酒馆"),
        "SPIRIT_SPRING": ("灵气",),
        "FORGE": ("铁", "强化石", "铭石", "工坊"),
        "RECRUIT_HALL": ("酒", "美食", "聚贤"),
    }
    for btype in BUILDING_TYPES:
        chosen = None
        for kw in keywords[btype]:
            chosen = next((b for b in bs if kw in _txt(b.get("name")) and id(b) not in used), None)
            if chosen:
                break
        if chosen is None:
            chosen = next((b for b in bs if id(b) not in used), None)
        if chosen is not None:
            used.add(id(chosen))
            out[btype] = chosen
    return out


def build_buildings(src: dict[str, list[dict[str, Any]]], report: dict[str, Any]) -> list[dict[str, Any]]:
    bs = [b for b in src.get("buildings", []) if b.get("id") is not None]
    ups = src.get("building_upgrades", [])
    prods = src.get("building_products", [])
    picks = _pick_buildings(bs)
    rows: list[dict[str, Any]] = []
    for btype in BUILDING_TYPES:
        b = picks.get(btype)
        if b is None:
            continue
        bid = _int(b.get("id"))
        bname = _clip(b.get("name"), 32, btype)
        up_rows = sorted([u for u in ups if _int(u.get("idbuilding")) == bid], key=lambda u: _int(u.get("level")))
        max_level = max(1, len(up_rows))
        product = next((p for p in prods if _int(p.get("idbuilding")) == bid), None)
        prod_hour: dict[str, int] = {}
        if product:
            ptime = max(1, _int(product.get("time"), 3600))
            money = _int(product.get("money_output"), 0)
            mana = _int(product.get("mana_output"), 0)
            if money > 0:
                prod_hour["copper"] = int(money * 3600 / ptime)
            if mana > 0:
                prod_hour["spirit"] = int(mana * 3600 / ptime)

        levels: list[BuildingLevel] = []
        for i in range(max_level):
            lv = i + 1
            u = up_rows[i] if i < len(up_rows) else None
            effects: list[BuildingEffect] = []
            if btype == "MAIN_HALL":
                effects = [
                    BuildingEffect(kind="MAX_BUILDING_LEVEL", value=lv),
                    BuildingEffect(kind="MAX_HERO_LEVEL", value=lv * 5),
                    BuildingEffect(kind="DEPLOY_SLOTS", value=3 + lv // 3),
                ]
            levels.append(
                BuildingLevel(
                    level=lv,
                    upgradeCostCopper=max(0, _int(u.get("upgrade_cost"), 0) if u else 0),
                    upgradeTimeSec=max(0, _int(u.get("time"), 0) if u else 0),
                    productionPerHour=prod_hour,
                    effects=effects,
                )
            )
        rows.append(
            BuildingRow(
                id=f"bld_orig_{bid}",
                name=bname,
                type=btype,
                description=_clip(b.get("desc"), 200, bname),
                maxLevel=max_level,
                levels=levels,
                icon=f"icon_bld_{bid}",
            ).model_dump()
        )
    report["buildings"] = {
        "source": "buildings + building_upgrades + building_products",
        "rows": len(rows),
        "picked": {k: {"id": v.get("id"), "name": _txt(v.get("name"))} for k, v in picks.items()},
        "mapping": "按名称关键词将原版 147 个地块/商铺归入现代 6 类；building_upgrades→升级铜钱/时间（连续 1..N）；building_products.money_output/mana_output 按 time 折算每小时产出；主殿附加 MAX_BUILDING_LEVEL/MAX_HERO_LEVEL/DEPLOY_SLOTS 曲线",
    }
    return rows


def build_items(src: dict[str, list[dict[str, Any]]], report: dict[str, Any]) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for r in src.get("equipment_mains", []):
        eid = _int(r.get("id"), 0)
        if eid <= 0:
            continue
        name = _clip(r.get("name_fix") or r.get("name"), 32, f"装备{eid}")
        etype = _int(r.get("idequipment_type"), 1)
        slot = {1: "WEAPON", 2: "ARMOR"}.get(etype, "ACCESSORY")
        bonuses: list[dict[str, Any]] = []
        atk = _int(r.get("attack"), 0)
        defence = _int(r.get("defence"), 0)
        if atk > 0:
            bonuses.append({"stat": "ATK", "value": float(atk)})
        if defence > 0:
            bonuses.append({"stat": "DEF", "value": float(defence)})
        rows.append(
            ItemRow(
                id=f"equip_main_{eid}",
                name=name,
                category="EQUIPMENT",
                quality=QUALITY_BY_COLOR.get(_int(r.get("idequipment_color"), 2), "BLUE"),
                slot=slot,  # type: ignore[arg-type]
                bonuses=bonuses,  # type: ignore[arg-type]
                basePrice=max(0, _int(r.get("price"), 0)),
                stackable=False,
                enhanceGrowthPct=10.0,
                icon=f"icon_item_{_int(r.get('icon'), eid)}",
                description=_clip(r.get("desc"), 200, name),
            ).model_dump()
        )
    for r in src.get("equipment_accessorys", []):
        aid = _int(r.get("id"), 0)
        if aid <= 0:
            continue
        raw_name = str(r.get("name") or "").strip()
        icon_id = _int(r.get("icon"), 0)
        if not raw_name or icon_id <= 0 or icon_id == 16:
            continue
        name = _clip(raw_name, 32, f"饰品{aid}")
        rows.append(
            ItemRow(
                id=f"equip_acc_{aid}",
                name=name,
                category="EQUIPMENT",
                quality=QUALITY_BY_COLOR.get(_int(r.get("idequipment_color"), 2), "BLUE"),
                slot="ACCESSORY",
                bonuses=[],
                basePrice=0,
                stackable=False,
                enhanceGrowthPct=10.0,
                icon=f"icon_acc_{icon_id}",
                description=_clip(r.get("desc"), 200, name),
            ).model_dump()
        )
    report["items"] = {
        "source": "equipment_mains + equipment_accessorys",
        "rows": len(rows),
        "mapping": "武器/盔甲/兵魂饰品→EQUIPMENT；idequipment_color→quality；attack/defence→ATK/DEF；price→basePrice；强化成长默认 10%",
    }
    return rows


def build_star_spirits(src: dict[str, list[dict[str, Any]]], report: dict[str, Any]) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    bonus_map = {
        "attack": "ATK", "atk": "ATK", "spec_attack": "ATK", "hp": "HP", "defence": "DEF", "defense": "DEF",
        "speed": "SPEED", "crit": "CRIT_RATE", "dodge": "DODGE_RATE", "block": "BLOCK_RATE",
    }
    for r in sorted(src.get("star_techs", []), key=lambda x: _int(x.get("id")))[:24]:
        sid = _int(r.get("id"), 0)
        if sid <= 0:
            continue
        name = _clip(r.get("name"), 32, f"星灵{sid}")
        bonuses: list[dict[str, Any]] = []
        for i in (1, 2, 3):
            bt = str(r.get(f"bonus{i}_type") or "").strip().lower()
            bp = _float(r.get(f"bonus{i}_param"), 0.0)
            if bt in bonus_map and bp != 0:
                bonuses.append({"stat": bonus_map[bt], "value": bp})
        if not bonuses:
            bonuses.append({"stat": "ATK", "value": float(max(1, _int(r.get("value"), 1)))})
        rows.append(
            StarSpiritRow(
                id=f"spirit_star_{sid}",
                name=name,
                constellation="原版星宿",
                tier=max(1, _int(r.get("color"), 1)),
                scope="ALL_HEROES",
                maxLevel=1,
                levels=[{"level": 1, "spiritCost": max(1, _int(r.get("require_practice"), 1)), "bonuses": bonuses}],
                icon=f"icon_star_{sid}",
                description=_clip(f"原版星宿科技「{name}」：修习消耗 {max(1, _int(r.get('require_practice'), 1))} 点。", 200, name),
            ).model_dump()
        )
    report["star-spirits"] = {
        "source": "star_techs（原版星宿科技，非直接同构星灵表）",
        "rows": len(rows),
        "mapping": "首批取 id 最小 24 个星宿节点；require_practice→spiritCost；可识别的 bonusN_type/param→STAT_KEYS，其余以 ATK=原 value 兜底；constellation 统一占位「原版星宿」",
    }
    return rows


def build_tech_tree(src: dict[str, list[dict[str, Any]]], report: dict[str, Any]) -> list[dict[str, Any]]:
    consumes = src.get("tech_consumes", [])
    cat_map = {1: "MILITARY", 2: "ECONOMY", 3: "SPIRIT"}
    bonus_map = {
        1: "ARMY_HP_PCT", 2: "ARMY_ATK_PCT", 3: "ARMY_DEF_PCT", 5: "ARMY_ATK_PCT", 6: "ARMY_DEF_PCT",
        7: "HERO_EXP_PCT", 8: "CRIT_RATE_PCT", 9: "ARMY_DEF_PCT", 12: "ARMY_HP_PCT", 14: "COPPER_PRODUCTION_PCT",
    }
    rows: list[dict[str, Any]] = []
    for r in sorted(src.get("techs", []), key=lambda x: _int(x.get("id"))):
        tid = _int(r.get("id"), 0)
        if tid <= 0:
            continue
        name = _clip(r.get("name"), 32, f"科技{tid}")
        max_level = max(1, min(100, _int(r.get("max_level"), 1)))
        min_hall = max(1, _int(r.get("min_building_lvl"), 1))
        eff_type = _int(r.get("effect_type"), 2)
        levels: list[dict[str, Any]] = []
        for lv in range(1, max_level + 1):
            c = next((x for x in consumes if _int(x.get("idtech")) == tid and _int(x.get("level")) == lv), None)
            cost = _int(c.get("practice"), 0) if c else 0
            levels.append(
                {
                    "level": lv,
                    "copperCost": max(0, cost),
                    "requiredMainHallLevel": min_hall,
                    "researchTimeSec": max(0, cost * 6),
                }
            )
        rows.append(
            TechTreeRow(
                id=f"tech_orig_{tid}",
                name=name,
                category=cat_map.get(_int(r.get("idtech_class"), 1), "MILITARY"),
                maxLevel=max_level,
                bonusKind=bonus_map.get(eff_type, "ARMY_ATK_PCT"),
                valuePerLevel=_float(r.get("effect_value"), 0.0),
                levels=levels,
                icon=f"icon_tech_{tid}",
                description=_clip(r.get("desc"), 200, name),
            ).model_dump()
        )
    report["tech-tree"] = {
        "source": "techs + tech_consumes",
        "rows": len(rows),
        "mapping": "idtech_class 1/2/3→MILITARY/ECONOMY/SPIRIT；effect_type→最接近的 TECH_BONUS_KINDS；effect_value→valuePerLevel；tech_consumes.practice→copperCost，研究时间按 practice×6 秒归一；原版 max_level 原样保留",
    }
    return rows


# --------------------------------------------------------------------------- #
# 4. 主流程
# --------------------------------------------------------------------------- #


def extract(tables: dict[str, list[dict[str, Any]]], out_dir: Path) -> dict[str, Any]:
    report: dict[str, Any] = {}

    skill_rows = build_skills(tables, report)
    validated_skills = [SkillRow.model_validate(r) for r in skill_rows]
    valid_skill_ids = {s.id for s in validated_skills}

    hero_rows = build_heroes(tables, valid_skill_ids, report)
    validated_heroes = [HeroRow.model_validate(r) for r in hero_rows]
    for h in validated_heroes:
        for sid in h.skillIds:
            if sid not in valid_skill_ids:
                raise ValueError(f"hero {h.id} 引用未知技能 {sid}")
    hero_ids = [h.id for h in validated_heroes]

    stage_rows = build_stages(tables, hero_ids, report)
    validated_stages = [StageRow.model_validate(r) for r in stage_rows]

    building_rows = build_buildings(tables, report)
    validated_buildings = [BuildingRow.model_validate(r) for r in building_rows]

    item_rows = build_items(tables, report)
    validated_items = [ItemRow.model_validate(r) for r in item_rows]

    spirit_rows = build_star_spirits(tables, report)
    validated_spirits = [StarSpiritRow.model_validate(r) for r in spirit_rows]

    tech_rows = build_tech_tree(tables, report)
    validated_techs = [TechTreeRow.model_validate(r) for r in tech_rows]

    payload = {
        "heroes": [h.model_dump(by_alias=True) for h in validated_heroes],
        "skills": [s.model_dump(exclude_none=True) for s in validated_skills],
        "stages": [s.model_dump(exclude_none=True) for s in validated_stages],
        "buildings": [b.model_dump() for b in validated_buildings],
        "items": [i.model_dump(exclude_none=True) for i in validated_items],
        "star-spirits": [s.model_dump(exclude_none=True) for s in validated_spirits],
        "tech-tree": [t.model_dump(exclude_none=True) for t in validated_techs],
    }

    out_dir.mkdir(parents=True, exist_ok=True)
    for name, rows in payload.items():
        (out_dir / f"{name}.json").write_text(json.dumps(rows, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    report["counts"] = {k: len(v) for k, v in payload.items()}
    report["note"] = "输出目录 data/tables/extracted 已被 .gitignore 忽略；标准化字段中属确定性归一默认值的部分已在各表 mapping 中标明，不得当作原版精确数值宣传。"
    (out_dir / "extraction-report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return report


def main() -> int:
    parser = argparse.ArgumentParser(description="提取 db_template1~3 为标准配置表 JSON")
    parser.add_argument("--out", type=Path, default=EXTRACTED_TABLES_DIR, help="输出目录（默认 data/tables/extracted）")
    args = parser.parse_args()
    tables, source = load_tables()
    report = extract(tables, args.out)
    report["source_cache"] = source
    report["source_tables_total"] = len(tables)
    report["source_records_total"] = sum(len(v) for v in tables.values())
    (args.out / "extraction-report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    sys.stdout.reconfigure(encoding="utf-8")
    print(f"[extract_tables] source={source} tables={len(tables)} records={sum(len(v) for v in tables.values())}")
    print("[extract_tables] pydantic 校验通过，输出计数:", json.dumps(report["counts"], ensure_ascii=False))
    print(f"[extract_tables] 输出目录: {args.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
