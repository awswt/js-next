#!/usr/bin/env python3
"""已解码原版配置表（js-origin device JSON）的共享只读加载层。

真源：
  js-origin/extracted/tables/device/*.json
  js-origin/extracted/tables/manifest.json（必须声明 zigzagDecoded 或 dataFormatDecoded 为 true）

本模块只读取已经解码的 JSON，不再加载任何 pickle，也不做二次 ZigZag 还原。
"""

from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[3]
SOURCE_LABEL = "js-origin/extracted/tables/device"
ENV_OVERRIDE = "JS_ORIGIN_TABLES_DIR"


class OriginTablesError(RuntimeError):
    """已解码真源目录缺失、清单未声明已解码或表结构非法。"""


def _candidate_origin_dirs() -> list[Path]:
    return [
        # E:\google\workspace\js\js-origin\extracted\tables\device（仓库的兄弟目录）
        REPO_ROOT.parent / "js-origin" / "extracted" / "tables" / "device",
    ]


def validate_origin_dir(origin_dir: Path) -> Path:
    """校验目录及 ../manifest.json 的解码声明，返回解析后的目录。"""
    origin = Path(origin_dir).resolve()
    if origin.is_file():
        raise OriginTablesError(
            f"期望已解码 device JSON 目录，但收到文件: {origin}；"
            f"请使用 {SOURCE_LABEL} 或设置 {ENV_OVERRIDE}"
        )
    if not origin.is_dir():
        raise OriginTablesError(
            f"已解码真源目录不存在: {origin}；请使用 {SOURCE_LABEL} 或设置 {ENV_OVERRIDE}"
        )

    manifest_path = origin.parent / "manifest.json"
    if not manifest_path.is_file():
        raise OriginTablesError(f"已解码真源缺少清单文件: {manifest_path}")
    try:
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise OriginTablesError(f"无法解析清单文件 {manifest_path}: {exc}") from exc
    if not isinstance(manifest, dict):
        raise OriginTablesError(f"清单文件顶层必须为对象: {manifest_path}")

    zigzag_decoded = manifest.get("zigzagDecoded") is True
    data_format_decoded = manifest.get("dataFormatDecoded") is True
    if not (zigzag_decoded or data_format_decoded):
        raise OriginTablesError(
            f"清单未声明已解码（要求 zigzagDecoded === true 或 dataFormatDecoded === true）: "
            f"{manifest_path}（zigzagDecoded={manifest.get('zigzagDecoded')!r}, "
            f"dataFormatDecoded={manifest.get('dataFormatDecoded')!r}）"
        )
    return origin


def resolve_origin_dir(origin_dir: str | os.PathLike[str] | None = None) -> Path:
    """按显式参数 > 环境变量 JS_ORIGIN_TABLES_DIR > 默认兄弟目录解析并校验。"""
    if origin_dir is not None:
        return validate_origin_dir(Path(origin_dir))

    env_value = os.environ.get(ENV_OVERRIDE)
    if env_value:
        return validate_origin_dir(Path(env_value))

    candidates = _candidate_origin_dirs()
    for candidate in candidates:
        if candidate.is_dir():
            return validate_origin_dir(candidate)
    joined = "; ".join(str(path) for path in candidates)
    raise OriginTablesError(
        f"找不到已解码 device JSON 目录（已尝试: {joined}）；请设置 {ENV_OVERRIDE} 或传入 origin_dir"
    )


def _read_table(origin: Path, name: str) -> list[dict[str, Any]]:
    table_name = name[:-5] if name.endswith(".json") else name
    if not table_name or "/" in table_name or "\\" in table_name or ".." in table_name:
        raise OriginTablesError(f"非法表名: {name!r}")
    path = origin / f"{table_name}.json"
    if not path.is_file():
        raise OriginTablesError(f"已解码真源缺少表 {table_name}: {path}")
    try:
        rows = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise OriginTablesError(f"无法解析表文件 {path}: {exc}") from exc
    if not isinstance(rows, list):
        raise OriginTablesError(
            f"表 {table_name} 顶层必须为 list，实际为 {type(rows).__name__}: {path}"
        )
    for index, row in enumerate(rows):
        if not isinstance(row, dict):
            raise OriginTablesError(
                f"表 {table_name}[{index}] 必须为 dict，实际为 {type(row).__name__}: {path}"
            )
    return rows


def load_table(
    name: str, origin_dir: str | os.PathLike[str] | None = None
) -> list[dict[str, Any]]:
    """读取单张已解码表；每次返回全新解析结果，调用方可安全修改。"""
    origin = resolve_origin_dir(origin_dir)
    return _read_table(origin, name)


def table_exists(name: str, origin_dir: str | os.PathLike[str] | None = None) -> bool:
    """判断已解码真源中是否存在指定表。"""
    origin = resolve_origin_dir(origin_dir)
    table_name = name[:-5] if name.endswith(".json") else name
    return bool(table_name) and "/" not in table_name and "\\" not in table_name and (
        origin / f"{table_name}.json"
    ).is_file()


def list_tables(origin_dir: str | os.PathLike[str] | None = None) -> list[str]:
    """列出已解码真源内全部表名（不含 .json），按名称排序。"""
    origin = resolve_origin_dir(origin_dir)
    return sorted(path.stem for path in origin.glob("*.json"))


def load_tables(origin_dir: str | os.PathLike[str] | None = None) -> dict[str, list[dict[str, Any]]]:
    """读取目录内全部已解码表，键为表名（不含 .json）。"""
    origin = resolve_origin_dir(origin_dir)
    paths = sorted(origin.glob("*.json"), key=lambda path: path.name)
    if not paths:
        raise OriginTablesError(f"已解码真源目录内没有任何 JSON 表: {origin}")
    return {path.stem: _read_table(origin, path.stem) for path in paths}


def source_sha256(origin_dir: str | os.PathLike[str] | None = None) -> str:
    """对全部已解码表计算确定性 SHA-256（按文件名排序，文件名 + 空字节 + 原始字节 + 空字节）。"""
    origin = resolve_origin_dir(origin_dir)
    digest = hashlib.sha256()
    paths = sorted(origin.glob("*.json"), key=lambda path: path.name)
    if not paths:
        raise OriginTablesError(f"已解码真源目录内没有任何 JSON 表: {origin}")
    for path in paths:
        digest.update(path.name.encode("utf-8"))
        digest.update(b"\0")
        digest.update(path.read_bytes())
        digest.update(b"\0")
    return digest.hexdigest()
