#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""D-01 三阶立绘独立换装换姿硬门检查（纯 CPU、确定性、零显卡依赖）。

检查规则（对应 SPEC L69 / D-03，禁止复制同图、只换背景、只调色冒充升阶）：
1. 每个目标武将的 portrait_t1.webp / portrait_t2.webp / portrait_t3.webp 存在，尺寸严格 1024x1536；
2. 三阶文件 SHA-256 两两互不相同；
3. 相邻档位（T1->T2、T2->T3）人物主体蒙版 IoU 必须落在 [0.35, 0.92]：
   - 接近 1.0 说明只是复制同图、只换背景或只整体调色（外轮廓没变）；
   - 低于 0.35 说明人物轮廓完全不一致，疑似偷换其他角色立绘；
4. 两图主体蒙版交集区域内的 RGB 平均绝对差（interiorColorMae）必须 >= 6.0，证明服饰配色/纹样本体已重绘。

用法：
  E:\\google\\workspace\\js\\.venv\\Scripts\\python.exe scripts/art/check-d01-portrait-delta.py \
      --staging <暂存目录> --out <报告JSON路径>
退出码：全部通过为 0，任一不达标为 1。
"""
from __future__ import annotations

import argparse
import hashlib
import json
import sys
from pathlib import Path
from PIL import Image

TARGET_HEROES = [
    "hero_gen_67",   # 关羽
    "hero_gen_69",   # 赵云
    "hero_gen_68",   # 张飞
    "hero_gen_101",  # 诸葛亮
    "hero_gen_115",  # 刘备
    "hero_gen_102",  # 曹操
    "hero_gen_86",   # 吕布
    "hero_gen_77",   # 周瑜
    "hero_gen_99",   # 貂蝉
    "hero_gen_91",   # 华佗
    "hero_gen_211",  # 明月仙子
    "hero_gen_1208", # 琼霄
]

MIN_MASK_IOU = 0.35
MAX_MASK_IOU = 0.92
MIN_INTERIOR_COLOR_MAE = 6.0
EXPECTED_SIZE = (1024, 1536)


def sha256_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def get_flat_pixels(img: Image.Image) -> list[tuple[int, int, int, int]]:
    if hasattr(img, "get_flattened_data"):
        return list(img.get_flattened_data())  # Pillow >= 12 新接口，避免弃用告警
    return list(img.getdata())


def extract_mask_and_pixels(img: Image.Image, size=(256, 384)):
    rgba = img.convert("RGBA").resize(size, Image.BILINEAR)
    px = get_flat_pixels(rgba)
    w, h = size
    non_opaque = sum(1 for p in px if p[3] < 245)
    mask: list[int] = []
    if non_opaque > len(px) * 0.05:
        for p in px:
            mask.append(1 if p[3] > 128 else 0)
    else:
        corners = [px[0], px[w - 1], px[(h - 1) * w], px[h * w - 1]]
        bg = tuple(sum(c[i] for c in corners) / 4.0 for i in range(3))
        for p in px:
            dist = abs(p[0] - bg[0]) + abs(p[1] - bg[1]) + abs(p[2] - bg[2])
            mask.append(1 if dist > 60 else 0)
    return px, mask, w, h


def compare_pair(pa_path: Path, pb_path: Path) -> dict:
    with Image.open(pa_path) as ia, Image.open(pb_path) as ib:
        if ia.size != EXPECTED_SIZE or ib.size != EXPECTED_SIZE:
            return {"pass": False, "reason": f"尺寸必须为 {EXPECTED_SIZE}，实际 {ia.size} / {ib.size}"}
        pa, ma, w, h = extract_mask_and_pixels(ia)
        pb, mb, _, _ = extract_mask_and_pixels(ib)

    inter = 0
    union = 0
    color_diff_sum = 0.0
    for i in range(w * h):
        a_on = ma[i] == 1
        b_on = mb[i] == 1
        if a_on or b_on:
            union += 1
        if a_on and b_on:
            inter += 1
            ca, cb = pa[i], pb[i]
            color_diff_sum += (abs(ca[0] - cb[0]) + abs(ca[1] - cb[1]) + abs(ca[2] - cb[2])) / 3.0

    if union == 0 or inter == 0:
        return {"pass": False, "reason": "人物主体蒙版为空或完全不重叠"}

    mask_iou = inter / float(union)
    interior_color_mae = color_diff_sum / float(inter)
    ok_iou = MIN_MASK_IOU <= mask_iou <= MAX_MASK_IOU
    ok_color = interior_color_mae >= MIN_INTERIOR_COLOR_MAE
    reason = ""
    if not ok_iou:
        reason = f"蒙版 IoU={mask_iou:.4f} 不在 [{MIN_MASK_IOU}, {MAX_MASK_IOU}] 内（偏高=同图/换背景/调色冒充，偏低=疑似串图）"
    elif not ok_color:
        reason = f"蒙版交集颜色差 MAE={interior_color_mae:.3f} 小于 {MIN_INTERIOR_COLOR_MAE}（人物本体重绘不足）"
    return {
        "pass": ok_iou and ok_color,
        "maskIoU": round(mask_iou, 4),
        "interiorColorMae": round(interior_color_mae, 3),
        "reason": reason,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="D-01 三阶立绘差异化纯 CPU 硬门")
    parser.add_argument("--staging", required=True, help="暂存根目录，子目录为 <heroId>/{portrait_t1,portrait_t2,portrait_t3}.webp")
    parser.add_argument("--out", required=True, help="检查结果 JSON 输出路径")
    args = parser.parse_args()

    staging = Path(args.staging)
    heroes_report: dict[str, dict] = {}
    all_ok = True

    for hid in TARGET_HEROES:
        hdir = staging / hid
        p1, p2, p3 = hdir / "portrait_t1.webp", hdir / "portrait_t2.webp", hdir / "portrait_t3.webp"
        entry: dict = {"files": {}, "pairs": {}, "pass": True}
        missing = [str(p) for p in (p1, p2, p3) if not p.is_file()]
        if missing:
            entry["pass"] = False
            entry["reason"] = f"缺少文件: {missing}"
            heroes_report[hid] = entry
            all_ok = False
            print(f"[FAIL] {hid}: 缺少立绘文件 {missing}")
            continue

        shas = [sha256_file(p) for p in (p1, p2, p3)]
        for idx, p in enumerate((p1, p2, p3), start=1):
            with Image.open(p) as im:
                entry["files"][f"t{idx}"] = {"sha256": shas[idx - 1], "bytes": p.stat().st_size, "size": list(im.size)}
        if len(set(shas)) != 3:
            entry["pass"] = False
            entry["reason"] = "三阶立绘存在相同 SHA-256"

        pair12 = compare_pair(p1, p2)
        pair23 = compare_pair(p2, p3)
        entry["pairs"] = {"t1_vs_t2": pair12, "t2_vs_t3": pair23}
        if not pair12["pass"] or not pair23["pass"]:
            entry["pass"] = False
            reasons = [r for r in (pair12.get("reason", ""), pair23.get("reason", "")) if r]
            entry.setdefault("reason", "；".join(reasons))

        heroes_report[hid] = entry
        if entry["pass"]:
            print(f"[PASS] {hid}: T1-T2 IoU={pair12['maskIoU']} MAE={pair12['interiorColorMae']} | T2-T3 IoU={pair23['maskIoU']} MAE={pair23['interiorColorMae']}")
        else:
            all_ok = False
            print(f"[FAIL] {hid}: {entry['reason']}")

    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps({"allPass": all_ok, "heroes": heroes_report}, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"[D-01] 三阶立绘硬门结果 allPass={all_ok}，报告已写入 {out_path}")
    return 0 if all_ok else 1


if __name__ == "__main__":
    sys.exit(main())
