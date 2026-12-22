#!/usr/bin/env python3
"""WP4 原版阵型配置提取（只读 raw_assets/_decoded_tables.pkl，绝不修改原始资产）。

输出 data/tables/seed/formations-parity.json：
- formation_templates：原版 8 阵真实字段与数值（id/name/speciality/addition/icon/location1..8/desc）
- newbie_formations：原版 16 行新手固定阵（id/spot1..spot8，缺失的 spot 保留缺失，不伪造 0）
- meta.tableCounts：记录实际读取行数

幂等：输出不含时间戳/机器路径；键序与行序固定，重复运行内容字节一致。
用法：
  python scripts/extract/build-formations-parity.py [--input <pkl>] [--output <json>]
默认输入依次查找：
  1) <repo>/../../raw_assets/_decoded_tables.pkl
  2) E:/google/workspace/js/raw_assets/_decoded_tables.pkl
"""
from __future__ import annotations

import argparse
import json
import os
import pickle
import sys
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_OUTPUT = REPO_ROOT / "data" / "tables" / "seed" / "formations-parity.json"

TEMPLATE_KEY_ORDER = [
    "id",
    "name",
    "speciality",
    "addition",
    "icon",
    "location1",
    "location2",
    "location3",
    "location4",
    "location5",
    "location6",
    "location7",
    "location8",
    "desc",
]
NEWBIE_KEY_ORDER = ["id"] + [f"spot{i}" for i in range(1, 9)]


def resolve_input(explicit: str | None) -> Path:
    if explicit:
        candidate = Path(explicit)
        if not candidate.is_file():
            raise SystemExit(f"输入文件不存在: {candidate}")
        return candidate
    candidates = [
        REPO_ROOT.parent.parent / "raw_assets" / "_decoded_tables.pkl",
        Path(r"E:\google\workspace\js\raw_assets\_decoded_tables.pkl"),
    ]
    for candidate in candidates:
        if candidate.is_file():
            return candidate
    raise SystemExit("未找到 _decoded_tables.pkl，请用 --input 指定只读 pkl 路径")


def load_tables(pkl_path: Path) -> dict[str, Any]:
    with pkl_path.open("rb") as handle:
        data = pickle.load(handle)
    if not isinstance(data, dict):
        raise SystemExit(f"pkl 顶层结构不是 dict: {type(data).__name__}")
    return data


def canonical_row(row: Any, key_order: list[str], table: str) -> dict[str, Any]:
    if not isinstance(row, dict):
        raise SystemExit(f"{table} 行不是 dict: {type(row).__name__}")
    unknown = [key for key in row.keys() if key not in key_order]
    if unknown:
        raise SystemExit(f"{table} 出现未登记字段 {unknown}，请先核对原表结构再扩展 schema")
    out: dict[str, Any] = {}
    # id 必须存在且为整数；其余字段按固定顺序输出存在的键（新手阵 spot 允许缺失）
    for key in key_order:
        if key not in row:
            continue
        value = row[key]
        if key == "id":
            if not isinstance(value, int):
                raise SystemExit(f"{table}.id 不是整数: {value!r}")
            out[key] = value
        else:
            out[key] = value
    if "id" not in out:
        raise SystemExit(f"{table} 行缺少 id 字段")
    return out


def extract(data: dict[str, Any]) -> dict[str, Any]:
    for table in ("formation_templates", "newbie_formations"):
        if table not in data:
            raise SystemExit(f"pkl 缺少表: {table}")
        if not isinstance(data[table], list):
            raise SystemExit(f"pkl 表 {table} 不是 list: {type(data[table]).__name__}")

    templates = [canonical_row(row, TEMPLATE_KEY_ORDER, "formation_templates") for row in data["formation_templates"]]
    newbies = [canonical_row(row, NEWBIE_KEY_ORDER, "newbie_formations") for row in data["newbie_formations"]]
    templates.sort(key=lambda row: row["id"])
    newbies.sort(key=lambda row: row["id"])

    template_ids = [row["id"] for row in templates]
    if len(set(template_ids)) != len(template_ids):
        raise SystemExit("formation_templates 存在重复 id")
    newbie_ids = [row["id"] for row in newbies]
    if len(set(newbie_ids)) != len(newbie_ids):
        raise SystemExit("newbie_formations 存在重复 id")

    return {
        "meta": {
            "schemaVersion": 1,
            "source": "_decoded_tables.pkl",
            "notes": [
                "formation_templates 为原表 8 行逐字段只读投影；addition 为原表百分数（15 = +15%）。",
                "newbie_formations 仅用于新手引导固定站位/解锁预览，不覆盖玩家主动预设。",
                "原表缺少每行缺失的 spot 字段时保持缺失，不补 0，不伪造数据。",
            ],
            "tableCounts": {
                "formation_templates": len(templates),
                "newbie_formations": len(newbies),
            },
        },
        "formationTemplates": templates,
        "newbieFormations": newbies,
    }


def serialize(payload: dict[str, Any]) -> str:
    return json.dumps(payload, ensure_ascii=False, indent=2) + "\n"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="提取原版 8 大阵型与新手固定阵配置")
    parser.add_argument("--input", help="只读 _decoded_tables.pkl 路径")
    parser.add_argument("--output", help="输出 JSON 路径（默认 data/tables/seed/formations-parity.json）")
    args = parser.parse_args(argv)

    pkl_path = resolve_input(args.input)
    data = load_tables(pkl_path)
    payload = extract(data)
    content = serialize(payload)

    output_path = Path(args.output) if args.output else DEFAULT_OUTPUT
    output_path.parent.mkdir(parents=True, exist_ok=True)
    previous = output_path.read_text(encoding="utf-8") if output_path.is_file() else None
    if previous != content:
        tmp_path = output_path.with_name(output_path.name + ".tmp")
        tmp_path.write_text(content, encoding="utf-8", newline="\n")
        os.replace(tmp_path, output_path)

    counts = payload["meta"]["tableCounts"]
    changed = "updated" if previous != content else "unchanged"
    print(
        f"[formations-parity] {changed}: formation_templates={counts['formation_templates']} "
        f"newbie_formations={counts['newbie_formations']} -> {output_path}"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
