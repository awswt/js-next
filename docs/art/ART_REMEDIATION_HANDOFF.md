# 美术整改与生产交接文档（ART REMEDIATION HANDOFF）

| 项目 | 内容 |
| --- | --- |
| 版本 | v1.1 · 2026-12-18（二次全量解包更新：动作/特效参考库就绪） |
| 适用对象 | 下一个整改/生产 Agent（DSH / Codex / Claude / Antigravity 均可直接接手） |
| 工作区根 | `E:\google\workspace\js`（下文相对路径均基于此；前端仓库根 `js-next/`） |
| 权威依据 | 独立审计 `art/audits/AUDIT_2026-12-18_美术音频资产独立审计.md` **v1.4**（F-01~F-19 / T-01~T-12）＋ `art/art-bible.md` **v1.4** ＋ `art/sound-bible.md` v1.0 ＋ 负责人已裁决口径 |
| 目标 | 按已裁决口径完成 395 将美术/音频整改与持续生产，逐将验收全绿后签收 |
| 证据与复测 | `art/audits/evidence_2026-12-18/`（395 行覆盖 CSV、全部证据 JSON、4 个可复跑审计脚本） |

---

## 0. 已裁决口径（开工前必读，无需再请示）

1. **覆盖**：395 将逐将交付——3 张原画（落地为三阶立绘 `_t1/_t2/_t3`，可按突破节点分批）、头像、战场独立 GLB、5 条 clip 归属、技能特效配置、显式音频档案。名册主键 `js-next/data/tables/seed/heroes.json`（GOD 65 / GOLD 56 / RED 5 / PURPLE 39 / BLUE 230）。
2. **分档复用**：BLUE/PURPLE 可复用共享动作库、特效模板、音频材质层，但每将必须有可辨的个人化变体（节奏/重音/招牌站姿/逐将色彩）；**GOLD 待机+绝技专属，RED/GOD 五条全专属**。**跨将借立绘/借模型一律禁止**（当前 `resolveArtKey` 借图 + `artHueRotate`、`getHeroGlbAssetId` 回退主角模型必须删除）。
3. **骨骼**：不接受 12 骨成品，**补到 15 骨重绑重导**；典韦先修复网格合法性、去除 `neutral_bone`。
4. **资产版本控制**：**Git LFS**（见 Phase 6）。
5. **生产方式**：建模/立绘**以原版立绘为参考做整体美术升级重构**；原版解包产物仅作参考输入，禁止直接入包。原版图分辨率低，**禁止直接作图生 3D 输入或高精贴图源**——先出高清设定稿。
6. **三档投入**（art-bible §0 第 9 条）：重点档（GOD/RED+重点女将）全新高清设定稿→独立建模+专属动作/特效；标准档（其余 GOLD/PURPLE）原版参考精修/重绘+共享骨骼与武器家族动作库+逐将变体；量产档（BLUE）部件库组合批量生成、共享骨架/LOD，**但每将最终 GLB 与贴图必须唯一，禁止整模复用换色**。
7. **女将优先**：同品阶女将优先排产，表演细化预算 1.25×（不突破运行期硬上限）；造型母题与内容边界按 art-bible §4.1（成年、高级表达、禁低俗）。

## 1. 输入盘点（全部已就绪）

### 1.1 原版参考素材（解包已完成，2026-12-18）

位置 `raw_assets/original_art/`（清单 `catalog.json` / `manifest.json`，预览 `contact_sheets/`）：

| 组 | 数量 | 规格 | 用途 |
| --- | ---: | --- | --- |
| `avatars_96/` | 352（349 唯一像素） | 348×96² + 4×128² | 角色脸型/配色/服饰/职业第一层参考 |
| `generalbook_portraits_307x312/` | 12 | 307×312 厚涂半身 | **2D 风格锚参考**（绢本暖金底、朱砂名印、青蓝飘带） |
| `loading_art_1000x600/` | 3 | 1000×600 | 仅氛围参考（带 Logo/活动 UI，非干净原画） |

关键事实：
- 3 组完全重复头像：`face0=face2002`、`face2043=face2213`、`face254=face52`——**映射时不得二次分配**。
- `catalog.json` 每条含 `face_id / png / rgba_sha256 / dhash64 / mapped_primary_name / mapped_names / template_rows`；**262 张**已按 `general_templates.icon / 2 = face_id` 推断关联名称（数据推断，**须人工逐张确认**），**90 张**为通用士兵/怪物/神兽/皮肤变体。
- APK 内无更高分辨率独立立绘；**动作/特效数据已在二次全量解包中就绪**（见 1.1b），但为 Unity 原始包形态、未烘焙可播放文件——动作库仍须按武器家族自建，原版动作仅作编排参考。

### 1.1b 全量动作/特效参考库（二次解包，2026-12-18 11:27）

位置 `raw_assets/original_motion_fx/`（使用说明见其 `README.md`；可复现脚本 `extract_original_motion_fx.py`，UnityPy 1.25.4，约 100 s）：

| 产物 | 数量 | 大小 | 用途与限制 |
| --- | ---: | ---: | --- |
| `bundles/` | 2,884 个 `.unity3d` 原样副本 | 335 MB | **动作/特效权威参考**：完整骨骼曲线、蒙皮、粒子、材质引用；用 AssetRipper/AssetStudio/老版本 Unity 打开与二次导出 |
| `textures/` | 16,359 张 PNG | 429 MB | 全部 Texture2D（角色/粒子/序列帧/UI/场景）；**序列帧图集未拼接**；4 个字体纹理无像素（16,359/16,363） |
| `models/` | 9,823 个 OBJ | 553 MB | **仅静态造型参考**（轮廓/部件/武器比例/面数），无蒙皮权重、无动画，不得作绑骨输入 |
| `clips.jsonl` | 4,820 条 AnimationClip 元数据 | 1.9 MB | bundle/clip 名/采样率/曲线数；**duration 统一 1.0 s 为元数据口径，非实际节奏** |
| `catalog.json` / `inventory_all_bundles.json` | 逐包索引/对象计数 | 8.5/0.9 MB | 按角色/包名定位原始包、贴图、模型、动作 |

重点目录：`battle/` 850 包（3,197 条动作：attack01/02、damage、stand、jump、dead、施法、Buff/Debuff、技能命中特效；1,267 套新版粒子+314 套拖尾）、`char_model/` 8 个走路模型（hero1–4_walk / heroine1–4_walk，run/dead/stand @30fps，Bip001 骨骼）、`teamfight/` cannonball/cannonfire/cannonhit、`campaign/` 103、`capital0/` 128、`spirit/` 14。命名：`textures/<bundle路径>/<纹理名>.png`、`models/<bundle路径>/<序号>_<网格名>.obj`；重名自动 `_2/_3` 后缀。
校验：29,066 个资产文件零字节 0；PNG 全数 Pillow 校验；500 OBJ 抽样有效（审计复核总量 29,072 文件 ≈1.24 GB）。
**红线：原始包/动画/贴图仅作参照，禁止直接入包；需要可播放参考时先烘焙转换（AssetRipper/AssetStudio → FBX/GLB），本轮未做。**

### 1.2 现有生产资产与已知缺陷（整改对象）

| 资产 | 现状 | 必改缺陷（审计编号） |
| --- | --- | --- |
| 13 张立绘/头像/Cut-in | 768×1024 / 384² / 768×288 | 规格不符（F-12）；382 将借图+色相旋转（F-01）；`_t2/_t3` 0 文件（F-05）；Cut-in 仅 5/70（F-06） |
| 13 个 `hero_*.glb` | ~10k 面、12 骨、2048² WebP、5 clip | 12→15 骨（F-11）；贴图降 512/1024（F-10）；动画模板化、周瑜 attack≡主角（F-03） |
| 旧 3 GLB（diaochan/yunce/zhaoyun） | 无贴图无骨骼 | **仍被 `HeroPreview3D.tsx` 引用**（F-16），先迁移舞台再清理 |
| 音频旧库 93 条 | `cues.ts` 现役 | `pass.mp3`/`pickup.mp3` 损坏（F-09）；2 对字节重复+2 对近重复（F-08）；语义挪用（F-08） |
| 新音频包 sfx_v2 38 + bgm_v2 9 | 哈希/响度已验证达标 | **未接线**（F-07）；BGM 循环接缝落差 22–47 dB（F-13） |
| 特效 | 13 签名档+正则派生 | 全库仅 36 profile、零个人色彩（F-04） |
| git | `assets/` 被 `.gitignore:38` 忽略 | 模型/音频全部未跟踪（F-15）→ LFS |

### 1.3 工具链与环境（无需重装）

- GPU 建模 venv：`tools_3d\.venv3d\Scripts\python.exe`（torch 2.9.1+cu128、Hunyuan3D 权重已在 `tools_3d\models\`，无需联网）
- **本机 GPU 必须走 sm_86 回退补丁**：`tools_3d\logs\gpu_fix\{hy3d_raster_fallback.py, run_gen_patched.py}`（预编译 kernel 仅 sm_120，RTX 3080 Ti 为 sm_86；运行时替换 rasterize/interpolate，不改 venv/源码）
- Blender 5.3：`C:\Program Files\Blender Foundation\Blender 5.3\blender.exe`；rig 脚本 `tools_3d\rig_and_animate_blender.py`
- 音频脚本：`tools_audio\sfx\`（synth/verify）、`tools_audio\bgm\`（synth/verify）；审计用 Python `C:\Python313\python.exe`（已装 imagehash/imageio-ffmpeg/pyloudnorm/zstandard）
- 前端：`js-next` pnpm 工作区；权威后端 3001 已常驻（395 将/415 技能）
- Android：JDK21 `C:\Users\Administrator\.jdks\jdk-21.0.13.1+2`（**勿用 GraalVM**）；MuMu adb `E:\Program Files\Netease\MuMu\nx_device\12.0\shell\adb.exe`，设备 `127.0.0.1:16448`

## 2. 硬件并发红线（严禁违规多开）

| 任务 | 最大并发 | 说明 |
| --- | --- | --- |
| GPU 图生 3D + PBR 贴图 | **严格 1 进程** | 几何 ~4.5 GB、贴图峰值 7–10 GB 显存（12 GB 卡），双开必 OOM |
| CPU 抠图 rembg | 4–6 | 可提前并行备料 |
| Blender 绑骨/动画烘焙 | 6–8 进程 | 单实例 0.5–1 GB 内存；GPU 每出一个 raw 立即接力 |
| 前端/音频/真机验收 | 1 专用 Agent | 与建模全程并行 |
| 2D 设定稿/立绘生成 | 视工具而定 | 若用本地 GPU 生图，**必须与 3D GPU 进程互斥排程**；用外部 API 则可并行 |

推荐编排：**Agent A**（数据/映射/2D 总监）＋ **Agent B**（GPU 独占建模）＋ **Agent C/D**（Blender 绑骨×2）＋ **Agent E**（前端/音频/真机）。

## 3. 阶段计划（对应审计 T-01~T-12）

```
Phase 0 (T-01) 映射+设计卡+音频档案 ──┬─→ Phase 2 (T-02/T-07) 2D 三阶立绘/头像/Cut-in
                                      ├─→ Phase 3 (T-03) 3D 量产 ─→ Phase 4 (T-04/T-05) 动作库+特效档案
Phase 1 (T-09) 15骨基线+13将重导 ─────┘                                    │
Phase 5 (T-06/T-08) 音频接线+接缝 ──────────────────────────────────────────┤
Phase 6 (T-11) LFS+清单+清理 ←──────────────────────────────────────────────┤
Phase 7 (T-12) 真机验收+395行签收 ←─────────────────────────────────────────┘
```

### Phase 0 · 映射与设计卡（T-01，一切的前置）

**产出**：`js-next/data/tables/seed/hero-design-cards.json` —— 395 条、与 `heroes.json` 主键对齐的**单一事实源**（美术设计卡 + 音频档案共用一份，sound-bible §8.1）。

每条字段（缺字段不得开工）：
`heroId / quality / genderProfile(FEMALE|MALE，人工判定禁正则) / weaponFamily(blade|spear|halberd|bow|fan|dance|twin|decree) / faction / faceId(原版映射，可空但须注明原因) / referencePngs[] / viewTag / postureTag / moodTag / weaponHand / silhouetteHook / hosiery+footwear(女将必填) / cutinView(RED/GOD必填) / stageCamera / animationNotes(5 clip 个人化重音) / audioProfile{personaPalette, motifId, cutinStingId(RED/GOD必填), ultimateBurstId, voiceHint}`

步骤：
1. 用 `catalog.json` 生成 395→face 初始映射（262 条推断关联逐张人工确认，对照 `contact_sheets/`；90 张通用图按职业/阵营指派或标 `faceId=null`；3 组重复头像只分配一次）。可用 `original_motion_fx/catalog.json` 按角色/包名定位 battle 包（如 `battle/zhaoyun01` 含 attack01/attack02/damage/stand/jump/dead）辅助武器家族与姿态确认。
2. 逐将填设计卡：同品阶同武器家族相邻将 `viewTag+postureTag+moodTag` 至少 2 项不同；`FRONTAL_SYMMETRIC` 同页最多 1 人；女将按 §4.1 母题与剪影记忆点。
3. 音频档案按 sound-bible §4.3：`motifId` 同品阶同家族不重复；RED/GOD 与核心女将专属动机。
4. 代码侧切换准备：`hero-visuals.ts` / `hero-vfx-profiles.ts` / `cues.ts` 后续一律读此文件，删除名字正则与技能名正则分支。

**验收**：395/395 字段齐全；映射确认记录（confirmed/inferred-rejected/generic）可追溯；`hero_coverage.csv` 逐行可对账。

### Phase 1 · 15 骨基线与 13 将重导（T-09，P0，先于量产）

1. 修改 `rig_and_animate_blender.py`：现脚本 docstring 写 15 实际只建 12 骨。**15 骨工作契约**＝现有 12 骨（Pelvis/Spine/Chest/Head/UpperArm.L/R/Forearm.L/R/Thigh.L/R/Shin.L/R）＋ `Neck` ＋ `Hand.L` ＋ `Hand.R`（Head 挂 Neck 下，Hand 挂 Forearm 下；如上游交接另有定义以其为准，开工时在 STATUS_REPORT 登记最终命名）。clip 名 `idle/attack/ultimate/hit/die` 不变，前端 AnimationMixer 按 clip 消费无需改码。
2. 典韦：修复 Blender 报 `Mesh ... is not valid` 的网格（清理退化面/非流形），重绑后确认导出**无 `neutral_bone`**。
3. 导出参数同步整改（T-10 试点）：贴图按品阶降采样（BLUE/PURPLE 512、GOLD+ 1024，RED/GOD 可加 512 遮罩），**禁止 2048²**；面数按品阶上限参数化（现脚本固定 18000，需改为 BLUE 3000 / PURPLE 4500 / GOLD 6500 / RED 8500 / GOD 10000）。
4. 13 将重绑重导（Blender 6–8 并发）：
```powershell
& "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" --background --python E:\google\workspace\js\tools_3d\rig_and_animate_blender.py -- hero_main hero_guanyu hero_zhangfei hero_dianwei hero_diaochan hero_zhaoyun hero_zhugeliang
# 另一进程并行其余 6 将
```
5. 每将渲帧抽检 5 条 clip 极限姿态（Blender 渲帧或 three.js 离线截帧），查肩/髋/裙摆穿模；重导后关键帧时长变化同步前端演出拍点与 `cues.ts` delayMs。

**验收**：15 骨命名齐全；权重和=1、零权重顶点=0；5 clip 齐全；贴图/面数/体积在品阶预算内；身高 1.95 m、脚底 Y≈0、正面 +Z；渲帧无撕裂穿模。复测：`audit_bgm_fix.py` 中 skin/anim 方法或 `audit_all.py`。

### Phase 2 · 2D 三阶立绘/头像/Cut-in（T-02/T-07）

管线（逐将）：**原版参考（face+图鉴风格）→ 高清设定稿（主视图正面半身/全身；重点档加三视图）→ `_t1` → `_t2/_t3`（≥3 项变化）→ 头像裁切 → Cut-in（RED/GOD）**。

| 资产 | 规格 | 预算 |
| --- | --- | --- |
| `_t1/_t2/_t3` | 1024×1536 WebP q80–85 sRGB，全身不截断（头顶发饰到鞋跟） | ≤350 KB（t1）/ ≤400 KB（t2/t3） |
| 头像 | 256×256 WebP q85，由本将 `_t1` 无损裁切 | ≤60 KB |
| Cut-in | 1280×720 RGBA WebP，脸部中央 60% 安全区，独立视角（禁立绘裁切放大） | ≤300 KB，70 张（RED 5+GOD 65） |

- 风格：总锚 art-bible §1 ＋ 2D 参考锚 §0 第 9 条（绢本暖金底、朱砂名印、青蓝飘带与云气动势的国风玄幻厚涂）；女将 §4.1 母题；三阶递进 §4.1.6。
- 排产：女将优先、品阶权重（GOD/RED→GOLD→PURPLE→BLUE），每批 20–40 将，批批验收。
- **代码切换顺序（重要）**：先新增 `_t1` 文件 → 切换 `getHeroPortraitUrl*` 读设计卡/`_t1` → 再退役旧 `<heroId>.webp`；**客户端切换前不得批量重命名旧文件**（art-bible §5.1）。同步删除 `resolveArtKey` 跨将借图与 `artHueRotate`（`HeroStagePanel.tsx`、`BattleCutin.tsx`、`kit.tsx` 的 hue-rotate）。
- 为 Phase 3 备料：每将 `_t1` 出抠图 `tools_3d/cutouts/<heroId>.png`（768×768 RGBA，1.18× 安全系数居中，发饰/鞋跟完整；rembg 4–6 并发）。

**验收**：395×3 文件存在且规格达标；任意两将立绘 pHash 距离 >10（含镜像，用 `imagehash`）；tier2/3 URL 200；Cut-in 70/70 且与主立绘非裁切关系；头像 256²。

### Phase 3 · 3D 量产（T-03）

1. 扩展 `generate_13_heroes_3d.py` 为全量驱动：输入清单读 `heroes.json`+设计卡，按品阶传面数/贴图参数，支持断点续跑与指定 ID（现硬编码 13 人）。
2. **GPU 严格单进程**，走 sm_86 回退：
```powershell
& E:\google\workspace\js\tools_3d\.venv3d\Scripts\python.exe E:\google\workspace\js\tools_3d\logs\gpu_fix\run_gen_patched.py <heroId...>
# 先单将冒烟（40–70s 出 raw），再按批顺序推进；raw 落 tools_3d/raw_glb/<heroId>.glb
```
3. Blender 绑骨 6–8 并发接力（Phase 1 的 15 骨脚本），导出 `js-next/apps/client/public/assets/models/heroes/<heroId>.glb`。
4. 量产档（BLUE 230）：可建共享部件库（头饰/武器/甲片/配色）组合生成，共享骨架与 LOD，但**每将最终 GLB 的 POSITION 哈希与贴图像素哈希必须全库唯一**；禁止整模换色顶替。
5. 代码侧：删除 `HeroGlbCache.getHeroGlbAssetId` 的非核心回退（一律按 `<heroId>.glb` 加载）；`HeroPreview3D.tsx` 舞台迁移到新模型（废 `HERO_GLB_MAP`）→ 引用清零后删除旧 3 GLB（F-16/B-06）。

**验收**：395 个 GLB；几何/贴图哈希全库唯一（`audit_all.py` 的 glb_dup_groups 为空）；品阶面数/贴图/体积预算（BLUE 0.5–1.0 MB … GOD 2.5–3.5 MB）；15 骨 5 clip；单将贴图解码内存 ≤§5.4（512²≈1.3 MB、1024²≈5.3 MB 含 mip，达标）。

### Phase 4 · 动作库与特效档案（T-04/T-05）

**动作**：
1. 按 8 大武器家族建共享动作库（每族 5 条 base clip）。编排参考：原版图像姿态 + 设计卡 animationNotes + **全量库原版动作**（`clips.jsonl`/`catalog.json` 定位 battle/ 包，AssetRipper/AssetStudio 导出参考 FBX/GLB；clips 时长 1.0 s 为元数据口径，实际节奏以原包曲线为准；原版为 2D 时代低模动作，retarget 到 15 骨需清理，禁止直接入包）。
2. BLUE/PURPLE：库 + 逐将变体参数（节奏±、重音帧、招牌站姿），idle 必须带出 postureTag；hit/die 去全员同一后仰。
3. GOLD：idle+ultimate 专属编排；RED/GOD：5 条全专属（入场/胜利 clip 须先与前端约定 clip 名）。
4. 写入各将 GLB（重导或动画追加工艺由执行侧定，保持 Phase 1 验收不回退）。

**特效**：
1. 以设计卡生成 **395 条显式 VFX 档案**（个人色板＝阵营主色+个人色相/动机偏移、sigil、拓扑、节奏、ultTrauma/cameraZoom 按品阶），替换 `getHeroVfxProfile` 的正则派生；共享纹理图集保留。特效设计可参考全量库原版 ParticleSystem/TrailRenderer 参数与特效贴图（battle/ 1,267 套粒子+314 套拖尾、teamfight/ cannonfire/cannonhit；序列帧需自行拼接图集）。
2. 品阶演出按 art-bible §2.4（粒子基准 12/18/28/44/64、底座/光环/Cut-in 规则）；13 签名档中 GOLD+ 的 normalKind 重叠（heavy_cleave×3、thunder_strike×2、arrow_bolt×2）做编排差异化。
3. 可读性红线：特效不盖脸/血条/飘字，锁敌标起手即现（§2.1–2.2）。

**验收（机检）**：GOLD+ 任意两将 attack 旋转通道均值距离 >0.05 且时长/关键拍点不同（方法见 `rotation_only_stats.json`）；BLUE/PURPLE 至少 1 条 clip 有可检个人化重音（相对库 base ≥1 通道差 >0.01）且变体参数不全同；395 显式 VFX 档案、无技能名正则分支、任意两将完整 profile 元组不全同、同族同档相邻将 ≥2 项不同。

### Phase 5 · 音频接线与修复（T-06/T-08）

1. **替换损坏文件**：`ui.success`/`ui.click` 改用 `sfx_v2/ui_success.mp3`、`ui_click.mp3`（旧 `pass.mp3`/`pickup.mp3` 仅 522 B 已损坏，退役）。
2. **cues.ts 档案驱动**：`SFX_CATALOG` 切到 `sfx_v2/`（manifest 已备 `legacyAliases` 18 条 + `aliases` + `external` victory/defeat→bgm_v2 stingers）；`BGM_CATALOG` 补 `bgm.battle` 三层与 stingers；395 将按 `hero-design-cards.json` 的 audioProfile 解析三段 cue（起手→爆发→命中），删除 13 人 switch 与技能名正则兜底。
3. **语义挪用修复**：`ui.error` 用 `sfx_v2/ui_error.mp3`；`STUN_SKIP`→`battle.stun`（两处映射统一）；`DEFEATED_BY_DOT`→`battle.dot`；补 block/debuff/death 事件消费（sound-bible §4.2）。
4. **BGM 接缝重制**：重渲染使尾首能量匹配或交叉淡化，**解码后首尾 20 ms RMS 差 ≤3 dB**、边界跳变 ≤0.01；循环方案改 WebAudio 样本级循环或带 LAME gapless 标签重编码（现无 Info 标签，html5 循环有 30–52 ms 编码间隙）；Cut-in duck −6 dB（80 ms 入/250 ms 恢复）。
5. 复测：解码后 LUFS −18±1（BGM）、True Peak ≤−1 dBTP、−3 dBFS 档编码后峰值余量；并发/内存按 sound-bible §6（全局 24、同键 ≤4、UI 独立小池）。
6. 根 `assets/manifest.json` 登记 v2 全部 47 文件（现 audio 计数 93≠磁盘 142）。

**验收**：395/395 三段 cue 解析无默认兜底；损坏/重复/挪用清零；`verify_output.py`/`verify_bgm.py` exit 0 ＋ 审计解码复测（`audit_followup.py`/`audit_bgm_fix.py`）达标。

### Phase 6 · LFS 与工程卫生（T-11）

顺序（**先配 LFS 再解除忽略**，避免大文件进普通对象）：
```powershell
Set-Location E:\google\workspace\js\js-next
git lfs install
# .gitattributes 追加（路径限定）：
#   apps/client/public/assets/** filter=lfs diff=lfs merge=lfs -text
#   apps/client/public/anime-heroes/** filter=lfs diff=lfs merge=lfs -text
# 删除 .gitignore 第 38 行 apps/client/public/assets/
git add .gitattributes .gitignore apps/client/public/assets apps/client/public/anime-heroes
git commit -m "assets: track production art/audio via Git LFS"
git lfs ls-files   # 计数与磁盘一致
```
- 范围＝客户端最终资产（assets/ + anime-heroes/）；中间产物（tools_3d、raw_assets，含原版参考）在 js-next 仓库之外，天然不入库。
- 已跟踪的 39 个 anime-heroes webp 如需迁 LFS 历史（`git lfs migrate import`）会重写历史，**须负责人批准后执行**，默认只对新资产生效。
- 验证：fresh clone + `git lfs pull` 后 sha256 与磁盘逐字节一致；仓库内为指针文件。
- 清单治理：`models-manifest.json` 重生成（现 processed:0 空清单）；根 manifest 与磁盘 100% 对账；旧音频目录（battle_sound/ui_sound/bgm_capital/bgm_campaign）引用核查后迁 `_legacy/`。
- `pnpm typecheck`、`pnpm --filter @js/client test` 全绿。

### Phase 7 · 真机验收与签收（T-12）

```powershell
Set-Location E:\google\workspace\js\js-next
pnpm --filter @js/client build
pnpm --filter @js/client run android:sync
$env:JAVA_HOME = "C:\Users\Administrator\.jdks\jdk-21.0.13.1+2"; $env:PATH = "$env:JAVA_HOME\bin;$env:PATH"
Set-Location apps\client\android; .\gradlew.bat assembleDebug --no-daemon
$adb = "E:\Program Files\Netease\MuMu\nx_device\12.0\shell\adb.exe"
& $adb -s 127.0.0.1:16448 reverse tcp:3001 tcp:3001
& $adb -s 127.0.0.1:16448 install -r app\build\outputs\apk\debug\app-debug.apk
& $adb -s 127.0.0.1:16448 shell am start -n com.jiangshen.game/.MainActivity
```
- 5 帧连拍：列阵待机 / 近战普攻 / 远程普攻 / Cut-in 斜切 / Cut-in 退场后 3D 爆发；无白屏/朝反/木头人/卡片、零 JS 报错；模型面向 +X/−X、踩地不悬空。
- 音频：屏幕录制 + AudioManager cue 时间戳日志对照 5 节点；1x/2x/3x 倍速与跳过战斗无残留叠音；AAudio 双流活跃。
- 抽样：每批 ≥3 不同品阶 + ≥2 女将（MuMu + 桌面 1440×900）。
- **签收门禁**：395 行逐将验收记录（heroId/品阶/设计卡/立绘三阶/GLB 面数体积/5 clip/特效档案/Cut-in/音频档案/结论）全绿；品阶总额对账（RED 5+GOD 65=70 Cut-in）；审计脚本复跑无回归。

## 4. 机检验收阈值速查

| 项 | 阈值 | 工具 |
| --- | --- | --- |
| 立绘跨将唯一 | pHash 距离 >10（含镜像） | imagehash |
| GLB 唯一 | POSITION sha + 贴图像素 sha 全库无重复 | audit_all.py |
| 骨骼/蒙皮 | 15 骨；权重和=1；零权重=0；无 neutral_bone | audit_bgm_fix.py |
| 动作差异 | GOLD+ attack 旋转均值距离 >0.05 且拍点不同；低档 ≥1 通道 >0.01 个人重音 | rotation_only_stats 方法 |
| 特效 | 395 显式档案；任意两将元组不全同 | vfx_groups 复算 |
| 音频 | 395 档案三段 cue；接缝首尾 20ms RMS 差 ≤3dB；LUFS/TP 达标 | audit_followup/bgm_fix |
| 2D/3D 规格 | 尺寸/格式/体积/面数按品阶预算表 | audit_all.py |
| LFS | lfs ls-files 计数一致；clone+pull sha256 一致 | git |
| 运行时 | typecheck/test 绿；MuMu 5 帧；零 JS 报错 | pnpm/adb |

## 5. 风险与坑（先读再干）

1. **GPU 双开必 OOM**；贴图阶段峰值 7–10 GB。显存紧张可降 `max_facenum` 或分批 4–5 将。
2. **sm_86 回退补丁是必需路径**，不是可选项；不要改 venv/源码，沿用运行时补丁并留痕。
3. Blender 热力绑骨对非法网格会报警并产生 `neutral_bone`（典韦教训）；距离权重兜底大幅动作可能穿模——**渲帧抽检不可省**。
4. MP3 编码延迟 ~1105 样本：循环曲必须 gapless 标签或样本级循环，否则每圈 26–50 ms 间隙。
5. 旧立绘**先切代码再退役旧名**，禁止提前批量重命名（§5.1）。
6. LFS 先配后解忽略；历史迁移须批准。
7. 原版素材仅参考，**直接入包＝违规**（风格/版权/分辨率三重问题）。
8. 后端 3001 已常驻，勿重复拉起；MuMu 用 JDK21 而非 GraalVM。
9. 规范正文/验收口径改动**先提案后落盘**（art/README 规则 2）；小勘误直接改并在 STATUS_REPORT 变更记录登记。
10. **全量参考库边界**：OBJ 无蒙皮/动画，不得作绑骨输入；`clips.jsonl` 是元数据非烘焙结果（时长统一 1.0 s）；序列帧图集未拼接；4 个字体纹理无像素；旧版粒子组件需老版本 Unity 才能打开；原始包/动画/贴图仅参考，直接入包＝违规。

## 6. 汇报与闭环纪律

- 每批交付更新 `art/STATUS_REPORT.md`（进度/风险/阻塞）＋ 批次验收 CSV ＋ 证据（命令、退出码、字节数、SHA-256）；代理自报未经复核的标注"代理自报"。
- 审计闭环：整改完成项按 `F-xx / T-xx` 编号回写审计报告附记或新增复核记录，证据归档 `art/audits/`。
- 复测入口：
```powershell
$py = 'C:\Python313\python.exe'; $env:PYTHONUTF8 = '1'
$ev = 'E:\google\workspace\js\art\audits\evidence_2026-12-18'
& $py "$ev\audit_all.py"; & $py "$ev\audit_followup.py"; & $py "$ev\audit_bgm_fix.py"
& $py E:\google\workspace\js\tools_audio\sfx\verify_output.py
& $py E:\google\workspace\js\tools_audio\bgm\verify_bgm.py
```

## 7. 版本记录

| 日期 | 版本 | 变更 |
| --- | --- | --- |
| 2026-12-18 | v1.0 | 首版：依据审计 v1.3、art-bible v1.3、sound-bible v1.0 与负责人全部裁决（分档复用/15 骨/LFS/原版参考升级重构），整合解包会话结论（352 头像/262 映射/高清设定稿先行/三档投入），产出 Phase 0–7 可执行计划、机检阈值与汇报纪律 |
| 2026-12-18 | v1.1 | 二次全量解包更新：新增 §1.1b 全量动作/特效参考库（2,884 包/4,820 动作/16,359 贴图/9,823 OBJ，约 1.24 GB）与使用约束；Phase 0 映射辅以 battle 包索引；Phase 4 动作编排/特效设计接入原版参考（烘焙转换前置、禁直接入包）；风险清单新增第 10 条。对齐审计 v1.4 / art-bible v1.4 / STATUS_REPORT v0.5 |
