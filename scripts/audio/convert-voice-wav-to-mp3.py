#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
阶段 7 · 78 核心武将 VO 转码与清单生成脚本（Python 3.13 实测通过，零第三方音频处理库依赖除 lameenc）。

用法（在 js-next 仓库根目录或任意目录执行）：
  python scripts/audio/convert-voice-wav-to-mp3.py --wav-dir "C:/Users/.../AppData/Local/Temp/phase7_voice_wav"

输入约定：
  --wav-dir 目录下必须存在全部 48 个 <cueId>.wav 文件（由 text_to_audio_plus 生成，文件名严格等于 cueId + '.wav'）。
  缺任何一条立即报错退出，绝不生成静音占位文件冒充语音。

输出：
  1. MP3 写入 apps/client/public/assets/audio/voice_v2/<...>.mp3（44100Hz、单声道、128kbps CBR）；
  2. 自动生成并覆盖 apps/client/src/audio/voice-cues.json（48 cues + 48 bindings，字段严格符合 cues.ts 与 validate-voice-manifest.mjs）。
"""
import argparse
import json
import math
import os
import struct
import sys
from pathlib import Path

SCRIPT_PATH = Path(__file__).resolve()
CLIENT_ROOT = SCRIPT_PATH.parents[2] / 'apps' / 'client'
DEFAULT_OUT_MP3_DIR = CLIENT_ROOT / 'public' / 'assets' / 'audio' / 'voice_v2'
DEFAULT_MANIFEST_PATH = CLIENT_ROOT / 'src' / 'audio' / 'voice-cues.json'

# lameenc 搜索路径：优先环境变量 LAMEENC_VENDOR_DIR，其次工作区 tools_audio/_vendor，再其次脚本上溯同级 tools_audio/_vendor
def load_lameenc():
    candidates = []
    env_dir = os.environ.get('LAMEENC_VENDOR_DIR')
    if env_dir:
        candidates.append(Path(env_dir))
    # E:/google/workspace/js/js-next/scripts/audio/ -> 上溯 4 级为 E:/google/workspace（再上一层 js 目录）
    # 直接用常见绝对路径候选保底（用户机器固定工作区在 E:\google\workspace\js）：
    candidates.append(Path(r'E:\google\workspace\js\tools_audio\_vendor'))
    for anc in SCRIPT_PATH.parents:
        candidates.append(anc / 'tools_audio' / '_vendor')
        candidates.append(anc / 'js' / 'tools_audio' / '_vendor')
    for d in candidates:
        if d and d.is_dir() and str(d) not in sys.path:
            sys.path.insert(0, str(d))
    try:
        import lameenc  # type: ignore
        return lameenc
    except Exception as exc:
        raise SystemExit(
            f'无法加载 lameenc（已尝试路径：{[str(c) for c in candidates]}）。'
            '请确认本机存在 tools_audio/_vendor/lameenc.cp313-win_amd64.pyd，'
            '或设置环境变量 LAMEENC_VENDOR_DIR 指向其所在目录。原始错误：' + repr(exc)
        )


# 12 名武将 × 4 场景 = 48 条台词（heroTemplateId 与 ultSkillId 均已核对 heroes.json 与 skills.json）
HERO_VO_LINES = [
    # 云策 hero_main
    dict(heroId='hero_main', heroName='云策', kind='normal', actionType='NORMAL_ATTACK', skillId=None, text='剑来，破敌！', voice='少年英武男声，清亮坚定，短促有力喊出'),
    dict(heroId='hero_main', heroName='云策', kind='ult', actionType='ULTIMATE_SKILL', skillId='skill_main_ult', text='天命所归，万剑归宗！', voice='少年英武男声，高亢激昂，气势磅礴地呐喊'),
    dict(heroId='hero_main', heroName='云策', kind='stun', actionType='STUN_SKIP', skillId=None, text='糟了，被封住了！', voice='少年英武男声，惊愕急切，低声短促'),
    dict(heroId='hero_main', heroName='云策', kind='defeat', actionType='DEFEATED_BY_DOT', skillId=None, text='是我，大意了吗。', voice='少年英武男声，虚弱不甘，气息渐弱地低语'),
    # 关羽 hero_gen_67（ult: skill_gen_ult_67 长驱直入）
    dict(heroId='hero_gen_67', heroName='关羽', kind='normal', actionType='NORMAL_ATTACK', skillId=None, text='关某在此，谁敢上前！', voice='中年低沉威严男声，浑厚沉稳，威压十足'),
    dict(heroId='hero_gen_67', heroName='关羽', kind='ult', actionType='ULTIMATE_SKILL', skillId='skill_gen_ult_67', text='青龙偃月，长驱直入！', voice='中年低沉威严男声，震喝怒吼，威风凛凛'),
    dict(heroId='hero_gen_67', heroName='关羽', kind='stun', actionType='STUN_SKIP', skillId=None, text='哼，竟使阴招。', voice='中年低沉威严男声，愠怒冷哼，压抑不悦'),
    dict(heroId='hero_gen_67', heroName='关羽', kind='defeat', actionType='DEFEATED_BY_DOT', skillId=None, text='兄弟情义，来世再续。', voice='中年低沉威严男声，悲壮沧桑，缓慢低沉'),
    # 赵云 hero_gen_69
    dict(heroId='hero_gen_69', heroName='赵云', kind='normal', actionType='NORMAL_ATTACK', skillId=None, text='枪出如龙！', voice='青年英武男声，清越锐利，迅捷利落'),
    dict(heroId='hero_gen_69', heroName='赵云', kind='ult', actionType='ULTIMATE_SKILL', skillId='skill_gen_ult_69', text='龙胆亮银，一往无前！', voice='青年英武男声，热血高燃，坚定呐喊'),
    dict(heroId='hero_gen_69', heroName='赵云', kind='stun', actionType='STUN_SKIP', skillId=None, text='手脚不听使唤了！', voice='青年英武男声，急迫惊讶，克制沉稳'),
    dict(heroId='hero_gen_69', heroName='赵云', kind='defeat', actionType='DEFEATED_BY_DOT', skillId=None, text='吾主，保重。', voice='青年英武男声，气息微弱，忠贞不舍地轻叹'),
    # 张飞 hero_gen_68
    dict(heroId='hero_gen_68', heroName='张飞', kind='normal', actionType='NORMAL_ATTACK', skillId=None, text='燕人张翼德在此！', voice='粗犷豪放男声，嗓门洪亮如雷，大大咧咧'),
    dict(heroId='hero_gen_68', heroName='张飞', kind='ult', actionType='ULTIMATE_SKILL', skillId='skill_gen_ult_68', text='蛇矛裂地，随我破阵！', voice='粗犷豪放男声，震天怒吼，狂暴热血'),
    dict(heroId='hero_gen_68', heroName='张飞', kind='stun', actionType='STUN_SKIP', skillId=None, text='头好晕，怎么回事！', voice='粗犷豪放男声，迷糊烦躁，大声嚷嚷'),
    dict(heroId='hero_gen_68', heroName='张飞', kind='defeat', actionType='DEFEATED_BY_DOT', skillId=None, text='俺不服，俺不服啊！', voice='粗犷豪放男声，不甘咆哮后虚弱收尾'),
    # 诸葛亮 hero_gen_101（ult: skill_gen_ult_101 五行封禁）
    dict(heroId='hero_gen_101', heroName='诸葛亮', kind='normal', actionType='NORMAL_ATTACK', skillId=None, text='奇门遁甲，去。', voice='儒雅沉稳男中音，从容淡定，胸有成竹'),
    dict(heroId='hero_gen_101', heroName='诸葛亮', kind='ult', actionType='ULTIMATE_SKILL', skillId='skill_gen_ult_101', text='五行逆转，封禁乾坤！', voice='儒雅沉稳男中音，不怒自威，清冷肃穆地吟诵'),
    dict(heroId='hero_gen_101', heroName='诸葛亮', kind='stun', actionType='STUN_SKIP', skillId=None, text='且容亮调息片刻。', voice='儒雅沉稳男中音，略显惊讶但仍保持风度，语速放缓'),
    dict(heroId='hero_gen_101', heroName='诸葛亮', kind='defeat', actionType='DEFEATED_BY_DOT', skillId=None, text='鞠躬尽瘁，死而后已。', voice='儒雅沉稳男中音，苍凉释然，缓慢低叹'),
    # 刘备 hero_gen_115
    dict(heroId='hero_gen_115', heroName='刘备', kind='normal', actionType='NORMAL_ATTACK', skillId=None, text='双股剑，诛邪！', voice='成熟温润男声，仁厚坚定，稳健有力'),
    dict(heroId='hero_gen_115', heroName='刘备', kind='ult', actionType='ULTIMATE_SKILL', skillId='skill_gen_ult_115', text='仁义之师，天下归心！', voice='成熟温润男声，激昂慷慨，王者号召之声'),
    dict(heroId='hero_gen_115', heroName='刘备', kind='stun', actionType='STUN_SKIP', skillId=None, text='诸位当心，敌军有诈！', voice='成熟温润男声，关切急切，大声提醒'),
    dict(heroId='hero_gen_115', heroName='刘备', kind='defeat', actionType='DEFEATED_BY_DOT', skillId=None, text='汉室基业，托付于卿。', voice='成熟温润男声，悲怆沉重，气息微弱'),
    # 曹操 hero_gen_102
    dict(heroId='hero_gen_102', heroName='曹操', kind='normal', actionType='NORMAL_ATTACK', skillId=None, text='挡我者，死！', voice='成熟霸气男低音，深沉果决，冷酷威严'),
    dict(heroId='hero_gen_102', heroName='曹操', kind='ult', actionType='ULTIMATE_SKILL', skillId='skill_gen_ult_102', text='天下枭雄，唯我独尊！', voice='成熟霸气男低音，狂傲大笑后爆喝，睥睨天下'),
    dict(heroId='hero_gen_102', heroName='曹操', kind='stun', actionType='STUN_SKIP', skillId=None, text='区区小技，也想困住我？', voice='成熟霸气男低音，不屑冷笑，傲然讥讽'),
    dict(heroId='hero_gen_102', heroName='曹操', kind='defeat', actionType='DEFEATED_BY_DOT', skillId=None, text='大业未竟，心有不甘。', voice='成熟霸气男低音，压抑不甘，低沉喘息'),
    # 吕布 hero_gen_86
    dict(heroId='hero_gen_86', heroName='吕布', kind='normal', actionType='NORMAL_ATTACK', skillId=None, text='鼠辈，受死！', voice='狂野傲慢男声，狂放不羁，狠厉凌厉'),
    dict(heroId='hero_gen_86', heroName='吕布', kind='ult', actionType='ULTIMATE_SKILL', skillId='skill_gen_ult_86', text='赤兔踏云，画戟灭世！', voice='狂野傲慢男声，仰天狂吼，天下无双的气势'),
    dict(heroId='hero_gen_86', heroName='吕布', kind='stun', actionType='STUN_SKIP', skillId=None, text='竟能困住本将军？！', voice='狂野傲慢男声，错愕暴怒，咬牙切齿'),
    dict(heroId='hero_gen_86', heroName='吕布', kind='defeat', actionType='DEFEATED_BY_DOT', skillId=None, text='我怎会败在这里。', voice='狂野傲慢男声，震惊不甘，声音逐渐嘶哑微弱'),
    # 周瑜 hero_gen_77
    dict(heroId='hero_gen_77', heroName='周瑜', kind='normal', actionType='NORMAL_ATTACK', skillId=None, text='琴音为刃，着！', voice='清俊优雅男声，从容自信，温润中带锋芒'),
    dict(heroId='hero_gen_77', heroName='周瑜', kind='ult', actionType='ULTIMATE_SKILL', skillId='skill_gen_ult_77', text='赤壁烈火，焚尽八荒！', voice='清俊优雅男声，意气风发，凌厉高昂地号令'),
    dict(heroId='hero_gen_77', heroName='周瑜', kind='stun', actionType='STUN_SKIP', skillId=None, text='弦音骤断，可恶！', voice='清俊优雅男声，意外受挫，轻咬牙关'),
    dict(heroId='hero_gen_77', heroName='周瑜', kind='defeat', actionType='DEFEATED_BY_DOT', skillId=None, text='既生瑜，何生亮。', voice='清俊优雅男声，苦涩无奈，长叹一声气息渐弱'),
    # 貂蝉 hero_gen_99
    dict(heroId='hero_gen_99', heroName='貂蝉', kind='normal', actionType='NORMAL_ATTACK', skillId=None, text='妾身献丑了。', voice='柔美灵动女声，婉转轻柔，妩媚带俏'),
    dict(heroId='hero_gen_99', heroName='貂蝉', kind='ult', actionType='ULTIMATE_SKILL', skillId='skill_gen_ult_99', text='闭月羞花，倾世之舞！', voice='柔美灵动女声，清亮婉转，如泣如诉地吟唱'),
    dict(heroId='hero_gen_99', heroName='貂蝉', kind='stun', actionType='STUN_SKIP', skillId=None, text='哎呀，动不了了。', voice='柔美灵动女声，娇嗔惊讶，轻声细语'),
    dict(heroId='hero_gen_99', heroName='貂蝉', kind='defeat', actionType='DEFEATED_BY_DOT', skillId=None, text='乱世浮生，终得解脱。', voice='柔美灵动女声，凄美轻柔，气息悠悠散去'),
    # 华佗 hero_gen_91
    dict(heroId='hero_gen_91', heroName='华佗', kind='normal', actionType='NORMAL_ATTACK', skillId=None, text='青囊济世，去病！', voice='慈祥老者男声，温和宽厚，气息饱满'),
    dict(heroId='hero_gen_91', heroName='华佗', kind='ult', actionType='ULTIMATE_SKILL', skillId='skill_gen_ult_91', text='五禽戏动，妙手回春！', voice='慈祥老者男声，铿锵有力，浩然正气'),
    dict(heroId='hero_gen_91', heroName='华佗', kind='stun', actionType='STUN_SKIP', skillId=None, text='老夫竟也中招了。', voice='慈祥老者男声，意外自嘲，呵呵苦笑'),
    dict(heroId='hero_gen_91', heroName='华佗', kind='defeat', actionType='DEFEATED_BY_DOT', skillId=None, text='医者，难自医啊。', voice='慈祥老者男声，沧桑感叹，缓缓低叹'),
    # 明月仙子 hero_gen_211
    dict(heroId='hero_gen_211', heroName='明月仙子', kind='normal', actionType='NORMAL_ATTACK', skillId=None, text='月华如练，涤荡尘心。', voice='清冷空灵女声，仙气缥缈，宁静悠远'),
    dict(heroId='hero_gen_211', heroName='明月仙子', kind='ult', actionType='ULTIMATE_SKILL', skillId='skill_gen_ult_211', text='九天揽月，仙辉普照！', voice='清冷空灵女声，空灵圣洁，恢宏而澄澈地吟唱'),
    dict(heroId='hero_gen_211', heroName='明月仙子', kind='stun', actionType='STUN_SKIP', skillId=None, text='月华凝滞，不可大意。', voice='清冷空灵女声，微蹙轻语，冷静提醒'),
    dict(heroId='hero_gen_211', heroName='明月仙子', kind='defeat', actionType='DEFEATED_BY_DOT', skillId=None, text='明月终将再升起。', voice='清冷空灵女声，缥缈释然，如月光散去般轻柔'),
]


def decode_wav_to_mono_pcm16(path: Path, target_rate: int = 44100) -> bytes:
    """纯标准库解析 RIFF WAV（支持 PCM format=1 的 8/16/24/32bit 与 IEEE float format=3 的 32bit），
    多声道混为单声道并线性插值重采样到 target_rate，返回 16-bit 小端 PCM 字节。不使用 audioop（Python 3.13 已移除）。"""
    raw = path.read_bytes()
    if len(raw) < 12 or raw[0:4] != b'RIFF' or raw[8:12] != b'WAVE':
        raise ValueError(f'{path.name} 不是合法 RIFF/WAVE 文件')
    pos = 12
    audio_format = None
    channels = None
    sample_rate = None
    bits_per_sample = None
    data_chunk = None
    while pos + 8 <= len(raw):
        cid = raw[pos:pos + 4]
        csize = struct.unpack('<I', raw[pos + 4:pos + 8])[0]
        body_start = pos + 8
        body_end = min(len(raw), body_start + csize)
        body = raw[body_start:body_end]
        if cid == b'fmt ' and len(body) >= 16:
            audio_format, channels, sample_rate, _byte_rate, _block_align, bits_per_sample = struct.unpack('<HHIIHH', body[:16])
            # WAVE_FORMAT_EXTENSIBLE (0xFFFE)：子格式 GUID 前 2 字节即真实格式（1=PCM, 3=float）
            if audio_format == 0xFFFE and len(body) >= 26:
                audio_format = struct.unpack('<H', body[24:26])[0]
        elif cid == b'data':
            data_chunk = body
        pos = body_start + csize + (csize % 2)  # RIFF chunk 偶字节对齐

    if audio_format not in (1, 3):
        raise ValueError(f'{path.name} 不支持的音频编码格式 {audio_format}（支持整数 PCM 与 32bit float）')
    if not channels or channels < 1 or not sample_rate or sample_rate < 8000:
        raise ValueError(f'{path.name} fmt 参数异常: channels={channels}, sample_rate={sample_rate}')
    if data_chunk is None or len(data_chunk) == 0:
        raise ValueError(f'{path.name} 音频 data 块为空（TTS 生成失败或文件损坏）')

    bps = bits_per_sample // 8
    if bps not in (1, 2, 3, 4):
        raise ValueError(f'{path.name} 不支持的采样位深 {bits_per_sample} bit')

    # 解码为每帧浮点标量（范围约 -1.0 ~ 1.0）
    frame_size = bps * channels
    total_frames = len(data_chunk) // frame_size
    if total_frames <= 0:
        raise ValueError(f'{path.name} 帧数为 0')
    floats = []
    mv = memoryview(data_chunk)
    for i in range(total_frames):
        base = i * frame_size
        acc = 0.0
        for ch in range(channels):
            off = base + ch * bps
            if audio_format == 3:
                val = struct.unpack('<f', bytes(mv[off:off + 4]))[0]
            elif bits_per_sample == 16:
                val = struct.unpack('<h', bytes(mv[off:off + 2]))[0] / 32768.0
            elif bits_per_sample == 24:
                b0, b1, b2 = mv[off], mv[off + 1], mv[off + 2]
                ival = b0 | (b1 << 8) | (b2 << 16)
                if ival & 0x800000:
                    ival -= 0x1000000
                val = ival / 8388608.0
            elif bits_per_sample == 32:
                val = struct.unpack('<i', bytes(mv[off:off + 4]))[0] / 2147483648.0
            else:  # 8-bit unsigned PCM
                val = (mv[off] - 128) / 128.0
            acc += val
        floats.append(acc / channels)

    # 线性重采样到 target_rate
    if sample_rate != target_rate:
        out_len = max(1, int(round(len(floats) * target_rate / sample_rate)))
        resampled = []
        ratio = sample_rate / float(target_rate)
        for j in range(out_len):
            src_pos = j * ratio
            idx = int(src_pos)
            frac = src_pos - idx
            s0 = floats[idx] if idx < len(floats) else 0.0
            s1 = floats[idx + 1] if (idx + 1) < len(floats) else s0
            resampled.append(s0 + (s1 - s0) * frac)
        floats = resampled

    pcm_bytes = bytearray()
    for v in floats:
        clipped = max(-1.0, min(1.0, v))
        pcm_bytes += struct.pack('<h', int(round(clipped * 32767.0)))
    return bytes(pcm_bytes)


def encode_mp3(lameenc, pcm: bytes, sample_rate: int = 44100, bitrate: int = 128) -> bytes:
    enc = lameenc.Encoder()
    enc.set_bit_rate(bitrate)
    enc.set_in_sample_rate(sample_rate)
    enc.set_channels(1)
    enc.set_quality(2)
    out = enc.encode(pcm) + enc.flush()
    if len(out) < 100 or not (out[0] == 0xFF or out[:3] == b'ID3'):
        raise ValueError('lameenc 编码结果异常或为空（文件头非 MP3 同步字）')
    return out


def main():
    ap = argparse.ArgumentParser(description='阶段7 78 武将 VO 批量转码 MP3 并生成 voice-cues.json')
    ap.add_argument('--wav-dir', required=True, help='存放 48 个 <cueId>.wav 源文件的临时目录')
    args = ap.parse_args()

    wav_dir = Path(args.wav_dir).resolve()
    lameenc = load_lameenc()
    DEFAULT_OUT_MP3_DIR.mkdir(parents=True, exist_ok=True)
    DEFAULT_MANIFEST_PATH.parent.mkdir(parents=True, exist_ok=True)

    # 先全部检查源 WAV 是否存在再开始写任何输出，杜绝半成品清单
    missing = []
    for item in HERO_VO_LINES:
        cue_id = f"vo_{item['heroId']}_{item['kind']}"
        p = wav_dir / f'{cue_id}.wav'
        if not p.is_file() or p.stat().st_size < 1000:
            missing.append(str(p))
    if missing:
        raise SystemExit('缺少以下 TTS WAV 源文件（请先调用 text_to_audio_plus 生成全部 48 条再运行本脚本）：\n  ' + '\n  '.join(missing))

    cues = []
    bindings = []
    for item in HERO_VO_LINES:
        hero_id = item['heroId']
        kind = item['kind']
        cue_id = f'vo_{hero_id}_{kind}'
        rel_asset = f'audio/voice_v2/{hero_id}_{kind}.mp3'
        pcm = decode_wav_to_mono_pcm16(wav_dir / f'{cue_id}.wav', 44100)
        mp3_bytes = encode_mp3(lameenc, pcm)
        (DEFAULT_OUT_MP3_DIR / f'{hero_id}_{kind}.mp3').write_bytes(mp3_bytes)
        cues.append({'cueId': cue_id, 'assetPath': rel_asset, 'format': 'mp3'})

        binding = {
            'heroId': hero_id,
            'actionType': item['actionType'],
            'cueId': cue_id,
            'volumeScale': 0.95 if kind == 'normal' else 1.0,
        }
        if item['skillId'] is not None:
            binding['skillId'] = item['skillId']
        if kind == 'ult':
            binding['delayMs'] = 80
        bindings.append(binding)

    manifest = {'schemaVersion': 1, 'cues': cues, 'bindings': bindings}
    DEFAULT_MANIFEST_PATH.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(f'OK: 已生成 {len(cues)} 个 MP3 与 {len(bindings)} 条 bindings -> {DEFAULT_MANIFEST_PATH}')


if __name__ == '__main__':
    main()

