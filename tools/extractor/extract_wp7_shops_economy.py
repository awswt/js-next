"""Phase 9.5 WP7 配置表提取脚本：多商店体系 + 招财/战魂兑换 + 天神赐宝 + VIP 权益。

数据来源（只读）：
  js-origin/extracted/tables/device（已解码 device JSON）
    - shops (105)、simple_shop_items (6)、special_item_shops (1)
    - mystery_shop_item_templates (112)、mystery_shop_special_days (42)
      + mystery_shop_special_item_templates (168)
    - exchange_shops (56)、exchange_shop_item_lefts (68)、exchange_shop_item_rights (56)
    - vip_daily_shops (38)
    - practice_money_exchanges (460)、practice_exchanges (51)、practice_exchange_golds (10)
    - god_yields (48)、god_bonuss (5)
    - depot_slots (10)
    - buy_templates (56)、high_stone_buy_templates (6)、buy_challenge_gold_costs (20)
      + buy_general_slot_costs (6)、buy_patrol_slots (4)
    - vip_templates (11)、vip_daily_gifts (21)、vip_level_patchs (10)
      + vip_rewards_news (40)、vip_rewardss (29)
    - treasure_types (100，用作宝藏类型标签字典)

输出去向：
  data/tables/seed/wp7-shops-economy.json（幂等：内容一致时二次运行不改写文件）
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any, Optional

from pydantic import BaseModel, ConfigDict

_SCRIPT_DIR = Path(__file__).resolve().parent
if str(_SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(_SCRIPT_DIR))

from config import REPO_ROOT  # noqa: E402

_EXTRACT_DIR = REPO_ROOT / "scripts" / "extract"
if str(_EXTRACT_DIR) not in sys.path:
    sys.path.insert(0, str(_EXTRACT_DIR))

from lib.origin_tables import (  # noqa: E402
    load_table,
    resolve_origin_dir,
)

DEFAULT_OUT_PATH = REPO_ROOT / "data" / "tables" / "seed" / "wp7-shops-economy.json"

WP7_TABLES = (
    "shops",
    "simple_shop_items",
    "special_item_shops",
    "mystery_shop_item_templates",
    "mystery_shop_special_days",
    "mystery_shop_special_item_templates",
    "exchange_shops",
    "exchange_shop_item_lefts",
    "exchange_shop_item_rights",
    "vip_daily_shops",
    "practice_money_exchanges",
    "practice_exchanges",
    "practice_exchange_golds",
    "god_yields",
    "god_bonuss",
    "depot_slots",
    "buy_templates",
    "high_stone_buy_templates",
    "buy_challenge_gold_costs",
    "buy_general_slot_costs",
    "buy_patrol_slots",
    "vip_templates",
    "vip_daily_gifts",
    "vip_level_patchs",
    "vip_rewards_news",
    "vip_rewardss",
    "treasure_types",
)


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class TreasureTypeRow(StrictModel):
    id: int
    name: str
    kind: int
    desc: Optional[str] = None
    param0Type: Optional[str] = None
    param1Type: Optional[str] = None
    tableName: Optional[str] = None


class ShopRow(StrictModel):
    id: int
    treasureType: int
    param1: int
    costType: int
    cost: int
    category: Optional[int] = None
    subCategory: Optional[int] = None
    param0: Optional[int] = None
    unlock: Optional[int] = None
    unlockLevel: Optional[int] = None
    icon: Optional[str] = None
    name: Optional[str] = None
    tooltip: Optional[str] = None
    sortId: Optional[int] = None


class SimpleShopItemRow(StrictModel):
    id: int
    shopType: int
    treasureType: int
    param1: int
    costType: int
    costParam1: int
    quality: int


class SpecialItemShopRow(StrictModel):
    id: int
    price: int
    originPrice: int
    treasureType: int
    param1: int
    limit: int
    requiredLevel: int
    param0: Optional[int] = None


class MysteryShopItemTemplateRow(StrictModel):
    id: int
    treasureType: int
    param1: int
    color: int
    costType: int
    cost: int
    refreshUpperLevel: int
    upperVip: int
    originCostType: int
    originCost: int
    param0: Optional[int] = None
    refreshRatio: Optional[int] = None
    refreshLowerLevel: Optional[int] = None
    lowerVip: Optional[int] = None


class MysteryShopSpecialDayRow(StrictModel):
    id: int
    dayOffset: int
    type: int


class MysteryShopSpecialItemTemplateRow(StrictModel):
    id: int
    dayOffset: int
    treasureType: int
    param1: int
    quality: int
    costType: int
    cost: int
    originCostType: int
    originCost: int
    refreshTime: int
    duration: int
    param0: Optional[int] = None
    recommended: Optional[bool] = None


class ExchangeLeftRow(StrictModel):
    id: int
    treasureType: int
    param1: int
    param0: Optional[int] = None


class ExchangeRightRow(StrictModel):
    id: int
    param1: int
    treasureType: Optional[int] = None
    param0: Optional[int] = None


class ExchangeShopRow(StrictModel):
    id: int
    num: int
    wave: int
    level: Optional[int] = None
    lefts: list[ExchangeLeftRow]
    right: ExchangeRightRow


class VipDailyShopRow(StrictModel):
    id: int
    idItem: int
    treasureType: int
    param1: int
    price: int
    originalPrice: int
    quality: int
    vipLevel: Optional[int] = None


class PracticeExchangeGoldRow(StrictModel):
    times: int
    gold: int


class PracticeExchangeRow(StrictModel):
    level: int
    exp: int
    practice: int
    practiceGold: int


class PracticeMoneyExchangeRow(StrictModel):
    id: int
    level: int
    times: int
    money: int
    practice: int


class GodYieldRow(StrictModel):
    level: int
    stone: int


class GodBonusRow(StrictModel):
    stone: int
    stoneRank: int
    levelDown: Optional[int] = None
    idTroop: Optional[int] = None


class DepotSlotRow(StrictModel):
    slot: int
    gold: int


class BuyTemplateRow(StrictModel):
    id: int
    countMax: int
    gold: int
    type: Optional[int] = None
    countMin: Optional[int] = None


class HighStoneBuyTemplateRow(StrictModel):
    idTimes: int
    gold: int


class BuyChallengeGoldCostRow(StrictModel):
    times: int
    gold: int


class BuyGeneralSlotCostRow(StrictModel):
    slot: int
    gold: int


class BuyPatrolSlotRow(StrictModel):
    slot: int
    cost: int


class VipTemplateRow(StrictModel):
    level: int
    gold: int
    changeGoldTimes: int
    changeGoldMode: int
    staminaBuyTimes: int
    energyBuyTimes: int
    challengeBuyTimes: int
    trainingTimes: int
    patrolTimes: int
    spiritTrainingTimes: int
    godHarvestTimes: int
    goldenChantharvestTimes: int
    graveBuyTimes: int
    sealmonsterRefreshTimes: int
    puzzleTimes: int
    resourceBuyTimes: int
    buildingCdLimit: int
    generalSlot: int
    trainingSlot: int
    enchantIncdTime: int
    enchantMode: int
    desc: Optional[str] = None
    extras: dict[str, Any] = {}


class VipDailyGiftRow(StrictModel):
    id: int
    treasureType: int
    param1: int
    vipLevel: Optional[int] = None


class VipLevelPatchRow(StrictModel):
    vipLevel: int
    patch1Type: int
    patch1Param1: int
    patch2Type: int
    patch2Param1: int
    patch1Param0: Optional[int] = None
    patch2Param0: Optional[int] = None


class VipRewardNewsRow(StrictModel):
    id: int
    vipLevel: int
    treasureType: int
    param1: int
    param0: Optional[int] = None


class VipRewardRow(StrictModel):
    id: int
    vipLevel: int
    treasureType: int
    param1: int


class Wp7TablesModel(StrictModel):
    version: int
    sourceSummary: dict[str, int]
    treasureTypes: list[TreasureTypeRow]
    shops: list[ShopRow]
    simpleShopItems: list[SimpleShopItemRow]
    specialItemShops: list[SpecialItemShopRow]
    mysteryShopItemTemplates: list[MysteryShopItemTemplateRow]
    mysteryShopSpecialDays: list[MysteryShopSpecialDayRow]
    mysteryShopSpecialItemTemplates: list[MysteryShopSpecialItemTemplateRow]
    exchangeShops: list[ExchangeShopRow]
    vipDailyShops: list[VipDailyShopRow]
    practiceExchangeGolds: list[PracticeExchangeGoldRow]
    practiceExchanges: list[PracticeExchangeRow]
    practiceMoneyExchanges: list[PracticeMoneyExchangeRow]
    godYields: list[GodYieldRow]
    godBonuss: list[GodBonusRow]
    depotSlots: list[DepotSlotRow]
    buyTemplates: list[BuyTemplateRow]
    highStoneBuyTemplates: list[HighStoneBuyTemplateRow]
    buyChallengeGoldCosts: list[BuyChallengeGoldCostRow]
    buyGeneralSlotCosts: list[BuyGeneralSlotCostRow]
    buyPatrolSlots: list[BuyPatrolSlotRow]
    vipTemplates: list[VipTemplateRow]
    vipDailyGifts: list[VipDailyGiftRow]
    vipLevelPatchs: list[VipLevelPatchRow]
    vipRewardsNews: list[VipRewardNewsRow]
    vipRewardss: list[VipRewardRow]


def _opt_int(row: dict[str, Any], key: str) -> Optional[int]:
    value = row.get(key)
    return int(value) if value is not None else None


def _int(row: dict[str, Any], key: str, default: int = 0) -> int:
    value = row.get(key)
    return int(value) if value is not None else default


def _opt_str(row: dict[str, Any], key: str) -> Optional[str]:
    value = row.get(key)
    return str(value) if value is not None else None


def _camel(key: str) -> str:
    parts = key.split("_")
    return parts[0] + "".join(part[:1].upper() + part[1:] for part in parts[1:])


VIP_TEMPLATE_KNOWN = {
    "level": "level",
    "gold": "gold",
    "changegold_times": "changeGoldTimes",
    "changegold_mode": "changeGoldMode",
    "stamina_buy_times": "staminaBuyTimes",
    "energy_buy_times": "energyBuyTimes",
    "challenge_buy_times": "challengeBuyTimes",
    "training_times": "trainingTimes",
    "patrol_times": "patrolTimes",
    "spirit_training_times": "spiritTrainingTimes",
    "godharvest_times": "godHarvestTimes",
    "goldenchantharvest_times": "goldenChantharvestTimes",
    "grave_buy_times": "graveBuyTimes",
    "sealmonster_refresh_times": "sealmonsterRefreshTimes",
    "puzzle_times": "puzzleTimes",
    "resource_buy_times": "resourceBuyTimes",
    "building_cd_limit": "buildingCdLimit",
    "general_slot": "generalSlot",
    "training_slot": "trainingSlot",
    "enchant_incd_time": "enchantIncdTime",
    "enchant_mode": "enchantMode",
    "desc": "desc",
}

VIP_TEMPLATE_DEFAULTS: dict[str, Any] = {
    "level": 0,
    "gold": 0,
    "changeGoldTimes": 0,
    "changeGoldMode": 1,
    "staminaBuyTimes": 0,
    "energyBuyTimes": 0,
    "challengeBuyTimes": 0,
    "trainingTimes": 0,
    "patrolTimes": 0,
    "spiritTrainingTimes": 0,
    "godHarvestTimes": 1,
    "goldenChantharvestTimes": 0,
    "graveBuyTimes": 0,
    "sealmonsterRefreshTimes": 0,
    "puzzleTimes": 0,
    "resourceBuyTimes": 0,
    "buildingCdLimit": 0,
    "generalSlot": 0,
    "trainingSlot": 0,
    "enchantIncdTime": 0,
    "enchantMode": 0,
}


def _build_vip_templates(rows: list[dict[str, Any]]) -> list[VipTemplateRow]:
    out: list[VipTemplateRow] = []
    for row in sorted(rows, key=lambda r: _int(r, "level", 0)):
        values: dict[str, Any] = dict(VIP_TEMPLATE_DEFAULTS)
        extras: dict[str, Any] = {}
        for raw_key, raw_value in row.items():
            mapped = VIP_TEMPLATE_KNOWN.get(raw_key)
            if mapped is not None:
                if raw_key == "desc":
                    values[mapped] = _opt_str(row, raw_key)
                elif raw_value is not None:
                    values[mapped] = int(raw_value)
            else:
                extras[_camel(raw_key)] = raw_value
        desc = values.pop("desc", None)
        out.append(VipTemplateRow(**values, desc=desc, extras=dict(sorted(extras.items()))))
    return out


def build_wp7_model(src: dict[str, list[dict[str, Any]]]) -> Wp7TablesModel:
    for table in WP7_TABLES:
        if table not in src:
            raise KeyError(f"缺少原版表: {table}")

    treasure_types = [
        TreasureTypeRow(
            id=_int(row, "id"),
            name=str(row.get("name", "")),
            kind=_int(row, "type", 0),
            desc=_opt_str(row, "desc"),
            param0Type=_opt_str(row, "param0_type"),
            param1Type=_opt_str(row, "param1_type"),
            tableName=_opt_str(row, "table_name"),
        )
        for row in src["treasure_types"]
        if row.get("id") is not None
    ]
    treasure_types.sort(key=lambda r: r.id)

    shops = [
        ShopRow(
            id=_int(row, "id"),
            treasureType=_int(row, "idtreasure_type"),
            param1=_int(row, "param1"),
            costType=_int(row, "cost_type"),
            cost=_int(row, "cost"),
            category=_opt_int(row, "category"),
            subCategory=_opt_int(row, "sub_category"),
            param0=_opt_int(row, "param0"),
            unlock=_opt_int(row, "unlock"),
            unlockLevel=_opt_int(row, "unlock_level"),
            icon=_opt_str(row, "icon"),
            name=_opt_str(row, "name"),
            tooltip=_opt_str(row, "tooltip"),
            sortId=_opt_int(row, "sortid"),
        )
        for row in src["shops"]
    ]
    shops.sort(key=lambda r: r.id)

    simple = [
        SimpleShopItemRow(
            id=_int(row, "id"),
            shopType=_int(row, "shop_type"),
            treasureType=_int(row, "treasure_type"),
            param1=_int(row, "param1"),
            costType=_int(row, "cost_type"),
            costParam1=_int(row, "cost_param1"),
            quality=_int(row, "quality"),
        )
        for row in src["simple_shop_items"]
    ]
    simple.sort(key=lambda r: r.id)

    special = [
        SpecialItemShopRow(
            id=_int(row, "id"),
            price=_int(row, "price"),
            originPrice=_int(row, "origin_price"),
            treasureType=_int(row, "treasure_type"),
            param1=_int(row, "param1"),
            limit=_int(row, "limit"),
            requiredLevel=_int(row, "required_level"),
            param0=_opt_int(row, "param0"),
        )
        for row in src["special_item_shops"]
    ]
    special.sort(key=lambda r: r.id)

    mystery_templates = [
        MysteryShopItemTemplateRow(
            id=_int(row, "id"),
            treasureType=_int(row, "idtreasure_type"),
            param1=_int(row, "param1"),
            color=_int(row, "color"),
            costType=_int(row, "cost_type"),
            cost=_int(row, "cost"),
            refreshUpperLevel=_int(row, "refresh_upper_level", 110),
            upperVip=_int(row, "upper_vip", 20),
            originCostType=_int(row, "origin_cost_type"),
            originCost=_int(row, "origin_cost"),
            param0=_opt_int(row, "param0"),
            refreshRatio=_opt_int(row, "refresh_ratio"),
            refreshLowerLevel=_opt_int(row, "refresh_lower_level"),
            lowerVip=_opt_int(row, "lower_vip"),
        )
        for row in src["mystery_shop_item_templates"]
    ]
    mystery_templates.sort(key=lambda r: r.id)

    special_days = [
        MysteryShopSpecialDayRow(id=_int(row, "id"), dayOffset=_int(row, "day_offset"), type=_int(row, "type"))
        for row in src["mystery_shop_special_days"]
    ]
    special_days.sort(key=lambda r: (r.dayOffset, r.id))

    special_items = [
        MysteryShopSpecialItemTemplateRow(
            id=_int(row, "id"),
            dayOffset=_int(row, "day_offset"),
            treasureType=_int(row, "idtreasure_type"),
            param1=_int(row, "param1"),
            quality=_int(row, "quality"),
            costType=_int(row, "cost_type"),
            cost=_int(row, "cost"),
            originCostType=_int(row, "origin_cost_type"),
            originCost=_int(row, "origin_cost"),
            refreshTime=_int(row, "refresh_time"),
            duration=_int(row, "duration"),
            param0=_opt_int(row, "param0"),
            recommended=True if row.get("recommended") else None,
        )
        for row in src["mystery_shop_special_item_templates"]
    ]
    special_items.sort(key=lambda r: (r.dayOffset, r.id))

    lefts_by_shop: dict[int, list[ExchangeLeftRow]] = {}
    for row in src["exchange_shop_item_lefts"]:
        shop_id = _int(row, "idexchangeshop")
        lefts_by_shop.setdefault(shop_id, []).append(
            ExchangeLeftRow(
                id=_int(row, "id"),
                treasureType=_int(row, "idtreasure_type"),
                param1=_int(row, "param1"),
                param0=_opt_int(row, "param0"),
            )
        )
    rights_by_shop: dict[int, ExchangeRightRow] = {}
    for row in src["exchange_shop_item_rights"]:
        shop_id = _int(row, "idexchangeshop")
        rights_by_shop[shop_id] = ExchangeRightRow(
            id=_int(row, "id"),
            param1=_int(row, "param1"),
            treasureType=_opt_int(row, "idtreasure_type"),
            param0=_opt_int(row, "param0"),
        )
    exchange_shops: list[ExchangeShopRow] = []
    for row in sorted(src["exchange_shops"], key=lambda r: _int(r, "id")):
        shop_id = _int(row, "id")
        right = rights_by_shop.get(shop_id)
        if right is None:
            raise KeyError(f"exchange_shop_item_rights 缺少 idexchangeshop={shop_id}")
        lefts = sorted(lefts_by_shop.get(shop_id, []), key=lambda r: r.id)
        if not lefts:
            raise KeyError(f"exchange_shop_item_lefts 缺少 idexchangeshop={shop_id}")
        exchange_shops.append(
            ExchangeShopRow(
                id=shop_id,
                num=_int(row, "num", 1),
                wave=_int(row, "wave", 1),
                level=_opt_int(row, "level"),
                lefts=lefts,
                right=right,
            )
        )

    vip_daily_shops = [
        VipDailyShopRow(
            id=_int(row, "id"),
            idItem=_int(row, "iditem", 1),
            treasureType=_int(row, "treasure_type"),
            param1=_int(row, "param1"),
            price=_int(row, "price"),
            originalPrice=_int(row, "original_price"),
            quality=_int(row, "quality"),
            vipLevel=_opt_int(row, "vip_level"),
        )
        for row in src["vip_daily_shops"]
    ]
    vip_daily_shops.sort(key=lambda r: r.id)

    practice_golds = sorted(
        (
            PracticeExchangeGoldRow(times=_int(row, "times"), gold=_int(row, "gold"))
            for row in src["practice_exchange_golds"]
        ),
        key=lambda r: r.times,
    )
    practice_exchanges = sorted(
        (
            PracticeExchangeRow(
                level=_int(row, "level"),
                exp=_int(row, "exp"),
                practice=_int(row, "practice"),
                practiceGold=_int(row, "practice_gold"),
            )
            for row in src["practice_exchanges"]
        ),
        key=lambda r: r.level,
    )
    practice_money = sorted(
        (
            PracticeMoneyExchangeRow(
                id=_int(row, "id"),
                level=_int(row, "level"),
                times=_int(row, "times"),
                money=_int(row, "money"),
                practice=_int(row, "practice"),
            )
            for row in src["practice_money_exchanges"]
        ),
        key=lambda r: (r.level, r.times, r.id),
    )

    god_yields = sorted(
        (GodYieldRow(level=_int(row, "level"), stone=_int(row, "stone")) for row in src["god_yields"]),
        key=lambda r: r.level,
    )
    god_bonuss = [
        GodBonusRow(
            stone=_int(row, "stone"),
            stoneRank=_int(row, "stone_rank"),
            levelDown=_opt_int(row, "level_down"),
            idTroop=_opt_int(row, "idtroop"),
        )
        for row in src["god_bonuss"]
    ]

    depot_slots = sorted(
        (DepotSlotRow(slot=_int(row, "slot"), gold=_int(row, "gold")) for row in src["depot_slots"]),
        key=lambda r: r.slot,
    )
    buy_templates = sorted(
        (
            BuyTemplateRow(
                id=_int(row, "id"),
                countMax=_int(row, "count_max"),
                gold=_int(row, "gold"),
                type=_opt_int(row, "type"),
                countMin=_opt_int(row, "count_min"),
            )
            for row in src["buy_templates"]
        ),
        key=lambda r: r.id,
    )
    high_stone = sorted(
        (
            HighStoneBuyTemplateRow(idTimes=_int(row, "idtimes"), gold=_int(row, "gold"))
            for row in src["high_stone_buy_templates"]
        ),
        key=lambda r: r.idTimes,
    )
    challenge_costs = sorted(
        (
            BuyChallengeGoldCostRow(times=_int(row, "times"), gold=_int(row, "gold"))
            for row in src["buy_challenge_gold_costs"]
        ),
        key=lambda r: r.times,
    )
    general_slot_costs = sorted(
        (
            BuyGeneralSlotCostRow(slot=_int(row, "slot"), gold=_int(row, "gold"))
            for row in src["buy_general_slot_costs"]
        ),
        key=lambda r: r.slot,
    )
    patrol_slots = sorted(
        (
            BuyPatrolSlotRow(slot=_int(row, "slot"), cost=_int(row, "cost"))
            for row in src["buy_patrol_slots"]
        ),
        key=lambda r: r.slot,
    )

    vip_templates = _build_vip_templates(src["vip_templates"])
    vip_daily_gifts = sorted(
        (
            VipDailyGiftRow(
                id=_int(row, "id"),
                treasureType=_int(row, "treasure_type"),
                param1=_int(row, "param1"),
                vipLevel=_opt_int(row, "viplevel"),
            )
            for row in src["vip_daily_gifts"]
        ),
        key=lambda r: r.id,
    )
    vip_level_patchs = sorted(
        (
            VipLevelPatchRow(
                vipLevel=_int(row, "viplevel"),
                patch1Type=_int(row, "patch1_type"),
                patch1Param1=_int(row, "patch1_param1"),
                patch2Type=_int(row, "patch2_type"),
                patch2Param1=_int(row, "patch2_param1"),
                patch1Param0=_opt_int(row, "patch1_param0"),
                patch2Param0=_opt_int(row, "patch2_param0"),
            )
            for row in src["vip_level_patchs"]
        ),
        key=lambda r: r.vipLevel,
    )
    vip_rewards_news = sorted(
        (
            VipRewardNewsRow(
                id=_int(row, "id"),
                vipLevel=_int(row, "vip_level"),
                treasureType=_int(row, "idtreasure_type"),
                param1=_int(row, "param1"),
                param0=_opt_int(row, "param0"),
            )
            for row in src["vip_rewards_news"]
        ),
        key=lambda r: r.id,
    )
    vip_rewardss = sorted(
        (
            VipRewardRow(
                id=_int(row, "id"),
                vipLevel=_int(row, "vip_level"),
                treasureType=_int(row, "idtreasure_type"),
                param1=_int(row, "param1"),
            )
            for row in src["vip_rewardss"]
        ),
        key=lambda r: r.id,
    )

    source_summary = {table: len(src[table]) for table in WP7_TABLES}

    return Wp7TablesModel(
        version=1,
        sourceSummary=source_summary,
        treasureTypes=treasure_types,
        shops=shops,
        simpleShopItems=simple,
        specialItemShops=special,
        mysteryShopItemTemplates=mystery_templates,
        mysteryShopSpecialDays=special_days,
        mysteryShopSpecialItemTemplates=special_items,
        exchangeShops=exchange_shops,
        vipDailyShops=vip_daily_shops,
        practiceExchangeGolds=practice_golds,
        practiceExchanges=practice_exchanges,
        practiceMoneyExchanges=practice_money,
        godYields=god_yields,
        godBonuss=god_bonuss,
        depotSlots=depot_slots,
        buyTemplates=buy_templates,
        highStoneBuyTemplates=high_stone,
        buyChallengeGoldCosts=challenge_costs,
        buyGeneralSlotCosts=general_slot_costs,
        buyPatrolSlots=patrol_slots,
        vipTemplates=vip_templates,
        vipDailyGifts=vip_daily_gifts,
        vipLevelPatchs=vip_level_patchs,
        vipRewardsNews=vip_rewards_news,
        vipRewardss=vip_rewardss,
    )


def extract_wp7_tables(source_dir: Path | None, out_path: Path) -> tuple[Wp7TablesModel, bool]:
    origin = resolve_origin_dir(source_dir)
    src: dict[str, list[dict[str, Any]]] = {
        table: load_table(table, origin) for table in WP7_TABLES
    }
    model = build_wp7_model(src)
    text = json.dumps(model.model_dump(exclude_none=True), ensure_ascii=False, indent=2) + "\n"
    changed = True
    if out_path.exists():
        changed = out_path.read_text(encoding="utf-8") != text
    if changed:
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(text, encoding="utf-8")
    return model, changed


def main() -> int:
    parser = argparse.ArgumentParser(description="提取 WP7 多商店/经济配置表到 data/tables/seed/wp7-shops-economy.json")
    parser.add_argument(
        "--pkl",
        type=Path,
        default=None,
        help="已解码 device JSON 目录（默认 js-origin/extracted/tables/device）",
    )
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT_PATH)
    args = parser.parse_args()

    model, changed = extract_wp7_tables(args.pkl, args.out)
    sys.stdout.reconfigure(encoding="utf-8")
    print(
        "[extract_wp7_shops_economy] 提取成功:",
        json.dumps(
            {
                "changed": changed,
                "tables": len(model.sourceSummary),
                "shops": len(model.shops),
                "mysteryTemplates": len(model.mysteryShopItemTemplates),
                "mysterySpecialDays": len(model.mysteryShopSpecialDays),
                "mysterySpecialItems": len(model.mysteryShopSpecialItemTemplates),
                "exchangeShops": len(model.exchangeShops),
                "vipDailyShops": len(model.vipDailyShops),
                "practiceMoneyExchanges": len(model.practiceMoneyExchanges),
                "godYields": len(model.godYields),
                "depotSlots": len(model.depotSlots),
                "vipTemplates": len(model.vipTemplates),
                "out": str(args.out),
            },
            ensure_ascii=False,
        ),
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
