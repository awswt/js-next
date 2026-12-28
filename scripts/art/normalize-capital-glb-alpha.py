#!/usr/bin/env python3
# -*- coding: utf-8 -*-
r"""
Wave R5（主城 DrawCall 治理）：把主城 R4-Art 导出的 GLB 材质 alphaMode 归一化。

原版导出的 capital GLB（landmarks/*.glb、wp12/*.glb）所有材质都被标成
alphaMode=BLEND + doubleSided=true，导致 three.js：
  - 无法进入 batchNormalizedHierarchy 的不透明合批（每个 mesh 1 次 DrawCall）；
  - DoubleSide + transparent 被 WebGLRenderer 提交 2 次 DrawCall；
  - 不投射阴影、关闭深度写入、排序错乱。

本脚本逐材质读取 baseColorTexture 的 alpha 通道，按像素分布给出最小权限的 alphaMode：
  - 无贴图 / 无 alpha 通道 / alpha 全为 255       → OPAQUE
  - alpha 存在硬边（存在近 0 与近 255 的分布）      → MASK（alphaCutoff=0.5），仍可参与 alphaTest 渲染与投影
  - alpha 主体是半透明（大面积为中间 alpha 或整图最大 alpha < 250）→ 保持 BLEND
只改写 JSON chunk 的 alphaMode / alphaCutoff，不动 BIN chunk（顶点、纹理、动画、节点名全部原样）。

用法：python scripts/art/normalize-capital-glb-alpha.py [--dry-run] [--dir <glb dir> ...]
"""
from __future__ import annotations

import argparse
import io
import json
import struct
from pathlib import Path

from PIL import Image

REPO_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_DIRS = [
    REPO_ROOT / "apps/client/public/assets/models/capital/landmarks",
    REPO_ROOT / "apps/client/public/assets/models/capital/wp12",
]

GLB_MAGIC = 0x46546C67
CHUNK_JSON = 0x4E4F534A
CHUNK_BIN = 0x004E4942


def read_glb(path: Path):
    data = path.read_bytes()
    magic, version, _total = struct.unpack_from("<III", data, 0)
    if magic != GLB_MAGIC or version != 2:
        raise ValueError(f"not a GLB v2 file: {path}")
    offset = 12
    json_doc = None
    bin_chunk = b""
    while offset < len(data):
        length, kind = struct.unpack_from("<II", data, offset)
        payload = data[offset + 8 : offset + 8 + length]
        offset += 8 + length
        if kind == CHUNK_JSON:
            json_doc = json.loads(payload.decode("utf-8"))
        elif kind == CHUNK_BIN:
            bin_chunk = payload
    if json_doc is None:
        raise ValueError(f"missing JSON chunk: {path}")
    return json_doc, bin_chunk


def write_glb(path: Path, json_doc: dict, bin_chunk: bytes) -> None:
    json_bytes = json.dumps(json_doc, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    pad = (-len(json_bytes)) % 4
    json_bytes += b" " * pad
    bin_pad = (-len(bin_chunk)) % 4
    bin_out = bin_chunk + b"\x00" * bin_pad
    total = 12 + 8 + len(json_bytes) + (8 + len(bin_out) if bin_out else 0)
    parts = [
        struct.pack("<III", GLB_MAGIC, 2, total),
        struct.pack("<II", len(json_bytes), CHUNK_JSON),
        json_bytes,
    ]
    if bin_out:
        parts.append(struct.pack("<II", len(bin_out), CHUNK_BIN))
        parts.append(bin_out)
    path.write_bytes(b"".join(parts))


def image_bytes(json_doc: dict, bin_chunk: bytes, image_index: int) -> bytes:
    image = json_doc["images"][image_index]
    view = json_doc["bufferViews"][image["bufferView"]]
    start = view.get("byteOffset", 0)
    return bin_chunk[start : start + view["byteLength"]]


def texture_source(json_doc: dict, texture_index: int) -> int | None:
    texture = json_doc["textures"][texture_index]
    if "source" in texture:
        return texture["source"]
    for ext in texture.get("extensions", {}).values():
        if isinstance(ext, dict) and "source" in ext:
            return ext["source"]
    return None


def classify_material(json_doc: dict, bin_chunk: bytes, base_color_index: int | None, cache: dict):
    """Returns (alpha_mode, note)."""
    if base_color_index is None:
        return "OPAQUE", "no-texture"
    key = base_color_index
    if key in cache:
        return cache[key]
    result = ("OPAQUE", "no-alpha")
    try:
        source = texture_source(json_doc, base_color_index)
        if source is not None:
            image = Image.open(io.BytesIO(image_bytes(json_doc, bin_chunk, source)))
            has_alpha = image.mode in ("RGBA", "LA", "PA") or (
                image.mode == "P" and "transparency" in image.info
            )
            if has_alpha:
                alpha = image.convert("RGBA").getchannel("A")
                histogram = alpha.histogram()
                total = float(sum(histogram))
                below_128 = sum(histogram[:128]) / total
                below_250 = sum(histogram[:250]) / total
                low, high = alpha.getextrema()
                semi = below_250 - below_128
                if low >= 250:
                    result = ("OPAQUE", "alpha-opaque")
                elif high < 250 or below_128 > 0.9:
                    # 整图偏透（光晕/玻璃/软遮罩），保持混合
                    result = ("BLEND", f"soft a[{low},{high}]")
                elif semi > 0.25 and below_128 > 0.3:
                    # 大面积中间 alpha，属于真正的半透明
                    result = ("BLEND", f"semi {semi:.2f}")
                else:
                    result = ("MASK", f"cutout <128:{below_128:.2f} <250:{below_250:.2f}")
    except Exception as exc:  # pragma: no cover - 诊断用
        result = ("BLEND", f"decode-error {type(exc).__name__}")
    cache[key] = result
    return result


def normalize_file(path: Path, dry_run: bool):
    json_doc, bin_chunk = read_glb(path)
    materials = json_doc.get("materials", [])
    cache: dict = {}
    changes = []
    mutated = False
    for material in materials:
        pbr = material.get("pbrMetallicRoughness", {})
        base_color_factor = pbr.get("baseColorFactor")
        factor_alpha = (
            float(base_color_factor[3])
            if isinstance(base_color_factor, list) and len(base_color_factor) >= 4
            else 1.0
        )
        base_color = pbr.get("baseColorTexture", {}).get("index")
        if factor_alpha < 0.999:
            mode, note = "BLEND", f"factor-alpha {factor_alpha:.2f}"
        else:
            mode, note = classify_material(json_doc, bin_chunk, base_color, cache)
        original = material.get("alphaMode", "OPAQUE")
        if original == "BLEND" and mode in ("OPAQUE", "MASK"):
            material["alphaMode"] = mode
            if mode == "MASK":
                material["alphaCutoff"] = 0.5
            else:
                material.pop("alphaCutoff", None)
            changes.append((material.get("name", "?"), original, mode, note))
            mutated = True
        elif mode == "BLEND" and original == "BLEND":
            changes.append((material.get("name", "?"), original, "BLEND(keep)", note))
    if not dry_run and mutated:
        write_glb(path, json_doc, bin_chunk)
    return len(materials), changes


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--dir", action="append", default=None)
    args = parser.parse_args()
    dirs = [Path(d) for d in args.dir] if args.dir else DEFAULT_DIRS

    totals = {"OPAQUE": 0, "MASK": 0, "BLEND(keep)": 0}
    for directory in dirs:
        for path in sorted(directory.glob("*.glb")):
            count, changes = normalize_file(path, args.dry_run)
            summary = ", ".join(f"{old}->{new}" for _name, old, new, _note in changes)
            print(f"[{directory.name}] {path.name}: {count} materials | {summary or 'no change'}")
            for _name, _old, new, _note in changes:
                totals[new] = totals.get(new, 0) + 1
    print(f"[summary] {' '.join(f'{k}={v}' for k, v in totals.items())}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
