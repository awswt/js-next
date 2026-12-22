#!/usr/bin/env python3
"""
P9.5 UI Icon Matting & Exact-Size WebP Exporter.

Usage: matte_and_export_ui_webp.py <raw_png> <target_w> <target_h> <out_webp>

Adapted from P8.5 matte_and_export_webp.py: instead of reading target dimensions from an
existing .webp, the target size is the original unpacked PNG's size (original scale is kept:
"原素材尺度是多少就重置为多少"). Background is estimated from the median border colour
(works for black / white / gray studio backgrounds), border-seeded flood fill removes it,
softly feathers the silhouette, crops to the subject bounding box when the model left extra
margin, fits that subject into the exact original (w, h) without distortion, and exports RGBA WebP.
"""
import json
import os
import sys

import cv2
import numpy as np
from PIL import Image


def matte_and_resize(raw_png_path: str, target_w: int, target_h: int, out_webp_path: str, bg_tolerance: float = 34.0):
    raw_im = Image.open(raw_png_path).convert("RGB")
    rgb = np.array(raw_im, dtype=np.uint8)
    h, w, _ = rgb.shape
    strip = max(4, min(10, w // 40, h // 40))
    border = np.concatenate(
        [
            rgb[:strip].reshape(-1, 3),
            rgb[-strip:].reshape(-1, 3),
            rgb[:, :strip].reshape(-1, 3),
            rgb[:, -strip:].reshape(-1, 3),
        ]
    ).astype(np.float32)
    bg_color = np.median(border, axis=0)

    dist_bg = np.sqrt(((rgb.astype(np.float32) - bg_color[None, None, :]) ** 2).sum(axis=2))
    bg_candidate = (dist_bg <= bg_tolerance).astype(np.uint8)
    flood_mask = np.zeros((h + 2, w + 2), dtype=np.uint8)
    work = bg_candidate.copy()
    for x in range(w):
        if work[0, x] == 1:
            cv2.floodFill(work, flood_mask, (x, 0), 2)
        if work[h - 1, x] == 1:
            cv2.floodFill(work, flood_mask, (x, h - 1), 2)
    for y in range(h):
        if work[y, 0] == 1:
            cv2.floodFill(work, flood_mask, (0, y), 2)
        if work[y, w - 1] == 1:
            cv2.floodFill(work, flood_mask, (w - 1, y), 2)

    bg_mask = work == 2
    bg_ratio = float(bg_mask.mean())
    if bg_ratio > 0.9:
        # 满幅贴图类图标（如阵地徽章）没有独立 studio 背景：保留整幅、不做透明抠除
        bg_mask = np.zeros((h, w), dtype=bool)
    fg_mask = (~bg_mask).astype(np.uint8) * 255

    dist_fg = cv2.distanceTransform(fg_mask, cv2.DIST_L2, 3)
    alpha = np.where(bg_mask, 0.0, 1.0).astype(np.float32)

    edge_band = (dist_fg > 0) & (dist_fg <= 3.0)
    near_bg = np.clip(dist_bg / max(1.0, bg_tolerance * 2.0), 0.0, 1.0)
    edge_alpha = np.clip(dist_fg / 2.0, 0.0, 1.0) * (0.35 + 0.65 * near_bg)
    alpha = np.where(edge_band, np.minimum(alpha, edge_alpha), alpha)

    alpha = cv2.GaussianBlur(alpha, (3, 3), 0.7)
    alpha = np.where(bg_mask & (alpha < 0.08), 0.0, alpha)

    rgba = np.zeros((h, w, 4), dtype=np.uint8)
    rgb_f = rgb.astype(np.float32)
    semi = (alpha > 0.05) & (alpha < 0.92)
    boost = np.where(semi, np.clip(1.0 / np.maximum(alpha, 0.35), 1.0, 1.6), 1.0)
    for c in range(3):
        rgba[:, :, c] = np.clip(rgb_f[:, :, c] * boost, 0, 255).astype(np.uint8)
    rgba[:, :, 3] = np.clip(alpha * 255.0, 0, 255).astype(np.uint8)

    src_im = Image.fromarray(rgba, mode="RGBA")
    ys, xs = np.where(alpha > 0.1)
    if len(xs) == 0:
        out_im = src_im.resize((target_w, target_h), Image.LANCZOS)
    else:
        x0, x1, y0, y1 = int(xs.min()), int(xs.max()) + 1, int(ys.min()), int(ys.max()) + 1
        bw, bh = x1 - x0, y1 - y0
        if bw > 0.86 * w and bh > 0.86 * h:
            out_im = src_im.resize((target_w, target_h), Image.LANCZOS)
        else:
            pad = max(2, int(max(bw, bh) * 0.04))
            box = src_im.crop((max(0, x0 - pad), max(0, y0 - pad), min(w, x1 + pad), min(h, y1 + pad)))
            scale = min(target_w / box.width, target_h / box.height)
            fit_size = (max(1, round(box.width * scale)), max(1, round(box.height * scale)))
            fitted = box.resize(fit_size, Image.LANCZOS)
            out_im = Image.new("RGBA", (target_w, target_h), (0, 0, 0, 0))
            out_im.alpha_composite(fitted, ((target_w - fit_size[0]) // 2, (target_h - fit_size[1]) // 2))
    os.makedirs(os.path.dirname(out_webp_path), exist_ok=True)
    out_im.save(out_webp_path, format="WEBP", quality=92, method=6)

    a = np.array(out_im)
    fg_ratio = float((a[:, :, 3] > 20).mean())
    return {
        "width": target_w,
        "height": target_h,
        "bytes": os.path.getsize(out_webp_path),
        "fgRatio": round(fg_ratio, 4),
    }


if __name__ == "__main__":
    if len(sys.argv) < 5:
        print(
            "Usage: matte_and_export_ui_webp.py <raw_png> <target_w> <target_h> <out_webp>",
            file=sys.stderr,
        )
        sys.exit(2)
    info = matte_and_resize(sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), sys.argv[4])
    print(json.dumps(info, ensure_ascii=False))
