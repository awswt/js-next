# P8.5 图标 UI 升级计划（全量物品图标图生图重制）

> **管线**：`Prompt Optimizer MCP (image2image)` → `本机 ComfyUI (127.0.0.1:8188 / Krea 2 Turbo Ref-Edit, TextEncodeQwenImageEditPlus)` → `透明底后处理 / 256×256 RGBA WebP` → `apps/client/public/assets/p7/items/`（替换前全量备份至 `art/p8_5_icons/backup_orig/`）。
> **原则**：严格以原版真实图标为图生图底座，保留轮廓、主体构图与辨识度，统一升级为现代东方国风奇幻高清 RPG 图标质感（金属/玉石/丝绸/灵光材质与清晰剪影），先分层验收再替换线上资产。

---

## 总览与分阶段任务清单

### Phase 0 — 管线准备与 3 件法宝试点验证
- [x] 核对全量 692 项图鉴 + 107 件法宝（含极阶）唯一在用图标清单
- [ ] 清理 Prompt Optimizer MCP 满额历史运行槽位（解决 200 条 `RUN_STORE_FULL` 上限，启用自动滚动清理）
- [ ] 跑通 3 件代表法宝试点（`神机锦囊 item90018` / `焦尾七弦琴 item90012` / `龙胆银枪 item90036`）：`Prompt Optimizer MCP` → `ComfyUI Krea2 Ref-Edit (768×768)`
- [ ] 生成试点前后对比拼图供人工确认画风与抠图标准

### Phase 1 — 法宝 / 神器全量升级（优先批次，135 张唯一图标）
- [ ] 覆盖 `p7-artifact-gem-rune.json` 全量 107 件神器（含 `baseTier` 与 `forgedTier` 极阶形态，去重 135 张 `item90001..item90168`）
- [ ] 全量走 `Prompt Optimizer MCP (image2image)` 生成定制化重绘提示词并落盘缓存 `art/p8_5_icons/artifacts/prompts_cache.json`
- [ ] 全量走本机 ComfyUI Krea 2 Turbo 图生图生成 768×768 原图至 `art/p8_5_icons/artifacts/raw/`
- [ ] 统一透明底抠图 + 居中留白裁切 + 256×256 RGBA WebP 压制至 `art/p8_5_icons/artifacts/staged/`
- [ ] 生成法宝升级前后对比总览图，确认后备份原图并发布至 `public/assets/p7/items/`

### Phase 2 — 装备图标全量升级（58 张唯一图标）
- [ ] 主装备 24 张（`item519..item542`，武器/护甲按阶位强化金纹与材质层次）
- [ ] 副装备 24 张（`item2001..item3106`，武器魂/武器石/盔甲魂/盔甲石）
- [ ] 核心 seed 装备（赤兔马、的卢马、玉佩、护心镜等其余 10 张）
- [ ] 验收对比并发布

### Phase 3 — 宝石 / 符石 / 护符全量升级（136 张唯一图标）
- [ ] 原版符石 90 张（`rune1..rune90`，9 系 × 10 阶，保持符文形态与阶级光效递进）
- [ ] 原版宝石 28 张（`baoshi2_1..baoshi5_7`，4 阶 × 7 系，强化晶体折射与切面高光）
- [ ] 原版护符 16 张（`hufu2_1..hufu5_4`，4 阶 × 4 档，强化玉质/金箔与灵兽纹样）
- [ ] 基础通用宝石/护符图标 2 张（`gem`、`amulet`）
- [ ] 验收对比并发布

### Phase 4 — 锻造材料全量升级（52 张唯一图标）
- [ ] 6 大锻造材料线 × 6 档共 36 张（`weapon_material/soul/gem`、`armor_material/soul/gem`）
- [ ] 基础强化/锻造材料 16 张（`dark_iron`、`enchant_stone`、`stone`、`high_stone`、`jade`、`iron`、`glass`、`reforge`、`generalsoul_*`、`gem_shard`、`gem_essence` 等）
- [ ] 验收对比并发布

### Phase 5 — 消耗品与珍宝杂项升级（21 张唯一图标）
- [ ] 消耗品 12 张（`stamina`、`spirit_food`、`energy`、`hero_token`、`formation_set`、`tech_book` 等）
- [ ] 珍宝与龙珠 9 张（`ladder_gift`、`relic`、`diamond`、`fruit1..5` 等）
- [ ] 验收对比并发布

### Phase 6 — UI 适配与全量验收门禁
- [ ] 检查 `ItemSlot` / `EquipmentPanel` / `ArtifactGemRunePanel` 在 256×256 高清 WebP 下的边距、锐度与圆角裁切
- [ ] 全量校验 `p7-assets.test.ts`、`p7-items-codex-icons.test.ts`、`pnpm -r typecheck`
- [ ] 输出 P8.5 图标升级对比报告与备份回滚清单

---

## 资产目录约定
- 备份目录：`E:\google\workspace\js\art\p8_5_icons\backup_orig\`
- 提示词缓存：`E:\google\workspace\js\art\p8_5_icons\<phase>\prompts_cache.json`
- ComfyUI 原始出图：`E:\google\workspace\js\art\p8_5_icons\<phase>\raw\`
- 后处理待发布 WebP：`E:\google\workspace\js\art\p8_5_icons\<phase>\staged\`
- 进度日志：`E:\google\workspace\js\art\p8_5_icons\<phase>\progress.json`
