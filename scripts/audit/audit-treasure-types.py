#!/usr/bin/env python3
"""Audit every treasure resource id referenced by data/tables/seed/*.json.

Checks:
  - BASE treasure_types rows are all present in ORIGINAL_TREASURE_REWARD_SPECS;
  - every referenced treasure-like field maps to a real wallet or existing item;
  - unknown ids fail the gate instead of silently becoming "only recorded";
  - the WP12 player panel no longer contains the old unmapped fallback copy.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from collections import defaultdict
from pathlib import Path
from typing import Any


REPO_ROOT = Path(__file__).resolve().parents[2]
FORMULA_PATH = REPO_ROOT / "packages/shared/src/formulas/wp12-content.ts"
REWARDS_SERVICE_PATH = REPO_ROOT / "apps/server/src/services/rewards.ts"
PANEL_PATH = REPO_ROOT / "apps/client/src/ui/panels/wp12/Wp12ContentPanel.tsx"
SEED_DIR = REPO_ROOT / "data/tables/seed"

SKIP_CONTAINERS = {
    "meta",
    "sourcesummary",
    "counts",
    "tablecounts",
    "rawtablecounts",
    "fieldcoverage",
    "partialfields",
    "missingfieldcounts",
}

TREASURE_FIELD_RE = re.compile(
    r"^(?:"
    r"(?:id)?treasure_?type\d*"
    r"|costtreasuretype\d*"
    r"|(?:need|award|cost)treasure(?:type)?\d*"
    r"|idtreasure\d+"
    r"|(?:reward|award\d*|bonus\d+|patch\d+|cost|origincost)type"
    r")$",
    re.IGNORECASE,
)


def normalized_key(value: str) -> str:
    return re.sub(r"[^a-z0-9]", "", value.lower())


def parse_reward_specs(source: str) -> tuple[set[int], set[str], set[int]]:
    match = re.search(
        r"export const ORIGINAL_TREASURE_REWARD_SPECS[\s\S]*?=\s*Object\.freeze\(\{(?P<body>[\s\S]*?)\n\}\);",
        source,
    )
    if not match:
        raise ValueError("ORIGINAL_TREASURE_REWARD_SPECS declaration not found")
    body = match.group("body")
    ids = {int(raw) for raw in re.findall(r"^\s*(\d+)\s*:", body, re.MULTILINE)}
    item_ids = set(re.findall(r"\bITEM\('([^']+)'", body))
    progress_ids = {
        int(raw) for raw in re.findall(r"^\s*(\d+)\s*:\s*PROGRESS\(", body, re.MULTILINE)
    }
    return ids, item_ids, progress_ids


def load_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8-sig"))


def collect_references(seed_dir: Path) -> tuple[dict[int, set[str]], set[int], int]:
    references: dict[int, set[str]] = defaultdict(set)
    base_ids: set[int] = set()
    base_source_rows = 0

    for path in sorted(seed_dir.glob("*.json")):
        try:
            payload = load_json(path)
        except (OSError, json.JSONDecodeError) as exc:
            raise ValueError(f"{path.name}: invalid JSON ({exc})") from exc

        if path.name == "wp7-shops-economy.json" and isinstance(payload, dict):
            source_summary = payload.get("sourceSummary", {})
            if isinstance(source_summary, dict) and isinstance(source_summary.get("treasure_types"), int):
                base_source_rows = source_summary["treasure_types"]
            for row in payload.get("treasureTypes", []):
                if isinstance(row, dict) and isinstance(row.get("id"), int):
                    base_ids.add(row["id"])

        def walk(value: Any, path_parts: tuple[str, ...], skipped: bool = False) -> None:
            if isinstance(value, dict):
                for key, child in value.items():
                    normalized = normalized_key(key)
                    child_skipped = skipped or normalized in SKIP_CONTAINERS
                    leaf_path = path_parts + (key,)
                    is_city_event_reward_type = (
                        len(path_parts) > 0
                        and path_parts[-1] == "cityEventRewards"
                        and normalized == "type"
                    )
                    is_treasure_field = TREASURE_FIELD_RE.match(normalized) is not None
                    if (
                        not child_skipped
                        and (is_treasure_field or is_city_event_reward_type)
                        and isinstance(child, int)
                        and not isinstance(child, bool)
                        and child > 0
                    ):
                        references[child].add(f"{path.name}:{'/'.join(leaf_path)}")
                    walk(child, leaf_path, child_skipped)
            elif isinstance(value, list):
                for child in value:
                    walk(child, path_parts, skipped)

        walk(payload, ())

    return references, base_ids, base_source_rows


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed-dir", type=Path, default=SEED_DIR)
    args = parser.parse_args()

    formula_source = FORMULA_PATH.read_text(encoding="utf-8")
    mapped_ids, mapped_item_ids, progress_ids = parse_reward_specs(formula_source)
    references, base_ids, base_source_rows = collect_references(args.seed_dir)

    items = load_json(args.seed_dir / "items.json")
    valid_item_ids = {row["id"] for row in items if isinstance(row, dict) and isinstance(row.get("id"), str)}
    missing_items = sorted(mapped_item_ids - valid_item_ids)

    unmapped = sorted(set(references) - mapped_ids)
    missing_base = sorted(base_ids - mapped_ids)

    rewards_source = REWARDS_SERVICE_PATH.read_text(encoding="utf-8")
    panel_source = PANEL_PATH.read_text(encoding="utf-8")
    runtime_currency_wired = "case 'CURRENCY'" in rewards_source and "currencies.add(" in rewards_source
    panel_fallback_removed = all(
        token not in panel_source for token in ("仅记录不发奖", "未开放钱包", "原版资源类型暂未开放对应钱包")
    )
    special_254_read_only = 254 in progress_ids
    special_255_wallet = 255 in mapped_ids and 255 not in progress_ids

    report = {
        "ok": not any(
            (
                unmapped,
                missing_base,
                missing_items,
                not runtime_currency_wired,
                not panel_fallback_removed,
                not special_254_read_only,
                not special_255_wallet,
            )
        ),
        "seedDir": str(args.seed_dir),
        "baseTreasureTypeSourceRows": base_source_rows,
        "baseTreasureTypeResourceIds": len(base_ids),
        "mappedSpecs": len(mapped_ids),
        "referencedTypes": len(references),
        "mappedItemRewards": sorted(mapped_item_ids),
        "readOnlyProgressIds": sorted(progress_ids),
        "runtimeCurrencyWired": runtime_currency_wired,
        "panelFallbackRemoved": panel_fallback_removed,
        "special254ReadOnly": special_254_read_only,
        "special255Wallet": special_255_wallet,
        "missingBaseIds": missing_base,
        "unmappedIds": unmapped,
        "unmappedSites": {str(key): sorted(references[key]) for key in unmapped},
        "missingItemIds": missing_items,
    }
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (OSError, ValueError) as exc:
        print(f"[audit-treasure-types] {exc}", file=sys.stderr)
        raise SystemExit(2)
