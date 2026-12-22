#!/usr/bin/env python3
"""
WP10 装备套装/玄铁炼化 + 护符神铸 + 法宝 + 宝石符石 + 1,200 节点科技树
确定性提取脚本（只读 raw_assets/_decoded_tables.pkl，不触碰 raw_assets 与 data/tables/extracted/）。

产物：data/tables/seed/wp10-equipment-tech.json
- 逐表提取原始字段（不伪造缺失字段/缺失表，全部写入 meta）；
- 行顺序按稳定排序键排序，二次运行 diff=0；
- meta.tableCounts 为实际写入行数，meta.rawTableCounts 为 pkl 原始行数。

用法：
  python scripts/extract/build-wp10-equipment-tech.py [--check]
  --check 仅生成到内存并与现有产物比较（不一致时退出码 1），不写文件。
"""
from __future__ import annotations

import argparse
import json
import pickle
import sys
from collections import Counter
from pathlib import Path
from typing import Any

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parents[1]
OUT_PATH = REPO_ROOT / "data" / "tables" / "seed" / "wp10-equipment-tech.json"
DEFAULT_PKL = Path(r"E:\google\workspace\js\raw_assets\_decoded_tables.pkl")

# 计划中列出的全部 WP10 表（顺序稳定，便于人工比对）。
WP10_TABLES: list[str] = [
    # 装备套装 / 特技 / 玄铁炼化 / 附件
    "equipment_sets",
    "equipment_specialitys",
    "equipment_forge_bonuss",
    "equipment_forge_chances",
    "equipment_forge_costs",
    "equipment_forge_exps",
    "equipment_forge_params",
    "equipment_forge_prices",
    "equipment_forge_specs",
    "equipment_accessorys",
    "equipment_mains",
    "equipment_enchants",
    "equipment_exps",
    "equipment_rank_names",
    "equipment_slot_prices",
    "equipment_types",
    # 护符
    "amulet_templates",
    "amulet_qualitys",
    "amulet_ranks",
    "amulet_specials",
    "amulet_slot_opens",
    # 法宝
    "artifact_templates",
    "artifact_attributes",
    "artifact_attrib_params",
    "artifact_luck_chances",
    "artifact_upgrades",
    "artifact_forge_infos",
    "artifact_forge_growups",
    "artifact_forge_requirements",
    "artifact_upgrade_advanceds",
    "artifact_upgrade_advanced_exps",
    "artifact_upgrade_advanced_exp_golds",
    "artifact_zhihengs",
    # 宝石
    "gem_types",
    "gem_colors",
    "gem_templates",
    "gem_propertys",
    "gem_propertyfulls",
    "gem_suits",
    "gem_sockets",
    "gem_slot_opens",
    "gem_trains",
    "gem_grows",
    "gem_type_ratios",
    # 符石
    "rune_templates",
    "rune_sets",
    "rune_scores",
    "rune_namess",
    # 科技树（1,200 节点 + 等级词条 + 连线 + 队列 / 经典科技）
    "tech_tree_node_templates",
    "tech_tree_node_infos",
    "tech_tree_node_connects",
    "tech_classs",
    "tech_consumes",
    "tech_effect_types",
    "techs",
    "tech_tree_queue_buy_costs",
    "tech_tree_queue_CDclear_costs",
    "tech_book_copy_settings",
    # 采石（enchant_*）
    "enchant_dig_awards",
    "enchant_harvest_chances",
    "enchant_harvest_golds",
    "enchant_prices",
    "enchant_times",
]

# 计划明确提及、但 pkl 中确实不存在的表（不得伪造，必须记录在 meta）。
REQUIRED_MISSING_CANDIDATES: list[str] = ["amulet_forge_tool"]

# 供校验/公式使用的关键字段；若在 pkl 中完全缺失则记录进 meta.missingFields。
EXPECTED_FIELDS: dict[str, list[str]] = {
    "equipment_sets": ["id", "name", "desc", "idspeciality"],
    "equipment_specialitys": ["id", "idequipment_type", "idspeciality", "ratio"],
    "equipment_forge_bonuss": ["id", "rank", "type", "type1", "param1"],
    "equipment_forge_chances": ["level"],
    "equipment_forge_costs": ["rank", "lock0", "lock1", "lock2"],
    "equipment_forge_exps": ["level", "exp"],
    "equipment_forge_params": ["id", "level", "param_type", "param"],
    "equipment_forge_prices": ["id", "price"],
    "equipment_forge_specs": ["id", "spec"],
    "equipment_accessorys": ["id", "name", "idequipment_type", "idequipment_color"],
    "equipment_mains": ["id", "name", "idequipment_type", "idequipment_color", "level"],
    "equipment_enchants": ["id", "idequipment_color", "level_max"],
    "equipment_exps": ["rank", "exp"],
    "equipment_rank_names": ["rank", "clrname"],
    "equipment_slot_prices": ["id", "slot", "idequipment_type", "money"],
    "equipment_types": ["id", "name", "enchantable"],
    "amulet_templates": ["id", "name", "quality", "socket"],
    "amulet_qualitys": ["id", "value"],
    "amulet_ranks": ["id", "name"],
    "amulet_specials": ["id", "idamulet_template"],
    "amulet_slot_opens": ["id", "cost", "vip_required"],
    "artifact_templates": ["idartifact_template", "reputation", "canbuy"],
    "artifact_attributes": ["id", "name"],
    "artifact_attrib_params": ["id", "idartifact_template", "level", "attrib", "param"],
    "artifact_luck_chances": ["id", "id_level", "chance"],
    "artifact_upgrades": ["level", "stones", "value"],
    "artifact_forge_infos": ["id", "idartifact_template", "name", "maxlevel", "color"],
    "artifact_forge_growups": ["id", "total_experience"],
    "artifact_forge_requirements": ["idartifact_template", "required_level"],
    "artifact_upgrade_advanceds": ["level", "need_exp"],
    "artifact_upgrade_advanced_exps": ["minexp_normal", "maxexp_normal"],
    "artifact_upgrade_advanced_exp_golds": ["minexp_normal", "maxexp_normal"],
    "artifact_zhihengs": ["idartifact_zhiheng", "gold", "time"],
    "gem_types": ["id", "name", "color"],
    "gem_colors": ["id", "name"],
    "gem_templates": ["id", "quality", "idproperty1", "idproperty_full", "socket_limit"],
    "gem_propertys": ["id", "name", "quality", "property_name", "property_value"],
    "gem_propertyfulls": ["id", "name", "quality", "property_name", "property_value"],
    "gem_suits": ["id", "name", "quality", "rank", "property_name", "property_value"],
    "gem_sockets": ["name"],
    "gem_slot_opens": ["id", "cost", "vip_required"],
    "gem_trains": ["id", "type", "grow_value"],
    "gem_grows": ["quality", "shard_count", "value"],
    "gem_type_ratios": ["id", "name"],
    "rune_templates": ["idrune_template", "rune_type", "num", "rank", "spec", "quality"],
    "rune_sets": ["id", "num", "level"],
    "rune_scores": ["rank", "score"],
    "rune_namess": ["type", "name"],
    "tech_tree_node_templates": ["id", "tech_type", "max_tech_point", "icon", "id_ui"],
    "tech_tree_node_infos": ["id", "idnode", "idtech_point", "type", "param", "cd_time"],
    "tech_tree_node_connects": ["id", "idtree", "previous", "next"],
    "tech_classs": ["id", "name"],
    "tech_consumes": ["id", "idtech", "level", "practice", "point"],
    "tech_effect_types": ["id", "effect_name"],
    "techs": ["id", "idtech_class", "name", "max_level", "effect_type", "effect_value"],
    "tech_tree_queue_buy_costs": ["idtimes", "gold_cost"],
    "tech_tree_queue_CDclear_costs": ["gold_cost"],
    "tech_book_copy_settings": ["id"],
    "enchant_dig_awards": ["id", "times"],
    "enchant_harvest_chances": ["id", "name", "num"],
    "enchant_harvest_golds": ["time", "gold"],
    "enchant_prices": ["level", "weapon", "armor"],
    "enchant_times": ["idenchant_time", "end_time"],
}

# 稳定排序键优先级（取第一个命中的字段）。
SORT_KEYS: list[str] = [
    "id",
    "idartifact_template",
    "idrune_template",
    "idnode",
    "idtech",
    "rank",
    "level",
    "id_level",
    "id_ui",
    "idtree",
    "idtimes",
    "quality",
    "socket",
    "type",
    "slot",
    "time",
]


def to_json_safe(value: Any) -> Any:
    """把 pkl 中的 tuple/set/numpy 标量等归一化为确定性的 JSON 基础类型。"""
    if isinstance(value, dict):
        return {str(k): to_json_safe(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [to_json_safe(v) for v in value]
    if isinstance(value, set):
        return sorted((to_json_safe(v) for v in value), key=lambda item: json.dumps(item, ensure_ascii=False, sort_keys=True))
    if isinstance(value, (str, bool)) or value is None:
        return value
    if isinstance(value, int):
        return int(value)
    if isinstance(value, float):
        # 保留 pkl 原值；仅消除 -0.0 / NaN 以保持 JSON 合法性。
        if value != value or value in (float("inf"), float("-inf")):
            return None
        return 0.0 if value == 0 else value
    try:
        item = value.item()  # numpy 标量
        return to_json_safe(item)
    except Exception:
        return str(value)


def sort_row(row: dict[str, Any]) -> tuple[str, str]:
    """稳定且类型安全的排序键：优先数值主键（零填充字符串），否则退回整行 JSON。"""
    for field in SORT_KEYS:
        value = row.get(field)
        if isinstance(value, bool):
            continue
        if isinstance(value, (int, float)):
            return (f"0:{float(value):030.4f}", json.dumps(row, ensure_ascii=False, sort_keys=True))
        if isinstance(value, str) and value.isdigit():
            return (f"0:{float(int(value)):030.4f}", json.dumps(row, ensure_ascii=False, sort_keys=True))
    for field in SORT_KEYS:
        value = row.get(field)
        if value is not None:
            return (f"1:{value}", json.dumps(row, ensure_ascii=False, sort_keys=True))
    return (f"2:{json.dumps(row, ensure_ascii=False, sort_keys=True)}", "")


def normalize_table(table: str, raw_rows: Any) -> tuple[list[dict[str, Any]], int]:
    if not isinstance(raw_rows, list):
        raise TypeError(f"{table} 不是 list: {type(raw_rows).__name__}")
    rows: list[dict[str, Any]] = []
    skipped_empty = 0
    for raw in raw_rows:
        if not isinstance(raw, dict):
            raise TypeError(f"{table} 含非 dict 行: {type(raw).__name__}")
        if len(raw) == 0:
            # pkl 中偶发的空占位行（如 equipment_sets[0] = {}），不参与业务，但必须计数。
            skipped_empty += 1
            continue
        row = to_json_safe(raw)
        rows.append(row)
    rows.sort(key=sort_row)
    return rows, skipped_empty


def build() -> tuple[dict[str, Any], dict[str, int]]:
    if not DEFAULT_PKL.exists():
        raise FileNotFoundError(f"找不到只读 pkl: {DEFAULT_PKL}")
    with DEFAULT_PKL.open("rb") as fh:
        decoded = pickle.load(fh)
    if not isinstance(decoded, dict):
        raise TypeError("_decoded_tables.pkl 顶层不是 dict")

    tables: dict[str, list[dict[str, Any]]] = {}
    raw_counts: dict[str, int] = {}
    table_counts: dict[str, int] = {}
    skipped_empty: dict[str, int] = {}
    missing_tables: list[str] = []
    field_coverage: dict[str, dict[str, int]] = {}
    missing_fields: dict[str, list[str]] = {}
    partial_fields: dict[str, dict[str, int]] = {}

    for table in WP10_TABLES:
        if table not in decoded:
            missing_tables.append(table)
            continue
        raw_rows = decoded[table]
        raw_counts[table] = len(raw_rows)
        rows, skipped = normalize_table(table, raw_rows)
        tables[table] = rows
        table_counts[table] = len(rows)
        if skipped:
            skipped_empty[table] = skipped
        coverage = Counter(key for row in rows for key in row.keys())
        field_coverage[table] = {key: coverage[key] for key in sorted(coverage)}
        partial = {
            field: count
            for field, count in field_coverage[table].items()
            if 0 < count < len(rows)
        }
        if partial:
            partial_fields[table] = partial
        expected = EXPECTED_FIELDS.get(table, [])
        absent = [field for field in expected if coverage.get(field, 0) == 0]
        if absent:
            missing_fields[table] = absent

    for table in REQUIRED_MISSING_CANDIDATES:
        if table not in decoded and table not in missing_tables:
            missing_tables.append(table)

    anomalies: list[dict[str, Any]] = []
    if skipped_empty:
        anomalies.append(
            {
                "kind": "EMPTY_PLACEHOLDER_ROWS_SKIPPED",
                "detail": skipped_empty,
            }
        )
    # 科技树连线引用的是模板的 id_ui（绘制节点号），但两表存在重叠/缺口：如实记录，不做静默改写。
    if "tech_tree_node_templates" in tables and "tech_tree_node_connects" in tables:
        ui_ids = {int(r["id_ui"]) for r in tables["tech_tree_node_templates"] if "id_ui" in r}
        connect_nodes: set[int] = set()
        for row in tables["tech_tree_node_connects"]:
            for key in ("previous", "next"):
                if isinstance(row.get(key), (int, float)):
                    connect_nodes.add(int(row[key]))
        anomalies.append(
            {
                "kind": "TECH_TREE_UI_ID_MISMATCH",
                "templateUiIds": len(ui_ids),
                "connectNodes": len(connect_nodes),
                "shared": len(ui_ids & connect_nodes),
                "uiIdsMissingFromConnects": len(ui_ids - connect_nodes),
                "connectNodesMissingFromTemplates": len(connect_nodes - ui_ids),
            }
        )
    if "artifact_forge_infos" in tables:
        infos = tables["artifact_forge_infos"]
        duplicate_templates = [
            int(tid)
            for tid, count in Counter(int(r["idartifact_template"]) for r in infos if "idartifact_template" in r).items()
            if count > 1
        ]
        if duplicate_templates:
            anomalies.append(
                {
                    "kind": "ARTIFACT_FORGE_INFO_DUPLICATE_TEMPLATES",
                    "count": len(duplicate_templates),
                    "templateIds": duplicate_templates[:24],
                }
            )

    output: dict[str, Any] = {
        "version": 1,
        "sourceSummary": raw_counts,
        "meta": {
            "generatedBy": "scripts/extract/build-wp10-equipment-tech.py",
            "source": "raw_assets/_decoded_tables.pkl",
            "tableCounts": table_counts,
            "rawTableCounts": raw_counts,
            "skippedEmptyRows": skipped_empty,
            "missingTables": missing_tables,
            "missingFields": missing_fields,
            "partialFields": partial_fields,
            "fieldCoverage": field_coverage,
            "anomalies": anomalies,
        },
        "tables": tables,
    }
    return output, table_counts


def render(output: dict[str, Any]) -> str:
    return json.dumps(output, ensure_ascii=False, indent=2) + "\n"


def main() -> int:
    parser = argparse.ArgumentParser(description="Build WP10 equipment/tech seed JSON deterministically.")
    parser.add_argument("--check", action="store_true", help="only compare with existing output")
    parser.add_argument("--out", default=str(OUT_PATH), help="output JSON path")
    args = parser.parse_args()
    out_path = Path(args.out)

    output, counts = build()
    serialized = render(output)

    if args.check:
        if not out_path.exists():
            print(f"[wp10] missing output: {out_path}", file=sys.stderr)
            return 1
        existing = out_path.read_text(encoding="utf-8")
        if existing != serialized:
            print(f"[wp10] output differs: {out_path}", file=sys.stderr)
            return 1
        print(f"[wp10] check ok: {len(counts)} tables")
        return 0

    out_path.parent.mkdir(parents=True, exist_ok=True)
    changed = not out_path.exists() or out_path.read_text(encoding="utf-8") != serialized
    if changed:
        out_path.write_text(serialized, encoding="utf-8")
    total_rows = sum(counts.values())
    print(f"[wp10] {'wrote' if changed else 'unchanged'} {out_path} ({len(counts)} tables, {total_rows} rows, {len(serialized)} bytes)")
    for table in ("equipment_sets", "equipment_specialitys", "amulet_templates", "artifact_templates", "gem_templates", "rune_templates", "tech_tree_node_templates", "tech_tree_node_infos", "tech_tree_node_connects"):
        print(f"  {table}: {counts.get(table, 0)}")
    missing = output["meta"]["missingTables"]
    if missing:
        print(f"  missing tables recorded in meta: {', '.join(missing)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
