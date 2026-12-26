# HANDOFF — Wave A1 主城美术接入完成（2026-12-26）

> 对应 [`HANDOFF-20261226-ART-INTEGRATION-PLAN.md`](./HANDOFF-20261226-ART-INTEGRATION-PLAN.md) 的 Wave A0/A1；下一波为 Wave A2（Ch.80 技能级 VFX 目录接线）。

## 1. 交付状态

| 波次 | 状态 | 提交 / 分支 |
| --- | --- | --- |
| Wave A0 基线分组提交 | ✅ 完成 | `main`：`ceff2e6`、`5282543`、`43b7c1d`、`de0d6fa`（本轮之前已在 main） |
| Wave A1 主城美术接入 | ✅ 完成，待 Gemini 独立审计 | 分支 `feat/art-integration-wave-a1` 提交 `c908c06`（17 文件，+346/−66） |
| Wave A2 技能级 VFX 目录接线 | ⏭ 下一波 | 尚未开始 |

## 2. Wave A1 改动清单（`c908c06`）

- **主城特效贴图纠错** `apps/client/src/scenes/capital/CapitalOriginalFxLayer.tsx`
  - 原 `BUILDING_FX_TEXTURES` 把 `ui_zhucheng_dongtian / fengshentai / shangpu / techanjishi / tu` 错配到兵营/招贤/钱庄等建筑；现改为 batch_07a 原版主城三贴图按语义一一对应：`ui_zhucheng_zhujuefudi`（主角府邸）→ MAIN_HALL、`ui_zhucheng_lingqichi`（灵气池）→ SPIRIT_SPRING、`ui_zhucheng_lianbaoshi`（炼宝室）→ FORGE；其余建筑不再挂错配贴图，仅保留风格化 `beam_pillar.webp` 光环。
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

## 4. 已知说明 / 留给审计与下一波

- 默认正面视角下 BEAST 事件点 (4.5, −2.5) 位于铁匠铺屋顶与樱花树之后，光柱/灵兽被前景景物遮挡属场景布局既有现象；玩家拖动旋转视角即可看到。灵兽中心随各自动画姿态有 0.3–1.6m 漂移（beast01b 的 stand 动画位移最大），属原版动画自身轨迹，不影响点击/事件逻辑。
- 工作区仍有 `docs/AGENTS.md` 与 `docs/FULL-GAMEPLAY-PARITY-DIFF-REPORT-20261225.md` 的外部改动，未纳入本次提交。
- 未推送远端；待 Gemini 审计通过后再合并 `main`。
- 下一步 Wave A2：把 `batch-vfx-catalog.generated.json` 接入 `OriginalFxProPlayer.ts` / `hero-vfx-profiles.ts`，以 `battle_effects` / `skill_animations` 的原版 `_skillName` 驱动查找；同步脚本 `tools_art/unified_upgrade/sync_vfx_to_js_next.py --all`（外部静态托管/懒加载，控制 APK 体积），严格 `dispose()` 与 DrawCall 预算。
