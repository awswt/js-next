import sys
import json
import hashlib
from pathlib import Path
import numpy as np
import cv2
from PIL import Image, ImageFilter

def remove_background_clean(img_rgba: np.ndarray) -> np.ndarray:
    """Remove uniform exterior background using corner-seeded flood fill + soft alpha matte + edge decontamination."""
    h, w = img_rgba.shape[:2]
    rgb = img_rgba[:, :, :3].astype(np.float32)

    # Sample 4 corner patches (16x16 each) to estimate background color
    patch = max(8, min(24, h // 32))
    corners = np.concatenate([
        rgb[:patch, :patch].reshape(-1, 3),
        rgb[:patch, w - patch:].reshape(-1, 3),
        rgb[h - patch:, :patch].reshape(-1, 3),
        rgb[h - patch:, w - patch:].reshape(-1, 3),
    ], axis=0)
    bg_color = np.median(corners, axis=0)

    # Euclidean distance in RGB from background color
    dist = np.linalg.norm(rgb - bg_color[None, None, :], axis=2)

    # Flood-fill exterior pixels from all 4 borders where dist < threshold
    # Use a conservative threshold for solid background seed
    bg_candidate = (dist < 42.0).astype(np.uint8)
    num_labels, labels = cv2.connectedComponents(bg_candidate, connectivity=4)

    border_labels = set()
    border_labels.update(np.unique(labels[0, :]).tolist())
    border_labels.update(np.unique(labels[-1, :]).tolist())
    border_labels.update(np.unique(labels[:, 0]).tolist())
    border_labels.update(np.unique(labels[:, -1]).tolist())
    border_labels.discard(0)

    ext_bg = np.isin(labels, list(border_labels))

    # Build soft alpha around the exterior background boundary
    # Dilate ext_bg by 4px to find transition fringe
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7))
    near_bg = cv2.dilate(ext_bg.astype(np.uint8), kernel, iterations=1).astype(bool)

    alpha = np.ones((h, w), dtype=np.float32)
    alpha[ext_bg] = 0.0

    # Smooth ramp for transition pixels near exterior bg
    fringe = near_bg & (~ext_bg)
    if np.any(fringe):
        # Map dist in [24, 65] -> [0, 1]
        ramp = np.clip((dist[fringe] - 24.0) / 41.0, 0.0, 1.0)
        alpha[fringe] = ramp

    # Light Gaussian feather on alpha to eliminate jaggedness
    alpha_u8 = (np.clip(alpha, 0.0, 1.0) * 255.0).astype(np.uint8)
    alpha_u8 = cv2.GaussianBlur(alpha_u8, (3, 3), 0.7)

    # Color decontamination on semi-transparent fringe pixels so white/dark halo doesn't bleed
    alpha_f = alpha_u8.astype(np.float32) / 255.0
    out_rgb = rgb.copy()
    semi = (alpha_f > 0.02) & (alpha_f < 0.95)
    if np.any(semi):
        a = np.maximum(alpha_f[semi, None], 0.15)
        decontam = (rgb[semi] - (1.0 - a) * bg_color[None, :]) / a
        out_rgb[semi] = np.clip(decontam, 0.0, 255.0)

    out_rgb[alpha_u8 == 0] = 0
    result = np.dstack([out_rgb.astype(np.uint8), alpha_u8])
    return result

def process_icon(input_path: str, output_webp: str, preview_png: str, size: int = 256):
    im = Image.open(input_path).convert('RGBA')
    arr = np.array(im)
    cleaned = remove_background_clean(arr)

    # Crop to non-transparent bounding box (alpha > 12)
    alpha = cleaned[:, :, 3]
    ys, xs = np.where(alpha > 12)
    if len(xs) == 0 or len(ys) == 0:
        raise RuntimeError(f'Empty alpha after background removal for {input_path}')

    x0, x1 = int(xs.min()), int(xs.max()) + 1
    y0, y1 = int(ys.min()), int(ys.max()) + 1
    cropped = Image.fromarray(cleaned[y0:y1, x0:x1], mode='RGBA')

    # Fit inside (size * 0.88) square centered on transparent canvas
    inner = int(round(size * 0.88))
    cw, ch = cropped.size
    scale = min(inner / cw, inner / ch)
    nw = max(1, int(round(cw * scale)))
    nh = max(1, int(round(ch * scale)))
    resized = cropped.resize((nw, nh), Image.Resampling.LANCZOS)

    canvas = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    ox = (size - nw) // 2
    oy = (size - nh) // 2
    canvas.paste(resized, (ox, oy), resized)

    Path(output_webp).parent.mkdir(parents=True, exist_ok=True)
    Path(preview_png).parent.mkdir(parents=True, exist_ok=True)
    canvas.save(output_webp, format='WEBP', quality=92, method=6)
    canvas.save(preview_png, format='PNG')

    data = Path(output_webp).read_bytes()
    sha = hashlib.sha256(data).hexdigest()
    non_zero_alpha = float((np.array(canvas)[:, :, 3] > 12).mean())
    print(json.dumps({
        'output_webp': output_webp,
        'preview_png': preview_png,
        'size': [size, size],
        'bytes': len(data),
        'sha256': sha,
        'coverage': round(non_zero_alpha, 4),
    }))

if __name__ == '__main__':
    if len(sys.argv) < 4:
        print('Usage: postprocess_icon.py <input_png> <output_webp> <preview_png>')
        sys.exit(1)
    process_icon(sys.argv[1], sys.argv[2], sys.argv[3])
