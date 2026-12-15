#!/usr/bin/env python3
"""P1-6 资产转换正式脚本：原版 UnityWeb 资源包 → 现代 Web 资产 + manifest.json。

来源（只读，不修改 raw_assets）：
  - 外部 UI / 头像 / 道具贴图包：raw_assets/external_assets/{ui_*.unity3d, face*.unity3d, item*.unity3d}
  - 音频与其余业务包：raw_assets/apk/base.apk 内的 assets/AndroidAssets/
      * ui_sound.unity3d（UI 音效）
      * music/bgm_capital.unity3d、music/bgm_campaign.unity3d（主城 / 征战 BGM）
      * battle/battle_sound.unity3d（战斗音效）
    （注：raw_assets/apk_unpacked/assets/ 下当前只有 bin/ 托管 DLL，AndroidAssets 仍在 base.apk 的 zip 条目里，
      本脚本直接按条目流读取，不额外整包解压占用磁盘。）

输出去向（Git 忽略，见 .gitignore `apps/client/public/assets/`）：
  apps/client/public/assets/
    ├─ textures/ui/<bundle>/<纹理名>.webp
    ├─ textures/faces/<纹理名>.webp
    ├─ textures/items/<纹理名>.webp
    ├─ audio/<bundle>/<音频名>.mp3      （原版 AudioClip.m_AudioData 本身即 MP3 帧流，原样落盘，无转码损失）
    └─ manifest.json                    （schemaVersion=1，base="/assets/"，assets 条目按 id 排序）

用法：
  .venv\\Scripts\\python.exe tools/extractor/convert_assets.py                # 首批全量（幂等，覆盖重写）
  .venv\\Scripts\\python.exe tools/extractor/convert_assets.py --all-ui      # 额外包含其余 ui_*.unity3d
  .venv\\Scripts\\python.exe tools/extractor/convert_assets.py --only ui,faces
"""
from __future__ import annotations

import argparse
import io
import json
import re
import sys
import time
import zipfile
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Iterable, Optional

sys.path.insert(0, str(Path(__file__).resolve().parent))
import config as cfg  # noqa: E402

import UnityPy  # type: ignore  # noqa: E402
from PIL import Image  # noqa: E402

APK_ASSETS_PREFIX = "assets/AndroidAssets/"

# 首批 UI 贴图包（external_assets 根目录）；--all-ui 时追加其余 ui_*.unity3d
DEFAULT_UI_BUNDLES = ["ui_main", "ui_equipment"]
ALL_UI_BUNDLES = [
    "ui_main",
    "ui_equipment",
    "ui_godlist",
    "ui_maze",
    "ui_chesttotem",
    "ui_chinesenewyear",
    "ui_packgeneralshop",
]

# 首批音频包（APK zip 内相对 AndroidAssets/ 的路径 → manifest.bundle 名）
AUDIO_APK_BUNDLES = [
    ("ui_sound.unity3d", "ui_sound"),
    ("music/bgm_capital.unity3d", "bgm_capital"),
    ("music/bgm_campaign.unity3d", "bgm_campaign"),
    ("battle/battle_sound.unity3d", "battle_sound"),
]

VALID_CATEGORIES = ("ui", "faces", "items", "audio")
SAFE_NAME_RE = re.compile(r"[^A-Za-z0-9_.\-]+")


def clean_name(name: Any, fallback: str = "unnamed") -> str:
    """把 Unity 对象名清洗为可安全落盘的文件名片段。"""
    s = SAFE_NAME_RE.sub("_", str(name or "")).strip("._")
    return s or fallback


@dataclass
class Collector:
    out_dir: Path
    quality: int
    entries: list[dict[str, Any]] = field(default_factory=list)
    failures: list[dict[str, Any]] = field(default_factory=list)
    stats: dict[str, dict[str, int]] = field(default_factory=dict)

    def _bump(self, category: str, key: str, delta: int) -> None:
        st = self.stats.setdefault(category, {})
        st[key] = st.get(key, 0) + delta

    def add_texture(self, img: Image.Image, category: str, bundle: str, tex_name: str, source: str, out_rel: str) -> None:
        out_path = self.out_dir / out_rel
        out_path.parent.mkdir(parents=True, exist_ok=True)
        if img.mode not in ("RGB", "RGBA"):
            has_alpha = img.mode in ("P", "LA", "PA") or "transparency" in img.info
            img = img.convert("RGBA" if has_alpha else "RGB")
        w, h = img.size
        img.save(out_path, format="WEBP", quality=self.quality, method=4)
        size = out_path.stat().st_size
        self.entries.append(
            {
                "id": out_rel,
                "kind": "texture",
                "category": category,
                "bundle": bundle,
                "name": tex_name,
                "path": out_rel,
                "format": "webp",
                "width": w,
                "height": h,
                "bytes": size,
                "source": source,
            }
        )
        self._bump(category, "count", 1)
        self._bump(category, "bytes", size)

    def add_audio(self, raw: bytes, bundle: str, clip_name: str, source: str, out_rel: str) -> None:
        out_path = self.out_dir / out_rel
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_bytes(raw)
        size = out_path.stat().st_size
        self.entries.append(
            {
                "id": out_rel,
                "kind": "audio",
                "category": "audio",
                "bundle": bundle,
                "name": clip_name,
                "path": out_rel,
                "format": out_path.suffix.lstrip(".").lower(),
                "bytes": size,
                "source": source,
            }
        )
        self._bump("audio", "count", 1)
        self._bump("audio", "bytes", size)

    def fail(self, source: str, name: Any, message: str) -> None:
        self.failures.append({"source": source, "name": str(name), "error": message})
        self._bump("failures", "count", 1)


def _texture_rel(category: str, bundle: str, tex_name: str, taken: set[str], subdir: bool) -> tuple[str, str]:
    """返回 (清洗后的最终纹理名, 相对 public/assets 的路径)；同一包内重名自动追加序号避免覆盖。"""
    base = clean_name(tex_name)
    candidate = base
    n = 2
    while candidate.lower() in taken:
        candidate = f"{base}_{n}"
        n += 1
    taken.add(candidate.lower())
    rel = f"textures/{category}/{bundle}/{candidate}.webp" if subdir else f"textures/{category}/{candidate}.webp"
    return candidate, rel


def convert_texture_bundle(
    env: Any,
    *,
    col: Collector,
    category: str,
    bundle: str,
    source: str,
    subdir: bool,
    limit: Optional[int] = None,
) -> None:
    taken: set[str] = set()
    processed = 0
    for obj in env.objects:
        if obj.type.name != "Texture2D":
            continue
        if limit is not None and processed >= limit:
            break
        try:
            data = obj.read()
            tex_name = str(getattr(data, "m_Name", None) or f"{bundle}_tex{processed}")
            img = data.image
            if img is None:
                raise ValueError("Texture2D.image 返回空（不支持的纹理格式）")
            final_name, rel = _texture_rel(category, bundle, tex_name, taken, subdir)
            col.add_texture(img, category, bundle, tex_name, source, rel)
            if final_name != clean_name(tex_name):
                col.entries[-1]["id"] = rel
        except Exception as ex:  # noqa: BLE001 —— 单张贴图失败不影响整批，记录到 failures
            try:
                name = str(getattr(obj.read(), "m_Name", "?"))
            except Exception:  # noqa: BLE001
                name = "?"
            col.fail(source, name, f"{type(ex).__name__}: {ex}")
        processed += 1


def convert_audio_bundle(env: Any, *, col: Collector, bundle: str, source: str) -> None:
    for idx, obj in enumerate(env.objects):
        if obj.type.name != "AudioClip":
            continue
        try:
            data = obj.read()
            clip_name = str(getattr(data, "m_Name", None) or f"{bundle}_{idx}")
            raw = bytes(data.m_AudioData)
            if raw[:4] == b"OggS":
                ext = ".ogg"
            elif raw[:3] == b"RIFF":
                ext = ".wav"
            elif raw[:3] == b"ID3" or raw[:2] in (b"\xff\xfb", b"\xff\xf3", b"\xff\xf2", b"\xff\xfa"):
                ext = ".mp3"
            else:
                raise ValueError(f"无法识别的音频流头: {raw[:8].hex(' ')}")
            rel = f"audio/{bundle}/{clean_name(clip_name)}{ext}"
            col.add_audio(raw, bundle, clip_name, source, rel)
        except Exception as ex:  # noqa: BLE001
            col.fail(source, f"{bundle}#{idx}", f"{type(ex).__name__}: {ex}")


def run_ui(col: Collector, ui_bundles: Iterable[str]) -> None:
    ext = cfg.EXTERNAL_ASSETS_DIR
    for bundle in ui_bundles:
        path = ext / f"{bundle}.unity3d"
        if not path.exists():
            col.fail(f"external_assets/{bundle}.unity3d", bundle, "文件不存在")
            continue
        try:
            env = UnityPy.load(str(path))
            convert_texture_bundle(env, col=col, category="ui", bundle=bundle, source=f"external_assets/{bundle}.unity3d", subdir=True)
        except Exception as ex:  # noqa: BLE001
            col.fail(f"external_assets/{bundle}.unity3d", bundle, f"{type(ex).__name__}: {ex}")


def run_root_bundles(col: Collector, category: str, pattern: str) -> None:
    ext = cfg.EXTERNAL_ASSETS_DIR
    for path in sorted(ext.glob(pattern)):
        bundle = path.stem
        try:
            env = UnityPy.load(str(path))
            convert_texture_bundle(
                env, col=col, category=category, bundle=bundle, source=f"external_assets/{path.name}", subdir=False
            )
        except Exception as ex:  # noqa: BLE001
            col.fail(f"external_assets/{path.name}", bundle, f"{type(ex).__name__}: {ex}")


def run_audio(col: Collector) -> None:
    apk = cfg.APK_PATH
    if not apk.exists():
        col.fail("apk/base.apk", "audio", f"文件不存在: {apk}")
        return
    with zipfile.ZipFile(apk) as zf:
        for rel_entry, bundle in AUDIO_APK_BUNDLES:
            entry = APK_ASSETS_PREFIX + rel_entry
            try:
                env = UnityPy.load(zf.read(entry))
                convert_audio_bundle(env, col=col, bundle=bundle, source=f"apk:{entry}")
            except KeyError:
                col.fail(f"apk:{entry}", bundle, "APK 中不存在该条目")
            except Exception as ex:  # noqa: BLE001
                col.fail(f"apk:{entry}", bundle, f"{type(ex).__name__}: {ex}")


def build_manifest(col: Collector, selected: list[str], all_ui: bool, quality: int, elapsed: float) -> dict[str, Any]:
    entries = sorted(col.entries, key=lambda e: e["id"])
    textures = [e for e in entries if e["kind"] == "texture"]
    audio = [e for e in entries if e["kind"] == "audio"]
    by_category: dict[str, dict[str, int]] = {}
    for cat in ("ui", "faces", "items", "audio"):
        rows = [e for e in entries if e["category"] == cat]
        by_category[cat] = {"count": len(rows), "bytes": sum(e["bytes"] for e in rows), "bundleCount": len({e["bundle"] for e in rows})}
    return {
        "schemaVersion": 1,
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "generator": "tools/extractor/convert_assets.py",
        "base": "/assets/",
        "note": "path 相对于 base；纹理为 Pillow 转码的 WebP（quality=%d），音频为原始 AudioClip 字节（MP3 帧流）原样落盘。本目录已被 .gitignore 忽略，仅本地可用。" % quality,
        "scope": {
            "selected": selected,
            "uiBundles": [b for b in (ALL_UI_BUNDLES if all_ui else DEFAULT_UI_BUNDLES)] if "ui" in selected else [],
            "faces": "external_assets/face*.unity3d 全部" if "faces" in selected else [],
            "items": "external_assets/item*.unity3d 全部" if "items" in selected else [],
            "audio": [rel for rel, _ in AUDIO_APK_BUNDLES] if "audio" in selected else [],
            "sources": {
                "external": "raw_assets/external_assets",
                "apk": "raw_assets/apk/base.apk!assets/AndroidAssets",
            },
        },
        "counts": {
            "textures": len(textures),
            "audio": len(audio),
            "total": len(entries),
            "bytes": sum(e["bytes"] for e in entries),
            "failures": len(col.failures),
        },
        "byCategory": by_category,
        "elapsedSec": round(elapsed, 2),
        "assets": entries,
        "failures": col.failures,
    }


def main() -> int:
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")  # type: ignore[union-attr]
        except Exception:  # noqa: BLE001
            pass
    parser = argparse.ArgumentParser(description="P1-6 原版 UnityWeb 贴图/音频 → apps/client/public/assets + manifest.json")
    parser.add_argument("--out", type=Path, default=cfg.CLIENT_PUBLIC_ASSETS_DIR, help="输出根目录（默认 apps/client/public/assets）")
    parser.add_argument("--only", default="ui,faces,items,audio", help="逗号分隔的类别子集：ui,faces,items,audio")
    parser.add_argument("--all-ui", action="store_true", help="UI 贴图包含全部 ui_*.unity3d（默认仅 ui_main, ui_equipment）")
    parser.add_argument("--quality", type=int, default=85, help="WebP 质量 1..100（默认 85）")
    args = parser.parse_args()

    selected = [c.strip().lower() for c in args.only.split(",") if c.strip()]
    bad = [c for c in selected if c not in VALID_CATEGORIES]
    if not selected or bad:
        print(f"[convert_assets] --only 含未知类别: {bad}（可选: {', '.join(VALID_CATEGORIES)}）", file=sys.stderr)
        return 2
    if not 1 <= args.quality <= 100:
        print("[convert_assets] --quality 必须在 1..100 之间", file=sys.stderr)
        return 2

    col = Collector(out_dir=args.out, quality=args.quality)
    t0 = time.time()
    if "ui" in selected:
        run_ui(col, ALL_UI_BUNDLES if args.all_ui else DEFAULT_UI_BUNDLES)
    if "faces" in selected:
        run_root_bundles(col, "faces", "face*.unity3d")
    if "items" in selected:
        run_root_bundles(col, "items", "item*.unity3d")
    if "audio" in selected:
        run_audio(col)
    elapsed = time.time() - t0

    manifest = build_manifest(col, selected, args.all_ui, args.quality, elapsed)
    args.out.mkdir(parents=True, exist_ok=True)
    manifest_path = args.out / "manifest.json"
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    print(
        f"[convert_assets] done in {elapsed:.1f}s: textures={manifest['counts']['textures']} audio={manifest['counts']['audio']} "
        f"bytes={manifest['counts']['bytes']} failures={manifest['counts']['failures']}"
    )
    for cat, st in manifest["byCategory"].items():
        if st["count"]:
            print(f"  - {cat}: count={st['count']} bundles={st['bundleCount']} bytes={st['bytes']}")
    if col.failures:
        print(f"[convert_assets] failures ({len(col.failures)}):")
        for f in col.failures[:30]:
            print(f"  ! {f['source']} :: {f['name']} :: {f['error']}")
        if len(col.failures) > 30:
            print(f"  ... 其余 {len(col.failures) - 30} 条见 manifest.json failures")
    print(f"[convert_assets] manifest: {manifest_path}")
    return 0 if not col.failures else 1


if __name__ == "__main__":
    raise SystemExit(main())
