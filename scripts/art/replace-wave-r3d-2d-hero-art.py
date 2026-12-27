#!/usr/bin/env python3
# -*- coding: utf-8 -*-
r"""
Wave R3-D（36–47 武将 2D 立绘替换）：把 art/unified_upgrade_runs 下产出的升级立绘落盘到
apps/client/public/anime-heroes/。

映射（权威来源：public 目录现存文件，严禁跨武将借图）：
  - upgraded_portrait.png (1024×1536 RGBA) → portraits/<heroId>_t1.webp / _t2.webp / _t3.webp
    （保留既有三档路径契约，hero-visuals.test.ts / hero-visual-pipeline.test.ts 断言这些 URL）
  - upgraded_avatar.png  (192×192 或 256×256 不透明) → avatars/<heroId>.webp（统一 256×256 RGB）

跳过（不在本脚本写入范围，报告如实列出）：
  - hero_main               已自带 1024×1536 新产线三阶（保留）
  - hero_main_female        尚无升级素材（保留旧 t1）
  - protag_* / zhaoyun_2d   未进入 public 的 NEW 形态素材（留给 R3-C 主角形态/后续接入）

用法：
  python scripts/art/replace-wave-r3d-2d-hero-art.py --dry-run --art-root E:\google\workspace\js\art
  python scripts/art/replace-wave-r3d-2d-hero-art.py --art-root E:\google\workspace\js\art [--workers=12]
"""
from __future__ import annotations

import argparse
import io
import json
import os
import sys
from concurrent.futures import ProcessPoolExecutor, as_completed
from datetime import datetime, timezone

from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
ART_RUNS = ""
PUBLIC = os.path.join(ROOT, "apps", "client", "public", "anime-heroes")
PORTRAITS = os.path.join(PUBLIC, "portraits")
AVATARS = os.path.join(PUBLIC, "avatars")

PRODUCING_BATCHES = ("batch_02_female_heroes", "batch_03_male_heroes")
# batch_01_pilot 仅 zhaoyun_2d，batch_02b_protagonist_forms 为 protag_*，均不在 public 索引内
SKIP_HERO_IDS = {"hero_main"}
PORTRAIT_SIZE = (1024, 1536)
AVATAR_SIZE = (256, 256)
TIERS = ("t1", "t2", "t3")


def collect_sources():
    """返回 {heroId: dir}，只收 upgraded_portrait.png + upgraded_avatar.png 齐全的目录。"""
    out = {}
    for batch in PRODUCING_BATCHES:
        bp = os.path.join(ART_RUNS, batch)
        if not os.path.isdir(bp):
            raise SystemExit(f"missing batch dir: {bp}")
        for hero_id in sorted(os.listdir(bp)):
            d = os.path.join(bp, hero_id)
            if os.path.isfile(os.path.join(d, "upgraded_portrait.png")) and os.path.isfile(
                os.path.join(d, "upgraded_avatar.png")
            ):
                out[hero_id] = d
    return out


def public_hero_ids():
    return {f[: -len("_t1.webp")] for f in os.listdir(PORTRAITS) if f.endswith("_t1.webp")}


def encode_webp(im: Image.Image, size, mode: str, quality: int) -> bytes:
    im = im.convert(mode)
    if im.size != size:
        im = im.resize(size, Image.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, "WEBP", quality=quality, method=6)
    return buf.getvalue()


def replace_one(task):
    """单个武将：编码 → 原子写盘（三档立绘同图复用一次编码）。返回 (entry, before, after)。"""
    hero_id, d, dry_run, quality, avatar_quality = task
    portrait = Image.open(os.path.join(d, "upgraded_portrait.png"))
    avatar = Image.open(os.path.join(d, "upgraded_avatar.png"))
    if portrait.mode not in ("RGBA", "RGB"):
        raise RuntimeError(f"{hero_id}: unexpected portrait mode {portrait.mode}")
    portrait_bytes = encode_webp(portrait, PORTRAIT_SIZE, "RGBA", quality)
    avatar_bytes = encode_webp(avatar, AVATAR_SIZE, "RGB", avatar_quality)

    entry = {"heroId": hero_id, "files": []}
    before = after = 0
    for tier in TIERS:
        out = os.path.join(PORTRAITS, f"{hero_id}_{tier}.webp")
        old = os.path.getsize(out) if os.path.exists(out) else 0
        before += old
        after += len(portrait_bytes)
        entry["files"].append(
            {"path": f"portraits/{hero_id}_{tier}.webp", "bytesBefore": old, "bytesAfter": len(portrait_bytes)}
        )
        if not dry_run:
            tmp = f"{out}.{os.getpid()}.tmp"
            with open(tmp, "wb") as fh:
                fh.write(portrait_bytes)
            os.replace(tmp, out)
    out = os.path.join(AVATARS, f"{hero_id}.webp")
    old = os.path.getsize(out) if os.path.exists(out) else 0
    before += old
    after += len(avatar_bytes)
    entry["files"].append(
        {"path": f"avatars/{hero_id}.webp", "bytesBefore": old, "bytesAfter": len(avatar_bytes)}
    )
    if not dry_run:
        tmp = f"{out}.{os.getpid()}.tmp"
        with open(tmp, "wb") as fh:
            fh.write(avatar_bytes)
        os.replace(tmp, out)
    return entry, before, after


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--art-root", default=os.path.join(ROOT, "art"),
                    help="离线素材根目录（含 unified_upgrade_runs/）；worktree 内无 art/ 时指向主仓 art")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--quality", type=int, default=80, help="立绘 WebP 质量")
    ap.add_argument("--avatar-quality", type=int, default=88, help="头像 WebP 质量")
    ap.add_argument("--only", default="", help="仅处理指定 heroId（逗号分隔，调试用）")
    ap.add_argument("--workers", type=int, default=min(12, (os.cpu_count() or 4) - 2))
    ap.add_argument("--report", default=os.path.join("docs", "art", "wave-r3d-2d-replacement-report.json"))
    args = ap.parse_args()
    global ART_RUNS
    ART_RUNS = os.path.join(os.path.abspath(args.art_root), "unified_upgrade_runs")

    sources = collect_sources()
    pub = public_hero_ids()
    only = {x for x in args.only.split(",") if x}
    eligible = sorted((set(sources) & pub) - SKIP_HERO_IDS)
    if only:
        eligible = [h for h in eligible if h in only]

    report = {
        "schema": "wave-r3d-2d-replacement/v1",
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "dryRun": args.dry_run,
        "settings": {
            "portraitSize": list(PORTRAIT_SIZE),
            "portraitFormat": f"image/webp quality={args.quality} method=6 RGBA",
            "avatarSize": list(AVATAR_SIZE),
            "avatarFormat": f"image/webp quality={args.avatar_quality} method=6 RGB",
            "tierPolicy": "t1/t2/t3 三档原地写为同一张 1024×1536 升级立绘（升阶换装差异收敛，待后续独立三档设计补齐）",
        },
        "counts": {
            "publicTieredHeroes": len(pub),
            "sourcesWithPortrait": len(sources),
            "eligible": len(eligible),
            "replaced": 0,
            "skippedExisting": sorted(SKIP_HERO_IDS),
            "publicWithoutSource": sorted(pub - set(sources)),
            "sourceNotInPublic": sorted(set(sources) - pub),
        },
        "totals": {"publicBytesBefore": 0, "publicBytesAfter": 0, "deltaBytes": 0},
        "heroes": [],
    }
    print(f"public heroes={len(pub)} sources={len(sources)} eligible={len(eligible)} workers={args.workers}", flush=True)
    print(f"skip(existing)={sorted(SKIP_HERO_IDS)} publicWithoutSource={report['counts']['publicWithoutSource']} "
          f"sourceNotInPublic={report['counts']['sourceNotInPublic']}", flush=True)

    tasks = [(h, sources[h], args.dry_run, args.quality, args.avatar_quality) for h in eligible]
    results = {}
    with ProcessPoolExecutor(max_workers=max(1, args.workers)) as ex:
        futs = {ex.submit(replace_one, t): t[0] for t in tasks}
        for i, fut in enumerate(as_completed(futs), 1):
            hero_id = futs[fut]
            entry, before, after = fut.result()
            results[hero_id] = (entry, before, after)
            if i % 25 == 0 or i == len(tasks):
                print(f"  ... {i}/{len(tasks)}", flush=True)

    for h in eligible:
        entry, before, after = results[h]
        report["heroes"].append(entry)
        report["totals"]["publicBytesBefore"] += before
        report["totals"]["publicBytesAfter"] += after
    report["counts"]["replaced"] = len(results)

    t = report["totals"]
    t["deltaBytes"] = t["publicBytesAfter"] - t["publicBytesBefore"]
    for k in ("publicBytesBefore", "publicBytesAfter"):
        t[k + "MB"] = round(t[k] / 1048576, 2)
    t["deltaMB"] = round(t["deltaBytes"] / 1048576, 2)

    if not args.dry_run:
        rp = os.path.join(ROOT, args.report)
        os.makedirs(os.path.dirname(rp), exist_ok=True)
        with open(rp, "w", encoding="utf-8") as fh:
            json.dump(report, fh, ensure_ascii=False, indent=2)
        print(f"report -> {args.report}", flush=True)
    print(f"replaced={report['counts']['replaced']} before={t['publicBytesBeforeMB']}MB "
          f"after={t['publicBytesAfterMB']}MB delta={t['deltaMB']}MB", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
