#!/usr/bin/env python3
"""Phase 7 WT-4 & WT-5 资产提取与 D9 清透画风统一后处理管线。

功能（只读源包，严禁修改 raw_assets/）：
  1. 从 raw_assets/apk/base.apk!assets/AndroidAssets/ 精准提取：
     - 63 张章节地图缩略图（chapter_*_s.unity3d）
     - 121 个技能图标（skill*.unity3d）
     - 61 个建筑图标（building<id>.unity3d，排除 building_drawing / building_material）
     - 273 个道具图标（item*.unity3d）
     - 2 首原版经典 BGM（music/bgm_campaign.unity3d、music/bgm_capital.unity3d）
  2. 执行 ART_DIRECTION.md（D9 原神/璃月式清透二次元东方幻想）统一视觉后处理：
     - 章节横幅裁切纯风景左区（去除老页游暗绿边框与右侧过时文字），提升昼景空气感与清晰度；
     - 图标安全内缩去脏边、反锯齿平滑超分至 128x128、去除死黑暗沉与土黄浑浊偏色；
     - 注入清透冷暖分离（暗部天青微冷、高光琉璃暖金）、4x 超采样抗锯齿圆角遮罩与 1px 细暖金内边；
     - 全量输出高质量 WebP 至 apps/client/public/assets/p7/{chapters,skills,buildings,items}/。
  3. 音频提取：
     - 若 AudioClip 为 WAV/OGG/PCM 且系统有 ffmpeg 或 lameenc，转码为 128kbps MP3；
     - 若 AudioClip 原生帧流已为合法 MP3 且无转码必要/无 ffmpeg，无损落盘并精确解析实际比特率与时长。
  4. 生成完整清单 apps/client/public/assets/p7/p7-assets-manifest.json（含全量产物明细与 seed 映射表）。

用法：
  E:\\google\\workspace\\js\\.venv\\Scripts\\python.exe tools/extractor/extract_and_stylize_p7_assets.py
"""
from __future__ import annotations

import argparse
import hashlib
import io
import json
import pickle
import re
import shutil
import subprocess
import sys
import tempfile
import time
import zipfile
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Optional

sys.path.insert(0, str(Path(__file__).resolve().parent))
import config as cfg  # noqa: E402

import UnityPy  # type: ignore  # noqa: E402
from PIL import Image, ImageChops, ImageDraw, ImageEnhance, ImageFilter  # noqa: E402

APK_ASSETS_PREFIX = "assets/AndroidAssets/"
DEFAULT_P7_OUT_DIR = cfg.CLIENT_PUBLIC_ASSETS_DIR / "p7"
SEED_DIR = cfg.REPO_ROOT / "data" / "tables" / "seed"
PKL_PATH = cfg.RAW_ASSETS_DIR / "_decoded_tables.pkl"

BUILDING_NUMERIC_RE = re.compile(r"^building(\d+)\.unity3d$")
CHAPTER_S_RE = re.compile(r"^(chapter_.+)_s\.unity3d$")
SKILL_RE = re.compile(r"^skill(\d+)\.unity3d$")
ITEM_RE = re.compile(r"^item(\d+)\.unity3d$")

MPEG1_BITRATES = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0]
MPEG2_BITRATES = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0]
MPEG_SAMPLE_RATES = {
    3: [44100, 48000, 32000, 0],  # MPEG-1
    2: [22050, 24000, 16000, 0],  # MPEG-2
    0: [11025, 12000, 8000, 0],   # MPEG-2.5
}


@dataclass(frozen=True)
class D9StyleProfile:
    """单类资产的 D9 清透画风后处理参数配置。"""

    target_size: tuple[int, int]
    corner_radius: int
    shadow_lift: int
    gamma: float
    s_contrast: float
    saturation: float
    sharp_percent: int
    cool_shadow: tuple[float, float, float]
    warm_highlight: tuple[float, float, float]
    rim_top_alpha: int
    rim_bottom_alpha: int
    crop_mode: str  # "chapter_left" | "safe_trim"
    trim_ratio: float = 0.032


STYLE_PROFILES: dict[str, D9StyleProfile] = {
    "chapters": D9StyleProfile(
        target_size=(480, 152),
        corner_radius=16,
        shadow_lift=11,
        gamma=0.72,
        s_contrast=0.22,
        saturation=1.20,
        sharp_percent=52,
        cool_shadow=(-4.0, 1.5, 11.0),
        warm_highlight=(7.0, 4.0, -3.0),
        rim_top_alpha=112,
        rim_bottom_alpha=56,
        crop_mode="chapter_left",
    ),
    "skills": D9StyleProfile(
        target_size=(128, 128),
        corner_radius=22,
        shadow_lift=14,
        gamma=0.80,
        s_contrast=0.16,
        saturation=1.16,
        sharp_percent=66,
        cool_shadow=(-3.0, 2.0, 10.0),
        warm_highlight=(6.0, 3.0, -3.0),
        rim_top_alpha=118,
        rim_bottom_alpha=58,
        crop_mode="safe_trim",
        trim_ratio=0.034,
    ),
    "buildings": D9StyleProfile(
        target_size=(128, 128),
        corner_radius=22,
        shadow_lift=15,
        gamma=0.82,
        s_contrast=0.15,
        saturation=1.18,
        sharp_percent=54,
        cool_shadow=(-2.0, 2.5, 10.0),
        warm_highlight=(7.0, 4.0, -2.0),
        rim_top_alpha=120,
        rim_bottom_alpha=60,
        crop_mode="safe_trim",
        trim_ratio=0.025,
    ),
    "items": D9StyleProfile(
        target_size=(128, 128),
        corner_radius=22,
        shadow_lift=14,
        gamma=0.80,
        s_contrast=0.17,
        saturation=1.18,
        sharp_percent=62,
        cool_shadow=(-3.0, 2.0, 10.0),
        warm_highlight=(6.5, 3.5, -3.0),
        rim_top_alpha=118,
        rim_bottom_alpha=58,
        crop_mode="safe_trim",
        trim_ratio=0.034,
    ),
}


def _clamp_u8(val: float) -> int:
    if val <= 0.0:
        return 0
    if val >= 255.0:
        return 255
    return int(round(val))


def build_d9_rgb_lut(profile: D9StyleProfile) -> list[int]:
    """预计算 RGB 三通道 256 级颜色校正查找表（提亮阴影、S 曲线、去浑浊、冷暖分离）。"""
    r_lut: list[int] = []
    g_lut: list[int] = []
    b_lut: list[int] = []

    for i in range(256):
        x = i / 255.0
        # 1) 柔和抬升极暗黑阶，防止 2012 年老素材暗部死黑堵死
        lifted = profile.shadow_lift / 255.0 + x * (1.0 - profile.shadow_lift / 255.0)
        # 2) Gamma 提亮中暗部，提升昼景通透感
        lit = lifted ** profile.gamma
        # 3) 温和 S 曲线增强通透层次
        s_curve = lit * lit * (3.0 - 2.0 * lit)
        toned = lit * (1.0 - profile.s_contrast) + s_curve * profile.s_contrast

        # 4) 按明度权重施加 D9 暗部天青微冷 + 高光琉璃暖金分离
        shadow_w = (1.0 - toned) ** 1.35
        high_w = toned ** 1.25
        base_v = toned * 255.0
        r_lut.append(_clamp_u8(base_v + shadow_w * profile.cool_shadow[0] + high_w * profile.warm_highlight[0]))
        g_lut.append(_clamp_u8(base_v + shadow_w * profile.cool_shadow[1] + high_w * profile.warm_highlight[1]))
        b_lut.append(_clamp_u8(base_v + shadow_w * profile.cool_shadow[2] + high_w * profile.warm_highlight[2]))

    return r_lut + g_lut + b_lut


def build_rounded_mask_and_rim(
    size: tuple[int, int], radius: int, top_alpha: int, bottom_alpha: int
) -> tuple[Image.Image, Image.Image]:
    """使用 4x 超采样生成零锯齿圆角 Alpha 遮罩与 1px 琉璃暖金内边高光叠层。"""
    w, h = size
    scale = 4
    sw, sh, sr = w * scale, h * scale, radius * scale

    mask_hi = Image.new("L", (sw, sh), 0)
    mdraw = ImageDraw.Draw(mask_hi)
    mdraw.rounded_rectangle([0, 0, sw - 1, sh - 1], radius=sr, fill=255)
    mask = mask_hi.resize((w, h), Image.Resampling.LANCZOS)

    # 1px 渐变暖金描边（顶部亮暖金 #f4da98 → 底部柔暖金 #cfa355）
    rim_stroke_hi = Image.new("L", (sw, sh), 0)
    rdraw = ImageDraw.Draw(rim_stroke_hi)
    inset = scale // 2
    rdraw.rounded_rectangle(
        [inset, inset, sw - 1 - inset, sh - 1 - inset],
        radius=max(scale, sr - inset),
        outline=255,
        width=scale,
    )
    rim_alpha_shape = rim_stroke_hi.resize((w, h), Image.Resampling.LANCZOS)

    grad = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    g_px = grad.load()
    mask_px = rim_alpha_shape.load()
    assert g_px is not None and mask_px is not None
    denom = max(1, h - 1)
    for y in range(h):
        t = y / denom
        rr = _clamp_u8(244 + (207 - 244) * t)
        gg = _clamp_u8(218 + (163 - 218) * t)
        bb = _clamp_u8(152 + (85 - 152) * t)
        aa_scale = top_alpha + (bottom_alpha - top_alpha) * t
        for x in range(w):
            shape_a = mask_px[x, y]
            if shape_a > 0:
                g_px[x, y] = (rr, gg, bb, _clamp_u8(shape_a * (aa_scale / 255.0)))

    return mask, grad


class D9Stylizer:
    """缓存 LUT 与圆角蒙版的 D9 清透画风图像处理器。"""

    def __init__(self) -> None:
        self._luts: dict[str, list[int]] = {k: build_d9_rgb_lut(p) for k, p in STYLE_PROFILES.items()}
        self._frames: dict[str, tuple[Image.Image, Image.Image]] = {
            k: build_rounded_mask_and_rim(p.target_size, p.corner_radius, p.rim_top_alpha, p.rim_bottom_alpha)
            for k, p in STYLE_PROFILES.items()
        }

    def stylize(self, raw_img: Image.Image, category: str) -> Image.Image:
        profile = STYLE_PROFILES[category]
        img = raw_img.convert("RGBA")
        w, h = img.size

        # 1) 安全裁切：章节图精确提取左半边无字风景画幅；图标内缩剔除老页游脏边
        if profile.crop_mode == "chapter_left":
            # 原版 chapter_*_s 为 798x118（偶见 796x116），左侧 x:12..296, y:12..102 为纯粹场景缩略图
            x0 = 12 if w > 320 else 0
            y0 = 12 if h > 100 else 0
            x1 = min(296, w - 12) if w > 320 else w
            y1 = min(102, h - 12) if h > 100 else h
            if x1 > x0 + 32 and y1 > y0 + 24:
                img = img.crop((x0, y0, x1, y1))
        else:
            trim = max(1, round(min(w, h) * profile.trim_ratio))
            if w - 2 * trim >= 16 and h - 2 * trim >= 16:
                img = img.crop((trim, trim, w - trim, h - trim))

        # 2) 半透明脏边清理与深空基底合色（去除老版透明锯齿与黑泥溢色）
        r_ch, g_ch, b_ch, a_ch = img.split()
        alpha_extrema = a_ch.getextrema()
        if alpha_extrema[0] < 250:
            # 将半透明像素合入清透 D9 深空青蓝基底 #162238，消除锯齿毛边
            backdrop = Image.new("RGBA", img.size, (22, 34, 56, 255))
            rgb_img = Image.alpha_composite(backdrop, img).convert("RGB")
        else:
            rgb_img = Image.merge("RGB", (r_ch, g_ch, b_ch))

        # 3) 分辨率规范化与去锯齿超分
        tw, th = profile.target_size
        cw, ch = rgb_img.size
        if min(cw, ch) <= 40:
            # 32x32 超低分像素图先 2x 平滑过渡并轻度高斯消格，再放大至目标分辨率抑制锯齿
            rgb_img = rgb_img.resize((cw * 2, ch * 2), Image.Resampling.BICUBIC)
            rgb_img = rgb_img.filter(ImageFilter.GaussianBlur(radius=0.55))
        elif cw < tw or ch < th:
            # 56x56 / 96x96 或横幅图先做轻量平滑混合抑制块状压缩或像素阶梯
            soft = rgb_img.filter(ImageFilter.SMOOTH_MORE if category != "chapters" else ImageFilter.SMOOTH)
            rgb_img = Image.blend(rgb_img, soft, 0.26)
        rgb_img = rgb_img.resize((tw, th), Image.Resampling.LANCZOS)
        if profile.sharp_percent > 0:
            rgb_img = rgb_img.filter(ImageFilter.UnsharpMask(radius=1.0, percent=profile.sharp_percent, threshold=3))

        # 4) D9 清透冷暖色调与明度曲线映射
        rgb_img = rgb_img.point(self._luts[category])
        rgb_img = ImageEnhance.Color(rgb_img).enhance(profile.saturation)

        # 5) 4x 超采样抗锯齿圆角裁切 + 1px 琉璃暖金内描边
        out = rgb_img.convert("RGBA")
        mask, rim = self._frames[category]
        out = Image.alpha_composite(out, rim)
        out.putalpha(mask)
        return out


def parse_mp3_info(raw: bytes) -> Optional[dict[str, Any]]:
    """校验 MPEG Audio 帧头并解析实际比特率（kbps）、采样率与声道数。"""
    if len(raw) < 16:
        return None
    offset = 0
    if raw[:3] == b"ID3" and len(raw) >= 10:
        tag_size = ((raw[6] & 0x7F) << 21) | ((raw[7] & 0x7F) << 14) | ((raw[8] & 0x7F) << 7) | (raw[9] & 0x7F)
        offset = min(len(raw) - 4, 10 + tag_size)

    # 扫描首个合法 MP3 帧同步字
    limit = min(len(raw) - 4, offset + 4096)
    pos = offset
    while pos < limit:
        b0, b1, b2, b3 = raw[pos], raw[pos + 1], raw[pos + 2], raw[pos + 3]
        if b0 == 0xFF and (b1 & 0xE0) == 0xE0:
            version_id = (b1 >> 3) & 0x3
            layer_id = (b1 >> 1) & 0x3
            br_idx = (b2 >> 4) & 0xF
            sr_idx = (b2 >> 2) & 0x3
            if version_id != 1 and layer_id == 1 and 0 < br_idx < 15 and sr_idx < 3:
                bitrate = MPEG1_BITRATES[br_idx] if version_id == 3 else MPEG2_BITRATES[br_idx]
                sr = MPEG_SAMPLE_RATES[version_id][sr_idx]
                ch_mode = (b3 >> 6) & 0x3
                channels = 1 if ch_mode == 3 else 2
                duration_sec = round((len(raw) - offset) * 8 / (bitrate * 1000), 2) if bitrate > 0 else None
                return {
                    "codec": "mp3",
                    "bitrateKbps": bitrate,
                    "sampleRateHz": sr,
                    "channels": channels,
                    "durationSec": duration_sec,
                }
        pos += 1
    return None


def encode_mp3_128k(raw: bytes, samples_pcm: Optional[bytes] = None, sample_rate: int = 44100, channels: int = 2) -> tuple[bytes, dict[str, Any]]:
    """处理音频流：
    - 若本身已是合法 MP3 流且未强制重编码或系统无 ffmpeg，则保留原 MP3 流无损落盘（避免二次有损压缩）；
    - 若为 WAV/OGG/PCM 流，优先使用 ffmpeg 转码为 128kbps MP3，其次尝试 tools_audio/_vendor/lameenc。
    """
    mp3_meta = parse_mp3_info(raw)
    ffmpeg_bin = shutil.which("ffmpeg")

    if mp3_meta is not None:
        if ffmpeg_bin and mp3_meta["bitrateKbps"] > 128:
            # 仅当源比特率高于 128kbps 且有 ffmpeg 时降码节约体积；<=128kbps 保留原汁原味避免二次失真
            with tempfile.TemporaryDirectory() as tmp:
                src_p = Path(tmp) / "in.mp3"
                dst_p = Path(tmp) / "out.mp3"
                src_p.write_bytes(raw)
                subprocess.run(
                    [ffmpeg_bin, "-y", "-i", str(src_p), "-b:a", "128k", "-ar", "44100", str(dst_p)],
                    check=True,
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                )
                out_bytes = dst_p.read_bytes()
                out_meta = parse_mp3_info(out_bytes) or mp3_meta
                out_meta["transcoded"] = True
                out_meta["transcodeTool"] = "ffmpeg-128k"
                return out_bytes, out_meta

        mp3_meta["transcoded"] = False
        mp3_meta["transcodeNote"] = f"原版 AudioClip 内嵌原生 {mp3_meta['bitrateKbps']}kbps MP3 帧流，无损直出免二次压缩失真"
        return raw, mp3_meta

    # 非 MP3 容器（WAV / OGG / PCM）→ 强制转码 128kbps MP3
    if ffmpeg_bin:
        ext = ".ogg" if raw[:4] == b"OggS" else (".wav" if raw[:4] == b"RIFF" else ".bin")
        with tempfile.TemporaryDirectory() as tmp:
            src_p = Path(tmp) / f"in{ext}"
            dst_p = Path(tmp) / "out.mp3"
            src_p.write_bytes(raw)
            subprocess.run(
                [ffmpeg_bin, "-y", "-i", str(src_p), "-b:a", "128k", "-ar", "44100", str(dst_p)],
                check=True,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            out_bytes = dst_p.read_bytes()
            meta = parse_mp3_info(out_bytes) or {"codec": "mp3", "bitrateKbps": 128, "sampleRateHz": 44100, "channels": channels}
            meta["transcoded"] = True
            meta["transcodeTool"] = "ffmpeg-128k"
            return out_bytes, meta

    if samples_pcm:
        vendor_dir = cfg.PROJECT_ROOT / "tools_audio" / "_vendor"
        if vendor_dir.exists():
            sys.path.insert(0, str(vendor_dir))
            import lameenc  # type: ignore

            enc = lameenc.Encoder()
            enc.set_bit_rate(128)
            enc.set_in_sample_rate(sample_rate)
            enc.set_channels(channels)
            enc.set_quality(2)
            out_bytes = bytes(enc.encode(samples_pcm) + enc.flush())
            meta = parse_mp3_info(out_bytes) or {"codec": "mp3", "bitrateKbps": 128, "sampleRateHz": sample_rate, "channels": channels}
            meta["transcoded"] = True
            meta["transcodeTool"] = "lameenc-128k"
            return out_bytes, meta

    raise ValueError(f"无法识别或转码音频流（head={raw[:8].hex(' ')}，且缺少 ffmpeg）")


@dataclass
class P7Collector:
    out_dir: Path
    quality: int
    stylizer: D9Stylizer = field(default_factory=D9Stylizer)
    entries: list[dict[str, Any]] = field(default_factory=list)
    failures: list[dict[str, Any]] = field(default_factory=list)

    def add_image(
        self,
        raw_img: Image.Image,
        *,
        category: str,
        bundle: str,
        tex_name: str,
        out_rel: str,
        source: str,
    ) -> None:
        src_w, src_h = raw_img.size
        src_mode = raw_img.mode
        styled = self.stylizer.stylize(raw_img, category)
        out_path = self.out_dir / out_rel
        out_path.parent.mkdir(parents=True, exist_ok=True)
        styled.save(out_path, format="WEBP", quality=self.quality, method=6)
        raw_bytes = out_path.read_bytes()
        sha16 = hashlib.sha256(raw_bytes).hexdigest()[:16]
        self.entries.append(
            {
                "id": out_rel,
                "kind": "texture",
                "category": category,
                "bundle": bundle,
                "name": tex_name,
                "path": out_rel,
                "format": "webp",
                "width": styled.width,
                "height": styled.height,
                "sourceWidth": src_w,
                "sourceHeight": src_h,
                "sourceMode": src_mode,
                "bytes": len(raw_bytes),
                "sha256Prefix": sha16,
                "source": source,
            }
        )

    def add_audio(
        self,
        raw_audio: bytes,
        *,
        bundle: str,
        clip_name: str,
        out_rel: str,
        source: str,
        samples_pcm: Optional[bytes] = None,
        sample_rate: int = 44100,
        channels: int = 2,
    ) -> None:
        mp3_bytes, meta = encode_mp3_128k(raw_audio, samples_pcm=samples_pcm, sample_rate=sample_rate, channels=channels)
        out_path = self.out_dir / out_rel
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_bytes(mp3_bytes)
        sha16 = hashlib.sha256(mp3_bytes).hexdigest()[:16]
        self.entries.append(
            {
                "id": out_rel,
                "kind": "audio",
                "category": "audio",
                "bundle": bundle,
                "name": clip_name,
                "path": out_rel,
                "format": "mp3",
                "bytes": len(mp3_bytes),
                "sha256Prefix": sha16,
                "source": source,
                **meta,
            }
        )

    def fail(self, source: str, name: str, err: Exception) -> None:
        self.failures.append({"source": source, "name": name, "error": f"{type(err).__name__}: {err}"})


def _extract_first_texture(zf: zipfile.ZipFile, entry: str) -> tuple[str, Image.Image]:
    env = UnityPy.load(zf.read(entry))
    for obj in env.objects:
        if obj.type.name == "Texture2D":
            data = obj.read()
            img = data.image
            if img is None:
                raise ValueError("Texture2D.image 返回空")
            tex_name = str(getattr(data, "m_Name", None) or Path(entry).stem)
            return tex_name, img
    raise ValueError("Bundle 内未找到 Texture2D")


def _extract_first_audioclip(zf: zipfile.ZipFile, entry: str) -> tuple[str, bytes, Optional[bytes], int, int]:
    env = UnityPy.load(zf.read(entry))
    for obj in env.objects:
        if obj.type.name == "AudioClip":
            data = obj.read()
            clip_name = str(getattr(data, "m_Name", None) or Path(entry).stem)
            raw = bytes(data.m_AudioData)
            sr = int(getattr(data, "m_Frequency", 0) or 44100)
            ch = int(getattr(data, "m_Channels", 0) or 2)
            return clip_name, raw, None, sr, ch
    raise ValueError("Bundle 内未找到 AudioClip")


def build_seed_mappings(entries: list[dict[str, Any]]) -> dict[str, Any]:
    """结合 seed 配置表与 _decoded_tables.pkl 生成客户端静态映射参照。"""
    available_chapters = {e["bundle"] for e in entries if e["category"] == "chapters"}
    available_skills = {e["bundle"] for e in entries if e["category"] == "skills"}
    available_buildings = {e["bundle"] for e in entries if e["category"] == "buildings"}
    available_items = {e["bundle"] for e in entries if e["category"] == "items"}

    mappings: dict[str, Any] = {
        "available": {
            "chapters": sorted(available_chapters),
            "skillsCount": len(available_skills),
            "buildings": sorted(available_buildings, key=lambda s: int(s[8:]) if s[8:].isdigit() else 0),
            "itemsCount": len(available_items),
        }
    }

    if not PKL_PATH.exists() or not SEED_DIR.exists():
        return mappings

    try:
        with PKL_PATH.open("rb") as fh:
            pkl = pickle.load(fh)
    except Exception:  # noqa: BLE001
        return mappings

    # 1) 章节编号 (1..75) -> chapter_*_s
    name_to_model: dict[str, str] = {}
    for c in pkl.get("campaigns", []):
        nm = str(c.get("name") or "").strip()
        mn = str(c.get("model_name") or "").strip()
        if nm and mn and mn in available_chapters:
            name_to_model[nm] = mn

    stages_path = SEED_DIR / "stages.json"
    if stages_path.exists():
        stages = json.loads(stages_path.read_text(encoding="utf-8"))
        chap_names = {int(s["chapter"]): str(s["chapterName"]) for s in stages}
        chap_exact: dict[str, str] = {}
        for ch, cname in sorted(chap_names.items()):
            slug = name_to_model.get(cname)
            if not slug:
                for k, v in name_to_model.items():
                    if cname in k or k in cname:
                        slug = v
                        break
            if slug:
                chap_exact[str(ch)] = f"{slug}_s"
        mappings["chaptersExactByNumber"] = chap_exact

    # 2) seed skills -> skill<n>（来自 general_templates -> skills.icon // 2 精确匹配）
    gens_by_id = {g.get("id"): g for g in pkl.get("general_templates", []) if isinstance(g.get("id"), int)}
    raw_skills = {s.get("id"): s for s in pkl.get("skills", []) if isinstance(s.get("id"), int)}
    skills_path = SEED_DIR / "skills.json"
    if skills_path.exists():
        seed_skills = json.loads(skills_path.read_text(encoding="utf-8"))
        skill_exact: dict[str, str] = {}
        for sk in seed_skills:
            sid = str(sk["id"])
            m = re.match(r"^skill_gen_ult_(\d+)$", sid)
            if m:
                g = gens_by_id.get(int(m.group(1)))
                if g:
                    raw_sid = g.get("first_skill1") or g.get("skill1")
                    raw_sk = raw_skills.get(raw_sid) if isinstance(raw_sid, int) else None
                    ic = raw_sk.get("icon") if raw_sk else None
                    if isinstance(ic, int):
                        cand = f"skill{ic // 2}"
                        if cand in available_skills:
                            skill_exact[sid] = cand
        mappings["skillsExactFromOriginal"] = skill_exact

    return mappings


def run_extraction(apk_path: Path, out_dir: Path, quality: int) -> dict[str, Any]:
    if not apk_path.exists():
        raise FileNotFoundError(f"未找到原版 APK: {apk_path}")

    col = P7Collector(out_dir=out_dir, quality=quality)
    t0 = time.time()

    with zipfile.ZipFile(apk_path) as zf:
        all_names = zf.namelist()
        prefix_len = len(APK_ASSETS_PREFIX)

        chapter_entries: list[tuple[str, str]] = []
        skill_entries: list[tuple[str, int]] = []
        building_entries: list[tuple[str, int]] = []
        item_entries: list[tuple[str, int]] = []
        audio_entries: list[tuple[str, str]] = []

        for full in all_names:
            if not full.startswith(APK_ASSETS_PREFIX):
                continue
            rel = full[prefix_len:]
            if m := CHAPTER_S_RE.match(rel):
                chapter_entries.append((full, m.group(1)))
            elif m := SKILL_RE.match(rel):
                skill_entries.append((full, int(m.group(1))))
            elif m := BUILDING_NUMERIC_RE.match(rel):
                building_entries.append((full, int(m.group(1))))
            elif m := ITEM_RE.match(rel):
                item_entries.append((full, int(m.group(1))))
            elif rel in ("music/bgm_campaign.unity3d", "music/bgm_capital.unity3d"):
                audio_entries.append((full, Path(rel).stem))

        chapter_entries.sort(key=lambda x: x[1])
        skill_entries.sort(key=lambda x: x[1])
        building_entries.sort(key=lambda x: x[1])
        item_entries.sort(key=lambda x: x[1])
        audio_entries.sort(key=lambda x: x[1])

        # 1. 章节地图（63）
        for entry, slug in chapter_entries:
            try:
                tex_name, raw_img = _extract_first_texture(zf, entry)
                col.add_image(
                    raw_img,
                    category="chapters",
                    bundle=slug,
                    tex_name=tex_name,
                    out_rel=f"chapters/{slug}_s.webp",
                    source=f"apk:{entry}",
                )
            except Exception as ex:  # noqa: BLE001
                col.fail(f"apk:{entry}", slug, ex)

        # 2. 技能图标（121）
        for entry, num in skill_entries:
            bundle = f"skill{num}"
            try:
                tex_name, raw_img = _extract_first_texture(zf, entry)
                col.add_image(
                    raw_img,
                    category="skills",
                    bundle=bundle,
                    tex_name=tex_name,
                    out_rel=f"skills/{bundle}.webp",
                    source=f"apk:{entry}",
                )
            except Exception as ex:  # noqa: BLE001
                col.fail(f"apk:{entry}", bundle, ex)

        # 3. 建筑图标（61）
        for entry, num in building_entries:
            bundle = f"building{num}"
            try:
                tex_name, raw_img = _extract_first_texture(zf, entry)
                col.add_image(
                    raw_img,
                    category="buildings",
                    bundle=bundle,
                    tex_name=tex_name,
                    out_rel=f"buildings/{bundle}.webp",
                    source=f"apk:{entry}",
                )
            except Exception as ex:  # noqa: BLE001
                col.fail(f"apk:{entry}", bundle, ex)

        # 4. 道具图标（273）
        for entry, num in item_entries:
            bundle = f"item{num}"
            try:
                tex_name, raw_img = _extract_first_texture(zf, entry)
                col.add_image(
                    raw_img,
                    category="items",
                    bundle=bundle,
                    tex_name=tex_name,
                    out_rel=f"items/{bundle}.webp",
                    source=f"apk:{entry}",
                )
            except Exception as ex:  # noqa: BLE001
                col.fail(f"apk:{entry}", bundle, ex)

        # 5. 经典 BGM（2）
        for entry, stem in audio_entries:
            try:
                clip_name, raw_audio, samples_pcm, sr, ch = _extract_first_audioclip(zf, entry)
                col.add_audio(
                    raw_audio,
                    bundle=stem,
                    clip_name=clip_name,
                    out_rel=f"audio/{stem}.mp3",
                    source=f"apk:{entry}",
                    samples_pcm=samples_pcm,
                    sample_rate=sr,
                    channels=ch,
                )
            except Exception as ex:  # noqa: BLE001
                col.fail(f"apk:{entry}", stem, ex)

    elapsed = round(time.time() - t0, 2)
    entries_sorted = sorted(col.entries, key=lambda e: e["id"])

    by_category: dict[str, dict[str, int]] = {}
    for cat in ("chapters", "skills", "buildings", "items", "audio"):
        rows = [e for e in entries_sorted if e["category"] == cat]
        by_category[cat] = {"count": len(rows), "bytes": sum(e["bytes"] for e in rows)}

    manifest = {
        "schemaVersion": 1,
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "generator": "tools/extractor/extract_and_stylize_p7_assets.py",
        "base": "/assets/p7/",
        "artDirection": "ART_DIRECTION.md D9（清透二次元东方幻想风格化管线）",
        "styleProfile": {
            cat: {
                "targetSize": list(p.target_size),
                "cornerRadius": p.corner_radius,
                "shadowLift": p.shadow_lift,
                "gamma": p.gamma,
                "saturation": p.saturation,
                "cropMode": p.crop_mode,
                "webpQuality": quality,
            }
            for cat, p in STYLE_PROFILES.items()
        },
        "excludedNonBuildingBundles": ["building_drawing.unity3d", "building_material.unity3d"],
        "counts": {
            "chapters": by_category["chapters"]["count"],
            "skills": by_category["skills"]["count"],
            "buildings": by_category["buildings"]["count"],
            "items": by_category["items"]["count"],
            "audio": by_category["audio"]["count"],
            "total": len(entries_sorted),
            "bytes": sum(e["bytes"] for e in entries_sorted),
            "failures": len(col.failures),
        },
        "byCategory": by_category,
        "elapsedSec": elapsed,
        "mappings": build_seed_mappings(entries_sorted),
        "assets": entries_sorted,
        "failures": col.failures,
    }

    out_dir.mkdir(parents=True, exist_ok=True)
    manifest_path = out_dir / "p7-assets-manifest.json"
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return manifest


def main() -> int:
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")  # type: ignore[union-attr]
        except Exception:  # noqa: BLE001
            pass

    parser = argparse.ArgumentParser(description="Phase 7 WT-4 & WT-5 资产提取与 D9 清透画风统一后处理")
    parser.add_argument("--apk", type=Path, default=cfg.APK_PATH, help="原版 base.apk 路径")
    parser.add_argument("--out", type=Path, default=DEFAULT_P7_OUT_DIR, help="输出目录（默认 apps/client/public/assets/p7）")
    parser.add_argument("--quality", type=int, default=90, help="WebP 输出质量 1..100（默认 90）")
    args = parser.parse_args()

    if not 1 <= args.quality <= 100:
        print("[p7-assets] --quality 必须在 1..100 之间", file=sys.stderr)
        return 2

    manifest = run_extraction(args.apk, args.out, args.quality)
    counts = manifest["counts"]
    print(
        f"[p7-assets] done in {manifest['elapsedSec']}s: "
        f"chapters={counts['chapters']} skills={counts['skills']} buildings={counts['buildings']} "
        f"items={counts['items']} audio={counts['audio']} total={counts['total']} "
        f"bytes={counts['bytes']} failures={counts['failures']}"
    )
    for cat, st in manifest["byCategory"].items():
        print(f"  - {cat:10s}: count={st['count']:3d} bytes={st['bytes']}")
    if manifest["failures"]:
        print("[p7-assets] failures:", manifest["failures"][:10], file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
