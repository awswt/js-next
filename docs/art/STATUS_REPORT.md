# 美术与音频生产 · 当前进度、风险与阻塞报告

| 项目 | 内容 |
| --- | --- |
| 文档版本 | v1.0（Phase 3 全量 395 将 3D 绑骨与 Phase 4 动画机检 100% PASS + 原版特效升级 Pro + 75 章/450 关含秘境试炼 + MuMu 真机终验通过） |
| 日期 | 2026-12-19 |
| 编制角色 | 美术与音频总监（DSH） |
| 文档位置 | `art/STATUS_REPORT.md`（美术/音频统一文档目录见 [README.md](README.md)） |
| 适用范围 | 全量 395 将美术/音频升级；第 1–5 节保留首批试产基线对照，最新收口见第 8 节变更记录 |
| 用途 | 供独立审计 Agent 核验当前成果、风险与阻塞，**最终签收以全量 395 将与真机验收闭环为准** |

> 状态口径：**已完成**=产物落盘且有独立复核证据；**已产出**=文件存在；**未验证**=未做目视/真机/人耳实测；**阻塞**=进入下一阶段前必须处理或决策。
> 路径约定：除特别说明外，路径相对于工作区根 `E:\google\workspace\js`。

---

## 1. 执行摘要

> **最新进展速览（2026-12-19，对应 §8 v1.0）**：全量 395 将 2D 资产（1,185 三阶立绘 / 395 头像 / 70 Cut-in，含 165 名将兵器视角重绘，`fe5a830`）、全量 395 将 3D 15 骨模型与 5-clip 动画（`verify_phase1_glb.py` 与 `verify_phase4_anim.py` 100% PASS）、24 份原版升级 Pro 战斗特效（`ultra` 黑屏修复）、75 章 450 关全主线与秘境试炼、以及 203.7 MB 完整 APK MuMu 真机实测均已完成并本地提交（`0b1e07d`）。以下 §1–§7 为首批 13 将试产审计基线留档，可供历史比对：
>
> - **首批共 13 位核心武将**已走完「raw GLB → 绑骨 + 5 条动画 → 成品 hero_*.glb」：13/13 raw、13/13 成品落盘（raw 合计 49,396,632 B ≈ 47.11 MiB；成品合计 13,090,064 B ≈ 12.48 MiB）。
- **首版音频包**已生成：BGM 9 个 MP3 + manifest、SFX 38 个 MP3 + manifest；两路独立校验脚本均通过。
- **规范文档**已统一迁入 `art/`：[art-bible.md](art-bible.md)（319 行，31,416 B）、[sound-bible.md](sound-bible.md)（301 行，35,265 B）。
- **但全量远未完成**：395 将中仅 13 将完成（约 3.3%）；剩余 382 将缺肖像/切入图等源素材。
- **签收状态：阻塞**。成品是 12 骨而非目标 15 骨；12 个距离权重蒙皮、典韦权重有 Blender 警告；5 条动画在 13 人身上时长完全相同；raw 只有单张 2048² PNG（无 NORMAL/metalness）；全部产物**未做渲帧目视、真机加载、人耳试听**。
- 本轮**未创建 git commit/push**（注：后续已在 `f78cf98` 完成 Git LFS 提交并在 `f0293ab` 完成全量 395 将 2D 资产提交）。

---

## 2. 规范基线与当前已完成范围

| 规范/任务 | 位置（相对工作区根） | 状态 |
| --- | --- | --- |
| 美术圣经 | [art/art-bible.md](art-bible.md)（31,416 B / 319 行） | 已移入 `art/`，作为上游规范引用 |
| 声音圣经 | [art/sound-bible.md](sound-bible.md)（35,265 B / 301 行） | 已移入 `art/`，作为上游规范引用 |
| 文档管理入口 | [art/README.md](README.md) | 已落盘 |
| 首批 13 将 GPU 建模 | `tools_3d/raw_glb/` | 13/13 文件落盘 |
| 首批 13 将绑骨动画 | `js-next/apps/client/public/assets/models/heroes/hero_*.glb` | 13/13 文件落盘 |
| 首版 BGM | `js-next/apps/client/public/assets/audio/bgm_v2/` | 9 MP3 + manifest |
| 首版 SFX | `js-next/apps/client/public/assets/audio/sfx_v2/` | 38 MP3 + manifest |

---

## 3. 生产进度明细

### 3.1 3D 建模：13/13 raw GLB

- 目录：`tools_3d/raw_glb/`；13 个 `hero_*.glb`，合计 **49,396,632 B（约 47.11 MiB）**。
- 单进程顺序生成（RTX 3080 Ti 12 GB，仅 1 个 GPU 进程），08:20:38–08:33:42 约 13 分钟。
- raw 解析特征（代理报告 + 主代理核验）：每件 **18,000 三角面**、1 mesh / 1 material / 1 张 2048×2048 PNG 贴图、属性仅 `POSITION` + `TEXCOORD_0`。
- **关键环境事实**：本机预编译 `custom_rasterizer_kernel` 只有 sm_120 cubin，而 RTX 3080 Ti 是 sm_86 且无 nvcc；原脚本贴图阶段报 `CUDA error: no kernel image is available for execution on the device`。`gpu-3d` 在 `tools_3d/logs/gpu_fix/` 写了**纯 PyTorch 运行时回退**（`hy3d_raster_fallback.py` + `run_gen_patched.py`，运行时替换 rasterize/interpolate）跑通；未改 venv/源码/原脚本。回退自测（代理自报）：96×96 测试覆盖率 100% 一致、逐像素面归属 99.881%–100%。报告：`tools_3d/logs/gpu_report.json`。

### 3.2 绑骨与动画：13/13 成品 GLB

- 目录：`js-next/apps/client/public/assets/models/heroes/`，均带 `hero_` 前缀。
- 两个 CPU Agent 分工（rig-a 7 将、rig-b 6 将），单文件耗时约 1.7–4.1 秒；报告在 `tools_3d/logs/rig_a/rig_report.json`、`tools_3d/logs/rig_b/rig_report.json`。
- 独立解析结果（每件均满足）：
  - 9,952–10,000 三角面；1 skin / 1 mesh / 1 material / 1 texture；内嵌 WebP 贴图 144,576–197,176 B；文件 799,892–1,117,200 B（约 0.76–1.07 MiB）。
  - 高度 1.95–1.96 m；`POSITION` 包围盒 `minY` 为 −0.02–0.0 m。
  - 5 条动画齐全：`attack / die / hit / idle / ultimate`（各 36 channels/samplers）；**13 人时长完全一致**：attack 0.700s、ultimate 0.967s、idle 1.567s、hit 0.433s、die 0.633s。
  - 蒙皮属性齐全：`JOINTS_0 / WEIGHTS_0 / NORMAL / POSITION / TEXCOORD_0`；权重和全为 1.0，零权重顶点 0 个。
  - **骨骼：除 `dianwei` 为 13 根（12 根命名骨 + `neutral_bone`）外，其余 12 人均 12 根**：`Pelvis, Spine, Chest, Head, UpperArm.L/R, Forearm.L/R, Thigh.L/R, Shin.L/R`。交接要求的 15 根标准人形骨未达成（rig 脚本 docstring 写 15，但实际只建 12 根）。
  - 蒙皮方式：`dianwei` 走 Bone Heat，成功但 Blender 警告 `Mesh ... is not valid, and may be exported wrongly` 并多出 `neutral_bone`；其余 12 人走 smooth distance（距离权重）兜底。
- **目录内仍有 3 个旧无前缀 GLB**：`diaochan.glb`（117,660 B）、`yunce.glb`（115,088 B）、`zhaoyun.glb`（108,080 B），未删除、未核查引用。

### 3.3 13 将资产清单（精确字节数）

| 武将 id | raw_glb 字节 | 成品 hero_*.glb 字节 |
| --- | ---: | ---: |
| hero_main | 3,615,376 | 1,117,200 |
| hero_guanyu | 3,760,500 | 1,056,064 |
| hero_zhangfei | 3,557,924 | 894,976 |
| hero_dianwei | 3,571,988 | 799,892 |
| hero_diaochan | 3,933,400 | 1,107,512 |
| hero_zhaoyun | 4,181,504 | 937,764 |
| hero_zhugeliang | 3,769,764 | 1,097,732 |
| hero_lvbu | 3,688,108 | 1,012,536 |
| hero_sunshangxiang | 3,950,884 | 966,072 |
| hero_zhouyu | 3,522,268 | 1,048,192 |
| hero_caocao | 4,013,976 | 1,055,388 |
| hero_huangzhong | 4,021,972 | 1,089,308 |
| hero_zhangliao | 3,808,968 | 907,428 |

（成品合计 13,090,064 B，约 12.48 MiB；raw 与成品数值均来自当前目录文件系统实测。）

### 3.4 BGM（首版，已复核）

- 目录：`js-next/apps/client/public/assets/audio/bgm_v2/`；9 个 MP3 + `manifest.json`（27,679 B）。**MP3 合计 7,539,876 B**，目录合计 7,567,555 B。
- 主代理复核：9/9 SHA-256 与字节数对照 manifest 全部一致；重跑 `tools_audio/bgm/verify_bgm.py` 退出码 0、代理报告 349 项检查通过；9 个文件均为有效 MPEG 帧头、44.1 kHz 立体声。

| 曲目 | BPM / 时长 | 结构 | 占用预算（实测/上限） |
| --- | --- | --- | --- |
| `bgm.capital` | 96 BPM / 60s / 24 小节 | 2 层（base + prosperity） | 1,920,940 / 2,200,000 B（87.3%） |
| `bgm.campaign` | 120 BPM / 64s / 32 小节 | 2 层（base + tension） | 2,048,834 / 2,200,000 B（93.1%） |
| `bgm.battle` | 140 BPM / 48s / 28 小节 | 3 层（base + tension + release） | 3,458,820 / 4,500,000 B（76.9%） |
| `stinger.victory` | 3.0 s 非循环 | 1 | 60,604 / 400,000 B |
| `stinger.defeat` | 2.5 s 非循环 | 1 | 50,678 / 400,000 B |

- 可选 `bgm.battle_boss` 未生成（manifest 标 skipped）。
- 脚本/报告：`tools_audio/bgm/{synth_bgm.py,bgm_synth_core.py,bgm_scores.py,verify_bgm.py,report.json,verification.json}`。

### 3.5 SFX（首版，38/38 已复核）

- 目录：`js-next/apps/client/public/assets/audio/sfx_v2/`；38 个 MP3 + `manifest.json`（56,624 B）。**MP3 合计 410,003 B = 400.4 KB**，目录合计 466,627 B。
- 主代理复核：
  - 38/38 文件存在、字节数与 SHA-256 对照 manifest 全匹配、`missing=[]`、无未登记文件。
  - 时长 **0.095011 s（ui.click）~ 1.650 s（battle.start）**，全部落在声书 §4.2 目标区间；峰值 **−12.201 ~ −3.200 dBFS**；14 条 −3 档、20 条 −6 档、4 条 −12 档，全部时长/峰值/预算/标记项达标。
  - 编码：38/38 逐帧解析为 MPEG-1 Layer III / 128 kbps CBR / 44.1 kHz / 单声道。
  - 事件覆盖：`battle.*` 34 条 + `ui.*` 4 条 = 38。别名 `ui.reward → battle.reward`；`legacyAliases` 18 条；`battle.victory/defeat` 为 external，指向 `bgm_v2/stinger_victory.mp3` / `stinger_defeat.mp3`（目标文件存在）。
  - 重跑 `tools_audio/sfx/verify_output.py`：**exit 0，`VERIFY OK: 38/38`**，重新合成→重编码后 38/38 sha256 与落盘完全一致。
- 已登记偏差：`battle.start` 归入 −3 dBFS 档；10 个 `burst.*` 统一按 −3 档；双值 priority 取前者。如需严格按声书另一口径，可改 `events.py` 后 `--all` 重跑。
- 脚本目录：`tools_audio/sfx/{synthlib.py,events.py,synth_sfx.py,verify_output.py,README.md}`。

### 3.6 运行时/集成状态

- 本轮**未执行**前端 `pnpm typecheck`、`pnpm --filter @js/client test`、Android APK 构建、MuMu 安装与 5 帧连拍验收；BattleUnitNode 的真实 GLB 朝向、踩地高度、howler 实际播放均**未在真机/浏览器验证**。
- 现有 `heroes/` 旧 3 个无前缀文件与 13 个新前缀文件并存；新音频 `bgm_v2/`、`sfx_v2/` 与旧 `battle_sound/`、`ui_sound/`、`bgm_capital/`、`bgm_campaign/` 并存，旧目录保持原样，客户端是否已切到新目录**未核验**。
- `tools_3d/raw_glb/` 13 个文件、`heroes/` 13 个新成品、`bgm_v2/` 10 个文件、`sfx_v2/` 39 个文件（含 manifest）均落盘于工作区；本轮**未创建 git commit/push**。

---

## 4. 风险点（Risk Register）

| ID | 等级 | 风险描述 | 证据 | 影响 | 建议缓解/审计关注 |
| --- | --- | --- | --- | --- | --- |
| R-01 | 高 | GPU 贴图实际走了纯 PyTorch 运行时回退（因原预编译 kernel 缺 sm_86），不是原厂路径 | `tools_3d/logs/gpu_fix/`、`tools_3d/logs/gpu_report.json` | 贴图几何/法线一致性只在小图自测，未在成品上目视；复现依赖回退脚本 | 要求对 13 张 raw 贴图做目视/指标抽检；确认回退补丁可复现、未被误当原路径结果 |
| R-02 | 高 | raw 仅单张 2048² PNG（base color），**无 NORMAL/metalness 等 PBR 层**；GLB 仅 POSITION+TEXCOORD_0 | raw 解析字段 | 材质表现力不足、与“PBR 贴图阶段”目标不符；成品观感偏平 | 确认 art-bible 是否强制 PBR；若强制需补法线/ORM 贴图流程并重生 |
| R-03 | 高 | 12 名成品用距离权重兜底而非热力权重；`dianwei` 热力触发布局合法性警告并出现 `neutral_bone` | `tools_3d/logs/rig_a/rig_report.json`、`tools_3d/logs/rig_b/rig_report.json`、Blender 警告 | 大幅动作下肩、髋、裙摆、披风可能穿模/撕裂/拉扯；典韦骨骼层级可能异常 | 渲帧检查全部 13 将的待机/普攻/绝技/受击/倒地极限姿态；必要时手动修权重或补骨重绑 |
| R-04 | 高 | 5 条动画在 13 人身上**时长完全相同**（attack 0.700/ultimate 0.967/idle 1.567/hit 0.433/die 0.633 s） | 13 个成品动画时长解析 | 高度疑似模板化/同质化动作，不符“不同视角、不同动作姿态、女性更细腻”的升级目标 | 抽帧比对 13 人同动作差异；检查是否只是同一骨架同一轨道复制；制定分武将差异化动画方案 |
| R-05 | 中 | BGM 全部 MP3 `infoTag=None`（无 LAME Info/Xing 标签） | `verify_bgm.py` 输出 | 无法自动补偿 LAME 编码延迟（约 1105 样本+填充），`howler html5:true` 循环接缝可能有约 26–50 ms 间隙/错位 | 改为 WebAudio 解码按样本帧循环，或重编码带 LAME gapless 标签，或做短交叉淡化；真机听感复测 |
| R-06 | 中 | 音频未做解码后复测，也无人耳听审；响度/峰值/接缝均为编码前 PCM 实测 | 无 ffmpeg/MP3 解码器；BGM/SFX README | 编码后真实峰值、动态、循环听感未证实；程序化合成音色审美未评审 | 装解码器后 wav 回读复测 LUFS/True Peak/接缝；安排试听；确认是否接受程序化民乐质感而非真实采样 |
| R-07 | 中 | `bgm.battle` 三层使用前视限制器，动态略压平（限制 >0.1 dB 样本占比 base 16.9% / tension 4.07% / release 4.7%） | BGM 报告 | 高潮层冲击感可能被压缩、层次差变小 | 试听对比层间差异；必要时调低母线限制阈值或调整混音增益 |
| R-08 | 中 | 目录存在旧无前缀 GLB（`diaochan/yunce/zhaoyun`）及新旧音频目录并存 | 文件清单 | 可能被打包/被旧代码引用/命名冲突；审计卫生不合规 | 查代码引用后再决定迁移到 `_legacy/` 或删除；更新客户端 catalog 后清理 |
| R-09 | 中 | 成品 0.76–1.07 MiB，与 art-bible 高档位预算 2.5–3.5 MB 的关系未在验收中说明（减面约 1 万+WebP 贴图导致偏小） | 文件大小 vs art-bible | 审计可能判“预算不达标/信息量被过度压缩”或“质量档位口径不一致” | 明确预算为上限还是目标区间；若要更高面数/贴图质量需重跑 rig 导出参数并同步更新预算口径 |
| R-10 | 低–中 | 当前产物无 git 提交、位于 `js-next/apps/client/public/assets/`；**审计已核实**：`assets/` 被 `.gitignore:38` 忽略，全部模型/音频未跟踪。**已裁决（2026-12-18）：采用 Git LFS** | 审计实测 `.gitignore:38`、`git ls-files` 为空 | 交付不可追溯或误入库 | 按审计 T-11 执行：解除 `assets/` 忽略、`.gitattributes` 配置 LFS 跟踪（`*.glb/*.mp3/*.webp/*.png`）、提交并验证指针与还原一致性；中间产物与原版参考素材不入库 |
| R-11 | 中 | 文档迁移后旧引用可能残留：`design/art/`、`design/audio/` 目录已移除 | 全库检索仅两圣经互引与根文档相对路径；已修复且无其它命中 | 若仓库内还有未检索到的外部链接会指向旧路径 | 审计复查全库对 `design/art`、`design/audio` 的引用是否为零 |

---

## 5. 阻塞点（Blockers）

| ID | 阻塞内容 | 影响 | 解除条件 |
| --- | --- | --- | --- |
| B-01 | **资产签收阻塞（p6-audit blocked）**：13 将成品未做渲帧目视、真机/浏览器加载、蒙皮与动画差异验收；用户尚未决定是否接受 12 骨/5 动作同长/单张贴图 | 不能把“文件落盘+结构复核通过”当作签收 | 完成渲帧抽检与运行时验证；对 R-02~R-04、R-09 做返工或书面接受决策 |
| B-02 | **骨骼规格阻塞（已裁决，待执行）**：交接要求 15 骨，实际成品 12 根（典韦 13 含 `neutral_bone`）。**2026-12-18 负责人裁决：补到 15 骨重绑**，不接受 12 骨成品 | 与上游规范不一致；骨骼数量不足可能影响动作与挂点 | 按审计 T-09/T-03 执行：rig 脚本补骨、典韦修复网格并去除 `neutral_bone`、13 将重绑重导并渲帧验收；验收基准维持 15 骨（art-bible §0 第 8 条） |
| B-03 | **全量 395 将源素材缺口（全量解包完成，参考就绪）**：382 将缺高清源素材。**2026-12-18 两轮解包完成**：精选视图 `original_art/`（352 头像/12 图鉴/3 加载图）＋**全量参考库 `original_motion_fx/`**（2,884 原始包/16,359 贴图/9,823 静态 OBJ/4,820 动作元数据，含 battle/ 攻击受击施法特效与 char_model 走路参考，约 1.24 GB）；APK 内无更高分辨率立绘；动作为原始包形态、未烘焙可播放文件 | 原版图分辨率低不能直入高精管线；262 条名称关联需人工确认；OBJ 无蒙皮/动画，动作参考需先烘焙转换 | 按 `ART_REMEDIATION_HANDOFF.md` Phase 0/2/4 执行：395→face 映射人工确认 → 逐将高清设定稿 → 三档立绘重构；动作参考经 AssetRipper/AssetStudio 烘焙（art-bible §0 第 9 条） |
| B-04 | **音频真机验收阻塞**：无 ffmpeg/MP3 解码器，BGM 循环接缝、解码后响度、人耳听感均未实测 | BGM gapless 风险未关闭；SFX/BGM 是否可上线未知 | 装解码器做回读复测；MuMu/浏览器真机试听；决定循环方案与是否接受程序化音色 |
| B-05 | **运行时联调未执行**：`pnpm typecheck`/client test/APK 构建/MuMu 安装/5 帧连拍/新音频目录接入核验均未做 | 无法确认模型朝向、踩地、缩放、特效挂点、howler 播放与 3D 大招表现 | 前端与 Android 验收 Agent 在资产定稿后执行第 4、5 步并回传连拍帧与日志 |
| B-06 | **旧资产清理待决策**：3 个旧无前缀 GLB 尚未核查引用/清理 | 仓库卫生与运行时加载歧义 | 审查引用后迁移或删除旧文件，并记录变更 |

---

## 6. 给独立审计 Agent 的审计指引

### 6.1 建议优先核验（按风险排序）

1. **骨骼/蒙皮**：解析 13 个成品 GLB 的 skins/nodes，确认 12 vs 15 骨、典韦 `neutral_bone`；检查 JOINTS_0/WEIGHTS_0 权重和与零权重；渲帧或加载到 Three.js 检查极端动作变形。
2. **动画差异**：比对 13 人 5 条 clip 的时长、关键帧时间、旋转/位移数值是否只是复制；抽帧目视区分度。
3. **raw 贴图与 PBR**：核对 raw/成品的 attributes、材质、贴图通道数；目视检查 GPU 回退产出的 13 张贴图是否有瑕疵；审计 `tools_3d/logs/gpu_fix/` 回退逻辑是否只替换光栅、未篡改其他阶段。
4. **音频**：重跑两套 verify 脚本；抽查 manifest 字段与文件字节/sha256；用解码器验证 BGM 循环接缝与编码后响度；真人试听。
5. **目录卫生**：检查 3 个旧 GLB 引用、新旧音频目录是否被客户端 catalog 引用、`git status`/`.gitignore` 是否将 `public/assets` 误纳入追踪；复查 `design/art`、`design/audio` 旧路径引用为零。
6. **全量覆盖**：确认只有 13 位有成品，382 位缺源素材，不存在被误报为全量完成的文档。

### 6.2 关键路径与复核命令（PowerShell）

关键目录（相对工作区根 `E:\google\workspace\js`）：
- raw：`tools_3d/raw_glb/`
- 成品模型：`js-next/apps/client/public/assets/models/heroes/`
- BGM：`js-next/apps/client/public/assets/audio/bgm_v2/`
- SFX：`js-next/apps/client/public/assets/audio/sfx_v2/`
- 生产日志/报告：`tools_3d/logs/`（`gpu_report.json`、`rig_a/`、`rig_b/`、`gpu_fix/`）
- 音频脚本：`tools_audio/sfx/`、`tools_audio/bgm/`
- 规范与文档：`art/`（本报告同目录）

```powershell
$py = 'E:\google\workspace\js\tools_3d\.venv3d\Scripts\python.exe'
$env:PYTHONUTF8 = '1'

# 音频独立校验（SFX 重合成→重编码比 sha256；BGM 349 项检查）
& $py 'E:\google\workspace\js\tools_audio\sfx\verify_output.py'
& $py 'E:\google\workspace\js\tools_audio\bgm\verify_bgm.py'

# 产物清单计数
(Get-ChildItem 'E:\google\workspace\js\tools_3d\raw_glb\hero_*.glb').Count
(Get-ChildItem 'E:\google\workspace\js\js-next\apps\client\public\assets\models\heroes\hero_*.glb').Count
```

预期基线：raw 13 个；成品 `hero_*.glb` 13 个（另有旧无前缀 3 个不在计数内）；SFX verify `VERIFY OK: 38/38`；BGM verify 退出码 0。

### 6.3 审计时请注意区分“已实测”与“未验证”

- **已实测（主代理/脚本复核）**：13 raw 与 13 成品文件盘面清单与字节；成品 GLB 结构/骨骼/动画时长/属性/权重统计（主代理解析脚本）；BGM 9/9 sha256+字节、verify_bgm exit 0；SFX 38/38 文件存在+哈希+字段+verify_output exit 0。
- **代理自报/报告记录**：GPU 回退 96×96 自测数值、耗时；BGM 349 项细分；SFX 合成质量声学指标细节——可复算但未由人耳确认。
- **完全未验证**：渲帧目视（变形/贴图/动作差异）；浏览器与 MuMu 真机加载、朝向、踩地、动画播放；MP3 解码后回环与响度；音色审美；全量 382 将。

---

## 7. 待负责人/创意总监决策事项

1. 12 骨方案是否接受？若必须 15 骨，谁负责改 rig 脚本与重导 13 将？（**2026-12-18 已裁决：必须 15 骨，补骨重绑重导**，执行由整改 Agent 按审计 T-09/T-03 承接；资产版本控制同日裁决采用 Git LFS，见 T-11）
2. 5 条动画时长完全相同是否接受为”首批样例”，还是立即启动分武将差异化动画？（2026-12-18 负责人已裁决：低品阶 BLUE/PURPLE 可复用共享库 + 个人化变体；13 核心中 12 将 GOLD+ 仍须按品阶专属化，见 art-bible §0 第 6 条与审计报告 v1.1）
3. 是否接受纯 PyTorch 回退光栅器产出贴图？是否需要补 NORMAL/metalness 等 PBR 层？
4. 是否接受程序化合成音色作为首版？BGM 循环接缝按哪种方案处理？
5. 旧 3 个无前缀 GLB 与旧音频目录何时清理/迁入 legacy？
6. 382 位武将源素材由谁补齐、按什么顺序（品阶/女将优先）推进？

---

## 8. 变更记录

| 日期 | 版本 | 变更 |
| --- | --- | --- |
| 2026-12-18 | v0.1 | 首版；汇总首批 13 将模型、BGM、SFX 生产与独立复核结果、风险 R-01~R-11、阻塞 B-01~B-06 与审计指引。同日文档统一迁入 `art/`：`art-bible.md`、`sound-bible.md` 从 `design/art/`、`design/audio/` 移入并修正内部相对链接，新增 `README.md` 管理入口。 |
| 2026-12-18 | v0.2 | 登记：独立审计报告 `audits/AUDIT-2026-12-18_美术音频资产独立审计.md` 出具（结论不通过，F-01~F-19 / T-01~T-12，证据归档 `audits/evidence_2026-12-18/`）；负责人裁决低品阶可复用（art-bible v1.1 §0 第 6 条）；建模/立绘以原版立绘为参考做整体美术升级重构（art-bible §0 第 7 条）；原版武将头像/动作数据解包由专项 Agent 进行中（B-03 缓解）；§7 决策事项 2 标注部分裁决。 |
| 2026-12-18 | v0.3 | 登记负责人两项裁决：**补到 15 骨重绑**（B-02 转待执行，art-bible v1.2 §0 第 8 条）；**资产版本控制采用 Git LFS**（R-10 缓解路径确定，审计 T-11）。审计报告同步修订至 v1.2（T-09 升 P0、T-11 细化 LFS 验收）。 |
| 2026-12-18 | v0.4 | 登记解包会话完成（DSH session-1bffed58）：352 头像/12 图鉴/3 加载图落盘 `raw_assets/original_art/`，349 唯一、3 重复组、262 名称推断待确认；B-03 转"参考就绪"；采纳其建议写入 art-bible v1.3 §0 第 9 条（映射先行/高清设定稿先行/三档投入/2D 参考风格锚）；产出执行交接 `ART_REMEDIATION_HANDOFF.md` v1.0；审计修订至 v1.3（附记 + T-01 映射任务）。 |
| 2026-12-18 | v0.5 | 登记二次全量解包完成（同会话新增回合，11:27）：`raw_assets/original_motion_fx/` 全量参考库落盘——2,884 原始 unity3d 包（4,820 AnimationClip/3,784 SkinnedMeshRenderer/2,136 ParticleSystem/462 TrailRenderer）、16,359 PNG、9,823 静态 OBJ、clips.jsonl/catalog/inventory/可复现脚本，29,072 文件约 1.24 GB、零字节 0；B-03 更新为"全量参考就绪"；art-bible v1.4 §0 第 9 条新增动作/特效参考管线与三条约束（未烘焙/OBJ 静态/时长元数据）；审计 v1.4 附记更新、交接文档 v1.1 同步。 |
| 2026-12-18 | v0.6 | **首日必交项完成（主代理实测复核通过，非代理自报）**：① **Phase 0 (T-01 / F-18)**：`art/phase0_face_mapping.csv`（78,798 B，SHA-256 `a697d45604ec...`）、`art/phase0_face_mapping_summary.json`（1,505 B）、`js-next/data/tables/seed/hero-design-cards.json`（594,329 B，SHA-256 `2ba78a0e292a...`，395/395 单一事实源）、`js-next/packages/shared/src/schemas/hero-design-cards.schema.ts`（10,783 B）全部落地；`verify_phase0.py`（exit 0，395/395，269 唯一 faceId、0 重复组违规、FEMALE 50 / MALE 345、70/70 RED+GOD Cut-in/Sting）与 `@js/shared` `typecheck` + `test`（4 文件 / 75 用例）全绿。② **Phase 1 (T-09 / F-11 + T-10 试点 / F-10)**：`tools_3d/rig_and_animate_blender.py` 升级为标准 **15 骨工作契约**（`Pelvis/Spine/Chest/Neck/Head/UpperArm.L/R/Forearm.L/R/Hand.L/R/Thigh.L/R/Shin.L/R`）、增加网格合法性修复与按品阶参数化面数（3000/4500/6500/8500/10000）及贴图降采样（BLUE/PURPLE 512、GOLD+ 1024，零 2048²）；`hero_zhaoyun` 单将冒烟与 `hero_dianwei` 网格修复过关后，完成 13/13 重绑重导；`verify_phase1_glb.py`（exit 0）确认 13/13 全部 15 骨、`neutral_bone=0`、权重和 `[1.0000,1.0000]`、零权重顶点 0、身高 1.950m、脚底 Y=0.0000、POSITION/贴图全库唯一。本轮未 commit/push。 |
| 2026-12-18 | v0.7 | **第二波五路 Swarm 全部完成（主代理全量独立复核通过）**：① **Phase 5 音频整改（T-06 + T-08 / F-07, F-08, F-09, F-13, F-17）**：`tools_audio/bgm/synth_bgm.py` 改用 `ffmpeg libmp3lame` + `align_loop_seam()` 写入 LAME `Info` gapless 标签，全部 7 条循环 BGM 解码后首尾 20ms RMS 差压至 `0.14–2.46 dB`（≤3 dB）、边界跳变 `≤0.00898`（≤0.01）、LUFS `-18.19~-18.88`、`verify_bgm.py` 349/349 PASS + `verify_output.py` 38/38 OK；`cues.ts`/`AudioManager.ts` 切到 `sfx_v2`/`bgm_v2`（WebAudio 无缝循环 + 战斗三层 + Cut-in duck -6 dB）与 395 显式 `HERO_AUDIO_PROFILES`，清理损坏/重复/挪用，根 `assets/manifest.json` 补齐 47 条 v2 登记。② **Phase 4 动作库与 395 显式特效（T-04 + T-05 / F-03, F-04）**：新增 `tools_3d/animation_library.py`（8 兵器家族库 + GOLD+/RED/GOD 专属编排），13 将重导后 `verify_phase1_glb.py` 13/13 PASS、`verify_phase4_anim.py` 确认 66 对 GOLD+ `attack` 旋转均值距离 `0.06338–0.18488`（全 >0.05）且 12/12 时长/拍点唯一、`hero_diaochan` 4 条 clip 个人重音 >0.01；`hero-vfx-profiles.ts` 切换为 395/395 全库唯一显式档案、零中文技能名正则。③ **前端防借图与旧模型迁移（F-01/F-02 代码层 + F-16）**：删除 `resolveArtKey`/`FEMALE_HINT_RE`/`artHueRotate`（`apps/client/src` 内 `hue-rotate` 为 0）、删除 `HeroGlbCache` 回退 `hero_main`、`HeroPreview3D.tsx` 迁移至新 15 骨 `hero_*.glb`（旧 3 GLB 引用为 0）。④ **量产工具与质检清单（T-02/T-03 基础设施 + F-17 + Phase 6 预检）**：落地 `generate_heroes_3d.py`、`prepare_cutouts.py`、`verify_2d_assets.py`、`render_qc_frames.py`（`hero_zhaoyun_qc.png` 冒烟过检）、重生成 `models-manifest.json`（`processed=13`, `9,468,184 B`）与 LFS 预检（预检文档 `phase6_lfs_readiness.md` 已在后续 `f78cf98` 落地后清理）。主代理全仓复测：`pnpm -r typecheck` 3/3、`pnpm --filter @js/client test` 14 文件 74 用例、`pnpm --filter @js/client build` 全部退出码 0。本轮未 commit/push。 |
| 2026-12-18 | v0.8 | **波次三、Phase 6 Git LFS 落地提交与全量 2D 原版参考无人值守量产启动（主控实测复核通过）**：① **Phase 6 工程卫生 & Git LFS（T-11 / F-15 / F-16 终结）**：13/13 核心英雄 5-clip 极限姿态 QC 拼图（`art/qc_renders/hero_*_qc.png`，`1600×764`）齐全；移除 `apps/client/package.json` `prebuild` 并彻底删除 3 个旧无贴图 GLB（磁盘 13/13 `hero_*.glb`）；4 个零引用旧音频目录移出仓库至 `raw_assets/_legacy_audio/`（仅保留 `bgm_v2`/`sfx_v2` 共 47 个 MP3）；完成 Git LFS 配置（`.gitattributes` + `.gitignore` 反排除 `!*.glb/.gltf/.ktx2`）并经负责人批准创建本地提交 **`f78cf98`**（678 files，`git lfs ls-files` 实测 **618 个 LFS 指针**：13 GLB + 47 MP3 + 5 `hero_gen_37` WebP + 553 UI/贴图，`git show HEAD:...hero_main.glb` 验证为标准 LFS 指针；未执行 push/历史重写）。② **手游双轨 2D 规格拍板与本地原版参考生图管线（T-02 / T-07 启动）**：落地 `art-bible.md` v1.5 §0 第 10 条（离线母版 `1024×1536` / `1280×720` PNG 不入包，手游运行时 WebP `680×1024` RED/GOD ≤180 KB、`512×768` BLUE/PURPLE/GOLD ≤120 KB、`256×256` 头像 ≤60 KB、`960×540` RGBA Cut-in ≤160 KB）；部署 `waiNSFWIllustrious_v140.safetensors`（6.46 GB）+ **`IP-Adapter Plus SDXL ViT-H`**（直连 `phase0_face_mapping.csv` 269 名武将原版 `avatars_96/face*.png`），`hero_gen_37`（邓婵玉 ← `face53.png`）经负责人目检对照图 `art/qc_renders/hero_gen_37_ref_compare.png` 与 `verify_2d_assets.py --strict` 双过关后，已启动全量 395 将后台常驻无人值守跑批（`pid=29984`，日志 `tools_2d/batch_2d.log`，`--resume` 逐将落盘，峰值显存 `6.22 GB`）。 |

### v0.9（2026-12-19 11:25 · 165 名将兵器/视角重绘封板 `fe5a830` + Phase 3 GPU/CPU 满载并发启动）
- **2D 规范兵器与全身 UI 闭环**：完成 165 位核心名将及全部 76 个原背身视角武将的规范重绘（含关羽青龙偃月刀、张飞丈八蛇矛、吕布方天画戟、杨戬三尖两刃刀、齐天大圣金箍棒等 100+ 专属词条，参考图内裁 74% 消除绿框），并补抽清零 4 组 pHash 边界冲突。`art/verify_2d_assets.py --strict` 返回 **`Overall Phase 2 Gate: PASS`**（`395/395` 三阶立绘/头像/母版 PNG、`70/70` RED/GOD Cut-in、`pHash min_dist=12, violations=0`）。
- **前端全身展示与测试**：`HeroStagePanel.tsx` 改为无裁切 `object-contain` 全身展示台 + 全屏三阶鉴赏灯箱；`@js/shared`（4/75）、`@js/client`（15/76）与 `client build` 全绿，已本地提交至 `main`（**`fe5a830`**，`714` 文件，未 `git push`）。
- **165 将 2D 审核图板**：16 路 CPU 并行输出 `art/qc_2d_canonical165/`（9 张 T1 网格图 + 6 张 Top-30 旗舰三阶对比图）。
- **Phase 3 3D 全量并发 Swarm**：GPU 单进程 `generate_heroes_3d.py --resume`（382 剩余武将，女性 GOD/RED 优先）+ 后台 **8 路 CPU Blender 5.3 Turbo 守护**（`run_phase3_cpu_turbo.py`，文件锁防冲突 + 每 15 将自动跑 `models-manifest` / `verify_phase1_glb` / `verify_phase4_anim`）已全速运行。

### v1.0（2026-12-19 · 全量 395 将 3D/动画 100% PASS + 原版特效升级 Pro + 75 章全主线/秘境试炼 + MuMu 真机终验通过）
- **Phase 3 & Phase 4 全量 395 将 3D 终结**：RTX 3080 Ti GPU 完成剩余 `382/382` 建模与贴图烘焙，16 路 CPU Blender 5.3 Turbo 完成全量 **`395/395`** 15 骨绑骨与 5-clip 动画导出（`rig_fail=0`）。
  - `verify_phase1_glb.py`：**`395/395 PASS`**（`unique_pos=True | unique_tex=True`，零权重顶点 0，`neutral_bone=0`）。
  - `verify_phase4_anim.py`（归档 `art/phase4_anim_check.txt`）：**`[PASS] All Phase 4 animation machine gates PASSED!`**（GOLD+ 126 将 7,875 对旋转距离 min/median/max = `0.05176 / 0.09544 / 0.20255`）。
- **原版动作/特效升级 Pro 与极清黑屏根治**：
  - 筛选并升级 24 份原版核心战斗特效至 `apps/client/public/assets/vfx/original_pro/*.glb`（2.82 MB），由 `OriginalFxProPlayer.ts` 挂载双层发光/菲涅尔边缘光/动态追踪，并对旗舰必杀放大冲击范围（`1.18x`）与 HDR 辉光（`1.15x`）。
  - 根治 `ultra`/`balanced` 战斗黑屏：修复 `OriginalFxProPlayer.ts` GLSL 零缩放法线与 `pow()` NaN 污染 `<Bloom mipmapBlur />`，并在 `BattleStage.tsx` 补齐 `EffectComposer` `HalfFloatType` 与 `ACES_FILMIC` 色调映射。
- **全量原版进度迁移与玩法深化（75 章 / 450 关）**：
  - `tools_data/migrate_original_progression.py` 从原版 551 张解码表迁齐 70 章主线（含第 3 章《五丈原风云突变》至第 70 章《封印》）+ 5 章可玩秘境试炼（第 71–75 章：《镇妖塔》《地宫探宝》《英雄外传·赤壁》《英雄外传·封神》《无尽幻境》，通关 2-6 解锁），建筑上限扩至 `Lv.30`（武将等级上限 `120`、上阵槽位 `9`）。
  - `CampaignPanel` 升级 4 篇切换（`三国篇 / 封神篇 / 西游终章 / 秘境试炼` + `当前进度` 跳转），`BattleStage` 按篇章动态切换战场氛围/雾效，`NextUnlockCard` 与 `MorePanel` 接入 15 项原版等级开放里程碑。
- **全量测试 & 203.7 MB 完整 APK MuMu 真机终验（PASS）**：
  - `@js/shared`（75/75）、`@js/client typecheck`（0 错）、`@js/client test`（76/76）、`@js/server` campaign/gm 测试（6/6）全绿；打包 395 将 3D + 24 Pro VFX 完整 APK（**`203.7 MB`**）安装至本机 MuMu（`127.0.0.1:16448`）。
  - 真机实测（`ultra` 画质进入 `71-1 镇妖塔·初层试炼`，`art/qc_mumu_final_realm_battle_1~2.png`）：画面 `mean_rgb=[128.0, 130.1, 120.5]` / `[126.1, 116.5, 104.6]`，黑屏占比 **`0.19%–1.15%`**（彻底归零原 64.8% 黑屏），`hero_*.glb` 3/3 + `original_pro/*.glb` **24/24 全部 `200 OK`**，`failed_reqs=0`、`console_errors=0`、`js_exceptions=0`。
