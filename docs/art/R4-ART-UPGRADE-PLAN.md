# 阶段 4（`r4-art`）全量美术升级与收尾总计划

> 分支：`r4-art`（基线 `main c4c9c82`）  
> 目标：在阶段 4 收尾所有美术资源升级、未接入翻新资产、主城建筑与特效、缺失图标升级、主角立绘重绘与 3D 骨架修模；全部产物经 `.gitattributes` 走 Git LFS，验绿后合入 `main` 并推送 `origin`。  
> 工具链现状（2026-12-27 实测）：ComfyUI `127.0.0.1:8188` 在线、Blender 5.3 就绪、`_compressed_staging` 含 96 套场景（61.38 MB）与 136 套共享骨架（82.18 MB）。

---

## 一、盘点基线与关键发现

1. 主城建筑与特效缺口
   - 当前客户端 `public/assets/models/capital/` 已有 36 个文件（9.02 MB，含 `wp12` 下 25 个建筑 GLB），但总报告第 91 行仍写 11 个文件，文字滞后。
   - 岛面当前只固定摆放 6 座地标（低等级解锁时仅 5 座），`Wp12CityLayer` 最多投影 9 座已建 WP12 建筑。
   - `wp12-content.json` 共引用 53 个 `capital0/*` 模型，缺 28 个地块/地板（`zc_chushidikuai001..014` 与 `zc_xindiban001..014`）。
   - 上游 `batch_07a_capital0_fx` 共 35 套均含 `upgraded.glb`：`capital_all`（12.24 MB，`ps=14, leg=15`）、10 套十绝阵 `shijue_*`、24 套带粒子特效的主城建筑 `zc_*`（如聚魂台、召唤兽台、灵气池、观星台、兵甲铺、矿场、铜器铺、乐坊、鱼塘、男女本尊建筑与资源光效等）。
2. 战场场景与翻新 VFX 缺口
   - `batch_07b_campaign_fx` 64 目录 = 12 套核心章节已内置 + 51 套已压缩至 `art/asset_cdn/models/battle_scenes/campaign/`（31.31 MB）+ 1 项纯粒子特效 `treasure_fly`（无 GLB）。
   - `batch_05c_scenes_and_misc_fx` 33 目录 = 23 套 `battle*` 已内置 + 10 套 Boss/火特效未入包（`fire01..03`, `fire_black`, `guishenlvbu`, `honghaier`, `monster01`, `nezha02`, `warrior03`, `wushuangzhaoyun02`）。
   - `tier-cdn.ndjson` 剩余 662 项未入包（592 项含 GLB，原始 1018.98 MB；70 项纯粒子无 GLB），覆盖 `batch_05a`（276）、`batch_06`（96）、`batch_07b`（64）、`batch_05b`（54）、`batch_04`（48）、`batch_07a`（35）、`batch_05c`（33）、`batch_02c`（30）、`batch_07c`（26）。
3. 图标与现成 ComfyUI 升级工作流
   - `reward-display.ts` 共有 35 项暂缺 `iconStem`：其中 14 项在 `raw_assets/original_motion_fx/textures/` 有同名原图（`money`, `mana`, `practice`, `gold`, `experience`, `friend_point`, `friend_exp`, `coupon`, `dragon_soul`, `craft_point`, `craft_bet_point`, `laketemple_point`, `general_public_exp`, `spirit`），21 项无同名原图；另 6 幅珍宝法宝（`180144/180182/180188/180220/180226/180246`）共用 `relic.webp`。
   - 复用本机现成工作流：`tools_art/unified_upgrade/run_icon_upgrade_batch.py` + `tools_art/unified_upgrade/comfy_client.py` + `art/comfy_workflows/krea2-turbo-ref-edit.json`（有原图走图生图，无原图走 `krea2-turbo-t2i.json`）。
   - 红线：严格跳过 `p9-ui-icons.test.ts` SHA-256 锁定的 32 枚图标。
4. 主角立绘与 3D 骨架缺陷
   - 现成脚本：`tools_art/unified_upgrade/remaster_heroine_face.py` 与 `run_protagonist_batch.py`。
   - 9 套真源缺陷共享骨架（`RUNTIME_EXCLUDED_RIG_STEMS`：6 套骑兵/孙权未蒙皮散架，3 套弓兵零贴图纯灰白坯）、`nezha01` 混天绫飘带材质与风火轮朝向、男主 `1002` 共享 `hero03` 缺受击动作。

---

## 二、分波交付总计划（Wave R4-Art-1 ~ R4-Art-6）

### Wave R4-Art-1：全量战场场景入包（63 章全覆盖）+ 文档口径修正
- 范围：把 `art/asset_cdn/models/battle_scenes/campaign/` 的 51 套章节场景（31.31 MB）全部同步至 `apps/client/public/assets/models/battle_scenes/campaign/`；更新 `manifest.json`、`battle-scene-catalog.ts`、`wave-r2-battle-assets.test.ts`（取消 CDN 互斥与 15 MB 上限，保留单文件检查、无孤儿资产与懒加载校验）；修正总报告第 91 行 `models/capital/` 计数口径。
- 验收：`wave-r2-battle-assets.test.ts`、客户端 `typecheck`、按章节加载与卸载验证。
- 交付：本地提交 `r4-art`。

### Wave R4-Art-2：全量剩余翻新 VFX 压缩入包与按需解码卸载（662 项全覆盖）
- 范围：编写批量同步脚本（基于 `@gltf-transform/cli optimize`，禁用 Draco/Meshopt，WebP 256，正确处理含空格路径如 `zc_danyaodian fuben`），压缩同步全部未入包 VFX 与纯粒子贴图（跳过已在 `battle_scenes` 落盘的 86 套场景 GLB 避免重复占用，或以索引引用复用）；更新 `build-skill-media-index.mjs`、`build-vfx-tiers.mjs` 与 `wave-a2-vfx-sfx.test.ts`；核验 `batch_04` 灵兽/开场、`batch_02c` 主角特效、`batch_05c` 剩余 10 套特效、`batch_07c` 杂项（含国战烽火、团战炮火、神树、迷宫、星宿、选人、押镖等）的运行期按需加载与 `dispose` 释放链路。
- 验收：全量 780 套 catalog 均可在本地解析并按需加载、无重复/孤儿文件、`wave-a2-vfx-sfx.test.ts`、`vfx-resilience.test.ts` 与客户端 `typecheck` 通过。
- 交付：本地提交 `r4-art`。

### Wave R4-Art-3：主城建筑扩容与 `batch_07a_capital0_fx` 主城特效全面收尾
- 范围：
  1. 核查并补齐 `wp12-content.json` 缺失的 28 个地块/地板模型（`zc_chushidikuai*`/`zc_xindiban*`）及主城可展示建筑容量：扩大 `CAPITAL_WP12_SLOTS` 环位布局，使主城能完整承载并展示玩家已建建筑（并规划原版特色景观建筑装饰，彻底解决当前岛面空旷只有 5~6 座的问题）。
  2. 压缩并接入 `batch_07a_capital0_fx` 中主城建筑自带粒子/特效（如 `zc_linqichi`/`zc_guanxingtai`/`zc_juhuntai`/`zc_zhaohuanshoutai`/`zc_jianzao01..02`/`zc_ziyuan` 及环境 `capital_all` 光效），与 `CapitalOriginalFxLayer.tsx` 和 `Wp12CityLayer.tsx` 统一融合并做好材质克隆、动画卸载与 `DrawCall` 控制。
  3. 同步 `batch_07a` 的 10 套十绝阵特效与 `batch_07c` 中的 `_root__zhucheng_huaban` 主城花瓣至对应场景/目录。
- 验收：`wave-a1-capital-art.test.ts`、`wp12-capital-projection` 单测、客户端 `typecheck` 与 `build`、主城真机/浏览器截图核验。
- 交付：本地提交 `r4-art`。

### Wave R4-Art-4：ComfyUI 图标全量补齐（35 项缺失 + 6 幅法宝独立图）
- 范围：
  1. 14 项有原版贴图的基础货币/道具：直接复用 `run_icon_upgrade_batch.py` + `krea2-turbo-ref-edit.json` 走图生图升级并统一圆角/透明底规范，落盘 `public/assets/p7/items/` 并更新 `reward-display.ts`。
  2. 21 项无同名原图条目：先核查原版表别名与可复用槽位，对真正缺图的独立道具/货币走 `krea2-turbo-t2i.json` 按同风格生成升级。
  3. 6 幅共用 `relic.webp` 的法宝（`180144/180182/180188/180220/180226/180246`）：查清中文名与原版来源，一宝一图生成独立图标并接通前端显示。
  4. 全程校验 `p9-ui-icons.test.ts`，绝不触碰锁定的 32 枚图标。
- 验收：`reward-display.test.ts`、`p9-ui-icons.test.ts`、`p7-assets.test.ts` 零破图零 404，更新总报告第 03/81 章口径。
- 交付：本地提交 `r4-art`。

### Wave R4-Art-5：女主立绘重绘与主角四形态 2D/3D 一致化
- 范围：
  1. 使用 `remaster_heroine_face.py` + ComfyUI 重绘当前无脸的女主 3D 脸部贴图及 2D 立绘/头像。
  2. 按 `mainHeroFormId`（`1001/1002/1003/1004`）核查并补齐男女主四形态独立 2D 立绘（衔接 `batch_02b_protagonist_forms`），对齐武器与 3D 骨架映射（解决 1001 拿剑与持弓脱节问题）。
- 验收：主角相关单测、视觉对比检查、`p9-ui-icons.test.ts` 通过。
- 交付：本地提交 `r4-art`。

### Wave R4-Art-6：Blender 5.3 真源修模、终验、总报告同步与推送远端
- 范围：
  1. 逐项修复 9 套坏共享骨架（`cavalry01b / cavalry02 / cavalry_liubei / recon01b / recon02 / sunquanb` 骑手/武器蒙皮权重与挂骨；`archer01b / archer02 / archer03` 贴图缺失补回），修复 `nezha01` 混天绫飘带材质与风火轮朝向，补修男主 `hero03` 受击动作（`damage`）。
  2. 修复验收通过的骨架逐个从 `RUNTIME_EXCLUDED_RIG_STEMS` 移出，重新压缩并同步 `models/heroes_rigs/`。
  3. 同步更新 `FULL-GAMEPLAY-PARITY-DIFF-REPORT-20261225.md`（第 03/13/43/80/81 章状态与最新体积）、跑串行限流门禁（`typecheck` + 定向/全量 `vitest --maxWorkers=2` + `vite build` + Android Debug APK 构建验证），合入 `main` 后推送 `origin`（含 Git LFS）。

---

## 三、交付验收摘要（2026-12-27）

- Wave R4-Art-1（`ffc5d7b`）：63 套章节战场场景全量内置（`models/battle_scenes/` 87 文件 / 41.58 MB），修正总报告口径。
- Wave R4-Art-2（`828c4b6`）：780/780 套翻新 VFX 与粒子贴图全量压缩内置（`tier-core=2 / tier-tiered=778 / cdn=0`）。
- Wave R4-Art-3（`7de13a5`）：补齐 14 块初始地块、10 座外环原版景观建筑与全岛灵气粒子/光环特效。
- Wave R4-Art-4（`cb92b69`）：ComfyUI 补齐 28 枚基础货币/道具图标，修复 6 幅珍宝法宝独立图标映射。
- Wave R4-Art-5（`2cee220`）：重绘女主无脸 2D 立绘与头像，导出男女主四形态 8 张独立 2D 立绘。
- Wave R4-Art-6（`413c71c`、`08d5c5b`）：从原版 `.unity3d` 包无损修复 9 套缺陷共享骨架、`nezha01` 材质与 `hero03` 受击动作，回写仓外 `_compressed_staging/rigs/` 并加固导入门禁（零贴图拦截/散架检测/SHA-256）。
- 真机复验修复（`034b8d4`、`6832f06`）：修正 `petal_peach.webp` 4×4 图集单瓣 UV 采样、下沉缩小主岛外围 `floating-rocks` 消除对卫星浮台遮挡、修正外环建筑金属度/粗糙度/贴图自发光补光与几何体 StrictMode 释放；Android Debug APK 最终 481.24 MB，MuMu 12 真机抽检关键资源 25/25 HTTP 200、Console Error 0、主城全貌/女主立绘与 3D/男主 3D/哪吒 3D 均目检通过。
