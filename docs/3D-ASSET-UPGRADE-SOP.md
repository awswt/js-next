# 《将神》重制版（js-next）3D 美术资产精细化升级落地 SOP

> **文档状态**：v1.1（2026-12-28 复核修订版，替代 v1.0）
> **适用项目**：`E:\google\workspace\js\js-next`（Three.js 0.187 + React Three Fiber + Capacitor Android WebView 110）
> **源资产库**：`E:\google\workspace\js\raw_assets\original_motion_fx_baked\`（只读源，严禁直接修改）
> **上游规范（必须同时遵守）**：`docs/memory/DECISIONS.md` ADR-20261226-05（极致原模翻新唯一路线）、`docs/art/ASSET-COMPRESSION-AND-LOADING-NORM.md`（R4-Art 压缩与按需释放定稿）、`docs/art/hero-visual-pipeline.md`（索引唯一事实来源）、`docs/ART_DIRECTION.md` §4（三渲二）、`docs/AGENTS.md` §2 / §5.6（无单不开工、单包串行）
> **核心原则**：本地免费工具链（每个模型/插件在 `00_config/tool_licenses.json` 登记许可证，**研究许可不进生产产物**）；零手工 3D 建模/调参；100% 保留原版骨骼与战斗动作；人工仅负责“准备模型包”与“看图点击通过/打回”。

## 0. v1.1 相对 v1.0 的修订摘要

| # | 主题 | v1.0 写法 | v1.1 修订（依据） |
| :--: | --- | --- | --- |
| 1 | 压缩口径 | M2.7 启用 `meshopt` 几何/动画压缩 + `prune` | 对齐 `ASSET-COMPRESSION-AND-LOADING-NORM.md`：`--compress false` **禁用 Draco/Meshopt**、`--join/--flatten/--instance/--palette/--simplify false`、全 WebP；用仓库内 `@gltf-transform/cli@4.5.1`（5 个单测断言无 `EXT_meshopt_compression`，客户端无 `MeshoptDecoder`） |
| 2 | 轨道 B | M4：Hunyuan3D/TRELLIS + UniRig 重建模/重绑骨 | **整章废止**（ADR-20261226-05 已用「极致原模翻新」替代 Hunyuan3D 从零建模 + 15 骨重绑）；“原模太简陋”改为 A 档重跑或另立 ADR |
| 3 | 贴图档位 | 角色 1024²、场景 2048² 全量 4 张 PBR | 四档 A/B/C/D（§5.2）+ 同屏显存 ≤96MB、`models/` ≤600MB 硬预算 |
| 4 | 贴图去重 | 按 `<asset_id>/<tex>` 缓存 | 按 `sha1(源图字节)` 全局去重（实测 6,450 条 image 引用 → 1,502 张唯一图，重复 76.7%） |
| 5 | 范围 | 直接把 362+415 共 777 个当升级主体 | 先与 16 批次 / 线上现状对账（M1.2），只对 `CANDIDATE` 执行，禁止覆盖已翻新资产 |
| 6 | 分桶 | “4 个分桶”实际列了 5 类 | 六桶可脚本判定（§4.1），总和严格 3,533 |
| 7 | 尺寸规则 | 写死 1024×1024 / 2048×2048 | 保持纵横比，长边 = `clamp(原图长边×4, 128, 档位上限)`，两边取 4 的倍数 |
| 8 | PBR 模型 | CHORD 首选、Marigold 备选 | **Comfy Tatami**（Apache-2.0）首选 + 启发式金属度；Marigold V2 兜底；CHORD 为 Research-Only，仅研究对照、禁入生产 |
| 9 | 回归校验 | M2.8 四项 | 12 项断言（骨骼层级/通道数/权重/包围盒/材质/NaN/扩展等） |
| 10 | 上线 | 拷 GLB + `pnpm run android:apk` | 索引重建 + 哈希/契约回归 + 真实可用命令（§8） |
| 11 | 验收台 | 新建 `05_qa_gallery/index.html` | 优先复用既有 `http://127.0.0.1:8765` 验收台；独立页二选一 |
| 12 | 文档归口 | 无索引、无任务单 | 已登记 `docs/art/README.md`；开工前须在 `docs/plans/` 落任务单 |

## 1. 现状基线与责任分工

### 1.1 本机硬件与工具基线（2026-12-28 实测）

| 检查项 | 本机实测 | 管线约束与利用方式 |
| --- | --- | --- |
| **GPU / 显存** | NVIDIA GeForce RTX 3080 Ti（`vram_total` 12,884,377,600 B ≈ 12.0 GB，探测时空闲约 11.6 GB） | 单进程串行跑 ComfyUI；PBR 模型（Tatami 需 Qwen-Image-Edit-2509 底模约 19 GB）依靠 96 GB 内存自动 offload |
| **系统内存** | 95.9 GB（32 逻辑线程） | 支持大模型 CPU Offload 与多进程 Blender 批处理 |
| **磁盘空间** | `F:` 剩余 930.9 GB；`E:` 剩余 87.4 GB | 大模型、ComfyUI 缓存、中间贴图与渲染图统一落 `F:` 盘 |
| **Blender** | 5.3.1（`C:\Program Files\Blender Foundation\Blender 5.3\blender.exe`） | 全程无头命令行（`-b --python`），不打开 GUI |
| **ComfyUI** | 0.50.0，`http://127.0.0.1:8188` 在线（`/system_stats` 200，templates 0.11.145）；安装目录 `F:\Comfy-Desktop\ComfyUI-Installs\ComfyUI\ComfyUI`；`custom_nodes` = `F:\Comfy-Desktop\ComfyUI-Installs\ComfyUI\ComfyUI\custom_nodes`（当前仅示例文件）；模型根 `F:\Comfy-Desktop\ComfyUI-Shared\models`（由 extra-model-paths 挂载）；`upscale_models\` 为空；`diffusion_models\krea2_turbo_fp8_scaled.safetensors` 12.5 GB | 超分模型放 `F:\Comfy-Desktop\ComfyUI-Shared\models\upscale_models\`；`object_info` 原生已有 `UpscaleModelLoader` / `ImageUpscaleWithModel` / `MarigoldV2PostProcess` 等节点（`Hunyuan3Dv2*` / `Trellis2*` 节点因 M4 废止不启用） |
| **Node / pnpm** | node v22.23.2，pnpm 11.25.0；`@gltf-transform/cli@4.5.1` 已在 `js-next\node_modules`（**无**全局 `gltf-transform` 命令） | 统一用 `node E:\google\workspace\js\js-next\node_modules\@gltf-transform\cli\bin\cli.js`，禁止另装版本 |
| **源 3D 资产** | `manifest.json` 索引 **3,533 个 GLB**（978.3 MB，校验 0 失败） | 见 §1.2 |
| **源贴图** | 1,858 / 3,533 个 GLB 含贴图；6,450 条 image 引用 → **1,502 张唯一 PNG**；宽度中位 128 px；角色桶非方图 ≥15% | 见 §5.2 |
| **线上 models 目录** | 711 文件 / 331.0 MB | 见 §1.3 |
| **真机终端** | MuMu 12 adb 目标 `127.0.0.1:16448`（adb：`E:\Program Files\Netease\MuMu\nx_main\adb.exe`）；**当前未启动（端口拒绝连接属正常）**；WebView 110，视口 640×360 CSS px，`DPR=3` | 必须先 `pwsh -File E:\google\workspace\js\start-dev-mumu.ps1` 拉起（含 `adb reverse`） |

### 1.2 源资产基线（`manifest.json` 实测）

| 指标 | 数值 | 关键说明 |
| --- | ---: | --- |
| GLB 总数 | 3,533 | 全部自包含、无外部 uri；`clipsTotal` 15,800（骨骼 clip 1,211 + 对象轨道 14,589） |
| `rig=armature` 且有 clip | 362 | 1,211 条 clip，中位顶点 950，最大 25,011。**不等于“362 个角色”**：battle 219 / campaign 71 / capital0 29 / char_model 15 / spirit 10 / teamfight 6 / yabiao 6 / nation_war 4 / maze 2；其中 clips≥3 的 171 个 |
| `rig=armature` 无 clip | 134 | 含 58,673 顶点的章节场景（如 `chapter_chibi`）等，**不是“仅含骨架”** |
| `rig=static` 非空 | 415 | 顶点中位 641、最大 71,205；battle 161 / capital0 96 / campaign 51 / gather_soul 50 / maze 23 / star_tech 11 … |
| `rig=static` 空节点 | 106 | `emptyNodeOnly=true`，无 mesh |
| `rig=object_actions_only` | 2,516 | 有顶点 2,501；≥500 顶点 **1,022**；≥2,000 顶点 416；最大 27,115；battle 1,573 / campaign 489 / capital0 331 … **不可整桶当特效跳过** |

### 1.3 线上生产现状（M1 对账基准，禁止整批覆盖）

| 目录（`js-next/apps/client/public/assets/models/`） | 文件数 | 大小 | 说明 / 索引 |
| --- | ---: | ---: | --- |
| `battle_scenes/` | 87 | 41.6 MB | 23 通用战场 + 63 章节战场 + manifest；R4-Art 全量内置 |
| `capital/` | 61 | 11.6 MB | 主城地标 / 建筑 |
| `spirit_beasts/` | 15 | 3.2 MB | 10 真龙 + 5 UI |
| `beasts/` | 4 | 2.2 MB | 主城奇遇灵兽 |
| `creatures/` | 6 | 1.4 MB | — |
| `heroes_rigs/` | 136 | 81.9 MB | 共享高骨数骨架；索引 `apps/client/src/assets/hero-rig-index.generated.json`：136 套 / 123 可用 / 280 将映射 / 265 将可用 |
| `heroes_pilot/` | 3 + manifest | 1.1 MB | 三个试点（云霄 / 美猴王 / 孟获） |
| `heroes/` | 397 | 172.4 MB | 旧 15 骨基线（ROADMAP WP29 评估退场） |
| **合计** | **711** | **331.0 MB** | Git LFS（`.gitattributes` 已覆盖 `apps/client/public/assets/**`） |

> 截至 2026-12-27：**16 批次 / 1,494 项**离线翻新已全部完工并全量压缩内置（含 63 套章节战场、23 套通用战场、780/780 套 VFX）。本 SOP 只处理对账后的 `CANDIDATE`，**严禁**用新产物覆盖已验收的翻新资产。

### 1.4 现行硬约束（上游规范摘要，执行时逐条核对）

1. **路线**：`ADR-20261226-05` 已生效——「极致原模翻新」是唯一路线；不新建模、不重绑骨（**无 M4 轨道 B**）。
2. **压缩**：`--compress false`（**禁用 Draco / Meshopt**），`--texture-compress webp`，`--join/--flatten/--instance/--palette/--simplify false`；`apps/client/src` 有 5 个测试文件断言 `extensionsUsed` 不含 `EXT_meshopt_compression`（`wave-a2-vfx-sfx`、`wave-c-3d-pilot`、`wave-a1-capital-art`、`wave-r3d-hero-rig`、`wp12-capital-projection`），client 无 `setMeshoptDecoder`。
3. **索引唯一事实来源**：`hero-rig-index.generated.json`（`scripts/art/import-wave-r3-hero-rigs.mjs` 生成）、`hero-visual-index.generated.json`（`pnpm art:ingest`）、`models-manifest.json`；任何 GLB 替换必须同步索引里的 `bytes` / `sha256` / `bones` / `clips` / `clipMap` / `stats`。
4. **质量门禁**：`AGENTS.md` §5.6 单包串行 + `--maxWorkers=10`（禁止并发跑 `typecheck` / `test` / `build`）；§2「无单不开工」——开工前在 `docs/plans/` 落任务单。
5. **美术方向**：`ART_DIRECTION.md` §4 为三渲二；PBR 是可选增强，须在 Batch 0 目检定档（可降级 `PBR_MODE=LITE`）。
6. **只读与仓库卫生**：`raw_assets/` 严禁写入；`apps/client/public/assets/**` 走 Git LFS；`docs/art/README.md` 是美术文档唯一入口。

### 1.5 细粒度责任角色定义

| 角色代号 | 责任主体 | 职责边界 | 是否需懂 3D 建模 |
| --- | --- | --- | --- |
| **`[R-USER-ENV]`** | 用户（环境准备人） | 按清单下载免费可商用模型/模板（约 30 GB）放到指定目录，双击启动 ComfyUI 确认端口可用 | **否** |
| **`[R-USER-QA]`** | 用户（视觉验收人） | 打开验收看板，肉眼看图点击“通过”或“打回并勾选问题标签” | **否** |
| **`[R-AI-DEV]`** | AI 助手 / 自动化脚本开发者 | 编写、调试并维护全部 Python/Node/PowerShell 流水线脚本与参数档位，根据打回意见微调规则 | — |
| **`[R-COMFY]`** | 本机 ComfyUI HTTP 服务 | 无人值守执行贴图 4× 超分、PBR 贴图推导（normal / roughness / AO + height） | 自动 |
| **`[R-BLENDER]`** | Blender 5.3 无头引擎 | 无人值守执行网格清理、保权重细分、法线重算、材质重组、GLB 导出与 4 视图影棚渲染 | 自动 |
| **`[R-NODE]`** | Node.js + `@gltf-transform/cli@4.5.1` | 无人值守执行分桶对账、Meshopt-free 压缩、GLB 回归校验、索引重建与同步发布 | 自动 |

## 2. 目录架构与只读保护规范

严格执行**源盘只读、缓存放 F 盘、成品回流项目仓**：

| 目录路径 | 用途说明 | 读写权限 |
| --- | --- | --- |
| `E:\google\workspace\js\raw_assets\original_motion_fx_baked\` | 原版已烘焙 GLB 与 `manifest.json` | **严格只读**（严禁写入/覆盖） |
| `F:\js_3d_upgrade_workspace\00_config\` | 批次清单、`reconciliation.json`、`upgrade_scope.json`、`tier_whitelist.json`、`texture_registry.json`、`tool_licenses.json`、`progress.jsonl` | 读写 |
| `F:\js_3d_upgrade_workspace\01_unpacked\` | 从源 GLB 解包出的原始 PNG（可清理重建） | 读写 |
| `F:\js_3d_upgrade_workspace\02_pbr_textures\_by_sha1\<sha1>\` | **按图源 SHA-1 内容寻址**的 `albedo.png / normal.png / roughness.png / metallic.png / ao.png / orm.png`（断点续跑缓存） | 读写 |
| `F:\js_3d_upgrade_workspace\03_blender_out\` | Blender 重组导出后的未压缩 GLB | 读写 |
| `F:\js_3d_upgrade_workspace\04_release_glb\` | `gltf-transform` 压缩且回归通过的上线级 GLB | 读写 |
| `F:\js_3d_upgrade_workspace\05_qa_gallery\` | 原版 vs 升级版对比图 + 独立 `index.html`（若启用）；`_backup_pre_sync/` 同步前备份 | 读写 |
| `E:\google\workspace\js\tools\asset_upgrade_pipeline\` | 全部自动化流水线脚本与 ComfyUI API Workflow JSON（与既有 `tools_art/unified_upgrade/` 并列，不覆盖既有脚本） | 版本受控 |
| `E:\google\workspace\js\js-next\apps\client\public\assets\models\**` | 最终验收通过后的客户端上线目录（目录映射见 M5.1） | 仅 M5 同步写入 |

## 3. 里程碑 M0：免费本地环境与可商用模型准备

> **阶段目标**：补齐 ComfyUI 缺的贴图超分与 PBR 推导能力，并把许可证登记清楚。完成后 M1–M5 均可无人值守。

| 步骤编号 | 工作任务 | 责任主体 | 前置依赖 | 具体执行动作 | 验收标准（DoD） |
| --- | --- | --- | --- | --- | --- |
| **M0.1** | 确认 ComfyUI 路径与版本 | `[R-AI-DEV]` | 无 | 调 `http://127.0.0.1:8188/system_stats` 与 `/object_info`：确认 `comfyui_version=0.50.0`、8188 可访问；写入 `00_config/env_paths.json`（安装目录、`custom_nodes`、模型根） | `env_paths.json` 落盘；`/system_stats` 200；`object_info` 含 `UpscaleModelLoader` |
| **M0.2** | 下载超分模型（免费） | `[R-USER-ENV]` | M0.1 | 下载 `4x-UltraSharp.pth`（约 67 MB，通用首选）与 `RealESRGAN_x4plus_anime_6B.pth`（约 17 MB，手绘/国风角色备选），放入 `F:\Comfy-Desktop\ComfyUI-Shared\models\upscale_models\` | 两文件非 0 字节；`UpscaleModelLoader` 下拉能列出两者 |
| **M0.3** | 下载可商用 PBR 材质模型 | `[R-USER-ENV]` | M0.1 | **首选**：ComfyUI 模板库选「Comfy Tatami: Image to Material」（Apache-2.0，出 basecolor / normal / height / roughness / AO，**无 metalness**；需 Qwen-Image-Edit-2509 底模约 19 GB，模板总下载约 30 GB，落 F 盘）一键下载。<br>**兜底**：模板「Surface Normal Estimation: Marigold V2」（Apache-2.0，出 depth / normal / albedo）。<br>**禁止**：CHORD 为 Research-Only 研究许可，只能做研究对照，不得产出上线资产 | 模板跑通单张测试图并输出 5 张图；12 GB 显存不 OOM（内存 offload）；`tool_licenses.json` 登记 Tatami=Apache-2.0、productionAllowed=true |
| **M0.4** | 确认 gltf-transform（不装全局） | `[R-AI-DEV]` | 无 | 执行 `node E:\google\workspace\js\js-next\node_modules\@gltf-transform\cli\bin\cli.js --version` | 输出 `4.5.1`（与 `ASSET-COMPRESSION-AND-LOADING-NORM.md` 一致） |
| **M0.5** | 建 F 盘工作目录 + 只读校验 | `[R-AI-DEV]` | M0.1 | 创建 `F:\js_3d_upgrade_workspace\00_config` 至 `05_qa_gallery`；读取 `manifest.json` | 6 个目录存在；manifest 读回 `3533` 条 GLB 记录 |
| **M0.6** | 许可证合规登记 | `[R-AI-DEV]` | M0.2–M0.3 | 写 `00_config/tool_licenses.json`：`name / version / license / productionAllowed / source`，覆盖全部已装模型与节点 | Tatami=Apache-2.0→true；CHORD=Research-Only→**false**；未登记模型不得进入 `04_release_glb` |
| **M0.7** | 端到端连通性自检 | `[R-AI-DEV]` | M0.2–M0.6 | 自检脚本探测 8188 `/object_info`（超分节点 + 已装模型）、`blender --version`、gltf-transform 版本、`node -v` | 输出 `ALL_CHECKS_PASSED` → `00_config/env_check.json` |

## 4. 里程碑 M1：资产对账、分桶与批次编排

> **阶段目标**：先分清“哪些已经在线上（16 批次翻新）/ 哪些真正待升级”，再把候选资产按可脚本判定的六桶分好并冻结批次。**未完成 M1.2 对账前，任何“777 个工程量”的说法都不成立。**

### 4.1 六桶分类规则（纯 manifest 字段，可脚本判定）

| 桶 ID | 判定规则 | 数量 | 默认处理 |
| --- | --- | ---: | --- |
| `B1_RIG_CLIP` | `rig=armature` 且 `exportedAnimations>0` | 362 | 全部进轨道 A；桶内再打 `role_class`：`ROLE_LIKELY`（battle 中 clips≥3 的 162 + char_model 15 + spirit 10 + 复核确认的低 clip 角色如 a1/a2/a3、boss 等）走角色档；`SCENE_LIKELY`（campaign 71、capital0 29、battle 单 clip 场景元素）走场景档 |
| `B2_STATIC` | `rig=static` 且 `!emptyNodeOnly` | 415 | 场景/道具档（B2 含 7,774 顶点的 battle1、71,205 顶点静态场景等，不按“角色”口径约束） |
| `B3_RIG_NOCLIP` | `rig=armature` 且 `exportedAnimations=0` | 134 | 待复核（含 58,673 顶点 `chapter_chibi`）；有展示/场景价值的进 Batch 3 |
| `B4_OBJ_ANIM_MESH` | `rig=object_actions_only` 且 `vertices≥500` | 1,022 | 主体白名单候选（capital0 331、campaign 489、battle 1,573 中 ≥500 顶点者）；逐项复核后进 Batch 2/3 |
| `B5_OBJ_FX_REST` | `rig=object_actions_only` 且 `vertices<500` | 1,494 | 默认 `SKIP_VFX` |
| `B6_EMPTY` | `emptyNodeOnly=true` | 106 | `SKIP_EMPTY` |
| **合计** | — | **3,533** | 六桶互斥，总和必须严格相等 |

### 4.2 里程碑步骤

| 步骤编号 | 工作任务 | 责任主体 | 前置依赖 | 具体执行动作 | 验收标准（DoD） |
| --- | --- | --- | --- | --- | --- |
| **M1.1** | 全量自动分桶 + 角色标签 | `[R-NODE]` | M0.7 | 脚本解析 `manifest.json`，按 §4.1 输出 `00_config/asset_buckets.json`（每项：source_path、bucket、role_class、vertices、polygons、bones、clips、images） | 六桶计数严格 362 / 415 / 134 / 1,022 / 1,494 / 106，总和 3,533；`B1` 内 role_class 无空缺 |
| **M1.2** | 与线上现状 / 16 批次对账 | `[R-NODE]` | M1.1 | 扫描 `art/unified_upgrade_runs/*/batch_manifest.json`、`_compressed_staging/`、`apps/client/public/assets/models/**`、`hero-rig-index.generated.json`；为每个 GLB 标 `ALREADY_UPGRADED{batch}` / `CANDIDATE` / `EXCLUDED{reason}` → `00_config/reconciliation.json`；再导出 `00_config/upgrade_scope.json`（仅 `CANDIDATE`） | 3,533 条 100% 有状态；摘要与已知事实对齐（16 批次 1,494 项、86 套战场）；`upgrade_scope.json` 数量 = `CANDIDATE` 数 |
| **M1.3** | 贴图档位白名单 | `[R-AI-DEV]` | M1.2 | 写 `00_config/tier_whitelist.json`：B 档（精修角色，≤30 个：Batch 0 + 主角四形态 + Top 10–30 招牌）；D 档（地标场景，≤20 个）；其余默认 A（角色）/ C（场景）档；白名单至少含 1 个已翻新资产作回归对照 | 白名单数量与 §5.2 预算断言通过；未登记资产不得进 B/D 档 |
| **M1.4** | 划定 Batch 0 黄金样板 | `[R-AI-DEV]` + `[R-USER-QA]` | M1.2 | 从 `CANDIDATE` 取 5 个写 `00_config/batch_0_pilot.json`：① 主力人形武将 `battle/zhaoyun01/zhaoyun01.glb`（1,655 顶点 / 48 骨 / 6 动作）② 低面小怪/兵卒 `battle/a1/a1.glb`（397 顶点 / 23 骨 / 2 动作）③ 带披风/复杂部件武将 1 个 ④ 静态场景或主城建筑 1 个 ⑤ 已翻新对照资产 1 个 | 每项含 source_path、原始 vertices/polygons/bones/clips、tier、role_class、期望档位 |
| **M1.5** | 划定生产批次（只从 `upgrade_scope.json` 取） | `[R-NODE]` | M1.2 / M1.3 | 生成 `scope_batch_1_characters.json`（P0，ROLE_LIKELY + 角色档）、`scope_batch_2_static.json`（P1，B2 + SCENE_LIKELY + B4 复核通过）、`scope_batch_3_optional.json`（P2，B3 + 其余 B4）；每条含 `asset_id`、`tier`、`status=PENDING` | 三份清单数量之和 = `upgrade_scope` 总数；无 `ALREADY_UPGRADED` 混入 |
| **M1.6** | 开工任务单与范围冻结 | `[R-AI-DEV]` | M1.5 | 在 `js-next/docs/plans/` 建任务单（引用本 SOP 版本与范围 hash）；写 `00_config/scope_freeze.json`（时间 + 三份清单 sha256）；用户确认后冻结 | 任务单已落盘；scope hash 记录在案；冻结后清单变更需重签 |

## 5. 里程碑 M2：轨道 A 全自动精修流水线

> **阶段目标**：对 `CANDIDATE` 的每个 GLB，全自动完成“解包 + 内容哈希登记 → 保纵横比 4× 超分 → PBR 推导 → 保权重几何精修 → 材质重组 → Meshopt-free 移动端压缩 → 12 项回归校验 → 预算门禁”，全程 0 人工干预。

### 5.1 单资产处理全链路（细化步骤）

| 步骤编号 | 工作任务 | 责任主体 | 前置依赖 | 具体执行动作与关键参数 | 验收标准（DoD） |
| --- | --- | --- | --- | --- | --- |
| **M2.1** | GLB 贴图解包 + 全局内容哈希登记 | `[R-NODE]` | M1.6 | 提取源 GLB 全部内嵌 PNG 到 `01_unpacked/<asset_id>/`；对每张图算 `sha1`，写 `00_config/texture_registry.json`（sha1 → w、h、hasAlpha、refs、cacheDir）；检测半透明/镂空（存在 0<t<255 像素）→ 单独拆 `alpha_mask.png`（并向外扩边 4 px 防黑边）；`images=0` 的资产标 `NO_TEXTURE`（全库 1,675 个，默认只做几何/材质占位，不跑超分） | 每资产图片数与 manifest `images` 一致；registry 有新增条目；已存在 sha1 直接命中缓存不重复处理 |
| **M2.2** | ComfyUI 保纵横比 4× 超分 | `[R-COMFY]` | M2.1 | 目标长边 `L = clamp(原图长边×4, 128, 档位上限)`，短边按原比例取 4 的倍数（见 §5.2 档位表）；模型：`4x-UltraSharp`（默认）或 `RealESRGAN_x4plus_anime_6B`（二次元角色备选）；4× 后 Lanczos 缩到 `L`；有 alpha 时 RGB 先扩边超分、`alpha_mask` bicubic 同步缩放后无损回填。**缓存键 = sha1**，同一唯一图只做一次 | 输出 `02_pbr_textures/_by_sha1/<sha1>/albedo.png`；长边 = L；宽高比误差 <1%；SSIM（缩回原尺寸、只算 alpha>0 区域的 luma）≥0.92 |
| **M2.3** | ComfyUI / 启发式 PBR 贴图推导 | `[R-COMFY]` | M2.2 | **主路径**：Comfy Tatami「Image to Material」→ 取 `normal / roughness / ao`（`basecolor` 仅作对照，`height` 留作 AO 校验）；**metallic** 由 Python 启发式生成（HSV 亮度/饱和度 + 甲胄/兵刃区域白名单 + 皮肤/布料排除）。<br>**兜底**：Marigold V2 出 normal/depth，roughness/metallic/AO 全部启发式。<br>**CHORD 仅研究对照，禁止进入生产**。<br>法线绿通道：先用已知朝向测试贴图验证为 OpenGL（Y+，与 glTF/Three.js 一致），不一致则翻 G 通道 | 产出 `normal.png / roughness.png / metallic.png / ao.png`，无全黑/全白死图；直方图检查无异常极值；Batch 0 目检定档：若 UV 图集上 PBR 失控 → 该档位改 `PBR_MODE=LITE`（Normal 强度 0.30、ORM 用恒定值） |
| **M2.4** | ORM 通道打包与安全钳制 | `[R-AI-DEV]`（Python） | M2.3 | 合并为 glTF 2.0 单张 **ORM**（`R=AO, G=Roughness, B=Metallic`）；Roughness 钳制 `0.18–0.92`；Metallic 低噪点 `<0.15` 归零；`PBR_MODE=LITE` 时 ORM 用常量（Roughness 0.78 / Metallic 0.0 / AO 1.0） | 产出 `<sha1>_orm.png`；RGB 通道直方图检查通过 |
| **M2.5** | Blender 5.3 无头几何精修（100% 保权重） | `[R-BLENDER]` | M2.4 | `blender -b --python 03_blender_upgrade_glb.py -- <input.glb> <tex_dir> <out.glb>`：<br>1. 导入并完整保留 `Armature`、`Action`、`NLA Tracks`<br>2. `Merge by Distance`（阈值 `0.0005`）<br>3. **细分门槛（三角面口径）**：仅当 `vertices<2,500` 且 `polygons×4 ≤ 8,000` 且 `bucket≠B2_STATIC` 且非硬表面 → 加 1 级 Catmull-Clark `Subdivision Surface`（位于 Armature 之上，导出时应用）；否则跳过细分，仅平滑 + `Weighted Normal`<br>4. `Weighted Normal` + `Auto Smooth` | 导出无异常；**三角面 ≤ 8,000（角色）/ ≤ 35,000（场景）**；`Vertex Groups` 数量 100% 一致；rest pose 包围盒三轴偏差 <2% |
| **M2.6** | Blender 自动 PBR 材质重组与导出 | `[R-BLENDER]` | M2.5 | 逐 Material Slot 重建 Three.js 兼容的 `Principled BSDF`：`albedo`（sRGB）→ Base Color（有 Alpha 则连 Alpha，`alphaMode` 保持源值 `MASK`/`BLEND`）；`normal`（Non-Color）→ Normal Map（强度默认 0.75，LITE=0.30）；`orm`（Non-Color）→ Separate Color → G=Roughness、B=Metallic、R=glTF Occlusion；导出内嵌贴图 `.glb` 到 `03_blender_out/` | 生成 `03_blender_out/<asset_id>.glb`；材质槽与原模型 1:1；`images` 全内嵌 |
| **M2.7** | 移动端压缩（**禁用 meshopt**） | `[R-NODE]` | M2.6 | 用仓库内 CLI：`node E:\google\workspace\js\js-next\node_modules\@gltf-transform\cli\bin\cli.js optimize <in.glb> <out.glb> --compress false --texture-compress webp --texture-size <档位上限> --join false --flatten false --instance false --palette false --simplify false`；**禁止 Draco / Meshopt**（单测硬约束，client 无解码器）；输出 `04_release_glb/<asset_id>.glb` | `validate` 0 Error；`extensionsUsed` 无 Draco/Meshopt；图片全 `image/webp`；单角色 ≤1.2MB、单静态 ≤3MB（Batch 0 实测后锁定最终阈值） |
| **M2.8** | 骨骼/动画 12 项自动化回归校验 | `[R-NODE]` | M2.7 | 同时解析源 GLB 与 `04_release_glb` 逐项断言：<br>① `skins[].joints.length` 逐套相等 ② 骨骼节点名 + 父子层级一致（排序 diff=0） ③ `animations.length` 相等 ④ 每条动画名一致 ⑤ 时长差 <0.01s ⑥ 每动画 channel 数相等 ⑦ 每顶点权重和 1±0.02 且影响数 ≤4 ⑧ rest pose 包围盒 X/Y/Z 偏差 <2% ⑨ 材质数一致 ⑩ 三角面在预算内且 ≥原三角面×0.9 ⑪ accessor 无 NaN/Inf 且索引合法 ⑫ 外部 URI=0、图片全 WebP、`extensionsUsed` 无 Draco/Meshopt | 12 项全 `PASS` 才可进 M3；任一失败标 `FAIL_RIG_CHECK` + `error_rule` 写日志，不污染上线目录 |
| **M2.9** | 总控调度、断点续跑与熔断 | `[R-AI-DEV]`（`run_pipeline.ps1`） | M2.8 | 读 `00_config/progress.jsonl`，`DONE` 跳过；单资产超时 180s；ComfyUI 报错 → POST `/free` 后重试 ≤2 次；每 20 个资产自动 `/free`；`progress.jsonl` 字段：`asset_id, bucket, tier, preset, status(PENDING/RUNNING/DONE/FAIL_RIG_CHECK/REJECTED/RETRY), attempt, error_rule, out_sha1, bytes, updated_at`；连续 `FAIL_RIG_CHECK` ≥5 或批次失败率 >5% → 熔断停线并输出 `failed_report.json` | 任意时刻 Ctrl+C 后可续跑且不重复已完成项；熔断演练通过 |
| **M2.10** | 预算门禁与跨批次断言 | `[R-AI-DEV]`（`budget_check.py`） | M2.9 | 每批结束断言（详见 §5.2）：同屏贴图显存 ≤96MB；单角色 ≤1.2MB、单静态 ≤3MB；同步后 `models/` ≤600MB；B/D 档数量不超白名单 | 输出 `budget_check.json` 全 PASS；任一超限即停线并先把 B/D 档降档 |

### 5.2 贴图去重、档位与预算（硬门禁）

**（a）源贴图实测（2026-12-28，GLB 解析）**

| 桶 | 有图 GLB | image 条目 | 唯一图 | 备注 |
| --- | ---: | ---: | ---: | --- |
| B1_RIG_CLIP（362） | 305（57 无图） | 836 | 431 | 非方图 ≥129 条（≈15%，如 128×256、64×128、512×256） |
| B2_STATIC（415） | 392（23 无图） | 1,696 | 705 | 原生 1024² 仅 17 条 |
| B3_RIG_NOCLIP（134） | 112（22 无图） | 809 | 480 | — |
| B4 + B5（2,516） | 1,049（1,467 无图） | 3,109 | 1,071 | 多数特效无贴图 |
| **合计** | **1,858 / 3,533** | **6,450** | **1,502** | 重复率 **76.7%**；宽度中位 128 px；全部 PNG |

→ 必须按 `sha1(源图字节)` 全局去重：6,450 条引用只做 1,502 次超分 / PBR；同一张图在所有资产上结果完全一致。

**（b）贴图档位表（长边像素）**

| 档位 | 适用对象 | albedo | normal | ORM | 单资产贴图显存（RGBA8 + mip ×1.33） |
| --- | --- | ---: | ---: | ---: | --- |
| **A 标准角色** | Batch 1 角色默认 | 512 | 512 | 512 | 3×1.40 ≈ **4.2 MB** |
| **B 精修角色** | Batch 0、主角四形态、Top 10–30 招牌（白名单 ≤30） | 1024 | 512 | 512 | 5.59+1.40+1.40 ≈ **8.4 MB** |
| **C 标准场景** | Batch 2 场景默认 | 512 | 512 | 512 | ≈ **4.2 MB** |
| **D 地标场景** | 主城地标 / 核心战场（白名单 ≤20） | 1024 | 1024 | 512 | 5.59+5.59+1.40 ≈ **12.6 MB** |

**（c）预算公式与断言**

- 单张显存 ≈ `边长² × 4 B × 1.33`：512≈1.40 MB；1024≈5.59 MB。
- **同屏预算**：`Σ(同屏角色档位) + 场景档位 ≤ 96 MB`。按 4×4 满编 16 人全 A 档 + 1 个 D 档场景 = 67.1 + 12.6 = **79.7 MB** PASS；每替换 1 名 A→B 加 4.2 MB，超 96 MB 的 B 档名额自动降回 A。
- **包体门禁**：同步后 `apps/client/public/assets/models/` 总大小 ≤ **600 MB**（现状 331.0 MB，约 1.8×）；超限先降 B/D 档，再重算。
- **单资产**：角色 ≤ 1.2 MB、静态 ≤ 3 MB（Batch 0 实测定稿）；贴图长边不得超档位上限。
- 以上由 `budget_check.py` 写入 `budget_check.json`，是 M2 出门与 M5 同步的前置门禁。

## 6. 里程碑 M3：全自动视觉验收台与“零建模”打回闭环

> **阶段目标**：用户不需要打开 Blender，像刷相册一样做“通过 / 打回”决策；系统按标签自动换档重跑。

| 步骤编号 | 工作任务 | 责任主体 | 前置依赖 | 具体执行动作 | 验收标准（DoD） |
| --- | --- | --- | --- | --- | --- |
| **M3.1** | 自动渲染原版 vs 升级版对比图 | `[R-BLENDER]` | M2.8 | 无头脚本加载标准影棚模板（中性灰背景 + 三点打光 + 包围盒自动对焦）：4 角度静帧（正/左/背/右斜 45°）+ 3 张动作抽帧（`stand t=0`、`attack01 50%`、`attack02/ultimate 50%`，有则渲染）；左右拼接 `comparison.webp` 存 `05_qa_gallery/images/` | 每个通过 M2.8 的资产均有同机位、同光照对比图；无缺帧 |
| **M3.2** | 视觉验收看板 | `[R-NODE]` | M3.1 | **优先复用**既有统一验收台 `tools_art/unified_upgrade/gallery_server.py`（`http://127.0.0.1:8765`，已挂 16 批次 1,494 项）新开一个批次分区；**二选一**：若用独立 `05_qa_gallery/index.html`，须与 8765 数据隔离并在页面标注“3D SOP v1.1”。功能：按批次/状态筛选；键盘 `A` 通过、`R` 打回、`←/→` 切换；打回单选 7 个标签并导出 `qa_decisions.json` | 浏览器流畅打开；导出 JSON 合法；页面显示资产当前 `tier / PBR_MODE` |
| **M3.3** | 人工视觉验收（Batch 0 样板确认） | `[R-USER-QA]` | M3.2 | 验收 Batch 0 的 5 个样板（约 3–5 分钟），点击通过或打回并勾选标签，导出 `qa_decisions.json` | 锁定全局默认 `tier` / `PBR_MODE` / 超分模型；若 PBR 与三渲二冲突则定 `PBR_MODE=LITE` |
| **M3.4** | 打回项自动换档重跑闭环 | `[R-AI-DEV]` + `[R-COMFY]` + `[R-BLENDER]` | M3.3 | `run_pipeline.ps1 --retry-rejected qa_decisions.json` 按标签映射（见下表）调整该资产 JSON 预设并重跑 M2–M3.2，生成新一轮对比图 | 所有 Batch 0 样板肉眼满意后，解锁 Batch 1 / Batch 2 批处理 |
| **M3.5** | 全量分批验收 | `[R-USER-QA]` | M3.4 | 全量挂机跑完（耗时以 M2.9 实测吞吐为准，不预设小时数）；每天在验收台按 100 个/批刷图勾选，导出 `qa_decisions.json` | `upgrade_scope` 内核心资产状态均为 `APPROVED` 或 `REJECTED→已重跑` |

**M3.2 / M3.4 打回标签 → 自动处理映射**

| # | 标签（用户看到的词） | 自动动作 |
| :--: | --- | --- |
| 1 | `太亮/像塑料` | `Matte-Safe` 预设：Metallic ×0.5、Roughness 下限提至 0.45 |
| 2 | `凹凸太重/表面脏` | Normal 强度 0.75 → 0.35（LITE 0.30） |
| 3 | `轮廓变形/穿模` | 该资产 `subdiv=0`，仅保留贴图升级与加权法线 |
| 4 | `脸部/细节糊` | 超分模型切 `RealESRGAN_x4plus_anime_6B` 重跑 M2.2–M2.7 |
| 5 | `原模太简陋` | **轨道 B 已废止**：改为做一次 A 档重跑（升 B 档 + 重抽贴图）；确需重建模的，登记 `docs/plans/` 单独立项并经新 ADR 批准 |
| 6 | `发黑/缺贴图` | 回退原 albedo 重跑 M2.6–M2.8，检查 ORM/IBL |
| 7 | `UV 拉伸/错位` | 回退原图 albedo 保留，标 `MANUAL_REVIEW`，不自动修 UV |

## 7. 里程碑 M4（已废止：原「轨道 B：Hunyuan3D / TRELLIS 重建模」）

> **本节不执行。** `ADR-20261226-05` 已生效：美术路线切换为「极致原模翻新」，明确替代“Hunyuan3D 从零建模 + 15 骨重绑”；`ART_DIRECTION.md` §4 与 `art-bible.md` 同步标注旧路线废止。另：Hunyuan3D-2 为腾讯社区许可（非 OSI 开源，排除 EU/UK/韩国、百万 MAU 条款），UniRig 仅代码 MIT、权重要自查，且 12 GB 显存不可控。保留 M5 编号不变；v1.0 的 M4 正文留存于 git 历史。

## 8. 里程碑 M5：同步上线 `js-next` 与真机性能验收

| 步骤编号 | 工作任务 | 责任主体 | 前置依赖 | 具体执行动作 | 验收标准（DoD） |
| --- | --- | --- | --- | --- | --- |
| **M5.1** | 验收通过资产同步 + 索引重建 | `[R-NODE]` | M3.5 | 仅读取 `qa_decisions.json` 中 `APPROVED` 的资产：先将目标旧文件备份到 `05_qa_gallery/_backup_pre_sync/`，再按下方映射表复制到 `models/` 对应子目录并生成 `upgrade_sync_manifest.json`；然后重建相关索引（`hero-rig-index.generated.json` ← 先放入 `art/unified_upgrade_runs/_compressed_staging/rigs/` 再跑 `node scripts/art/import-wave-r3-hero-rigs.mjs`；`hero-visual-index.generated.json` ← `pnpm art:ingest`；同步 `models-manifest.json` 与各子目录 manifest） | 每条 dst 存在且 sha256 与 manifest 一致；索引 bytes/sha256/stats 同步更新；`--dry-run` 无差异；`git status` 只显示预期 LFS 文件 |
| **M5.2** | 客户端 PBR 光照与资源释放校验 | `[R-AI-DEV]` | M5.1 | 检查 `js-next` 战斗场景是否有 IBL（`<Environment>` / `RoomEnvironment` + `PMREMGenerator`）与 `ACESFilmicToneMapping`；确认 `stabilizeHeroGlbMaterials` 的 metalness 回落逻辑、`markSharedAsset` / `markSharedMaterial`、`disposeSharedGlbScene` 覆盖 `normalMap/roughnessMap/metalnessMap/aoMap`；确认 `normalizeHeroGlbInstance`（目标身高 1.95 m，`hero_gen_90` 2.2 m）对新包围盒无回归 | Web 预览铠甲有自然高光、暗部不死黑；切换/退场后无纹理泄漏（显存回落） |
| **M5.3** | 单包串行门禁 + APK 体积检查 | `[R-AI-DEV]` | M5.2 | 在 `js-next` 根依次执行（**遵守 AGENTS §5.6 单包串行，不并发**）：<br>`pnpm --filter @js/client typecheck`<br>`pnpm --filter @js/client exec vitest run src/__tests__/wave-r3d-hero-rig.test.ts src/__tests__/wave-c-3d-pilot.test.ts src/__tests__/wave-r2-battle-assets.test.ts src/__tests__/wave-a2-vfx-sfx.test.ts --maxWorkers=10`<br>`pnpm --filter @js/client build`<br>`pnpm --filter @js/client run android:apk` | 四条命令全绿；`models/` 总大小 ≤600 MB；记录 APK 升级前后体积差（APK 无硬上限，但需报告） |
| **M5.4** | MuMu 12 真机战斗压测与截图验收 | `[R-AI-DEV]` + `[R-USER-QA]` | M5.3 | 先 `pwsh -File E:\google\workspace\js\start-dev-mumu.ps1` 拉起 MuMu 与 `adb reverse`（adb：`E:\Program Files\Netease\MuMu\nx_main\adb.exe`，CDP `127.0.0.1:16448`；**MuMu 未启动时 16448 拒绝连接属正常**）；满编战斗实测：① CDP 0 Console Error / 0 WebGL Shader 编译错误 / 0 纹理 OOM ② 帧率：平均 ≥55 fps 且 1% low ≥30 fps（CDP tracing） ③ 动作触发点与技能特效同步无偏移 ④ 截前后对比图交用户终审 | 0 白屏/0 报错；帧率达标；用户视觉终审签字 |
| **M5.5** | Git 分支提交与回滚归档 | `[R-AI-DEV]` | M5.4 | 独立分支 `feat/art-3d-pbr-upgrade` 按批次提交（资产走 LFS）；保留 `qa_decisions.json`、`upgrade_sync_manifest.json`、`budget_check.json` 作审计证据；提供 `rollback_sync.ps1`（读 manifest 恢复备份并重置索引） | 分支干净；回滚脚本演练通过；待合并 `main` |

**M5.1 目标目录映射表**

| 资产类别 | 输出目录（`apps/client/public/assets/models/` 下） | 关联索引 / 契约 | 重建命令 |
| --- | --- | --- | --- |
| 已有 `hero-rig-index` 映射的武将 | `heroes_rigs/<stem>.glb` | `apps/client/src/assets/hero-rig-index.generated.json`（bytes/sha256/bones/clips/clipMap/usable/contractReady/stats） | `node scripts/art/import-wave-r3-hero-rigs.mjs` |
| 走 15 骨基线的武将 / 主角等 | `heroes/<heroId>.glb` | `models-manifest.json`、`hero-visual-index.generated.json` | `pnpm art:ingest` + 清单脚本 |
| 试点 3 将 | `heroes_pilot/*.glb` + `manifest.json` | 试点 manifest | 更新 manifest |
| 战场场景 | `battle_scenes/battle/`、`battle_scenes/campaign/` | `battle_scenes/manifest.json` | 更新 manifest |
| 主城地标 / 建筑 | `capital/`、`capital/landmarks/` | `capital/landmarks/manifest.json` | 更新 manifest |
| 灵兽 / 灵兽 UI / 主城灵兽 / 生物 | `spirit_beasts/`、`spirit_beasts/ui/`、`beasts/`、`creatures/` | 对应目录 manifest | 更新 manifest |
| 其他未覆盖资产 | 暂存 `04_release_glb/`，不上线 | — | — |

## 9. 风险矩阵与自动化兜底策略

| 风险场景 | 触发特征 | 自动检测/拦截点 | 自动兜底策略（无需人工进 Blender 修） |
| --- | --- | --- | --- |
| **半透明披风/发丝黑边或实心块** | 原贴图 Alpha 被 AI 覆盖 | M2.1 `hasAlpha` 检测 + 扩边 | 拆分 `alpha_mask` 单独 bicubic 缩放回填，RGB 先扩边再超分 |
| **皮肤/布料像反光金属或塑料** | 启发式 Metallic 偏高 | M2.4 钳制 + M3 标签 1 | 低噪点归零；`Matte-Safe`（Metallic ×0.5、Roughness 下限 0.45） |
| **细分导致硬表面变圆/蒙皮破洞** | Catmull-Clark 过度平滑 | M2.5 三角面门槛 + M3 标签 3 | 自动 `subdiv=0`，仅保留贴图升级与加权法线 |
| **低清 UV 放大产生脏点** | 原图长边 ≤128 px（中位即 128） | M2.2 尺寸判断 | 保守超分 + Normal 强度 0.30；长边不超过档位上限 |
| **非方图被拉变形** | 源图 ≥15% 非正方形 | M2.2 比例断言 | 保纵横比 + 长边规则；误差 >1% 直接 FAIL |
| **同图多资产结果不一致 / 重复劳动** | 6,450 条引用仅 1,502 张唯一图 | `texture_registry.json` 全局 sha1 | 同 sha1 只做一次，全库共享缓存 |
| **12GB 显存长时间跑批 OOM** | ComfyUI 连续运行百余次后显存碎片化 | M2.9 总控与熔断 | 每 20 个资产 `/free`；OOM 休眠 5s 重试 ≤2；断点续跑不丢进度 |
| **WebView 110 贴图显存溢出** | 同屏贴图 >96MB / 场景贴图过大 | M2.10 `budget_check.py` | 先降 B/D 档位；运行期按需加载 + `dispose` + `markSharedAsset` 保护 |
| **Three.js WebView 110 下 PBR 金属发黑** | 场景无环境反射 | M5.2 光照检查 | 挂载 `RoomEnvironment`（`PMREMGenerator`，零外部 HDR 文件）+ `ACESFilmicToneMapping` |
| **覆盖已翻新的 16 批次资产** | M1 未对账直接跑 | M1.2 `reconciliation.json` | 只处理 `CANDIDATE`；`ALREADY_UPGRADED` 一律拒绝写 |
| **误开 Meshopt / Draco** | 产物含 `EXT_meshopt_compression` | M2.7 + M2.8 ⑫ + 5 个单测 | 直接 FAIL，改用 `--compress false` |
| **索引/哈希漂移导致单测红** | 替换 GLB 未更索引 | M5.1 重建 + M5.3 单测 | 按索引重生成；失败不解锁下一批 |
| **许可证风险（研究许可进生产）** | 使用 CHORD / 未登记模型 | M0.6 `tool_licenses.json` | `productionAllowed=false` 的模型在管线入口直接拒绝 |

## 10. 落地执行总签核表（Checklist）

| 阶段 | 里程碑关键门禁 | 负责确认人 | 状态 |
| --- | --- | --- | --- |
| **M0** | `upscale_models` 两个 `.pth` 就位；Comfy Tatami（或 Marigold V2）可跑；`tool_licenses.json` 中 CHORD=禁；`env_check.json` = `ALL_CHECKS_PASSED` | `[R-USER-ENV]` + `[R-AI-DEV]` | [ ] |
| **M1** | 六桶 = 3,533；`reconciliation.json` 全覆盖；`upgrade_scope.json` + `tier_whitelist.json` + `batch_0_pilot.json` 冻结；`docs/plans/` 任务单落盘 | `[R-AI-DEV]` | [ ] |
| **M2** | 轨道 A 脚本联调通过；Batch 0 十二项回归全 `PASS`；`budget_check.json` 全 PASS | `[R-AI-DEV]` | [ ] |
| **M3** | Batch 0 对比看板人工签收；锁定默认 `tier` / `PBR_MODE` / 超分模型 | `[R-USER-QA]` | [ ] |
| **M3 全量** | `upgrade_scope` 全部跑完并分批看图签收（APPROVED 或重跑后通过） | `[R-USER-QA]` | [ ] |
| **M4** | **已废止（ADR-20261226-05）**，不适用 | — | N/A |
| **M5** | 索引重建 + 4 条门禁命令全绿 + `models/` ≤600MB + MuMu 12 真机终审通过 | `[R-AI-DEV]` + `[R-USER-QA]` | [ ] |

## 11. 附录

### A. 关键命令速查（PowerShell）

```powershell
$node = 'node'
$gltf = 'E:\google\workspace\js\js-next\node_modules\@gltf-transform\cli\bin\cli.js'

# M0 环境探测
Invoke-RestMethod 'http://127.0.0.1:8188/system_stats' | ConvertTo-Json -Depth 4
& $node $gltf --version
& 'C:\Program Files\Blender Foundation\Blender 5.3\blender.exe' --version

# M2.7 压缩（禁用 Meshopt/Draco；贴图上限按档位替换）
& $node $gltf optimize in.glb out.glb --compress false --texture-compress webp --texture-size 512 `
  --join false --flatten false --instance false --palette false --simplify false

# M5.1 索引重建 / 资产导入
& $node 'E:\google\workspace\js\js-next\scripts\art\import-wave-r3-hero-rigs.mjs'
Push-Location 'E:\google\workspace\js\js-next'; pnpm art:ingest; Pop-Location

# M5.3 单包串行门禁（逐条执行，不并发）
pnpm --filter @js/client typecheck
pnpm --filter @js/client exec vitest run src/__tests__/wave-r3d-hero-rig.test.ts src/__tests__/wave-c-3d-pilot.test.ts src/__tests__/wave-r2-battle-assets.test.ts src/__tests__/wave-a2-vfx-sfx.test.ts --maxWorkers=10
pnpm --filter @js/client build
pnpm --filter @js/client run android:apk

# M5.4 MuMu 前置（含 adb reverse）
pwsh -File E:\google\workspace\js\start-dev-mumu.ps1
```

### B. 数据文件 Schema（建议，脚本与验收台统一按此读写）

- `00_config/texture_registry.json`：`{ schemaVersion: 1, bySha1: { "<sha1>": { w, h, hasAlpha, refs: ["<asset>#<index>"], cacheDir } } }`
- `00_config/progress.jsonl`（每行一条）：`{ asset_id, bucket, tier, preset, status, attempt, error_rule, out_sha1, bytes, updated_at }`；`status ∈ PENDING | RUNNING | DONE | FAIL_RIG_CHECK | REJECTED | RETRY`
- `00_config/qa_decisions.json`：`{ schemaVersion: 1, batch, decisions: [ { asset_id, decision: "APPROVED" | "REJECTED", tags: ["<标签>"], note, at } ] }`
- `00_config/upgrade_sync_manifest.json`：`{ schemaVersion: 1, generatedAt, items: [ { asset_id, src, dst, oldSha256, newSha256, bytes, bytesBefore, indexFiles: [] } ] }`
- `00_config/tier_whitelist.json`：`{ "B": [ "<asset_id>" ], "D": [ "<asset_id>" ] }`
- `00_config/reconciliation.json`：`{ items: [ { sourcePath, bucket, status: "ALREADY_UPGRADED" | "CANDIDATE" | "EXCLUDED", evidence } ] }`

### C. 修订记录

| 版本 | 日期 | 说明 |
| --- | --- | --- |
| v1.0 | 2026-12-28 | 初版 |
| v1.1 | 2026-12-28 | 按复核意见修订：压缩改 `--compress false`（禁 Meshopt）；废止 M4 轨道 B；新增 §5.2 贴图去重/档位/显存与包体预算；M1 先对账 16 批次与六桶分类；M2.2 保纵横比尺寸规则；M2.3 改用 Comfy Tatami + 启发式金属度；M2.8 扩为 12 项回归；M5 补索引重建/真实命令/LFS/回滚；验收台优先复用 8765；修正 ComfyUI 路径与节点事实 |