#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""D-01 runtime-bundle 一键打包脚本（生成符合 hero-visual-import.mjs 严格契约的运行包）。

输入暂存目录结构（<staging>/<templateId>/）：
  - portrait_t1.webp / portrait_t2.webp / portrait_t3.webp （12 将必填，1024x1536 RGBA WebP，须先通过 check-d01-portrait-delta.py）
  - layers/<layerName>.webp （仅 4 个 Live2D 白名单武将需要，必须是 1024x1536 原画布透明底图层，不在本层区域像素 alpha=0）
    建议文件名含角色语义（脚本按 role 推断运动参数与 pivot）：
      back_hair.webp / body.webp / clothes.webp / face_base.webp / mouth.webp / brows.webp / eyes.webp / front_hair.webp / sleeve_l.webp / sleeve_r.webp / weapon.webp
  - layer_roles.json （可选，若文件名不能直观推断 role，用 {"eyes":"eyes","mouth":"mouth",...} 显式指定文件名(不含扩展名)->role 映射）

输出：每个武将在 <out-dir>/<templateId>/ 下生成：
  - <templateId>_t1.webp / _t2.webp / _t3.webp
  - live2d/rig.json 与 live2d/layers/<name>.webp（仅 Live2D 白名单）
  - runtime-bundle.json（schemaVersion=1，status='approved'，自动计算真实 sha256 与 bytes）

用法：
  python scripts/art/build-d01-runtime-bundles.py --staging <暂存目录> --out-dir <bundles输出目录> [--revision phase7-d01-v1]
"""
from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import sys
from datetime import datetime, timezone, timedelta
from pathlib import Path
from PIL import Image

LIVE2D_WHITELIST = ["hero_gen_1208", "hero_gen_211", "hero_gen_99", "hero_gen_67"]
ALL_TARGETS = [
    "hero_gen_67", "hero_gen_69", "hero_gen_68", "hero_gen_101", "hero_gen_115", "hero_gen_102",
    "hero_gen_86", "hero_gen_77", "hero_gen_99", "hero_gen_91", "hero_gen_211", "hero_gen_1208",
]
EXPECTED_SIZE = (1024, 1536)

# role -> (默认 z, breathAmp, swayAmp, followPointer, meshCols, meshRows, 运动参数风格)
ROLE_PROFILE = {
    "backHair":    (0,  0.004, 14.0, 3.0, 12, 16, "hair"),
    "weaponBack":  (1,  0.003, 5.0,  2.0, 8,  12, "hair"),
    "backCloth":   (2,  0.004, 12.0, 3.0, 12, 16, "hair"),
    "body":        (10, 0.012, 2.0,  3.0, 8,  12, "body"),
    "clothes":     (11, 0.012, 8.0,  3.5, 12, 16, "hair"),
    "sleeveL":     (12, 0.008, 11.0, 5.0, 10, 14, "hair"),
    "sleeveR":     (13, 0.008, 11.0, 5.0, 10, 14, "hair"),
    "faceBase":    (20, 0.003, 0.0,  4.0, 4,  6,  "body"),
    "mouth":       (21, 0.0,   0.0,  4.5, 4,  4,  "mouth"),
    "brows":       (22, 0.0,   0.0,  5.5, 4,  4,  "brow"),
    "eyes":        (23, 0.0,   0.0,  6.0, 4,  4,  "eyes"),
    "faceAcc":     (24, 0.002, 0.0,  5.0, 4,  4,  "brow"),
    "frontHair":   (30, 0.004, 13.0, 7.0, 12, 16, "hair"),
    "ornament":    (40, 0.004, 6.0,  8.0, 8,  10, "hair"),
    "weapon":      (50, 0.004, 4.0,  6.0, 8,  12, "body"),
}


def sha256_file(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


def infer_role(stem: str, explicit: dict[str, str]) -> str:
    if stem in explicit:
        return explicit[stem]
    s = stem.lower()
    if "eye" in s:
        return "eyes"
    if "mouth" in s or "lip" in s:
        return "mouth"
    if "brow" in s:
        return "brows"
    if "face" in s or "skin" in s:
        return "faceBase"
    if "back" in s and "hair" in s:
        return "backHair"
    if "hair" in s:
        return "frontHair"
    if "sleeve" in s and ("l" in s.split("_") or s.endswith("left")):
        return "sleeveL"
    if "sleeve" in s:
        return "sleeveR"
    if "cloth" in s or "dress" in s or "robe" in s or "skirt" in s:
        return "clothes"
    if "weapon" in s or "sword" in s or "spear" in s or "blade" in s:
        return "weapon"
    if "body" in s or "torso" in s:
        return "body"
    if "ornament" in s or "crown" in s or "hat" in s:
        return "ornament"
    return "clothes"


def centroid_and_pivot(rgba: Image.Image, mode: str) -> tuple[list[float], str]:
    w, h = rgba.size
    small = rgba.resize((256, 384), Image.BILINEAR)
    if hasattr(small, "get_flattened_data"):
        px = list(small.get_flattened_data())
    else:
        px = list(small.getdata())
    sx = 0.0
    sy = 0.0
    cnt = 0
    for y in range(384):
        for x in range(256):
            if px[y * 256 + x][3] > 128:
                sx += x
                sy += y
                cnt += 1
    if cnt == 0:
        raise ValueError("图层透明像素为空，无法计算 pivot")
    cx = round((sx / cnt + 0.5) / 256.0, 4)
    cy = round((sy / cnt + 0.5) / 384.0, 4)
    if mode in ("eyes", "mouth", "brow"):
        # 眨眼/张嘴围绕五官自身中心缩放，避免偏移穿帮
        return [min(0.99, max(0.01, cx)), min(0.99, max(0.01, cy))], "self-center"
    if mode == "body":
        # 呼吸支点放在胸腹下方（0.86），身体以上自然起伏、下摆稳定
        return [min(0.99, max(0.01, cx)), 0.86], "lower-torso"
    # 发丝/衣袖柔性摆动支点取图层上部（发根/肩口），使下摆摆幅最大
    top_y = max(0.04, cy - 0.1)
    return [min(0.99, max(0.01, cx)), round(top_y, 4)], "upper-hinge"


def main() -> int:
    parser = argparse.ArgumentParser(description="打包 D-01 运行包（三阶立绘 + webgl-rig-v2 Live2D）")
    parser.add_argument("--staging", required=True)
    parser.add_argument("--out-dir", required=True)
    parser.add_argument("--revision", default="phase7-d01-v1")
    args = parser.parse_args()

    staging = Path(args.staging)
    out_root = Path(args.out_dir)
    if out_root.exists():
        shutil.rmtree(out_root)
    out_root.mkdir(parents=True, exist_ok=True)

    cst = timezone(timedelta(hours=8))
    decided_at = datetime.now(cst).replace(microsecond=0).isoformat()
    generated_at = datetime.now(timezone.utc).isoformat()

    count = 0
    for hid in ALL_TARGETS:
        sdir = staging / hid
        bdir = out_root / hid
        bdir.mkdir(parents=True, exist_ok=True)

        files_entries = []
        for tier in (1, 2, 3):
            src = sdir / f"portrait_t{tier}.webp"
            if not src.is_file():
                print(f"[ERROR] 缺少 {src}", file=sys.stderr)
                return 1
            dest_name = f"{hid}_t{tier}.webp"
            dest = bdir / dest_name
            with Image.open(src) as im:
                rgba = im.convert("RGBA")
                if rgba.size != EXPECTED_SIZE:
                    print(f"[ERROR] {src} 尺寸为 {rgba.size}，必须 {EXPECTED_SIZE}", file=sys.stderr)
                    return 1
                rgba.save(dest, format="WEBP", quality=92, method=6)
            files_entries.append({
                "role": f"portrait2dTier{tier}",
                "path": dest_name,
                "sha256": sha256_file(dest),
                "bytes": dest.stat().st_size,
            })

        variants: dict = {}
        approvals: dict = {
            "portrait2d": {
                "revision": args.revision,
                "reviewer": "phase7-d01-art-pipeline",
                "decidedAt": decided_at,
            }
        }

        if hid in LIVE2D_WHITELIST:
            ldir = sdir / "layers"
            if not ldir.is_dir():
                print(f"[ERROR] Live2D 白名单武将 {hid} 缺少 layers/ 目录", file=sys.stderr)
                return 1
            explicit: dict[str, str] = {}
            roles_cfg = sdir / "layer_roles.json"
            if roles_cfg.is_file():
                explicit = json.loads(roles_cfg.read_text(encoding="utf-8"))

            layer_files = sorted(list(ldir.glob("*.webp")) + list(ldir.glob("*.png")))
            if not layer_files:
                print(f"[ERROR] {hid}/layers 下没有 webp/png 图层", file=sys.stderr)
                return 1

            live_layers_dir = bdir / "live2d" / "layers"
            live_layers_dir.mkdir(parents=True, exist_ok=True)

            rig_layers = []
            used_z = set()
            for idx, lf in enumerate(layer_files):
                stem = lf.stem
                role = infer_role(stem, explicit)
                if role not in ROLE_PROFILE:
                    role = "clothes"
                base_z, breath_amp, sway_amp, follow_ptr, cols, rows, mode = ROLE_PROFILE[role]
                z = base_z
                while z in used_z:
                    z += 1
                used_z.add(z)

                out_rel = f"live2d/layers/{stem}.webp"
                dest_lp = bdir / out_rel
                with Image.open(lf) as im:
                    rgba = im.convert("RGBA")
                    if rgba.size != EXPECTED_SIZE:
                        print(f"[ERROR] 图层 {lf} 尺寸为 {rgba.size}，必须为原画布尺寸 {EXPECTED_SIZE}（透明区域 alpha=0）", file=sys.stderr)
                        return 1
                    rgba.save(dest_lp, format="WEBP", quality=95, method=6, lossless=False)
                    pivot, _pstyle = centroid_and_pivot(rgba, mode)

                files_entries.append({
                    "role": "live2d",
                    "path": out_rel,
                    "sha256": sha256_file(dest_lp),
                    "bytes": dest_lp.stat().st_size,
                })
                rig_layers.append({
                    "id": stem,
                    "role": role,
                    "src": f"layers/{stem}.webp",
                    "z": z,
                    "opacity": 1.0,
                    "pivot": pivot,
                    "mesh": {"cols": cols, "rows": rows},
                    "breathAmp": breath_amp,
                    "swayAmp": sway_amp,
                    "followPointer": follow_ptr,
                })

            rig_layers.sort(key=lambda l: l["z"])
            rig_obj = {
                "schemaVersion": 1,
                "runtime": "webgl-rig-v2",
                "templateId": hid,
                "canvas": {"width": EXPECTED_SIZE[0], "height": EXPECTED_SIZE[1]},
                "motions": {
                    "idle": {"breathPeriodSec": 4.6, "swayPeriodSec": 5.8, "blinkPeriodSec": 3.7}
                },
                "layers": rig_layers,
            }
            rig_path = bdir / "live2d" / "rig.json"
            rig_path.write_text(json.dumps(rig_obj, ensure_ascii=False, indent=2), encoding="utf-8")
            files_entries.append({
                "role": "live2d",
                "path": "live2d/rig.json",
                "sha256": sha256_file(rig_path),
                "bytes": rig_path.stat().st_size,
            })
            variants["live2d"] = {"runtime": "webgl-rig-v2", "entry": "live2d/rig.json"}
            approvals["live2d"] = {
                "revision": args.revision,
                "reviewer": "phase7-d01-art-pipeline",
                "decidedAt": decided_at,
            }

        manifest = {
            "schemaVersion": 1,
            "templateId": hid,
            "revision": args.revision,
            "status": "approved",
            "generatedAt": generated_at,
            "variants": variants,
            "files": files_entries,
            "approvals": approvals,
        }
        (bdir / "runtime-bundle.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
        count += 1
        print(f"[BUNDLE] {hid} 打包完成（{'含 webgl-rig-v2 Live2D' if variants else '仅三阶立绘'}，files={len(files_entries)}）")

    print(f"[D-01] 共生成 {count} 个运行包到 {out_root}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
