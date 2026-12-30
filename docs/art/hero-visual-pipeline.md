# 武将视觉资产运行管线（Live2D / 3D / 2D）

> 定位：美术工坊插件只负责**离线生产与导出**；游戏仓库只负责**运行契约 → 校验导入 → 运行时选型 → 按需渲染**。
> 游戏进程内不做 AI 建模、绑骨、动作生成；这些全部在插件/Blender/ComfyUI/外部生成服务中完成，最终以标准运行包交付。

## 1. 全链路

```text
美术工坊（插件，离线）
  2D 原画 → Live2D 拆分/绑骨/表情 → Cubism 导出（model3.json + moc3 + 贴图…）
      或 → 3D 生成 → 绑骨 → 动作（idle/attack/hit/ultimate/die）→ GLB
      或 → 三阶立绘 / 头像 / 特写（WebP）
        │  审核通过后导出 runtime-bundle.json + 文件
        ▼
游戏仓库导入器  tools/art-ingest/hero-visual-import.mjs
  校验 manifest / 文件哈希 / 字节数 / 路径安全 / GLB 动画名
  → 投放到 apps/client/public/anime-heroes/ 与 public/assets/models/heroes/
  → 生成唯一索引 apps/client/src/assets/hero-visual-index.generated.json
        ▼
客户端注册表    assets/hero-visual-registry.ts      （只按 templateId 精确取，不跨武将借图）
表现层策略      data/tables/seed/hero-visual-policy.json（每个界面优先级外置）
表现层解析      assets/hero-visual-resolver.ts      （纯函数：live2d / model3d / portrait2d / none）
展示槽          ui/visual/HeroVisualSlot.tsx         （Live2D → 3D → 2D，失败自动尝试下一种）
运行时适配      HeroLive2DView.tsx（可缺席） / HeroPreview3D.tsx（GLTF） / HeroGlbCache.ts（战斗）
```

关键点：**索引是唯一事实来源**。客户端不再手写「哪些武将有 Live2D/3D」白名单；插件发布并重新导入后自动生效。

## 2. 各层职责与文件

| 层 | 文件 | 职责 |
| --- | --- | --- |
| 共享契约 | `packages/shared/src/schemas/hero-visual.schema.ts` | 运行包 manifest、客户端索引、表现层策略的 Zod 契约与路径安全校验 |
| 离线导入 | `tools/art-ingest/hero-visual-import.mjs` | 扫描现有 2D/3D 资产；只接收 `approved` 运行包；校验后复制文件并生成索引；`--dry-run` 可预检 |
| 客户端索引 | `apps/client/src/assets/hero-visual-index.generated.json` | 导入器生成；每个武将的 `portrait2d` / `live2d` / `model3d` 绑定与 revision |
| 注册表 | `apps/client/src/assets/hero-visual-registry.ts` | 校验索引、精确查询、列出已绑定模型/Live2D 的武将 |
| 选型策略 | `data/tables/seed/hero-visual-policy.json` | 各展示界面的形态优先级（外置 JSON，不硬编码） |
| 选型解析 | `apps/client/src/assets/hero-visual-resolver.ts` | 按优先级 + 运行时不可用形态选择下一种；立绘按 tier → tier1 → tier2 → tier3 → avatar 回退 |
| Live2D 适配口 | `apps/client/src/assets/hero-live2d-runtime.ts` | 适配器注册表：未安装/抛错返回 `{ ok:false, reason }`；`HeroLive2DView` 据此自动降级 |
| 3D 缓存 | `apps/client/src/scenes/battle/hero3d/HeroGlbCache.ts` | 按索引加载 GLB、SkeletonUtils 克隆独立骨骼、解析逻辑动作名 → 实际 clip 名 |
| 展示槽 | `apps/client/src/ui/visual/HeroVisualSlot.tsx` | 统一 UI 入口；接入养成主舞台、名册卡片、形象品鉴页；无资产时安全占位 |

### 展示位优先级（当前配置）

| surface | 使用位置 | 顺序 |
| --- | --- | --- |
| `stage` | 武将养成主舞台 | live2d → portrait2d → model3d |
| `roster` | 名册/详情卡立绘 | portrait2d → live2d → model3d |
| `battle` | 战斗表现（预留统一选型） | model3d → live2d → portrait2d |
| `portrait` | 通用立绘位 | portrait2d → live2d → model3d |
| `model` | 「形象品鉴」页 | model3d → live2d → portrait2d |

> 当前已注册开源 `layer-rig-v1` 与 `webgl-rig-v2`（阶段 7 D-01 落地）两套 Live2D 运行时适配器，并在 `hero-visual-index.generated.json` 中发布了 4 套 Live2D 运行包；其余未配置 Live2D 的武将自动按策略回退为 2D 立绘或 3D 模型。

## 3. 插件发布物：运行包 runtime-bundle

在美术工坊完成制作并**人工审图通过**（`review.status = "approved"`）后，执行单独的「运行包导出」阶段（`builtin_runtime_bundle`，对应 Web 角色抽屉「导出运行包」、CLI `bundle`、MCP `studio_export_runtime_bundle`）。导出器只在插件交付目录生成运行包，不直接写游戏仓库 `public/`；默认输出到 `deliverables/runtime/<templateId>/`（含 `runtime-bundle.json` 与筛选后的运行文件）：

```json
{
  "schemaVersion": 1,
  "templateId": "hero_zhaoyun",
  "revision": "rev-20261219-01",
  "status": "approved",
  "generatedAt": "2026-12-19T12:00:00.000Z",
  "variants": {
    "live2d": {
      "runtime": "cubism4",
      "entry": "live2d/hero_zhaoyun.model3.json",
      "fit": { "scale": 1.05, "offsetY": -2 }
    },
    "model3d": {
      "entry": "model3d/hero_zhaoyun.glb",
      "actions": {
        "idle": { "clip": "Idle" },
        "attack": { "clip": "Attack" },
        "hit": { "clip": "Hit" },
        "ultimate": { "clip": "Ultimate" },
        "die": { "clip": "Die" }
      },
      "fit": { "scale": 1 }
    }
  },
  "files": [
    { "role": "live2d", "path": "live2d/hero_zhaoyun.model3.json", "sha256": "<64位小写hex>", "bytes": 1234 },
    { "role": "live2d", "path": "live2d/hero_zhaoyun.moc3", "sha256": "<64位小写hex>", "bytes": 1234 },
    { "role": "model3d", "path": "model3d/hero_zhaoyun.glb", "sha256": "<64位小写hex>", "bytes": 1234 },
    { "role": "portrait2dTier1", "path": "portrait2d/hero_zhaoyun_t1.webp", "sha256": "<64位小写hex>", "bytes": 1234 }
  ]
}
```

规则（由 `hero-visual-import.mjs` 强校验，不满足直接拒绝导入）：

- **插件侧导出规则**：`src/runtime-bundle.mjs` 只收集已落盘的 `.webp` 2D 运行图、`paths.live2dRuntimeDir` 目录（入口默认 `<id>.model3.json`，可用 `tools.runtimeBundle.live2dEntry` 指定）以及 `paths.model3dRuntime` / `model3dAnimRuntime` 的 GLB；缺失的形态跳过而不是伪造。动画名来自读取 GLB JSON chunk；`model3dActions` 未配置时按 `idle/attack/hit/ultimate/die` 与真实 clip 名自动匹配（`die` 兼容 `die/death/dead`），不存在的显式 clip 会被过滤。导出先写 `.staging-*` 临时目录并逐文件回读校验 `bytes`/`sha256`，成功后原子替换该角色运行包目录，失败清理且不影响旧包。`requireApproved` 仅作配置说明，审图门禁不可关闭。
- `status` 只接收 `approved`；`draft` / `rejected` 跳过并记录。同一 `templateId` 不允许出现两个 `approved` 包。
- 所有路径必须为包内安全相对路径；禁止绝对路径、盘符、反斜杠、`.` / `..`。文件字节数与 SHA-256 必须与 manifest 一致；禁止符号链接。
- Live2D 文件必须放在 `live2d/` 下，入口指向 `role=live2d` 的文件；`runtime` 允许 `cubism4`、`layer-rig-v1` 或 `webgl-rig-v2`（见 `HERO_LIVE2D_RUNTIMES`）。文件投放至 `public/anime-heroes/live2d/<templateId>/…`。
- 3D 必须是 `.glb`，入口指向 `role=model3d` 的文件；投放至 `public/assets/models/heroes/<basename>.glb`。建议文件名固定为 `<templateId>.glb`。
- `variants.model3d.actions` 可省略：导入器读取 GLB 内动画名，显式配置的 clip 必须真实存在；未配置的逻辑动作按「大小写不敏感逻辑名 → idle/首 clip」在加载时解析。
- 2D 角色文件名固定：三阶立绘 `<templateId>_t{1,2,3}.webp`、头像 `<templateId>.webp`（`avatar2d`）、特写 `<templateId>.webp`（`cutin2d`）。
- 旧资产（`public/anime-heroes/portraits|avatars|cutins` 与 `public/assets/models/heroes/*.glb`）自动扫描并入索引，`source: "legacy-scan"`；同一武将的已批准运行包会覆盖旧条目对应形态。

## 4. 导入器命令

```powershell
# 插件仓库 game-art-studio（--workspace 指向含 art-studio.config.json 的本游戏工作区根）
node bin/game-art-studio.mjs bundle <assetId> --workspace E:\google\workspace\js --dry-run
node bin/game-art-studio.mjs bundle <assetId> --workspace E:\google\workspace\js

# 仓库根目录 E:\google\workspace\js\js-next
pnpm art:test                                  # 导入器单测（node --test）
pnpm art:ingest --dry-run                      # 预检，不写 public/索引
pnpm art:ingest --bundles E:\path\to\runtime-bundles
pnpm art:ingest --bundles E:\path\to\runtime-bundles --out apps/client/src/assets/hero-visual-index.generated.json
```

不传 `--bundles` 时默认尝试 `../deliverables/runtime`（即工作区根的 `deliverables/runtime`）。产物：复制后的资产文件 + `hero-visual-index.generated.json`。

`art-studio.config.json` 的 `tools.runtimeBundle` 已登记 `builtin_runtime_bundle`；可选项包括 `outputDir`、`templateId` / `templateIdPattern`、`live2dEntry`、`live2dRuntime`、`model3dActions`、`model3dFit` / `live2dFit`（`fit` 仅允许 `scale`、`offsetX`、`offsetY` 且校验范围）。CLI 还支持 `--out <dir>`、`--revision <rev>`、`--template-id <id>`。

## 5. 客户端如何消费

- **舞台 / 名册 / 形象品鉴**：`HeroStagePanel.tsx`、`RosterPanel.tsx` 已改用 `HeroVisualSlot`。当 Live2D 适配器缺席或模型加载失败时，展示槽记录不可用形态并自动换下一种，不抛异常、不阻塞页面。
- **Live2D 接入**：后续引入 Cubism/Pixi 适配模块，在应用启动时调用一次：

```ts
registerHeroLive2DRuntime('cubism4', async (host, binding) => {
  // binding.entry 已是挂到部署 BASE_URL 后的 model3.json 地址
  // 加载 Cubism Core / 渲染库 → 挂载到 host → 返回 { ok: true, handle: { destroy } }
});
```

  适配器可以是懒加载；加载失败返回 `{ ok: false, reason }`，`HeroLive2DView` 会切换到策略中的下一种形态。该适配模块与 Cubism Core 运行时资源尚未包含在本次改动中。

- **3D 动作**：战斗 `BattleUnitNode` 通过 `acquireClonedHeroGlb` 获取独立骨骼克隆，按索引映射播放 idle / attack / hit / ultimate / die；若专属 GLB 不存在，使用 `buildHero3DRig` 生成程序化关节兜底模型；若动作 clip 缺失则逐动作回退 `idle`，无任何动画时仍保留模型与战斗节拍。只影响观感，不影响回合推进、数值与结算。
- **粒子/特效缺席与新版 Unity 特效回放**：`BattleStage` 用 `VfxIsolationBoundary` 单独包裹 `BattleVfxLayer`；`BattleVfxLayer` 的帧更新有异常熔断，`OriginalFxProPlayer` 与 `UnityVfxRuntime.ts`（消费 [`UNIFIED_ART_UPGRADE_PLAN.md`](UNIFIED_ART_UPGRADE_PLAN.md) 产出的 `unity_meta.json` 粒子/拖尾/显隐曲线）对粒子 GLB 缺失、404、解析失败、同步加载抛错与 `dispose` 后调用均安全跳过。任一特效异常最多停用特效层，不卸载战斗阶段、不阻塞 HUD 与结算。对应回归见 `apps/client/src/__tests__/vfx-resilience.test.ts`。
- **子路径部署**：索引存站内绝对 URL；渲染前统一经 `resolvePublicAssetUrl` 拼 `import.meta.env.BASE_URL`。Live2D 适配器拿到的 `binding.entry` 也已完成解析。

## 6. 新增一名 Live2D / 3D 武将的操作清单

1. 在美术工坊插件中建图、绑骨/建模、生成动作，人工审图通过；确认 `art-studio.config.json` 的 `paths.live2dRuntimeDir` / `paths.model3dRuntime`（或 `model3dAnimRuntime`）指向实际运行文件。
2. 在插件仓库执行 `node bin/game-art-studio.mjs bundle <assetId> --workspace <游戏工作区根> --dry-run` 预览，再去掉 `--dry-run` 正式导出；或在工坊 Web 角色抽屉点「导出运行包」。
3. 仓库根运行 `pnpm art:ingest --dry-run`（或 `--bundles <目录>`）检查校验结果；通过后去掉 `--dry-run` 正式导入。
4. 确认 `hero-visual-index.generated.json` 中出现该武将的 `live2d` / `model3d` 绑定与 revision。
5. 运行 `pnpm typecheck`、`pnpm test`、`pnpm build`，浏览器验证：名册「形象品鉴」可切换形象；养成舞台在 Live2D 适配器就绪后自动展示 Live2D。Live2D 真实渲染还需按 §5 注册 `cubism4` 适配器（见 §7）。
6. 提交变更（资产、索引、必要的测试）；不提交插件导出目录以外的临时中间文件。

## 7. 当前未包含 / 后续扩展点

- `cubism4` 商业 SDK 适配与 Cubism Core 授权资源尚未引入（当前开源内置 `layer-rig-v1` 与 `webgl-rig-v2` 适配器，已接入 4 套运行包，其余自动回退 2D/3D）。
- 插件侧的 3D 生成/绑骨/动作编排本身（属于插件/Blender/外部服务，游戏只消费导出的 GLB 与动作映射）。
- 服务端头像/特写/战斗立绘槽尚未全部切到统一展示槽；后续可按同一套 `resolveHeroVisual` + 策略扩展，无需改索引结构。
- 3D `fit`（缩放/偏移）目前仅写入索引，`HeroPreview3D` / `BattleUnitNode` 尚未消费；需要时按 binding.fit 调整相机或根节点即可。
