# P9 · 主城 HUD / 玩法入口 / 武将总览整改方案

> 依据：2026-12-22 提供的 4 张截图 + 6 条整改意见 + 当前 `js-next` 源码核对 + 原版《将神》解包资产/数据核对。  
> 参考图只借用「图标网格 + 状态角标 + 分组」的信息层级，不直接复用其他游戏的美术素材；所有重制的 UI 图标以原版《将神》解包图为底座，必须走「本机 promptOptimizer MCP 图生图提示词优化 → 本机 ComfyUI 二次升级 → 质检入库」，不直接把旧图裁切上架。  
> 范围：先改主城 HUD、头像面板、武将总览、玩法入口；CDK/VIP 走服务端权威；新增主角多兵种/英雄形态与战技切换补迁；本方案不涉及任何充值/支付逻辑。

> **已确认决策（2026-12-22 会话弹窗）**
> 1. 玩法等级门槛：**硬锁**——前端禁用入口，服务端也拦截。
> 2. 天机阁：仅 `DEV` / GM 权限可见，生产包隐藏。
> 3. 游客兑换 CDK：**禁止**，先绑定正式账号。
> 4. VIP 首版范围：**仅成长值 / 等级 / 权益展示**，首版不做领取接口。
> 5. VIP 成长值来源：**CDK + 每日签到**。
> 6. 玩法面板：**右侧宽浮层 + 4 列图标网格**。
> 7. 资源命名：**按现有代码：铜钱 / 金币 / 灵气 / 粮草 / 友情点**（改图标对齐文案，不改文案）。
> 8. 图标出图（2026-12-22 更新）：**以原版《将神》图为底座；所有重制图标强制走本机 promptOptimizer MCP 图生图提示词优化 → 本机 ComfyUI 二次升级；先出 3 枚试点确认现代国风画风，再补齐 12 枚**。
> 9. 推进顺序：**先 Sprint 1（顶栏 / 音频 / 资源说明 / 立绘），再做 CDK+VIP 与玩法图标**。
> 10. 主角规则（2026-12-22 原版反查完成）：切换走 `CSCustomMainChar_0x152`（armyid + 单个 activeskill），**不扣费、无冷却**；1002/1003/1004 由星灵科技 `star_tech` 70/84/98 解锁，1001 为初始英雄形态；同时只装备 **1 个主动战技**，不是 3 个主动同时上阵。详见 WP7。
> 11. 图标管线（2026-12-22 实测）：promptOptimizer Desktop 2.19.3 的图生图模板 `image2image-general-optimize` 已在本机用原版「征战」图标实测成功；产出提示词必须再送本机 ComfyUI（Krea2 Turbo）以原图为底做二次升级。只做文字优化、只做文生图或直接把旧图改尺寸，均不算完成。

---

## 0. 一句话结论

现在的问题不是单个面板丑，而是**入口语言不统一**：

- 主城 HUD 是「Lucide 线条图标 + 玻璃胶囊」，系统设置/静音还占着右上角两个位置；
- 资源只是带 `title` 的静态图标，点不了，也没有说明；
- 玩法入口是一张右侧抽屉里的「两列表格」，图标只是换色圆底线条图标；
- 武将 2D 立绘以 `h-full w-full` 撑满舞台，而且素材是不透明 RGB 浅灰底，看起来像一张巨大的白纸贴在深色界面上；
- CDK / VIP 在服务端还没有数据模型，`players.vipLevel` 目前只是 GM 可改的展示字段。

整改主线：**主城只保留「身份、资源、核心玩法、主行动」；系统设置全部收进头像；玩法入口全部插画徽章化；资源可点可解释；立绘受容器约束；CDK/VIP 全部服务端裁决。**

**2026-12-22 追加核对（原版解包）**

- **素材确认**：7 个玩法入口 + 底部 5 个快捷入口的对应素材全部能在原版《将神》解包中找到；`ui_main` 已有 74×74 的现成主城按钮（布阵 / 装备 / 招募 / 征战 / 神将录 / 星灵 / 封神榜 / 福利签到等），不需要从零画 12 枚。它们只是“原版底座”，旧版低清/过时风格需按 WP5 管线现代化，不直接原样入库。证据联络表见 `art/p9-original-asset-evidence/sheet_gameplay_bundles.png`、`art/p9-original-asset-evidence/sheet_bottom_nav_assets.png`，逐项映射见 WP5。
- **图标管线实测**：2026-12-22 用原版 `ui_main/icon_zhanyi_normal.png` 调本机 promptOptimizer MCP 的 `image2image-general-optimize`，返回 `status=succeeded` 的现代化提示词（去除底部中文、透明底、保留双剑/金甲辨识度）。完整提示词与 runId 见 `art/p9-original-asset-evidence/promptoptimizer-i2i-smoke-20261222.json`。本机 ComfyUI `127.0.0.1:8188` 已确认可用，最终图标在试点阶段生成。
- **主角切换确认**：原版 `army_templates` 有 551 条，其中 30 条 `main_char_army=true`（含测试与进阶模板）；`create_armys` 是 6 个初始流派模板，每个绑定 3 个初始战技。真正的切换协议 `CSCustomMainChar_0x152` 只上传 `armyid + skillid`；英雄形态 1002/1003/1004 由 `star_techs` 70/84/98 解锁。当前 `js-next` 只有 `hero_main`（`WARRIOR`）固定 `normal / ultimate / passive`，无流派/形态/主动战技选择字段、无切换接口，**完全未迁移**。新增 WP7 按原版规则补迁。

---

## 1. 现状证据（已核对源码）

| 问题 | 现状 | 证据 |
| --- | --- | --- |
| 右上角设置/声音游离 | `HudRoot` 顶栏 = `TopResourceBar + QualityMenu`；`QualityMenu` 里是独立静音按钮 + 设置齿轮按钮 + 音画浮层 | `apps/client/src/ui/hud/HudRoot.tsx:57-66`、`apps/client/src/ui/hud/QualityMenu.tsx:65-128` |
| 音频只有两路 | 设置只有 `bgmVolume` / `sfxVolume` / `muted`；`AudioControls` 只有两根滑杆；UI 音效和战斗音效共用 `sfxVolume` | `apps/client/src/audio/audio-settings.ts:9-22`、`apps/client/src/ui/components/AudioControls.tsx:41-73`、`apps/client/src/audio/AudioManager.ts:237,461` |
| 资源不可点 | `ResourceCell` 是 `<div title=...>`，没有按钮语义、没有说明面板 | `apps/client/src/ui/hud/TopResourceBar.tsx:50-77` |
| 资源名称漂移 | 截图是「钻石 / 体力」，代码标签是 `gold: 金币`、`stamina: 粮草` | `packages/shared/src/types/enums.ts:181-189`、`apps/client/src/ui/lib/resource-visuals.ts:6-12` |
| 立绘过大且白底 | 舞台图片 `h-full w-full object-contain`，标题与形态切换都是绝对定位覆盖在舞台上；主将立绘 1024×1536、RGB 无透明通道，角落像素 `(198,198,207)` | `apps/client/src/ui/panels/HeroStagePanel.tsx:464-483,526-558,594-610`、`apps/client/public/anime-heroes/portraits/hero_main_t1.webp` |
| 玩法是抽屉表格 | `FloatingDrawer` 两列文本行；`MORE_MENU` 图标全是 `LucideIcon`；底部 4 个快捷入口也是 Lucide 线条图标 | `apps/client/src/ui/hud/GameplayMenuDock.tsx:110-181`、`apps/client/src/ui/hud/gameplay-menu-data.ts:46-179`、`apps/client/src/ui/hud/BottomNavBar.tsx:38-43` |
| 玩家菜单混入调试入口 | `天机阁`（`gm`）被放进「社交」分组，玩家可直接看到 | `apps/client/src/ui/hud/gameplay-menu-data.ts:167-178,200-219` |
| 等级锁语义矛盾 | 图标显示 `Lock`，但按钮仍可点击；代码变量叫 `belowRecommendedLevel`，ARIA 又说「推荐等级」 | `apps/client/src/ui/hud/GameplayMenuDock.tsx:135-148` |
| CDK/VIP 未落地 | 全仓无 cdk / redeem / vipGrowth 实现；`players.vipLevel` 默认 0，仅 GM 可改；`applyRewards` 不处理 VIP 成长 | `apps/server/src/db/schema.sqlite.ts:41`、`apps/server/src/db/schema.pg.ts:48`、`apps/server/src/services/rewards.ts:63-114` |
| 原版素材未复用、旧图未升级 | 玩法入口与底部快捷入口仍全是 Lucide 线条图标；原版解包图虽有对应素材，但风格较旧、尺寸 57–74px，不能直接充当现代 UI | `raw_assets/original_motion_fx/textures/ui_main/*.png`（原版 74×74 主城按钮）、`ui_skytower` / `ui_maze` / `ui_duel` 等；见 WP5 |
| 主角流派 / 英雄形态 / 战技切换未迁移 | 原版 `army_templates` 30 条 `main_char_army=true`、`create_armys` 6 个初始流派各带 3 个初始技能；实际切换协议 `CSCustomMainChar_0x152` 只带 `armyid + skillid`，英雄形态 1002–1004 由 `star_techs` 70/84/98 解锁；当前只有 `hero_main` 固定 `normal/ultimate/passive`，无流派 / 形态 / 主动战技字段或切换接口 | `data/tables/seed/heroes.json:1`、`data/tables/seed/skills.json`；原版 `Assembly-CSharp.dll` 反编译 `FormationUI`（opcode 338 / `MainCharCustom` / `sc_mainchar_custom`）、`GeniusUI`（opcode 862 / `armystars[1001..1004]`）、`StarTechUI.AddStarTech`；`raw_assets/_decoded_tables.pkl` 的 `army_templates` / `create_armys` / `star_techs` / `talent_templates` / `army_stars`；见 WP7 |

---

## 2. 整改分项

### WP1 · 主城顶栏与「主公府邸」

**目标**：右上角不再有独立的静音按钮和设置齿轮；头像成为账号、音画、兑换码、仙缘的唯一入口。

**改法**

1. `HudRoot` 顶栏只渲染 `TopResourceBar`，删除 `QualityMenu` 的 HUD 挂载；右上角腾出的宽度让 5 个资源格在窄横屏也不拥挤。
2. 新建 `PlayerHubPanel`（建议不要继续把 `AuthModal` 堆到 800 行）：
   - 未登录：头像仍打开 `AuthModal`（入籍/登录/游客）。
   - 已登录：头像打开 `PlayerHubPanel`，标题「主公府邸」，顶部展示头像、昵称、等级、战力、账号类型、服务器。
   - 页签：`账号` / `音画` / `兑换码` / `仙缘`（VIP）。
   - `账号`：主角男女形象切换、切换服务器、退出登录。
   - `音画`：三通道音频滑杆 + 画质选项（复用 `AudioControls` 与 `QualityOptionList`）。
   - `兑换码`：见 WP6。
   - `仙缘`：见 WP6。
3. `ui-store.ts` 的 `ModalEntry/ModalInput` 增加 `player-hub` 及 `initialTab`；`ModalHost.tsx` 懒加载 `PlayerHubPanel`。
4. `QualityMenu` 从 HUD、`ui/index.ts`、Storybook 中退役；保留 `QualityModal` 仅作兼容入口或一并退役，避免死代码。
5. 音画设置仍持久化在本地；账号/VIP/兑换数据来自服务端。

**验收**

- 主城右上角只剩头像 + 资源条，无声音按钮、无设置按钮。
- 未登录点头像进入入籍；已登录进入主公府邸；`Esc`/返回键逐层关闭。
- 1280×720、1600×947、1920×1080 与 Android 横屏下顶栏不换行、不溢出、不遮挡主城。

---

### WP2 · 三通道音频（背景音乐 / 战斗音效 / 界面音效）

**目标**：满足「不需要直接在主城改成两条声控条；背景音乐、战斗音效等不同音效单独控制」。主城 HUD 不出现滑杆，滑杆全部在「主公府邸 → 音画」。

**改法**

1. `audio-settings.ts` 升级到 v2：
   ```ts
   interface AudioSettings {
     bgmVolume: number;        // 背景音乐 + 过场 stinger
     battleSfxVolume: number;  // 战斗音效
     uiSfxVolume: number;      // 界面音效
     muted: boolean;
   }
   ```
   - 新 key：`jiangshen.audio.v2`。
   - 迁移：读不到 v2 时读 v1；`bgmVolume` 保留，`battleSfxVolume = uiSfxVolume = 旧 sfxVolume`，`muted` 保留。损坏数据仍按字段回退。
2. `AudioManager.ts`：
   - `sfxChannel(name)` 按 `cues.ts` 命名前缀分流：`battle.*` → `battleSfxVolume`；`ui.*` → `uiSfxVolume`；`stinger.*` 归 BGM 通道。
   - `ensureSfxHowl` 只设基础增益；每次 `playSfx` 用 `SFX_GAIN[name] × 通道音量 × volumeScale`；`playSfx` 守卫改为判断对应通道音量。
   - 新增 `setBattleSfxVolume` / `setUiSfxVolume`；`setSfxVolume` 可保留为兼容别名（同时写两路）避免旧测试直接断裂。
   - 音量变更时同步所有已缓存 Howl；`Howler.mute` 仍负责全局静音并保留各滑杆位置。
3. `AudioControls.tsx`：三根滑杆，标签「背景音乐」「战斗音效」「界面音效」，显示百分比；`onPointerUp/onKeyUp` 可播放对应示例音（可选）；全局静音按钮保留在音画页内。

**验收**

- 调「战斗音效」不影响 BGM 与 UI 点击音；调「界面音效」不影响战斗技能音。
- 刷新后三路音量保留；v1 老数据无损迁移；全局静音后取消静音恢复原值。
- 更新 `audio.test.ts` 并新增三路独立增益断言。

---

### WP3 · 资源点击说明

**目标**：铜钱、金币/钻石、灵气、粮草/体力、友情点都可点，弹出说明与获取途径，不再是「只有图标没有说明」。

**命名口径（已确认）**

- 以现有代码为准：**铜钱 / 金币 / 灵气 / 粮草 / 友情点**；不改 `RESOURCE_LABELS` 文案。
- 改图标对齐文案：`gold` 不再用 `Gem` 钻石图标，改成金币/元宝图标；`stamina` 不再用 `Zap` 闪电，改成粮草/麦穗图标（`Wheat` 或自绘）；铜钱与金币图标要有明显区分。
- 资源说明弹层按这五个名字写，不再出现「钻石 / 体力」。
- 图标统一为同一套资源徽章（后续可复用 WP5 的插画图标规范）。

**改法**

1. 新增 `resource-guide.ts`（或 shared 内容配置）：每个资源包含
   - `name`、`shortDesc`（一句话说明用途）；
   - `sources: string[]`（2–4 条获取途径，必须来自现有产出/消耗表，不编造）；
   - `uses: string[]`（可选：主要消耗去处）；
   - `capRule`（仅体力/粮草：上限、恢复规则，来自服务端字段）。
2. `ResourceCell` 从 `<div>` 改为 `<button type="button">`：
   - `aria-haspopup="dialog"`、`aria-expanded`、`aria-label="铜钱 7,580，点击查看说明"`；
   - 视觉仍是 32px 高的资源格，但用 `py-2 -my-2` 或伪元素扩大点击热区到 ≥44px 高。
3. 新增 `ResourceInfoPopover`：锚定在资源条下方（窄屏可改为底部小卡），内容：
   - 标题 + 当前值（体力显示 `120/120`）；
   - 说明 1–2 行；
   - 「获取途径」列表；
   - 关闭按钮；点击外部、Esc、切换资源时关闭；焦点回到触发按钮。
4. 数字仍使用 `tabular-nums` + 固定最小宽度，数值变化不引起资源条抖动；同步中显示 `…`。

**验收**

- 5 个资源格全部可点、可键盘聚焦、可 Esc 关闭；手机横屏触摸热区 ≥44px。
- 每项说明与当前游戏产出/消耗一致；无「敬请期待」式空话。
- 弹层不遮住头像、不超出视口；连续点不同资源只保留一个弹层。

---

### WP4 · 武将总览立绘缩小与舞台重构

**目标**：2D 立绘不再顶满舞台、不再压住姓名/性别切换，也不再像一张白底照片贴在深色界面上。

**根因**

- `HeroStagePanel.tsx:526` 的舞台内容区 `h-full w-full`，`HeroShowcaseSlot` 在 `:553-554` 直接传 `h-full w-full object-contain`，图片会一直撑到可用高度上限。
- 标题块（`:464-483`）与形态切换（`:594-610`）是绝对定位叠在舞台上，没有给立绘预留「标题区 / 底部切换区」。
- `hero_main_t1.webp` 为 1024×1536 **RGB 无 alpha**，浅灰底 `(198,198,207)`；`hero_caocao_*`、`hero_dianwei_*` 等同样是 RGB。深色舞台 + 浅色矩形 = 视觉上更显大。
- 截图 1600×947 预览下，白底立绘约 360×540px，上沿侵入性别切换，下沿紧贴形态切换条，占满中央视野。

**改法（P0 布局 + P1 素材）**

1. 舞台改成明确的三段纵向布局，不再让绝对定位覆盖：
   - 顶部标题区：固定/最小高度（约 76–88px），放品质、姓名、称号、星阶、性别切换；
   - 中部立绘区：`min-h-0 flex-1`，只负责放展示槽；
   - 底部操作区：形态切换 + 状态文案，独立一行（约 52px），不叠在立绘上。
2. 立绘框设置硬预算（所有模式共用同一外框，3D/Live2D/2D 切换不跳尺寸）：
   ```css
   .hero-stage-art {
     height: 100%;
     max-height: clamp(300px, 46dvh, 500px);
     max-width: min(36vw, 330px);
     aspect-ratio: 2 / 3;
     margin-inline: auto;
     border-radius: 18px;
     overflow: hidden;
   }
   .hero-stage-art img { width: 100%; height: 100%; object-fit: contain; object-position: bottom; }
   ```
   - 以 1600×947 为例：立绘高度从约 540px 降到约 435px，宽度约 290px；不再侵入标题/性别区。
   - 短横屏（1280×720）按 `46dvh` 自动收缩；不再用 `w-full` 让图片横向撑开。
3. 处理白底（分两步）：
   - P0：给立绘框加「灵光画轴」容器：圆角、细金边、内阴影、暗角渐变底；让不透明浅底成为有意的画框，而不是裸白矩形。
   - P1：对 `anime-heroes/portraits/*.webp` 做透明底/边缘羽化批处理（备份原图到 `art/`，产物 256×256 或原比例 RGBA WebP），优先 `hero_main_t1~t3`，其余按使用频率分批；无透明通道的旧图继续走画框兜底。
4. 全屏鉴赏（`inspectOpen`）保留全尺寸 `object-contain`，不受舞台预算影响；舞台 2D 仍可点击进全屏。
5. 立绘 `onError` 的占位/回退逻辑保持；切换形象时外框尺寸不变。

**验收**

- 1600×947 与 1920×1080 下：立绘与姓名、称号、星阶、性别切换、形态切换、底部按钮均不重叠；立绘宽度 ≤ 36vw。
- 3D/Live2D/2D 互切不引起舞台跳动；无资产时占位不破版。
- 更新 `p8-batch2-ui.test.tsx` / `hero-showcase.test.tsx` 的尺寸与结构断言，补一张 1280×720 截图基线。

---

### WP5 · 玩法中心「图标徽章化」（原版《将神》素材重制，参考图 4 的信息层级）

**目标**：玩法弹窗不再是两列表格/抽屉，每个玩法有自己的插画图标、角标、等级状态与分组；底部快捷入口同步升级，形成统一的「国风手游图标语言」。

**推荐形态**：右侧宽浮层「仙城玩法」（保留主城视野，延续当前右侧入口位置；宽度 `min(620px, 92vw)`，4 列图标网格，窄屏 3 列）。备选：居中弹窗，背景静态深色遮罩（不做动画 backdrop-filter，避免 WebGL 上闪烁）。

**结构**

- 头部：标题「仙城玩法」+ 副标题「历练 · 竞技 · 社交」+ 关闭。
- 三组直接平铺（不做折叠表格）：
  - 历练：通天降魔、历练奇遇、星灵科技、神器符石（4 个一行）。
  - 竞技：神将榜、实时对决（2 个）。
  - 社交：仙缘礼册（1 个）。
- 每个入口 = **独立插画徽章 + 名称 + 状态角标**，不是带底色的矩形文本行：
  - 图标：72–84px 展示尺寸；256×256 RGBA WebP（@3x 足够），透明底、统一 3/4 视角与描边高光，缩小到 40px 仍可辨识。
  - 名称在图标下方居中，14px，带暗色投影保证叠在场景上也清晰。
  - 可领取：右上角红点/数字角标（来自真实可领数量）。
  - 未达等级（已确认硬锁）：图标去饱和 + 60% 透明度，显示锁图标与 `Lv.X`；按钮 `disabled` + `aria-disabled`，点击不触发；服务端同样返回 403 拦截。
  - 限时活动：左上角「限时」小飘带（仅当配置存在限时时间时显示）。
  - 加载中：骨架占位；图片加载失败回退到 Lucide 图标，不出现裂图。
  - 触控目标 ≥64px；hover 抬升/金边微光，pressed `scale(.96)`；支持键盘与 `aria-label` 带状态。
- 调试入口：`天机阁` 从玩家分组移除，只在 `import.meta.env.DEV` 或 GM 权限下显示；生产包玩家不可见。

#### WP5a · 统一解锁表与服务端硬锁（已确认）

1. **单一解锁表**：在 `packages/shared` 新增 `GAMEPLAY_UNLOCKS`（如 `{ recruit: 10, roster: 3, equipment: 8, growth: 4, social: 12, arena: 13, pvp: 18, adventure: 5, 'artifact-gem': 1, 'p7-pve-towers': 1, campaign: 1 }`），客户端菜单与所有服务端路由共用同一份，禁止再各写一套。
2. **先解决现有冲突**：`gameplay-menu-data.ts` 里聚贤馆 `unlockLevel: 1`，而 `feature-unlocks.generated.json` 的 `unlock_recruit` 是 Lv.10；建议以原版解锁表 **Lv.10** 为准，并同步修正客户端数据与测试。
3. **服务端拦截**：为各玩法路由加统一 preHandler（或服务内事务前校验），读取玩家当前等级，不满足抛 `PREREQUISITE_NOT_MET`（403，附 `feature / requiredLevel / currentLevel`）。重点覆盖：聚贤/招募、装备、星灵成长、仙缘礼册与签到福利、神将榜、实时对决、历练奇遇、神器符石、通天降魔、将谱图鉴。
4. **所有入口一致**：玩法浮层、底部快捷入口（武将/布阵/神兵/聚贤/征战）、`NextUnlockCard`、直接打开 modal 的旧入口都要过同一判断；不能出现「浮层里锁了、底部聚贤还能点」。
5. **签到与社交门槛**：`/api/v1/player/checkin` 与 `/welfare/*` 随 `social` 的 Lv.12 门槛一起校验（签到也是 VIP 成长值来源，等级 12 后开始获得）。若策划希望新手也能签到，应把「签到」拆成独立入口并单独定级，不能留豁免后门。
6. **GM 入口**：前端生产包隐藏；服务端 `/gm/*` 除 `ENABLE_GM` 开关外，建议增加 GM 账号/角色校验，不能只靠隐藏 UI。
7. **测试影响**：现有 e2e 大量使用 1 级游客直接调高级玩法接口，硬锁后会 403；需要给测试夹具提供 `setLevel` 或 GM 提级，按「未达等级 403 / 达到等级 200」成对断言。

**图标清单（12 枚：原版《将神》解包素材映射）**

> 素材索引：`raw_assets/original_motion_fx/catalog.json`（原版包 → 贴图名 → 已导出 PNG 路径）；已导出贴图在 `raw_assets/original_motion_fx/textures/<bundle>/<texture>.png`。核对联络表见 `art/p9-original-asset-evidence/sheet_gameplay_bundles.png`（玩法素材 65 张）与 `art/p9-original-asset-evidence/sheet_bottom_nav_assets.png`（主城底部快捷候选 28 张）。**下表全部是“原版底座/重组来源”，不是可直接上架的最终图；每枚最终图标都必须走下方强制管线。**

| 位置 | 入口 | 原版素材（bundle.texture） | 原版底座与重制方向 |
| --- | --- | --- | --- |
| 玩法面板 | 通天降魔 | `ui_skytower.button_fengmo_normal`（圆形“封魔”剑盾徽章）、`ui_trial.button_shilian_normal`（试炼）、`ui_trial.ui_biaoti`、`ui_sealdevil.button_zhunbei_normal` | 主徽章直接用 `button_fengmo_normal`；子页签用试炼/封魔原版素材 |
| 玩法面板 | 历练奇遇 | `ui_convoy.button_kaishi_normal`（开始护送）、`ui_convoy.button_husong_normal`（护送）、`ui_maze.button_touzi1_normal`（掷骰子）、`ui_quiz.button_canjiakaoshi_normal`（参加考试）、`ui_anecdote.ui_biaoti`（挑战奖卡） | 原版有 4 套子玩法素材，无单一“历练奇遇”总徽章；以原版骰子/开始护送主视觉重组总徽章，子页直接用各自原版素材 |
| 玩法面板 | 星灵科技 | `ui_main.icon_xingling_normal`（74×74“星灵”圆徽）、`ui_startech.button_lingxing_qinglong_normal`（青龙）、`ui_techtree.button_yanfa_normal`（研发）、`ui_spiriticon.icon_long1` / `icon_long5`（灵兽头像） | 主入口用 `ui_main.icon_xingling_normal`；总览/研发页用星图四象与灵兽原画 |
| 玩法面板 | 神器符石 | `ui_main.icon_ronglian_normal`（60×60“熔炼”）、`ui_artifact.ui_mingshi`（铭石）、`ui_artifact.ui_lianbao`（练宝）、`ui_runecompose.ui_biaoti_fushihecheng`（符石合成）、`ui_artifactforge.ui_biaoti1`（熔炼） | 原版为标题字/背景与功能按钮；主徽章用 `icon_ronglian_normal` 或把铭石/符石合成元素压成徽章，不重画一套 |
| 玩法面板 | 神将榜 | `ui_main.icon_fengshenbang_normal`（74×74“封神榜”）、`ui_main.icon_fengshen_normal`（74×74）、`ui_godlist.ui_biaoti_fengshenbang`（220×40）、`ui_arena.ui_jingjichang`（110×36）、`ui_arena.ui_bar_normal`（奖励宝箱） | 主入口用 `icon_fengshenbang_normal`；榜单页用 `ui_godlist`、竞技场奖励用 `ui_arena` 原版素材 |
| 玩法面板 | 实时对决 | `ui_duel.icon_jcds2`（57×57）、`ui_duel.icon_yjsf2`（57×57）、`ui_duel.icon_jcds` / `icon_yjsf`（133×147“一决胜负”）、`ui_duel.ui_icon_xianshou`（先手）、`ui_ladder.button_tiantipipei_normal`（天梯匹配）、`ui_ladder.button_kaishizhandou_normal`（开始战斗） | 主徽章用 `ui_duel.icon_jcds2` / `icon_yjsf2`；匹配/开战页用 `ui_ladder` 原版素材 |
| 玩法面板 | 仙缘礼册 | `ui_main.icon_fuliqiandao_normal`（74×74 福利签到）、`ui_main.icon_youqing_normal`（60×60 友情奖）、`ui_signin.button_qiandao_normal` / `ui_signin.ui_biaoti1`（签到礼包）、`ui_friendlottery.ui_biaoti_youqingchoujiang`（180×38 友情值抽奖）、`ui_buddy.ui_biaoti`（好友）、`ui_vipweal.ui_biaoti_meirilibao`（138×37 每日礼包） | 主入口用 `icon_fuliqiandao_normal` 或 `icon_youqing_normal`；签到/好友/友情抽奖/VIP 福利子页直接用各自原版 UI |
| 底部快捷 | 武将 | `ui_main.icon_shenjianglu_normal`（60×60“神将录”）、`ui_main.phone_icon_shenjianglu_normal`（74×74）、`ui_generalbook.ui_biaoti_shenjianglu`（226×74） | 原版入口名为“神将录”，我们的文案仍叫“武将”；图标用 `phone_icon_shenjianglu_normal` |
| 底部快捷 | 布阵 | `ui_main.icon_buzhen_normal`（74×74“布阵”）、`ui_formation.icon_zhenxing1..8`（48×48 阵型图） | 主入口直接用 `icon_buzhen_normal`；布阵页阵型用 `icon_zhenxing*` |
| 底部快捷 | 神兵 | `ui_main.icon_zhuangbei_normal`（74×74“装备”）、`ui_main.icon_ronglian_normal`（60×60“熔炼”） | 我们的“神兵”模块就是 `equipment`，图标用 `icon_zhuangbei_normal` |
| 底部快捷 | 聚贤 | `ui_main.icon_zhaomu_normal`（74×74“招募”）、`ui_generalrecruit.button_zhaomu_normal`（148×56）、`ui_divinegeneralrecruit` 整套招募界面 | 主入口用 `icon_zhaomu_normal`；聚贤馆子页用 `ui_generalrecruit` 原版素材 |
| 底部快捷 | 征战 | `ui_main.icon_zhengzhan_normal`（74×74“征战”）、`ui_campaign.ui_biaoti1`、`ui_campaign.button_djxx_xinzhangjie_normal` | 保留金色主 CTA 圆钮，内嵌 `icon_zhengzhan_normal`；章节页用 `ui_campaign` 原版素材 |

> 结论：**12 枚图标全部有原版来源**；其中 `ui_main` 的 8 枚 74×74 现成按钮（布阵 / 装备 / 招募 / 征战 / 神将录 / 星灵 / 封神榜 / 福利签到）辨识度最高，适合作图生图底座；其余从对应玩法包提取主视觉重组。旧图直接裁切/去底只能算素材整理，不能替代现代化升级。

#### WP5 图标现代化强制管线（promptOptimizer MCP 图生图 → 本机 ComfyUI）

**硬规则**：凡项目内原有 UI 图标的现代化 / 重制（不只本 WP 的 12 枚，也包括顶栏资源、音频、头像、按钮、底部导航等所有从旧图升级的图标），一律以原版《将神》解包图为底座，先经本机 **promptOptimizer MCP 的图生图模板**生成现代化提示词，再把「优化提示词 + 原版底座图」送 **本机 ComfyUI** 做二次升级。禁止把旧图直接改名上架，禁止只用文生图重新想象一个无关图标，禁止调用外部在线生图服务或参考图 4 的美术。

1. **选底座**：从 `raw_assets/original_motion_fx/catalog.json` 选 `bundle.texture`，记录原图路径、尺寸、SHA-256；需要组合的玩法（如历练奇遇）先明确主视觉来源，不把多张不相干素材硬拼成杂乱拼贴。源图/提示词/生成图只放 `art/p9_ui_icons/`，不进客户端包。
2. **调本机 promptOptimizer MCP（图生图）**：
   - 本机 Desktop 2.19.3 的 MCP 由随应用缓存的 `@prompt-optimizer/mcp-server` 经 stdio 暴露；先 `po_sources_open(access=write)`，再 `po_query(models.getEnabledModels)` 取实时 `modelKey` 与 `revision`，不得写死版本或密钥。
   - 用 `po_query(templates.listTemplatesByType)` 取实时模板清单，选 **`image2image-general-optimize`**（图生图通用优化）；请求形如：
     ```json
     {
       "kind": "optimize",
       "templateId": "image2image-general-optimize",
       "requestKey": "p9-icon-<slug>-<date>-<seq>",
       "expectedRevision": "<实时 revision>",
       "input": {
         "targetPrompt": "<底座主体 + 现代化方向 + 去文字/水印 + 透明底约束>",
         "optimizationMode": "user",
         "modelKey": "<实时文本模型 key>",
         "inputImages": [{ "b64": "<原版 PNG base64>", "mimeType": "image/png" }]
       }
     }
     ```
   - 轮询 `po_runs_get` 至 `succeeded/failed`；保存 `runId`、`requestKey`、模板 ID、模型、输入摘要与最终优化提示词。提示词必须包含：保留原图主体识别点/轮廓与构图、明确升级方向（材质层次、金属/玉石质感、边缘清晰度、光影、克制的国风纹样）、去掉旧图底部烘焙文字/水印、轮廓外透明底、不得改变主体语义。
   - **实测记录**：2026-12-22 用 `ui_main/icon_zhanyi_normal.png` 调本机 MCP，`runId=0169a0c5-99b7-4e04-b7f6-55e78c98546f`，`status=succeeded`；返回的提示词已完整归档到 `art/p9-original-asset-evidence/promptoptimizer-i2i-smoke-20261222.json`。MCP 只返回“优化后的提示词”，**不会直接产出最终图**。
3. **本机 ComfyUI 二次升级**：端点为 `http://127.0.0.1:8188`，模型/工作流为现有 Krea2 Turbo（`krea2_turbo_fp8_scaled.safetensors`、`qwen3vl_4b_fp8_scaled.safetensors`、`qwen_image_vae.safetensors`，参考工作流 `将神立绘-Krea2-Turbo-1024x1536.json`）。提交任务时必须把原版底座图作为 **图生图初始图/结构参考**（`LoadImage` → 图生图/参考条件节点，保留足够结构权重、按图标控制去噪强度），并把第 2 步的优化提示词作为正向条件、负向条件排除文字/水印/多余背景。若现有工作流是纯文生图，先补图生图节点再执行；**纯文生图产物不接受**。记录 `prompt_id`、工作流版本、seed、输入图 hash、输出文件。
4. **后处理与统一**：对 ComfyUI 输出做透明底/去残边/居中/裁切/统一外圈金边光效（色系：历练＝青金/翠玉，竞技＝朱砂/紫金，社交＝暖金/玉白；不要每枚一个高饱和底色圆），导出 256×256 RGBA WebP 到 `apps/client/public/assets/ui/gameplay/`；保留原图与候选过程图。AI 结果若有文字残影、主体变形、缺角或风格漂移，回到第 2/3 步改提示词/seed 重做，不靠前端遮罩硬盖。
5. **清单与验收留痕**：`art/p9_ui_icons/manifest.json` 每枚至少记录 `id`、`source.bundle`、`source.texture`、`source.sha256`、`po.runId`、`po.templateId`、`po.modelName`、`po.optimizedPrompt`（或 evidence 路径）、`comfy.promptId`、`comfy.workflow`、`comfy.seed`、`output.file`、`output.sha256`、`review.status`。缺任一链路记录不得入库。
6. **试点顺序**：先做 3 枚试点（通天降魔、神将榜、星灵科技）确认画风、透明底与 40px 可读性，再批量补齐 12 枚；每次更换工作流/模型/提示词模板都重新做一轮小尺寸与放大质检。原版解包图仅作底座，最终“现代国风、高质感、缩小仍清晰”的成品以 AI 二次升级 + 人工美术验收为准。

**数据与组件改造**

- `gameplay-menu-data.ts`：`MoreMenuEntry.icon` 从 `LucideIcon` 改为 `iconAsset`（可选 `fallbackIcon`），删除/停用 `iconBg`、`iconColor`、`accentBar` 等渐变占位字段；新增分组色 `tone`。
- 新建 `GameplayIcon` 组件统一渲染插画/角标/锁定/加载失败回退。
- `GameplayMenuDock` 改用新 `GameplayHubPanel`；`BottomNavBar` 的 4 个快捷入口与征战按钮接入同一套图标组件。
- 后续「去表格化」规则：玩法首屏以图标/卡面 + 主行动为主；表格只保留给排行榜、日志、邮件、库存明细这类高密度对比数据。下一步再审计内部页签最多的重面板（如 `AdventurePanel`、`HeroStagePanel` 的列表区）。

**验收**

- 玩法面板 7 个玩家入口全部显示独立插画图标；底部 4 个快捷入口 + 征战主 CTA 同步替换；无 `天机阁`。
- 12 枚图标来源与上表一一对应；每枚都有 `manifest.json` 链路记录：原版底座 hash → promptOptimizer 图生图 runId/模板/优化提示词 → ComfyUI promptId/seed/输出 → 后处理成品；缺任一环视为未完成。
- 成品是经过 ComfyUI 图生图二次升级的现代国风图标，非旧图直接缩放；40px 仍可辨识、无烘焙文字/水印/脏边，不把参考图 4 另一款游戏的素材直接入库。
- 4 列（桌面/横屏）与 3 列（窄屏）下不换行错位；所有入口 44px 触控基线、64px 实际热区。
- 红点/数字与真实可领状态一致；无资产时回退不裂图；`gameplay-menu.test.tsx` 更新并通过。

---

### WP6 · 头像面板内的 CDK 兑换与 VIP 仙缘（首版：成长值 / 等级 / 权益展示）

**目标**：头像 → 兑换码：输入 CDK，服务端校验并原子发奖；头像 → 仙缘：显示服务端返回的 VIP 等级、成长值、下一级所需与权益清单。首版**不开放福利领取**，后续扩展时不再改表结构。

#### 6.1 数据模型（SQLite + PG 双 schema 同步，新增迁移）

1. `players` 增加 `vip_growth integer not null default 0`；`vip_level` 继续作为当前等级（由服务端按成长值计算并落库，GM 修改时同步两者）。
2. `cdk_codes`（CDK 批次/码表）：
   - `id`、`code_hash`（唯一，HMAC-SHA256，不存明文）、`code_masked`（如 `JS8K-****-9F2A`）、`batch_id`；
   - `rewards_json`（经 Zod 校验的 `Reward[]`，可含 `VIP_GROWTH`）、`enabled`；
   - `starts_at` / `expires_at`（可空）、`max_redemptions`、`redeemed_count`（默认 0）；
   - `created_at`、`updated_at`。
3. `cdk_redemptions`：`id`、`code_id`、`player_id`、`redeemed_at`、`reward_snapshot_json`、`request_id`（幂等键，可空）；唯一约束 `(code_id, player_id)`，索引 `(player_id, redeemed_at)`。
4. 首版**不建** `vip_claims`，也不提供领取接口；后续若做等级礼包/每日福利再新增 `vip_claims`（`player_id`、`level`、`kind`、`claim_date_key`、`claimed_at`，按需唯一约束）。
5. 迁移文件同时写入 `apps/server/drizzle/` 与 `apps/server/drizzle-pg/`；schema 改 `schema.sqlite.ts`、`schema.pg.ts` 与 `schema.ts` 导出。

#### 6.2 奖励与 VIP 成长

- `packages/shared` 的 `REWARD_TYPES` 增加 `VIP_GROWTH`；`mergeRewards` 支持合并，`applyRewards` 增加分支：累加 `vipGrowth`，按共享阈值表计算新 `vipLevel`，同事务更新 `players`。
- **成长值来源（已确认）**：CDK 奖励 + 每日签到。签到侧改 `packages/shared/src/formulas/economy.ts` 的 `CHECKIN_REWARD_CYCLE`，每天追加 `VIP_GROWTH`（建议首版每日 `+10`，7 天合计 70，可配置）；`/player/checkin` 已走 `applyRewards`，加奖励类型后自动到账，并同步更新签到返回的 `rewards` 展示。
- **VIP 配置建议默认值**（shared/配置表，可调）：VIP0=0，VIP1=100，VIP2=300，VIP3=600，VIP4=1000，VIP5=1500，VIP6=2100，VIP7=2800，VIP8=3600，VIP9=4500，VIP10=5500；等级名与权益清单同表配置。
- **权益展示诚实标注**：首版只展示，未真正实现的权益标为「预告/后续开放」，不得写成已生效；服务端返回 `benefits: [{ id, title, desc, requiredLevel, active }]`，客户端只渲染。
- 注意：现有 `STAMINA` 奖励会按 `maxStamina` 截断；CDK 若可能超上限，配置时避免超发或后续走邮件/背包，不在客户端伪造到账。

#### 6.3 接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `POST` | `/api/v1/cdk/redeem` | 登录态 + `{ code: string }`；trim/统一大写，Zod 校验长度与字符集；事务内校验并发放，返回 `{ codeMasked, rewards: [{type,label,amount}], vip: { level, growth, nextLevelGrowth } }` |
| `GET` | `/api/v1/vip/me` | 返回 `{ level, growth, nextLevelGrowth, progressPct, benefits }`（只读，无 `claimableLevels`）；同时 `player-state` 快照补 `vipGrowth`，前端不额外请求也能显示 |
| `POST` | `/api/v1/auth/bind` | 新增：游客绑定正式账号（用户名 + 密码），把当前 `users` 行 `is_guest` 改为 false、保留 `userId/playerId` 与全部进度，返回新 token |

`POST /api/v1/cdk/redeem` 事务流程：

1. 校验登录且非游客（已确认：禁止游客兑换）；**以数据库 `users.is_guest` 为准**，不能只信 JWT 里的 `isGuest` claim（绑定后旧 token 可能仍是 true）；
2. 对规范化后的 code 做 HMAC，查 `cdk_codes`；
3. 校验 `enabled`、时间窗、`redeemed_count < max_redemptions`；
4. `UPDATE cdk_codes SET redeemed_count = redeemed_count + 1 WHERE id = ? AND redeemed_count < max_redemptions AND enabled = 1`（原子占位）；
5. `INSERT cdk_redemptions`（唯一约束防同玩家重复）；
6. 调 `applyRewards` 发资源/道具/VIP 成长，更新 `vipLevel`；
7. 提交；返回奖励快照（客户端仅用于展示，到账以重新拉取快照为准）。

错误码（统一 `appError`）：`CDK_INVALID`（无效/不存在，合并防止枚举）、`CDK_EXPIRED`、`CDK_EXHAUSTED`、`CDK_DISABLED`、`CDK_ALREADY_REDEEMED`、`CDK_GUEST_FORBIDDEN`、`RATE_LIMITED`（如每账号 10 分钟 5 次失败后冷却递增）。日志只记脱敏码与玩家 ID，不记明文 CDK。

**幂等**：同玩家同码唯一约束保证不重复发；客户端超时重试若带相同 `request_id`，返回首次结果；否则返回「已兑换」并刷新快照。并发两个玩家抢最后一张码由原子 UPDATE 决出唯一成功者。

**游客绑定（已确认必须提供）**：当前 `routes/auth.ts` 只有 `/auth/guest`、`/auth/register`、`/auth/login`，没有绑定接口；若不新增 `/auth/bind`，用户选了「先绑定正式账号」后无处可绑。绑定接口要原子更新 `users.username/passwordHash/isGuest=false`，并签发新 token 写回 `auth-store`；`/cdk/redeem` 校验数据库中的 `isGuest`。

#### 6.4 前端（主公府邸 → 兑换码 / 仙缘）

- 兑换码页：输入框（自动去空格/大写，`autocomplete="off"`）、兑换按钮（loading/disabled）、内联错误文案（过期/已用/无效/限流）、成功奖励展示卡（图标 + 名称 + 数量）；成功后 `usePlayerStore.fetchState({silent:true})` 刷新资源条与 VIP 进度。
- 仙缘页：VIP 徽章 + `VIP n`、成长值进度条 `growth / nextLevelGrowth`、下一级所需成长值、权益清单（已达成/未达成分组，未实现权益标「预告」）；**首版不显示领取按钮，不提供领取接口**。
- 未登录点兑换/仙缘 → 提示先入籍；游客 → 内联提示「请先绑定正式账号」+ 打开绑定表单（用户名/密码），绑定成功刷新 token 后回到兑换码页。
- 账号页增加「绑定正式账号」入口（仅游客可见）；绑定成功后账号类型标签从「游客」变「账号」。
- 不新增任何充值、支付、内购入口或字段。

**验收（服务端测试必跑）**

- 同码同玩家重复兑换只发一次；并发两玩家抢最后一张仅一人成功；过期/停用/领完/无效码分别返回正确错误码；限流生效。
- 游客调用 `/cdk/redeem` 返回 `CDK_GUEST_FORBIDDEN`；绑定后同一玩家进度保留、token 更新、可正常兑换。
- 每日签到后 `vipGrowth` 增加配置值并正确升级；重复签到不会重复加成长值；CDK 与签到两条来源累计正确。
- 兑换/签到后资源、背包、VIP 成长与等级在数据库和玩家快照中一致；刷新页面后一致。
- 客户端抓包改成长值/等级/奖励无效；所有发放均来自服务端。
- `pnpm typecheck`、`pnpm test`、`pnpm build` 全绿。

---

### WP7 · 主角流派 / 英雄形态与战技切换（原版规则已反查 · 新增补迁）

**结论（修正早期推测）**

1. 原版主角同时只带 **1 个普攻 + 1 个主动战技**，另有模板专精 / 天赋提供的被动；`create_armys` 每个初始流派的 3 个技能是**初始拥有的可选技能池**，不是 3 个主动同时上阵。
2. 真正的切换协议是 `CSCustomMainChar_0x152`（opcode 338），只上传 `{ armyid, skillid }`；**切换不扣金币 / 材料，也没有冷却**，只要求已拥有、技能与当前形态兼容、非战斗状态（服务端校验）。`GeneralSwitchUI` / opcode 1863 是阵型预设切换，与本项无关。
3. 英雄形态 `1002 / 1003 / 1004` 由星灵科技 `star_tech` 达到 **70 / 84 / 98** 解锁；`1001 乱世英雄` 为初始形态。`GeniusUI` 的四个页签是四套天赋星阶，**不是四个切换按钮**。

#### 7.1 原版数据分层与具体数值（`raw_assets/_decoded_tables.pkl` + `Assembly-CSharp.dll`）

**初始六流派**（`create_armys`，每行 3 个初始拥有技能，`limited_army` 均为空 / 0，可跨形态使用）：

| 模板 | 流派 | 普攻（`army_templates.skill`） | 初始拥有技能（`create_armys.skill/skill1/skill2`） |
| --- | --- | --- | --- |
| `1101` | 不败铁卫 | `1001` 普通攻击 | `2027` 金刚守护 / `2006` 横刀断江 / `2025` 金刚结界 |
| `1201` | 疾风轻骑 | `1001` 普通攻击 | `2005` 长驱直入 / `2004` 乾坤一掷 / `2008` 破阵强袭 |
| `1301` | 银枪卫 | `1001` 普通攻击 | `2001` 力拔千钧 / `2010` 乱舞连击 / `2106` 百战不殆 |
| `1401` | 狙击手 | `1007` 射击 | `2012` 瞄准射击 / `2014` 狂乱射击 / `2055` 万箭齐发 |
| `1601` | 灵火魔 | `1016` 法术近战 | `2131` 黑炎弹 / `2033` 灰飞烟灭 / `2041` 法术湮灭 |
| `1701` | 五行法师 | `1020` 雷击 | `2039` 五雷轰顶 / `2018` 暴烈疾风 / `2054` 毁天灭地 |

**四个英雄形态**（`army_templates`；`main_char_gift_skill` 为形态专属默认战技，`limited_army` 绑定 2002–2008 星域）：

| 形态 id | 名称 | 普攻 | 专属战技 | 星域 / 天赋组 | 解锁 |
| --- | --- | --- | --- | --- | --- |
| `1001` | 乱世英雄 | `1115` 乱世普攻 | `2189` 横扫千军 | `2002` | 初始形态 |
| `1002` | 不败英雄 | `1116` 不败普攻 | `2190` 神盾护体 | `2004` | 星灵科技 Lv.70 |
| `1003` | 神翎英雄 | `1088` 主角弓 | `2192` 光神箭 | `2006` | 星灵科技 Lv.84 |
| `1004` | 灵法英雄 | `1073` 三球攻击 | `2193` 夺魂闪 | `2008` | 星灵科技 Lv.98 |

**星灵科技解锁表**（`star_techs` 196 行；`StarTechUI.AddStarTech` 读 `bonus1..4_type/param/value`，`army_type` 从 `unavailable_army_type` 移除并弹 `ui_specialget`，`skill` 加入拥有技能；下列 `require_practice` 为该节点门槛）：

- 新形态：Lv.70 → `1002`（节点 `require_practice=310`）；Lv.84 → `1003`（320）；Lv.98 → `1004`（330）。
- 乱世域 `2002` 战技：Lv.2 → `2188` 直捣黄龙；Lv.28 → `2147` 破阵一击；Lv.42 → `2148` 封魂斩。
- 不败域 `2004` 战技：Lv.126 → `2194` 震天猛击；Lv.224 → `2197` 不败剑阵；Lv.322 → `2175` 铁壁守护。
- 神翎域 `2006` 战技：Lv.154 → `2195` 飞羽箭；Lv.252 → `2198` 追魂箭；Lv.350 → `2176` 流星箭雨。
- 灵法域 `2008` 战技：Lv.182 → `2196` 赤炎爆；Lv.280 → `2199` 冰凝咒；Lv.378 → `2200` 三神合一。
- 兼容判断：原版 `skill.limited_army == 0 || skill.limited_army == armyId`。注意 `limited_army` / `army_star_starts` 用 **2002/2004/2006/2008**，而 `armystars` 键用 **1001/1002/1003/1004**，分别对应乱世 / 不败 / 神翎 / 灵法，接入时必须归一化，不能直接拿 1002 与 2004 比相等。

**四套天赋页（P1，不混同切换）**

- `GeniusUI` 直接读写 `character_.armystars[1001..1004]`；缺失默认 0，四页签始终可点、无锁定判断，因为它们是同一主角的四条天赋星阶路线，不是四个未解锁英雄按钮。
- 升星请求 opcode 862 `cs_army_star_up(armyid)`，成功 `armystars[armyid] += 1`；服务端回包给出 `practice`、`divine_soul` 扣减，客户端仅更新。红点条件为 `level >= reqlevel && practice >= 当前阶消耗 && 当前星 < max`，最终以服务端为准。
- `army_star_starts` 四组：`2002` 星 2–380、`2004` 星 382–760、`2006` 星 762–1140、`2008` 星 1142–1520（每形态 190 阶）。`army_stars` 共 760 行，含 `practice`、`divine_soul`、`value`、`tooltip`、`type`（`spec_attack/defence/spell/hp/strength/leadership/power/fixeddamage/fixedprotection/heroic/resilience/spec/skill` 等）。前几阶 `practice=2000`、约第 10 阶 3000，后期另有 `divine_soul`。
- `talent_templates` 60 行 = 4 形态 × 15 阶。每形态 `require_level` 依次为 `60/65/70/75/80/85/90/92/94/96/98/100/107/107/107`，`require_star` 依次为 `10/20/30/40/50/60/110/120/130/140/150/160/170/180/190`，另有 `idcampaign` 关卡条件列；奖励含 `hp / defence / spec / param`，`spec` 指向 `spec` 被动条目。P1 接入前需按 `campaign` 表逐项核对 `idcampaign`，不能只判断等级与星数。
- `army_templates` 551 行中 `main_char_army=true` 共 30 条（含测试体、4 英雄、6 初始和若干进阶 / 特殊模板）。进阶模板的额外解锁来源尚未在客户端找到完整链路，列 P2 逐步核，不阻塞 P0/P1。

#### 7.2 目标数据模型与规则映射（`packages/shared` + server）

- 共享定义（建议 `main-hero-forms.ts`）：
  - `MainHeroFormDef { id, name, templateId, normalSkillId, defaultGiftSkillId, starDomainId, passiveTraitIds, visuals, unlock }`；`unlock` 为 `{ kind: 'initial' }` 或 `{ kind: 'star-tech', level, requirePractice }`。
  - `MainHeroStarterDef { templateId, name, initialOwnedSkillIds: [id, id, id] }`，对应 `create_armys` 六行。
  - `MainHeroSkillDef { id, name, limitedArmyDomain, description, effect }`，从原版 `skills` 转写；未支持的 effect 保留缺口，不伪造成普通攻击。
- 玩家持久化：`players.main_hero_form_id`（当前流派 / 形态模板）、`players.main_hero_active_skill_id`（唯一主动战技）；`player_main_hero_forms`（已拥有模板、获得来源、时间）、`player_main_hero_skills`（已拥有技能）。SQLite + PG 双 schema 迁移。
- 首版目录：`1001` + 六个初始模板（1101 / 1201 / 1301 / 1401 / 1601 / 1701）+ 各自普攻 / 初始技能 + 四形态专属战技；P1 接 `1002–1004` 的星灵科技解锁及 12 个 `star_techs` 战技。
- 迁移默认：旧存档回退 `1001 乱世英雄 + 2189 横扫千军`（与现有云策剑士定位最接近），标记二者已拥有；新号 P0 同默认，另提供配置 / GM 种子体验六流派（正式创角六选一的服务端包不在客户端 DLL 中，需在创角流程另核，不在 P0 假装已还原）。
- 属性来源：基础属性 / 成长由 `army_templates` 派生；普攻 `normal = army_templates.skill`；唯一主动战技 `active = activeskill`；被动来自 `spec1..3` 与已点天赋，统一进现有服务端派生链路。装备 / 突破 / 升级仍走既有系统，不能出现第二套战力。
- 当前技能映射：现有 `skill_main_normal / skill_main_ult / skill_main_passive` 保留为兼容基线；补迁后 `normal` 接模板普攻，`ultimate` 槽位在引擎内部可沿用但展示为“主动战技”且只装 1 个，`passive` 接专精 / 天赋派生。`create_armys` 其余 2 个初始技能只进拥有池，不硬塞进被动槽。

#### 7.3 服务端权威接口（P0）

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/v1/main-hero/forms` | 返回形态 / 流派目录、解锁条件、玩家已拥有形态与技能、当前 `formId` / `activeSkillId`、每个形态的兼容技能列表（由服务端过滤） |
| `POST` | `/api/v1/main-hero/switch` | Body `{ formId?, activeSkillId? }`，至少一项。事务校验已拥有、技能属于拥有池且与目标形态兼容、非战斗中 / 无未结算战斗；只改形态未传技能时按原版自动选第一个兼容已拥有技能（通常为形态专属战技）；只改技能时沿用当前形态。**免费、无冷却、不写任何货币扣减**；同值重复请求幂等；无兼容技能返回 `NO_COMPATIBLE_MAIN_HERO_SKILL`，不静默清空 |
| `GET` | `/api/v1/main-hero/talents`（P1） | 返回四形态天赋阶数、星数、下一阶等级 / 星数 / 关卡 / 货币需求；依赖星灵科技、`practice`、`divine_soul`、天赋数据迁移后再开放 |
| `POST` | `/api/v1/main-hero/talents/upgrade`（P1） | 服务端校验 `talent_templates` 条件并原子扣 `practice` / `divine_soul`、升星；客户端只传 `formId`，不传消耗 / 结果 |

> 不做多主动槽 `/loadout`：原版没有“同时装备 3 个主动”的规则。若后续产品要改规则，必须另立变更并补平衡，不混入本次还原。

#### 7.4 战斗、UI 与分期

**战斗**：复用确定性 `resolveBattle`，按当前形态注入 `normalSkillId`、唯一 `activeSkillId`、`passiveTraitIds` 与成长；同输入 + 同 seed 100% 相同。战斗 / PVP 快照只读数据库当前形态与技能，忽略客户端传入的 formId / skillId / 属性；PVP 防守快照记录形态、技能、天赋版本，避免切换后漂移。引擎暂不支持的技能效果列缺口，不手写伪效果。

**UI**：`HeroStagePanel`（武将总览）新增「流派 / 战技」入口，与 2D / 3D / Live2D 切换分开：显示当前形态、六个初始流派与四英雄形态卡、唯一主动战技与兼容技能列表；已拥有可切，未拥有明确显示「星灵科技 Lv.70 / 84 / 98」；切换确认后调接口刷新。`ui_talent` 四页签仅用于 P1 天赋页，不放“切换形态”文案；`ui_specialget` 的 `ui_zi_bingzhong / ui_zi_jineng` 用于解锁横幅；`ui_main` 的 `icon_bingzhong` 等原版图若用于本项，也须走 WP5 图标管线。主城 HUD 不加切换按钮。

**分期**

- **P0（1–2 天）**：`1001` + 六初始流派 / 18 个初始技能 / 专属战技配置；拥有与唯一主动战技持久化；`forms` / `switch`；战斗映射与旧存档回退；武将总览「流派 / 战技」；至少 2 个差异明显的流派接入实战 + 单测 / 联调。
- **P1（+2–4 天）**：`1002–1004` 星灵科技 70/84/98 解锁 + 专属战技 + 12 个 `star_techs` 战技发放；迁移 `star_tech`、`practice`、`divine_soul`、`army_stars`、`talent_templates` 的权威数据与接口；四天赋页（含 `idcampaign` 条件）与升级；若基础系统未就绪，先只读展示门槛，不放假升级按钮。
- **P2（另排）**：剩余 `main_char_army` 进阶模板、其解锁来源、天赋满 190 阶全量效果、男女主模型 / 专属 2D 立绘导入与战斗表现。
- **落地约束**：实现不得用自造等级、流派域绑定或其它近似规则覆盖上文原版规则。P1-b（四页天赋升星与形态派生）可以延后，但延后不等于允许改变 P0 的初始流派与通用技能语义。

**验收**

- 同 seed 同输入战斗结果 100% 相同；切换后服务端返回的普攻、唯一主动战技、被动与派生属性变化，战斗日志 / 伤害统计可验证，刷新 / 重登保持。
- 切换前后金币 / 钻石 / 材料 / 体力完全不变、无冷却；未拥有形态、未拥有技能、`limited_army` 不兼容、战斗中切换均被服务端拒绝；客户端篡改 `formId` / `activeSkillId` 无效。
- P0 目录为 1001 + 六初始流派；任何形态下都只有一个 `activeSkillId` 生效；旧存档迁移到 1001 + 2189 后不丢原进度。
- P1 校验：星灵科技 69/70、83/84、97/98 边界分别不解锁 / 解锁 1002/1003/1004；战技在对应等级前后正确发放；`armystars[1001..1004]` 四页独立；升星 / 天赋条件与 `practice` / `divine_soul` 扣减服务端权威。
- 武将总览入口可见当前形态、兼容技能、锁定条件与切换结果，不遮挡标题 / 立绘；`pnpm typecheck`、`pnpm test`、`pnpm build` 全绿。

---

## 3. 排期建议（按依赖与风险排序）

| 批次 | 内容 | 依赖 | 预估 |
| --- | --- | --- | --- |
| Sprint 1（先做，立刻见效） | WP1 主公府邸外壳 + WP2 三通道音频 + WP3 资源说明 + WP4 立绘预算 | WP1 先落 `player-hub` 壳，WP2 滑杆塞进音画页；WP3/WP4 独立可并行 | 1–2 天 |
| Sprint 2（与美术并行） | WP6 CDK 服务端 + 游客绑定 + 签到 VIP 成长 + 兑换码页 + VIP 成长/等级/权益展示 | 依赖 WP1 的页签壳；DB 迁移、游客绑定与测试占大头 | 1–2 天 |
| Sprint 3（视觉大改 + 硬锁） | WP5a 统一解锁表与服务端硬锁 + WP5 玩法中心图标网格 + 12 枚图标（原版底座 → promptOptimizer MCP 图生图提示词 → 本机 ComfyUI 图生图升级）+ 底部快捷入口替换 | 先跑通 3 枚试点确认现代国风与 40px 可读性；每枚必须有 `manifest.json` 全链路留痕；硬锁需先解决聚贤馆 Lv.1/Lv.10 冲突；可与 Sprint 1/2 并行出图 | 2–3 天（含出图与后处理） |
| Sprint 4（新增补迁） | WP7 P0：`1001` + 六初始流派 + 唯一主动战技 + 免费切换（`armyid + skillid`）+ 服务端权威接口 + 2 个差异流派实战 + 武将总览「流派 / 战技」 | 依赖 shared / server / 战斗引擎改动；原版规则已反查完，可立即排；建议与 Sprint 2/3 并行，若只能串行则排在其后；不与 WP5 争抢同一前端文件 | 1–2 天 |
| Sprint 5（后续） | WP7 P1：1002–1004 星灵科技 70/84/98 解锁 + 12 个战技发放 + 四天赋页 / 190 阶星阶与货币；WP7 P2 进阶模板；VIP 等级礼包 / 每日福利领取、立绘透明底批处理、重面板内部去表格化 | WP7 P1 依赖星灵科技 / `practice` / `divine_soul` 等基础系统与美术资源；其余依赖 WP5 风格确认 + WP6 数据模型 | P1 +2–4 天，其余另排 |

**关键路径**：WP1 是 WP2/WP6 的前端壳；WP6 的游客绑定与签到成长值必须和 CDK 同批交付，否则「先绑定」和「VIP 成长来源」落不了地；WP5 的原版底座已齐、promptOptimizer MCP 图生图链路已实测，先做 3 枚试点（通天降魔 / 神将榜 / 星灵科技）确认 ComfyUI 升级效果即可批量推进；WP7 原版规则已反查完（切换免费无冷却、唯一主动、星灵科技 70/84/98），P0 可立即与 Sprint 2/3 并行，不再等待规则复核。

---

## 4. 总验收门禁

- `pnpm typecheck`、`pnpm test`、`pnpm build` 全部通过；不新增未校验 `any`。
- 截图验收：1280×720、1600×947、1920×1080、Android 横屏各一轮；重点看顶栏、资源弹层、武将舞台、玩法面板。
- 图标验收：7 个玩法入口 + 底部 4 个快捷入口 + 征战主 CTA 全部使用独立图标；每枚都必须是原版底座经 promptOptimizer MCP `image2image-general-optimize` 产出提示词、再经本机 ComfyUI 图生图升级的成品，`art/p9_ui_icons/manifest.json` 可追溯原版 bundle / texture / SHA-256、MCP runId / 模板 / 提示词、ComfyUI promptId / seed / 输出、成品 hash；旧图直接缩放、纯文生图、缺链路记录均不合格；不直接使用参考图 4 另一款游戏的素材。
- 主角切换验收：P0 可加载 `1001` + 六个初始流派与各自 3 个初始技能；同一时间只有 1 个普攻 + 1 个主动战技生效；切换只改 `formId / activeSkillId`，不扣任何货币、无冷却；服务端校验拥有 / 兼容 / 非战斗，未解锁或篡改直调被拒；旧存档回退 1001 + 2189，同 seed 战斗结果确定。P1 按星灵科技 70/84/98 解锁 1002/1003/1004 并验证 12 个战技发放与四天赋页。
- 触控：所有新按钮热区 ≥44px（玩法图标 ≥64px）；无横向滚动；`Esc`/返回键可关弹层；焦点可见。
- 状态覆盖：同步中/加载失败/无资产回退/已领完/过期/重复兑换/限流。
- 仓库卫生：不提交 `raw_assets/`、`*.db`、临时脚本；新增 UI 图标为原创产物并保留源文件；无充值/支付残留。

---

## 5. 已确认决策与实施注意（grill-me 会话弹窗已完成）

| # | 决策项 | 你的选择 |
| --- | --- | --- |
| 1 | 玩法等级门槛 | **硬锁：前端禁用入口，服务端也拦截** |
| 2 | 天机阁 | **仅 DEV / GM 权限可见，生产包隐藏** |
| 3 | 游客兑换 CDK | **禁止，先绑定正式账号** |
| 4 | VIP 首版范围 | **仅成长值 / 等级 / 权益展示**（首版不开放领取） |
| 5 | VIP 成长值来源 | **CDK + 每日签到** |
| 6 | 玩法面板形态 | **右侧宽浮层 + 4 列图标网格** |
| 7 | 资源命名 | **按现有代码：铜钱 / 金币 / 灵气 / 粮草 / 友情点** |
| 8 | 图标出图（2026-12-22 强化） | **原版《将神》图为底座，全部强制走本机 promptOptimizer MCP 图生图提示词优化 → 本机 ComfyUI 图生图二次升级；先 3 枚试点确认现代国风，再补齐 12 枚；每枚留全链路 manifest** |
| 9 | 推进顺序 | **先 Sprint 1（顶栏 / 音频 / 资源说明 / 立绘），再做 CDK+VIP 与玩法图标** |
| 10 | 主角流派 / 英雄形态 / 战技（已反查） | **原版 `CSCustomMainChar_0x152` 只传 `armyid + skillid`，切换免费无冷却；同时仅 1 个主动战技；`create_armys` 3 技能为初始拥有池；1001 初始，1002/1003/1004 由星灵科技 70/84/98 解锁；`GeniusUI` 四页是天赋星阶不是切换按钮。WP7 按此补迁** |

### 实施时我建议特别盯住的 8 个坑

1. **聚贤馆等级冲突**：`MORE_MENU` 写 Lv.1，`feature-unlocks.generated.json` 写 Lv.10；硬锁前必须先统一，建议沿用原版 Lv.10。其他入口的 `unlockLevel` 也全部迁入共享 `GAMEPLAY_UNLOCKS`，不能客户端一套、服务端一套。
2. **游客绑定目前没有接口**：`routes/auth.ts` 只有 guest/register/login；要新增 `/auth/bind` 并换发 token，CDK 判断以数据库 `is_guest` 为准，不能只看旧 JWT claim。
3. **签到归 `social` Lv.12 门槛**：既然签到产出 VIP 成长值，硬锁后 Lv.12 以下没有签到成长值；如果想让新手也能签到，把签到拆成独立入口单独定级，不要留「界面锁了接口没锁」的后门。
4. **VIP 权益展示要诚实**：首版只展示，未实现的权益标「预告」，不要写成已生效；等后续做领取时再加 `vip_claims` 与领取接口。
5. **资源只改图标不改文案**：`gold` 用金币/元宝图标替换 `Gem`，`stamina` 用粮草/麦穗图标替换 `Zap`；说明弹层统一写「金币 / 粮草」。
6. **GM 隐藏入口不等于安全**：`/gm/*` 除 `ENABLE_GM` 外建议增加 GM 账号/角色校验；隐藏 UI 只解决观感，不解决越权。
7. **主角切换不是换贴图、也不是三主动**：`hero_gen_main` 现在固定 `WARRIOR` + 三个技能；WP7 必须同时改 shared 配置、服务端持久化 / 接口、战斗单位注入、武将总览 UI 与旧存档回退。只在前端换模型、让客户端传技能列表、或把 `create_armys` 三技能当成三个同时生效的主动槽，都会造成“看起来换了、打起来不对”或越权。另注意 2002/2004/2006/2008 与 1001–1004 的星域映射，以及 `GeniusUI` 四页是天赋而非切换。
8. **图标管线不能偷工减料**：promptOptimizer 只产出优化提示词，不直接出图；必须把原图放进 `inputImages` 用 `image2image-general-optimize`（不是纯文本模板），再把原图 + 优化提示词送本机 ComfyUI 做图生图。只跑文本优化、只文生图、或把原版低清图直接去底上架都不算完成；AI 图还须人工验收透明底、无残字、主体不变形。

---

## 6. 2026-12-22 审查验收记录（不得把未通过项记作已交付）

- **WP5 图标：未通过，草稿不进入客户端。** 12 枚生成链均已实际经过 promptOptimizer MCP 图生图提示词优化 → 本机 ComfyUI 图生图；但审查者初步复核（AI 辅助视觉检查，非真人验收）发现多枚烘焙伪字、整块不透明底板或像素化，不能作为上线成品。交付清单 `art/p9_ui_icons/manifest.json` 已逐枚标 `review.status="rejected"`、`output.delivered=false`；客户端不引用草稿资源，全部入口使用可读的矢量回退图标。**真实人工验收尚未进行**；必须按上述管线重做并通过逐枚真实人审后，才可重新接入。
- **WP7 P0：未完成验收，只交付诚实的能力边界，不能把结构闭环记成战斗已交付。** 默认仅拥有 `1001 + 2189` 的数据归属；对照原版 `skills` 原始字段后，当前引擎只有 **2 个**主动战技具备完整结算条件：`2005` 长驱直入（纵列、物理、2.5 倍）与 `2006` 横刀断江（横排、物理、2.5 倍）；两者均无额外命中/暴击修正、固定伤害、混合缩放、附加状态或子技能，已用真实 `simulateBattle` 验证范围目标、物伤类型、怒气清零与伤害结算。原默认 `2189` 含 `spell_modify=0.1`，以及 `2001/2004/2012/2189–2193/2027` 等仍含固定伤害、命中/暴击修正、混合法力缩放、护盾、封技或子技能，**全部只保留拥有/归属数据，不进入可装备集合、不自动替换、不向其他形态回退**。对唯一例外 `1001+2189` 尚未迁移的默认选择，`battle-context.ts` 显式保留旧版英雄技能组作为主线兼容桥，避免移除旧绝技导致既有主线战力回归失败；该兼容桥**不是 2189 的原版结算**，UI 明示“原版规则待接入”，任何新切流派/形态必须携带已接入白名单战技，否则禁用或拒绝。`/gm/main-hero-unlock-starters` 只发六个原版创角流派与上述 2 个可用战技；因此「P0 可切六流派并各自实战、新号默认就有可用主动」尚未达标，需按原版逐技能补齐结算与黄金用例后再验收，而不是扩充黑名单假装修好。
- **WP7 规则与数据：** 六初始流派保留为原版创角池（非自造等级），`18` 初始技能 `limitedArmyDomain=0` 为通用归属，星域限定按 2002/2004/2006/2008 校验；但归属兼容与可装备白名单分开，未接入战斗规则前不发放/不回退。42 个技能仅从 `data/tables/extracted/skills.json` 转录名称/描述/基础字段，不编造提取表中不存在的效果。`1002–1004` 只展示星灵科技 70/84/98 门槛，真实 `star_techs`/`require_practice`、12 星域战技、四页天赋延后 P1，不自动发放。切换免费且只改 `formId/activeSkillId`；客户端在待接入时只读展示“规则待接入”，无可用技能时禁用形态按钮。
- **WP5a GM 与并发写入：** GM 仅服务端白名单正式账号可用；非生产也不再默认放行任意登录态或公开固定密钥。未配置显式白名单/密码时失败闭合。玩家读改写不再全局加锁：普通/跨玩家只读不加锁；仅当前玩家的结算、扣费、发奖、GM 写入在事务内先锁自己的玩家行再读改写，避免丢失更新及 A↔B 对手互锁；CDK 最后名额与同请求重放已区分。SQLite 串行写事务已回归；PostgreSQL 独立测试库不可用，行级并发与死锁场景仍待实测，本记录不冒充已在 PG 验证。
- **其余 WP1–WP4 / WP6 / WP5a：** 以最终测试与截图/构建门禁为准；本记录不替代逐项验收，也不授权 git commit/push。
