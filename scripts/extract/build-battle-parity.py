#!/usr/bin/env python3
"""
WP0 原版战斗内核配置提取器。

从只读的 raw_assets/_decoded_tables.pkl 提取 P9.5 计划附录 A.1 中
归属 WP0 的 30 张表，写入 data/tables/seed/battle-parity.json。

约束：
- 不修改 raw_assets 或 data/tables/extracted；
- 不补造缺失字段/行，源行缺失的键原样省略，并在 meta.missingFieldCounts 记账；
- 输出按固定表顺序、`sort_keys=True` 序列化，无时间戳/随机数，二次运行字节一致。
"""

from __future__ import annotations

import argparse
import copy
import hashlib
import json
import math
import pickle
import sys
from pathlib import Path
from typing import Any


WP0_TABLES: tuple[str, ...] = (
    "army_categorys",
    "army_names",
    "army_schools",
    "army_sizes",
    "army_star_starts",
    "army_stars",
    "army_templates",
    "armys",
    "battle_buffer_effects",
    "battle_buffers",
    "battle_cds",
    "battle_effects",
    "battle_fields",
    "battle_report_storages",
    "battle_types",
    "battle_value_categorys",
    "battle_value_ranks",
    "battle_values",
    "buff_tables",
    "cooldowns",
    "exp_require_characters",
    "exp_requires",
    "passive_effect_types",
    "skill_animation_overrides",
    "skill_animations",
    "skill_sounds",
    "skills",
    "specialitys",
    "star_techs",
    "troop_animations",
)

REPO_ROOT = Path(__file__).resolve().parents[2]


def default_input_path() -> Path:
    candidates = [
        Path(r"E:\google\workspace\js\raw_assets\_decoded_tables.pkl"),
        REPO_ROOT.parent.parent / "raw_assets" / "_decoded_tables.pkl",
        REPO_ROOT.parent / "js-next" / ".." / "raw_assets" / "_decoded_tables.pkl",
    ]
    for candidate in candidates:
        if candidate.exists():
            return candidate.resolve()
    return candidates[0]


def canonical_json(value: Any) -> str:
    return json.dumps(
        value,
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
        allow_nan=False,
    )


def pretty_json(value: Any) -> str:
    return (
        json.dumps(
            value,
            ensure_ascii=False,
            sort_keys=True,
            indent=2,
            allow_nan=False,
        )
        + "\n"
    )


def validate_json_value(value: Any, path: str) -> None:
    if value is None or isinstance(value, (str, bool, int)):
        return
    if isinstance(value, float):
        if not math.isfinite(value):
            raise ValueError(f"非有限浮点数不能写入 JSON: {path}={value!r}")
        return
    if isinstance(value, list):
        for index, child in enumerate(value):
            validate_json_value(child, f"{path}[{index}]")
        return
    if isinstance(value, dict):
        for key, child in value.items():
            if not isinstance(key, str):
                raise ValueError(f"JSON 对象键必须为字符串: {path}[{key!r}]")
            validate_json_value(child, f"{path}.{key}")
        return
    raise ValueError(f"不支持的字段类型 {type(value).__name__}: {path}")


def extract_wp0(source: dict[str, Any]) -> dict[str, Any]:
    missing_tables = [name for name in WP0_TABLES if name not in source]
    if missing_tables:
        raise KeyError(f"pkl 缺少 WP0 必需表: {', '.join(missing_tables)}")

    tables: dict[str, list[dict[str, Any]]] = {}
    table_counts: dict[str, int] = {}
    missing_field_counts: dict[str, dict[str, int]] = {}
    rows_with_missing_fields: dict[str, int] = {}

    for name in WP0_TABLES:
        raw_rows = source[name]
        if not isinstance(raw_rows, list):
            raise TypeError(f"{name} 必须是 list，实际为 {type(raw_rows).__name__}")
        rows: list[dict[str, Any]] = []
        observed_fields: set[str] = set()
        key_counts: dict[str, int] = {}
        partial_rows = 0

        for index, raw_row in enumerate(raw_rows):
            if not isinstance(raw_row, dict):
                raise TypeError(f"{name}[{index}] 必须是 dict，实际为 {type(raw_row).__name__}")
            row = copy.deepcopy(raw_row)
            validate_json_value(row, f"{name}[{index}]")
            rows.append(row)
            observed_fields.update(row.keys())
            for key in row:
                key_counts[key] = key_counts.get(key, 0) + 1

        row_count = len(rows)
        missing = {
            key: row_count - count
            for key, count in sorted(key_counts.items())
            if count < row_count
        }
        for row in rows:
            if any(key not in row for key in observed_fields):
                partial_rows += 1

        tables[name] = rows
        table_counts[name] = row_count
        if missing:
            missing_field_counts[name] = missing
        if partial_rows:
            rows_with_missing_fields[name] = partial_rows

    payload_hash = hashlib.sha256(canonical_json(tables).encode("utf-8")).hexdigest()
    total_rows = sum(table_counts.values())
    return {
        "schemaVersion": "1.0.0",
        "meta": {
            "wp": "WP0",
            "sourceFile": "raw_assets/_decoded_tables.pkl",
            "sourceSha256": "",
            "extractor": "scripts/extract/build-battle-parity.py",
            "schema": "battle-parity.schema.ts",
            "tableCount": len(WP0_TABLES),
            "rowCount": total_rows,
            "tableCounts": table_counts,
            "payloadSha256": payload_hash,
            "hashScope": "tables canonical JSON (sort_keys, compact separators, ASCII-escaped=false)",
            "rowOrder": "source",
            "missingTables": [],
            "missingFieldCounts": missing_field_counts,
            "rowsWithMissingFields": rows_with_missing_fields,
            "notes": [
                "源行缺失的字段保持省略，不以 null/0 补造。",
                "不筛除任何源行，表行数与 _decoded_tables.pkl 完全一致。",
                "仅提取 P9.5 WP0 的 30 张表；未生成或近似任何派生等级模型。",
            ],
        },
        "tables": tables,
    }


def parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="提取 WP0 原版战斗内核 30 表")
    parser.add_argument("--input", type=Path, default=None, help="_decoded_tables.pkl 路径")
    parser.add_argument(
        "--output",
        type=Path,
        default=REPO_ROOT / "data" / "tables" / "seed" / "battle-parity.json",
        help="输出 battle-parity.json 路径",
    )
    parser.add_argument(
        "--check",
        action="store_true",
        help="只校验当前输出是否与重新提取结果字节一致，不写文件",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(sys.argv[1:] if argv is None else argv)
    input_path = (args.input or default_input_path()).resolve()
    output_path = args.output.resolve()
    if not input_path.exists():
        print(f"找不到源 pkl: {input_path}", file=sys.stderr)
        return 2

    source_bytes = input_path.read_bytes()
    with input_path.open("rb") as handle:
        decoded = pickle.load(handle)
    if not isinstance(decoded, dict):
        raise TypeError(f"_decoded_tables.pkl 顶层应为 dict，实际为 {type(decoded).__name__}")

    document = extract_wp0(decoded)
    document["meta"]["sourceSha256"] = hashlib.sha256(source_bytes).hexdigest()
    serialized = pretty_json(document)

    if args.check:
        if not output_path.exists():
            print(f"[battle-parity] 缺少输出文件: {output_path}", file=sys.stderr)
            return 1
        current = output_path.read_text(encoding="utf-8")
        if current != serialized:
            print(f"[battle-parity] 输出不一致: {output_path}", file=sys.stderr)
            return 1
        print(f"[battle-parity] OK 30 tables / {document['meta']['rowCount']} rows / diff=0")
        return 0

    output_path.parent.mkdir(parents=True, exist_ok=True)
    changed = not output_path.exists() or output_path.read_text(encoding="utf-8") != serialized
    if changed:
        output_path.write_text(serialized, encoding="utf-8", newline="\n")
    print(
        f"[battle-parity] {'wrote' if changed else 'unchanged'} "
        f"{output_path} · {document['meta']['tableCount']} tables / "
        f"{document['meta']['rowCount']} rows · sha256={document['meta']['payloadSha256']}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
