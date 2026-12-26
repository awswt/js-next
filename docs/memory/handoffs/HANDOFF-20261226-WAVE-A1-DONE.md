# HANDOFF — Wave A1 主城美术接入完成（2026-12-26）

> 对应 [`HANDOFF-20261226-ART-INTEGRATION-PLAN.md`](./HANDOFF-20261226-ART-INTEGRATION-PLAN.md) 与 [`FULL-GAMEPLAY-PARITY-DIFF-REPORT-20261225.md`](../../FULL-GAMEPLAY-PARITY-DIFF-REPORT-20261225.md)（2026-12-26 重排路线）的阶段 0 Wave A0/A1；下一波为 **Wave A2（Ch.80 技能级 VFX 目录接线 + Ch.79 原版 88 战斗 SFX 接线）**。

## 1. 交付状态

| 波次 | 状态 | 提交 / 分支 |
| --- | --- | --- |
| Wave A0 基线分组提交 | ✅ 完成 | `main`：`ceff2e6`、`5282543`、`43b7c1d`、`de0d6fa`（本轮之前已在 main） |
| Wave A1 主城美术接入 | ✅ 已审计通过 + 3 项 P2 已收口，合入 `main` | 分支 `feat/art-integration-wave-a1`：`c908c06` + `2c23141` + P2 修复 `d95f0ad` |
| Wave A2 技能 VFX + 原版 88 战斗 SFX | ⏭ 下一波（新开会话 + 独立分支 `feat/art-wave-a2-vfx-sfx`） | 本交接后由新 DSH 会话直接启动 |

## 2. Wave A1 改动清单（`c908c06`）

- **主城特效贴图纠错** `apps/client/src/scenes/capital/CapitalOriginalFxLayer.tsx`
  - 原 `BUILDING_FX_TEXTURES` 把 `ui_zhucheng_dongtian / fengshentai / shangpu / techanjishi / tu` 错配到兵营/招贤/钱庄等建筑；现改为 batch_07a 原版主城三贴图按语义一一对应：`ui_zhucheng_zhujuefudi`（主角府邸）→ MAIN_HALL、`ui_zhucheng_lingqichi`（灵气池）→ SPIRIT_SPRING、`ui_zhucheng_lianbaoshi`（炼宝室）→ FORGE；其余 3 建筑（兵营/银库/聚贤馆）移除错配贴图，改用独立配色的程序化径向光环（`BUILDING_AURA_PALETTE` + `uHasMap=0`）并保留 `beam_pillar.webp` 光柱。
  - 删除 5 张错配旧贴图（`public/assets/vfx/capital/`），新增 3 张正确贴图在 A0 已入库；运行时日志确认 Capacitor 仅请求这 3 张。
- **岛屿灵兽升级**（Ch.43：不再硬编码旧 `wolf_hd.glb`）
  - 新增 `apps/client/src/scenes/capital/beast-roster.ts`：batch_04 原版四灵兽 `whitetiger`（白虎·55 骨）/`hundun`（混沌·39 骨·双网格翼+身）/`lion01b`（瑞狮·54 骨）/`beast01b`（上古异兽·28 骨），按事件 id 做 FNV-1a 确定性哈希轮换（同 id 恒同外观，无随机源、不触碰服务端数值）。
  - `CityEventNode.tsx`：BEAST 事件加载蒙皮 GLB，播放 `/stand/i` 待机动画，稳稳踏地并缓慢摆首巡视；其余事件节点不变。
  - `stabilizeBeastMaterials()`：把 beast01b/hundun 的 BLEND 材质（贴图 alpha 仅作毛发/翼膜镂空）稳定为 `alphaTest=0.45` 的不透明队列渲染——写深度、可遮挡身后加色光柱、恢复投影，修复此前被光柱冲淡发粉的问题。
  - 四只灵兽经 gltf-transform 转 512 WebP 贴图后存于 `public/assets/models/beasts/`，共 4 个 GLB 约 2.2MB。
- **蒙皮包围盒修复** `creature-glb-cache.ts`
  - `loadNormalizedCapitalGlb` 原用 `Box3.setFromObject`，对 `SkinnedMesh` 只取未蒙皮绑定几何盒（偏移且偏小），导致居中/贴地/归一化尺寸失真；新增 `computeModelBounds()` 对蒙皮网格用蒙皮后真实顶点范围，静态网格语义不变（建筑/植被零影响）。
- **工坊 / 商店页签跳转修复**
  - 新增 `apps/client/src/ui/overlays/legacy-tab-map.ts`（`mapLegacyShopTab`）：旧 `'workshop'`（资源工坊）此前落到 default → `'featured'`，导致建筑弹窗「前往坊市」看似无反应；现显式映射到含简单资源包的 `'market'`，并补齐 `privilege/vip→privilege`、`limited→limited`、`market/diamond→market`、`vault→vault`、`exchange/mystery→exchange`、`back→back`、其余 `featured`。`ModalHost.tsx` 改为调用该映射。
- **测试**
  - 新增 `apps/client/src/__tests__/wave-a1-capital-art.test.ts`；更新 `capital-perf.test.ts`（主城 DrawCall 预算口径随灵兽网格数修正）。

## 3. 验证证据

- `pnpm --filter @js/client typecheck` ✅ 0 错误
- `pnpm --filter @js/client test` ✅ 59 文件 / 333 用例全绿（含新增 Wave A1 用例）
- `pnpm --filter @js/client android:apk`（vite build + cap sync + gradle assembleDebug）✅ BUILD SUCCESSFUL；最终 APK `apps/client/android/app/build/outputs/apk/debug/app-debug.apk`（约 234.5MB，2026-12-26 13:45:51）
- MuMu 12 模拟器（`127.0.0.1:16448`，1920×1080）streamed 安装成功并冷启动：
  - logcat `Capacitor: Handling local request .../assets/models/beasts/<species>.glb`，无 GLTFLoader / 未捕获异常报错；
  - 经多轮过期刷新波次命中全部四种灵兽，逐一隔离截图确认模型贴图正常、实心渲染、无黑块、无被光柱冲淡：
    - `whitetiger.glb`：世界 AABB 3.05m 占地 / 高 2.27m，55 骨，白色虎纹清晰；
    - `hundun.glb`：约 3.7m 翼展 / 高 3.12m，39 骨，双翼红身实心无破面；
    - `lion01b.glb`：约 2.95m 占地 / 高 1.68m，54 骨，橙红瑞狮清晰；
    - `beast01b.glb`：约 2.93m 占地 / 高 1.68m，28 骨，獠牙异兽实心可见，材质已为 `transparent:false, alphaTest:0.45, depthWrite:true, castShadow:true`。
  - 验收用临时 CDP 调试钩子已从 `CapitalScene.tsx` 移除，最终 APK 为干净构建。
- 证据目录（仓库外）：`E:\google\workspace\js\art\verify_shots\`（`a1_final_native.png`、`a1_whitetiger_isolated.png`、`a1_hundun_isolated.png`、`a1_lion_isolated2.png`、`a1_beast01b_isolated2.png` 等）。

## 4. 独立审计结论与下一步重排指引（2026-12-26）

- **独立审计结论（PASS · 0 P0 / 0 P1）**：已完成全量源码审查、`git diff --check`、LFS 指针核验（4 只灵兽共 2.21 MB）及独立复跑 `client typecheck` / `test`（59 文件 333 项）/ `build` 全绿，允许合并 `main`（合入后注意保留或单独处理 `docs/AGENTS.md` 等工作区文档改动）。
- **3 项 P2 收口结果（提交 `d95f0ad`，已全部修复关闭）**：
  1. **气泡高度跟随真实模型**：新增 `apps/client/src/scenes/capital/city-event-metrics.ts`，`CityEventNode` 在灵兽加载完成后以 `loaded.height`（如混沌 3.12m）替换占位高度计算 `bubbleY` / 命中球参数，并因 `bubbleY` 依赖变化自动重注册 `registerBubbleAnchor`（`BubbleProjector` 当帧生效，不重建 DOM）；
  2. **材质克隆与动画缓存释放**：`stabilizeBeastMaterials` 改为先 `clone()` 再转 `alphaTest` 不透明渲染（源共享材质零改动，同一源材质在同一实例内复用克隆体），返回独占材质数组；新增 `disposeBeastRuntimeResources()` 在 `CityEventNode` 卸载时执行 `stopAllAction()` + `uncacheRoot(root)` + 释放克隆材质（不触碰共享几何/贴图）；
  3. **三次拖拽误完成事件根因修复**：定位到旧 `CameraRig` 多指/指针泄漏下 `size===1` 分支不刷新抑制窗口、仅看净位移漏判往复滑动、以及拖拽在右侧 HUD「城中奇遇」快捷按钮上松手触发按钮 `onClick` 三条穿透路径。新增纯逻辑 `DragGestureGuard`（`drag-gesture-guard.ts`）接管指针生命周期与抑制窗口；`CameraRig` 将 `pointermove/pointerup/pointercancel` 挂到 `window` 并在 `window` 捕获阶段拦截拖拽窗口内的 `click`（同时保护 3D 模型、DOM 气泡与 HUD 按钮），`window blur` 自动清残留指针。13 项专项回归用例覆盖三次连续拖拽、往复滑动、双指抬一指、阈值边界与材质/缓存释放。
  - **真机复核留待 Wave A2 APK 回归顺带执行**：下次打包 APK 上 MuMu 12 时，在主城连续做 5 次拖拽/双指缩放（含手指停在右侧奇遇按钮区域松手），确认无一次误触发事件即可。
- **P2 收口后自检**：`pnpm --filter @js/client typecheck`（0 错误）、`test`（60 文件 / 346 用例全绿）、`build`（成功）全通过。
- **既有布局说明**：默认正面视角下 BEAST 事件点 (4.5, −2.5) 位于铁匠铺屋顶与樱花树之后，灵兽中心随原版待机动画有 0.3–1.6m 轨迹漂移，不影响点击与事件逻辑。
- **下一步 Wave A2（按重排路线执行，请新开 DSH 会话并切 `feat/art-wave-a2-vfx-sfx`）**：
  1. **Ch.80 技能级 VFX 目录接线**：将 `batch-vfx-catalog.generated.json` 接入 `OriginalFxProPlayer.ts` / `hero-vfx-profiles.ts`，以 `_skillName` / `skill_animations` 真实派发特效；同步定死后续 3D 资产的 `gltf-transform` 压缩与外部静态/按需加载规范（当前 Debug APK 已 234–244 MB，严禁把 780 套裸塞进 APK）。
  2. **Ch.79 原版 88 战斗 SFX 接线（自旧阶段 3 提前合并）**：将 `cues.ts` 接入 `resolveSkillSoundPaths` 激活已转码的 88 个原版战斗音效，补齐 `skill_sounds` 缺口并预留角色 VO（Ch.78）音轨总线。
  3. **暂停旧 Wave A3 / A4 全量替换以防返工**：Wave A2 结束后，立刻转入 `FULL-GAMEPLAY-PARITY-DIFF-REPORT-20261225.md` **阶段 1（Ch.03 发奖底层 + Ch.75/76/77/67 安全与存档基建）→ 阶段 2（Ch.01/02/04/05/23 战斗 4×4 与灵兽回放统一，并在新坐标系上并入原 Wave A3 3D 战场与灵兽挂点）→ 阶段 3（双轨清理、养成与地宫产出闭环、主角形态与缺失 53 将补齐，最后并入原 Wave A4 36–47 骨全量武将替换）**。Wave A2 期间最多只做 3 试点武将骨骼/压缩技术验证，不做全量替换。
