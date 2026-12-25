# HANDOFF-20261225 · 现代化手游 UI 双线全面重构交接单

| 字段 | 内容 |
| --- | --- |
| 交接日期 | 2026-12-25 |
| 代码仓库 | `E:\google\workspace\js\js-next`（分支建议从最新 `main` 切出 `feat/ui-redesign-dual-track`） |
| 协作分工 | 主力开发（DSH）负责核心状态接入、后端静态托管与集成验证；建议并行委派子代理 AGY（`provider: antigravity`, `model: gemini-4-hydrogen`, `reasoning_effort: xhigh`）分担 2.5D 视差组件、象牙宣纸商城面板与独立 `apps/admin` 前端页面 |
| 关联已落盘美术工具 | `E:\google\workspace\js\art\ui_redesign_v2\prompts.json`（28 组 Krea 2 Turbo 提示词）、`E:\google\workspace\js\tools_art\ui_redesign\pipeline.py`、`E:\google\workspace\js\tools_art\ui_redesign\server.py`（已运行在 `http://127.0.0.1:19528`） |

---

## 0. 已拍板的 4 项核心决策与最高红线

1. **双线并行推进**：
   - **Track A（玩家端 `apps/client`）**：象牙宣纸卷轴亮底体系 + 全仓零表格/零工程黑话清洗 + 一体化「万宝天阁」游戏商城 + 2.5D 聚贤馆与砸金蛋舞台 + 养成/炼器/战力罗盘/国战沙盘空间化。
   - **Track B（运营后台 `apps/admin`）**：独立 Vite + React + Tailwind LiveOps Studio 替换单文件裸表 `apps/server/src/admin/vip-console.html`，零污染 `apps/client` 与 APK 包体。
2. **玩家端画风定案**：**温润象牙宣纸亮底配鎏金墨字的东方卷轴反差感**（主城 3D 仙城与全屏角色/抽卡/砸金蛋舞台保留清透深空或昼光感；商城货架、详情确认、武将卷宗、VIP 画卷、活动细则等阅读区全面采用温润象牙宣纸亮底 + 深墨字 + 细鎏金丝线 + 朱砂印章）。
3. **严禁触碰 ComfyUI / GPU**：用户本机当前有其他生图服务正在占用 ComfyUI `8188` 端口与 RTX 3080 Ti。**接手 Agent 严禁启动任何 ComfyUI 生图脚本、严禁读写 `tools_3d/.gpu_3d.lock`、严禁重启 `19528` 审图服务**。28 张新美术图由用户择机在 `http://127.0.0.1:19528` 手动触发生成并一键同步到 `apps/client/public/assets/ui/redesign/`；前端代码必须提前按下方路径契约接入，并为图片提供优雅 CSS 降级占位（加载失败或尚未同步时仍呈现高颜值完整布局，绝不裂图）。
4. **外置商城原型收口归档**：确认 `player-mall-prototype/` 全部玩家能力（礼包/充值/特权/砸金蛋/累充冠名/流水/公告）已完整收口到游戏内「万宝天阁」与「盛典活动中心」后，再提示用户确认执行归档移动至 `archive/player-mall-prototype/`（归档前不得直接删除）。
5. **工程兼容与安全红线**：
   - 严禁破坏 `packages/shared` 现有 API 契约与服务端权威校验（支付 `fail-closed`、CDK HMAC、Admin 鉴权与审计日志不得削弱）。
   - 前端 CSS 严禁使用 Chrome 111+ 特性，每次改动必须通过 `apps/client/src/__tests__/webview-css-compat.test.ts`。
   - 严禁使用 `transition-all` / `transition: all`，仅允许显式属性过渡（`150–220ms`，`cubic-bezier(0.22, 1, 0.36, 1)`）并尊重 `prefers-reduced-motion`。
   - 不擅自改动 `raw_assets/`、`data/tables/extracted/`。

---

## 1. 玩家端「象牙宣纸 × 琉璃星穹」精确视觉令牌

写入 `apps/client/src/index.css` `@theme` 与工具类（确保全部文字对比度满足 WCAG AA `>= 4.5:1`）：

- `--color-scroll-100: #f6f1e4`（宣纸主基底，可叠加极淡 `/assets/ui/redesign/textures/scroll_ivory_paper.webp` 平铺纹理）
- `--color-scroll-200: #ebe3cf`（卷轴内次表面托盘、未选中槽，靠微明度差区分，禁止四边厚框套娃）
- `--color-scroll-border: rgba(168, 134, 72, 0.32)`（1px 细鎏金丝线与水平分隔线）
- `--color-ink-text: #232938`（宣纸主文字，对比度 13.4:1）
- `--color-ink-muted: #5d6475`（宣纸次文字，对比度 5.3:1）
- `--color-gold-ink: #9a6c1c`（宣纸上价格与高亮数值，对比度 4.6:1）
- `--color-seal-red: #c74636`（朱砂印章主按钮、折数/首充红印，配 `#fbf8f0` 文字）
- `--color-jade-ink: #1d7a6e`（宣纸上正向增益与可领提示）
- `--color-stage-glass: rgba(17, 26, 44, 0.52)`（主城 HUD 与全屏深空舞台悬浮栏）
- 排版硬约束：最多 2 套字体（`Noto Serif SC` + `Noto Sans SC`）、正文 3 阶字号（标题 `18–20px` / 正文与数值 `14px` / 辅助 `12px`，核心可读文本不小于 `13px`）、数值强制 `tabular-nums`、高频触控热区 `>= 44×44px`。

---

## 2. 28 组美术资产运行时路径契约（前置接入 + 优雅占位降级）

待用户通过 `http://127.0.0.1:19528` 同步后，全部素材将落在 `apps/client/public/assets/ui/redesign/`（运行时通过 `resolvePublicAssetUrl('/assets/ui/redesign/...')` 引用）：

- **A · 登录 2.5D 视差**：`parallax/login_scene.webp`、`parallax/login_mid.webp`、`parallax/login_near.webp`
- **B · 万宝天阁橱窗与宣纸**：`mall/mall_hero_scene.webp`、`mall/mall_hero_mid.webp`、`mall/mall_hero_near.webp`、`textures/scroll_ivory_paper.webp`、`textures/scroll_gold_corner.webp`
- **C · 灵玉宝库 6 档递增器物**：`mall/tier_01_coins.webp`、`mall/tier_02_jade_dish.webp`、`mall/tier_03_porcelain_box.webp`、`mall/tier_04_crimson_chest.webp`、`mall/tier_05_treasure_bowl.webp`、`mall/tier_06_dragon_vault.webp`
- **D · 特权玉牌 3 枚实体令牌**：`mall/card_weekly_jade.webp`、`mall/card_monthly_gold.webp`、`mall/card_lifetime_dragon.webp`
- **E · 砸金蛋舞台与礼包礼匣**：`events/egg_stage_scene.webp`、`events/egg_intact_gold.webp`、`events/egg_cracked_glow.webp`、`events/egg_hammer_jade.webp`、`mall/pack_daily_pouch.webp`、`mall/pack_growth_case.webp`、`mall/pack_limited_relic.webp`
- **F · 聚贤馆与盛典活动**：`recruit/recruit_normal_scene.webp`、`recruit/recruit_limited_scene.webp`、`recruit/recruit_near_frame.webp`、`events/event_festival_banner.webp`

---

## 3. Track A：玩家端分波改造清单（`apps/client`）

### 波次 A1：视觉底座、手游器物控件与全仓黑话/表格清零
1. 更新 `apps/client/src/index.css`，增加象牙宣纸亮底令牌、`.scroll-sheet` / `.scroll-card` / `.seal-cta` 及 2.5D 视差样式。
2. 在 `apps/client/src/ui/kit/` 新增统一组件并导出：
   - `ScrollSheet.tsx`（象牙宣纸卷轴容器，附四角鎏金角饰叠加与无图优雅退化）
   - `ParallaxStage.tsx`（3 平面 2.5D 视差组件，支持指针微动、自动低画质/减少动效退化、无图渐变退化）
   - `TreasureCard.tsx`（3:4 竖版器物货架珍宝牌：折数/限购红印 + 68×68 品质光晕大图标 + 象牙底墨字品名 + 唯一价格印章）
   - `QuantityStepper.tsx`（`- / 滑轨 / + / 最大` 手游步进器，彻底替代 `<input type="number">`）
   - `RewardIconRow.tsx`（品质器物图标列，替代逗号拼接纯文字奖励）
   - `RadarChart.tsx`（纯 SVG 八维战力罗盘雷达图）
3. 清洗全仓玩家端工程黑话与脏文案：
   - `ShopPanel.tsx`：清除 `随机种子 rollSeed`、`原版宝石/护符/封神位模板尚未对齐，已如实标注不可购`、`窗口来源：GM 覆盖 / 原版循环排期`、`原版礼包映射：...`
   - `PowerTab.tsx`：清除 `computeCombatPower`、`对账差值`、`基准档位行 #... battleValue`、`前端不自行计算档位`
   - `Wp10EquipmentPanel.tsx`：清除 `节点 #id UI uiId · 分支`、原始英文字段 `primaryType`、`原版未提供套装描述`
   - `Wp13GuildNationPanel.tsx`：清除顶栏 `服务端权威模式` 徽章与副标题 `（服务端权威结算）`
   - `Wp9HubPanel.tsx`：清除 `重复请求由数据库唯一约束拦截`
   - `MallActivityCrownTab.tsx`：修正 `飞书信箱通知` 为 `游戏内飞书信箱通知`
4. 新增静态门禁单测 `apps/client/src/__tests__/ui-modernization-guard.test.ts`：扫描 `apps/client/src/ui/panels/**`，断言零 `<table>/<thead/<tbody/<tr/<td`、零原生 `<select>` / `<input type="number">` / `<input type="checkbox">`、零上述工程黑话关键词泄露。

### 波次 A2：一体化「万宝天阁」商城 + 2.5D 聚贤馆 + 盛典活动中心
1. 新建 `apps/client/src/ui/panels/mall-v2/`：
   - `WanbaoMallPanel.tsx`：合并 `ShopPanel.tsx`（8 Tab）与 `PlayerMallPanel.tsx`（6 Tab），左侧窄竖排 6 栏（`精选推荐 / 特权玉牌 / 限时特惠 / 珍宝坊市 / 灵玉宝库 / 神秘行商与兑换`）+ 左下极简「回购」小图标（仅可回购时亮红点）；右侧采用 `ScrollSheet` 象牙宣纸货架。
   - `MallFeaturedView.tsx`：`ParallaxStage` 2.5D 主推橱窗 + `TreasureCard` 精选礼包货架（使用 `pack_daily_pouch / pack_growth_case / pack_limited_relic` 器物图，点击弹象牙卷轴确认窗 + `QuantityStepper`）。
   - `MallPrivilegeScrollView.tsx`：3 枚竖立实体令牌卡（`card_weekly_jade / card_monthly_gold / card_lifetime_dragon`）+ 横向 VIP 1–20 滑动等级画卷（**彻底删除 `ShopPanel.tsx` 中的 `<details><table>` 11 档表**）。
   - `MallTreasureVaultView.tsx`：6 档元宝阶梯插画充值墙（`tier_01..tier_06`）；支付通道关闭时展示柔和测试季引导，保留服务端 `fail-closed` 权威校验。
   - 未对齐不可购的脏商品默认过滤隐藏；「招财」挂载至顶栏铜钱 `+` 号快捷弹窗；「仓库扩容」挂载至神兵行囊底部扩容按钮。
2. 新建 `apps/client/src/ui/panels/events-v2/`：
   - `FestivalHubPanel.tsx`：整合 `LiveOpsEventsPanel`、`FestivalEventsPanel`、`MallEggTab`、`MallActivityCrownTab` 与 `WelfarePanel`，左侧带徽标活动卷轴栏 + 右侧主题舞台（首充双列海报、基金/累充横向里程碑光轨进度条）。
   - `GoldenEggStageView.tsx`：使用 `egg_stage_scene` + 3 枚可点击 `egg_intact_gold`（点击切 `egg_cracked_glow` + `egg_hammer_jade` 挥锤动效）+ 右侧纯净 `ItemSlot` 奖池预览，彻底消灭纯文字奖池网格。
3. 重写 `apps/client/src/ui/panels/RecruitHallPanel.tsx`：彻底下线 `P5Shell` / `P5Chip`，采用 `ParallaxStage`（`recruit_normal_scene / recruit_limited_scene / recruit_near_frame`）+ 满屏 UP 武将全身立绘 + 右下角单抽/十连主行动键 + 星落十连全屏画卷。
4. 迁移 `MallVipLedgerTab`（消费与充值流水）至 `apps/client/src/ui/panels/PlayerHubPanel.tsx` 的「交易明细」页签，移出商城主菜单。
5. 更新 `apps/client/src/ui/overlays/ModalHost.tsx`、`apps/client/src/ui/hud/HudRoot.tsx`、`TopResourceBar.tsx`：统一路由旧 `shop` / `player-mall` 至 `WanbaoMallPanel`、旧 `p97-liveops` 至 `FestivalHubPanel`，保留既有 `data-testid` 兼容或同步更新单测。

### 波次 A3：养成、炼器、战力罗盘与国战沙盘空间化
1. `apps/client/src/ui/panels/wp15/PowerTab.tsx`：删除 `<table>` 对比表与手填 `targetPlayerId` 框，升级为 `RadarChart` 八维战力罗盘 + 3 条短板提升直达卡 + 左右对称进度条对比。
2. `apps/client/src/ui/panels/p7/Wp8ProgressionPanel.tsx` 与 `Wp10EquipmentPanel.tsx`：彻底清零 `<table>`、原生 `<select>` 与手输 `generalId/exp` 文本框，改为顶部横向头像胶片条、器物槽与星盘节点交互，并在入口层面分别收口融入「武将殿」与「炼器阁」。
3. `apps/client/src/ui/panels/wp13/Wp13GuildNationPanel.tsx`：将 9-Tab 过载顶栏拆分为「九州国战沙盘」（同盟/官渡47城/跨服）与「演武争锋大厅」（神将榜/天梯/大乱斗/要塞/积分赛/驰援）。

---

## 4. Track B：独立现代运营后台 `apps/admin`（LiveOps Studio）

1. 在 `js-next/apps/admin/` 新建独立子包（接入根目录 `pnpm-workspace.yaml`），技术栈：Vite + React + Tailwind CSS 4 + `@js/shared`（直接复用全部 Zod Schema 与共享类型）。构建产物输出 `apps/admin/dist/`，绝不进入 `apps/client` 包体。
2. 视觉定位：清爽专业现代墨石工作台（直达内容、零营销横幅、顶部醒目 `DEV / STAGING / PROD` 环境警示色带、3 阶清晰字号 + `tabular-nums`）。
3. 核心功能全覆盖（对接既有 `/api/v1/admin/*` 接口，不破坏后端安全守卫与乐观锁）：
   - **运营概览**：在线人数、WS 连接数、总玩家数、支付开关只读态、最近高危审计流。
   - **玩家与客服 + 520px 右侧全景抽屉**：分页检索、单玩家资产/流水/特权卡补发/首充重置/踢线封禁/自助冠名审核。
   - **可视化商城与活动配置编辑器（消灭 `<textarea>` 手写 JSON）**：表单化编辑 `mall_goods`、`recharge_tiers`、`privilege_cards`、`egg_pool`（自动校验权重之和 > 0 与概率占比）、`ops_feature_flags`，带 `expectedVersion` 乐观锁保护，右上角仅留折叠式原始 JSON 逃生舱。
   - **VIP 0–20 阶梯与曲线编辑器**：行内编辑阈值 + 实时成长曲线 SVG + 顶部一键「试算影响人数」预览横幅。
   - **全站复用 `ItemPickerModal`（708 物品可视化选择器）**：接入 CDK 生成、全服邮件附件、礼包奖励、单玩家发奖与砸金蛋奖池配置。
   - **CDK 批次管理、活动窗口覆盖、全服邮件/滚动公告与结构化审计日志**：高危写操作（封禁、改价、全服发信、重置 VIP、作废 CDK）强制弹出 `DiffConfirmModal` 二次确认变更对比。
4. 服务端托管切换：修改 `apps/server/src/routes/admin-vip.ts`（或新增静态托管模块），`/admin` 优先托管 `apps/admin/dist/`（保留 `/admin/vip` 兼容重定向），验收通过后退役旧单文件 `apps/server/src/admin/vip-console.html`。

---

## 5. 强制验收门禁（全部实测通过方可签收）

```powershell
# 工作目录：E:\google\workspace\js\js-next
pnpm -r typecheck
pnpm --filter @js/client test
pnpm --filter @js/server test
pnpm --filter @js/client build
pnpm --filter @js/admin build
```

额外视觉核查：在桌面横屏 `1280×720` 与移动横屏 `844×390` 下实测验证象牙宣纸亮底与深空舞台对比度、零横向溢出、所有按钮触控热区 `>= 44×44px`，并核实 `/admin` 页面全 8 域闭环无控制台报错。


---

## 6. 终验与收口记录（2026-12-25）

- **全量修复与门禁实测**：四包 `typecheck`、`@js/client` 全量 58 文件 / 325 单测、`@js/server` 核心与回归单测、四包生产构建与 Android Debug APK 构建均全部实测通过。
- **真机与后台多轮视觉终验**：独立运营后台 12 屏与 MuMu 12 真机玩家端 25 屏完成三轮实拍复验，视觉把关官确认 **0 P0 / 0 P1 / 0 P2** 完美闭环签收；旧单页后台 `apps/server/src/admin/vip-console.html` 已退役。
- **旧原型目录归档**：`E:\google\workspace\js\player-mall-prototype` 已完整移入 `E:\google\workspace\js\archive\player-mall-prototype` 并附 `ARCHIVE_NOTE.md`。
- **28 张美术资产说明**：验收时本机 RTX 3080 Ti 正由现有 ComfyUI 队列占用（`running=1`），故继续暂缓插队生产，审图与一键同步工坊常驻 `http://127.0.0.1:19528`，显卡空闲后可直接一键出图并同步至 `apps/client/public/assets/ui/redesign/`。
- **分支合入**：修复提交已合并至本地 `main` 主分支。
