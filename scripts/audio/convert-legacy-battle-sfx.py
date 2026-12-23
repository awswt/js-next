#!/usr/bin/env python3
"""
WP19 原版战斗音效对齐脚本。

将 raw_assets/_legacy_audio/battle_sound 下 88 条原版 MP3 统一转码到
apps/client/public/assets/audio/sfx_v2/，且：

- 不覆盖现有 38 条合成 sfx_v2 与 ui_* 文件；
- 写入可重复执行的 legacyBattleEvents / skillSoundMappings 清单；
- 将 88 条资产同步登记到根 assets/manifest.json；
- 以源文件哈希 + 目标文件哈希保证二次运行无需重复编码且输出一致；
- 对 skill_sounds 的空白行与 winds_07 悬空引用采用显式、可审计的映射策略。
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any


REPO_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_INPUT_DIR = REPO_ROOT.parent / "raw_assets" / "_legacy_audio" / "battle_sound"
DEFAULT_SFX_DIR = REPO_ROOT / "apps" / "client" / "public" / "assets" / "audio" / "sfx_v2"
DEFAULT_SFX_MANIFEST = DEFAULT_SFX_DIR / "manifest.json"
DEFAULT_ROOT_MANIFEST = REPO_ROOT / "apps" / "client" / "public" / "assets" / "manifest.json"
DEFAULT_SKILL_SOUNDS_SOURCE = REPO_ROOT / "data" / "tables" / "seed" / "battle-parity.json"

EXPECTED_SOURCE_COUNT = 88
EXPECTED_SKILL_SOUND_ROWS = 291
SAMPLE_RATE = 44100
CHANNELS = 1
BITRATE_KBPS = 128
DEFAULT_SKILL_SOUND = "chop_03"
SKILL_SOUND_ROLES = ("handle", "attack", "fly_effect", "hit_effect")
SKILL_SOUND_ALIASES = {"winds_07": "winds_06"}

SOURCE_RELATIVE = "raw_assets/_legacy_audio/battle_sound"
FFMPEG_CANDIDATES = (
    Path(r"C:\Users\Administrator\.33TaiCi\plugin\ffmpeg.exe"),
    Path(r"C:\Users\Administrator\.dsh-wallpaper-engine\ffmpeg\ffmpeg.exe"),
)


def parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="将 88 条原版战斗音效同步到 sfx_v2 资产与清单")
    parser.add_argument("--input-dir", type=Path, default=None, help="原版 battle_sound 目录")
    parser.add_argument("--output-dir", type=Path, default=DEFAULT_SFX_DIR, help="sfx_v2 输出目录")
    parser.add_argument("--manifest", type=Path, default=DEFAULT_SFX_MANIFEST, help="sfx_v2 manifest.json")
    parser.add_argument("--root-manifest", type=Path, default=DEFAULT_ROOT_MANIFEST, help="根 assets/manifest.json")
    parser.add_argument(
        "--skill-sounds",
        type=Path,
        default=DEFAULT_SKILL_SOUNDS_SOURCE,
        help="包含 skill_sounds 的 battle-parity seed JSON",
    )
    parser.add_argument("--ffmpeg", type=Path, default=None, help="ffmpeg 可执行文件路径")
    parser.add_argument("--force", action="store_true", help="忽略已有产物，强制重新转码 88 条音效")
    parser.add_argument("--check", action="store_true", help="只读校验磁盘资产、清单与 291 条映射")
    return parser.parse_args(argv)


def find_ffmpeg(explicit: Path | None) -> Path:
    candidates: list[Path] = []
    if explicit:
        candidates.append(explicit)
    env_value = os.environ.get("FFMPEG_PATH") or os.environ.get("FFMPEG_BIN")
    if env_value:
        candidates.append(Path(env_value))
    found = shutil.which("ffmpeg")
    if found:
        candidates.append(Path(found))
    candidates.extend(FFMPEG_CANDIDATES)

    for candidate in candidates:
        if candidate.is_file():
            return candidate.resolve()
    raise FileNotFoundError(
        "找不到 ffmpeg；请用 --ffmpeg 指定，或设置 FFMPEG_PATH。已检查: "
        + ", ".join(str(candidate) for candidate in candidates)
    )


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def detect_newline(raw: bytes) -> str:
    return "\r\n" if b"\r\n" in raw else "\n"


def serialize_json_like(value: Any, newline: str) -> bytes:
    text = json.dumps(value, ensure_ascii=False, indent=2) + "\n"
    return text.replace("\n", newline).encode("utf-8")


def write_if_changed(path: Path, payload: bytes) -> bool:
    if path.exists() and path.read_bytes() == payload:
        return False
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(payload)
    return True


def run_ffmpeg(ffmpeg: Path, args: list[str]) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [str(ffmpeg), *args],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        check=False,
    )


def probe_audio(ffmpeg: Path, path: Path) -> dict[str, Any]:
    result = run_ffmpeg(
        ffmpeg,
        ["-hide_banner", "-nostats", "-i", str(path), "-f", "null", "-"],
    )
    if result.returncode != 0:
        raise RuntimeError(f"音频无法完整解码: {path}\n{result.stderr.strip()}")

    duration_match = re.search(
        r"Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)",
        result.stderr,
        flags=re.IGNORECASE,
    )
    stream_match = re.search(
        r"Stream\s+#0:\d+[^:]*:\s*Audio:\s*mp3,\s*(\d+)\s*Hz,\s*([^,]+),\s*[^,]+,\s*(\d+)\s*kb/s",
        result.stderr,
        flags=re.IGNORECASE,
    )
    if not duration_match or not stream_match:
        raise RuntimeError(f"无法解析 ffmpeg 探测输出: {path}\n{result.stderr.strip()}")

    hours, minutes, seconds = duration_match.groups()
    duration_sec = int(hours) * 3600 + int(minutes) * 60 + float(seconds)
    sample_rate = int(stream_match.group(1))
    channels_label = stream_match.group(2).strip().lower()
    bitrate_kbps = int(stream_match.group(3))
    channels = 1 if channels_label == "mono" else 2 if channels_label == "stereo" else 0
    if (sample_rate, channels, bitrate_kbps) != (SAMPLE_RATE, CHANNELS, BITRATE_KBPS):
        raise RuntimeError(
            f"转码规格不符 {path.name}: {sample_rate}Hz/{channels_label}/{bitrate_kbps}kbps"
        )
    return {
        "durationSec": round(duration_sec, 3),
        "sampleRate": sample_rate,
        "channels": channels,
        "bitrateKbps": bitrate_kbps,
    }


def encode_audio(ffmpeg: Path, source: Path, destination: Path) -> None:
    destination.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(
        prefix=f".{destination.stem}.",
        suffix=".tmp.mp3",
        dir=destination.parent,
        delete=False,
    ) as temp_file:
        temp_path = Path(temp_file.name)

    try:
        result = run_ffmpeg(
            ffmpeg,
            [
                "-y",
                "-hide_banner",
                "-loglevel",
                "error",
                "-i",
                str(source),
                "-map_metadata",
                "-1",
                "-vn",
                "-ac",
                str(CHANNELS),
                "-ar",
                str(SAMPLE_RATE),
                "-c:a",
                "libmp3lame",
                "-b:a",
                f"{BITRATE_KBPS}k",
                "-compression_level",
                "2",
                "-id3v2_version",
                "3",
                "-write_xing",
                "0",
                "-fflags",
                "+bitexact",
                "-flags:a",
                "+bitexact",
                "-f",
                "mp3",
                str(temp_path),
            ],
        )
        if result.returncode != 0:
            raise RuntimeError(f"ffmpeg 转码失败 {source.name}: {result.stderr.strip()}")
        probe = probe_audio(ffmpeg, temp_path)
        if probe["durationSec"] <= 0 or temp_path.stat().st_size <= 0:
            raise RuntimeError(f"转码产物为空或时长为零: {source.name}")
        os.replace(temp_path, destination)
    finally:
        if temp_path.exists():
            temp_path.unlink()


def load_skill_sound_rows(path: Path) -> list[dict[str, Any]]:
    document = json.loads(path.read_text(encoding="utf-8"))
    tables = document.get("tables") if isinstance(document, dict) else None
    rows = tables.get("skill_sounds") if isinstance(tables, dict) else None
    if not isinstance(rows, list):
        raise TypeError(f"{path} 缺少 tables.skill_sounds 数组")
    if len(rows) != EXPECTED_SKILL_SOUND_ROWS:
        raise ValueError(
            f"skill_sounds 行数应为 {EXPECTED_SKILL_SOUND_ROWS}，实际为 {len(rows)}"
        )
    return rows


def resolve_skill_row(
    row: dict[str, Any],
    source_names: set[str],
) -> tuple[list[dict[str, Any]], int]:
    cues: list[dict[str, Any]] = []
    seen_paths: set[str] = set()
    fallback_references = 0

    for role in SKILL_SOUND_ROLES:
        raw_value = row.get(role)
        if not isinstance(raw_value, str):
            continue
        source_name = raw_value.strip()
        if not source_name or source_name == "-":
            continue

        alias_of = SKILL_SOUND_ALIASES.get(source_name)
        resolved_name = alias_of or source_name
        if resolved_name not in source_names:
            raise ValueError(f"skill_sounds 引用了未知音频 {source_name!r}: {row!r}")

        relative_path = f"audio/sfx_v2/{resolved_name}.mp3"
        if relative_path in seen_paths:
            continue
        seen_paths.add(relative_path)
        is_fallback = alias_of is not None
        if is_fallback:
            fallback_references += 1
        cue: dict[str, Any] = {
            "role": role,
            "sourceName": source_name,
            "file": f"{resolved_name}.mp3",
            "path": relative_path,
            "fallback": is_fallback,
        }
        if alias_of is not None:
            cue["aliasOf"] = alias_of
        cues.append(cue)

    if not cues:
        fallback_references += 1
        cues.append(
            {
                "role": "default",
                "sourceName": DEFAULT_SKILL_SOUND,
                "file": f"{DEFAULT_SKILL_SOUND}.mp3",
                "path": f"audio/sfx_v2/{DEFAULT_SKILL_SOUND}.mp3",
                "fallback": True,
                "reason": "source-row-has-no-audio-token",
            }
        )
    return cues, fallback_references


def build_skill_sound_mappings(
    rows: list[dict[str, Any]],
    source_names: set[str],
) -> tuple[dict[str, Any], int]:
    mapped_rows: list[dict[str, Any]] = []
    fallback_row_count = 0
    default_fallback_row_count = 0
    alias_references: list[dict[str, Any]] = []

    for index, row in enumerate(rows):
        cues, fallback_count = resolve_skill_row(row, source_names)
        if fallback_count:
            fallback_row_count += 1
        if any(cue.get("reason") == "source-row-has-no-audio-token" for cue in cues):
            default_fallback_row_count += 1
        for cue in cues:
            if "aliasOf" in cue:
                alias_references.append(
                    {
                        "index": index,
                        "skillSoundId": row.get("id"),
                        "sourceName": cue["sourceName"],
                        "aliasOf": cue["aliasOf"],
                    }
                )
        mapped_rows.append(
            {
                "index": index,
                "id": row.get("id"),
                "cues": cues,
                "resolved": True,
            }
        )

    contract = {
        "schemaVersion": "1.0.0",
        "source": "data/tables/seed/battle-parity.json",
        "resolver": "apps/client/src/audio/cues.ts::resolveSkillSoundPaths",
        "rowCount": len(rows),
        "mappedRowCount": len(mapped_rows),
        "unresolvedRowCount": len(rows) - len(mapped_rows),
        "defaultFallback": {
            "sourceName": DEFAULT_SKILL_SOUND,
            "file": f"{DEFAULT_SKILL_SOUND}.mp3",
            "reason": "source-row-has-no-audio-token",
        },
        "aliases": SKILL_SOUND_ALIASES,
        "rows": mapped_rows,
    }
    contract["_aliasReferences"] = alias_references
    contract["_fallbackRowCount"] = fallback_row_count
    contract["_defaultFallbackRowCount"] = default_fallback_row_count
    return contract, fallback_row_count


def build_legacy_event(
    source: Path,
    destination: Path,
    output_info: dict[str, Any],
) -> dict[str, Any]:
    source_bytes = source.read_bytes()
    return {
        "eventKey": f"legacy.{source.stem}",
        "sourceName": source.stem,
        "file": destination.name,
        "path": f"audio/sfx_v2/{destination.name}",
        "bytes": destination.stat().st_size,
        "sha256": sha256_file(destination),
        "sourceBytes": len(source_bytes),
        "sourceSha256": hashlib.sha256(source_bytes).hexdigest(),
        "sourcePath": f"{SOURCE_RELATIVE}/{source.name}",
        "format": "mp3",
        **output_info,
        "selfCheckPassed": True,
    }


def existing_legacy_metadata(
    manifest: dict[str, Any],
    sfx_dir: Path,
    source: Path,
) -> dict[str, Any] | None:
    events = manifest.get("legacyBattleEvents")
    if not isinstance(events, list):
        return None
    for event in events:
        if isinstance(event, dict) and event.get("sourceName") == source.stem:
            return event
    return None


def event_is_current(
    event: dict[str, Any] | None,
    sfx_dir: Path,
    source: Path,
) -> bool:
    if not event:
        return False
    destination = sfx_dir / f"{source.stem}.mp3"
    if not destination.is_file() or destination.stat().st_size <= 0:
        return False
    current_source_sha = sha256_file(source)
    if event.get("sourceSha256") != current_source_sha:
        return False
    return (
        event.get("sha256") == sha256_file(destination)
        and event.get("bytes") == destination.stat().st_size
        and event.get("sampleRate") == SAMPLE_RATE
        and event.get("channels") == CHANNELS
        and event.get("bitrateKbps") == BITRATE_KBPS
    )


def build_root_manifest(
    root_manifest: dict[str, Any],
    legacy_events: list[dict[str, Any]],
) -> dict[str, Any]:
    assets = [
        asset
        for asset in root_manifest.get("assets", [])
        if not asset.get("legacyBattleSound")
    ]

    legacy_entries = []
    for event in legacy_events:
        clean_name = event["file"].removesuffix(".mp3")
        legacy_entries.append(
            {
                "id": event["path"],
                "kind": "audio",
                "category": "audio",
                "bundle": "sfx_v2",
                "name": clean_name,
                "eventKey": event["eventKey"],
                "legacyBattleSound": True,
                "sourceName": event["sourceName"],
                "path": event["path"],
                "format": "mp3",
                "bytes": event["bytes"],
                "sha256": event["sha256"],
                "source": (
                    "raw_assets/_legacy_audio/battle_sound/"
                    f"{event['sourceName']}.mp3"
                ),
            }
        )

    insertion_index = next(
        (
            index
            for index, asset in enumerate(assets)
            if asset.get("bundle") == "bgm_v2"
        ),
        len(assets),
    )
    assets[insertion_index:insertion_index] = legacy_entries

    audio_assets = [asset for asset in assets if asset.get("category") == "audio"]
    v2_audio_assets = [
        asset for asset in audio_assets if asset.get("bundle") in {"sfx_v2", "bgm_v2"}
    ]
    by_category = root_manifest.get("byCategory", {})
    audio_stats = by_category.get("audio", {})
    audio_stats.update(
        {
            "count": len(audio_assets),
            "v2Count": len(v2_audio_assets),
            "bytes": sum(int(asset.get("bytes", 0)) for asset in audio_assets),
            "bundleCount": len(
                {asset.get("bundle") for asset in audio_assets if asset.get("bundle")}
            ),
        }
    )
    by_category["audio"] = audio_stats
    root_manifest["byCategory"] = by_category

    counts = root_manifest.get("counts", {})
    counts["audio"] = len(audio_assets)
    counts["audioV2"] = len(v2_audio_assets)
    counts["total"] = len(assets)
    counts["bytes"] = sum(int(asset.get("bytes", 0)) for asset in assets)
    root_manifest["counts"] = counts
    root_manifest["assets"] = assets
    return root_manifest


def validate_root_manifest(
    root_manifest: dict[str, Any],
    legacy_events: list[dict[str, Any]],
) -> list[str]:
    errors: list[str] = []
    entries = [
        asset for asset in root_manifest.get("assets", []) if asset.get("legacyBattleSound")
    ]
    if len(entries) != EXPECTED_SOURCE_COUNT:
        errors.append(f"根 manifest legacy 条目应为 88，实际 {len(entries)}")
    by_path = {entry.get("path"): entry for entry in entries}
    for event in legacy_events:
        entry = by_path.get(event["path"])
        if not entry:
            errors.append(f"根 manifest 缺少 {event['path']}")
            continue
        if entry.get("bytes") != event["bytes"] or entry.get("sha256") != event["sha256"]:
            errors.append(f"根 manifest 元数据与 sfx manifest 不一致: {event['path']}")
    return errors


def validate_skill_mapping(
    mapping: dict[str, Any],
    legacy_events: list[dict[str, Any]],
    sfx_dir: Path,
) -> list[str]:
    errors: list[str] = []
    if mapping.get("rowCount") != EXPECTED_SKILL_SOUND_ROWS:
        errors.append(f"skillSoundMappings.rowCount 应为 291，实际 {mapping.get('rowCount')}")
    rows = mapping.get("rows")
    if not isinstance(rows, list) or len(rows) != EXPECTED_SKILL_SOUND_ROWS:
        errors.append(
            f"skillSoundMappings.rows 应为 291，实际 {len(rows) if isinstance(rows, list) else '非数组'}"
        )
        return errors

    if mapping.get("mappedRowCount") != EXPECTED_SKILL_SOUND_ROWS:
        errors.append("skillSoundMappings.mappedRowCount 不是 291")
    if mapping.get("unresolvedRowCount") != 0:
        errors.append("skillSoundMappings.unresolvedRowCount 不是 0")

    event_by_path = {event["path"]: event for event in legacy_events}
    for row in rows:
        cues = row.get("cues") if isinstance(row, dict) else None
        if not isinstance(cues, list) or not cues:
            errors.append(f"skill_sounds[{row.get('index')}] 没有可用音效")
            continue
        for cue in cues:
            path = cue.get("path")
            event = event_by_path.get(path)
            if event is None:
                errors.append(f"skill_sounds[{row.get('index')}] 路径未登记: {path}")
                continue
            destination = sfx_dir / event["file"]
            if not destination.is_file() or destination.stat().st_size <= 0:
                errors.append(f"skill_sounds[{row.get('index')}] 文件缺失或为空: {destination}")
    return errors


def validate_manifest(
    manifest: dict[str, Any],
    root_manifest: dict[str, Any],
    sfx_dir: Path,
) -> list[str]:
    errors: list[str] = []
    events = manifest.get("legacyBattleEvents")
    if not isinstance(events, list) or len(events) != EXPECTED_SOURCE_COUNT:
        errors.append(
            f"legacyBattleEvents 应为 88，实际 {len(events) if isinstance(events, list) else '非数组'}"
        )
        return errors

    names: set[str] = set()
    for event in events:
        name = event.get("sourceName")
        if not isinstance(name, str) or name in names:
            errors.append(f"legacyBattleEvents sourceName 重复或无效: {name!r}")
            continue
        names.add(name)
        destination = sfx_dir / event["file"]
        if not destination.is_file() or destination.stat().st_size <= 0:
            errors.append(f"目标 MP3 缺失或为空: {destination}")
            continue
        if destination.stat().st_size != event.get("bytes"):
            errors.append(f"字节数不符: {event['file']}")
        if sha256_file(destination) != event.get("sha256"):
            errors.append(f"SHA256 不符: {event['file']}")

    mapping = manifest.get("skillSoundMappings")
    if not isinstance(mapping, dict):
        errors.append("缺少 skillSoundMappings")
    else:
        errors.extend(validate_skill_mapping(mapping, events, sfx_dir))
    errors.extend(validate_root_manifest(root_manifest, events))
    return errors


def main(argv: list[str] | None = None) -> int:
    args = parse_args(sys.argv[1:] if argv is None else argv)
    input_dir = (args.input_dir or DEFAULT_INPUT_DIR).resolve()
    sfx_dir = args.output_dir.resolve()
    sfx_manifest_path = args.manifest.resolve()
    root_manifest_path = args.root_manifest.resolve()
    skill_sounds_path = args.skill_sounds.resolve()
    ffmpeg = find_ffmpeg(args.ffmpeg)

    if not input_dir.is_dir():
        print(f"[p97-audio] 找不到原版音频目录: {input_dir}", file=sys.stderr)
        return 2
    sources = sorted(input_dir.glob("*.mp3"), key=lambda path: path.name)
    if len(sources) != EXPECTED_SOURCE_COUNT:
        print(
            f"[p97-audio] 原版战斗音效应为 {EXPECTED_SOURCE_COUNT} 条，实际 {len(sources)} 条: {input_dir}",
            file=sys.stderr,
        )
        return 2
    source_by_name = {path.stem: path for path in sources}
    if len(source_by_name) != EXPECTED_SOURCE_COUNT:
        print("[p97-audio] 原版音频存在重复文件 stem", file=sys.stderr)
        return 2

    if not sfx_manifest_path.is_file():
        print(f"[p97-audio] 缺少既有 sfx_v2 manifest: {sfx_manifest_path}", file=sys.stderr)
        return 2
    if not root_manifest_path.is_file():
        print(f"[p97-audio] 缺少根 assets manifest: {root_manifest_path}", file=sys.stderr)
        return 2

    skill_rows = load_skill_sound_rows(skill_sounds_path)
    sfx_manifest_raw = sfx_manifest_path.read_bytes()
    sfx_newline = detect_newline(sfx_manifest_raw)
    sfx_manifest = json.loads(sfx_manifest_raw.decode("utf-8"))
    root_manifest_raw = root_manifest_path.read_bytes()
    root_newline = detect_newline(root_manifest_raw)
    root_manifest = json.loads(root_manifest_raw.decode("utf-8"))

    protected_files = {
        event["file"]
        for event in sfx_manifest.get("events", [])
        if isinstance(event, dict) and isinstance(event.get("file"), str)
    }
    protected_files.update(
        {
            "ui_click.mp3",
            "ui_success.mp3",
            "ui_notify.mp3",
            "ui_error.mp3",
        }
    )
    collisions = sorted(
        f"{name}.mp3" for name in source_by_name if f"{name}.mp3" in protected_files
    )
    if collisions:
        print(
            f"[p97-audio] 原版文件名与既有资产冲突，拒绝覆盖: {', '.join(collisions)}",
            file=sys.stderr,
        )
        return 2

    if args.check:
        errors = validate_manifest(sfx_manifest, root_manifest, sfx_dir)
        if errors:
            for error in errors:
                print(f"[p97-audio][FAIL] {error}", file=sys.stderr)
            return 1
        print(
            "[p97-audio] OK 88 legacy battle events / 291 skill_sounds mappings / "
            "root manifest synced"
        )
        return 0

    converted_this_run = 0
    skipped = 0
    legacy_events: list[dict[str, Any]] = []
    sfx_dir.mkdir(parents=True, exist_ok=True)

    for source in sources:
        destination = sfx_dir / f"{source.stem}.mp3"
        prior = existing_legacy_metadata(sfx_manifest, sfx_dir, source)
        if not args.force and event_is_current(prior, sfx_dir, source):
            legacy_events.append(prior)
            skipped += 1
            continue

        encode_audio(ffmpeg, source, destination)
        output_info = probe_audio(ffmpeg, destination)
        legacy_events.append(build_legacy_event(source, destination, output_info))
        converted_this_run += 1

    mapping, fallback_row_count = build_skill_sound_mappings(
        skill_rows, set(source_by_name)
    )
    alias_references = mapping.pop("_aliasReferences")
    mapping.pop("_fallbackRowCount")
    default_fallback_row_count = mapping.pop("_defaultFallbackRowCount")
    missing_references = [
        event["sourceName"]
        for event in legacy_events
        if not (sfx_dir / event["file"]).is_file()
    ]
    legacy_events.sort(key=lambda event: event["sourceName"])

    total_bytes = sum(int(event["bytes"]) for event in legacy_events)
    legacy_self_check = {
        "expectedSourceCount": EXPECTED_SOURCE_COUNT,
        "generatedCount": len(legacy_events),
        "expectedSkillSoundRows": EXPECTED_SKILL_SOUND_ROWS,
        "mappedSkillSoundRows": mapping["mappedRowCount"],
        "fallbackRowCount": fallback_row_count,
        "defaultFallbackRowCount": default_fallback_row_count,
        "aliasReferenceCount": len(alias_references),
        "aliasReferences": alias_references,
        "missingReferences": missing_references,
        "allPassed": (
            len(legacy_events) == EXPECTED_SOURCE_COUNT
            and mapping["mappedRowCount"] == EXPECTED_SKILL_SOUND_ROWS
            and not missing_references
        ),
        "conversion": {
            "binary": ffmpeg.name,
            "format": "mp3",
            "codec": "libmp3lame",
            "sampleRate": SAMPLE_RATE,
            "channels": CHANNELS,
            "bitrateKbps": BITRATE_KBPS,
            "bitrateMode": "CBR",
            "compressionLevel": 2,
            "xingHeader": False,
            "metadataStripped": True,
            "bitexact": True,
        },
        "totalBytes": total_bytes,
        "sourceDirectory": SOURCE_RELATIVE,
    }

    sfx_manifest["legacyBattleEvents"] = legacy_events
    sfx_manifest["skillSoundMappings"] = mapping
    sfx_manifest["legacyBattleSelfCheck"] = legacy_self_check
    root_manifest = build_root_manifest(root_manifest, legacy_events)

    errors = validate_manifest(sfx_manifest, root_manifest, sfx_dir)
    if errors:
        for error in errors:
            print(f"[p97-audio][FAIL] {error}", file=sys.stderr)
        return 1

    sfx_changed = write_if_changed(
        sfx_manifest_path,
        serialize_json_like(sfx_manifest, sfx_newline),
    )
    root_changed = write_if_changed(
        root_manifest_path,
        serialize_json_like(root_manifest, root_newline),
    )
    print(
        f"[p97-audio] encoded={converted_this_run} skipped={skipped} "
        f"events={len(legacy_events)} skill_rows={mapping['mappedRowCount']} "
        f"fallback_rows={fallback_row_count} total_bytes={total_bytes} "
        f"sfx_manifest={'updated' if sfx_changed else 'unchanged'} "
        f"root_manifest={'updated' if root_changed else 'unchanged'}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
