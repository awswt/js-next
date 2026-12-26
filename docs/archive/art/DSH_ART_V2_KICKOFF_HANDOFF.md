# DSH 主程实施任务派工单：美术精细化半自动闭环（P0–P2）

> 生效日期：2026-12-20
> 权威依据：[ART_SEMI_AUTO_REFINEMENT_SPEC.md](./ART_SEMI_AUTO_REFINEMENT_SPEC.md) v0.2（负责人已正式拍板 D-01～D-08）
> 协作分工：Antigravity 已完成审计、v0.2 规范定案，并在独立插件仓库 `E:\google\workspace\game-art-studio` 落地通用分产线审批账本、哈希防漂移校验与前置阻断 Hook；**以下 `js-next` 与 `E:\google\workspace\js` 项目侧全部实现交由 DSH 主程主导执行**（可按需通过 `subagent` 委派 AGY 协同客户端 3D 着色器与 WebGL2 适配）。

---

## 1. 已锁定的 8 项裁决红线（开工必读，不得偏离）

1. **画风基线（D-06）**：区分男女与长者体型，统一 7.5 头身清透东方仙侠半厚涂，正式废止旧 `ART_DIRECTION.md` §4.1 全员性转御姐口径；旗舰女将保留高挑精致魅力表达，可适度加入带古风仙灵韵味的飘逸裙摆、轻纱丝袜质感与古风高跟仙履，禁止现代化违和感。
2. **2D 三档生产与主源（D-03）**：先生成干净纯底无特效角色本体 `core` 图（T1/T2/T3 独立换装换姿，无损复用给下游 Live2D/3D），再叠加独立背景与特效层；`js-next/data/tables/seed/hero-design-cards.json` 为 395 将唯一主表，仅旗舰/试点按需外挂 `art/briefs/<heroId>/tier-brief.json`。
3. **Live2D 路线与覆盖面（D-01）**：采用 `ComfyUI SeeThrough` 自动拆层补洞 + 开源 MIT 绑定器与 WebGL2 运行时（`lobe-live2d-editor` / `iki` 路线，零商业 SDK 授权费）；仅 **T0 重点档与旗舰女将**做真交互 Live2D，T1/T2 保持静态立绘加粒子氛围或轻视差。
4. **3D 务实双层路线（D-02）**：先修客户端吞掉 PBR Normal/ORM 的材质问题；3D 战场主力严守移动端安全预算（≤12k 面、≤1024² 贴图、15 骨 + 多视图输入 + 可编辑 `.blend` 精修）；23 骨 + 认证动漫头模 + 面部 morph 仅在琼霄等极少数旗舰主角上做独立试点并测真机满场内存。
5. **按产线独立审批账本（D-04）**：`portrait2d`、`live2d`、`model3d` 各自独立按 `revision` 签收，`runtime-bundle` 只导出已批准且产物哈希未漂移的形态；重点档 100% 逐将细审，标准/量产档机检 100% 覆盖 + 批量审 + 抽检 ≥20%。
6. **分期顺序（D-05）**：先完成琼霄单将纵向样板并沉淀 3–5 将微型正反例校准集，再进 10 将试点扩充并锁正式阈值，最后分批放量。
7. **12 GB 单卡算力调度（D-07）**：确定性硬门全部走纯 CPU 即时运行；VLM 语义打分凑满一批后集中用本地 Strata Qwen4 或外部多模态 API 批审，禁止逐将切换显存。
8. **开源解耦红线（D-08）**：`game-art-studio` 保持项目无关通用能力；一切三国/将神专有配置表、QC 脚本、Comfy 工作流全部放在 `E:\google\workspace\js` 或 `js-next` 内。

---

## 2. 按优先级拆解的执行任务包

### 任务包 A（P0 · 必先完成）：客户端契约扩展与 3D PBR 材质修复

**目标**：打通新运行包契约并修复展示端丢失 Normal/ORM 贴图的现存缺陷。

1. **修复 3D 材质丢贴图问题（高优先级）**：
   - 文件：`js-next/apps/client/src/ui/phase5/HeroPreview3D.tsx`
   - 现状缺陷：`applyToonMaterial()`（L34–L64）将 `MeshStandardMaterial` 替换为 `MeshToonMaterial` 时仅保留了 `source.map`，丢弃了 `normalMap`、`roughnessMap`、`metalnessMap`、`aoMap`。
   - 改动要求：保留 PBR 贴图通道，改用基于 `MeshStandardMaterial` 的风格化三渲二 `onBeforeCompile` 色阶 + 边缘轮廓光（或保留 `normalMap` 的自定义材质），确保 3/4 光下法线、金属与丝绸分区真实可读；同时消费 `binding.fit`（`scale`/`offsetX`/`offsetY`）并支持优先播放 `showcase_idle`（缺失回退 `idle`）。
   - 文件：`js-next/apps/client/src/scenes/battle/hero3d/HeroGlbCache.ts`
   - 改动要求：移除 L82 对所有材质粗暴覆写 `mat.roughness = Math.min(mat.roughness, 0.72)` 的逻辑（仅在无 `roughnessMap` 时设置保守默认值），避免压平哑光布料和皮肤导致塑料反光；保留对可选 `morphTargetInfluences` 的兼容检查。

2. **扩展视觉资产共享契约与导入器（兼容 v1）**：
   - 文件：`js-next/packages/shared/src/schemas/hero-visual.schema.ts`
   - 文件：`js-next/tools/art-ingest/hero-visual-import.mjs`
   - 改动要求：
     - `HERO_LIVE2D_RUNTIMES` 增补开源 WebGL2 运行时枚举（如 `'webgl-rig-v2'`），保留 `'cubism4'`、`'layer-rig-v1'` 向后兼容；
     - `HERO_3D_ACTION_NAMES` 增补可选 `'showcase_idle'`；
     - `runtime-bundle` 支持兼容读取 `schemaVersion: 1 | 2` 与可选 `approvals` / `qcSummary` 审计字段（导入器校验已批准形态完整性，旧 v1 包照常通过）。
   - 验证：`pnpm -r typecheck`、`pnpm art:test`、`pnpm --filter @js/client test` 全绿。

---

### 任务包 B（P1-1）：项目侧外置配置与纯 CPU 确定性硬门工具

**目标**：落地可复跑、零显存竞争的最小机检工具链，并通过 `art-studio.config.json` 挂载到插件前置阻断钩子。

1. **新增外置配置表**（位于 `js-next/data/tables/art/`）：
   - `qc_rules.v2.json`：登记初始阈值、硬门开关、规则版本号与哈希；
   - `production_profiles.json`：重点/标准/量产三档候选数、重试上限、面数/贴图安全预算（3D 战场主力 ≤12k / ≤1024²）；
   - `motion_profiles.json`：Live2D v2 默认呼吸、眨眼、注视、次级摆动与降级参数。
2. **新增纯 CPU 项目级检验脚本**（位于 `E:\google\workspace\js\tools_art\`）：
   - `spec_validate.py`：校验配置与 brief Schema 及主表对齐；
   - `portrait_tier_qa.py`：检查三档独立 SHA-256、分辨率/透明通道/边缘 alpha 抠图质量、pHash 全库去重、去 VFX 纯底 `core` 轮廓 IoU 与关键点/结构差异，输出标准 `qc-report.v2` JSON 与三档并排对比图；
   - `model_qa_v2.py`：对 `.blend` 源与导出 GLB 双检（非流形、游离点、面数/贴图预算、权重归一、15 骨/23 骨检查、5+1 动画通道、生成标准多视角转面图与压力姿态图）；
   - `motion_qa_v2.mjs`：使用 Playwright/无头浏览器驱动 Live2D 运行时录制 5 秒序列，逐帧检测全层同变换次数=0、角色体内空洞像素=0、眨眼闭合周期、指针注视跟随与背景独立运动。
3. **接入插件前置阻断 Hook**：
   - 更新 `E:\google\workspace\js\art-studio.config.json`：
     - 将 `tools.runtimeBundle.approvalMode` 设为 `"per_kind"`（启用分产线独立审批账本）；
     - 将上述校验脚本配置进 `tools.runtimeBundle.preBundleHooks`，确保硬门未过或报告过期时 100% 阻断打包。

---

### 任务包 C（P1-2）：琼霄（`hero_gen_1208`）纵向样板闭环与微型校准集

**目标**：在单将身上证明“好看、会动、能上机、可审计”，并用真实正反例建微型校准集。

1. **2D 三档真差异样板**：
   - 冻结 `art/briefs/hero_gen_1208/tier-brief.json`；
   - 改造 ComfyUI 工作流先产出干净纯底无特效的琼霄 T1/T2/T3 `core` 图（三档姿势、服装层叠、发冠/雷纹长兵呈明显设计递进），再叠加独立雷轮/云雾 VFX 层；
   - 跑 `portrait_tier_qa.py` 生成报告与三档并排对比图 → 人工在工坊审图台按 `portrait2d` 产线单独签收写入账本。
2. **Live2D 开源动态样板**：
   - 在本机 Comfy Desktop 配置 `ComfyUI-See-through` 节点与拆层工作流，对琼霄 `core` 图执行语义拆层与遮挡补洞；
   - 接入开源 MIT 绑定器（优先评估 `lobehub/lobe-live2d-editor` 或 `zeikar/iki`）微调眨眼、视线、微表情与发丝/飘带物理，并在 `js-next` 通过 `registerHeroLive2DRuntime('webgl-rig-v2', ...)` 挂入 `HeroVisualSlot`；
   - 跑 `motion_qa_v2.mjs` 产出录屏与逐帧报告 → 人工看 3–5 秒实机录屏后按 `live2d` 产线单独签收。
3. **3D 务实样板与试点对比**：
   - 先用多视图参考 + PBR 法线/ORM 派生 + 15 骨可编辑 `.blend` 精修导出琼霄战场安全版 GLB（≤12k 面、≤1024²），在修复后的客户端与真机验证材质与帧率；
   - 作为独立试点，另建一份琼霄 23 骨 + 动漫头模 + 8 组基础 morph 的展示版，记录实际手工工时与真机多实例内存，提交负责人裁定是否向其他旗舰扩展。
4. **微型正反例校准集与真机验收**：
   - 收集琼霄 + 3–5 名典型将（含男/女/重甲/飘带）的正例，并构造至少 15 组覆盖全部红线的反例（同图、VFX-only、rigid-shared、露洞、缺源 GLB、未人工签收），验证机检反例漏放率为 0；
   - 跑 `pnpm art:apk`，在真实 Android 设备实测 2D/Live2D 交互与 3x3 战场满员 3D 帧率及内存。

---

### 任务包 D（P2）：10 将校准试点与批量 VLM 复核

- 样板经负责人签收后，选取 10 名跨品阶/跨性别/跨服装复杂度武将执行端到端试产；
- 确定性硬门逐将即时跑，VLM 语义打分在批末集中唤醒本地 Strata Qwen4（18500 端口）统一批审；
- 产出误拦/漏拦统计、工时统计与真机性能报告，锁定 `qc_rules.v2.json` 正式阈值后方可开启 395 将分批量产。

---

## 3. 交付审计门禁（交回独立审计时必附）

1. `pnpm -r typecheck`、`pnpm art:test`、`pnpm --filter @js/client test`、`pnpm --filter @js/client build` 全绿；
2. 5 类阻断负例实测日志（证明未冻结 brief、同图三档、硬门失败、哈希漂移、未人签均无法导出运行包）；
3. 琼霄三档去 VFX 对比图、Live2D 3–5 秒实机录屏 + 逐帧指标、3D 多视角转面与真机截屏/内存数据；
4. 严格区分「已实测通过」与「未验证」，绝不把 `AUTO_PASS` 报告为最终签收。
