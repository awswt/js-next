# SFX 音效包（sfx_v2）· 程序化合成与扩充说明

> **2026-12-26 状态更新**：本基础包最初包含 38 条程序化事件音效；自 P9.7 WP19（`7c641df`）起，`apps/client/public/assets/audio/sfx_v2/` 已扩充至 **126 条**（补齐原版 88 条战斗/技能音效资源，后续将在 `FULL-GAMEPLAY-PARITY-DIFF-REPORT-20261225.md` 第 79 章 Wave R3 中统一接入 `cues.ts` 路由播放）。下文 §1–§4 保留最初 38 条程序化合成基线的声学配方与确定性复验说明。

> 方案：**甲方案「玉磬开声、金铁落拍、丝弦收尾」**——璃月民乐室内乐质感。
> 全部音色由本地 Python + numpy/scipy 程序化合成（RNG 固定种子、可复现），MP3 编码用只读共用的 `tools_audio/_vendor` 中的 `lameenc 1.9.0`，未安装任何额外包，未联网。

## 1. 产物

- 输出目录：`E:\google\workspace\js\js-next\apps\client\public\assets\audio\sfx_v2\`
  - 38 个 `*.mp3`（44.1 kHz / 单声道 / 16-bit PCM 输入 → MPEG-1 Layer III、128 kbps CBR、quality=2）
  - `manifest.json`（`version:1`，`generatedBy:"procedural-synth"`）
- 38 个事件键与任务清单一一对应；`battle.victory` / `battle.defeat` 不在本包生成，由 BGM Agent 的 stinger 承担，manifest 的 `external` 字段指向 `bgm_v2/stinger_victory.mp3` / `bgm_v2/stinger_defeat.mp3`。
- `ui.reward` 不单独出文件：manifest 中 `battle.reward` 带 `aliases:["ui.reward"]`，顶层 `aliases:{"ui.reward":"battle.reward"}`，另有 `legacyAliases` 记录旧键 → 新键。

## 2. 一键重跑与复验

```powershell
$py = 'E:\google\workspace\js\tools_3d\.venv3d\Scripts\python.exe'
$env:PYTHONUTF8 = '1'
# 全量生成：合成 38 条 → 编码 MP3 → 自检 → 写 manifest.json（约 2~3 秒）
& $py 'E:\google\workspace\js\tools_audio\sfx\synth_sfx.py' --all
# 独立复验（含重新合成→重编码比 sha256 的确定性复算）
& $py 'E:\google\workspace\js\tools_audio\sfx\verify_output.py'
```

`synth_sfx.py` 其它参数：`--list`（列出事件键）、`--probe`（只打印指标不写文件）、`--only key1,key2`（单个/部分重做，写 MP3 但不更新 manifest）、`--out DIR`（写到其它目录，便于隔离试验）。
`verify_output.py` 参数：`--out DIR`、`--no-rehash`（跳过确定性复算，只做静态校验）。

确定性：噪声源为 `numpy.random.default_rng`，每条事件由「基础种子 + 事件序号」派生独立种子（manifest 每条含 `seed`）；写 manifest 前用固定规则排序。实测连续两次 `--all` 的 39 个文件 SHA256 完全一致；`verify_output.py` 重新合成并重编码 38/38 条与落盘文件 sha256 一致。

## 3. 目录结构

| 文件 | 作用 |
| --- | --- |
| `synthlib.py` | 可复用合成库：基础工具（`n_of` `db_to_lin` `lin_to_db` `peak_normalize` `rms` `rms_normalize` `fade_edges` `add` `glue_saturate`）、包络（`env_exp` `env_bell` `env_swell`）、滤波与噪声（`colored_noise` `bp` `lp` `hp` `svf_bp_sweep` `swept_noise` `wind_sweep` `exp_curve` `arch_curve`）、空间（`room_ir` `add_room`）、乐器与拟音（见 §4） |
| `events.py` | 事件表 `SPECS`（key、文件名、时长目标、档位、priority、种子、预算、配方文案、层名）与 38 个 `ev_*` 配方函数、`find_spec()`、`event_keys()` |
| `synth_sfx.py` | 命令行入口：合成 → 软限幅/胶水饱和 → 归一 → 淡入淡出 → PCM 自检 → lameenc 编码 → 逐帧解析 MP3 → 写 manifest |
| `verify_output.py` | 从磁盘产物独立复验（不依赖 `synth_sfx` 的结论）：manifest 结构/schema、38 键齐全无重复无多余文件、bytes/sha256、逐帧 MPEG 头、预算、三档峰值、静音/削波/NaN/首尾样本/尾 2 ms、priority 一致性、−3 dBFS 档相对 `battle.hit` 的 RMS 余量、确定性复算 |

## 4. 声学设计（甲方案）

### 4.1 乐器/材质合成法（`synthlib.py`）

| 函数 | 建模方法 | 用在 |
| --- | --- | --- |
| `jade_chime` | 玉磬：近正弦基音 + 少量非谐泛音（比例偏冷、衰减更快）+ 指数衰减 + 微失谐双振子拍频 + 轻微起振打击噪声，清、短、干 | 开场、收尾、奖励、UI、各 burst 的余韵点 |
| `bianzhong` | 编钟：非谐分音簇（带调音的非谐比）+ 长指数衰减 + 拍频 | 开场、burst、终点音、奖励铺垫 |
| `glass_bowl` | 玻璃碗/琉璃罩泛音（非谐共鸣、慢起膨胀） | 护盾、玉磬质感延伸 |
| `pluck_modal` | 琵琶/古筝：模态共振拨弦（多模态、频率相关衰减、拨弦位置梳状、噪声激励） | 轮指、扫弦、刮奏、奖励托音、扇/舞/枪的丝弦收尾 |
| `ks_pluck` | Karplus-Strong 延迟线拨弦（带分数延迟调音与阻尼滤波） | 弓弦齐震、古筝、拨弦短句 |
| `flute` | 箫/竹笛：正弦基音 + 谐波 + 带通气声噪声 + 滑音/气颤 | 吹管短句、起手气息、错误音下行箫音 |
| `bowed` | 二胡式拉弦：锯齿/谐波源 + 带通共鸣 + 滑音与揉弦 | 舞绫、花瓣 burst、吕布专属、死亡收束 |
| `warm_pad` | 暖垫：多正弦微失谐 + 低通 | 治疗、增益、护盾、星穹、花瓣 |
| `tanggu` / `dagu` / `drum_roll` | 堂鼓/大鼓：下滑正弦（音高包络）+ 鼓皮模态 + 噪声瞬态 + 滚奏序列 | 各鼓点、滚奏蓄力、重击 |
| `woodfish` | 木鱼：短促高 Q 模态（基音 + 少量泛音、极短衰减） | UI 点击/通知/错误、debuff 暗色木鱼 |
| `metal_ring` | 金铁/甲片：高频非谐金属模态簇 + 指数衰减 + 拍频 | 金铁落拍、刃鸣、盾面、甲片散落、星尘/碎铁颗粒 |
| `sword_shing` | 刃鸣/出鞘：高频金属模态 + 上扫亮线 | cast 剑、双兵，burst 刀剑 |
| `wind_sweep` / `swept_noise` | 带通/窄带噪声中心频率按曲线扫动（SVF），带色噪声可调 | 刃风、破空、火浪、雷击裂点、风卷、气声 |
| `grain_clicks` | 颗粒群：随机时刻的短带通脉冲簇（石屑、碎铁、余烬噼啪） | 石崩、爆裂余烬、碎铁、星尘之外的散粒 |
| `sparkle_cluster` | 高频玉磬小颗粒簇（固定音阶 `SPARKLE_NOTES` = D6 E6 F#6 A6 B6 D7 E7 F#7 A7） | 星尘、甘露、亮点尾 |
| `water_drop` | 水滴：短促上滑正弦 + 快衰减 | 治疗、花瓣 |
| `sub_boom` | 低频爆点：下滑正弦（如 96→42 Hz）+ 饱和 | 火、雷、石、重击的下潜 |
| `room_ir` / `add_room` | 合成混响冲激响应（指数衰减噪声、可调 RT60/亮度）做卷积 | 大招/星穹/花瓣的厅堂余韵 |

统一后处理：叠加各层 → 可选软饱和 `glue_saturate` → 按档位峰值归一（编码前，具体见 §5）→ 首尾升余弦淡入淡出（`fade_edges`：`sin²` 淡入 / `cos²` 淡出；本包实际取值 淡入 0.5–1.0 ms、淡出 13–110 ms，逐事件写入 manifest 的 `fadeInMs`/`fadeOutMs`，保证首末样本严格为 0）→ 量化为 int16（验证 max|sample| ≤ 32767 无削波）。

### 4.2 八个 cast 家族如何彼此区分

| 家族 | 主材质/动机 | 听感定位 |
| --- | --- | --- |
| `cast.blade` 剑 | 金属出鞘刃鸣上扫 + 短促破空 | 亮、利、0.40 s 的「铮」 |
| `cast.spear` 枪 | 枪缨 38 Hz 甩动 + 枪杆推力 + 琵琶 D4/A4 杆击 + 枪尖 1.9→5.6 kHz 破风 + 玉磬 A5/D6 | 先「嘣—呼」后「哨」，中频厚 |
| `cast.halberd` 画戟 | 重刃拖风（宽慢带通下扫）+ 低鼓与厚金属沉响 + 三次渐弱刃鸣 | 最长（0.55 s）、最沉的重兵器 |
| `cast.bow` 弓 | Karplus-Strong 弓弦弹响 D3+D4 + 箭袋三下轻碰 + 出箭高频上扫 | 「嘣—咔—咻」，无金属刃鸣 |
| `cast.fan` 扇 | 扇骨六连木/骨轻响 + 扇面气流 + 古筝泛音 D5→A5 + 玉磬短滑亮点 | 清雅、轻、带丝弦泛音 |
| `cast.dance` 舞绫 | 绸帛 14 Hz 飘动掠空 + 琵琶轮指 A4×4→B4 + 二胡 E5→A5 滑音 | 绵长飘动、拉弦滑音 |
| `cast.twin` 双兵 | 0/85 ms 错位双刃出鞘（2080/2740 Hz）+ 反向交错破空 + 双金属拍频 + 琵琶 D5/A5 双拨 | 两次叠置的「铮铮」拍频 |
| `cast.decree` 敕令 | 玉磬单音 D5 + 编钟 D4 轻震 + 气声上扬 + 玉磬 A5 回光 | 无刃无鼓的庄重礼器开声 |

### 4.3 十个 burst 的元素特征

| 事件 | 元素/角色语汇 | 关键手段 |
| --- | --- | --- |
| `burst.blade` 刀剑 | 金石裂鸣 + 刃风大扫 + 鼓落点 + 碎铁颗粒 | 三金属簇 1660/2530/980 Hz |
| `burst.spear` 枪/龙 | 龙吟（低弦滑音 98→146.8→98 Hz + 32 Hz 喉颤，写意不写实）+ 枪尖 1.1→7 kHz 破风 + 编钟/玉磬 | 长滑音「吟」 |
| `burst.arrow` 箭 | 四弦 KS 齐震（D3/A3/D4/A4）+ 七支箭矢错落破风 + 箭啸细线 + 轻战鼓三拍 | 离散箭矢序列、无爆点 |
| `burst.fire` 火 | 火舌卷吸渐强 + 0.24 s 可控低频爆点（96→42 Hz）+ 火浪 + 中高频翻滚 + 26 粒余烬噼啪 + 暖色尾噪 + 编钟/玉磬 | 噪声为主但带爆点、余烬节奏与礼器点睛 |
| `burst.thunder` 雷 | 雷鼓低鸣 + 两次宽频裂点 + 五条金石分叉（4300/3350/2620/3920/3050 Hz）+ 窄带下掠亮线 + 散雷远鼓 | 双重裂点 + 金属分叉高亮 |
| `burst.wind` 风 | 三股卷动气层（8.5/11 Hz 颤动）+ 古筝下行 11 音刮奏 + 回旋上行 6 音 + 绸帛 + 竹笛气颤滑音 + 玉磬 | 丝弦刮奏与竹笛主导的「风」 |
| `burst.star` 星 | 编钟 D3/A3/D4 + 玉磬上行琶音 D5→A5→D6→E6→A6 + 30 颗星尘 + 暖垫 + 窄带星穹光气 + 第二波亮点 + 深室混响 | 1.35 s 长尾、礼器叠光 |
| `burst.petal` 花瓣 | 琵琶长轮（A4×14→B4×4→D5×3）+ 二胡三折滑音 + 花瓣气声/甘露微滴 + 玉磬 + 暖垫 | 最柔的丝弦+拉弦为主，无鼓无爆点 |
| `burst.stone` 石 | 堂鼓重击 + 大鼓 + 86→38 Hz 爆点 + 六次错位石裂 + 30 粒石屑 + 22 粒石砾滚尾 + 六记甲片金属短鸣 + 编钟/玉磬 + 余震低鸣 | 颗粒+甲片金属的碎石感 |
| `burst.lvbu_ult` 吕布专属 | 赤金重鼓三连（0/0.22/0.44 s）+ 画戟超宽裂空 + 三次金属撕裂 + 低弦 D2 长弓下行 + 高八度低弦 + 二胡 + 编钟/玉磬三落点 + 火星颗粒 | 1.40 s、最重鼓+最宽金属，中频金属/丝弦/玉磬靠前 |

### 4.4 通用战斗与状态语义

- `battle.start`：玉磬开声 D5→A5→D6 → 堂鼓/大鼓落点 → 编钟 → 气息上扬 → 竹笛上行短句 → 古筝刮奏（1.65 s）。
- `battle.ultimate.cast`：金铁蓄力加速微鸣 + 上扬气层 → 堂鼓滚奏（12→31 击/秒）→ 琵琶六弦扫弦 → 大鼓收束 → 玉磬 A5/D6。
- `battle.cutin.in`：专属斜切 swoosh（急上切 + 回落下切）+ 玉磬/编钟/大鼓 + 琵琶 D5 十二连轮指 → A5 → B5 + 星尘尾。
- `battle.hit`：短、干、硬的「金石受击」——金属短鸣 980/1760 Hz（τ 52/35 ms）+ 布料/堂鼓闷响，起音硬尾音短。
- `battle.hit_heavy`：厚金铁（500/1900 Hz）+ 堂鼓 82 Hz + 大鼓 54 Hz + 86→44 Hz 下潜 + 碎裂颗粒尾。
- `battle.crit`：朱砂金铁爆点——2320/3460 Hz 高亮金属 + 440 Hz 暖金属体 + 短拳 + 玉磬 D6/A6/D7。
- `battle.block`：铜镜/盾面干净「叮」——1280 Hz 主模态（τ 95 ms，收敛 strike）+ 760 Hz 盾面厚体 + 短顿点 + 玉磬 A5 轻余韵，干短不拖沓。
- `battle.dodge`：丝帛掠风（18 Hz 轻颤）+ 两次轻脚步闷点 + 极轻玉磬残影，最「无金属」的轻身法。
- `battle.heal`：古筝泛音六音上行 D5 E5 F#5 A5 B5 D6 + 箫 A5 柔气声 + 甘露滴 + 玉磬亮点 + 轻暖垫。
- `battle.buff`：暖金泛音上行 E4→A4→D5 + 编钟 A3 + 玉磬 A5/D6/F#6 + 暖垫。
- `battle.debuff`：低音下行——低弦 A2→E2 微失谐 + 琵琶闷音 A3→F#3→D3（低通 1.7 kHz）+ 暗色木鱼 + 暗钟 + 低气层。
- `battle.shield`：琉璃罩——D5/A5/D6 玻璃碗泛音慢起膨胀 + 低频暖垫 D3/A3/D4 + 罩成形气层 + 玉磬轻点 + 吸收微裂。
- `battle.stun`：金铃绕头——E7 主铃 8.5 Hz 旋转调幅（「晕」的语义）+ 五颗错位小铃 + 低沉短顿音（92 Hz 暗鼓 + 190 Hz 下滑晕音）+ 玉磬轻点。
- `battle.dot`：火舌「嗤」（3.9 kHz 带通 + 46 Hz 嘶颤）+ 中频火苗 + 毒泡轻破下滑短啵 + 5 粒噼啪，最短的战斗事件之一（0.19 s）。
- `battle.death`：兵器坠地（首落 + 三次弹跳）+ 甲片/石质散落 12 粒 + 衣料散音 + 低弦 A2→D2 收束 + 二胡 + 远鼓暗钟 + 玉磬残光。
- `battle.reward`：宝匣木扣 + 玉磬上行 D6→A6→B6→D7 + 铜钱七连高频短金属叮当（3980–5860 Hz，渐弱）+ 古筝 D5→A5→D6 轻托。
- `ui.click`：玉磬轻点 A6（τ 26 ms，降亮度）+ 木鱼 780 Hz（τ 12 ms）。
- `ui.success`：玉磬上行双音 D6→A6 + 极轻 D7 星点 + 古筝泛音托底。
- `ui.notify`：中性单音小铃 1760 Hz（τ 60 ms）+ 玉磬同度轻层 + 木鱼 640 Hz 轻点。
- `ui.error`：低沉木鱼双击（340→285 Hz）+ 短促下行箫音 D4→A3，全频段独立于战斗素材。

## 5. 峰值档位与响度层级

编码前在 PCM 上做峰值归一（样本峰值，留 0.3 dB 余量）：

| 档位 `gainPeakTarget` | 目标峰值 | 实测 | 事件 |
| --- | --- | --- | --- |
| `-3dBFS`（大招/暴击档，14 条） | −3.2 dBFS | −3.200 dBFS | `battle.start`、`battle.ultimate.cast`、`battle.cutin.in`、全部 10 个 `battle.burst.*`、`battle.crit` |
| `-6dBFS`（普攻/状态档，20 条） | −6.2 dBFS | −6.200 dBFS | 8 个 `battle.cast.*`、`battle.hit`、`battle.hit_heavy`、`battle.block`、`battle.dodge`、`battle.heal`、`battle.buff`、`battle.debuff`、`battle.shield`、`battle.stun`、`battle.dot`、`battle.death`、`battle.reward` |
| `-12dBFS`（UI 档，4 条） | −12.2 dBFS | −12.201 dBFS | `ui.click`、`ui.success`、`ui.notify`、`ui.error` |

判定口径说明（偏差登记）：

1. **`battle.start` 归 −3 dBFS 档**：声书 §6.2 与任务说明对战斗开场同时出现「−6 档」与「battle.start 中属于大招的 → −3 档」两种表述；manifest 的 priority 为 P0（全局开场，响度应与大招同档），且以 −3 档能保证开局第一声不被后续绝技/爆发淹没。这是解析取舍，不是漏测；若上游明确要 −6 dBFS 档，仅需把 `events.py` 中 `battle.start` 的档位改为 `-6dBFS` 重跑 `--all` 即可。
2. **全部 10 个 `battle.burst.*` 统一 −3 dBFS 档**：任务要求「绝技起手与爆发 → −3 dBFS 档」；声书 §4.2 表中 `burst.*` 的 priority 分 P0/P1，但档位列归「大招/暴击」。凡「爆发」事件一律按大招档。
3. `battle.crit` 为 −3 dBFS 档，实测 RMS −15.56 dB，比 `battle.hit`（−23.44 dB）高 7.88 dB，满足「暴击/终极档比普攻命中高一档」。
4. 所有 14 条 −3 dBFS 档事件的 RMS 均高于 `battle.hit`（−23.44 dB），最小余量 **+7.15 dB**（`battle.burst.fire`），其后为 `battle.cutin.in` +7.32 dB、`battle.ultimate.cast` +7.38 dB。这是编码前的 PCM RMS（dBFS）。
5. priority 取值：声书表中标注「P1 / P0」双值的行取前者 P1（`burst.blade`/`spear`/`arrow`/`fire`/`thunder`/`wind`/`stone`、`hit_heavy`、`heal`、`death`、`reward`），P0 只保留给专属/绝技型键（`battle.start`、`ultimate.cast`、`cutin.in`、`burst.star`、`burst.petal`、`burst.lvbu_ult`、`battle.crit`）。

## 6. 实测结果（38 条，来自最终一次 `--all` + `verify_output.py`）

- 文件数：38 个 MP3 + manifest.json；MP3 合计 **410,003 B = 400.4 KB**（manifest 56,624 B）。
- 时长范围：**0.095011 s（ui.click）~ 1.650 s（battle.start）**；全部落在 §4.2 时长目标内。
- 峰值范围：**−12.201 dBFS（ui.click）~ −3.200 dBFS（14 条大招档）**。
- 单文件最小：`ui.click` 2,089 B；最大：`battle.start` 27,167 B（预算 150 KB 的大招档用量 ≤ 33.3%：`battle.death` 20,480 B / 60 KB）。
- RMS 范围：−27.67 dB（ui.click）~ −12.29 dB（burst.petal）。
- 首尾样本：38/38 条首样本与末样本恰为 0；尾部 2 ms RMS 最高 −67.58 dB（`battle.cast.decree`，即几乎全静音收尾）。
- 无静音（最低峰值 −12.201 dBFS ≫ −30 dBFS）、无 NaN/Inf、无削波（int16 量化后 0 个样本超界）。
- 预算：128 kbps CBR 下 38/38 条 `sizeWithinBudget=true`，最大占用 33.3%。
- 确定性：`verify_output.py` 重新合成→重编码 38/38 条 sha256 与落盘一致。
- MP3 逐帧解析：38/38 条为 MPEG-1 Layer III / 128 kbps CBR / 44.1 kHz / 单声道 / 帧覆盖全部字节 / `帧数 == ceil(N/1152)+1` 且附加样本 ∈ [1152, 2304)（LAME 编码器延迟 576 样本 + 末尾补齐 + flush 余帧；本包实测附加 1188–2277 个样本，即 1.03–1.98 帧，最大 `encodedDurationSec − durationSec` = 0.0516 s 出现在 `burst.spear`）。manifest 的 `durationSec` 是编码前 PCM 时长，`encodedDurationSec` 是 MP3 帧时长。

| # | eventKey | file | dur(s) | 档位 | priority | RMS(dB) | bytes |
|---|---|---|---|---|---|---|---|
| 1 | `battle.start` | `battle_start.mp3` | 1.650 | -3dBFS | P0 | -14.83 | 27167 |
| 2 | `battle.cast.blade` | `battle_cast_blade.mp3` | 0.400 | -6dBFS | P2 | -20.81 | 7105 |
| 3 | `battle.cast.spear` | `battle_cast_spear.mp3` | 0.420 | -6dBFS | P2 | -20.33 | 7523 |
| 4 | `battle.cast.halberd` | `battle_cast_halberd.mp3` | 0.550 | -6dBFS | P2 | -20.24 | 9613 |
| 5 | `battle.cast.bow` | `battle_cast_bow.mp3` | 0.380 | -6dBFS | P2 | -20.12 | 6687 |
| 6 | `battle.cast.fan` | `battle_cast_fan.mp3` | 0.440 | -6dBFS | P2 | -17.86 | 7523 |
| 7 | `battle.cast.dance` | `battle_cast_dance.mp3` | 0.440 | -6dBFS | P2 | -19.81 | 7523 |
| 8 | `battle.cast.twin` | `battle_cast_twin.mp3` | 0.480 | -6dBFS | P2 | -21.26 | 8359 |
| 9 | `battle.cast.decree` | `battle_cast_decree.mp3` | 0.560 | -6dBFS | P2 | -18.86 | 9613 |
| 10 | `battle.ultimate.cast` | `battle_ultimate_cast.mp3` | 0.740 | -3dBFS | P0 | -16.06 | 12538 |
| 11 | `battle.cutin.in` | `battle_cutin_in.mp3` | 0.900 | -3dBFS | P0 | -16.12 | 15046 |
| 12 | `battle.burst.blade` | `battle_burst_blade.mp3` | 0.950 | -3dBFS | P1 | -15.80 | 15882 |
| 13 | `battle.burst.spear` | `battle_burst_spear.mp3` | 1.150 | -3dBFS | P1 | -14.18 | 19226 |
| 14 | `battle.burst.arrow` | `battle_burst_arrow.mp3` | 0.800 | -3dBFS | P1 | -13.13 | 13374 |
| 15 | `battle.burst.fire` | `battle_burst_fire.mp3` | 0.950 | -3dBFS | P1 | -16.29 | 15882 |
| 16 | `battle.burst.thunder` | `battle_burst_thunder.mp3` | 0.900 | -3dBFS | P1 | -15.23 | 15046 |
| 17 | `battle.burst.wind` | `battle_burst_wind.mp3` | 0.920 | -3dBFS | P1 | -14.58 | 15464 |
| 18 | `battle.burst.star` | `battle_burst_star.mp3` | 1.350 | -3dBFS | P0 | -14.43 | 22151 |
| 19 | `battle.burst.petal` | `battle_burst_petal.mp3` | 1.050 | -3dBFS | P0 | -12.29 | 17554 |
| 20 | `battle.burst.stone` | `battle_burst_stone.mp3` | 0.850 | -3dBFS | P1 | -14.56 | 14210 |
| 21 | `battle.burst.lvbu_ult` | `battle_burst_lvbu_ult.mp3` | 1.400 | -3dBFS | P0 | -13.91 | 22987 |
| 22 | `battle.hit` | `battle_hit.mp3` | 0.240 | -6dBFS | P2 | -23.44 | 4597 |
| 23 | `battle.hit_heavy` | `battle_hit_heavy.mp3` | 0.400 | -6dBFS | P1 | -18.82 | 7105 |
| 24 | `battle.crit` | `battle_crit.mp3` | 0.320 | -3dBFS | P0 | -15.56 | 5851 |
| 25 | `battle.block` | `battle_block.mp3` | 0.220 | -6dBFS | P2 | -22.50 | 4179 |
| 26 | `battle.dodge` | `battle_dodge.mp3` | 0.220 | -6dBFS | P2 | -20.68 | 4179 |
| 27 | `battle.heal` | `battle_heal.mp3` | 0.620 | -6dBFS | P1 | -17.98 | 10449 |
| 28 | `battle.buff` | `battle_buff.mp3` | 0.450 | -6dBFS | P2 | -17.27 | 7941 |
| 29 | `battle.debuff` | `battle_debuff.mp3` | 0.480 | -6dBFS | P2 | -16.79 | 8359 |
| 30 | `battle.shield` | `battle_shield.mp3` | 0.520 | -6dBFS | P2 | -20.58 | 8777 |
| 31 | `battle.stun` | `battle_stun.mp3` | 0.380 | -6dBFS | P2 | -21.00 | 6687 |
| 32 | `battle.dot` | `battle_dot.mp3` | 0.190 | -6dBFS | P3 | -21.80 | 3761 |
| 33 | `battle.death` | `battle_death.mp3` | 1.250 | -6dBFS | P1 | -18.66 | 20480 |
| 34 | `battle.reward` | `battle_reward.mp3` | 0.600 | -6dBFS | P1 | -20.41 | 10031 |
| 35 | `ui.click` | `ui_click.mp3` | 0.095 | -12dBFS | UI-P3 | -27.67 | 2089 |
| 36 | `ui.success` | `ui_success.mp3` | 0.360 | -12dBFS | UI-P2 | -24.85 | 6269 |
| 37 | `ui.notify` | `ui_notify.mp3` | 0.200 | -12dBFS | UI-P3 | -26.22 | 3761 |
| 38 | `ui.error` | `ui_error.mp3` | 0.270 | -12dBFS | UI-P2 | -23.44 | 5015 |

每条事件的配方文案、分层名（`recipe` / `layers`）、相邻频段能量（`bandEnergyPct`：<250 Hz / 250 Hz–2 kHz / 2–8 kHz / >8 kHz）、谱质心（`centroidHz`）、峰值位置（`peakTimeSec`）、有效收尾时刻（`effectiveEndSec`）、淡入淡出毫秒数（`fadeInMs`/`fadeOutMs`）、种子（`seed`）、sha256 等都记录在 `manifest.json` 的 `events[]` 中，便于审查者按频率证据核对设计意图。

## 7. manifest.json 结构

顶层：`version`、`generatedBy`、`sampleRate`、`channels`、`format`、`bitrateKbps`、`encoder`、`synth`（numpy/scipy/lameenc 版本与种子策略）、`peakMarginDb`、`gainTiers`、`events[]`、`missing`（`[]`）、`aliases`、`legacyAliases`、`external`、`selfCheck`。

- `events[]` 每项至少含：`eventKey`、`file`、`durationSec`（PCM 编码前）、`peakDb`、`rmsDb`、`bytes`、`gainPeakTarget`、`priority`，另含上节列出的全部自检与可听性指标。
- `external`：`{"battle.victory":"bgm_v2/stinger_victory.mp3","battle.defeat":"bgm_v2/stinger_defeat.mp3"}`。
- `selfCheck`：`expectedCount=38`、`generatedCount=38`、`allPassed=true`、`failures=[]`、`checksPerEvent`（8 条口径：文件存在与命名、非静音/无NaN/无削波/样本范围、峰值档位、时长目标、淡入淡出与首尾样本、预算、MP3 逐帧、可听性/层级）、`totalBytes=410003`、`totalKB=400.4`、`minBytes`/`maxBytes`、`durationRangeSec`、`peakDbRange`、`rmsDbRange`、`tierPeakMeansDb`、`extraMp3NotInManifest=[]`。

## 8. 偏差与未验证项（如实登记）

- **无未达标项**：38/38 事件生成并通过全部自检；`missing=[]`。
- 口径取舍：`battle.start` 归 −3 dBFS 档；`burst.*` 统一归 −3 dBFS 档；双值 priority 行取 P1（详见 §5 第 1–2、5 条）。
- `battle.victory` / `battle.defeat` 按任务约定不生成，仅 `external` 指向 BGM Agent 产物。
- MP3 帧时长比 PCM 长 1.03–1.98 帧（编码器延迟/补齐，最大 0.0516 s），非配方时长误差。
- **未验证项**：环境无 ffmpeg/解码器，未做 MP3→PCM 回放解码的听感或波形比对；MP3 正确性以逐帧头解析 + 编码确定性复算为据。听感评价（民乐室内乐质感、八家族区分度）为设计依据与频段/谱质心/包络指标的间接证据，未经人耳主观试听。
