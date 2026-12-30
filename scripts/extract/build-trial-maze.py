#!/usr/bin/env python3
"""Wave 6B · T6B-7 大富翁试炼迷宫（Ch.37）种子导出。

从原版设备表 `trial_maze_*.json` / `maze_*.json`（12 张表）提取精简规范化子集，
输出 `data/tables/seed/trial-maze.json`。保留：
- 46 个迷宫的解锁/等级/模板映射与限时窗口；
- 每张模板的棋盘格坐标、连通位掩码、模板格标记；
- 格子类型资产、模板随机格设置、对象池设置、资源与资源项（含表达式原文）；
- 神仙附身/财神兑换表与神仙对白。

约束：不补造缺失行；表达式字段 `param1_min_expr/param1_max_expr` 原样保留；
输出按固定键顺序序列化，二次运行字节一致。
若源目录上级存在 `manifest.json` 且标记 `zigzagDecoded: true`（新版 js-origin 07_decode_tables.py 导出），
输入已是解码后的逻辑值，不再二次 ZigZag 解码；旧版未解码导出目录仍按线格式 varint 解码。

用法:
    python scripts/extract/build-trial-maze.py [--origin DIR] [--out FILE]
"""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[2]
SEED_DIR = REPO_ROOT / "data" / "tables" / "seed"

TABLES = [
    "trial_maze_infos",
    "trial_maze_settings",
    "trial_maze_schedules",
    "maze_layout_templates",
    "maze_block_assets",
    "maze_bg_assets",
    "maze_template_block_settings",
    "maze_object_settings",
    "maze_resources",
    "maze_resource_items",
    "maze_worship_exchanges",
    "maze_worship_infos",
    "buy_templates",
]

# 原版布局模板中仅出现的三种标记（ZigZag 解码后的逻辑值）：
# 1 = 起点标记（ENTRY），2 = 终点（EXIT）标记，3 = 普通占位格
# （运行时由 maze_template_block_settings 按权重替换为真实格子）。
TEMPLATE_ENTRANCE_TYPE = 1
TEMPLATE_EXIT_TYPE = 2

# 原版迷宫体力（自然恢复 30 分钟 +1；满上限 5）。阶梯价与日限从 buy_templates 解码。
STAMINA = {
    "limit": 5,
    "refreshSec": 1800,
    "buyAmount": 1,
}


def _default_origin() -> Path:
    env = os.environ.get("TRIAL_MAZE_ORIGIN_DIR")
    if env:
        return Path(env)
    candidates = [
        REPO_ROOT.parent.parent / "js-origin" / "extracted" / "tables" / "device",
        REPO_ROOT.parent / "js-origin" / "extracted" / "tables" / "device",
        Path("E:/google/workspace/js/js-origin/extracted/tables/device"),
    ]
    for candidate in candidates:
        if (candidate / "trial_maze_infos.json").exists():
            return candidate
    raise FileNotFoundError("未找到原版设备表目录；请通过 --origin 或 TRIAL_MAZE_ORIGIN_DIR 指定")


def _load(origin: Path, name: str) -> list[dict[str, Any]]:
    path = origin / f"{name}.json"
    with path.open("r", encoding="utf-8") as fh:
        rows = json.load(fh)
    if not isinstance(rows, list):
        raise ValueError(f"{name}.json 不是行数组")
    return rows


def _int(value: Any, default: int = 0) -> int:
    if value is None or value == "":
        return default
    return int(value)


def _zz(value: Any) -> int:
    """解码 protobuf 线格式中未解码的 DataFormat.ZigZag varint：(n >> 1) ^ -(n & 1)。

    仅供旧版未解码的原始导出目录使用；新版导出已由 `07_decode_tables.py` 完成解码，
    由 `build` 根据源目录上级 `manifest.json` 的 `zigzagDecoded` 标记决定是否跳过。
    connect 位掩码为 TwosComplement 无符号位，不做 ZigZag 解码。
    """
    n = _int(value)
    return (n >> 1) ^ -(n & 1)


def _zz_opt(value: Any) -> int | None:
    decoded = _zz(value)
    return decoded if decoded != 0 else None


def _int_opt(value: Any) -> int | None:
    decoded = _int(value)
    return decoded if decoded != 0 else None


def _source_zigzag_decoded(origin: Path) -> bool:
    """读取 `extracted/tables/manifest.json` 判断源 JSON 是否已完成 ZigZag 解码。"""
    manifest_path = origin.parent / "manifest.json"
    if not manifest_path.is_file():
        return False
    try:
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return False
    return isinstance(manifest, dict) and (
        manifest.get("zigzagDecoded") is True or manifest.get("dataFormatDecoded") is True
    )


def build(origin: Path) -> dict[str, Any]:
    tables = {name: _load(origin, name) for name in TABLES}
    input_decoded = _source_zigzag_decoded(origin)
    dec = _int if input_decoded else _zz
    dec_opt = _int_opt if input_decoded else _zz_opt

    buy_templates = [
        {
            "id": _int(row.get("id")),
            "type": dec(row.get("type")),
            "countMin": dec(row.get("count_min")),
            "countMax": dec(row.get("count_max")),
            "gold": dec(row.get("gold")),
        }
        for row in tables["buy_templates"]
        if _int(row.get("id")) > 0
    ]
    buy_templates.sort(key=lambda item: item["id"])
    stamina_tiers = [item for item in buy_templates if item["id"] in (52, 53, 54, 55)]
    if not stamina_tiers:
        raise ValueError("buy_templates 缺少 MAZE_STAMINA (id 52..55)")
    stamina = {
        **STAMINA,
        "buyGold": stamina_tiers[0]["gold"],
        "buyLimit": max(item["countMax"] for item in stamina_tiers),
    }

    schedules: dict[int, dict[str, int]] = {}
    for row in tables["trial_maze_schedules"]:
        trial_id = _int(row.get("idtrial_maze"))
        if trial_id <= 0:
            continue
        schedules[trial_id] = {
            "start": _int(row.get("start_timestamp")),
            "end": _int(row.get("end_timestamp")),
        }

    settings_by_trial: dict[int, dict[str, Any]] = {}
    for row in tables["trial_maze_settings"]:
        trial_id = _int(row.get("idtrial"))
        settings_by_trial[trial_id] = row

    mazes: list[dict[str, Any]] = []
    for row in sorted(tables["trial_maze_infos"], key=lambda r: _int(r.get("idtrial_maze"))):
        trial_id = _int(row.get("idtrial_maze"))
        setting = settings_by_trial.get(trial_id, {})
        maze: dict[str, Any] = {
            "trialId": trial_id,
            "name": str(row.get("name", "")),
            "type": dec(row.get("type")),
            "level": _int(row.get("level"), 1),
            "enterLevel": _int(row.get("enter_level"), 1),
            "nextTrial": _int(row.get("next_maze")) if row.get("next_maze") not in (None, 0) else None,
            "templateId": _int(setting.get("idmaze_template")),
            "settingId": _int(setting.get("idsetting")),
            "startHp": _int(setting.get("start_hp"), 5),
            "godTurnNum": _int(setting.get("god_turn_num"), 5),
            "turnLimit": dec(setting.get("turn_limit")),
            "schedule": schedules.get(trial_id),
        }
        mazes.append(maze)

    templates: dict[str, list[dict[str, int]]] = {}
    for row in tables["maze_layout_templates"]:
        template_id = _int(row.get("idmaze_template"))
        templates.setdefault(str(template_id), []).append(
            {
                "x": dec(row.get("x")),
                "y": dec(row.get("y")),
                "connect": _int(row.get("connect")),
                "type": dec(row.get("type")),
            }
        )
    for cells in templates.values():
        cells.sort(key=lambda c: (c["y"], c["x"]))

    block_assets = [
        {
            "type": _int(row.get("block_type")),
            "label": str(row.get("name", "")),
            "asset": str(row.get("asset_file", "")),
        }
        for row in tables["maze_block_assets"]
    ]
    block_assets.sort(key=lambda item: item["type"])

    backgrounds: dict[str, str] = {}
    for row in tables["maze_bg_assets"]:
        backgrounds[str(_int(row.get("idmaze_template")))] = str(row.get("asset_name", ""))

    block_settings: dict[str, list[dict[str, Any]]] = {}
    for row in tables["maze_template_block_settings"]:
        setting_id = str(_int(row.get("idsetting")))
        block_settings.setdefault(setting_id, []).append(
            {
                "assetType": dec(row.get("block_type")),
                "weight": _int(row.get("rnd_ratio"), 10),
                "resourceId": _int(row.get("idresource")) if row.get("idresource") not in (None, 0) else None,
            }
        )

    object_settings: dict[str, list[dict[str, int]]] = {}
    for row in tables["maze_object_settings"]:
        setting_id = str(_int(row.get("idsetting")))
        object_settings.setdefault(setting_id, []).append(
            {
                "resourceId": _int(row.get("idresource")),
                "w1": _int(row.get("ratio_1")),
                "w2": _int(row.get("ratio_2")),
                "w3": _int(row.get("ratio_3")),
            }
        )

    resources = [
        {
            "id": _int(row.get("id")),
            "name": str(row.get("desc", "")),
            "type": dec(row.get("type")),
        }
        for row in tables["maze_resources"]
    ]
    resources.sort(key=lambda item: item["id"])

    resource_items = [
        {
            "id": _int(row.get("id")),
            "resourceId": _int(row.get("idresource")),
            "type": dec(row.get("type")),
            "idtemplate": dec_opt(row.get("idtemplate")),
            "param0": dec_opt(row.get("param0")),
            "minExpr": str(row.get("param1_min_expr", "0")),
            "maxExpr": str(row.get("param1_max_expr", "0")),
            "weight": max(1, _int(row.get("rnd_ratio"), 1)),
        }
        for row in tables["maze_resource_items"]
    ]
    resource_items.sort(key=lambda item: item["id"])

    worship_exchanges: list[dict[str, Any]] = []
    for row in tables["maze_worship_exchanges"]:
        worship_exchanges.append(
            {
                "id": _int(row.get("id")),
                "weight": max(1, _int(row.get("weight"), 1)),
                "cost1": {"treasure": _int(row.get("idtreasure1")), "amount": _int(row.get("param1_1"))},
                "gain1": {
                    "treasure": _int(row.get("idtreasure2")),
                    "amount": _int(row.get("param1_2")),
                    "param0": _int(row.get("param0_2")) if row.get("param0_2") not in (None, 0) else None,
                },
                "cost2": {"treasure": _int(row.get("idtreasure3")), "amount": _int(row.get("param1_3"))},
                "gain2": {
                    "treasure": _int(row.get("idtreasure4")),
                    "amount": _int(row.get("param1_4")),
                    "param0": _int(row.get("param0_4")) if row.get("param0_4") not in (None, 0) else None,
                },
            }
        )
    worship_exchanges.sort(key=lambda item: item["id"])

    worship_infos = [
        {
            "id": _int(row.get("id")),
            "genId": _int(row.get("gen_id")),
            "text": str(row.get("text", "")),
        }
        for row in tables["maze_worship_infos"]
    ]
    worship_infos.sort(key=lambda item: item["id"])

    return {
        "version": 1,
        "stamina": stamina,
        "buyTemplates": buy_templates,
        "mazes": mazes,
        "templates": dict(sorted(templates.items(), key=lambda kv: int(kv[0]))),
        "blockAssets": block_assets,
        "backgrounds": dict(sorted(backgrounds.items(), key=lambda kv: int(kv[0]))),
        "blockSettings": dict(sorted(block_settings.items(), key=lambda kv: int(kv[0]))),
        "objectSettings": dict(sorted(object_settings.items(), key=lambda kv: int(kv[0]))),
        "resources": resources,
        "resourceItems": resource_items,
        "worshipExchanges": worship_exchanges,
        "worshipInfos": worship_infos,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="导出 trial-maze.json（Wave 6B · T6B-7）")
    parser.add_argument("--origin", type=Path, default=_default_origin())
    parser.add_argument("--out", type=Path, default=SEED_DIR / "trial-maze.json")
    args = parser.parse_args()
    payload = build(args.origin)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"wrote {args.out} ({args.out.stat().st_size} bytes)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
