#!/usr/bin/env python3
"""
Phase 7.5 Wave 5 幂等数据迁移脚本：
从 E:\\google\\workspace\\js\\raw_assets\\_decoded_tables.pkl（只读）全量迁移并结构化：
  1. data/tables/seed/p7-progression.json  （兵书 83 + 武将升阶 165/18 + 神将星盘 9/450）
  2. data/tables/seed/p7-guild-nation.json （军团 16 表核心 + 国家战 官渡之战 47 城/61 连线/13 战卡）
  3. data/tables/seed/p7-pvp-coop.json     （天梯 + 乱斗 + 团战 47 城 + 突袭 10 关 + 营救 12 关）
"""
import json
import os
import pickle

PKL_PATH = r"E:\google\workspace\js\raw_assets\_decoded_tables.pkl"
SEED_DIR = r"E:\google\workspace\js\js-next\data\tables\seed"


def write_json_idempotent(path: str, data) -> bool:
    serialized = json.dumps(data, ensure_ascii=False, indent=2) + "\n"
    if os.path.exists(path):
        with open(path, "r", encoding="utf-8") as f:
            if f.read() == serialized:
                return False
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(serialized)
    return True


def clean_row(row: dict) -> dict:
    return {k: v for k, v in row.items() if v is not None}


def main():
    with open(PKL_PATH, "rb") as f:
        tables = pickle.load(f)

    # 1. Wave 5A: 养成深度（兵书 + 升阶 + 神将星盘）
    books = [
        {
            "id": f"book_{r.get('id', i)}",
            "origId": r.get("id", i),
            "paramType": r.get("param_type1", 0),
            "bonusValue": r.get("param1", 0),
            "enemyId": r.get("enemyid", 0),
            "unlockLevel": r.get("level", 1),
            "generalLimit": r.get("gennum", 1),
        }
        for i, r in enumerate(tables.get("general_book_templates", []), 1)
    ]

    shengjie_templates = [
        {
            "id": f"sj_tpl_{r.get('upgrade_start_id', i)}",
            "startId": r.get("upgrade_start_id", 0),
            "maxId": r.get("upgrade_max_id", 0),
            "cardRank": r.get("card_rank", 1),
            "cardNameId": r.get("card_name", 0),
            "cardIcon": r.get("card_icon", 0),
            "colorId": r.get("color_id", 1),
        }
        for i, r in enumerate(tables.get("general_shengjie_templates", []), 1)
    ]

    shengjie_resonances = [
        {
            "id": f"sj_all_{r.get('id', i)}",
            "shengjieLevel": r.get("shengjie_level", 1),
            "needCount": r.get("neednum", 1),
            "statType": r.get("type", "spec_hp"),
            "bonusValue": r.get("param", 0),
        }
        for i, r in enumerate(tables.get("general_shengjie_alls", []), 1)
    ]

    divine_trees = [
        {
            "id": f"divine_tree_{r.get('id', i)}",
            "origId": r.get("id", i),
            "origin": r.get("origin", 0),
            "treeId": r.get("treeid", i),
            "startId": r.get("start_id", 1),
            "maxId": r.get("max_id", 50),
            "icon": r.get("icon", ""),
            "zi": r.get("zi", ""),
        }
        for i, r in enumerate(tables.get("divine_general_star_starts", []), 1)
    ]

    divine_stars = [
        {
            "id": f"divine_star_{r.get('id', i)}",
            "origId": r.get("id", i),
            "spec": r.get("spec", "spec_attack"),
            "param": r.get("param", 0),
            "skillPointCost": r.get("skill_point", 0),
            "powerValue": r.get("value", 0),
        }
        for i, r in enumerate(tables.get("divine_general_stars", []), 1)
    ]

    progression = {
        "schemaVersion": 1,
        "summary": {
            "books": len(books),
            "shengjieTemplates": len(shengjie_templates),
            "shengjieResonances": len(shengjie_resonances),
            "shengjieUpgradeRows": len(tables.get("general_shengjies", [])),
            "divineTrees": len(divine_trees),
            "divineStars": len(divine_stars),
        },
        "bookCopySettings": clean_row(tables["tech_book_copy_settings"][0]) if tables.get("tech_book_copy_settings") else {},
        "books": books,
        "shengjie": {
            "templates": shengjie_templates,
            "resonances": shengjie_resonances,
            "sets": [clean_row(r) for r in tables.get("general_shengjie_sets", [])],
            "lotteryCosts": [clean_row(r) for r in tables.get("general_shengjie_lottery_costs", [])],
        },
        "divineStarBoard": {
            "trees": divine_trees,
            "stars": divine_stars,
        },
    }

    # 2. Wave 5B: 军团 + 国家战
    guild_nation = {
        "schemaVersion": 1,
        "guild": {
            "campaigns": [clean_row(r) for r in tables.get("guild_campaigns", [])],
            "bosses": [clean_row(r) for r in tables.get("guild_campaign_bosss", [])],
            "techs": [clean_row(r) for r in tables.get("guild_tech_templates", [])],
            "shops": [clean_row(r) for r in tables.get("guild_shops", [])],
            "classes": [clean_row(r) for r in tables.get("guild_classs", [])],
            "salaryMods": [clean_row(r) for r in tables.get("guild_salary_mods", [])],
        },
        "nation": {
            "maps": [clean_row(r) for r in tables.get("nation_maps", [])],
            "cities": [clean_row(r) for r in tables.get("nation_city_templates", [])],
            "neighbors": [clean_row(r) for r in tables.get("nation_city_neighbors", [])],
            "cards": [clean_row(r) for r in tables.get("nation_card_templates", [])],
            "eventTemplates": [clean_row(r) for r in tables.get("nation_event_templates", [])],
            "killBonuses": [clean_row(r) for r in tables.get("nation_kill_bonuss", [])],
            "rankChests": [clean_row(r) for r in tables.get("nation_rank_chests", [])],
        },
    }

    # 3. Wave 5C: 天梯 + 乱斗 + 团战 + 突袭 + 营救
    pvp_coop = {
        "schemaVersion": 1,
        "ladder": {
            "rankTiers": [clean_row(r) for r in tables.get("ladder_bonusrank_templates", [])],
            "rankingBonuses": [clean_row(r) for r in tables.get("ladder_ranking_bonuss", [])],
            "streakBonuses": [clean_row(r) for r in tables.get("ladder_consecutive_win_bonuss", [])],
            "staminaRecovers": [clean_row(r) for r in tables.get("ladder_stamina_recovers", [])],
        },
        "brawl": {
            "heartenings": [clean_row(r) for r in tables.get("brawl_heartenings", [])],
            "rankBonuses": [clean_row(r) for r in tables.get("brawl_rank_bonuss", [])],
            "streakBonuses": [clean_row(r) for r in tables.get("brawl_streak_spiritbonuss", [])],
            "winBonuses": [clean_row(r) for r in tables.get("brawl_win_spiritbonuss", [])],
        },
        "teamfight": {
            "maps": [clean_row(r) for r in tables.get("teamfight_maps", [])],
            "cities": [clean_row(r) for r in tables.get("teamfight_city_templates", [])],
            "neighbors": [clean_row(r) for r in tables.get("teamfight_city_neighbors", [])],
            "buffers": [clean_row(r) for r in tables.get("teamfight_buffers", [])],
            "turrets": [clean_row(r) for r in tables.get("teamfight_turrets", [])],
            "shops": [clean_row(r) for r in tables.get("teamfight_shops", [])],
        },
        "assault": {
            "levels": [clean_row(r) for r in tables.get("assault_stronghold_levels", [])],
            "monsters": [clean_row(r) for r in tables.get("assault_stronghold_monsters", [])],
        },
        "rescue": {
            "settings": clean_row(tables["rescue_settingss"][0]) if tables.get("rescue_settingss") else {},
            "quests": [clean_row(r) for r in tables.get("rescue_quest_templates", [])],
            "npcs": [clean_row(r) for r in tables.get("rescue_quest_npcs", [])],
        },
    }

    c1 = write_json_idempotent(os.path.join(SEED_DIR, "p7-progression.json"), progression)
    c2 = write_json_idempotent(os.path.join(SEED_DIR, "p7-guild-nation.json"), guild_nation)
    c3 = write_json_idempotent(os.path.join(SEED_DIR, "p7-pvp-coop.json"), pvp_coop)

    print(
        json.dumps(
            {
                "changed": {"p7-progression": c1, "p7-guild-nation": c2, "p7-pvp-coop": c3},
                "counts": {
                    "books": len(books),
                    "shengjieTemplates": len(shengjie_templates),
                    "shengjieResonances": len(shengjie_resonances),
                    "divineTrees": len(divine_trees),
                    "divineStars": len(divine_stars),
                    "guildCampaigns": len(guild_nation["guild"]["campaigns"]),
                    "guildTechs": len(guild_nation["guild"]["techs"]),
                    "nationCities": len(guild_nation["nation"]["cities"]),
                    "nationCards": len(guild_nation["nation"]["cards"]),
                    "ladderTiers": len(pvp_coop["ladder"]["rankTiers"]),
                    "brawlRanks": len(pvp_coop["brawl"]["rankBonuses"]),
                    "teamfightCities": len(pvp_coop["teamfight"]["cities"]),
                    "assaultLevels": len(pvp_coop["assault"]["levels"]),
                    "rescueQuests": len(pvp_coop["rescue"]["quests"]),
                },
            },
            ensure_ascii=False,
        )
    )


if __name__ == "__main__":
    main()
