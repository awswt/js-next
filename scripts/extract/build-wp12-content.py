#!/usr/bin/env python3
"""
WP12 内容与主城经营配置提取脚本（确定性、只读原版解码表）。

输入：`<workspace>/raw_assets/_decoded_tables.pkl`（只读，不修改）
输出：`data/tables/seed/wp12-content.json`

覆盖 WP12 的 42 张原表（见 `WP12_TABLES`），按领域分组输出为紧凑 JSON：
- treasureCodex  puzzle_params / puzzle_templates / puzzle_treasures
- guides         new_system_tips / new_system_tip_icons / newbie_helps / quotes / newhints
- storyTriggers  scenario_triggers / scenario_types + 从 scenario_sections、scenarios 派生的触发器绑定
- city           buildings 及其 19 张城建表 + 城市事件 7 表 + 主城妖魔/巡查路线/好友交互掉落
- patrol         patrol_events / area_patrol_bonuss / managather_specialcardss（含翻牌规则）
- treasureKinds  BASE 表 treasure_types 的只读解码索引（用于把原版奖励 type 还原为名称/语义）

`meta.tableCounts` 记录 42 张原表的真实行数（来自 pkl），`meta.missing` 记录 pkl 中缺失的表。
对稀疏表的空占位行（如 `{}`）会跳过并在 `meta.skippedRows` 中记账，绝不伪造行。

用法（在 js-next 根目录）：
  E:\\google\\workspace\\js\\.venv\\Scripts\\python.exe -X utf8 scripts/extract/build-wp12-content.py
可选 `--pkl PATH` / `--out PATH`；重复执行输出逐字节一致（sort_keys + 固定换行）。
"""
from __future__ import annotations

import argparse
import json
import os
import pickle
import re
from collections import defaultdict
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[2]


def _resolve_default_pkl() -> Path:
    """兼容主仓库（js-next/..）与 worktree（js/worktrees/<branch>/../..）两种布局。"""
    env_root = os.environ.get("JS_WORKSPACE_ROOT")
    candidates = [
        Path(env_root) / "raw_assets" / "_decoded_tables.pkl" if env_root else None,
        REPO_ROOT.parent / "raw_assets" / "_decoded_tables.pkl",
        REPO_ROOT.parents[1] / "raw_assets" / "_decoded_tables.pkl",
    ]
    for candidate in candidates:
        if candidate is not None and candidate.exists():
            return candidate
    return REPO_ROOT.parent / "raw_assets" / "_decoded_tables.pkl"


DEFAULT_PKL = _resolve_default_pkl()
DEFAULT_OUT = REPO_ROOT / "data" / "tables" / "seed" / "wp12-content.json"

WP12_TABLES: tuple[str, ...] = (
    "area_patrol_bonuss",
    "building_advances",
    "building_areas",
    "building_backups",
    "building_defaults",
    "building_drawing_drops",
    "building_floors",
    "building_havest_treasures",
    "building_havests",
    "building_interact_drops",
    "building_islands",
    "building_monster_types",
    "building_monsters",
    "building_products",
    "building_quests",
    "building_returns",
    "building_types",
    "building_unique_drawings",
    "building_upgrades",
    "buildings",
    "city_event_branchs",
    "city_event_building_distributes",
    "city_event_params",
    "city_event_results",
    "city_event_rewards",
    "city_event_stages",
    "city_events",
    "managather_specialcardss",
    "monster_walk_routes",
    "new_system_tip_icons",
    "new_system_tips",
    "newbie_helps",
    "newhints",
    "patrol_events",
    "puzzle_params",
    "puzzle_templates",
    "puzzle_treasures",
    "quotes",
    "scenario_sections",
    "scenario_triggers",
    "scenario_types",
    "scenarios",
)

# 粘连列名（无下划线）的规范化映射
SPECIAL_KEY_MAP: dict[str, str] = {
    "idbuilding": "idBuilding",
    "idisland": "idIsland",
    "idtroop": "idTroop",
    "idcampaign": "idCampaign",
    "idskill": "idSkill",
    "idscenario": "idScenario",
    "idscenario_type": "idScenarioType",
    "idicon": "idIcon",
    "idproduct1": "idProduct1",
    "idproduct1_count": "idProduct1Count",
    "idarea": "idArea",
    "idcity_event": "idCityEvent",
    "idtreasure_type": "idTreasureType",
    "idgeneral_template": "idGeneralTemplate",
    "idcity_event_result": "idCityEventResult",
    "tiptype": "tipType",
    "chapterpoint": "chapterPoint",
    "goldcost": "goldCost",
    "goldcosts": "goldCosts",
    "npc_icon": "npcIcon",
    "asset_name": "assetName",
    "npc_desc": "npcDesc",
    "random_weight": "randomWeight",
    "route_type": "routeType",
    "specialcards_name": "name",
    "drawed_cards": "drawedCards",
    "award_kind": "awardKind",
    "award_value": "awardValue",
    "award_kind1": "awardKind1",
    "award_kind2": "awardKind2",
    "award_formulation1": "awardFormula1",
    "award_formulation2": "awardFormula2",
    "award_value1": "awardValue1",
    "award_value2": "awardValue2",
    "fight_difficulty1": "fightDifficulty1",
    "fight_difficulty2": "fightDifficulty2",
    "desc_simple": "descSimple",
    "desc_detail": "descDetail",
    "screen_type": "screenType",
}


def camel_key(key: str) -> str:
    if key in SPECIAL_KEY_MAP:
        return SPECIAL_KEY_MAP[key]
    if "_" not in key:
        return key
    head, *rest = key.split("_")
    return head + "".join(part[:1].upper() + part[1:] for part in rest if part)


def clean_row(row: dict[str, Any]) -> dict[str, Any]:
    """仅保留原始 JSON 标量列并规范列名；缺失/None 列直接省略（不补造默认值）。"""
    out: dict[str, Any] = {}
    for key in sorted(row):
        value = row[key]
        if value is None:
            continue
        if isinstance(value, (str, int, float, bool)):
            out[camel_key(key)] = value
    return out


def clean_table(rows: list[dict[str, Any]], *, require_any: bool = False) -> tuple[list[dict[str, Any]], int]:
    cleaned: list[dict[str, Any]] = []
    skipped = 0
    for row in rows:
        item = clean_row(row) if isinstance(row, dict) else {}
        if not item and require_any:
            skipped += 1
            continue
        cleaned.append(item)
    return cleaned, skipped


COLOR_TAG = re.compile(r"#c=[0-9a-fA-F]{6}")


def clean_text(text: str) -> str:
    out = COLOR_TAG.sub("", text.replace("\r\n", "\n").replace("\r", "\n"))
    return out.strip()


def parse_trigger_tokens(raw: str) -> list[dict[str, Any]]:
    """把 scenario_sections.triggers 的 `typeId:key[:extra],...` 解析为结构化绑定。"""
    tokens: list[dict[str, Any]] = []
    for chunk in raw.split(","):
        piece = chunk.strip()
        if not piece:
            continue
        parts = piece.split(":")
        try:
            type_id = int(parts[0])
        except (ValueError, IndexError):
            continue
        trigger_key = parts[1].strip() if len(parts) > 1 else ""
        extra = ":".join(parts[2:]).strip() if len(parts) > 2 else ""
        token: dict[str, Any] = {"triggerTypeId": type_id, "triggerKey": trigger_key}
        if extra:
            token["extra"] = extra
        tokens.append(token)
    return tokens


def build_payload(tables: dict[str, list[dict[str, Any]]]) -> dict[str, Any]:
    missing = [name for name in WP12_TABLES if name not in tables]
    table_counts = {name: (len(tables[name]) if name in tables else 0) for name in WP12_TABLES}
    skipped_rows: dict[str, int] = {}

    def table(name: str, *, require_any: bool = False) -> list[dict[str, Any]]:
        if name not in tables:
            return []
        rows, skipped = clean_table(tables[name], require_any=require_any)
        if skipped:
            skipped_rows[name] = skipped
        return rows

    # ---- 珍宝图鉴 / 拼图 ---------------------------------------------------
    puzzle_param_rows, _ = clean_table(tables.get("puzzle_params", []), require_any=True)
    puzzle_template_rows, _ = clean_table(tables.get("puzzle_templates", []), require_any=True)
    enrich_puzzle_templates(tables, puzzle_template_rows)
    puzzle_treasure_rows, _ = clean_table(tables.get("puzzle_treasures", []), require_any=True)
    treasure_codex = {
        "params": puzzle_param_rows[0] if puzzle_param_rows else None,
        "templates": puzzle_template_rows,
        "treasures": puzzle_treasure_rows,
    }

    # ---- 引导 / 名言 -------------------------------------------------------
    texts_by_id: dict[int, dict[str, Any]] = {}
    for row in tables.get("texts", []):
        if "id" in row:
            texts_by_id[int(row["id"])] = row

    quotes: list[dict[str, Any]] = []
    for row in tables.get("quotes", []):
        if "id" not in row:
            continue
        text_id = int(row.get("idtext", 0))
        source = texts_by_id.get(text_id, {})
        key = str(source.get("desc") or f"quote{row['id']}")
        text = clean_text(str(source.get("text_chs") or "")) or key
        quotes.append({"id": int(row["id"]), "textKey": key, "text": text})

    newhint_rows: list[dict[str, Any]] = []
    for row in tables.get("newhints", []):
        if "id" not in row or "desc" not in row:
            continue
        newhint_rows.append({"id": int(row["id"]), "key": str(row["desc"])})

    guides = {
        "systemTips": table("new_system_tips", require_any=True),
        "tipIcons": table("new_system_tip_icons", require_any=True),
        "newbieHelps": table("newbie_helps", require_any=True),
        "quotes": quotes,
        "newhints": newhint_rows,
    }

    # ---- 剧情 11 触发器 ----------------------------------------------------
    scenario_types = table("scenario_types", require_any=True)
    scenario_triggers = table("scenario_triggers", require_any=True)
    trigger_type_by_id = {int(t["id"]): str(t.get("type", "")) for t in scenario_triggers if "id" in t}
    type_by_id = {int(t["id"]): t for t in scenario_types if "id" in t}

    section_bindings: list[dict[str, Any]] = []
    empty_or_unparseable = 0
    for row in tables.get("scenario_sections", []):
        raw_triggers = str(row.get("triggers") or "").strip()
        if not raw_triggers:
            continue
        tokens = parse_trigger_tokens(raw_triggers)
        if not tokens:
            empty_or_unparseable += 1
            continue
        resolved = []
        for token in tokens:
            trigger_type = trigger_type_by_id.get(token["triggerTypeId"])
            if not trigger_type:
                continue
            item = {"triggerType": trigger_type, **token}
            resolved.append(item)
        if not resolved:
            empty_or_unparseable += 1
            continue
        binding: dict[str, Any] = {
            "sectionId": int(row.get("id", 0)),
            "scenarioId": int(row.get("idscenario", 0)),
            "content": clean_text(str(row.get("content") or "")),
            "layout": int(row.get("layout", 2)),
            "triggers": resolved,
        }
        if "idsection" in row:
            binding["section"] = int(row["idsection"])
        if "idgeneral_template" in row:
            binding["generalTemplateId"] = int(row["idgeneral_template"])
        section_bindings.append(binding)
    section_bindings.sort(key=lambda item: (item["sectionId"], item["scenarioId"]))

    level_scenarios: list[dict[str, Any]] = []
    special_scenarios: list[dict[str, Any]] = []
    for row in tables.get("scenarios", []):
        if "id" not in row:
            continue
        type_id = row.get("idscenario_type")
        type_info = type_by_id.get(int(type_id)) if type_id is not None else None
        type_name = str(type_info.get("name")) if type_info else None
        name = str(row["name"]) if row.get("name") is not None else None
        raw_level = str(row.get("param0") or "").strip()
        if type_name == "levelup" or (type_id == 2 and raw_level.isdigit()):
            # 仅保留真实等级阈值（<999）或带名字的等级剧情节点
            if raw_level.isdigit() and (int(raw_level) < 999 or name):
                level_scenarios.append(
                    {
                        "scenarioId": int(row["id"]),
                        "level": int(raw_level),
                        "name": name or f"level_{raw_level}",
                    }
                )
        if name:
            entry: dict[str, Any] = {"scenarioId": int(row["id"]), "name": name}
            if type_name:
                entry["type"] = type_name
            if type_id is not None:
                entry["typeId"] = int(type_id)
            special_scenarios.append(entry)
    level_scenarios.sort(key=lambda item: (item["level"], item["scenarioId"]))
    special_scenarios.sort(key=lambda item: item["scenarioId"])

    story_triggers = {
        "triggers": scenario_triggers,
        "types": scenario_types,
        "sectionBindings": section_bindings,
        "levelScenarios": level_scenarios,
        "specialScenarios": special_scenarios,
    }

    # ---- 主城 147 建筑 + 城市事件 + 妖魔/路线/好友交互 ---------------------
    harvest_rows, harvest_skipped = clean_table(tables.get("building_havests", []))
    # 无 id/times 的残行（{"cd": 3600}）无法对应具体建筑，跳过并记账
    valid_harvests = [r for r in harvest_rows if "id" in r and "times" in r]
    harvest_skipped += len(harvest_rows) - len(valid_harvests)
    special_card_rows, card_skipped = clean_table(tables.get("managather_specialcardss", []), require_any=True)
    city_event_param_rows, city_param_skipped = clean_table(tables.get("city_event_params", []), require_any=True)
    if harvest_skipped:
        skipped_rows["building_havests"] = harvest_skipped
    if card_skipped:
        skipped_rows["managather_specialcardss"] = card_skipped
    if city_param_skipped:
        skipped_rows["city_event_params"] = city_param_skipped

    city = {
        "buildings": table("buildings", require_any=True),
        "buildingTypes": table("building_types", require_any=True),
        "areas": table("building_areas", require_any=True),
        "islands": table("building_islands", require_any=True),
        "floors": table("building_floors", require_any=True),
        "defaults": table("building_defaults", require_any=True),
        "advances": table("building_advances", require_any=True),
        "upgrades": table("building_upgrades", require_any=True),
        "products": table("building_products", require_any=True),
        "harvests": valid_harvests,
        "harvestTreasures": table("building_havest_treasures", require_any=True),
        "quests": table("building_quests", require_any=True),
        "returns": table("building_returns", require_any=True),
        "uniqueDrawings": table("building_unique_drawings", require_any=True),
        "drawingDrops": table("building_drawing_drops", require_any=True),
        "backups": table("building_backups", require_any=True),
        "interactDrops": table("building_interact_drops", require_any=True),
        "monsters": table("building_monsters", require_any=True),
        "monsterTypes": table("building_monster_types", require_any=True),
        "walkRoutes": table("monster_walk_routes", require_any=True),
        "cityEvents": table("city_events", require_any=True),
        "cityEventStages": table("city_event_stages", require_any=True),
        "cityEventBranches": table("city_event_branchs", require_any=True),
        "cityEventResults": table("city_event_results", require_any=True),
        "cityEventRewards": table("city_event_rewards", require_any=True),
        "cityEventParams": city_event_param_rows,
        "cityEventDistributes": table("city_event_building_distributes", require_any=True),
    }

    # ---- 巡查 / 翻牌 -------------------------------------------------------
    patrol = {
        "events": table("patrol_events", require_any=True),
        "areaBonuses": table("area_patrol_bonuss", require_any=True),
        "specialCards": special_card_rows,
    }

    # ---- 原版 treasure_types 只读索引（BASE，用于奖励语义还原） ------------
    treasure_kinds: list[dict[str, Any]] = []
    for row in tables.get("treasure_types", []):
        if "id" not in row:
            continue
        item = clean_row(row)
        treasure_kinds.append(item)

    serialized_counts = {
        "puzzle_params": len(puzzle_param_rows),
        "puzzle_templates": len(puzzle_template_rows),
        "puzzle_treasures": len(puzzle_treasure_rows),
        "new_system_tips": len(guides["systemTips"]),
        "new_system_tip_icons": len(guides["tipIcons"]),
        "newbie_helps": len(guides["newbieHelps"]),
        "quotes": len(quotes),
        "newhints": len(newhint_rows),
        "scenario_triggers": len(scenario_triggers),
        "scenario_types": len(scenario_types),
        "scenario_sections_trigger_bindings": len(section_bindings),
        "scenarios_level_triggers": len(level_scenarios),
        "scenarios_named": len(special_scenarios),
        "buildings": len(city["buildings"]),
        "building_areas": len(city["areas"]),
        "building_islands": len(city["islands"]),
        "building_upgrades": len(city["upgrades"]),
        "building_products": len(city["products"]),
        "building_havests": len(city["harvests"]),
        "building_havest_treasures": len(city["harvestTreasures"]),
        "building_drawing_drops": len(city["drawingDrops"]),
        "building_interact_drops": len(city["interactDrops"]),
        "city_events": len(city["cityEvents"]),
        "city_event_stages": len(city["cityEventStages"]),
        "city_event_branchs": len(city["cityEventBranches"]),
        "city_event_results": len(city["cityEventResults"]),
        "city_event_rewards": len(city["cityEventRewards"]),
        "city_event_building_distributes": len(city["cityEventDistributes"]),
        "patrol_events": len(patrol["events"]),
        "area_patrol_bonuss": len(patrol["areaBonuses"]),
        "managather_specialcardss": len(patrol["specialCards"]),
        "treasure_kinds": len(treasure_kinds),
    }

    total_rows = sum(table_counts.values())
    meta = {
        "version": 1,
        "generatedBy": "scripts/extract/build-wp12-content.py",
        "source": "raw_assets/_decoded_tables.pkl",
        "tableCounts": table_counts,
        "totalTableRows": total_rows,
        "serializedCounts": serialized_counts,
        "skippedRows": skipped_rows,
        "unparsedTriggerStrings": empty_or_unparseable,
        "missing": missing,
        "derivedNotes": {
            "quotes": "quotes.idtext -> texts.id；textKey 取 texts.desc，text 取 texts.text_chs（原版文案已脱敏）",
            "storyTriggers": "scenario_sections 仅序列化带 triggers 的 78 段；scenarios 仅序列化等级/命名节点",
            "treasureKinds": "来自 BASE 表 treasure_types，仅作奖励语义解码的只读索引",
        },
    }

    return {
        "meta": meta,
        "treasureCodex": treasure_codex,
        "guides": guides,
        "storyTriggers": story_triggers,
        "city": city,
        "patrol": patrol,
        "treasureKinds": treasure_kinds,
    }


def enrich_puzzle_templates(tables: dict[str, list[dict[str, Any]]], rows: list[dict[str, Any]]) -> None:
    """关联原版将领、升阶将领与法宝表，补齐拼图模板的中文展示名与升级图标键。"""
    texts = {
        int(row["id"]): clean_text(str(row.get("text_chs") or ""))
        for row in tables.get("texts", [])
        if isinstance(row, dict) and "id" in row
    }
    generals = {
        int(row["id"]): row
        for row in tables.get("general_templates", [])
        if isinstance(row, dict) and "id" in row
    }
    shengjie_rows = [
        row for row in tables.get("general_shengjie_templates", []) if isinstance(row, dict)
    ]
    shengjie_by_origin = {
        int(row["origin_id"]): row
        for row in shengjie_rows
        if row.get("origin_id") is not None
    }
    artifacts = {
        int(row["idartifact_template"]): row
        for row in tables.get("artifact_forge_infos", [])
        if isinstance(row, dict) and row.get("idartifact_template") is not None
    }

    heroes_path = REPO_ROOT / "data" / "tables" / "seed" / "heroes.json"
    avatars_dir = REPO_ROOT / "apps" / "client" / "public" / "anime-heroes" / "avatars"
    available_avatars = (
        {p.stem for p in avatars_dir.glob("*.webp")} if avatars_dir.is_dir() else set()
    )
    heroes_by_name: dict[str, list[dict[str, Any]]] = defaultdict(list)
    if heroes_path.exists():
        raw_heroes = json.loads(heroes_path.read_text(encoding="utf-8"))
        hero_list = raw_heroes if isinstance(raw_heroes, list) else raw_heroes.get("heroes", [])
        for hero in hero_list:
            if isinstance(hero, dict) and hero.get("name") and hero.get("id"):
                heroes_by_name[str(hero["name"])].append(hero)

    quality_rank = {"GOD": 5, "RED": 4, "GOLD": 3, "PURPLE": 2, "BLUE": 1}

    def pick_hero_id(name: str) -> str | None:
        candidates = heroes_by_name.get(name, [])
        if not candidates:
            return None
        with_avatar = [h for h in candidates if str(h["id"]) in available_avatars]
        pool = with_avatar or candidates
        pool_sorted = sorted(
            pool,
            key=lambda h: (-quality_rank.get(str(h.get("quality", "")), 0), str(h["id"])),
        )
        return str(pool_sorted[0]["id"])

    for tpl in rows:
        kind = int(tpl.get("treasureType") or 0)
        p0 = tpl.get("param0")
        if kind == 36 and p0 is not None:
            art = artifacts.get(int(p0))
            if art and art.get("name"):
                tpl["displayName"] = clean_text(str(art["name"]))
            else:
                tpl["displayName"] = f"法宝 #{p0}"
            tpl["iconKind"] = "artifact"
            tpl["iconKey"] = "relic"
        elif kind == 56:
            tpl["displayName"] = "英雄帖"
            tpl["iconKind"] = "token"
            tpl["iconKey"] = "hero_token"
        elif kind == 53:
            tpl["displayName"] = "灵兽技能"
            tpl["iconKind"] = "spirit_skill"
            tpl["iconKey"] = "spirit_skill_money"
        elif kind == 0 and p0 is not None:
            p0_int = int(p0)
            gen = generals.get(p0_int)
            name: str | None = clean_text(str(gen.get("name") or "")) if gen else None
            if not name:
                sj = shengjie_by_origin.get(p0_int)
                if not sj:
                    sj = next(
                        (
                            row
                            for row in shengjie_rows
                            if int(row.get("upgrade_start_id") or 0)
                            <= p0_int
                            <= int(row.get("upgrade_max_id") or -1)
                        ),
                        None,
                    )
                if sj and sj.get("card_name") is not None:
                    name = texts.get(int(sj["card_name"])) or None
            if name:
                tpl["displayName"] = name
                hero_id = pick_hero_id(name)
                if hero_id:
                    tpl["iconKind"] = "hero"
                    tpl["iconKey"] = hero_id


def main() -> int:
    parser = argparse.ArgumentParser(description="Build deterministic WP12 content seed JSON.")
    parser.add_argument("--pkl", type=Path, default=DEFAULT_PKL)
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT)
    args = parser.parse_args()

    with args.pkl.open("rb") as handle:
        tables: dict[str, list[dict[str, Any]]] = pickle.load(handle)

    payload = build_payload(tables)
    text = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":")) + "\n"
    args.out.parent.mkdir(parents=True, exist_ok=True)
    existing = args.out.read_text(encoding="utf-8") if args.out.exists() else None
    if existing == text:
        print(f"[wp12] unchanged: {args.out} ({len(text.encode('utf-8'))} bytes)")
        return 0
    args.out.write_text(text, encoding="utf-8", newline="\n")
    print(f"[wp12] wrote: {args.out} ({len(text.encode('utf-8'))} bytes)")
    print(f"[wp12] tables={len(payload['meta']['tableCounts'])} rows={payload['meta']['totalTableRows']} missing={payload['meta']['missing']}")
    print(f"[wp12] serialized={json.dumps(payload['meta']['serializedCounts'], ensure_ascii=False, sort_keys=True)}")
    print(f"[wp12] skipped={payload['meta']['skippedRows']} unparsedTriggerStrings={payload['meta']['unparsedTriggerStrings']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
