#!/usr/bin/env python3
"""
P8.5 Icon Matting & Exact-Size WebP Exporter.
Reads exact (origW, origH) from the original runtime .webp icon, removes the dark/black
background from the 768x768 ComfyUI output using border-seeded flood-fill + soft edge
feathering + black-fringe unpremultiply, then supersamples down to exact (origW, origH)
RGBA .webp ready for drop-in replacement.
"""
import sys
import os
import json
import cv2
import numpy as np
from PIL import Image


def matte_and_resize(raw_png_path: str, orig_webp_path: str, out_webp_path: str, bg_thresh: int = 24):
    with Image.open(orig_webp_path) as orig_im:
        target_w, target_h = orig_im.size

    raw_im = Image.open(raw_png_path).convert("RGB")
    rgb = np.array(raw_im, dtype=np.uint8)
    h, w, _ = rgb.shape

    # Brightness map (max channel preserves saturated dark colors like deep blue/red)
    max_ch = rgb.max(axis=2)

    # Border-seeded flood fill to find connected background regions only (never punches holes inside dark parts of the item)
    bg_candidate = (max_ch <= bg_thresh).astype(np.uint8)
    flood_mask = np.zeros((h + 2, w + 2), dtype=np.uint8)
    work = bg_candidate.copy()

    # Seed from all 4 borders where pixel is dark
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

    bg_mask = (work == 2)  # True = background
    fg_mask = (~bg_mask).astype(np.uint8) * 255

    # Soft anti-aliased edge transition around the foreground silhouette
    # Distance from background into foreground (for 2px soft ramp on dark fringe)
    dist_fg = cv2.distanceTransform(fg_mask, cv2.DIST_L2, 3)
    alpha = np.where(bg_mask, 0.0, 1.0).astype(np.float32)

    # Gently feather 1.5px edge and suppress very dark rim pixels right next to background
    edge_band = (dist_fg > 0) & (dist_fg <= 3.0)
    lum_norm = np.clip((max_ch.astype(np.float32) - (bg_thresh * 0.6)) / 36.0, 0.0, 1.0)
    edge_alpha = np.clip(dist_fg / 2.0, 0.0, 1.0) * (0.35 + 0.65 * lum_norm)
    alpha = np.where(edge_band, np.minimum(alpha, edge_alpha), alpha)

    # Slight 1px Gaussian blur on alpha for smooth supersampled downscale
    alpha = cv2.GaussianBlur(alpha, (3, 3), 0.7)
    alpha = np.where(bg_mask & (alpha < 0.08), 0.0, alpha)

    # Unpremultiply dark fringe slightly on semi-transparent edge pixels
    rgba = np.zeros((h, w, 4), dtype=np.uint8)
    rgb_f = rgb.astype(np.float32)
    semi = (alpha > 0.05) & (alpha < 0.92)
    boost = np.where(semi, np.clip(1.0 / np.maximum(alpha, 0.35), 1.0, 1.6), 1.0)
    for c in range(3):
        rgba[:, :, c] = np.clip(rgb_f[:, :, c] * boost, 0, 255).astype(np.uint8)
    rgba[:, :, 3] = np.clip(alpha * 255.0, 0, 255).astype(np.uint8)

    # Supersample downscale directly to exact original dimensions
    out_im = Image.fromarray(rgba, mode="RGBA").resize((target_w, target_h), Image.LANCZOS)
    os.makedirs(os.path.dirname(out_webp_path), exist_ok=True)
    out_im.save(out_webp_path, format="WEBP", quality=92, method=6)

    fg_ratio = float((np.array(out_im)[:, :, 3] > 20).mean())
    return {
        "width": target_w,
        "height": target_h,
        "bytes": os.path.getsize(out_webp_path),
        "fgRatio": round(fg_ratio, 4),
    }


if __name__ == "__main__":
    if len(sys.argv) < 4:
        print("Usage: matte_and_export_webp.py <raw_png> <orig_webp> <out_webp>", file=sys.stderr)
        sys.exit(2)
    info = matte_and_resize(sys.argv[1], sys.argv[2], sys.argv[3])
    print(json.dumps(info, ensure_ascii=False))
