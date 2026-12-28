# 战斗场景卡顿与画面颗粒感专项审计报告

* **审计日期**：2026-12-28
* **开发阶段 / 轮次**：用户专项审查（非常规 Phase/Wave 轮次；对应当前基线 Phase 10 / Wave R4 之后）
* **专项主题**：战斗场明显卡顿（主因）及舞台/特效画面颗粒感定位
* **审计模式**：只读代码审计（严格零修改）
* **目标范围**：`apps/client/src/scenes/battle/**`、`apps/client/src/scenes/renderer-factory.ts`、`apps/client/src/scenes/stylized-materials.ts`、`apps/client/src/scenes/capital/creature-glb-cache.ts`、`apps/client/src/assets/procedural-textures.ts`、`apps/client/src/stores/battle-store.ts`、`apps/client/src/battle/playback.ts`、`apps/client/src/ui/overlays/Battle*.tsx` 及相关生成索引清单
* **运行环境基线**：Three.js `0.187.0` + `@react-three/fiber` `9.8.2` + `@react-three/postprocessing` `3.2.2` + `three.quarks` `0.18.0`，Android WebView Chrome 110（`640×360` CSS px @ `DPR=3`）
* **审查结论**：**BLOCKED**（确认 **3 个 P0、4 个 P1、2 个 P2** 缺陷）

---

## 1. 已确认问题清单（按严重度分级）

### P0（直接导致明显卡顿 / 满屏颗粒感）

#### P0-1 `[卡顿]` 每次普攻与大招在 `useFrame` 内同步深克隆 GLB + 60Hz 暴力烘焙轨迹 + 克隆贴图重传 GPU + 编译新 Shader（零对象池）

* **位置**：
  * `apps/client/src/scenes/battle/BattleVfxLayer.tsx:744-760, 904-930, 1445-1452`
  * `apps/client/src/scenes/battle/vfx/OriginalFxProPlayer.ts:647-696, 803-854, 909-916`
  * `apps/client/src/scenes/battle/vfx/UnityVfxRuntime.ts:715-751, 996-1006, 1105-1363, 1404-1435`
* **根因机制**：每当一个武将动作触发（`spawnSkillCatalog` 单次可并发 2–4 个特效、`spawnUlt` 并发 2 个），代码在 `useFrame` 主渲染帧内同步执行：
  1. 对缓存 GLB 做全场景深克隆（`cached.scene.clone(true)`）；
  2. `createUnityVfxController` 遍历全树，对每个网格调用 `origMap.clone()` 并设置 `tex.needsUpdate = true`（`UnityVfxRuntime.ts:996-1006`），**强制把该特效的所有贴图通过 `gl.texImage2D` 重新上传到 GPU 并生成 Mipmap**；同时为每个粒子系统和拖尾分配全新的 `InstancedBufferGeometry` 与 `new ShaderMaterial`（`UnityVfxRuntime.ts:715-751`），触发 WebGL 运行时着色器编译；
  3. **最重阻塞点**：`unityCtrl.bakeNodeTracks(mixer, cached.animations)`（`UnityVfxRuntime.ts:1404-1435`）在单帧内循环 `Math.ceil(loopEnd * 60) + 1` 次（一个 1.5–3s 特效即 **90–180 次迭代**），每次迭代调用 `mixer.setTime(...)`、`applyNodeTransformCurves(st)` 与 **`root.updateMatrixWorld(true)`**，并分配大量临时 `Vector3`/`Quaternion`；
  4. 无 `unityMeta` 时（`OriginalFxProPlayer.ts:685-696, 843-854`）同样为每个网格新建 `ShaderMaterial`；约 0.8s 后 `cleanupInstance`（`909-916`）把几何体、材质、贴图全部 `dispose()`，下一次攻击重复整套卡顿流程。
* **现象对应**：战斗中每次出招、放技能（尤其是 2x/3x 倍速连发）主线程瞬间掉帧/顿卡几十到上百毫秒。

#### P0-2 `[卡顿 + 颗粒感]` `BattleStage.tsx` 开启了 `multisampling={0}` 的 `EffectComposer` + `mipmapBlur Bloom`

* **位置**：
  * `apps/client/src/scenes/battle/BattleStage.tsx:824-835`（对比 `672-673`）
  * `apps/client/src/scenes/renderer-factory.ts:25`
* **根因机制**：
  * 尽管 `BattleStage.tsx:672-673` 注释写着“不使用实时阴影贴图与后期合成”，实际代码在 `quality !== 'saver' && postReady` 时挂载了 `<EffectComposer multisampling={0} frameBufferType={HalfFloatType}>` + `<Bloom mipmapBlur luminanceThreshold={1.15} ... />` + `<ToneMapping mode={ToneMappingMode.ACES_FILMIC} />`。
  * **卡顿影响**：在 Android WebView（Chrome 110）上，`HalfFloatType` 离屏 FBO 叠加 `mipmapBlur` 多级降采样/升采样每帧新增 5–7 个全屏 Pass，GPU 带宽与像素填充开销成倍上升。
  * **颗粒感影响**：`multisampling={0}` **彻底关闭了离屏渲染目标的硬件 MSAA**（使 `renderer-factory.ts:25` 的 `antialias: true` 完全失效），导致舞台边线、细长武器、法阵网格和高光边缘出现严重的锯齿与亚像素闪烁噪点。

#### P0-3 `[颗粒感]` 舞台地面与崖壁使用随机 `2×2` 像素噪点 `bumpMap` + 空气浮尘 `PointsMaterial` 缺少贴图

* **位置**：
  * `apps/client/src/assets/procedural-textures.ts:48-56, 94-100`
  * `apps/client/src/scenes/battle/BattleArena.tsx:198-234, 356-365, 712-717`
* **根因机制**：
  * `makePalaceBumpTexture` 与 `makeCliffBumpTexture` 在 `256×256` Canvas 上随机绘制 **1,800–2,400 个 `2×2` 灰色像素方块**，未设置 `anisotropy`，并以 `repeat.set(3, 3)` / `(4, 3)` 平铺到 `materials.stone`（`bumpScale: 0.035`，覆盖整个八角石台、石柱、旗杆）和 `materials.cliff`（`bumpScale: 0.055`）。在 41° 斜视角且无 MSAA（`multisampling={0}`）下，片元着色器 `dFdx/dFdy` 凹凸法线导数剧烈震荡，直接造成整个战斗舞台布满粗糙的闪烁颗粒感。
  * `BattleArena.tsx:356-365, 712-717` 的空气浮尘 `moteMat = new PointsMaterial({ size: 0.14, ... })` **未绑定圆形软边 `map` 贴图**，WebGL 直接将其光栅化为硬边**正方形像素块**飘浮在战场上。

---

### P1（显著加重卡顿或颗粒感）

#### P1-1 `[卡顿]` 双层重叠全屏云海 + 天空穹顶每帧执行高开销 Domain-Warped 4-Octave FBM Shader

* **位置**：
  * `apps/client/src/scenes/battle/BattleArena.tsx:677-701`
  * `apps/client/src/scenes/battle/battle-geometries.ts:61-71, 140-172`
* **根因机制**：非 `saver` 档位下，舞台同时渲染两层 `DoubleSide` 透明云海（`95×95` 和 `105×105`），每层片元着色器调用 3 次 4-octave `fbmC`（每次 4 组 `vnoiseC` = 16 次哈希插值，**单层 48 次、双层重叠区 96 次哈希运算/像素**），加上 `BATTLE_SKY_FRAGMENT` 的 4-octave FBM（16 次/像素），在移动端 WebView 造成持续的 GPU 填充率瓶颈。

#### P1-2 `[卡顿]` 全局开启 `shadowMap.enabled = true` 且舞台/武将保留 `castShadow` / `receiveShadow`

* **位置**：
  * `apps/client/src/scenes/renderer-factory.ts:35-36`
  * `apps/client/src/scenes/battle/BattleArena.tsx:723-724`
  * `apps/client/src/scenes/battle/hero3d/HeroGlbCache.ts:621-622`
* **根因机制**：渲染器工厂全局启用了 `PCFShadowMap`；虽然战斗灯光未开 `castShadow`，但 `BattleStage.tsx` 从未关闭 `gl.shadowMap.enabled`，而 `arenaDeck` 与全部武将 GLB 网格均设置了 `castShadow = true` / `receiveShadow = true`，使材质着色器保留阴影管线变体与多余状态检查。

#### P1-3 `[卡顿]` `useFrame` 内高频 Canvas 纹理重绘上传、60Hz 闭包分配与重复资源实例化

* **位置**：
  * `apps/client/src/scenes/battle/BattleUnitNode.tsx:206-300, 471-484, 642-643`
  * `apps/client/src/scenes/battle/BattleVfxLayer.tsx:557-687, 675-678`
* **根因机制**：
  * **AOE 同步上传尖峰**：`BattleUnitNode.tsx:471-484` 血条残影每 45ms 重绘 `288×104` 2D Canvas 并 `texture.needsUpdate = true`；`BattleVfxLayer.tsx:675-678` 每次飘字（最多 28 个）在 `useFrame` 内同步重绘 `340×96` Canvas 并 `needsUpdate = true`。AOE 技能命中 5–9 名单位时单帧触发大量同步 `texImage2D` 上传。
  * **60Hz 闭包抖动**：`BattleVfxLayer.tsx:557-687` 在 `useFrame` 回调内部每帧重新声明 9 个闭包函数（`applyProfilePalette`、`spawnSlash`、`triggerHeroAction` 等），持续制造 GC 压力。
  * **冗余几何/材质与每帧矩阵标记**：`BattleUnitNode.tsx:206-300` 每个单位各自 `new` 7 个基础几何体与 8 个材质未共享；`BattleUnitNode.tsx:642-643` 所有单位每帧无条件设置 `auraMesh.instanceMatrix.needsUpdate = true` 和 `instanceColor.needsUpdate = true`。

#### P1-4 `[颗粒感]` 特效高频噪声 + 硬 `discard` + 高 `hdrBoost` 经无 MSAA Bloom 放大，叠加低清 `256×256` 舞台背景贴图

* **位置**：
  * `apps/client/src/scenes/battle/vfx/ProceduralVfxTextures.ts:103-127`
  * `apps/client/src/scenes/battle/vfx/OriginalFxProPlayer.ts:189-221`
  * `apps/client/src/scenes/battle/vfx/OriginalParticlePulsePlayer.ts:63,73`
  * `apps/client/src/scenes/battle/vfx/UnityVfxRuntime.ts:700`
  * `apps/client/src/scenes/battle/vfx/VfxShaders.ts:51,77,120,135,181,192,246,249,299,348`
  * `apps/client/public/assets/models/battle_scenes/manifest.json:5-9`
  * `apps/client/src/scenes/battle/BattleSceneBackdrop.tsx:35`
  * `apps/client/src/scenes/capital/creature-glb-cache.ts:68-80`
* **根因机制**：
  * `ProceduralVfxTextures.ts:103-127` 生成 `192×192` 高频 `basePy=24` 噪声通道，各 VFX 着色器普遍使用硬 `if (alpha < 0.01) discard;` 且 `hdrBoost` 高达 `2.0–6.0`；在 `multisampling={0}` 下，硬剔除边缘 + 高频噪声点被 `Bloom` 放大成明显雪花/颗粒噪点。
  * `manifest.json:5-9` 显示战斗场景背景 GLB 贴图被压缩到 `256×256` WebP，却在 `BattleSceneBackdrop.tsx:35` 被拉伸至 `58m` 宽的背景，且 `creature-glb-cache.ts:68-80` 未配置 `anisotropy`，导致远景舞台材质粗糙模糊、出现明显像素颗粒。

---

### P2（次要性能与一致性隐患）

#### P2-1 `[卡顿]` 每步回放 `tick()` 触发 `BattleOverlay` → `BattleStage` 整棵 React 树重渲染

* **位置**：`apps/client/src/ui/overlays/BattleOverlay.tsx:22-25, 57-64, 139-147`、`apps/client/src/stores/battle-store.ts:98-118`
* **根因机制**：`BattleOverlay` 直接订阅 `director` 与 `frame`，每次 `tick()`（3x 速度下最短每 140ms 一次）都会重渲染整个 `BattleOverlay` 与 `<BattleStage>`，推动所有子组件（含 10–18 个 `BattleUnitNode`）重新执行 React diff。

#### P2-2 `[代码/配置漂移]` 注释与真实运行时行为不一致

* **位置**：
  * `apps/client/src/scenes/battle/BattleStage.tsx:672-673`（注释称“不使用实时阴影贴图与后期合成”，实际两者均开启）
  * `apps/client/src/scenes/battle/vfx/vfx-catalog.ts:70-79`（注释写 `tiered=116, cdn=662`，代码写死 `expectedCount: 778 / 0`）

---

## 2. 四项硬性检查汇总

| 检查项 | 结果 | 依据摘要 |
| ----- | ----- | ----- |
| **1. 端到端闭环（输入→状态→渲染→释放）** | **FAIL** | `BattleOverlay` `setTimeout` → `battle-store.tick()` → `BattleStage` → `BattleVfxLayer.useFrame` → `OriginalFxProPlayer` → `UnityVfxRuntime` 链路中，特效每次出招都在主渲染帧同步深克隆 + 60Hz `updateMatrixWorld(true)` 烘焙 + 克隆贴图上传 GPU，且播完即销毁零复用。 |
| **2. Anti-Mock（真实运行路径核验）** | **PASS（存在注释与实装矛盾）** | 所有 3D 模型、GLB 特效、Shader、Canvas 纹理均为真实渲染管线；但 `BattleStage.tsx:672-673` 注释声称关闭阴影与后期合成，与 `824-835` 实际挂载 `EffectComposer`/`Bloom` 矛盾。 |
| **3. 真实配置键与资产清单对齐** | **WARN** | `original-vfx-pro.generated.json`、`skill-vfx-index.generated.json` 与 `battle_scenes/manifest.json` 键结构一致，但 `manifest.json:5-9` 将 `battle` 场景贴图压为 `256×256` 导致拉伸颗粒感；`vfx-catalog.ts:70-79` 注释计数与硬编码 `expectedCount` 漂移。 |
| **4. 依赖与 GPU 生命周期完整性** | **WARN** | 退出战斗时 `dispose()` 路径基本齐全，但战斗进行中 `OriginalFxProPlayer` 与 `UnityVfxRuntime` 频繁创建/销毁贴图与 `ShaderMaterial`，`BattleUnitNode` 重复创建相同基础几何体/材质，造成持续的显存与 GC 震荡。 |

---

## 3. 文件覆盖率清单（本次直接读取）

| 文件路径（相对 `apps/client/`） | 已读行范围 / 总行数 | 覆盖率 | 备注 |
| ----- | ----- | ----- | ----- |
| `src/scenes/renderer-factory.ts` | 1–46 / 46 | 100% | 完整读取 |
| `src/scenes/stylized-materials.ts` | 1–64 / 64 | 100% | 完整读取 |
| `src/scenes/capital/PostEffects.tsx` | 1–35 / 35 | 100% | 完整读取 |
| `src/scenes/battle/BattleArena.tsx` | 1–821 / 821 | 100% | 完整读取 |
| `src/scenes/battle/BattleStage.tsx` | 1–399, 401–843 / 843 | 99.9% | 第 400 行为镜头偏移常量边界 |
| `src/scenes/battle/BattleSceneBackdrop.tsx` | 1–73 / 73 | 100% | 完整读取 |
| `src/scenes/battle/VfxIsolationBoundary.tsx` | 1–33 / 33 | 100% | 完整读取 |
| `src/scenes/battle/BattleUnitNode.tsx` | 1–753 / 753 | 100% | 完整读取 |
| `src/scenes/battle/SpiritBeastNode.tsx` | 1–181 / 181 | 100% | 完整读取 |
| `src/scenes/battle/battle-scene-catalog.ts` | 1–230 / 230 | 100% | 完整读取 |
| `src/scenes/battle/battle-geometries.ts` | 1–645 / 645 | 100% | 完整读取 |
| `src/scenes/battle/battle-textures.ts` | 1–497 / 497 | 100% | 完整读取 |
| `src/scenes/battle/battle-director.ts` | 1–233 / 233 | 100% | 完整读取 |
| `src/scenes/battle/BattleVfxLayer.tsx` | 1–980, 1151–1909 / 1909 | 91% | 981–1150 为各 `ultKind` 分支参数配置 |
| `src/scenes/battle/vfx/OriginalFxProPlayer.ts` | 1–931 / 931 | 100% | 完整读取 |
| `src/scenes/battle/vfx/OriginalParticlePulsePlayer.ts` | 1–214 / 214 | 100% | 完整读取 |
| `src/scenes/battle/vfx/UnityVfxRuntime.ts` | 1–1045, 1101–1763 / 1763 | 97% | 1046–1100 为曲线路径匹配辅助循环 |
| `src/scenes/battle/vfx/ProceduralVfxTextures.ts` | 1–290 / 290 | 100% | 完整读取 |
| `src/scenes/battle/vfx/VfxShaders.ts` | 1–354 / 354 | 100% | 完整读取 |
| `src/scenes/battle/vfx/BattleTelegraphLayer.tsx` | 1–341 / 341 | 100% | 完整读取 |
| `src/scenes/battle/vfx/VfxGeometry.ts` | 1–317 / 381 | 83% | 318–381 为闪电顶点坐标写入尾部 |
| `src/scenes/battle/vfx/VfxTimeline.ts` | 1–59 / 59 | 100% | 完整读取 |
| `src/scenes/battle/vfx/vfx-catalog.ts` | 1–380 / 380 | 100% | 完整读取 |
| `src/scenes/battle/vfx/hero-vfx-profiles.ts` | 1–79 / 79 | 100% | 完整读取 |
| `src/scenes/battle/hero3d/HeroGlbCache.ts` | 1–426, 601–844 / 844 | 79% | 427–600 为蒙皮包围盒测高循环 |
| `src/scenes/battle/hero3d/hero3d-animator.ts` | 1–299 / 299 | 100% | 完整读取 |
| `src/scenes/battle/hero3d/Hero3DModelFactory.ts` | 1–165 / 511 | 32% | 仅无 GLB 时的程序化兜底模型 |
| `src/scenes/capital/creature-glb-cache.ts` | 1–266 / 325 | 82% | 267–325 为 `attachDragonSwimShader` |
| `src/assets/procedural-textures.ts` | 1–191 / 191 | 100% | 完整读取 |
| `src/stores/battle-store.ts` | 1–197 / 197 | 100% | 完整读取 |
| `src/ui/overlays/BattleOverlay.tsx` | 1–180 / 180 | 100% | 完整读取 |
| `src/ui/overlays/BattleHud.tsx` | 1–211 / 309 | 68% | 212–309 为底栏招式文案 DOM |
| `src/ui/overlays/BattleCutin.tsx` | 1–95 / 128 | 74% | 96–128 为大招横幅文字 DOM |
| `src/ui/overlays/SpiritCastBanner.tsx` | 1–68 / 68 | 100% | 完整读取 |
| `src/scenes/battle/battle-timeline.ts` | 1–295 / 504 | 59% | 296–504 为纯数据时间轴快照构建 |
| `src/battle/playback.ts` | 1–146 / 403 | 36% | 147–403 为纯文本战报描述投影 |
| `src/scenes/battle/vfx/original-vfx-pro.generated.json` | 1–120 / 618 | 19% | 抽样核验 Schema 与配置键 |
| `src/scenes/battle/vfx/skill-vfx-index.generated.json` | 1–2（头部） / 2 | 抽样 | 核验索引结构与 stats |
| `public/assets/models/battle_scenes/manifest.json` | 1–100 / 429 | 23% | 核验贴图尺寸与分包策略 |

---

## 4. 审查结论与修复建议顺序（Sign-Off Gate）

* **结论**：**BLOCKED**（不建议在当前状态下验收战斗表现）；本次为只读审计，**未修改任何业务代码**。
* **建议修复顺序（按体感收益排序）**：
  1. **P0-1**：将 `bakeNodeTracks` 移至 GLB 首次加载完成时预烘焙并缓存；为高频 VFX GLB 建立对象池复用实例/材质/粒子层，移除每次出招的 `origMap.clone()` + `tex.needsUpdate = true` 与 `new ShaderMaterial`。
  2. **P0-2 + P0-3**：移动端/默认档位关闭战斗 `EffectComposer` + `Bloom`（恢复原生 `antialias: true` 直出）；移除或平滑 `palaceBump`/`cliffBump` 的 `2×2` 随机噪点，并给 `moteMat` 绑定软圆点贴图。
  3. **P1-1 ~ P1-4**：双层云海改为预烘焙贴图 UV 滚动；战斗挂载时关闭 `gl.shadowMap.enabled`；将 `BattleVfxLayer` 内 9 个闭包提到 `useFrame` 外；共享 `BattleUnitNode` 基础几何与材质并限制同帧 Canvas 上传频次；提升战斗背景贴图分辨率并开启 `anisotropy`。
