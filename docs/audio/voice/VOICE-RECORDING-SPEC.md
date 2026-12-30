# 角色动作语音素材规范（78 将规划 · 首批 12 将 48 条已落地）

- **定位**：角色动作语音规范，本文件 + [`voice-script.json`](./voice-script.json) 是录制、命名、转码（`scripts/audio/convert-voice-wav-to-mp3.py`）、导入与绑定的唯一依据。
- **拍板依据**：`WAVE-6-PRODUCT-DECISIONS.md` D6（已拍板）：全量规划 **78 将（RED 5 + GOD 73）× 4 动作 = 312 条 cue**。
- **当前实盘（2026-12-30）**：阶段 7 `T7-E78` 已首批落地 **12 名核心武将 × 4 动作 = 48 条 MP3**（`apps/client/public/assets/audio/voice_v2/heroes/`），`apps/client/src/audio/voice-cues.json` 含 `48 cues / 48 bindings`，`node apps/client/scripts/validate-voice-manifest.mjs` 校验通过（`voice manifest valid: 48 cues, 48 bindings`）；其余 66 将（264 条 cue）待后续按本规范继续补录。

---

## 1. 覆盖范围与命名

| 项 | 规则 |
|---|---|
| 角色范围 | `data/tables/seed/heroes.json`（现 421 将，早期 448 将清洗而来）中核心 `RED / GOD` 武将：全量规划 **78 将**（含主角 `hero_main` 云策），首批已落地 12 将 |
| 动作类型 | `NORMAL_ATTACK`（普通攻击）、`ULTIMATE_SKILL`（终极技能）、`STUN_SKIP`（眩晕跳过回合）、`DEFEATED_BY_DOT`（持续伤害阵亡） |
| cue 总数 | 78 × 4 = **312** |
| `cueId` | `<heroId>.<actionKey>.<seq>`，如 `hero_caocao.normal_attack.1`；`actionKey` 为动作名小写（`normal_attack` / `ultimate_skill` / `stun_skip` / `defeated_by_dot`），`seq` 从 1 起 |
| `assetPath` | `audio/voice_v2/heroes/<heroId>_<actionKey>_<seq>.mp3`，相对 `apps/client/public/assets/`；例如 `hero_caocao_normal_attack_1.mp3` 的完整路径为 `apps/client/public/assets/audio/voice_v2/heroes/hero_caocao_normal_attack_1.mp3` |
| 路径硬约束 | 必须匹配 `^audio/voice_v2/[a-z0-9][a-z0-9/_-]*\.mp3$`，**全小写**，不含 `..`、反斜杠、空格、中文 |

`voice-script.json` 每个 `heroId` 的 `cues[]` 已带齐 `cueId / actionType / seq / line / durationSecMax / assetPath / recordStatus / performer / notes`，录音与后期直接按此表逐条勾对。

## 2. 台词脚本字段（`docs/audio/voice/voice-script.json`）

| 字段 | 说明 |
|---|---|
| `schemaVersion` / `lang` | `1` / `zh-CN` |
| `generatedFrom` | 来源 `data/tables/seed/heroes.json`（448 将中选 RED+GOD） |
| `cueNaming` | cueId 与 assetPath 的命名模板 |
| `stats` | `heroes: 78`、`cues: 312`、`byQuality: { RED: 5, GOD: 73 }`、`byAction: { 各 78 }`、`overrideHeroes`（11 个单独写台词的角色） |
| `voices[].heroId / name / title / quality / heroClass / faction` | 取自 `heroes.json` 原字段，不改写 |
| `voices[].voiceStyleHint` | 按 `heroClass` 给的选角声线建议（WARRIOR 低沉有力 / STRATEGIST 从容清朗 / SUPPORT 温和清亮 / ARCHER 利落干脆 / GUARDIAN 厚重沉稳） |
| `cues[].line` | 台词正文（2–14 字，可直接录） |
| `cues[].durationSecMax` | 成片时长上限（秒）：`NORMAL_ATTACK 1.6`、`ULTIMATE_SKILL 2.8`、`STUN_SKIP 1.4`、`DEFEATED_BY_DOT 2.0` |
| `cues[].recordStatus` | `pending` → `recorded` → `edited` → `normalized` → `imported`（录音师/后期逐条更新） |
| `cues[].performer` / `notes` | 配音演员 / 重录与剪辑备注（留空待填） |

> 11 个单独写台词的角色：`hero_main`（云策）、`hero_caocao`、`hero_zhouyu`、`hero_zhugeliang`、`hero_lvbu`、`hero_gen_212`（关圣帝君）、`hero_gen_247`（二郎真君）、`hero_gen_1220`（斗姆元君）、`hero_gen_2`（哪吒）、`hero_gen_37`（邓婵玉）、`hero_gen_60`（妲己）；其余按 `heroClass` 台词池确定性选取（同一角色同一动作固定一句）。

## 3. 录制技术规格

| 项 | 要求 |
|---|---|
| 源文件 | WAV，48 kHz / 24 bit / 单声道，干声（无伴奏、无音效、无混响） |
| 交付文件 | MP3（`format: 'mp3'` 是校验器硬要求），192 kbps 及以上、44.1 kHz 或 48 kHz、单声道；按 §1 命名落盘到 `apps/client/public/assets/audio/voice_v2/heroes/` |
| 响度 | 语音目标约 **-16 LUFS**（短促吼叫类 -14 ~ -18 LUFS 可接受）；真峰值 ≤ **-1 dBFS**，不得削波 |
| 时长 | 每条 ≤ 对应 `durationSecMax`；头留 80–120 ms、尾留 150–250 ms，静音段剪净 |
| 情绪参考 | `NORMAL_ATTACK`：短促、干脆、有爆发点；`ULTIMATE_SKILL`：最有记忆点的一句，气势拉满；`STUN_SKIP`：虚弱、被压制、气息不稳；`DEFEATED_BY_DOT`：中毒/力竭、不甘、尾音下沉 |
| 条数 | 每个 cue 一个文件；同一句可录多条 take，最终只保留一条进 `assetPath`，其余放 `notes` 备注，不进仓库 |

## 4. 导入与绑定流程（mp3 落地后执行，阶段 7）

1. 把成片 MP3 放到 `apps/client/public/assets/audio/voice_v2/heroes/<heroId>_<actionKey>_<seq>.mp3`。
2. 在 `apps/client/src/audio/voice-cues.json` 的 `cues[]` 追加：`{ "cueId": "<heroId>.<actionKey>.<seq>", "assetPath": "audio/voice_v2/heroes/<...>.mp3", "format": "mp3", "gainDb": -6 }`（`gainDb` 为相对微调，最终值以响度归一化结果为准，可省略）。
3. 在 `bindings[]` 追加：`{ "heroId": "<heroId>", "actionType": "<NORMAL_ATTACK|ULTIMATE_SKILL|STUN_SKIP|DEFEATED_BY_DOT>", "cueId": "<同上>", "delayMs": 0, "volumeScale": 1 }`；`skillId` 仅在 `ULTIMATE_SKILL` 需要区分具体技能时填写（可选）；`delayMs ≥ 0`，`volumeScale ∈ [0,1]`。
4. 运行校验：`node apps/client/scripts/validate-voice-manifest.mjs`，期望输出 `voice manifest valid: 312 cues, 312 bindings`。
5. 战斗回放接入（已有机制，无需新写）：`voiceCuesForHeroAction(action, templateId)` 按「`binding.heroId === templateId` 或 `'*'`、`actionType` 相同、无 `skillId` 或等于 `action.skillId`、且 `resolveVoiceCueAsset(cueId)` 非空」筛出语音，交给 `AudioManager.playVoice` / `playVoicePlan` 播放。

## 5. 校验器硬规则（`apps/client/scripts/validate-voice-manifest.mjs` 实测）

- `schemaVersion === 1`；`cues`、`bindings` 均为数组。
- 每条 cue：`cueId` 非空且不重复；`assetPath` 匹配 `^audio/voice_v2/[a-z0-9][a-z0-9/_-]*\.mp3$`、不重复、不越界，且**文件必须真实存在、是常规文件、大小 > 0**；`format === 'mp3'`；`gainDb` 若给必须为有限数。
- 每条 binding：`heroId` 非空；`actionType ∈ {NORMAL_ATTACK, ULTIMATE_SKILL, STUN_SKIP, DEFEATED_BY_DOT}`；`cueId` 必须在 `cues` 中已登记；`skillId` 若给必须非空字符串；`delayMs` 若给必须 ≥ 0；`volumeScale` 若给必须在 `[0,1]`。
- **因此**：不要在 mp3 落地前先把未录制的 cue 写进 `voice-cues.json`（校验会因「资源不存在」失败）；新增录制请使用 `scripts/audio/convert-voice-wav-to-mp3.py` 转码并增量写入，再跑 `pnpm --filter @js/client run assets:validate-voice`。

## 6. 播放通道现状（`apps/client/src/audio/cues.ts` 实测）

- `VOICE_BUS_RESERVATION = { bus: 'voice', channel: 'battle', maxConcurrent: 2 }`：语音独立总线，战斗中最多 2 条并发。
- `VOICE_ASSET_PREFIX = 'audio/voice_v2/'`；`isSafeVoiceAssetPath` 与校验器同正则。
- 类型：`VoiceLineCue { cueId, delayMs?, volumeScale? }`、`VoiceCueAsset { cueId, assetPath, format: 'mp3', gainDb? }`、`VoiceCueBinding { heroId, actionType, skillId?, cueId, delayMs?, volumeScale? }`、`VoiceCueCatalog { schemaVersion, cues, bindings }`。
- 注释明示「当前原版 APK 不含语音文件，生产注册表为空；音频通道与缺失容错已就绪」——即素材落地前播放链路不会报错。

## 7. 阶段 7 素材验收清单

- [x] 首批 12 名核心武将 48 个 MP3 存在且非空，`node apps/client/scripts/validate-voice-manifest.mjs` 输出 `voice manifest valid: 48 cues, 48 bindings`。
- [ ] 全量 312 个 MP3（78 将 × 4 动作）补齐落地且 `validate-voice-manifest.mjs` 输出 `voice manifest valid: 312 cues, 312 bindings`。
- [ ] 每条成片时长 ≤ `durationSecMax`，响度约 -16 LUFS、真峰值 ≤ -1 dBFS。
- [ ] 每类动作抽查 ≥ 3 条试听通过；11 个 override 角色逐条人工确认。
- [ ] 战斗回放实测：普攻 / 大招 / 眩晕跳过 / 毒发阵亡各触发对应语音，并发不超过 2 条，无控制台报错。
- [ ] 录音台账（`performer`、`notes`、`recordStatus`）回填 `voice-script.json` 或另存 `docs/audio/voice/recording-log.md`。

## 8. 复核命令

```powershell
$py = 'E:\google\workspace\js\.venv\Scripts\python.exe'
# 1) 脚本统计
& $py -c "import json;d=json.load(open(r'docs\audio\voice\voice-script.json',encoding='utf-8'));print(d['stats'])"
# 2) cueId / assetPath 唯一性与正则
& $py -c "import json,re;d=json.load(open(r'docs\audio\voice\voice-script.json',encoding='utf-8'));cs=[c for v in d['voices'] for c in v['cues']];p=re.compile(r'^audio/voice_v2/[a-z0-9][a-z0-9/_-]*\.mp3$');print(len(cs),len({c['cueId'] for c in cs}),len({c['assetPath'] for c in cs}),all(p.match(c['assetPath']) for c in cs),all(c['line'].strip() for c in cs))"
# 3) 校验已落盘的 voice-cues.json 与 MP3 资产
node apps/client/scripts/validate-voice-manifest.mjs
```
