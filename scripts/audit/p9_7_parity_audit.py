#!/usr/bin/env python3
r"""
Phase 9.7 限时运营活动与原版对齐独立验收审计。

审计范围：
  1. 读取原始 _decoded_tables.pkl（存在时）核对 42 张运营表 + 2 张创角表基准行数；
  2. 核对 p97-limited-shops / p97-festivals / p97-monetization-events / p97-creation
     四个 seed 文件的实际数组行数与 sourceSummary；
  3. 核对 skill_sounds 291 行全部解析到已登记且非空的 sfx_v2 MP3；
  4. 动态加载共享/服务端 TypeScript 映射，核对 treasure_types 100 个 ID 无一未映射；
  5. 核对支付门控、GM 窗口、WP14B 占位替换、WP20 文案清理等关键接线；
  6. 核对 SQLite/PostgreSQL Drizzle schema、迁移 SQL 与 _journal.json 同步。

用法（在 js-next 根目录）：
  E:\google\workspace\js\.venv\Scripts\python.exe -X utf8 scripts/audit/p9_7_parity_audit.py

可选参数：
  --root <path>       仓库根目录，默认由脚本位置推导
  --raw-root <path>   raw_assets 目录，默认 E:\google\workspace\js\raw_assets
  --json              仅输出 JSON 报告
"""

from __future__ import annotations

import argparse
import json
import pickle
import re
import subprocess
import sys
import tempfile
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Iterator, Mapping, Sequence


JS_ROOT = Path(__file__).resolve().parents[2]
WORKSPACE_ROOT = JS_ROOT.parent
DEFAULT_RAW_ROOT = WORKSPACE_ROOT / "raw_assets"

LIMITED_SHOP_TABLES: dict[str, int] = {
    "shop_limits": 3774,
    "shop_limit_items": 15096,
}

FESTIVAL_TABLES: dict[str, int] = {
    "festival_lottery_settings": 5,
    "festival_lottery_item_templates": 767,
    "chinese_new_year_lottery_items": 300,
    "chinese_new_year_lottery_special_items": 23,
    "christmas_lottery_items": 207,
    "christmas_lottery_extra_items": 112,
    "christmas_lottery_gold_costs": 6,
    "christmas_lottery_times_awards": 18,
    "christmas_recharges": 32,
    "christmas_recharge_chests": 128,
    "christmas_shops": 56,
}

MONETIZATION_TABLES: dict[str, int] = {
    "first_recharge_awards": 9,
    "first_recharge_award_news": 9,
    "first_order_bonuss": 8,
    "fund_templates": 2,
    "fund_returns": 32,
    "fund_return_olds": 32,
    "gift_bags": 5,
    "gift_bag_items": 25,
    "gift_bag_olds": 5,
    "gift_bag_item_olds": 22,
    "gift_templates": 28,
    "gift_template_bonuss": 107,
    "recharge_activity_golds": 48,
    "recharge_activity_items": 30,
    "recharge_activity_packages": 195,
    "recharge_activity_singles": 4,
    "consume_activity_templates": 6,
    "consume_activity_bonuss": 12,
    "cost_times_templates": 108,
    "cost_times_bonuss": 126,
    "gold_consume_lotterys": 8,
    "groupon_templates": 11,
    "groupon_new_templates": 40,
    "packgeneral_shops": 1,
    "packgeneral_times": 1,
    "sp_general_event_settings": 2,
    "sp_general_event_type_chances": 4,
    "lottery_event_settings": 1,
    "lottery_event_type_chances": 4,
}

CREATION_TABLES: dict[str, int] = {
    "create_namess": 319,
    "create_eventss": 34,
}

COMMERCIAL_TABLES: dict[str, int] = {
    **LIMITED_SHOP_TABLES,
    **FESTIVAL_TABLES,
    **MONETIZATION_TABLES,
}

EXPECTED_COMMERCIAL_ROWS = 21_409
EXPECTED_CREATION_ROWS = 353
EXPECTED_SKILL_SOUND_ROWS = 291
EXPECTED_TREASURE_TYPE_ROWS = 100

SEED_GROUPS: tuple[tuple[str, str, dict[str, int]], ...] = (
    ("wp16_limited_shops", "data/tables/seed/p97-limited-shops.json", LIMITED_SHOP_TABLES),
    ("wp17_festivals", "data/tables/seed/p97-festivals.json", FESTIVAL_TABLES),
    ("wp18_monetization", "data/tables/seed/p97-monetization-events.json", MONETIZATION_TABLES),
    ("wp21_creation", "data/tables/seed/p97-creation.json", CREATION_TABLES),
)

REQUIRED_DB_TABLES: tuple[str, ...] = (
    "player_limited_shop_purchases",
    "event_window_overrides",
    "player_recharge_ledger",
    "player_consume_ledger",
    "player_fund_state",
    "player_event_tier_claims",
    "groupon_pools",
    "payment_order_intents",
)

PAYMENT_TABLE_ALIASES: tuple[str, ...] = (
    "payment_order_intents",
    "payment_orders",
    "payment_order_intent",
)

SKILL_MAP_KEYS = {
    "skillsounds",
    "skillsoundmap",
    "skillsoundsmap",
    "skillsoundmappings",
    "skillsoundcatalog",
    "skillsoundcues",
    "skillsoundentries",
    "skillsoundregistry",
}

METADATA_KEYS = {
    "bytes",
    "bitrate",
    "bitratekbps",
    "checksum",
    "clipped",
    "description",
    "desc",
    "duration",
    "durationsec",
    "encodeddurationsec",
    "failures",
    "format",
    "generatedby",
    "label",
    "note",
    "notes",
    "peakdb",
    "priority",
    "role",
    "recipe",
    "reason",
    "resolved",
    "rmsdb",
    "samplerate",
    "selfcheck",
    "selfcheckpassed",
    "sha256",
    "sourceindex",
    "source_index",
    "title",
    "fallback",
    "version",
}


@dataclass
class AuditReport:
    errors: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    sections: dict[str, dict[str, Any]] = field(default_factory=dict)
    metrics: dict[str, Any] = field(default_factory=dict)

    def error(self, message: str) -> None:
        self.errors.append(message)

    def warning(self, message: str) -> None:
        self.warnings.append(message)

    def section(self, name: str, *, ok: bool, **details: Any) -> None:
        self.sections[name] = {"ok": ok, **details}

    def to_dict(self) -> dict[str, Any]:
        return {
            "ok": not self.errors,
            "errors": self.errors,
            "warnings": self.warnings,
            "metrics": self.metrics,
            "sections": self.sections,
        }


@dataclass
class MappingEvidence:
    by_id: dict[int, list[Any]] = field(default_factory=dict)
    by_index: dict[int, list[Any]] = field(default_factory=dict)
    sources: list[str] = field(default_factory=list)

    def add_id(self, key: int, value: Any, source: str) -> None:
        self.by_id.setdefault(key, []).append(value)
        if source not in self.sources:
            self.sources.append(source)

    def add_index(self, index: int, value: Any, source: str) -> None:
        self.by_index.setdefault(index, []).append(value)
        if source not in self.sources:
            self.sources.append(source)

    def merge(self, other: "MappingEvidence") -> None:
        for key, values in other.by_id.items():
            self.by_id.setdefault(key, []).extend(values)
        for key, values in other.by_index.items():
            self.by_index.setdefault(key, []).extend(values)
        for source in other.sources:
            if source not in self.sources:
                self.sources.append(source)


@dataclass
class ManifestInfo:
    document: dict[str, Any]
    events_by_key: dict[str, str]
    aliases: dict[str, str]
    registered_files: set[str]
    skill_event_refs: dict[int, list[str]]
    main_event_count: int
    legacy_event_count: int
    declared_mapping_rows: int | None
    declared_mapped_rows: int | None
    mapping_row_count: int


def normalize_identifier(value: str) -> str:
    return re.sub(r"[^a-z0-9]", "", value.lower())


def iter_json(value: Any, path: str = "$") -> Iterator[tuple[str, Any]]:
    yield path, value
    if isinstance(value, dict):
        for key, child in value.items():
            yield from iter_json(child, f"{path}.{key}")
    elif isinstance(value, list):
        for index, child in enumerate(value):
            yield from iter_json(child, f"{path}[{index}]")


def find_named_lists(document: Any, table_name: str) -> list[tuple[str, list[Any]]]:
    target = normalize_identifier(table_name)
    matches: list[tuple[str, list[Any]]] = []
    for path, value in iter_json(document):
        if isinstance(value, list) and path != "$":
            key = re.split(r"\.|\[", path.split(".")[-1])[0]
            if normalize_identifier(key) == target:
                matches.append((path, value))
    return matches


def find_source_summaries(document: Any) -> list[tuple[str, dict[str, Any]]]:
    summaries: list[tuple[str, dict[str, Any]]] = []
    for path, value in iter_json(document):
        if not isinstance(value, dict):
            continue
        key = path.rsplit(".", 1)[-1]
        if normalize_identifier(key) == "sourcesummary":
            summaries.append((path, value))
    return summaries


def load_json_document(path: Path) -> tuple[Any | None, str | None]:
    try:
        return json.loads(path.read_text(encoding="utf-8")), None
    except FileNotFoundError:
        return None, f"文件不存在: {path}"
    except json.JSONDecodeError as exc:
        return None, f"JSON 无法解析: {path} ({exc.msg}, line {exc.lineno})"
    except OSError as exc:
        return None, f"无法读取 {path}: {exc}"


def audit_seed_group(
    root: Path,
    group_name: str,
    relative_path: str,
    expected_tables: Mapping[str, int],
    report: AuditReport,
) -> tuple[dict[str, list[Any]], dict[str, Any]]:
    before_errors = len(report.errors)
    file_path = root / relative_path
    document, error = load_json_document(file_path)
    if error is not None:
        report.error(f"{group_name}: {error}")
        report.section(group_name, ok=False, path=relative_path, expectedRows=sum(expected_tables.values()))
        return {}, {"expected": sum(expected_tables.values()), "actual": 0}

    rows_by_table: dict[str, list[Any]] = {}
    table_details: dict[str, Any] = {}
    actual_total = 0

    for table_name, expected_count in expected_tables.items():
        matches = find_named_lists(document, table_name)
        if not matches:
            report.error(
                f"{group_name}: seed 缺少表数组 {table_name}（期望 {expected_count} 行，路径 {relative_path}）"
            )
            table_details[table_name] = {"ok": False, "expected": expected_count, "actual": None}
            continue

        selected = matches[0]
        if len(matches) > 1:
            unique_payloads = {json.dumps(payload, sort_keys=True, ensure_ascii=False) for _, payload in matches}
            if len(unique_payloads) == 1:
                report.warning(f"{group_name}: {table_name} 在 seed 中重复出现 {len(matches)} 次，内容一致")
            else:
                paths = ", ".join(path for path, _ in matches)
                report.error(f"{group_name}: {table_name} 在 seed 中存在多个不同数组: {paths}")
                selected = max(matches, key=lambda item: len(item[1]))

        array_path, rows = selected
        rows_by_table[table_name] = rows
        actual_total += len(rows)
        non_object_indexes = [index for index, row in enumerate(rows) if not isinstance(row, dict)]
        count_ok = len(rows) == expected_count
        if not count_ok:
            report.error(
                f"{group_name}: {table_name} 行数不符: actual={len(rows)} expected={expected_count} ({array_path})"
            )
        if non_object_indexes:
            preview = non_object_indexes[:5]
            report.error(f"{group_name}: {table_name} 含非对象行，索引={preview}")
        table_details[table_name] = {
            "ok": count_ok and not non_object_indexes,
            "expected": expected_count,
            "actual": len(rows),
            "path": array_path,
        }

    summary_entries: dict[str, tuple[str, int]] = {}
    for summary_path, summary in find_source_summaries(document):
        normalized = {
            normalize_identifier(str(key)): (str(key), value)
            for key, value in summary.items()
            if isinstance(value, int) and not isinstance(value, bool)
        }
        expected_hits = [key for key in expected_tables if normalize_identifier(key) in normalized]
        if not expected_hits:
            continue
        for table_name, expected_count in expected_tables.items():
            normalized_key = normalize_identifier(table_name)
            if normalized_key not in normalized:
                report.error(f"{group_name}: {summary_path} 未登记 {table_name}")
                continue
            _, value = normalized[normalized_key]
            summary_entries[table_name] = (summary_path, int(value))
            if int(value) != expected_count:
                report.error(
                    f"{group_name}: {summary_path}.{table_name}={value} 与期望 {expected_count} 不一致"
                )
            actual_rows = rows_by_table.get(table_name)
            if actual_rows is not None and len(actual_rows) != int(value):
                report.error(
                    f"{group_name}: {summary_path}.{table_name}={value} 与实际数组 {len(actual_rows)} 不一致"
                )

    ok = len(report.errors) == before_errors
    report.section(
        group_name,
        ok=ok,
        path=relative_path,
        tables=f"{sum(1 for item in table_details.values() if item.get('ok'))}/{len(expected_tables)}",
        rows={"expected": sum(expected_tables.values()), "actual": actual_total},
        details=table_details,
    )
    return rows_by_table, {"expected": sum(expected_tables.values()), "actual": actual_total}


def audit_raw_source_counts(raw_tables: Mapping[str, Any], report: AuditReport) -> None:
    errors_before = len(report.errors)
    checked = 0
    for table_name, expected in {**COMMERCIAL_TABLES, **CREATION_TABLES}.items():
        rows = raw_tables.get(table_name)
        checked += 1
        if not isinstance(rows, list):
            report.error(f"raw_source: 缺少原版表 {table_name}")
        elif len(rows) != expected:
            report.error(f"raw_source: {table_name} 原版行数变化 actual={len(rows)} expected={expected}")

    skill_sounds = raw_tables.get("skill_sounds")
    if not isinstance(skill_sounds, list) or len(skill_sounds) != EXPECTED_SKILL_SOUND_ROWS:
        report.error(
            f"raw_source: skill_sounds 行数变化 actual={len(skill_sounds) if isinstance(skill_sounds, list) else None} "
            f"expected={EXPECTED_SKILL_SOUND_ROWS}"
        )

    treasure_types = raw_tables.get("treasure_types")
    if not isinstance(treasure_types, list) or len(treasure_types) != EXPECTED_TREASURE_TYPE_ROWS:
        report.error(
            "raw_source: treasure_types 行数变化 "
            f"actual={len(treasure_types) if isinstance(treasure_types, list) else None} "
            f"expected={EXPECTED_TREASURE_TYPE_ROWS}"
        )

    report.section(
        "raw_source",
        ok=len(report.errors) == errors_before,
        tablesChecked=checked,
        commercialRows=sum(len(raw_tables.get(name, [])) for name in COMMERCIAL_TABLES if isinstance(raw_tables.get(name), list)),
    )


def extract_expected_skill_rows(raw_tables: Mapping[str, Any] | None) -> list[dict[str, int]]:
    if raw_tables is None:
        return []
    rows = raw_tables.get("skill_sounds")
    if not isinstance(rows, list):
        return []
    expected: list[dict[str, int]] = []
    for index, row in enumerate(rows):
        raw_id = row.get("id") if isinstance(row, dict) else None
        expected.append(
            {
                "index": index,
                "id": int(raw_id) if isinstance(raw_id, int) and not isinstance(raw_id, bool) else 0,
                "hasExplicitId": 1 if isinstance(raw_id, int) and not isinstance(raw_id, bool) else 0,
            }
        )
    return expected


def extract_treasure_ids(raw_tables: Mapping[str, Any] | None) -> list[int]:
    rows = raw_tables.get("treasure_types") if raw_tables is not None else None
    if not isinstance(rows, list) or not rows:
        return list(range(100))
    explicit_ids: list[int] = []
    for row in rows:
        raw_id = row.get("id") if isinstance(row, dict) else None
        if isinstance(raw_id, int) and not isinstance(raw_id, bool) and raw_id not in explicit_ids:
            explicit_ids.append(raw_id)
    # P9.7 合同以 1..100 为 BASE 资源号；0 只有在原始表显式定义或被 seed 引用时才纳入，
    # 不把缺少 id 的模板描述行（如 general）私自当成可发奖资源。
    ids = set(range(1, 101)) | set(explicit_ids)
    return sorted(ids)


def collect_seed_treasure_references(root: Path) -> dict[int, set[str]]:
    """收集全部 seed 实际数据区的 treasure_type 引用（排除 meta/sourceSummary 计数）。"""
    references: dict[int, set[str]] = {}
    seed_dir = root / "data/tables/seed"
    if not seed_dir.exists():
        return references

    metadata_keys = {"meta", "sourcesummary", "source", "diagnostics", "fieldcoverage"}
    for path in sorted(seed_dir.glob("*.json")):
        document, error = load_json_document(path)
        if error is not None:
            continue
        data_root = document.get("tables", document) if isinstance(document, dict) else document

        stack: list[tuple[str, Any]] = [("$", data_root)]
        while stack:
            json_path, value = stack.pop()
            if isinstance(value, dict):
                for key, child in value.items():
                    normalized_key = normalize_identifier(str(key))
                    if normalized_key in metadata_keys:
                        continue
                    if isinstance(child, dict):
                        stack.append((f"{json_path}.{key}", child))
                        continue
                    if isinstance(child, list):
                        stack.append((f"{json_path}.{key}", child))
                        continue
                    is_treasure_type_field = (
                        "treasure" in normalized_key
                        and "type" in normalized_key
                        and "count" not in normalized_key
                        and not normalized_key.endswith("treasuretypes")
                    )
                    is_treasure_id_field = (
                        normalized_key.endswith("treasure")
                        and not any(
                            token in normalized_key
                            for token in ("count", "amount", "num", "price", "table", "types")
                        )
                    )
                    if is_treasure_type_field or is_treasure_id_field:
                        raw_value: int | None = None
                        if isinstance(child, int) and not isinstance(child, bool):
                            raw_value = child
                        elif isinstance(child, str) and child.strip().isdigit():
                            raw_value = int(child.strip())
                        if raw_value is not None and raw_value >= 0:
                            references.setdefault(raw_value, set()).add(
                                f"{path.name}:{json_path}.{key}"
                            )
            elif isinstance(value, list):
                for index, child in enumerate(value):
                    if isinstance(child, (dict, list)):
                        stack.append((f"{json_path}[{index}]", child))
    return references


def _string_value(value: Any) -> str | None:
    return value.strip() if isinstance(value, str) and value.strip() else None


def parse_manifest_info(sfx_dir: Path, report: AuditReport) -> ManifestInfo | None:
    manifest_path = sfx_dir / "manifest.json"
    document, error = load_json_document(manifest_path)
    if error is not None or not isinstance(document, dict):
        report.error(f"skill_sounds: {error or f'{manifest_path} 顶层必须是对象'}")
        return None

    events_by_key: dict[str, str] = {}
    registered_files: set[str] = set()
    skill_event_refs: dict[int, list[str]] = {}
    event_list_specs: list[tuple[str, list[Any]]] = []
    for list_key in (
        "events",
        "legacyBattleEvents",
        "legacyEvents",
        "battleEvents",
        "sfxEvents",
        "entries",
        "sounds",
    ):
        raw_events = document.get(list_key)
        if isinstance(raw_events, list):
            event_list_specs.append((list_key, raw_events))
    if not event_list_specs:
        report.error("skill_sounds: sfx_v2/manifest.json 未找到任何事件数组（events/legacyBattleEvents 等）")
        event_list_specs = [("events", [])]

    duplicate_keys: list[str] = []
    duplicate_files: list[str] = []
    event_list_counts: dict[str, int] = {}
    for list_key, events in event_list_specs:
        accepted = 0
        for index, raw_event in enumerate(events):
            if not isinstance(raw_event, dict):
                report.error(f"skill_sounds: manifest.{list_key}[{index}] 不是对象")
                continue
            event_key = _string_value(
                raw_event.get("eventKey")
                or raw_event.get("event_key")
                or raw_event.get("key")
                or raw_event.get("sourceName")
                or raw_event.get("source_name")
            )
            file_value = _string_value(
                raw_event.get("file")
                or raw_event.get("path")
                or raw_event.get("relativePath")
                or raw_event.get("relative_path")
            )
            if not event_key or not file_value:
                report.error(f"skill_sounds: manifest.{list_key}[{index}] 缺少 eventKey/sourceName 或 file/path")
                continue
            basename = Path(file_value.replace("\\", "/")).name
            if event_key in events_by_key:
                duplicate_keys.append(event_key)
            events_by_key[event_key] = basename
            if basename in registered_files:
                duplicate_files.append(basename)
            registered_files.add(basename)
            accepted += 1

            for field_name in (
                "skillSoundIds",
                "skill_sound_ids",
                "skillSoundId",
                "skill_sound_id",
                "sourceSkillSoundIds",
                "source_skill_sound_ids",
            ):
                field_value = raw_event.get(field_name)
                values = field_value if isinstance(field_value, list) else [field_value]
                for raw_id in values:
                    if isinstance(raw_id, int) and not isinstance(raw_id, bool):
                        skill_event_refs.setdefault(raw_id, []).append(basename)
                    elif isinstance(raw_id, str) and raw_id.isdigit():
                        skill_event_refs.setdefault(int(raw_id), []).append(basename)
        event_list_counts[list_key] = accepted

    if duplicate_keys:
        report.error(f"skill_sounds: manifest 存在重复 eventKey: {duplicate_keys[:10]}")
    if duplicate_files:
        report.error(f"skill_sounds: manifest 存在重复 file: {duplicate_files[:10]}")

    aliases: dict[str, str] = {}
    for alias_key in ("aliases", "legacyAliases"):
        raw_aliases = document.get(alias_key)
        if isinstance(raw_aliases, dict):
            for key, value in raw_aliases.items():
                if isinstance(key, str) and isinstance(value, str):
                    aliases[key] = value

    self_check = document.get("selfCheck")
    if isinstance(self_check, dict):
        if self_check.get("allPassed") is False:
            report.error(f"skill_sounds: manifest selfCheck.allPassed=false ({self_check.get('failures')})")
        expected_count = self_check.get("expectedCount")
        generated_count = self_check.get("generatedCount")
        main_events = document.get("events") if isinstance(document.get("events"), list) else []
        if isinstance(expected_count, int) and expected_count != len(main_events):
            report.error(
                f"skill_sounds: manifest selfCheck.expectedCount={expected_count} 与 events={len(main_events)} 不一致"
            )
        if isinstance(generated_count, int) and generated_count != len(main_events):
            report.error(
                f"skill_sounds: manifest selfCheck.generatedCount={generated_count} 与 events={len(main_events)} 不一致"
            )

    legacy_self = document.get("legacyBattleSelfCheck")
    if isinstance(legacy_self, dict):
        if legacy_self.get("allPassed") is False:
            report.error(
                f"skill_sounds: manifest legacyBattleSelfCheck.allPassed=false "
                f"({legacy_self.get('missingReferences')})"
            )
        expected_source_count = legacy_self.get("expectedSourceCount")
        generated_count = legacy_self.get("generatedCount")
        legacy_events = document.get("legacyBattleEvents")
        legacy_count = len(legacy_events) if isinstance(legacy_events, list) else 0
        if isinstance(expected_source_count, int) and expected_source_count != 88:
            report.error(
                f"skill_sounds: legacyBattleSelfCheck.expectedSourceCount={expected_source_count} != 88"
            )
        if isinstance(generated_count, int) and generated_count != 88:
            report.error(f"skill_sounds: legacyBattleSelfCheck.generatedCount={generated_count} != 88")
        if legacy_count != 88:
            report.error(f"skill_sounds: manifest.legacyBattleEvents={legacy_count} != 88")
        if legacy_self.get("missingReferences"):
            report.error(f"skill_sounds: legacyBattleSelfCheck 存在 missingReferences")

    mapping_section = document.get("skillSoundMappings")
    declared_mapping_rows: int | None = None
    declared_mapped_rows: int | None = None
    mapping_rows = mapping_section.get("rows") if isinstance(mapping_section, dict) else None
    mapping_row_count = len(mapping_rows) if isinstance(mapping_rows, list) else 0
    if isinstance(mapping_section, dict):
        raw_mapping_aliases = mapping_section.get("aliases")
        if isinstance(raw_mapping_aliases, dict):
            for key, value in raw_mapping_aliases.items():
                if isinstance(key, str) and isinstance(value, str):
                    aliases[key] = value
        raw_row_count = mapping_section.get("rowCount")
        raw_mapped_count = mapping_section.get("mappedRowCount")
        raw_unresolved_count = mapping_section.get("unresolvedRowCount")
        if isinstance(raw_row_count, int):
            declared_mapping_rows = raw_row_count
            if raw_row_count != EXPECTED_SKILL_SOUND_ROWS:
                report.error(
                    f"skill_sounds: skillSoundMappings.rowCount={raw_row_count} != {EXPECTED_SKILL_SOUND_ROWS}"
                )
        if isinstance(raw_mapped_count, int):
            declared_mapped_rows = raw_mapped_count
            if raw_mapped_count != EXPECTED_SKILL_SOUND_ROWS:
                report.error(
                    f"skill_sounds: skillSoundMappings.mappedRowCount={raw_mapped_count} != {EXPECTED_SKILL_SOUND_ROWS}"
                )
        if isinstance(raw_unresolved_count, int) and raw_unresolved_count != 0:
            report.error(
                f"skill_sounds: skillSoundMappings.unresolvedRowCount={raw_unresolved_count} != 0"
            )
        if mapping_rows is not None and mapping_row_count != EXPECTED_SKILL_SOUND_ROWS:
            report.error(
                f"skill_sounds: skillSoundMappings.rows={mapping_row_count} != {EXPECTED_SKILL_SOUND_ROWS}"
            )

    return ManifestInfo(
        document=document,
        events_by_key=events_by_key,
        aliases=aliases,
        registered_files=registered_files,
        skill_event_refs=skill_event_refs,
        main_event_count=event_list_counts.get("events", 0),
        legacy_event_count=event_list_counts.get("legacyBattleEvents", 0),
        declared_mapping_rows=declared_mapping_rows,
        declared_mapped_rows=declared_mapped_rows,
        mapping_row_count=mapping_row_count,
    )


def parse_cues_catalog(root: Path) -> dict[str, str]:
    cues_path = root / "apps/client/src/audio/cues.ts"
    if not cues_path.exists():
        return {}
    try:
        text = cues_path.read_text(encoding="utf-8")
    except OSError:
        return {}
    catalog: dict[str, str] = {}
    for key, path in re.findall(r"['\"]([^'\"]+)['\"]\s*:\s*['\"](audio/[^'\"]+\.mp3)['\"]", text):
        catalog[key] = Path(path).name
    return catalog


def _iter_numbered_entries(container: Any) -> tuple[list[tuple[int, Any]], list[tuple[int, Any]]]:
    by_id: list[tuple[int, Any]] = []
    by_index: list[tuple[int, Any]] = []
    if isinstance(container, dict):
        for key, value in container.items():
            key_text = str(key).strip()
            if key_text.isdigit():
                by_id.append((int(key_text), value))
            elif key_text.startswith(("skill:", "id:")):
                suffix = key_text.split(":", 1)[1]
                if suffix.isdigit():
                    by_id.append((int(suffix), value))
    elif isinstance(container, list):
        for index, entry in enumerate(container):
            if isinstance(entry, dict):
                explicit_ids: list[int] = []
                for id_field in (
                    "skillSoundId",
                    "skill_sound_id",
                    "soundId",
                    "sound_id",
                    "sourceId",
                    "source_id",
                    "id",
                ):
                    raw_id = entry.get(id_field)
                    if isinstance(raw_id, int) and not isinstance(raw_id, bool):
                        explicit_ids.append(raw_id)
                    elif isinstance(raw_id, str) and raw_id.isdigit():
                        explicit_ids.append(int(raw_id))
                for explicit_id in explicit_ids:
                    by_id.append((explicit_id, entry))
                for index_field in ("sourceIndex", "source_index", "rowIndex", "row_index"):
                    raw_index = entry.get(index_field)
                    if isinstance(raw_index, int) and not isinstance(raw_index, bool):
                        by_index.append((raw_index, entry))
                if not explicit_ids and not any(
                    field in entry for field in ("sourceIndex", "source_index", "rowIndex", "row_index")
                ):
                    by_index.append((index, entry))
            else:
                by_index.append((index, entry))
    return by_id, by_index


def add_mapping_container(evidence: MappingEvidence, container: Any, source: str) -> None:
    if isinstance(container, dict):
        for wrapper in ("rows", "entries", "items", "mappings", "data"):
            nested = container.get(wrapper)
            if isinstance(nested, (dict, list)):
                add_mapping_container(evidence, nested, f"{source}.{wrapper}")
    by_id, by_index = _iter_numbered_entries(container)
    for key, value in by_id:
        evidence.add_id(key, value, source)
    for index, value in by_index:
        evidence.add_index(index, value, source)


def collect_json_mapping_evidence(
    root: Path,
    sfx_dir: Path,
    manifest: ManifestInfo | None,
) -> MappingEvidence:
    evidence = MappingEvidence()
    candidates: list[Path] = []
    if sfx_dir.exists():
        candidates.extend(sorted(sfx_dir.glob("*.json")))
    seed_dir = root / "data/tables/seed"
    if seed_dir.exists():
        for path in sorted(seed_dir.glob("p97*.json")):
            normalized = normalize_identifier(path.name)
            if "audio" in normalized or "sound" in normalized:
                candidates.append(path)

    seen_paths: set[Path] = set()
    for path in candidates:
        resolved = path.resolve()
        if resolved in seen_paths:
            continue
        seen_paths.add(resolved)
        document, error = load_json_document(path)
        if error is not None:
            continue
        file_indicates_map = any(token in normalize_identifier(path.name) for token in ("skill", "sound"))
        if file_indicates_map and isinstance(document, dict):
            numeric_keys = [key for key in document if str(key).strip().isdigit()]
            if numeric_keys:
                add_mapping_container(evidence, document, path.relative_to(root).as_posix())
        for json_path, value in iter_json(document):
            if isinstance(value, (dict, list)):
                leaf_key = re.split(r"\.|\[", json_path.split(".")[-1])[0]
                if normalize_identifier(leaf_key) in SKILL_MAP_KEYS:
                    add_mapping_container(evidence, value, f"{path.relative_to(root).as_posix()}:{json_path}")

    if manifest is not None:
        for skill_id, files in manifest.skill_event_refs.items():
            for file_name in files:
                evidence.add_id(skill_id, file_name, "sfx_v2/manifest.json:events")
    return evidence


def _find_tsx_cli(root: Path) -> Path | None:
    candidates = (
        root / "apps/server/node_modules/tsx/dist/cli.mjs",
        root / "apps/client/node_modules/tsx/dist/cli.mjs",
        root / "node_modules/tsx/dist/cli.mjs",
    )
    return next((path for path in candidates if path.exists()), None)


def run_ts_probe(
    root: Path,
    modules: Sequence[Path],
    export_pattern: str,
    ids: Sequence[int],
    records: Mapping[str, Any] | None = None,
) -> tuple[list[dict[str, Any]], str | None]:
    tsx_cli = _find_tsx_cli(root)
    if tsx_cli is None:
        return [], "找不到 tsx CLI，无法动态核验 TypeScript 映射"
    existing_modules = [path.resolve() for path in modules if path.exists()]
    if not existing_modules:
        return [], "没有可加载的 TypeScript 映射模块"

    probe_source = r"""
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';

const config = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const exportPattern = new RegExp(config.exportPattern, 'i');
const callablePattern = /(resolve|map|reward|convert|normalize|lookup|get|skill)/i;

function clean(value) {
  if (value === undefined) return null;
  if (value === null || typeof value === 'boolean' || typeof value === 'number' || typeof value === 'string') {
    return value;
  }
  if (typeof value === 'bigint') return value.toString();
  if (value instanceof Map) {
    return Object.fromEntries(Array.from(value.entries()).map(([k, v]) => [String(k), clean(v)]));
  }
  if (value instanceof Set) return Array.from(value.values()).map(clean);
  if (Array.isArray(value)) return value.slice(0, 500).map(clean);
  if (typeof value === 'object') {
    const out = {};
    for (const [key, child] of Object.entries(value).slice(0, 500)) out[key] = clean(child);
    return out;
  }
  return String(value);
}

const output = [];
for (const modulePath of config.modules) {
  let mod;
  try {
    mod = await import(pathToFileURL(modulePath).href);
  } catch (error) {
    output.push({ module: modulePath, importError: String(error?.stack || error) });
    continue;
  }
  for (const [exportName, exported] of Object.entries(mod)) {
    if (!exportPattern.test(exportName)) continue;
    if (typeof exported === 'function' && callablePattern.test(exportName)) {
      const results = {};
      for (const id of config.ids) {
        let value = null;
        let error = null;
        const record = config.records?.[String(id)];
        try {
          value = record === undefined
            ? exported(id, 1, { id, skillSoundId: id, sourceIndex: id })
            : exported(record, id, 1);
        } catch (firstError) {
          try {
            value = exported(id, 1);
          } catch (secondError) {
            error = String(secondError?.message || secondError);
          }
        }
        results[String(id)] = { value: clean(value), error };
      }
      output.push({ module: modulePath, exportName, kind: 'function', results });
    } else if (typeof exported !== 'function') {
      output.push({ module: modulePath, exportName, kind: 'value', value: clean(exported) });
    }
  }
}
console.log(JSON.stringify(output));
"""
    with tempfile.TemporaryDirectory(prefix="p97-audit-") as temp_dir:
        temp = Path(temp_dir)
        probe_path = temp / "probe.mjs"
        config_path = temp / "config.json"
        probe_path.write_text(probe_source, encoding="utf-8")
        config_path.write_text(
            json.dumps(
                {
                    "modules": [str(path) for path in existing_modules],
                    "exportPattern": export_pattern,
                    "ids": list(ids),
                    "records": dict(records or {}),
                },
                ensure_ascii=False,
            ),
            encoding="utf-8",
        )
        try:
            completed = subprocess.run(
                ["node", str(tsx_cli), str(probe_path), str(config_path)],
                cwd=root,
                capture_output=True,
                text=True,
                encoding="utf-8",
                timeout=120,
                check=False,
            )
        except (OSError, subprocess.TimeoutExpired) as exc:
            return [], f"TS 探针执行失败: {exc}"
    if completed.returncode != 0:
        detail = (completed.stderr or completed.stdout or "").strip()
        return [], f"TS 探针返回 {completed.returncode}: {detail[:1000]}"
    stdout = completed.stdout.strip().splitlines()
    if not stdout:
        return [], "TS 探针无输出"
    try:
        parsed = json.loads(stdout[-1])
    except json.JSONDecodeError as exc:
        return [], f"TS 探针输出不是 JSON: {exc}"
    return parsed if isinstance(parsed, list) else [], None


def audio_mapping_modules(root: Path) -> list[Path]:
    audio_dir = root / "apps/client/src/audio"
    modules: list[Path] = []
    if audio_dir.exists():
        for path in sorted(audio_dir.glob("*.ts")):
            try:
                text = path.read_text(encoding="utf-8")
            except OSError:
                continue
            if "skill" in path.stem.lower() and "sound" in path.stem.lower():
                modules.append(path)
            elif re.search(r"skill[_A-Za-z0-9-]*sound|skillSound", text):
                modules.append(path)
    shared_formulas = root / "packages/shared/src/formulas"
    if shared_formulas.exists():
        for path in sorted(shared_formulas.glob("*skill*sound*.ts")):
            modules.append(path)
    return modules


def collect_ts_skill_evidence(
    root: Path,
    raw_tables: Mapping[str, Any] | None,
) -> tuple[MappingEvidence, str | None]:
    evidence = MappingEvidence()
    modules = audio_mapping_modules(root)
    if not modules:
        return evidence, None
    expected_rows = extract_expected_skill_rows(raw_tables)
    ids = [row["id"] for row in expected_rows] if expected_rows else list(range(EXPECTED_SKILL_SOUND_ROWS))
    raw_skill_rows = raw_tables.get("skill_sounds") if raw_tables is not None else None
    records: dict[str, Any] = {}
    if isinstance(raw_skill_rows, list) and expected_rows:
        for row in expected_rows:
            raw_row = raw_skill_rows[int(row["index"])]
            if isinstance(raw_row, dict):
                records[str(row["id"])] = raw_row
    snapshots, error = run_ts_probe(
        root,
        modules,
        r"skill|legacy.*sound|sound.*legacy",
        ids,
        records=records,
    )
    if error is not None:
        return evidence, error
    shared_ids = root.resolve()
    for snapshot in snapshots:
        module_path = Path(str(snapshot.get("module", "")))
        try:
            label = module_path.relative_to(shared_ids).as_posix()
        except ValueError:
            label = str(module_path)
        kind = snapshot.get("kind")
        export_name = str(snapshot.get("exportName", "export"))
        if kind == "value":
            add_mapping_container(evidence, snapshot.get("value"), f"{label}:{export_name}")
        elif kind == "function":
            results = snapshot.get("results")
            if isinstance(results, dict):
                mapped_results: dict[str, Any] = {}
                for raw_id, payload in results.items():
                    if isinstance(payload, dict) and payload.get("error") is None and payload.get("value") is not None:
                        mapped_results[str(raw_id)] = payload.get("value")
                add_mapping_container(evidence, mapped_results, f"{label}:{export_name}")
    return evidence, None


def flatten_mapping_references(value: Any) -> list[str]:
    refs: list[str] = []
    if isinstance(value, str):
        text = value.strip()
        if text:
            refs.append(text)
        return refs
    if isinstance(value, list):
        for item in value:
            refs.extend(flatten_mapping_references(item))
        return refs
    if isinstance(value, dict):
        for key, child in value.items():
            normalized = normalize_identifier(str(key))
            if normalized in METADATA_KEYS or normalized in {
                "id",
                "skillsoundid",
                "soundid",
                "rowindex",
                "index",
                "sourceid",
            }:
                continue
            refs.extend(flatten_mapping_references(child))
    return refs


def resolve_sound_reference(
    reference: str,
    sfx_dir: Path,
    manifest: ManifestInfo,
    cues_catalog: Mapping[str, str],
    disk_files: Mapping[str, Path],
) -> tuple[str | None, str | None]:
    text = reference.strip()
    if not text:
        return None, "空引用"
    normalized = text.replace("\\", "/")

    visited: set[str] = set()
    current = normalized
    for _ in range(6):
        if current in visited:
            break
        visited.add(current)
        if current in manifest.events_by_key:
            return manifest.events_by_key[current], None
        if current in cues_catalog:
            candidate = cues_catalog[current]
            if candidate in manifest.registered_files:
                return candidate, None
        alias_target = manifest.aliases.get(current)
        if alias_target:
            current = alias_target
            continue
        break

    resolved_name = current
    if "/" in resolved_name:
        candidate = Path(resolved_name).name
        if candidate in disk_files or candidate in manifest.registered_files:
            return candidate, None
    if resolved_name in disk_files or resolved_name in manifest.registered_files:
        return resolved_name, None
    if not resolved_name.endswith(".mp3"):
        with_suffix = f"{resolved_name}.mp3"
        if with_suffix in disk_files or with_suffix in manifest.registered_files:
            return with_suffix, None
    if "/" in resolved_name:
        return None, f"{reference!r} 指向未知路径"
    return None, f"{reference!r} 既非 manifest eventKey/alias，也无法解析到 sfx_v2 MP3"


def validate_skill_sound_mapping(
    evidence: MappingEvidence,
    expected_rows: Sequence[Mapping[str, int]],
    manifest: ManifestInfo,
    sfx_dir: Path,
    cues_catalog: Mapping[str, str],
) -> tuple[bool, dict[str, Any]]:
    errors: list[str] = []
    disk_files = {
        path.name: path
        for path in sfx_dir.glob("*.mp3")
        if path.is_file()
    } if sfx_dir.exists() else {}

    resolved_rows: dict[int, set[str]] = {}
    unresolved_refs: list[tuple[int, str, str]] = []
    unregistered_files: dict[str, list[int]] = {}
    missing_files: dict[str, list[int]] = {}
    empty_files: dict[str, list[int]] = {}

    def record_file_issue(
        buckets: dict[str, list[int]],
        file_name: str,
        row_key: int,
    ) -> None:
        buckets.setdefault(file_name, []).append(row_key)

    def row_references(index: int, source_id: int, has_explicit_id: bool) -> list[Any]:
        refs: list[Any] = []
        if has_explicit_id and source_id in evidence.by_id:
            refs.extend(evidence.by_id[source_id])
        elif index in evidence.by_index:
            refs.extend(evidence.by_index[index])
        elif source_id in evidence.by_id:
            refs.extend(evidence.by_id[source_id])
        elif not has_explicit_id and 0 in evidence.by_id:
            refs.extend(evidence.by_id[0])
        return refs

    if expected_rows:
        for row in expected_rows:
            index = int(row["index"])
            source_id = int(row["id"])
            has_explicit_id = bool(row["hasExplicitId"])
            raw_values = row_references(index, source_id, has_explicit_id)
            refs: list[str] = []
            for value in raw_values:
                refs.extend(flatten_mapping_references(value))
            if not refs:
                errors.append(f"skill_sounds: 行 index={index} id={source_id} 无映射")
                continue
            for reference in refs:
                resolved, resolve_error = resolve_sound_reference(
                    reference,
                    sfx_dir,
                    manifest,
                    cues_catalog,
                    disk_files,
                )
                if resolved is None:
                    unresolved_refs.append((source_id, reference, resolve_error or "无法解析"))
                    continue
                if resolved not in manifest.registered_files:
                    record_file_issue(unregistered_files, resolved, source_id)
                    continue
                if resolved not in disk_files:
                    record_file_issue(missing_files, resolved, source_id)
                    continue
                if disk_files[resolved].stat().st_size <= 0:
                    record_file_issue(empty_files, resolved, source_id)
                    continue
                resolved_rows.setdefault(index, set()).add(resolved)
    else:
        if evidence.by_index:
            for index, raw_values in sorted(evidence.by_index.items()):
                refs = [ref for value in raw_values for ref in flatten_mapping_references(value)]
                if refs:
                    resolved_rows[index] = set()
                for reference in refs:
                    resolved, resolve_error = resolve_sound_reference(
                        reference, sfx_dir, manifest, cues_catalog, disk_files
                    )
                    if resolved is None:
                        unresolved_refs.append((index, reference, resolve_error or "无法解析"))
                    elif resolved not in manifest.registered_files:
                        record_file_issue(unregistered_files, resolved, index)
                    elif resolved not in disk_files:
                        record_file_issue(missing_files, resolved, index)
                    elif disk_files[resolved].stat().st_size <= 0:
                        record_file_issue(empty_files, resolved, index)
                    else:
                        resolved_rows.setdefault(index, set()).add(resolved)
        if evidence.by_id:
            cursor = 0
            for key, raw_values in sorted(evidence.by_id.items()):
                index = cursor
                cursor += 1
                refs = [ref for value in raw_values for ref in flatten_mapping_references(value)]
                if refs:
                    resolved_rows.setdefault(index, set())
                for reference in refs:
                    resolved, resolve_error = resolve_sound_reference(
                        reference, sfx_dir, manifest, cues_catalog, disk_files
                    )
                    if resolved is None:
                        unresolved_refs.append((key, reference, resolve_error or "无法解析"))
                    elif resolved not in manifest.registered_files:
                        record_file_issue(unregistered_files, resolved, key)
                    elif resolved not in disk_files:
                        record_file_issue(missing_files, resolved, key)
                    elif disk_files[resolved].stat().st_size <= 0:
                        record_file_issue(empty_files, resolved, key)
                    else:
                        resolved_rows.setdefault(index, set()).add(resolved)

    for issue_label, bucket in (
        ("未在 manifest 登记", unregistered_files),
        ("磁盘 MP3 不存在", missing_files),
        ("磁盘 MP3 为空", empty_files),
    ):
        for file_name, row_keys in sorted(bucket.items()):
            preview = sorted(set(row_keys))[:8]
            errors.append(
                f"skill_sounds: {len(row_keys)} 行解析到{issue_label}文件 {file_name}（示例行 {preview}）"
            )
    invalid_files = set(unregistered_files) | set(missing_files) | set(empty_files)

    for source_id, reference, reason in unresolved_refs[:100]:
        errors.append(f"skill_sounds: id={source_id} 引用 {reference!r} 未解析（{reason}）")
    if len(unresolved_refs) > 100:
        errors.append(f"skill_sounds: 仍有 {len(unresolved_refs) - 100} 条未解析引用未逐条列出")

    expected_count = len(expected_rows) if expected_rows else EXPECTED_SKILL_SOUND_ROWS
    mapped_count = sum(1 for index, files in resolved_rows.items() if files)
    if not expected_rows:
        evidence_count = len(evidence.by_index) if evidence.by_index else len(evidence.by_id)
        if evidence_count != EXPECTED_SKILL_SOUND_ROWS:
            errors.append(
                f"skill_sounds: 无 raw 基准时映射条目数必须为 {EXPECTED_SKILL_SOUND_ROWS}，actual={evidence_count}"
            )
    if mapped_count != expected_count:
        errors.append(f"skill_sounds: 仅 {mapped_count}/{expected_count} 行解析到有效 MP3")

    unresolved_files = sorted(
        file_name
        for file_name in manifest.registered_files
        if file_name not in disk_files or disk_files[file_name].stat().st_size <= 0
    )
    if unresolved_files:
        errors.append(f"skill_sounds: manifest 登记但磁盘缺失/为空的 MP3: {unresolved_files[:20]}")

    ok = not errors
    details = {
        "ok": ok,
        "mapped": mapped_count,
        "expected": expected_count,
        "mappingSources": evidence.sources,
        "manifestEvents": len(manifest.events_by_key),
        "mainEvents": manifest.main_event_count,
        "legacyEvents": manifest.legacy_event_count,
        "declaredMappingRows": manifest.declared_mapping_rows,
        "declaredMappedRows": manifest.declared_mapped_rows,
        "mappingRows": manifest.mapping_row_count,
        "diskMp3": len(disk_files),
        "unresolvedReferences": len(unresolved_refs),
        "invalidFiles": sorted(invalid_files),
        "errors": errors,
    }
    return ok, details


def audit_skill_sounds(
    root: Path,
    raw_tables: Mapping[str, Any] | None,
    report: AuditReport,
) -> None:
    errors_before = len(report.errors)
    sfx_dir = root / "apps/client/public/assets/audio/sfx_v2"
    manifest = parse_manifest_info(sfx_dir, report)
    if manifest is None:
        report.section("skill_sounds", ok=False, expected=EXPECTED_SKILL_SOUND_ROWS, mapped=0)
        return

    clues = parse_cues_catalog(root)
    expected_rows = extract_expected_skill_rows(raw_tables)
    evidence = collect_json_mapping_evidence(root, sfx_dir, manifest)
    ts_evidence, ts_error = collect_ts_skill_evidence(root, raw_tables)
    if ts_error is not None:
        report.error(f"skill_sounds: {ts_error}")
    evidence.merge(ts_evidence)
    ok, details = validate_skill_sound_mapping(evidence, expected_rows, manifest, sfx_dir, clues)
    for message in details.get("errors", []):
        report.error(message)
    report.section("skill_sounds", **{**details, "ok": ok and len(report.errors) == errors_before})
    report.metrics["skillSounds"] = {
        "mapped": details["mapped"],
        "expected": details["expected"],
        "manifestEvents": details["manifestEvents"],
    }


def treasure_probe_modules(root: Path) -> list[Path]:
    modules: list[Path] = []
    shared_root = root / "packages/shared/src"
    if shared_root.exists():
        index = shared_root / "index.ts"
        if index.exists():
            modules.append(index)
        formulas = shared_root / "formulas"
        if formulas.exists():
            for path in sorted(formulas.glob("*.ts")):
                if path.name.endswith(".test.ts"):
                    continue
                try:
                    text = path.read_text(encoding="utf-8")
                except OSError:
                    continue
                if "treasure" in path.stem.lower() or "treasure" in text.lower():
                    if path not in modules:
                        modules.append(path)
    for relative in ("apps/server/src/services/rewards.ts", "apps/server/src/services/wp12-content.ts"):
        path = root / relative
        if path.exists():
            modules.append(path)
    return modules


def _extract_numeric_id_map(value: Any) -> dict[int, Any] | None:
    if not isinstance(value, dict):
        return None
    mapped: dict[int, Any] = {}
    for key, child in value.items():
        key_text = str(key).strip()
        if key_text.isdigit():
            mapped[int(key_text)] = child
    for wrapper_key in ("specs", "mapping", "map", "rewards", "entries", "items"):
        wrapper = value.get(wrapper_key)
        if isinstance(wrapper, dict):
            nested = _extract_numeric_id_map(wrapper)
            if nested:
                mapped.update(nested)
    return mapped or None


def _treasure_result_supported(value: Any) -> bool:
    if value is None or value is False:
        return False
    if isinstance(value, dict):
        if isinstance(value, dict) and ("rewards" in value or "unmapped" in value):
            rewards = value.get("rewards")
            unmapped = value.get("unmapped")
            return (
                isinstance(rewards, list)
                and len(rewards) > 0
                and (not isinstance(unmapped, list) or len(unmapped) == 0)
            )
        if value.get("ok") is False:
            return False
        if value.get("ok") is True:
            return True
        if str(value.get("mode", "")).lower() == "unsupported":
            return False
        if value.get("mapped") is False or value.get("unmapped") is True:
            return False
        upper_keys = {str(key).lower() for key in value}
        if upper_keys & {
            "kind",
            "rewardtype",
            "reward_type",
            "grant",
            "currency",
            "itemid",
            "item_id",
            "type",
            "key",
        }:
            if "reason" in upper_keys and not (upper_keys & {"kind", "grant", "rewardtype", "reward_type"}):
                return False
            return True
        if isinstance(value.get("grant"), dict):
            return True
        if value and all(isinstance(child, dict) for child in value.values()):
            return all(_treasure_result_supported(child) for child in value.values())
        return bool(value)
    if isinstance(value, str):
        lowered = value.strip().lower()
        return bool(lowered) and "unsupported" not in lowered and "unmapped" not in lowered
    return bool(value)


def evaluate_treasure_probe(
    snapshots: Sequence[Mapping[str, Any]],
    expected_ids: Sequence[int],
) -> tuple[bool, dict[str, Any]]:
    candidates: list[tuple[str, dict[int, Any]]] = []
    for snapshot in snapshots:
        export_name = str(snapshot.get("exportName", "export"))
        module_path = str(snapshot.get("module", ""))
        label = f"{Path(module_path).name}:{export_name}"
        if snapshot.get("kind") == "value":
            id_map = _extract_numeric_id_map(snapshot.get("value"))
            if id_map:
                candidates.append((label, id_map))
        elif snapshot.get("kind") == "function":
            results = snapshot.get("results")
            if not isinstance(results, dict):
                continue
            id_map: dict[int, Any] = {}
            for raw_id, payload in results.items():
                if not str(raw_id).isdigit() or not isinstance(payload, dict):
                    continue
                if payload.get("error") is None:
                    id_map[int(raw_id)] = payload.get("value")
            if id_map:
                candidates.append((label, id_map))

    best_label = "<none>"
    best_missing = list(expected_ids)
    best_mapped: dict[int, Any] = {}
    for label, id_map in candidates:
        mapped = {
            expected_id: id_map.get(expected_id)
            for expected_id in expected_ids
            if expected_id in id_map and _treasure_result_supported(id_map.get(expected_id))
        }
        missing = [expected_id for expected_id in expected_ids if expected_id not in mapped]
        if len(missing) < len(best_missing):
            best_label = label
            best_missing = missing
            best_mapped = mapped
        if not missing:
            break

    return not best_missing, {
        "candidate": best_label,
        "mapped": len(best_mapped),
        "expected": len(expected_ids),
        "missingIds": best_missing,
        "candidateCount": len(candidates),
    }


def audit_treasure_types(
    root: Path,
    raw_tables: Mapping[str, Any] | None,
    report: AuditReport,
) -> None:
    errors_before = len(report.errors)
    base_ids = extract_treasure_ids(raw_tables)
    seed_references = collect_seed_treasure_references(root)
    expected_ids = sorted(set(base_ids) | set(seed_references))
    modules = treasure_probe_modules(root)
    snapshots, probe_error = run_ts_probe(root, modules, r"treasure", expected_ids)
    import_errors = [item.get("importError") for item in snapshots if item.get("importError")]
    if probe_error is not None:
        report.error(f"treasure_types: {probe_error}")
        ok, details = False, {
            "mapped": 0,
            "expected": len(expected_ids),
            "missingIds": expected_ids,
            "candidate": "<probe-failed>",
            "baseIds": len(base_ids),
            "seedReferencedIds": len(seed_references),
        }
    else:
        if import_errors:
            report.warning(f"treasure_types: 部分探测模块导入失败 {import_errors[:3]}")
        ok, details = evaluate_treasure_probe(snapshots, expected_ids)
        if not ok:
            report.error(
                f"treasure_types: {details['mapped']}/{details['expected']} 已映射，"
                f"未映射 ID={details['missingIds']}（最高覆盖候选 {details['candidate']}）"
            )

    panel_path = root / "apps/client/src/ui/panels/wp12/Wp12ContentPanel.tsx"
    if panel_path.exists():
        panel_text = panel_path.read_text(encoding="utf-8")
        for banned in ("原版资源类型暂未开放对应钱包，仅记录不发奖", "仅记录不发奖"):
            if banned in panel_text:
                report.error(f"treasure_types: Wp12ContentPanel.tsx 仍包含兜底文案 {banned!r}")
                break
    else:
        report.error("treasure_types: 缺少 Wp12ContentPanel.tsx")

    report.section(
        "treasure_types",
        ok=ok and len(report.errors) == errors_before,
        **details,
        baseIds=len(base_ids),
        seedReferencedIds=len(seed_references),
        specialSeedIds=sorted(set(seed_references) - set(base_ids)),
    )
    report.metrics["treasureTypes"] = {
        "mapped": details["mapped"],
        "expected": details["expected"],
    }


def _drizzle_tables(text: str, factory: str) -> set[str]:
    return set(re.findall(rf"{re.escape(factory)}\(\s*['\"]([A-Za-z0-9_]+)['\"]", text))


def _sql_created_tables(text: str) -> set[str]:
    return set(
        re.findall(
            r"CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:[`\"\[]?[A-Za-z0-9_]+[`\"\]]?\.)?[`\"\[]?([A-Za-z0-9_]+)",
            text,
            flags=re.IGNORECASE,
        )
    )


def _has_unique_columns(sql: str, table: str, columns: Sequence[str]) -> bool:
    lowered = sql.lower()
    table_pattern = re.escape(table.lower())
    for match in re.finditer(
        rf"create\s+unique\s+index(?:\s+if\s+not\s+exists)?\s+[^\s]+\s+on\s+"
        rf"(?:[`\"\[]?[a-z0-9_]+[`\"\]]?\.)?[`\"]?{table_pattern}[`\"]?\s*"
        rf"(?:using\s+[a-z0-9_]+\s*)?\(([^)]*)\)",
        lowered,
        flags=re.IGNORECASE,
    ):
        actual = {part.strip().strip('`"[] ') for part in match.group(1).split(",")}
        if all(column.lower() in actual for column in columns):
            return True
    table_match = re.search(
        rf"create\s+table\s+(?:if\s+not\s+exists\s+)?[`\"]?{table_pattern}[`\"]?\s*\((.*?)\)\s*;",
        lowered,
        flags=re.IGNORECASE | re.DOTALL,
    )
    if table_match:
        block = table_match.group(1)
        for unique_match in re.finditer(r"unique\s*\(([^)]*)\)", block):
            actual = {part.strip().strip('`"[] ') for part in unique_match.group(1).split(",")}
            if all(column.lower() in actual for column in columns):
                return True
        if len(columns) == 1 and re.search(rf"\b{re.escape(columns[0].lower())}\b[^,\n]*\bunique\b", block):
            return True
    return False


def _load_journal_tags(path: Path) -> set[str]:
    if not path.exists():
        return set()
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return set()
    entries = data.get("entries") if isinstance(data, dict) else None
    if not isinstance(entries, list):
        return set()
    return {str(entry.get("tag")) for entry in entries if isinstance(entry, dict) and entry.get("tag")}


def audit_dual_migrations(root: Path, report: AuditReport) -> None:
    errors_before = len(report.errors)
    sqlite_schema_path = root / "apps/server/src/db/schema.sqlite.ts"
    pg_schema_path = root / "apps/server/src/db/schema.pg.ts"
    sqlite_schema = sqlite_schema_path.read_text(encoding="utf-8") if sqlite_schema_path.exists() else ""
    pg_schema = pg_schema_path.read_text(encoding="utf-8") if pg_schema_path.exists() else ""
    if not sqlite_schema:
        report.error(f"migrations: 缺少 {sqlite_schema_path.relative_to(root)}")
    if not pg_schema:
        report.error(f"migrations: 缺少 {pg_schema_path.relative_to(root)}")

    sqlite_defs = _drizzle_tables(sqlite_schema, "sqliteTable")
    pg_defs = _drizzle_tables(pg_schema, "pgTable")

    sqlite_migrations = sorted((root / "apps/server/drizzle").glob("0020_p9_7_*.sql"))
    pg_migrations = sorted((root / "apps/server/drizzle-pg").glob("0018_p9_7_*.sql"))
    if not sqlite_migrations:
        report.error("migrations: 缺少 SQLite apps/server/drizzle/0020_p9_7_*.sql")
    if not pg_migrations:
        report.error("migrations: 缺少 PostgreSQL apps/server/drizzle-pg/0018_p9_7_*.sql")

    sqlite_sql = "\n".join(path.read_text(encoding="utf-8") for path in sqlite_migrations)
    pg_sql = "\n".join(path.read_text(encoding="utf-8") for path in pg_migrations)
    sqlite_sql_tables = _sql_created_tables(sqlite_sql)
    pg_sql_tables = _sql_created_tables(pg_sql)

    for table in REQUIRED_DB_TABLES:
        accepted_tables = PAYMENT_TABLE_ALIASES if table == "payment_order_intents" else (table,)
        if not any(candidate in sqlite_defs for candidate in accepted_tables):
            report.error(f"migrations: schema.sqlite.ts 缺少表 {accepted_tables}")
        if not any(candidate in pg_defs for candidate in accepted_tables):
            report.error(f"migrations: schema.pg.ts 缺少表 {accepted_tables}")
        if not any(candidate in sqlite_sql_tables for candidate in accepted_tables):
            report.error(f"migrations: SQLite 迁移未创建表 {accepted_tables}")
        if not any(candidate in pg_sql_tables for candidate in accepted_tables):
            report.error(f"migrations: PG 迁移未创建表 {accepted_tables}")

    if not _has_unique_columns(sqlite_sql, "player_limited_shop_purchases", ("player_id", "shop_limit_id", "item_id")):
        report.error("migrations: SQLite 限购表缺少 UNIQUE(player_id, shop_limit_id, item_id)")
    if not _has_unique_columns(pg_sql, "player_limited_shop_purchases", ("player_id", "shop_limit_id", "item_id")):
        report.error("migrations: PG 限购表缺少 UNIQUE(player_id, shop_limit_id, item_id)")

    tier_table = "player_event_tier_claims"
    if not re.search(
        rf"create\s+unique\s+index[^\n;]*on\s+"
        rf"(?:[`\"\[]?[a-z0-9_]+[`\"\]]?\.)?[`\"]?{tier_table}[`\"]?\s*"
        rf"(?:using\s+[a-z0-9_]+\s*)?\([^)]*player_id[^)]*\)",
        sqlite_sql,
        flags=re.IGNORECASE,
    ) and not re.search(rf"unique\s*\([^)]*player_id[^)]*event[^)]*\)", sqlite_sql, flags=re.IGNORECASE):
        report.error("migrations: SQLite player_event_tier_claims 缺少玩家+活动档位联合唯一约束")
    if not re.search(
        rf"create\s+unique\s+index[^\n;]*on\s+"
        rf"(?:[`\"\[]?[a-z0-9_]+[`\"\]]?\.)?[`\"]?{tier_table}[`\"]?\s*"
        rf"(?:using\s+[a-z0-9_]+\s*)?\([^)]*player_id[^)]*\)",
        pg_sql,
        flags=re.IGNORECASE,
    ) and not re.search(rf"unique\s*\([^)]*player_id[^)]*event[^)]*\)", pg_sql, flags=re.IGNORECASE):
        report.error("migrations: PG player_event_tier_claims 缺少玩家+活动档位联合唯一约束")

    order_table = next((name for name in PAYMENT_TABLE_ALIASES if name in sqlite_sql_tables or name in pg_sql_tables), None)
    if order_table is not None:
        if not _has_unique_columns(sqlite_sql, order_table, ("idempotency_key",)):
            report.error(f"migrations: SQLite {order_table} 缺少 idempotency_key 唯一约束")
        if not _has_unique_columns(pg_sql, order_table, ("idempotency_key",)):
            report.error(f"migrations: PG {order_table} 缺少 idempotency_key 唯一约束")
        order_fields = (
            "player_id",
            "product_kind",
            "product_ref_id",
            "amount_cents",
            "currency",
            "status",
            "idempotency_key",
            "fulfilled_at",
        )
        for label, sql_text in (("SQLite", sqlite_sql), ("PG", pg_sql)):
            missing_columns = [field for field in order_fields if field not in sql_text.lower()]
            if missing_columns:
                report.error(f"migrations: {label} {order_table} 缺少字段 {missing_columns}")

    sqlite_tags = _load_journal_tags(root / "apps/server/drizzle/meta/_journal.json")
    pg_tags = _load_journal_tags(root / "apps/server/drizzle-pg/meta/_journal.json")
    for path in sqlite_migrations:
        if path.stem not in sqlite_tags:
            report.error(f"migrations: SQLite _journal.json 未登记 {path.stem}")
    for path in pg_migrations:
        if path.stem not in pg_tags:
            report.error(f"migrations: PG _journal.json 未登记 {path.stem}")

    expected_set = set(REQUIRED_DB_TABLES) - {"payment_order_intents"}
    sqlite_missing = sorted(expected_set - sqlite_defs)
    pg_missing = sorted(expected_set - pg_defs)
    if sqlite_missing:
        report.error(f"migrations: SQLite schema 缺失 {sqlite_missing}")
    if pg_missing:
        report.error(f"migrations: PG schema 缺失 {pg_missing}")

    report.section(
        "migrations",
        ok=len(report.errors) == errors_before,
        sqliteFiles=[path.name for path in sqlite_migrations],
        pgFiles=[path.name for path in pg_migrations],
        requiredTables=list(REQUIRED_DB_TABLES),
        sqliteTables=sorted(sqlite_defs & set(REQUIRED_DB_TABLES)),
        pgTables=sorted(pg_defs & set(REQUIRED_DB_TABLES)),
    )


def _read_text(path: Path) -> str:
    try:
        return path.read_text(encoding="utf-8")
    except OSError:
        return ""


def _source_corpus(root: Path, roots: Sequence[str]) -> str:
    chunks: list[str] = []
    for relative in roots:
        base = root / relative
        if base.is_file():
            chunks.append(_read_text(base))
        elif base.is_dir():
            for path in base.rglob("*"):
                if path.suffix in {".ts", ".tsx"} and "__tests__" not in path.parts:
                    chunks.append(_read_text(path))
    return "\n".join(chunks)


def _require_any_exact(root: Path, label: str, paths: Sequence[str], report: AuditReport) -> None:
    if not any((root / path).exists() for path in paths):
        report.error(f"artifacts: 缺少 {label}（任一即可: {', '.join(paths)}）")


def audit_key_artifacts(root: Path, report: AuditReport) -> None:
    errors_before = len(report.errors)
    required_exact = (
        "scripts/extract/build-p97-limited-shops.py",
        "scripts/extract/build-p97-festivals.py",
        "scripts/extract/build-p97-monetization-events.py",
        "scripts/audio/convert-legacy-battle-sfx.py",
        "scripts/audit/audit-treasure-types.py",
        "packages/shared/src/schemas/p97-limited-shops.schema.ts",
        "packages/shared/src/schemas/p97-festivals.schema.ts",
        "packages/shared/src/schemas/p97-monetization-events.schema.ts",
        "apps/server/src/services/p97-limited-shops.ts",
        "apps/server/src/services/p97-festivals.ts",
        "apps/server/src/services/p97-monetization-events.ts",
        "apps/client/src/ui/components/PaymentGateNotice.tsx",
        "apps/client/src/ui/panels/p97/LiveOpsEventsPanel.tsx",
    )
    for relative in required_exact:
        if not (root / relative).exists():
            report.error(f"artifacts: 缺少 {relative}")

    _require_any_exact(
        root,
        "限时商店/活动路由",
        (
            "apps/server/src/routes/p97-events.ts",
            "apps/server/src/routes/p97-limited-shops.ts",
        ),
        report,
    )
    _require_any_exact(
        root,
        "商业化活动路由",
        (
            "apps/server/src/routes/p97-monetization-events.ts",
            "apps/server/src/routes/p97-events.ts",
        ),
        report,
    )
    _require_any_exact(
        root,
        "WP21 创角/任务服务",
        (
            "apps/server/src/services/p97-creation.ts",
            "apps/server/src/services/p97-creation-events.ts",
            "apps/server/src/services/p97-quests.ts",
        ),
        report,
    )
    creation_scripts = list((root / "scripts/extract").glob("*p97*creation*.py")) if (root / "scripts/extract").exists() else []
    if not creation_scripts:
        creation_scripts = list((root / "scripts/extract").glob("*creation*.py")) if (root / "scripts/extract").exists() else []
    if not creation_scripts:
        report.error("artifacts: 缺少 p97-creation.json 的幂等提取脚本")

    festival_client = root / "apps/client/src/ui/panels/p97/FestivalEventsPanel.tsx"
    social_panel = root / "apps/client/src/ui/panels/wp14b/SocialEventsPanel.tsx"
    social_text = _read_text(social_panel)
    if not festival_client.exists() and not re.search(r"p97|FestivalEventsPanel|festivalLottery", social_text):
        report.error("artifacts: WP17 客户端缺少 FestivalEventsPanel 或 SocialEventsPanel 真实接入")

    server_corpus = _source_corpus(root, ("apps/server/src",))
    client_corpus = _source_corpus(root, ("apps/client/src",))
    for token in ("PAYMENT_CHANNELS_ENABLED", "PAYMENT_CHANNEL_DISABLED", "paymentChannelsEnabled"):
        if token not in server_corpus:
            report.error(f"contract: 服务端缺少支付开关契约标记 {token}")
    for token in ("paymentChannelsEnabled", "PaymentGateNotice"):
        if token not in client_corpus:
            report.error(f"contract: 客户端缺少支付门控标记 {token}")
    for endpoint in ("/admin/events/windows", "/admin/events/mock-credit"):
        if endpoint not in server_corpus:
            report.error(f"contract: 服务端缺少 GM 接口 {endpoint}")
    if "/player/random-names" not in server_corpus:
        report.error("contract: 服务端缺少 GET /api/v1/player/random-names 路由")

    wp14b_path = root / "apps/server/src/services/wp14b-social-events.ts"
    wp14b_text = _read_text(wp14b_path)
    if "grantSimpleNonPaid" in wp14b_text:
        report.error("contract: wp14b-social-events.ts 仍残留 grantSimpleNonPaid 占位实现")

    report.section(
        "key_artifacts",
        ok=len(report.errors) == errors_before,
        requiredExact=len(required_exact),
    )


def run_audit(root: Path, raw_root: Path) -> AuditReport:
    report = AuditReport()
    raw_tables: dict[str, Any] | None = None
    pkl_path = raw_root / "_decoded_tables.pkl"
    if pkl_path.exists():
        try:
            loaded = pickle.loads(pkl_path.read_bytes())
            if isinstance(loaded, dict):
                raw_tables = loaded
                audit_raw_source_counts(raw_tables, report)
            else:
                report.error("raw_source: _decoded_tables.pkl 顶层不是 dict")
        except Exception as exc:  # noqa: BLE001 - 审计需将坏基线转成结构化失败
            report.error(f"raw_source: 无法加载 {pkl_path}: {exc}")
    else:
        report.warning(f"raw_source: 未找到 {pkl_path}，跳过原版逐表计数核验")

    seed_totals: dict[str, Any] = {}
    for group_name, relative_path, expected_tables in SEED_GROUPS:
        _, totals = audit_seed_group(root, group_name, relative_path, expected_tables, report)
        seed_totals[group_name] = totals
    report.metrics["seeds"] = seed_totals

    audit_skill_sounds(root, raw_tables, report)
    audit_treasure_types(root, raw_tables, report)
    audit_dual_migrations(root, report)
    audit_key_artifacts(root, report)

    commercial_expected = sum(COMMERCIAL_TABLES.values())
    commercial_actual = sum(
        int(seed_totals.get(group_name, {}).get("actual", 0))
        for group_name in ("wp16_limited_shops", "wp17_festivals", "wp18_monetization")
    )
    if commercial_actual != commercial_expected:
        report.error(
            f"summary: 42 表合计行数不符 actual={commercial_actual} expected={commercial_expected}"
        )
    creation_actual = int(seed_totals.get("wp21_creation", {}).get("actual", 0))
    if creation_actual != EXPECTED_CREATION_ROWS:
        report.error(
            f"summary: 创角 BASE 表行数不符 actual={creation_actual} expected={EXPECTED_CREATION_ROWS}"
        )
    report.metrics["commercialTables"] = {
        "expectedTables": len(COMMERCIAL_TABLES),
        "expectedRows": EXPECTED_COMMERCIAL_ROWS,
        "actualRows": commercial_actual,
    }
    report.metrics["creationTables"] = {
        "expectedTables": len(CREATION_TABLES),
        "expectedRows": EXPECTED_CREATION_ROWS,
        "actualRows": creation_actual,
    }
    return report


def print_human_report(report: AuditReport) -> None:
    print("Phase 9.7 limited-events / parity audit")
    for name, section in report.sections.items():
        status = "PASS" if section.get("ok") else "FAIL"
        summary_parts = []
        for key, value in section.items():
            if key in {"ok", "details", "errors", "mappingSources", "invalidFiles", "requiredTables"}:
                continue
            if isinstance(value, (str, int, float, bool, list, dict)):
                summary_parts.append(f"{key}={value}")
        print(f"[{status:4s}] {name}: " + " ".join(summary_parts[:8]))

    commercial = report.metrics.get("commercialTables", {})
    creation = report.metrics.get("creationTables", {})
    skill = report.metrics.get("skillSounds", {})
    treasure = report.metrics.get("treasureTypes", {})
    print(
        "SUMMARY "
        f"commercial={commercial.get('actualRows', 0)}/{commercial.get('expectedRows', EXPECTED_COMMERCIAL_ROWS)} "
        f"creation={creation.get('actualRows', 0)}/{creation.get('expectedRows', EXPECTED_CREATION_ROWS)} "
        f"skillSounds={skill.get('mapped', 0)}/{skill.get('expected', EXPECTED_SKILL_SOUND_ROWS)} "
        f"treasureTypes={treasure.get('mapped', 0)}/{treasure.get('expected', EXPECTED_TREASURE_TYPE_ROWS)}"
    )
    if report.warnings:
        print(f"WARNINGS ({len(report.warnings)})")
        for warning in report.warnings:
            print(f"  - {warning}")
    if report.errors:
        print(f"FAIL ({len(report.errors)} errors)")
        for error in report.errors:
            print(f"  - {error}")
    else:
        print("PASS: P9.7 parity audit is fully green.")


def parse_args(argv: Sequence[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="P9.7 限时活动与原版对齐审计")
    parser.add_argument("--root", type=Path, default=JS_ROOT, help="js-next 仓库根目录")
    parser.add_argument("--raw-root", type=Path, default=DEFAULT_RAW_ROOT, help="raw_assets 目录")
    parser.add_argument("--json", action="store_true", help="只输出 JSON 报告")
    return parser.parse_args(argv)


def main(argv: Sequence[str] | None = None) -> int:
    args = parse_args(argv)
    root = args.root.resolve()
    raw_root = args.raw_root.resolve()
    report = run_audit(root, raw_root)
    if args.json:
        print(json.dumps(report.to_dict(), ensure_ascii=False, indent=2))
    else:
        print_human_report(report)
    return 0 if not report.errors else 1


if __name__ == "__main__":
    sys.exit(main())
