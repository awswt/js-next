# WT_HANDOFF_ICONS_MAPS.md — Phase 7 WT-4 & WT-5 资产提取与 D9 风格化管线交接文档

- 分支：`feat/p7-icons-maps`（Worktree：`E:\google\workspace\js\wt-p7-icons-maps`）
- 源数据：`E:\google\workspace\js\raw_assets\apk\base.apk`（`assets/AndroidAssets/`，只读未修改）
- 画风基线：`ART_DIRECTION.md` D9（原神 / 璃月式清透二次元东方幻想）

---

## 1. 交付物清单

### 1.1 入库代码与文档（仅限以下 4 个新增文件，未修改其他模块）

1. [`tools/extractor/extract_and_stylize_p7_assets.py`](tools/extractor/extract_and_stylize_p7_assets.py)：全量 APK 资产提取 + D9 清透画风后处理脚本（仅依赖 `UnityPy`、`Pillow`）。
2. [`apps/client/src/lib/p7-assets.ts`](apps/client/src/lib/p7-assets.ts)：类型安全的客户端资产解析器与确定性优雅降级逻辑。
3. [`apps/client/src/__tests__/p7-assets.test.ts`](apps/client/src/__tests__/p7-assets.test.ts)：覆盖全部 63 张章节地图、121 技能图标、61 建筑图标、273 道具图标、2 首经典 BGM 及 `seed/*.json` 闭合性与降级边界的 Vitest 单元测试。
4. [`WT_HANDOFF_ICONS_MAPS.md`](WT_HANDOFF_ICONS_MAPS.md)：本交接文档。

### 1.2 本地生成产物统计（位于 `apps/client/public/assets/p7/`，未提交入 Git）

> 说明：当前 `.gitignore` 未对 `apps/client/public/assets/p7/*.webp`、`*.mp3`、`*.json` 设置目录级忽略规则。为防止大体积二进制污染 Git 历史，提取产物保留在本地工作区，合并/打包发布阶段可通过重新运行脚本一键生成（幂等覆盖）。

| 类别 | 目录 / 清单路径 | 源 Bundle 范围 | 产出数量 | 目标尺寸 / 格式 | 体积（bytes） | 失败数 |
| --- | --- | --- | ---: | --- | ---: | ---: |
| 章节地图缩略图 | `apps/client/public/assets/p7/chapters/` | `chapter_*_s.unity3d` | 63 | `480×152` WebP | 1,080,504 | 0 |
| 技能图标 | `apps/client/public/assets/p7/skills/` | `skill*.unity3d` (`skill0..120`) | 121 | `128×128` WebP | 629,388 | 0 |
| 建筑图标 | `apps/client/public/assets/p7/buildings/` | `building<id>.unity3d`（排除 `building_drawing`、`building_material`） | 61 | `128×128` WebP | 423,936 | 0 |
| 道具图标 | `apps/client/public/assets/p7/items/` | `item*.unity3d` | 273 | `128×128` WebP | 1,770,196 | 0 |
| 原版经典 BGM | `apps/client/public/assets/p7/audio/` | `music/bgm_campaign.unity3d`、`music/bgm_capital.unity3d` | 2 | MP3 (44.1kHz, stereo, 96kbps) | 2,560,418 | 0 |
| **总计** | **`apps/client/public/assets/p7/p7-assets-manifest.json`** | — | **520** | **WebP + MP3** | **6,464,442 (~6.16 MB)** | **0** |

**音频转码实况说明**：
- 经脚本内 MPEG 帧头解析实测，`bgm_campaign.unity3d`（104.12s）与 `bgm_capital.unity3d`（109.24s）内嵌的 `AudioClip.m_AudioData` 本身即为原生 MPEG-1 Layer III 帧流（44.1kHz / stereo / 96kbps）。
- 本机环境未安装 `ffmpeg`，且将原生 96kbps MP3 二次有损重编码为 128kbps 不会提升音质反而增加体积；因此脚本在检测到合法 MP3 流时默认无损直出并在 `p7-assets-manifest.json` 如实记录 `bitrateKbps: 96, transcoded: false`；若遇到 WAV/OGG/PCM 流（或存在更高码率源且提供 `ffmpeg` / `lameenc`），脚本会自动执行 128kbps MP3 转码。

---

## 2. D9 清透画风统一后处理说明

针对原版 2012 年页游贴图“暗沉死黑、偏黄绿浑浊、低分像素锯齿、暗框硬切边”的问题，脚本内 `D9Stylizer` 对 4 类图像执行统一处理：

1. **安全裁切（Safe Trim & Crop）**：
   - `chapters`：原图 `798×118`（1 张 `796×116`）右半区含有过时老章节号红字及暗绿脏框，统一裁切左半区纯风景图 `[12:296, 12:102]` 并超分至 `480×152`。
   - `skills` / `buildings` / `items`：四周按 `~2.5%–3.4%` 安全内缩裁切脏边像素线，半透明边缘合入清透 D9 深空青蓝基底 `#162238`。
2. **抗锯齿超分与平滑去块**：
   - 针对 `<=40px` 超低清技能图（如 `32×32`）先执行 `2× BICUBIC` + `GaussianBlur(0.55)` 消除像素阶梯，再 `LANCZOS` 缩放至 `128×128` 配合克制 `UnsharpMask`；
   - 针对 `56×56` / `96×96` 图标及暗部带 JPEG 压缩块的章节图，先与 `SMOOTH` / `SMOOTH_MORE` 混合 `0.26` 再 `LANCZOS` 放大与局部锐化。
3. **D9 清透冷暖调色 LUT**：
   - 抬升死黑暗部基阶（`shadow_lift`：chapters `11`，icons `14–15`），通过低伽马（`0.72–0.82`）与温和 S 曲线显著增强昼景空气感；
   - 按明度权重在暗部注入微弱天青冷调去土黄浑浊感，在高光注入琉璃暖金提亮通透度，并提升饱和度（`1.16–1.20`）。
4. **4x 超采样圆角遮罩 + 1px 细暖金内边**：
   - 4 倍超采样生成无锯齿圆角遮罩（`chapters` 半径 `16px`，图标半径 `22px`），并在边缘内侧叠加由 `#f4da98` 至 `#cfa355` 渐变的 1px D9 细暖金高光内框，以 `quality=90` WebP 输出。

---

## 3. 客户端接入方式（`apps/client/src/lib/p7-assets.ts`）

### 3.1 导出函数与类型

```ts
import {
  getChapterMapUrl,
  getSkillIconUrl,
  getBuildingIconUrl,
  getItemIconUrl,
  getClassicBgmUrl,
  resolveChapterMap,
  resolveSkillIcon,
  resolveBuildingIcon,
  resolveItemIcon,
  type P7AssetResolution,
} from '@/lib/p7-assets'; // 或相对路径 ../../lib/p7-assets
```

### 3.2 各界面挂接建议（合并阶段由 DSH 接入，当前未改动以下既有文件）

1. **征战章节卡片（`apps/client/src/ui/panels/CampaignPanel.tsx`）**：
   - 传入章节编号 `chapter.chapter` 或 `stage.stageId` 到 `getChapterMapUrl(chapter.chapter)`，作为章节选项卡或详情页顶部背景缩略图（第 `3..65` 章一对一命中 63 张实景图；第 `1..2`、`66..75` 章自动专题降级，无破图）。
2. **主城建筑详情（`apps/client/src/ui/panels/BuildingModal.tsx`）**：
   - 调用 `getBuildingIconUrl(buildingType)`（支持 `'MAIN_HALL'`、`'bld_main_hall'`、`'icon_bld_main_hall'`、`'bld_orig_<id>'` 与数字 `0..63`），与 `lucide-react` 矢量图标互补展示 6 座核心建筑及后续扩展地块图标。
3. **武将技能栏（`apps/client/src/ui/panels/HeroStagePanel.tsx` / `RosterPanel.tsx`）**：
   - 调用 `getSkillIconUrl(skill.id)`，28 个核心名将/通用技能与 111 个原版 `skill_gen_ult_<id>` 精确直达，其余技能通过语义关键词 + FNV-1a 哈希确定性落入 `skill0..120`。
4. **背包与装备强化（`apps/client/src/ui/panels/EquipmentPanel.tsx`）**：
   - 调用 `getItemIconUrl(item.id)` 或 `getItemIconUrl(item.icon)`，覆盖 `seed/items.json` 全部 14 件核心道具及 273 个原版道具 ID 与 `equip_main_*`/`equip_acc_*` 装备降级。
5. **经典怀旧 BGM 开关（`apps/client/src/audio/AudioManager.ts`）**：
   - 可通过 `getClassicBgmUrl('campaign')` 与 `getClassicBgmUrl('capital')` 获取原版经典 BGM 路径供音轨切换使用。

---

## 4. 复现命令与本地验证记录

### 4.1 资产全量重新提取命令

```powershell
E:\google\workspace\js\.venv\Scripts\python.exe tools/extractor/extract_and_stylize_p7_assets.py
```

### 4.2 已实测通过的检查

- **全量脚本运行**：`extract_and_stylize_p7_assets.py` 完成 520 个文件（63 章节 + 121 技能 + 61 建筑 + 273 道具 + 2 BGM）输出与 `p7-assets-manifest.json` 生成，耗时 `204.33s`，`failures=0`。
- **TypeScript 全仓类型检查**：先运行 `pnpm --filter @js/shared build` 生成共享声明后，执行 `pnpm -r typecheck`（覆盖 `@js/shared`、`@js/server`、`@js/client`），全部通过零错误。
- **客户端 Vitest 全量单测**：执行 `pnpm --filter @js/client test`，**16 个测试文件、86 条用例全部通过**（含 `p7-assets.test.ts` 10 条用例，验证了全部 `seed` 表映射、降级逻辑与本地 520 个产物磁盘一致性）。

### 4.3 未在本 Worktree 执行的项

- 未执行 `apps/server` 单元测试与 `pnpm --filter @js/client build` / Android APK 真机集成打包（未改动服务端或前端既有 UI 组件）。
