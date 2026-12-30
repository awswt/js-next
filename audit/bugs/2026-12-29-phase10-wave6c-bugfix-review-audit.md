# Phase 10 / Wave 6C 独立代码审查审计报告（bugfix-review-loop · 只读落地报告）

- **审计日期**：2026-12-29
- **开发阶段 / 轮次**：Phase 10 / Wave 6C（公会城市扩展：巡查槽位、特训符与黑市、主城驱怪与好友助战、军团任务配置化、军团 Boss、许愿树、军团抽奖、明月/赵云专属任务线、quest `condition_type` 收口）
- **审计模式**：只读独立审查（用户指定 `bugfix-review-loop` Skill，明确「只给落地报告，不修改代码」）。覆盖 **正确性 / 简化 / 设计适配性与需求边界** 三视角；不修改任何业务代码、不提交 Git；仅在本仓 `audit/bugs/` 新增本报告。
- **目标范围**：`E:\google\workspace\js\worktrees\wave-6c`（分支 `feat/wave-6c-guild-city`，HEAD = `adccaf6f220403c7b636fc6a8ddfb1d7abd9c544`）相对 `main`（`a1b9e2c12e6ad5ef4f2faff952944a330ba39bcc`，merge-base 同 `a1b9e2c`）的全部改动，共 **71 个文件**。下文代码路径除特别说明外均相对于该 worktree 根目录。
- **权威基线**：`docs/AGENTS.md`（含 §3.1、§5.6 串行门禁、§5.7 测试反锚定）、`docs/plans/WAVE-6C-TASK-LIST.md`（含附录 A）、`docs/plans/WAVE-6-PRODUCT-DECISIONS.md`（D3/D4/D5 拍板）、`docs/plans/WAVE-6-SCHEMA-CONTRACT.md`（冻结契约）、原版 `E:\google\workspace\js\js-origin`（`extracted/tables/device/*.json`、`source/Assembly-CSharp/`、`source/pbdata/game/net/data/`）。
- **问题严重度统计**：**P0 = 2，P1 = 6，P2 = 10**（共 **18** 项）
- **最终结论**：**BLOCKED**（推翻分支内 `audit/bugs/2026-12-29-phase10-wave6c-review-audit.md:36` 自称的 **`PASS`**）

---

## 一、执行摘要

分支自带的审查报告（`audit/bugs/2026-12-29-phase10-wave6c-review-audit.md`）声称 `P0 = 0`、文末给出 **`PASS`**，且其实测门禁数字中服务端 Vitest（`72 passed / 1 skipped，482 passed / 4 skipped`）与本次独立复测完全一致；本次实测三包 `typecheck` 也全部通过。然而：

1. **测试全绿掩盖了多个真实玩家主路径不可达/不可完成的缺陷**。用真实原版表、原版 C# 逻辑与真实账本流核对后，本次发现 **2 个 P0**：
   - **主城驱怪（T6C-3）**：5 个怪物直接拿原版大场景 Unity 坐标（距岛心 **38～118**）落在半径 **11.5** 的三渲二浮岛之外的云海虚空，初始与常规主城视角下 **5/5 模型与气泡全部在屏幕外（0 可见）**；而打开驱怪面板的 `monsterPanelOpen` 只能由模型/气泡点击触发，**没有 HUD、面板或 `ModalHost` 任何兜底入口**，任务单要求的好友界面「助战」入口也未实现。正常玩家进主城既看不到驱怪提示，也找不到打开驱怪/助战面板的途径。
   - **高级招募任务线（T6C-8）**：赵云线最后一步（原表 `id=18`）要求扣减一个**全仓生产代码从不充值的钱包键 `premium_quest_progress`**，且原表该行**没有 `gold_cost`**（元宝档也拒绝），形成免费与付费双路死锁，紫将奖励永久不可领；测试通过直接往 DB 钱包表 `repos.wp7.currencies.add` 塞入 14/138 点该货币伪造通关。
2. **存在可影响充值/运营活动经济的跨系统漏洞（P1-1）**：6C 往 P97 消费账本 `player_consume_ledger` 写入**非元宝金额**（`practice` 战魂每次最高 10,000、`copper` 铜钱 100～800），而消费返利活动的统计函数 `consumeStatsInTx` 和钱包汇总 `buildWallet` **不按 `spendKind` 过滤直接求和**，服务端领取校验 `claimConsumeRank` 据此放行——活动开启期间可用可刷取的战魂/铜钱**不花 1 元宝刷满全部 6 档“元宝消费”返利**。
3. **奖励/埋点/契约边界存在多处实质错误（其余 P1/P2）**：`premium_purple_gens` 紫将奖励相对原版 `CSPremiumGen_0x338` 在解锁条件、逐档粒度与账号级领取次数上全部偏离且双份翻倍；T6C-8 违反任务单“若已实现则改为对齐缺口而非新建”条件，平行重复实现同一 `premium_quests` 9 行使同一行奖励最多重复领 3 次；未购玩家每日巡查被从顺序不限次缩减为每日 1 次；唯一新增的捐献埋点让“同盟捐 100～300 元宝”直接完成“师门/国家捐献 1 个珠宝”并被测试反向锚定；T6C-9 靠把 `main` 已工作的类型塞进返回 0 的常量数组宣称“未覆盖 23→0”，并把真实可达的 `39`（历练换特训符）错标为不可达。

> **自检纪律说明**：本报告在审查过程中主动排除并已撤回多处误报候选（包括 ZigZag 解码、原表 `slot=2/4/6/8`、预建表 `player_friend_monster_assists`、`main` 已有 `recordQuestEvent` 埋点、WP21 多行 `trySpend`、抽奖容忍带“0 命中也过”等），详见第八节「已排除的误报」。对 type 5 与 type 66 的不可达标注经核对予以认可，不列入问题。

---

## 二、问题总览速查表

| 编号 | 级别 | 任务项 | 主要位置 | 核心问题（一句话） |
| --- | --- | --- | --- | --- |
| P0-1 | P0 | T6C-3 | `CapitalMonstersLayer.tsx:161,197-198`、`CapitalScene.tsx:115,142,190,200,203` | 怪物用原版大场景坐标漂在岛外 38～118m 虚空，初始/常规视角 0/5 可见；`monsterPanelOpen` 无菜单兜底入口、好友界面助战入口未做，真实 UI 不可达 |
| P0-2 | P0 | T6C-8 | `wave6c-premium-quests.ts:115-131,370-383,510-512` | 赵云线末步（原表 `id=18`）扣永不产出的 `premium_quest_progress` 钱包且缺 `gold_cost`，双路死锁不可完成；测试 DB 直充掩盖 |
| P1-1 | P1 | T6C-1/2 跨系统 | `wp12-content.ts:2239,2338,2411`、`p97-monetization-events.ts:768,2506` | 非元宝金额写入 `player_consume_ledger.amount` 且消费返利统计不按 `spendKind` 过滤，战魂/铜钱可刷满 6 档元宝消费返利门槛 |
| P1-2 | P1 | T6C-8 | `wave6c-premium-quests.ts:427-453,541-570` | `premium_purple_gens` 紫将奖励相对原版 `CSPremiumGen_0x338` 条件、逐档粒度与账号领取轮次全错；两条线各领一次全包翻倍；符石一次插 2000 实例行 |
| P1-3 | P1 | T6C-8 | `wave6c-premium-quests.ts`（平行体系）、`hero-systems.ts:2540` | 违反任务单「已实现则对齐缺口而非新建」，平行重复实现 `premium_quests` 9 行，重叠行奖励最多重复领 3 次，附录缺口描述不实 |
| P1-4 | P1 | T6C-1 | `wp12-content.ts:1619-1635`、`wave6c-patrol.json` `patrol` | 未购槽位玩家每日派发被强制压为 1 次/日，违反任务单「未购时保持现有默认槽位行为，兼容旧存档」与需求边界 |
| P1-5 | P1 | T6C-9 | `wp13-guild-nation.ts:1379-1391`、`wave6c-quest-conditions.test.ts:247-281` | 同盟捐元宝按数量推进珠宝 `cost_gem`（目标 1）并同时推进师门/国家两类任务；测试断言「捐 300 元宝使 2004/3004 COMPLETE」反锚定错误 |
| P1-6 | P1 | T6C-9 | `quests.ts:374-444`、`wave6c-condition-map.md:8,40` | “未覆盖 23→0”靠把 `main` 已工作类型塞进返回 0 的常量数组；真实可达 type 39（含 2006 历练换特训符）被假证据错标不可达导致永久 0 进度 |
| P2-1 | P2 | T6C-5 / T6C-8 | `wave6c-guild-boss.ts:494`、`wave6c-premium-quests.ts:181` | 违反冻结契约：`date_key` 写成 epoch 天数序号 `"20453"`，而非契约规定的 UTC `YYYY-MM-DD` |
| P2-2 | P2 | T6C-2 | `wp12-content.ts:2300-2355`、`routes/heroes-growth.ts:255-265` | 特训符门禁在 `lockPlayer` 前读写库存绝对值，幂等键用旧计数 `used` 且吞掉冲突返回 → PG 并发丢扣费/超免费次数/漏账本 |
| P2-3 | P2 | T6C-4 | `wave6c-guild.schema.ts:36`、`wp13-guild-nation.ts:778,1505` | `guild-tasks` 丢契约字段 `resetPeriod`；`guild_boss_hits` 累计值配每日轮换 `claimKey`，追加表行后每天零操作自动可领 |
| P2-4 | P2 | T6C-2 | `wave6c-patrol.json` `trainingTalisman`、`items.json:1107` | `practiceReward` 是无发放无 UI 消费的死配置；改走独立兑换后 `sourceQuestId:2006` 与道具描述仍谎称任务 2006 可产出特训符 |
| P2-5 | P2 | T6C-2 | `wp7-shops.ts:1039-1053,1333` | 黑市 `refreshHours` 只拼展示用 `expiresAt` 而从不参与过期判断，配 <24 小时时还会算出早于当前时间的假过期时间 |
| P2-6 | P2 | T6C-8 | `PremiumQuestPanel.tsx:62-74`、`wave6c-premium-quests.json` `quest_lines` | UI 直接显示「条件类型 #255 / 奖励 #18」枚举黑话且文案与扣费动作不符；`明月` 配模板 44（罗宣）、`赵云` 配 138（俞步）自相矛盾 |
| P2-7 | P2 | T6C-2 | `heroes-growth.ts:240`、`wp12-content.ts` `GET /wp12/training/state`、`Wp9HubPanel.tsx:367-373` | 练功房扣符全等级生效，提示接口却要求 `city-patrol`（Lv5 解锁）且前端静默吞错，Lv1～4 玩家被扣符却无提示 |
| P2-8 | P2 | T6C-7 | `wave6c-guild-lottery.test.ts:334-356` | 大样本权重分布测试容忍带误用 `N*0.02=620`，`ratio=10` 行权重减半（改为 `ratio=5`）仍能通过 |
| P2-9 | P2 | 多项 | `wave6c-capital-monsters-ui.test.tsx:580-604`、`wave6c-quest-conditions.test.ts:86,91,126` | 精确 JSX 源码字符串 `toContain` 断言代替行为验收；`// ref:` 指向不存在路径、被测函数输出或分支自写文档 |
| P2-10 | P2 | T6C-3 | `wave6c-capital-monsters.ts:852-855`、`wave6c-capital-monsters.json` `friendAssist` | 把原版“协助超 5 次仍可协助击杀、仅不发奖励（文案 20186）”错改成抛 `CONFLICT` 拒绝开打，报错文案与行为自相矛盾 |

严重度口径：P0 = 核心验收功能在真实玩家主路径下不可达/无法完成；P1 = 实质经济/奖励/扣费错误、跨系统账本污染或状态翻倍、无依据缩减既有玩法、违反任务单明确边界或主线验收；P2 = 契约格式/字段偏差、并发竞态、死配置与误导文案、UI 可读性/映射错误及测试与 `// ref:` 门禁反模式。

---

## 三、详细发现（P0 / P1 / P2）

### 【P0-1】T6C-3：主城怪物坐标系错配漂在浮岛外云海，初始与常规视角 0/5 可见且面板无兜底入口，主城驱怪 UI 实质不可达；好友界面「助战」入口缺失

**位置**
- `apps/client/src/scenes/capital/CapitalMonstersLayer.tsx:161`：`registerBubbleAnchor(bubbleId, [monster.position.x, GROUND_Y + bubbleY, monster.position.z])`
- 同文件 `:197-198`：`<group position={[monster.position.x, GROUND_Y, monster.position.z]} rotation={[0, monster.rotation.y, 0]}>`
- `apps/server/src/services/wave6c-capital-monsters.ts:148-156, 193-194, 439-440`：`parseVec3` 原样解析原表字符串并原样下发给客户端 `position`/`rotation`
- `apps/client/src/scenes/capital/CapitalScene.tsx:115`（`const [monsterPanelOpen, setMonsterPanelOpen] = useState(false)`）、`:142`（`openMonsterPanel = useCallback(() => setMonsterPanelOpen(true), [])`）、`:190`（`<CapitalMonstersLayer ... onSelect={openMonsterPanel} />`）、`:200`（`<CapitalMonsterBubbles ... onSelect={openMonsterPanel} />`）、`:203`（`{monsterPanelOpen ? (... <CapitalMonstersPanel .../> ...) : null}`）
- `apps/client/src/scenes/capital/world-bubbles.tsx:87-97`：`BubbleProjector` 计算 `inView`，`if (!inView) { element.style.visibility = 'hidden'; return; }`
- `apps/client/src/scenes/capital/layout.ts:4, 7, 14-26`：`GROUND_Y = 0.5`；`ISLAND_RADIUS = 11.5`（注释：轮廓在 10.1～11.85 之间起伏）；`CAMERA_FOV = 46`、`CAMERA_NEAR = 0.1`、`CAMERA_FAR = 220`、`CAMERA_LOOK_Y = 2.45`、`CAMERA_MIN_DISTANCE = 11.5`、`CAMERA_MAX_DISTANCE = 34`、`CAMERA_INITIAL_DISTANCE = 22.8`、`CAMERA_INITIAL_ELEVATION = 0.24`、`CAMERA_FOCUS_BOX = 6.5`、`CAMERA_FOCUS_RADIUS = 7.2`
- `apps/client/src/scenes/capital/CameraRig.tsx:167-173`（焦点平移被限制在盒 ±6.5 与半径 7.2 内）、`:318-326`（`camera.position.set(focusX + sinAz*cosEl*dist, CAMERA_LOOK_Y + sinEl*dist, focusZ + cosAz*cosEl*dist)` 且 `camera.lookAt(rig.focusX, CAMERA_LOOK_Y, rig.focusZ)`）
- `data/tables/seed/wave6c-capital-monsters.json` `building_monsters`（5 行，与原版原表一致）：id 为 `1, 2, 3, 5, 6`

**原版与契约依据**
- 原表 `building_monsters.json` 的 `position` 是**原版 Unity 主城大场景的三维坐标**（5 行分别为 `88.87188,59.46643,65.79469`、`60.06602,56.42745,99.99427`、`3.092458,51.92921,90.49274`、`37.55698,65.92605,5.699905`、`79.14984,59.46643,87.64999`），`rotation` 为角度制欧拉角（`0,31.00021,0` 等）。
- 而 js-next 的 `CapitalScene` 是按 `layout.ts` 重新设计的三渲二主岛场景（可行走岛面半径约 11，相机焦点只允许在主岛中心半径 7.2 内平移、镜头看向焦点）。任务单 T6C-3 第 5 条要求：**「前端在 `CapitalPanel`（或对应主城面板）显示怪物模型/位置与『驱怪』按钮，接入 3D 战报回放；好友界面加「助战」入口」**。

**根因与可复现证据**
1. **未做原版场景坐标到本仓浮岛坐标系的映射/归一**，直接把原表 `x/z` 当本仓 Three.js 世界坐标，且把 `y` 强制改成 `GROUND_Y = 0.5`（原表 `y` 分量 51.93～65.93 被丢弃）：
   - 5 个点距主岛中心 `(0,0)` 的水平距离（含高度锚点不变）实测为 **110.58、116.65、90.55、37.99、118.10**，是岛半径 11.5 的 **3.3～10.3 倍**——5 只灵兽模型与地面光环**全部漂在岛外 38～118 米的云海虚空上**，不在任何建筑或地面上。
   - `monster.rotation.y` 为原表角度值 `31.00 / 38.00 / 48.00 / 46.00 / 31.00`（度），被直接赋给 Three.js `rotation` 分量（**弧度制**）：`31 rad ≈ 1776° ≈ 4.93 圈`，朝向完全错乱。
2. **初始与常规主城视角 0/5 可见（用本仓 `three` 实测，非估算）**：按 `CameraRig` 初始参数（焦点 `(0,2.45,0)`、`el=0.24`、`dist=22.8`、方位角 0 → 相机 `(0.00, 7.87, 22.15)`）构造 `PerspectiveCamera(46, aspect, 0.1, 220)` 并投影气泡锚点，16:9、4:3、9:16 三种画幅下 **5 个锚点 `inView` 全部为 false（0/5 可见，3D 模型同样位于屏幕外）**。`BubbleProjector` 对所有未入视锥气泡保持 `visibility: hidden`，因此玩家进入主城看不到任何气泡和怪物模型。
   - **如实边界（不夸大）**：在 `CameraRig` 允许参数域内做网格枚举，如果把焦点硬拖到 6.5 盒边缘、距离拉到 34、压到 0.14 低仰角并转向对应岛外方向，可以让部分甚至全部远景点进入视锥——但前提是玩家**先知道要把镜头拉到岛外 100 米虚空去找**；正常巡视主城和初始镜头下完全不可见。
3. **面板无任何菜单/按钮/ModalHost 兜底入口**：全仓非测试代码检索 `setMonsterPanelOpen` / `CapitalMonstersPanel` / `monsterPanelOpen`——`monsterPanelOpen` 只能被 `openMonsterPanel` 设为 `true`，而 `openMonsterPanel` 仅作为 `onSelect` 传给上述不可见的 3D 模型与气泡层；`ModalHost`（仅在本次 diff 中注册了 `premium-quests`）与 HUD、主城各面板均无驱怪面板入口。
4. **好友界面「助战」入口未实现**：`git diff --name-only main...HEAD` 不包含任何好友面板文件；好友协助 UI 只内嵌在 `CapitalMonstersPanel` 内部，而该面板本身打不开，任务单第 5 条要求的「好友界面加『助战』入口」完全缺失。
5. **测试为何没拦住**：`apps/client/src/__tests__/wave6c-capital-monsters-ui.test.tsx:599-604` 用 `readFileSync` 读源码并做精确字符串断言（`expect(sceneSource).toContain('<CapitalMonstersLayer monsters={monsters} onSelect={openMonsterPanel} />')`），只证明 JSX 写了这两行；`CapitalMonstersPanel` 测试则注入 `initialState` 单独渲染面板——从未验证“从 `CapitalScene` 正常视角能发现并点击怪物打开面板”这条真实链路。

**影响**
T6C-3 的「主城显示怪物模型/位置与驱怪按钮、好友界面助战入口」核心交付在真实 UI 中不可用：模型漂在岛外云海、初始与常规视角不可见、无备用入口打开面板，面板内的战斗/清剿/好友助战/3D 战报回放入口对普通玩家形同虚设。

**最小修复建议**
- 在 `wave6c-capital-monsters.json` 增加经主城布局校验的**本仓浮岛锚点坐标映射**（5 个刷新点映射到 `ISLAND_RADIUS` 内、与 `BUILDING_LAYOUT` 建筑不重叠的合理地面坐标，或按 `idarea`/主城区域规则投影并 clamp 到岛面留白区），服务端下发映射后的坐标而非原表大场景坐标（或在种子中同时保留原表字段与映射字段并明示）；`rotation.y` 按 `deg * Math.PI / 180` 转弧度。
- 在 `ModalHost` 注册 `capital-monsters` 弹窗并增加主城 HUD/面板直达按钮；在对应好友面板补上任务单要求的「助战」入口（可直接打开该好友的怪物/协助视图）。

**验证方式**
- 行为测试挂载 `CapitalScene`（或同等场景集成环境）断言：初始相机下至少各存活怪物锚点投影 `inView === true`（或界面存在可见且可点击的直达「驱怪」入口按钮），点击后实际出现 `capital-monsters-overlay` / 对应 Modal，而不是 `toContain` 源码字符串。
- 补好友界面存在「助战」入口且点击后进入对应好友怪物视图的端到端组件测试，正反成双验证关闭/非好友边界。

---

### 【P0-2】T6C-8：赵云线末步（原表 `id=18`）双路死锁永远无法完成、紫将奖励永久不可领；测试直接往 DB 钱包注入生产零产出的货币掩盖

**位置**
- `apps/server/src/services/wave6c-premium-quests.ts:115-131`（`resolveLineDefs`）
- 同文件 `:370-383`（`deductRequirement` 中 255/254/undefined 处理）、`:374`（255 `trySpend PREMIUM_POINTS_KEY`）、`:380`（254/undefined `trySpend PREMIUM_PROGRESS_KEY`）
- 同文件 `:478`（`advance` 调 `deductRequirement`）、`:510-512`（`gold` 检查 `goldCost <= 0` 抛错）、`:555`（`claim` 要求 `state.step >= def.steps.length`）
- `data/tables/seed/wave6c-premium-quests.json` `premium_quests`（与原版 `premium_quests.json` 9 行逐字段完全一致）
- `packages/shared/src/formulas/wp12-content.ts:233-234`（`254: PROGRESS('premium_quest_progress', '精彩活动任务进度')`、`255: CURRENCY('premium_quest_points', '精彩活动积分')`）与 `packages/shared/src/formulas/wp7-economy.ts:158-160`（`if (spec.type === 'PROGRESS') return UNSUPPORTED('只读活动任务进度，不可作为商店交易项');`）
- `apps/server/src/services/hero-systems.ts:1488-1492`（`PREMIUM_PROGRESS_QUEST_ID = 100_999`）、`:2511-2537`（`incrementPremiumActivity` 往 `repos.wp9.quests` 第 100999 行累加 `progress` 并给钱包 `premium_quest_points` `+10`）、`:2576-2580`（WP21 读 `globalProgress` 行进度）
- 测试：`apps/server/src/__tests__/wave6c-premium-quests.test.ts:94-101`（`grantCurrency` 辅助函数在 `app.context.db.withTransaction` 内直接调 `repos.wp7.currencies.add` 写钱包表）、`:230, 241, 362, 374, 403`（具体 DB 直充调用行），`:295`（赵云线用例标题声称「末步需常规推进，完成后可领紫将」）

**根因与确定性推导**
1. 线路切行结果（`start = quest_startid`，`end = start + quest_maxstep * 2`，按原表 `id` 过滤）：
   - `mingyue`（`start=2, maxstep=6`）→ 步骤行 `id = [2, 4, 6, 8, 10, 12]`（6 步）。
   - `zhaoyun`（`start=8, maxstep=10`）→ `end = 28`，原表最大 `id` 为 18，实际步骤行 `id = [8, 10, 12, 14, 16, 18]`（6 步，达不到表外不存在的更多行）。
2. 原表 `id=18` 行原文（原版与种子均无 `gold_cost`）：
   `{"id": 18, "need_treasure": 254, "need_amount": 14, "award_treasure": 36, "award_param": 62, "award_amount": 2}`
   - 原表 `id=16` 行：`{"id": 16, "need_treasure": 255, "need_amount": 140, "award_param": 468, "award_amount": 2}`——同样**没有 `gold_cost`**。
   - 原表 `id=10` 行：`need_treasure` 缺省、`need_amount: 138`、`gold_cost: 1000`。
3. `advance` 末步路径（`id=18`）：`need_treasure = 254` 进入 `deductRequirement` 的 `needTreasure === 254 || needTreasure === undefined` 分支，执行：
   `repos.wp7.currencies.trySpend(playerId, 'premium_quest_progress', 14, now)`。
   - **全仓生产代码检索** `'premium_quest_progress'` / `PREMIUM_PROGRESS_KEY`（覆盖 `apps/server/src` 与 `packages/shared/src`，排除 `__tests__`）：除了共享常量定义、6C 自己的 `:34` 常量与 `:380` 这次 `trySpend`、以及 `hero-systems.ts:1891` 的展示文案字符串外，**没有任何一处给这个钱包键加钱/入账**（唯一生产入账只有 `currencies.add` 写 `PREMIUM_POINTS_KEY`）。
   - 而 WP21 真正的活动进度存在 **`repos.wp9.quests` 进度表 `questId = 100999` 行**（战斗推进每次 `+10`，`globalProgress`），且 `254` 在共享 treasure 规格中本就是 **`PROGRESS` 只读进度类型**（`toWp7TreasureSpec` 明言“不可作为交易项”）。把它当可消费钱包键去 `trySpend` 导致余额恒为 0 → `trySpend` 必返回 false → **永远抛 `INSUFFICIENT_RESOURCES`（`高级招募活动进度不足`）**。
4. `gold`（付费档）末步路径（`id=18`）：`row.gold_cost` 缺省 → `goldCost = 0` → `:511` `if (goldCost <= 0) throw appError('PREREQUISITE_NOT_MET', '该步骤不支持元宝支付')`。
5. **结论**：赵云线第 6 步 `state.step` 永远不可能从 5 变成 6 → `completed` 永远为 `false` → `POST /premium-quests/zhaoyun/claim` 在 `:555` 永远抛 `PREREQUISITE_NOT_MET('任务线尚未完成，无法领取紫将奖励')`。
   - 连带：赵云线第 5 步（`id=16`，需扣 140 `premium_quest_points` 且**无 `gold_cost`**）没有任何付费兜底，只能靠反复刷 WP21 活动战斗攒积分再被本线扣走（而明月线第 4 步也要扣 140 同一积分池，见 P1-3）。
   - 明月线第 5 步（`id=10`，`need_amount: 138` 缺省 `need_treasure`）同样 `trySpend('premium_quest_progress', 138)` 永远失败——虽然可用 `gold` 付 1000 元宝跳过，但意味着“累计活动进度 138”这一玩法在 6C 里**完全无法靠正常游戏进度推进，只能花元宝强买**。
6. **测试反锚定掩盖**：测试在 `:374` 于末步 `advance` 之前执行 `await grantCurrency(h.app, h.playerId, 'premium_quest_progress', 14)`（直接 DB 事务内 `repos.wp7.currencies.add` 给钱包写 14 点），在 `:241` 给明月线注入 138 点——正是靠这个**真实玩家永远拿不到的 DB 注资**让 `advance` 返回 200，再用 `:295` 的标题与 `claim 200` 宣称“赵云线可完成并领紫将”。这直接违反 `docs/AGENTS.md` §5.7「测试必须走真实可达路径，不得绕过前端/玩法门禁验收，禁止以被测实现自证」。
   - 该结果违反任务单 T6C-8 明确验收标准：**「两条任务线可完整推进到 `quest_maxstep`」**。

**影响**
赵云专属任务线在所有真实玩家存档下都无法通关，紫将奖励对赵云线 100% 不可领；明月线“累计活动进度”步骤也只能靠 DB 注入（测试）或花 1000 元宝硬买（线上）通过。属于核心验收不通过。

**最小修复建议**
- 对齐 `254` / 缺省进度的语义与数据源：读取 WP21 既有的 `repos.wp9.quests` `questId = 100999` 累计进度与 `need_amount` 比对（只读进度，不在 `advance` 时 `trySpend` 该进度），或明确绑定真实的活动累计事件源；`premium_quest_progress` 不再作为 `wp7` 钱包货币使用（`wp7-economy.ts` 已定义它是 `PROGRESS` 不可交易项）。
- 统一 `need_treasure` 为 `255`（积分）在各线的门槛/扣减规则并与 WP21 协调（避免两线重复抽取同一积分钱包，见 P1-3）；UI 对无 `gold_cost` 的步骤明确隐藏/禁用元宝付费按钮，并保证常规推进路径真实可达。
- 删除测试中针对 `premium_quest_progress` 钱包键的 `grantCurrency` DB 直充（改用真实触发该进度累加的玩法接口或契约评审确认的钱包来源构造前置状态）。

**验证方式**
- 在全新普通玩家账号（仅通过真实公开玩法接口推进活动进度，不调用 `currencies.add`、不直接 SQL 写钱包）上，分别完整推进 `mingyue` 与 `zhaoyun` 两条线至 `completed === true`，并成功调用 `POST /premium-quests/:line/claim` 返回 200，验证紫将奖励入账与二次领取拒绝（正向可达 + 负向幂等成双）。
- 对 `id=16/18` 验证：不满足条件时 `advance` 返回正确业务错误，满足真实进度后 `advance` 必成功且不扣不应扣的钱包余额。

---

### 【P1-1】T6C-1/2 跨系统经济漏洞：非元宝金额写入 `player_consume_ledger` 污染消费返利活动，战魂/铜钱可刷满 6 档“元宝消费”门槛并领奖

**位置**
- 6C 新增的三处直接写 `recordPlayerConsumeInTx`（`apps/server/src/services/wp12-content.ts`）：
  1. `:2239`（`buyWp12PatrolSlot`）：`amount = tier.cost`（100/200/400/800），`spendKind = currency`（默认 `wave6c-patrol.json` 为 `'copper'`）——**把铜钱花费写进消费账本**；
  2. `:2338-2348`（`consumeTrainingTalismanGate`）：`amount = talismanNeeded`（道具张数），`spendKind = 'item'`；
  3. `:2411`（`exchangeWp12TrainingTalisman`）：`amount = costPaid`（`costAmount * quantity = 1000 × quantity`，`quantity ∈ [1, maxPerCall=10]`，单次可达 **10,000**），`spendKind = 'practice'`——**把战魂/历练消耗写进消费账本**，且该兑换接口除单次 `maxPerCall` 外**无每日次数上限**。
- 账本读取与统计（`apps/server/src/services/p97-monetization-events.ts`）：
  - `buildWallet`（`:454-490`）：查询该玩家 `playerConsumeLedger` **全部行**，直接 `sum(row.amount)` 得到 `consumeUnits` / `periodConsumeUnits` / `dayConsumeUnits`，展示文案为「本期还差 X 元宝消费」（`:1068`）；
  - `consumeStatsInTx`（`:768` 起）：查询期内 `playerConsumeLedger` 行时 `.where(and(eq(playerId), gte(createdAt), lt(createdAt)))`，**没有任何 `spendKind` 过滤**，直接 `sum(row.amount)`；
  - `claimConsumeRank`（`:2488-2531`）：`:2506` 调 `consumeStatsInTx`，`:2507` `if (consumed.amount < rank.require_consume)` 抛错拦截，通过则 `insertClaimAndApply` 发放 `consume_activity_bonuss` 档位奖励（`:2552`、`:2606` 另有同类消费门槛消费方）。
- 既有规范写入对照：`apps/server/src/db/repositories.ts:891-908` `p97Consume.recordGold` 固定以 `spendKind = 'gold'` 写账本；`chargeRewards`（`phase5.ts:108-121`）只在 `GOLD` 消费 > 0 时调 `recordGold`；`main` 上 `p10-player-mall.ts:460,561,841`、`p97-limited-shops.ts:420`、`p97-monetization-events.ts:2683,2876,2961,3033` 等真实消费写入也全部使用 `'gold'`（注：`main` 上 `wp11-pve.ts:1872` 已有一处历史遗留 `'item'` 数量写入，本报告不把它归为 6C 引入，但 6C 新增的是量级大 3 个数量级且可无限循环刷取的 `practice` 1000/次与 `copper` 写入，性质与规模均显著放大）。
- 档位真源：`data/tables/seed/p97-monetization-events.json` `consume_activity_bonuss` 6 行：`require_consume` 分别为 **200 / 500 / 1000 / 2500 / 5000 / 8000**（`recharge_bonus` 50 / 100 / 150 / 200 / 250 / 300）。

**根因**
6C 作者把 `player_consume_ledger` 当成了通用的“任意资源消耗记账表”（按 `spendKind` 区分币种就以为安全），但下游消费活动统计 SQL 根本没按 `spendKind` 过滤，而是把整张表的 `amount` 当作统一的“元宝消费额”求和。不同量纲（1 张道具、1 点战魂、1 铜钱）与元宝混加在同一张表的同一列里。

**影响（可直接计算的攻击路径）**
- 前提仅为运营活动 `consume_activity` 处于开启窗口（`claimConsumeRank` `:2494` 检查窗口开关）：
  - 玩家通过正常玩法或既有铜钱兑换积累 `practice`（战魂），调用 `POST /api/v1/wp12/training/talisman/exchange` 传 `{ quantity: 10 }` → 扣 10,000 `practice` 换 10 张特训符，同时往 `player_consume_ledger` 写入 **`amount = 10000`（`spendKind='practice'`）** → **一笔即超过全部 6 档 `require_consume`（最大 8000）**，随后依次调用消费返利领取接口即可通过 `consumed.amount >= rank.require_consume` 服务端校验领走各档返利——**全程消耗 0 元宝**！
  - 或者仅花铜钱按顺序购买 4 档巡查槽（`100 + 200 + 400 + 800 = 1500` 铜钱），向账本写入合计 **1,500 `amount`** → 直接越过第 1～3 档门槛（200/500/1000）的“元宝消费”要求——同样 **0 元宝**！
  - 附带使玩家钱包页/活动页显示的「本期消费 X 元宝」虚高（`buildWallet` 同样未过滤），破坏消费活动前端进度真实性。

**最小修复建议**
- **立即止血**：`consumeTrainingTalismanGate`（道具消耗）与 `exchangeWp12TrainingTalisman`（`practice` 消耗）、`buyWp12PatrolSlot`（`copper` 消耗）**不得往 `player_consume_ledger` 写非元宝金额**——非金币类资源消耗移除 `recordPlayerConsumeInTx` 调用；若确需审计道具/战魂流水，应落到对应的道具流水/资源流水或带独立币种的审计表，而不是消费返利账本。
- **纵深防御（建议同步加固）**：`consumeStatsInTx` 与 `buildWallet` 在汇总 `playerConsumeLedger.amount` 时显式加 `eq(playerConsumeLedger.spendKind, 'gold')` 过滤（一并修正历史 `wp11-pve` 写入造成的既有噪音，但修改范围需在 PR 说明中注明）；消费账本只承载 `spendKind='gold'` 金额。

**验证方式**
- 正反成双测试：在活动开启窗口下，玩家先用真实接口兑换 `quantity=10` 特训符（扣 10,000 `practice`）并用铜钱买巡查槽，然后请求消费返利第 1 档领取端点——断言返回 `PREREQUISITE_NOT_MET` 且 `periodConsumeUnits` 未增加；再用真实元宝消费接口消费足额 `gold`，断言对应档位可领取且不可重复领取。
- 全仓搜索 `recordPlayerConsumeInTx(` 的调用方审计测试或静态检查，禁止新增 `spendKind !== 'gold'` 的写入。

---

### 【P1-2】T6C-8：`premium_purple_gens` 紫将奖励相对原版 `CSPremiumGen_0x338` 解锁条件、逐档粒度、账号级次数全错且双线翻倍；符石一次插入 2000 个实例行

**位置**
- `apps/server/src/services/wave6c-premium-quests.ts:427-453`（`grantPurpleGens`）、`:541-570`（`claimPremiumPurple`）、`:228-230`（`purpleClaimed = state.claimedAt > 0` 按线路判定）
- 测试 `apps/server/src/__tests__/wave6c-premium-quests.test.ts:267-280`（一次性断言三类全发）

**原版权威依据（C# 原文，无索引歧义）**
`E:\google\workspace\js\js-origin\source\Assembly-CSharp\PremiumUI.cs`：
1. **领取协议与解锁条件**：`cs_premium_gen()`（L4387-4405）遍历 `Global.character_.form_generals_.Values`，统计 `value.template.color >= 4 && value.idgeneral_template != 0` 的数量 `num`（拥有的紫品阶及以上武将数量），仅当 **`num > Global.character_.purple_gen_award`** 时发送 `CSPremiumGen_0x338`（`RootUI.m_client.Send(824, pkt, sc_premium_gen)`）；否则弹提示文案。即：**这是按“拥有紫色品质以上武将的数量”逐级解锁的里程碑奖励**，与任务线是否通关无关。
2. **逐档发放粒度与账号级计数**：`sc_premium_gen`（L4415-4435）`Operate.OK` 时：
   - 只构造**单个** `_Treasure`（`treasure.make((byte)sCPremiumGen_0x.type, 0, (int)sCPremiumGen_0x.amount)`）加入列表弹奖励，然后 **`Global.character_.purple_gen_award++`**（一次只发当前这一档并推进 1 格）；
   - UI 侧（L4323-4348）`if (Global.character_.purple_gen_award < 3)` 展示第 `purple_gen_award + 1` 档（按 `num` 1/2/3 取 `premium_purple_gen` 对应行）；`else if (Global.character_.purple_gen_award == 3)` **领取按钮永久禁用**。
   - 因此 `premium_purple_gens` 三行（`num=1 {type:18, amount:20}`、`num=2 {type:20, amount:200}`、`num=3 {type:60, amount:2000}`）是**账号级里程碑 `purple_gen_award = 0→1→2→3` 的三档依次奖励，总共只能拿一轮**。
3. js-next 非测试代码中检索 `purple_gen_award` / `CSPremiumGen` 均不存在既有实现——T6C-8 是该协议/表的唯一实现方，任务单 T6C-8 第 4 条将其指定为 `:claim` 来源，验收要求与原版语义一致。

**6C 实现偏差（四点）**
1. **解锁条件错**：`claimPremiumPurple` 只检查 `state.step < def.steps.length`（任务线步数是否走完，`:555`），完全不检查玩家拥有的 `color >= 4` 武将数量。
2. **发放结构错（一次性发全包，跳档）**：`grantPurpleGens`（`:435`）`for (const row of [...seed.premium_purple_gens].sort(...))` **把 3 行一次性全部发出**（同时给 20 声望 + 200 兵种资源 + 2000 符石），而不是按进度只发当前第 `purple_gen_award + 1` 档——第一档就直接把第三档资源也发完了。
3. **可重复领 2 轮全包（奖励翻倍）**：领取状态记在 `player_premium_quests` 的**每条线路各自一行**（`quest_line = 'mingyue' | 'zhaoyun'`，各自独立 `claimed_at`）。修复 P0-2 让赵云线能通关后，同一名玩家可以在明月线领走**全部三档一次**，再在赵云线**再领走全部三档一次**——相当于原版账号级总奖励的 **2 倍**。
4. **符石 `type: 60, amount: 2000` 一次循环插入 2000 个随机实例行，且伪装成货币摘要返回**：`grantPurpleGens` `:436-443` 对 `row.type === 60` 调 `grantWp10InstanceRewards(..., [{ kind: 'rune', amount: 2000 }], ...)`。该函数（`apps/server/src/services/wp10-instance-grants.ts:275-295`）按 `count` 循环 `for (let i = 0; i < count; i += 1)` 逐个生成随机模板并执行 **`await repos.wp10.runes.insert(row)`**（单次上限 `WP10_INSTANCE_GRANT_MAX_PER_CALL = 50_000`，`:50` 定义，2000 远低于上限不会拦截）——即**一次领取就往数据库插入 2,000 条 1 级随机符石实例并灌入背包**；随后代码往 `rewards` 数组里 push 一条形如货币的 `{ type: 'CURRENCY', currencyId: 'instance:rune', currencyLabel: '符石', amount: granted.length }`（`granted.length = 2000`）——测试 `:274` 只断言 `runeReward.amount` 等于 2000，从不检查背包里多出的 2,000 行实例，掩盖了“发的是 2000 件实物实例而非数量摘要”的事实（原版该数值对应资产形态需修复方在修复时按 `treasure_types` 60 `rune` 定义与原版发放链进一步核实，但无论原版语义如何，单事务插 2000 实例 + 返回伪货币标签都是高风险副作用）。

**影响**
紫将/紫将里程碑奖励领取条件与原版不一致、跳档且（赵云线修复后）双倍发放；每次领取产生 2000 条背包实例写库（性能与背包膨胀风险）。

**最小修复建议**
- 若要忠实还原 `premium_purple_gens`，应实现原版 `CSPremiumGen_0x338` 语义：账号级状态（可存既有 claim ledger `claimType='premium_purple_gen'`，`claimKey` 用档序号 `1/2/3` 而不新增契约外列/表），校验拥有 `color >= 4` 武将数 `> 已领档位数`，每次仅发对应 `num` 档一行，三档领完即止，与 `mingyue`/`zhaoyun` 任务线通关解耦。
- 对 `type=60` 符石的资产发放按原版 `rune` 语义确认后使用正确入账通道，禁止把 `2000` 当实例件数循环插 2000 行。

**验证方式**
- 按武将品质数量构造边界（拥有 N 个与 N+1 个紫品以上武将）走真实领取接口，断言：条件不足拒绝；每次只发对应一档；三档领完后第四次调用拒绝；两条任务线通关不再触发该里程碑重复领。

---

### 【P1-3】T6C-8：违反任务单「已实现则对齐缺口而非新建」边界，平行重复实现 `premium_quests` 9 行，同一原表行奖励最多重复领取 3 次

**位置与契约依据**
- 任务单 `docs/plans/WAVE-6C-TASK-LIST.md:113` 原文：**「当前基线：`services/hero-systems.ts` 有 `premiumQuest` 19 处引用（待核对是否已实现 `premium_quests` 的购买/奖励链路，若已实现则本项改为「对齐缺口」而非新建）。」**
- 6C 自己在附录 `WAVE-6C-TASK-LIST.md:185` 写的基线核对结论是：`hero-systems.ts`「仅有 `premium_quest_progress/points` 活动积分路径与至尊任务链；无 `quest22` 进度」→ 缺口「缺明月线进度持久化、状态查询、推进端点与面板」→ 本次「新建 `player_premium_quests` 持久化、新推进端点与 `PremiumQuestPanel`」。

**事实核查：基线上已存在完整 `premium_quests` 推进与领奖链路**
- `apps/server/src/services/hero-systems.ts:2540-2760` `handlePremiumQuestAction`（在 `main` 基线已存在，非 6C 新增）：
  - `:2550` `const rows = data.tables.premium_quests.slice().sort((a, b) => a.id - b.id);`——直接对**同一原表 `premium_quests` 9 行**建模；
  - `:2552-2563` 前置阶段检查：`prereq = index > 0 ? rows[index - 1] : undefined`，要求上一行已在 claim 表 `claims('premium_general_quest', String(prereq.id))` 领取，否则抛 `PREREQUISITE_NOT_MET`；
  - `:2564-2570` 重复领取拦截：`claims.find(playerId, 'premium_general_quest', String(row.id))` 存在即抛 `EVENT_ALREADY_CLAIMED`；
  - `:2575` `resolvePremiumRequirement(row)`（扣 `need_treasure` 资源/魂魄/积分与 `gold_cost`），并执行 `analyzePremiumReward` 对应的发放逻辑。
- **对外 HTTP 真实可达**：`handleGeneralQuestAction`（`hero-systems.ts:3119-3130`）对 `input.questId > PREMIUM_QUEST_ID_OFFSET (100_000)` 直接分发到 `handlePremiumQuestAction`（`rawQuestId = input.questId - 100000` 即原表行 `id`），调用点为 `apps/server/src/routes/heroes-growth.ts:501` 的既有路由接口。
- 因此基线**已经实现 `premium_quests` 的购买/奖励/顺序领取链路**（缺的是部分协议覆盖或特定对齐细节，而非“完全没有推进端点与领奖”）。T6C-8 未遵守任务单“若已实现则改为「对齐缺口」而非新建”的明确条件，而是新建了一套独立的 `player_premium_quests` 进度表 + 独立 `advance/gold/claim` 路由 + 挂在 `Wp9OrangeQuestSection` 内部的新入口弹窗（`Wp9HeroGrowthSections.tsx` diff L357-370）——同一面板里两套同表进度并存。

**实际影响：跨系统重复发奖与积分池争夺**
- 6C 在 `advancePremiumQuest`（`wave6c-premium-quests.ts:479`）和 `payPremiumQuestWithGold`（`:524`）每次推进一步都会调用 `grantRowRewards` 发 `award_treasure × award_amount` 并累计 `friendship`（原表 `award_treasure=18` 映射为 `reputation` 声望）——这与 WP21 的 `claims('premium_general_quest', rowId)` **互不去重**，且 T6C-8 内部两条线也不去重：
  - 原表行 `id = 2, 4, 6`：只在明月线步骤里，但可在 WP21 链路领一次 + T6C-8 明月线再领一次 = **2 份**；
  - 原表重叠行 `id = 8, 10, 12`（同时属于明月线 `[2,4,6,8,10,12]` 和赵云线 `[8,10,12,14,16,18]`）：**WP21 链路 1 次 + 明月线 1 次 + 赵云线 1 次 = 同一原表行最多可领 3 次奖励**！
  - 其中原表 `id=12` 的奖励为 `award_treasure=18, award_amount=10000`（`ORIGINAL_TREASURE_REWARD_SPECS[18] = CURRENCY('reputation', '声望')`，`rewards.ts` 将 `reputation` 入账到唯一声望事实源 `player_reputation`）——单这一条原表任务行的 **10,000 声望可被同玩家刷取 3 次（合计 30,000 声望）**，外加 3 份 `friendship`；`id=8,10` 各 2,000 声望同样被放大 3 倍。
- 此外两条线（及 WP21）共同消耗同一个钱包 `premium_quest_points`：明月线第 4 步和赵云线第 1 步都是原表行 `id=8`（`need_treasure=255, need_amount=140`），却分别扣各自的线路 step 状态而**共享扣减同一个积分钱包**，玩家在同一前置条件下既要在明月线花 140 积分，到了赵云线又因为积分已被扣光而再次卡住。

**最小修复建议**
- 按任务单要求改为**在既有 `hero-systems.ts` `premium` 链路上对齐缺口**（合并/复用其 `premium_quests` 行进度与 claim ledger），或明确与产品确认废弃 WP21 那套同名活动进度；无论如何不能保留两套对同一 `premium_quests` 行各自独立发奖的 `advance` 体系。
- 若产品坚持保留两条差异化专属线，则奖励发放必须以原表行 `id`（或明确的协议阶段 ID）落全局唯一幂等账本（如 `applyRewardsWithLedger` 以 `premium_quest_row:<playerId>:<rowId>` 去重），杜绝同一原表行跨线重复领。

**验证方式**
- 在 WP21 链路领取某行奖励后，调用 T6C-8 对应包含该 `row.id` 的线路推进到该步，断言不会二次发放同一行的 `award_treasure`（账本/余额前后对比）；或断言路由已归并到唯一领取入口。针对 `row.id = 12` 明确断言单玩家跨所有入口累计仅获得一次 10,000 声望。

---

### 【P1-4】T6C-1：未购槽位玩家每日巡查派发被从“顺序不限次”缩减为“每日 1 次”（违反任务单「未购时保持现有默认槽位行为，兼容旧存档」）

**位置**
- `apps/server/src/services/wp12-content.ts:1619-1635`（`startWp12Patrol` 新增拦截块）
- `data/tables/seed/wave6c-patrol.json` `patrol`：`{"baseSlots": 1, "costCurrency": "copper", "costCurrencyLabel": "铜钱", "enforceDailyLimit": true}`

**基线与任务单依据**
- 基线 `main` 上 `startWp12Patrol` 只有“当前存在进行中（未完成）巡查会话则拒绝并发开启”的单队列约束（`if (existing[0]) throw CONFLICT`），**没有每日累计派发次数上限**（玩家做完一轮再派下一轮，一天可顺序完成多次巡查）。
- 任务单 T6C-1 第 3 条明确要求：**「巡查派发上限改为读玩家已购槽位数（未购时保持现有默认槽位行为，兼容旧存档）」**；验收标准包含「既有 wp12 单测全绿」。

**根因与影响**
- 6C 新增了按当日 `startedAt` 计数 `p9_wp12_patrol_sessions` 的 `countPatrolDispatchesToday` 与 `if (wave6cConfig && wave6cConfig.patrol.enforceDailyLimit)` 判断，并在默认配置里写 `enforceDailyLimit: true, baseSlots: 1`。
- 对**从未购买槽位的玩家**（`rawPurchased = 0` → `purchased = 0` → `limit = Math.max(baseSlots=1, 0) = 1`）：
  - 当天第 1 次派发成功后，`usedToday` 变为 1（即使该巡查已完成，`startedAt` 仍在今天范围内，`countPatrolDispatchesToday` 照样计数）；
  - 当天第 2 次点击巡查派发直接抛 `409 CONFLICT`：`今日巡查派发次数已达上限（1 次），购买巡查槽位可提升派发上限`。
- 这无依据地给所有存量/免费玩家强加了一个原本不存在的每日 1 次硬上限，直接违背任务单「未购时保持现有默认槽位行为，兼容旧存档」，属于 `bugfix-review-loop` §2 需求边界明令禁止的“无依据缩小已支持输入范围/改变失败和默认行为”。

> **已排除的关联误报（避免修复方误改原表数据）**：`wave6c-patrol.json` 的 `buyPatrolSlots` 4 行 `{slot:2,cost:100},{slot:4,cost:200},{slot:6,cost:400},{slot:8,cost:800}` 与原版 `buy_patrol_slots.json` **逐字节一致**。任务单第 2 条括号写“表内最大 `slot`（4）”是把 4 行误当成 slot 1..4；按 `AGENTS.md` §5.7「原版原表 > 任务单」优先级，6C 保留 `slot` 值 `2/4/6/8` 本身是对的，**不要把槽位值改成 1/2/3/4**——只需修复默认 `baseSlots`/未购时的派发限制行为（例如未购时维持基线顺序不限次，购槽位后再按定义增加可用派发额度，并补“未购第 2 次顺序派发仍成功”的正向回归测试）。

**最小修复建议与验证**
- 未购槽位玩家不施加新增的每日次数拒绝（`enforceDailyLimit` 默认行为与基线一致，或仅在已购买后按明确产品规则计算），保证默认配置下未购玩家可完成第 1 次巡查并再次顺序派发第 2 次、第 3 次。
- 测试补正反成双：未购玩家同日完成 N 次顺序派发不被 409 拒绝（正），已购玩家超上限按契约拒绝（反，若产品保留上限）；用 API `POST` 走通完整“派发→结算→再派发”，而不是只断言错误消息存在。

---

### 【P1-5】T6C-9：唯一新增的事件埋点（同盟捐献）资源/单位/归属三重错配，且测试把错误行为断言为 `COMPLETE`

**位置**
- `apps/server/src/services/wp13-guild-nation.ts:1379-1391`：
  ```ts
  const questConditionTypeByResource: Record<'COPPER' | 'GOLD' | 'SPIRIT', number> = {
    COPPER: 2, // cost_money 钱币消耗
    GOLD: 6, // cost_gem 元宝消耗
    SPIRIT: 7, // cost_mana 灵气消耗
  };
  await recordQuestEvent(repos, ctx.tables, playerId, { activityId: 20, now });
  await recordQuestEvent(repos, ctx.tables, playerId, {
    conditionType: questConditionTypeByResource[body.resource],
    delta: body.amount,
    now,
  });
  ```
- 经 `git diff main...HEAD` 全仓精确核对：`wp13-guild-nation.ts` 其余 `recordQuestEvent` 调用（`joinGuild`、国战、天梯、大乱斗等）均**在 `main` 已存在**；**上面这处 `donateGuild` 条件埋点是 6C 在整个服务端唯一新增的任务事件触发点**。
- 请求约束：`packages/shared/src/schemas/wp13-guild-nation.schema.ts:181-186` `Wp13DonateGuildRequestSchema`：`resource` ∈ `['COPPER','GOLD','SPIRIT']`，**`amount` 为 `int().min(100).max(100_000)`**。
- 扣费落点：`donateGuild` 构造 `cost: [{ type: body.resource, amount: body.amount }]` 调 `debit` → `chargeRewards`（`apps/server/src/services/phase5.ts:75-105`），其中 `GOLD` 从 **`player.gold`（元宝）** 扣减（`assertAffordable` 标签 `['元宝', cost.GOLD]`），且本接口没有传 `consumeMeta`（另注：因 `GOLD` 未传 `consumeMeta`，`chargeRewards` 对元宝扣款走的也是默认随机幂等键 `recordGold`，此处行为与 `main` 既有模式一致，不在此重复展开）。
- 写入范围：`quests.ts:952-960` `recordQuestEvent` 遍历 `index.parity.quests`，**只按 `def.condition_type !== conditionType` 过滤**，对该 `condition_type` 下所有 `idquest_type`（日常/主线/师门/国家/新手）的任务行统一 `upsertProgress` 累加 `delta`（上限为 `target = questTargetFromCondition(def.condition_param1)`）。

**原表证据**
- `js-origin/extracted/tables/device/quest_condition_types.json`：
  - type 2 `name: 'cost_money', param1_name: 'money'`；
  - type 6 **`name: 'cost_gem', param1_name: 'gem'`**；
  - type 7 `name: 'cost_mana', param1_name: 'mana'`。
- `treasure_types.json`（原版资源类型表）：
  - id **14** 为 `{ name: 'gem', desc: '珠宝' }`（id 7 为 `{ name: 'gold', desc: '金币' }`，id 4 为 `money/钱币`，id 5 为 `mana/灵气`）——`cost_gem` 对应的原版资源是 **`gem`（珠宝）**，对应共享表 `ORIGINAL_TREASURE_REWARD_SPECS[14] = CURRENCY('jewel', '珠宝')` 的 `jewel` 珠宝钱包，而不是 `GOLD`（元宝）！6C 自己的 `wave6c-condition-map.md:26` 也承认 `donateGuild` 的 `GOLD` 在 `chargeRewards` 中是元宝（“GOLD=元宝”），却在同一格里写“消耗元宝/珠宝”混淆了两种资产。
- `quests.json` 中受影响的任务：
  - type 6：`#2004 捐献珠宝`（`desc_condition: '向师门捐献1个珠宝。'`, `idquest_type: 3`, `condition_param1: 2` → ZigZag 目标 `ceil(2/2) = 1`）与 `#3004 进贡珠宝`（`desc_condition: '向国家捐献1个珠宝。'`, `idquest_type: 5`, 目标 **1**）。
  - type 2：`#2001`（`向师门捐献5000钱币`，目标 5000）与 `#3001`（`向国家捐献5000钱币`，目标 5000）。
  - type 7：`#2002`（`向师门捐献5000灵气`，目标 5000）与 `#3002`（`向国家捐献5000灵气`，目标 5000）。

**三重错配与影响**
1. **货币错（元宝冒充珠宝）**：`GOLD` 在 js-next 是元宝（`player.gold`），却用来推进 `cost_gem`（珠宝 `gem`）任务——玩家**一个珠宝都不用花**。
2. **数量单位与目标错配（溢出 100 倍）**：珠宝任务目标是 **1 个珠宝**（`target = 1`），代码把 `body.amount`（**最少 100**、最多 100,000 的元宝数量）作为 `delta` 传入——最低一笔 100 元宝就溢出目标 100 倍，瞬间封顶 `COMPLETE`。
3. **归属玩法错（一次同盟捐献同时完成师门+国家两套捐献任务）**：`donateGuild` 是玩家向**同盟**捐资源，却被同时计入「向师门捐献」（`idquest_type: 3`）和「向国家捐献/进贡」（`idquest_type: 5`）两类任务——点一次「同盟捐献」，师门任务和国家进贡任务的进度一起涨，两者都不是“向同盟”的目标。
4. **测试反锚定铁证**（`apps/server/src/__tests__/wave6c-quest-conditions.test.ts:244-281`）：
   - 测试调用真实接口 `POST /api/v1/wp13/guilds/me/donate` 依次 `donate('COPPER', 2000)`、`donate('SPIRIT', 500)`、`donate('GOLD', 300)`；
   - 然后断言 `progressOf('2001')===2000`、`progressOf('3001')===2000`（`:273-274`），`progressOf('2002')===500`、`progressOf('3002')===500`（`:276-277`），并在 `:278` 写：
     `// ref: quests.json 2004/3004 type 6 param1=2 → target 1；delta=300 封顶为 1（状态 COMPLETE）`
     紧跟断言 `expect(progressOf('2004')).toBe(1); expect(progressOf('3004')).toBe(1); expect(view.quests.find((quest) => quest.id === '2004')?.status).toBe('COMPLETE');`。
   - 这里 `// ref:` 只引了原表 `param1` 的一半信息，把代码里错误的 `delta=300` 当成依据直接推出 `COMPLETE`——**用测试把错误实现反锚定成了规格**（直接违反 `AGENTS.md` §5.7「禁止从被测实现返回值/行为反推期望值」和「原版原表 > 实现」）。测试全绿恰恰证明不了原语义正确，只证明错误逻辑和测试一致。

**最小修复建议**
- 不要把同盟捐献（`donateGuild`）硬接到师门/国家捐献类 `condition_type` 上（若产品确实要加通用“资源消耗”计数，须先核对原版 `quest_condition_types` 与 `idquest_type` 语义，并对 `idquest_type` 过滤匹配范围）；删除 `donateGuild` 中错误的 `conditionType: questConditionTypeByResource[...]` 上报（只保留原有 `activityId: 20` 活跃行为按次计数）。
- 若师门/国家捐献接口后续补齐，type 2/7/6 应按真实捐献货币（钱币/灵气/珠宝 `jewel` 而非元宝）与对应捐献对象分别上报对应任务；`cost_gem` 的 `delta` 应为珠宝个数而非元宝金额。
- 重写 `wave6c-quest-conditions.test.ts` 中该段断言：负向断言“向同盟捐献元宝**不会**推进师门/国家珠宝捐献任务（`2004/3004` 保持 0）”，正向断言真实对应的捐献行为才推进且单位一致。

---

### 【P1-6】T6C-9：未覆盖数“23 → 0”名不副实（靠常量数组复述实现，22 个类型在 `main` 早已有事件驱动）；真实可达的 type 39 被假证据错标不可达导致 3 个任务永久 0 进度

**位置**
- `apps/server/src/services/quests.ts:363-446`（新增常量 `SNAPSHOT_DERIVED_CONDITION_TYPES` `:374`、`EVENT_DRIVEN_CONDITION_TYPES` `:378`、`UNREACHABLE_CONDITION_TYPES` `:383`，及 `deriveQuestProgress` 的 `default` 分支改写）
- `docs/plans/wave6c-condition-map.md:8-14`（宣称“未覆盖数 23 → 0”）、`:23-27`（2/5/6/7 行）、`:40`（39 行）、`:61`（66 行）
- `apps/server/src/__tests__/wave6c-quest-conditions.test.ts:86-91, 133`

**第一部分：所谓 22 个“补齐”类型在运行时没有任何行为变化**
- `quests.ts` 的全部 diff 只有 2 个 hunk、净增约 34 行，**唯一改动的函数逻辑是 `deriveQuestProgress` 的 `default` 分支**：
  - 在 `main` 上，这 25 个类型走 `default: return 0;`，随后由 `questProgressOnRow` 返回 `Math.max(stored?.progress ?? 0, derived)`（`quests.ts:548-557`，此合并逻辑 **`main` 已有，6C 未改**）；
  - 在 6C 上，`EVENT_DRIVEN_CONDITION_TYPE_SET.has(row.condition_type)` 分支执行的是 **`return 0;`**（`:435-437`）——与 `main` 的 `default` 返回值**一模一样**！而 `UNREACHABLE` 分支只是额外打一次 `console.warn` 再 `return 0`。
- 任务单列出“未覆盖 23 个”是因为任务单作者统计了 `deriveQuestProgress` switch 的 `case` 数量。但本次经非测试源码 `recordQuestEvent(` 调用点逐一核对（含变量映射与多行调用）：其中 **22 个类型（`29,30,31,32,33,34,36,37,38,42,43,45,48,50,51,58,59,60,61,63,65,67`）在 `main` 基线代码里就已经有真实的 `recordQuestEvent` 触发点并写入 `player_quests.progress`**——例如：
  - type 32（竞技场）：`routes/phase5.ts:208`（`main` 已有）；
  - type 33（区域巡逻）：`routes/wp14a-godlist-world.ts:171` 与 `wp12-content.ts`（其中 33/48 部分为既有或相关路径）；
  - type 34（攻城）：`routes/capital.ts:321`；
  - type 36（洞天）：`services/p7-dongtian-grave.ts:1077,1247` 与 `p7-grave-ops.ts:1023`；
  - type 42（门派抽奖）：`services/wp14b-social-events.ts:1500`（带 `delta: request.count`）；
  - type 43/45/50/51/67：`routes/heroes-growth.ts:430, 274, 332, 355`（`main` 已有）；
  - type 58/59：`routes/wp14a-godlist-world.ts:230,203,307`；
  - type 63：`routes/p7-pve-towers.ts:91,104`；type 65：`services/main-hero.ts:386`；
  - type 29/30/31/60 及 37/38/61 等：`wp13-guild-nation.ts` 既有的 `joinGuild`/国战/擂台/Boss/团战 `recordQuestEvent` 调用（diff 证实非 6C 新增）。
- 这些类型在 `main` 上**本来就通过 `recordQuestEvent` → `stored.progress` → `max(stored, derived)` 在工作**，根本不是“未覆盖”。T6C-9 不仅误诊了基线，还为了把“未覆盖数”凑成 0，新增了三个生产代码几乎不消费（`SNAPSHOT_DERIVED_CONDITION_TYPES` 在 `src` 非测试中**零引用**、仅被测试 import）的分类常量数组，然后写单测断言 `SNAPSHOT ∪ EVENT ∪ UNREACHABLE` 并集等于 40 个类型、初始进度为 0（`wave6c-quest-conditions.test.ts:86-91,133`）——**测试在断言实现自己声明的常量数组，典型的测试复述/自证**。
- 至于 T6C-9 唯一新加的捐献事件（2/6/7），如 P1-5 所述资源与归属错误。

**第二部分：type 39 不可达理由被 6C 自己的新端点直接证伪（真实 bug）**
- `quest_condition_types.json`：type 39 `name: 'cost_practice', param1_name: 'practice'`。
- 原版 `quests.json` 中引用 type 39 的 3 个任务（ZigZag 目标均为 `ceil(2000/2) = 1000`）：
  - `#2003 捐献历练`（`desc_condition: '向师门捐献1000历练'`, `idquest_type: 3`）
  - **`#2006 历练兑换`（`desc_condition: '用1000历练向师门换取特训符。'`, `idquest_type: 3`）**
  - `#3003 进贡历练`（`desc_condition: '向国家捐献1000历练'`, `idquest_type: 5`）
- 6C 在 `wave6c-condition-map.md:40` 给出的不可达理由原文：
  `无数据源：js-next 无「历练」货币与师门/国家捐献/兑换接口（chargeRewards 不支持 practice）`
- **这条理由在事实上错误**：
  1. 用 `chargeRewards` 不支持 `practice` 证明“js-next 无历练货币/兑换接口”是以偏概全——`chargeRewards`（`phase5.ts:80-87`）本来就只支持 `COPPER/GOLD/SPIRIT/FRIENDSHIP` 四种钱包字段的扣费，不支持不代表资产不存在。js-next 主将货币 `practice`（`player_main_hero_currencies.practice`）有真实钱包、既有兑换链路（`practice-exchange.ts`）和真实扣费（如主将修炼/培养）。
  2. **6C 本次自己在 T6C-2 新落地的 `POST /wp12/training/talisman/exchange`（`exchangeWp12TrainingTalisman`，`wp12-content.ts:2369-2425`）就是花费 `practice` 的兑换接口**：`costAmount: 1000` 点 `practice` → `receive: 1` 张「特训符」道具——**这与任务 `#2006` 的 `desc_condition`「用1000历练向师门换取特训符」描述的是同一个动作与同一种物品**！
  3. 然而 `exchangeWp12TrainingTalisman` **没有调用 `recordQuestEvent` 上报 type 39**（也没有其它历练兑换路径上报），而 `deriveQuestProgress` 又把 39 放进 `UNREACHABLE` 硬编码返回 `0`——导致**玩家真的去做了“用 1000 历练/战魂换特训符”（任务 2006 原文要求的行为），任务 2006 的进度依然是 0、永远无法完成领取**！
  4. 即使对 `#2003/#3003`（师门/国家捐献历练）因 js-next 暂无对应“师门/国家”捐献入口尚可商榷，按 `condition_type` 粒度一刀切把 `39` 标成 `UNREACHABLE` 也会把本已可实现的 `#2006` 一起拖死为 0。

**最小修复建议**
- 修正 T6C-9 的分类口径：承认 `deriveQuestProgress` 返回 0 是“事件埋点型任务”的正常设计（进度由 `player_quests` stored 承载），不要把“不在 `deriveQuestProgress` switch 里”等同于“未覆盖”；去掉仅供测试自证分类的导出死常量或改由真实 `recordQuestEvent` 行为测试验证映射（测试直接驱动真实玩法接口，断言对应 `quests.json` 目标任务的 `progress` 与 `status` 变化）。
- 将 `39` 从 `UNREACHABLE_CONDITION_TYPES` 移除并接入真实历练/战魂消耗/兑换埋点（至少接通 `exchangeWp12TrainingTalisman` 按实际消耗 `practice` 点数上报 `conditionType: 39`；对师门/国家捐献子类按产品确认补接口或明确按任务 `idquest_type`/任务粒度处理边界）；对 `exchangeWp12TrainingTalisman` 消耗 `practice` 补充 `recordQuestEvent`（注意同时保证幂等/重试不重复累加，以实际事务内一次成功消耗为准）。
- 删除或收敛 `deriveQuestProgress` 纯函数内的 `console.warn` 副作用（避免每次 `GET /quests` 往服务日志打印非错误业务常态日志）。

**验证方式**
- 正向测试：真实玩家通过 `POST /wp12/training/talisman/exchange` 累计兑换消耗 1000 `practice`（如 10 次 `quantity=1` 或相应兑换比），随后调 `GET /quests` 断言任务 `2006` 进度达到目标且可领取，`claim` 成功且重复领取失败；负向测试：未达到 1000 前不可领取。
- 对原有 22 个已在 `main` 工作的类型，测试直接走对应真实玩法路由，断言 `GET /quests` 中对应任务进度增长，而不是断言 `EVENT_DRIVEN_CONDITION_TYPES.includes(type)`。

---

### 【P2-1】违反冻结契约：`date_key` 写成 epoch 天数序号 `"20453"` 而非契约规定的 `YYYY-MM-DD`

- **契约原文**：`docs/plans/WAVE-6-SCHEMA-CONTRACT.md:24`「约定：…… `date_key` 为 UTC `YYYY-MM-DD` 文本」；同文件 §三（`:70-72`）规定并行分支不得自行偏离契约结构/约定，发现问题须走共享评审由底座维护者修改。
- **违规代码**：
  - `apps/server/src/services/wave6c-guild-boss.ts:494`：`const dateKey = String(Math.floor(now / DAY_MS));` 写入 `guild_boss_damage.date_key`（示例：`"20453"`）；
  - `apps/server/src/services/wave6c-premium-quests.ts:181`：同样写法写入 `player_premium_quests.date_key`。
- **对照**：6C 其它新表与查询用的是标准 ISO 日期——`loadGuildTaskProgress`（`wp13-guild-nation.ts:744-773`）用 `utcDay(now)`（`YYYY-MM-DD`）去 `WHERE date_key = ?` 查 `guild_lottery_draws` 和 `guild_tree_participants`；`wave6c-capital-monsters.ts` 的 `cycle.dateKey` 也是 ISO 日期。只有上述两处写成了 `floor(ms/86400000)` 数字字符串，格式与同名字段不一致，导致跨表按日关联/按日期范围过滤直接失效，也把契约留给下游运维与报表查询的格式约定破坏了。
- **最小修复与验证**：改用 `utcDay(now)` / `utcDateString(now)` 生成 `YYYY-MM-DD`（不改列名/列类型，不碰迁移文件，符合契约 §三）；新增断言校验两表写入的 `date_key` 匹配 `/^\d{4}-\d{2}-\d{2}$/` 且等于当天 `utcDay(now)`。

---

### 【P2-2】特训符门禁在玩家锁之前读写库存绝对值，且账本幂等键用旧计数器值并静默吞掉冲突 → PG 并发下丢扣费/超免费次数/漏账本

- **位置**：
  - `apps/server/src/routes/heroes-growth.ts:255`（先调 `consumeTrainingTalismanGate`）→ `:265`（后调 `handleTrainingAction`）；而 `handleTrainingAction`（`hero-systems.ts:1017-1025`）第一行业务锁 `await lockPlayer(repos, playerId)` 是在门禁**之后**才执行。
  - `apps/server/src/services/wp12-content.ts:2300-2355`：
    - 先 `const used = await repos.wp7.counters.get(...)` 读旧计数，据此算 `freeLeft` / `paidTimes` / `talismanNeeded`；
    - 再读 `row.quantity`（`talismanOwned`），并用**绝对值写回**：`updateInventoryQuantity(playerId, row.id, talismanOwned - talismanNeeded, now)`（`:2331`）；
    - 账本幂等键：`:2345` `` `wp9:training:${playerId}:${dateKey}:${used}` ``（含未递增前的 `used`）；
    - `recordPlayerConsumeInTx` 内部（`p97-consume-ledger.ts:52-58`）对唯一索引冲突执行 `.onConflictDoNothing()`，冲突时返回 `{ amount: 0, idempotent: true }`——**门禁完全忽略该返回值**。
- **根因与触发条件（PG 双栈 `READ COMMITTED` 并发）**：两笔并发 `train` 请求在进入玩家行锁（`lockPlayer`）之前都已进入 `consumeTrainingTalismanGate` 并读到相同的 `used` 与 `talismanOwned`：
  1. 两者算出的 `talismanOwned - talismanNeeded` 相同，后提交者把绝对值覆盖写回 → **两笔训练只扣了一份特训符库存**（丢失更新）；
  2. 两者都按旧的 `freeLeft` 计算免符次数 → **同一次免费额度被两笔并发训练同时占用**（`used` 计数虽加了 2 次，但超出的免费部分没有扣符，库存也不会因此补扣）；
  3. 两者拼出的幂等键 `` ...:${dateKey}:${used} `` 完全相同 → 第二笔的 `playerConsumeLedger` 插入被 `onConflictDoNothing()` 静默丢弃，而训练计数与训练收益照常提交 → **账本漏记且不回滚**。
  - 注：在 SQLite 单写事务串行化下并发窗口小，但项目契约要求 SQLite + PG 双栈一致，此实现在 PG 下不具备正确并发语义；另函数注释写“逐次扣减写 `recordPlayerConsumeInTx` 消费账本”，实际是合并成一笔写 `talismanNeeded`，注释也与实现不符。
- **最小修复与验证**：先锁玩家行（在门禁事务内显式调用/复用 `lockPlayer` 或 `SELECT ... FOR UPDATE` 锁玩家行，并放在 `handleTrainingAction` 复用同一锁之前——保证两个入口串行），再读 `used` 与库存；库存扣减改为带条件的相对原子更新（`UPDATE ... SET quantity = quantity - N WHERE quantity >= N` 检查影响行数）；消费计数与免费/付费分段在锁内或单条 SQL 原子自增后按真实返回值结算；若修正了 P1-1（非元宝不再写消费账本），本段账本键冲突问题自然一并消除，但仍须保证库存与免费次数在锁内扣减。补并发测试（同一玩家剩余 1 张符 + 0 免费次数时并发 2 次 `train`，断言恰好 1 次成功 1 次 `INSUFFICIENT_RESOURCES`，库存不为负且账本一致）。

---

### 【P2-3】T6C-4：`guild-tasks` 丢契约字段 `resetPeriod`；`guild_boss_hits` 全历史累计值配每日轮换 `claimKey` 会在追加表行后每天自动可领；自定义指标测试绕过 HTTP 验收

- **契约/拍板依据**：D4（`WAVE-6-PRODUCT-DECISIONS.md:54`）与任务单 T6C-4 第 1 条（`WAVE-6C-TASK-LIST.md:71`）明确字段为 `{ id, title, description, metric, target, rewards[], resetPeriod }`；第 3 条承诺「为 6C 新玩法预留 `metric`：`guild_lottery_draws`、`guild_tree_water`、`guild_boss_hits`（……追加对应表行即可生效）」。
- **位置与证据**：
  - `packages/shared/src/schemas/wave6c-guild.schema.ts:36` `GuildTaskDefSchema` **没有 `resetPeriod` 字段**（Zod 默认剥离未声明键——外部配置即使写了 `resetPeriod` 也会被静默丢弃）；`data/tables/seed/guild-tasks.json` 4 行也都没有 `resetPeriod`。
  - 领奖 `claimKey` 在 `wp13-guild-nation.ts:1505` 固定 `` `${utcDay(now)}:${taskId}` ``（强制按日切），`buildGuildTasks` 的 `claimed` 判定同样只看这个按日 key。
  - 指标 SQL（`wp13-guild-nation.ts:777-779`）：`guild_lottery_draws` 和 `guild_tree_water` 都有 `AND date_key = ?`（当日过滤），唯独 `guild_boss_hits` 是 `'SELECT COALESCE(SUM(hits), 0) AS total FROM guild_boss_damage WHERE guild_id = ? AND player_id = ?'`——**无 `date_key`、无 `campaign_id` 过滤**（schema 注释 `:24` 自定为“累计命中次数”）。
  - 两者组合后果（按任务单承诺“追加一行即生效”）：运营在 `guild-tasks.json` 加一行 `metric: 'guild_boss_hits', target: 3` 后，玩家第一天打满累计 3 次后，从第二天起 **`progress` 仍恒等于历史累计值（≥3）永远满足 `claimable`**，而 `claimKey` 每天换日期 → **每天上线不用打 Boss 就能白点领取一份奖励**。（当前默认种子只有原 4 行、暂未配置 `guild_boss_hits` 行，所以线上默认不立即触发，但任务承诺的“追加即生效”对该指标不成立；`resetPeriod` 也无法表达该按周期还是累计不重置。）
  - 测试路径绕过：`wave6c-guild-tasks.test.ts:280-333` 用原生 SQL `INSERT INTO guild_tree_participants / guild_boss_damage` 预置数据，再直接调底层服务函数 `buildGuildTasks(tx, ...)` 断言 `claimable: true`，**没有走 `GET /wp13/guilds/me` 读任务 + `POST /wp13/guilds/me/tasks/:id/claim` 领自定义行的 HTTP 闭环**（任务单验收写「新增一条测试表行即可生效且无需改代码；领奖幂等」）。基础 4 条的领奖幂等 HTTP 测试在 `:335` 之后有覆盖且通过（可肯定）。

**最小修复与验证**
- 在 `GuildTaskDefSchema` 显式加入 `resetPeriod`（枚举如 `'DAILY' | 'NONE'`/`'WEEKLY'`，按产品确认支持范围），`buildGuildTasks`/`claimGuildTask` 的周期键由 `resetPeriod` 决定（如 `DAILY` → `dateKey`，累计型 `'NONE'` → 固定周期键 `'ALL'` 终身只领一次）；
- 若指标定义为日指标，则 `guild_boss_hits` 按修正为 ISO 格式后的 `date_key` 过滤当日次数；若为累计指标则强制配不可日切刷新的 `resetPeriod`；
- 测试改为通过注入自定义配置目录（既有 `loadGuildTaskDefs(dir)` 支持）起真实 app，走 HTTP `GET` 检查新行出现、HTTP `POST .../claim` 领取成功、再次 `POST` 返回 409 且余额不变，而不是直接调 service 断言对象字面量。

---

### 【P2-4】T6C-2：`practiceReward` 是无发放、无 UI 消费的死配置字段；道具描述与配置残留谎称任务 2006 可产出特训符

- **死配置 `practiceReward: 200`**：`data/tables/seed/wave6c-patrol.json` `trainingTalisman.practiceReward: 200` 及 `packages/shared/src/schemas/wave6c-patrol.schema.ts:40,154` 必填校验、`wp12-content.ts:2165` 返回字段已加；但全仓检索 `practiceReward` 仅出现在配置、schema、这处 state 透传和测试 fixture（`wave6c-patrol-ui.test.tsx:146`）中——**训练结算（`consumeTrainingTalismanGate` / `handleTrainingAction`）从不发放这 200 点战魂，真实 UI 组件也不展示它**（只有测试 fixture 出现）。属于 `bugfix-review-loop` §2/§3 应清理的无消费方配置/复杂度，并且 API 下发一个从不兑现的 `practiceReward: 200` 容易误导后续调用方。
- **虚假来源文案（在合规走了兑换兜底后未清理干净）**：任务单 T6C-2 第 2 条允许在原版 2006 不产出道具时改做独立兑换端点。经核原版 `quests.json` 任务 2006 奖励确为 `reward_type: 10, param1: 2`（强化石×2），改走 `POST /wp12/training/talisman/exchange` 独立兑换是**符合任务单授权的**。但改完后：
  - `wave6c-patrol.json` 仍保留 `"sourceQuestId": 2006`；
  - `data/tables/seed/items.json:1099-1108` 新增道具 `item_training_talisman` 的 `description`（`:1107`）写着 **「……可通过任务 2006 或战魂兑换获得。」**；
  - `wp12-content.ts` `exchangeWp12TrainingTalisman` 上方注释也写着「（任务 2006 奖励亦发放同款道具）」。
  - 玩家按道具说明去做任务 2006 只会得到强化石，得不到特训符——游戏内面向用户的道具说明与实际产出完全不符。

**最小修复与验证**
- 删除无消费方的 `practiceReward`（连同 schema/fixture/响应字段），或若产品确要发训练战魂奖励则在训练事务内真实发放并用余额断言测试（二选一，不能保留空头字段）。
- 清理 `items.json` 描述、`sourceQuestId` 字段（若 schema 不需它则移除）与代码注释中关于任务 2006 产出的表述，改为如实描述「每日免费特训次数用完后消耗；可通过战魂兑换获得」。补一条读取道具表验证来源文案不含未实现产出的测试或直接核对文案快照。

---

### 【P2-5】T6C-2：黑市 `refreshHours` 只用于拼接展示用 `expiresAt`，从不做过期判断，配置 <24 小时时还会产生“已过期”假时间

- **位置**：`apps/server/src/services/wp7-shops.ts:1039`（`buildBlackMarketState`）、`:1053` `const expiresAt = utcDayStart(now) + cfg.refreshHours * 3_600_000;`，以及 `:1333` `buyBlackMarketOffer`。
- **依据**：任务单 T6C-2 第 1、4、5 条要求 `blackMarket: { enabled, trigger, discountRate, stockLimit, refreshHours }` 进表并由配置驱动刷新/上限规则；默认 `wave6c-patrol.json` `blackMarket` 写 `refreshHours: 24`。
- **事实**：
  - `expiresAt` 计算后仅放进 `view` 返回给前端，整个黑市模块**没有任何代码判断 `now < expiresAt`**；货架内容和 `active` 完全由神秘商店当前持久化的 `state.row.rollSeed` 和 `state.row.refreshCount` 决定（真实换货时间跟随 UTC 日切 `ensureMysteryState` 或神秘商店手动刷新）。
  - 若按 `refreshHours` 的配置含义把它调成非 24 的值（如 `6` 小时），`utcDayStart(now) + 6h` 在上午 10 点会算成**今天凌晨 04:00**——一个**早于当前时间 `now` 的“过期时间”**，但商品依然 `active: true` 且正常可买。配置项语义与实现不符（`expiresAt` 属于误导性接口字段）。
- **最小修复与验证**：让货架周期由 `refreshHours` 真实对齐计算（例如 `periodStart = Math.floor(now / (refreshHours*3600000)) * refreshHours*3600000`，`expiresAt = periodStart + refreshHours*3600000`，周期索引混入种子并在过期后重新掷触发与货架、重置对应周期限购键），使 `now < expiresAt` 恒成立且过期真的换货；补跨 `expiresAt` 边界测试（过期前后 `refreshCount`/`expiresAt` 变化，`expiresAt > now`）。黑市其余核心逻辑（触发与货架由持久化 `rollSeed`+`refreshCount` 确定性生成、同 seed 一致、`black:<stockId>` 限购计数、`buyMystery` 先 `findByIdForUpdate` 玩家锁与 `requestId` 幂等回放）经核对正确，不在问题之列。

---

### 【P2-6】T6C-8：UI 直接向玩家展示「条件类型 #255 / 奖励 #18」枚举黑话且文案与实际扣费行为不符；`quest_lines` 把武将名绑错模板 ID（44=罗宣、138=俞步）

- **UI 黑话与误导文案**：`apps/client/src/ui/panels/premium/PremiumQuestPanel.tsx:62-74`：
  ```ts
  function requirementText(step: PremiumQuestStep): string {
    if (step.needTreasure === null) return `活动累计进度 ${formatQuestNumber(step.needAmount)}`;
    return `条件类型 #${step.needTreasure} × ${formatQuestNumber(step.needAmount)}`;
  }
  function awardText(step: PremiumQuestStep): string {
    if (step.awardTreasure === null) return `奖励 × ${formatQuestNumber(step.awardAmount)}`;
    return `奖励 #${step.awardTreasure} × ${formatQuestNumber(step.awardAmount)}`;
  }
  ```
  - 玩家界面会直接看到「条件类型 #255 × 140」「条件类型 #39 × 12000」「奖励 #18 × 2000」等原始枚举 ID——既非中文资源名（声望/强化石/紫魂等），也不符合项目 UI 零黑话要求（WP21 在 `hero-systems.ts` 已有 `conditionText`/`rewardText` 中文映射可参考复用）。
  - 更严重的是当 `needTreasure` 为 `null`（原表 `id=10`）时界面显示「活动累计进度 138」（暗示打怪/活动累计），而点击推进执行的是 `trySpend('premium_quest_progress', 138)` 扣钱包且必败（P0-2）——**界面展示语义与真实扣费动作完全不符**。
- **武将模板 ID 与名称错配**：
  - `wave6c-premium-quests.json` `quest_lines`：`{ "line": "mingyue", "general_name": "明月", "general_template": 44 }`、`{ "line": "zhaoyun", "general_name": "赵云", "general_template": 138 }`。
  - 经 `js-origin/extracted/tables/device/general_templates.json` 实查：`id = 44` 是 **「罗宣」**、`id = 138` 是 **「俞步」**（`id = 234` 是「赵子龙」）；「明月」在 `general_templates` 中的 `id` 是 **22 / 1221**，「赵云」的 `id` 是 **66 / 69**。
  - `wave6c-premium-quests.ts:119-120` 按 `config.general_template` 匹配 `premium_general_quests.idgeneral_template`（原表恰好是 44/138），随后 `:223-224` 返回 `{ generalName: '明月', generalTemplateId: 44 }` 与 `{ generalName: '赵云', generalTemplateId: 138 }`——**同一条接口响应里武将名字与武将模板 ID 指向两个不同的武将**。
  - （说明：原版 `premium_general_quests` 表自身的 `idgeneral_template` 44/138 与 `PremiumUI.cs` 中按 `69u` 查询存在版本索引错位，本报告不把 `69u` 索引当论据；仅指出 6C 自己在同一 payload 内把 44 标成“明月”、138 标成“赵云”与原表 `general_templates` 名称冲突这一确凿事实。）

**最小修复与验证**
- 奖励与条件文案使用共享的 treasure 类型/中文名映射函数生成（如「强化石 × 400」「声望 × 2000」或明确的积分名称），不要输出 `#数字`；进度门槛类与钱包扣费类文案分开，准确说明是「消耗 X 资源推进」还是「累计进度达到 X」。
- 明确 `quest_lines` 的武将 ID 映射基准（若 `premium_general_quests.idgeneral_template` 是原表外键则展示名应取自对应 `general_templates` 名称，若业务目标是明月/赵云线则需说明映射口径并保持 `generalTemplateId` 与实际武将模板一致），补测试断言 `generalName` 与按 `generalTemplateId` 查 `general_templates` 得到的名称一致。

---

### 【P2-7】T6C-2：特训符扣费门禁全等级生效，但扣费提示接口要求 `city-patrol`（Lv5）解锁且前端静默吞错 → Lv1～4 玩家被扣符却无提示

- **位置**：
  - 扣费端点 `apps/server/src/routes/heroes-growth.ts:239-255`：`POST /heroes/:id/training` 的 `preHandler` 仅为 `auth`，`action === 'train'` 无条件跑特训符门禁（`freePerDay: 3` 用完后必须耗符）。
  - 提示数据端点 `apps/server/src/routes/wp12-content.ts`（新增 `GET /wp12/training/state`）：挂的是 `{ preHandler: requireAuthAndUnlock(ctx, 'city-patrol') }`。
  - `city-patrol` 解锁等级：`packages/shared/src/formulas/gameplay-unlocks.ts:141-146` `minLevel: 5`。
  - 前端提示：`apps/client/src/ui/panels/wp9/Wp9HubPanel.tsx:367-373` `wp12Api.trainingState().then(setTalismanState).catch(() => undefined)`，以及 `:482-491` `{talismanState ? (...) : null}`。
- **影响**：Lv1～4 的玩家尚未解锁城市巡查（`city-patrol`），`GET /wp12/training/state` 因未达解锁条件返回 403/拒绝，被 `.catch(() => undefined)` 吞掉后提示条完全不渲染；但他们进入练功房 `train` 时**服务端照样在第 4 次训练要求消耗特训符，不足则直接报 `INSUFFICIENT_RESOURCES`**——玩家看不到任何「今日免费剩余几次、每次耗几张符」的提示就被扣道具/拒绝。与 `TrainingTab` 注释自称的“练功房特训入口展示”不一致。
- **最小修复与验证**：`GET /wp12/training/state` 的门禁改为与练功房训练路由一致的 `auth`（不绑 `city-patrol`），保证凡受特训符门禁约束的玩家都能查到对应提示；补 Lv1 玩家调用 `trainingState` 返回 200 且包含正确 `freeRemaining` 的正向测试。

---

### 【P2-8】T6C-7：大样本抽奖分布测试的统计容忍带误按总样本 `N` 设宽（±620），`ratio=10` 行权重减半仍能通过

- **位置**：`apps/server/src/__tests__/wave6c-guild-lottery.test.ts:334-356`。
- **事实与定量计算**：测试抽取 level 1 奖池（总权重 `total1 = 310`）`N = 31,000` 次，期望命中 `expected = (ratio/310)*31000 = ratio*100`，但容忍带写为 `const tolerance = N * 0.02;` = **`620`**（±2% 的**总样本数**，而非期望值的百分比）。
  - level 1 各行 `ratio` 为 `[100, 40, 20, 40, 40, 40, 20, 10]`（合计 310）。最小行 `id=8` 的 `ratio = 10`，期望 `1000` 次，二项分布真实标准差 `σ = √(Np(1-p)) ≈ 31.1`（正常统计波动 ±3σ ≈ ±93，约期望值的 ±9%）。
  - 测试允许 `observed` 落在 **`[380, 1620]`**——换算回隐含权重：相当于 `ratio` 落在约 **`3.8`～`16.2`** 之间都能通过！也就是说：**`id=8` 的权重即使被错配/错实现减半成 `ratio = 5`（期望观测约 500 次），`|500 - 1000| = 500 ≤ 620` 依然测试通过**；其它行同样可容忍约 ±15%～31% 权重偏差（大权重行 ±6%），注释却写「权重抽奖分布与表一致」。
- **公正说明**：该测试文件中“80 行全部可被抽中（加权区间中点逐一命中）”（`:316` 前半段）与“固定种子确定性”（`seqA` vs `seqB` 以及连抽硬编码序列 `[8,1,3,6,3]`，`:514` 附近）本身是有效测试，能够覆盖很多抽取逻辑错误；本项仅指出**大样本分布拟合这一验收环节（任务单 T6C-7 明确要求“80 行权重抽奖分布与表一致（大样本统计测试 + 固定 seed 快照）”）的容忍带形同虚设**。
- **最小修复与验证**：将每行容忍带改为基于该行期望次数与二项标准差的公式（例如 `Math.max(6 * Math.sqrt(expected * (1 - ratio/total1)), expected * 0.08)`，约 6σ 防随机误报），或直接做卡方拟合优度检验（8 桶自由度 7，显著性水平 α=0.01）；引入一个“把某小权重行 ratio 减半”的对照变异验证该测试确实变红。

---

### 【P2-9】测试与 `// ref:` 门禁反模式：精确 JSX 源码字符串断言、不存在的 ref 路径、ref 指向被测实现或本分支自写文档

按 `docs/AGENTS.md` §5.7（`// ref:` 必须指向冻结契约、原版协议/原表数据或原版 C# 逻辑行号，期望值优先级为原版与契约 > 任务单，禁止从被测实现反推）和 `bugfix-review-loop` §2/§4（测试须覆盖真实风险与验收行为）：

1. **精确 JSX 单行源码字符串断言替代真实可达性验证**（P0-1 的漏检土壤）：
   - `apps/client/src/__tests__/wave6c-capital-monsters-ui.test.tsx:580-581`：`expect(panelSource).toContain('min-h-[44px]')`、`expect(bubblesSource).toContain('min-h-[44px]')`；
   - 同文件 `:599-604`：断言 `sceneSource` 包含精确单行字符串 `'import { CapitalMonstersLayer } from \'./CapitalMonstersLayer\''`、`'<CapitalMonstersLayer monsters={monsters} onSelect={openMonsterPanel} />'`、`'<CapitalMonsterBubbles monsters={monsters} onSelect={openMonsterPanel} />'` 等。
   - 危害：这类断言把代码格式化细节当验收目标（Prettier 把 props 换成多行就会误报失败），却在坐标全部漂出岛外、初始视角全不可见时 25/25 通过——给审查者制造了“3D 接入已验收”的假象。建议改为渲染/行为断言（验证 props 行为、可见性、点击回调打开面板），尺寸门禁也应验证计算样式/渲染 DOM 而非字符串匹配。（注：`wave6c-patrol-ui.test.tsx:821` 的 `not.toContain(token)` 是禁止写死 mock 常量名，性质较轻，仅作提示。）
2. **`// ref:` 路径不存在**：
   - `apps/server/src/__tests__/wave6c-quest-conditions.test.ts:86`：`// ref: data/tables/extracted/device/quests.json（159 条任务）实际引用 40 个 distinct condition_type`——仓库中**不存在** `data/tables/extracted/device/quests.json`（本仓 `data/tables/` 下只有 `art` 和 `seed`；实际对应文件是 `data/tables/seed/quests-parity.json` 与原版 `js-origin/extracted/tables/device/quests.json`）。
3. **`// ref:` 指向被测实现输出或本分支自写文档（循环自证）**：
   - `wave6c-quest-conditions.test.ts:91`：`// ref: docs/plans/wave6c-condition-map.md 分类统计（12 快照 + 25 事件 + 3 不可达）`——`wave6c-condition-map.md` 是本任务自己写的映射文档，拿它当分类常量的 `ref` 权威依据属于自我循环证明；
   - 同文件 `:126`：`// ref: deriveQuestProgress 快照推导值，截断到 target`——直接引用被测函数自身的输出当期望值来源；
   - 以及 P1-5 中 `:278` 把实现里的 `delta=300` 写进 `// ref:` 证明珠宝任务 `COMPLETE`。

**最小修复与验证**：按 §5.7 把 `// ref:` 改为可核对的权威出处（原版 `js-origin/extracted/tables/device/*.json` 具体行 `id` 与字段、`PremiumUI.cs`/`BuildingMonsterScript.cs` 具体行号、`WAVE-6-SCHEMA-CONTRACT.md` 或任务单条目号）；期望值计算写在测试侧独立推导而非调用被测函数自身；删除或改写所有源码字符串包含断言为行为断言。

---

### 【P2-10】T6C-3：好友助战把原版“协助超过 5 次仍可继续协助击杀、仅不再发放资源”错改为抛 `CONFLICT` 禁止开战，错误提示文案与实际行为自相矛盾

- **位置**：`apps/server/src/services/wave6c-capital-monsters.ts:851-855`：
  ```ts
  const assistsBefore = await readAssistsToday(tx, playerId, friendId, dateKey);
  if (assistsBefore >= dailyLimit) {
    throw appError('CONFLICT', '今日协助击杀次数已达上限，不再获得奖励', { code: ASSIST_DAILY_LIMIT });
  }
  ```
  以及 `data/tables/seed/wave6c-capital-monsters.json` `friendAssist`（`dailyLimit: 5`，`notes` 引用原版文案 `20186` 并自注“最多发起 5 次协助，超限拒绝”）。
- **原版真源核对**：
  - `js-origin/extracted/tables/device/texts.json` id **20186** 原文：**`协助降妖超过5次，不再获得资源。`**（注意：说的是“不再获得资源”，不是“不能再协助战斗”）。
  - 原版流程（`BuildingMonsterScript.cs`）：
    - `cs_friend_monster_battle`（L370-375）直接 `Send(1217, CSFriendMonsterBattle_0x4C1)` 发起战斗请求，`sc_friend_monster_battle_0x4C1`（L378-427）中真正进入战斗走 `battleUI.setReport(...)`，回包里只有 `result/report/cooldown` 等字段（`SCFriendMonsterBattle_0x4C1.cs` ProtoMember 1～8，无奖励列表）；
    - 战斗结束统一由 **`BattleEnd(SCBattleEnd_0x408 pkt)`**（L428-466）处理：当胜利且为好友怪（`pkt.iswin && pkt.idfriend != 0`）时，若 **`pkt.bonuses == null`** 则设 `msg = load_str(20186u)`（即“协助降妖超过5次，不再获得资源。”），**否则**遍历 `pkt.bonuses.bonuses` 弹奖励列表；紧接着**无条件执行** `buildingMonster.killer_name = Global.character_.name; buildingMonster.idkiller = Global.character_.id;` 清除冷却并 `Global.character_.monster_assist_count++`（L457-464）——**超过奖励次数后战斗照常发生、怪物照常被打死（只是服务端下发 `bonuses = null` 不发奖励并提示 20186）**。
- **6C 偏差与自相矛盾**：6C 在战斗开始前遇到 `assistsBefore >= 5` 直接 `throw CONFLICT` 拒绝开打——好友想帮忙把那只怪打死都做不到；抛出的错误文案却还写着“不再获得奖励”（与 notes 里的原版文案一致），**提示语义是“仍能打但没奖励”，实际行为却是“不让你打”**。这也违反了 `bugfix-review-loop` §2 需求边界「不得无依据引入拒绝条件、改变失败和默认行为」（任务单 T6C-3 第 4 条要求按原版 `0x4C1` 语义查证实现，6C 注释 `:843` 对 `result=1` 的解释也与原版 L388-398 不符，原版 `result==1` 与 `result==2` 均为弹提示的非战斗分支，正常战斗走 `battleUI.setReport`）。
- **补充说明（不列为违规）**：按好友维度 `(player_id, friend_id, date_key)` 计数是冻结契约 `WAVE-6-SCHEMA-CONTRACT.md:55` 明确规定的主键与列，6C 遵循契约建表/写入是对的；但查询“今日已达奖励上限”时若希望贴合文案 `20186`“协助降妖超过5次”的全局含义，可在既有表上用 `SELECT COALESCE(SUM(assists),0) FROM player_friend_monster_assists WHERE player_id = ? AND date_key = ?` 汇总（不用改表结构），否则当前“每个好友各 5 次”在 5 个好友时一天可协助 25 次、领 25 份协助奖励（奖励公式 `computeRewards` 与房主清剿奖励同式且发给协助者，原版 `BattleEnd` 胜利分支确实把 `bonuses` 奖励列表弹给协助者本人——所以“协助胜利奖励归协助者”本身有原版依据，本报告**不**把奖励发给协助者当 bug）。此外原版奖励以 `SCBattleEnd` 异步回包下发，6C 采用同步 REST 结算属本仓 REST 架构的合理适配，不作为缺陷，但**超上限处理分支**应按原版改为“仍可协助战斗获胜但 `rewards: []` 且明确返回已达奖励上限提示，或直接让房主侧奖励归属清晰区分”，由产品确认后统一。
- **最小修复与验证**：按原版行为在达到奖励次数上限后仍允许发起并完成协助战斗（胜利可击杀好友怪但 `rewards` 为空并返回明确“不再获得资源”提示与 `rewardBlocked` 状态标识），或者若产品决定采用“达上限禁战”规则，则修改提示文案为真实的“已达协助次数上限”，修正 `notes` 与任务附录依据，消除“文案说只不给奖励、接口却拒绝”的自相矛盾。测试补“第 6 次协助的实际行为与返回提示一致”用例。

---

## 四、三视角补充小结（正确性 / 简化 / 设计适配性与需求边界）

- **正确性视角**：两处核心阻断（P0-1 坐标与面板入口、P0-2 末步钱包恒 0 且无 `gold_cost`）和跨系统消费账本污染（P1-1）全部由确定性代码路径与可复现计算证实，不依赖运行时机运气；P1-2/P1-3/P1-5/P1-6 涉及资产、奖励次数、任务进度与账目一致性，属于必须修完并正反验证的实质缺陷。并发问题集中在 `consumeTrainingTalismanGate` 的锁前读写（P2-2）；其它新玩法（如军团抽奖 `guild_lottery_draws` 原子扣减、许愿树浇水/召唤扣次、Boss 伤害）的并发与幂等在自带测试和代码走查中未发现新的实质阻断。
- **简化视角**（对应 `bugfix-review-loop` §2/§3 清理无消费方复杂度与重复能力）：
  - `SNAPSHOT_DERIVED_CONDITION_TYPES` 导出数组在生产代码零引用（仅测试 import 自证），`EVENT_DRIVEN_CONDITION_TYPES` 分支只是改写后的 `return 0`，应删除或改为真正被逻辑消费的映射表驱动（P1-6）；
  - `trainingTalisman.practiceReward` 无发放逻辑、无 UI 消费方，应删（P2-4）；
  - T6C-8 在已有 WP21 `handlePremiumQuestAction` 之上重复造平行推进与领奖状态机，是可安全归并的重复能力（P1-3，归并前提是保留任务要求的明月/赵云线产品形态且不再重复发奖）。
- **设计适配性与需求边界视角**（对应 `bugfix-review-loop` §2 需求边界检查）：
  - 巡查未购默认被强加每日 1 次上限（P1-4）——无契约依据缩小既有玩法自由度；
  - 好友助战达奖励上限后被直接拒战（P2-10）——把原版“不发资源但仍可协助”改成拒绝条件，与自身提示矛盾；
  - T6C-8 把 `PROGRESS` 只读活动进度类型当成 `wp7` 钱包货币扣减（P0-2）——违背共享 treasure 规格中 `PROGRESS` “不可作为交易项”的既有设计约束，又自造 `premium_quest_points` 跨线/跨系统扣减竞争；
  - `guild-tasks` 丢 `resetPeriod` 字段（P2-3）——削弱 D4 拍板的配置表达能力。

---

## 五、实测验证证据（严格串行、未并发跑门禁）

按 `docs/AGENTS.md` §5.6「禁止 typecheck / test / build 并发，必须单包串行且 `--maxWorkers <= 10`」执行。所有日志写入仓库外 `%TEMP%\wave6c-audit-gates\`，不污染 worktree Git 状态。`@js/shared` 的 `package.json` 指向 `./dist`，因此先单独执行 `shared` build（只产生 gitignored 的 `dist/` 编译产物），再严格单包串行跑后续命令。

| 顺序 | 包 / 命令 | 结果 | 说明 |
| --- | --- | --- | --- |
| A | `@js/shared` `build` | 通过 | 生成 gitignored `dist`（`package.json` `main`/`types` 指向 `./dist`），未改源码 |
| B1 | `packages/shared` `typecheck`（`tsc -p tsconfig.json --noEmit`） | exit 0 | 单包串行 |
| B2 | `apps/server` `typecheck` | exit 0 | 单包串行 |
| B3 | `apps/client` `typecheck` | exit 0 | 单包串行 |
| C1 | `packages/shared` 全量 Vitest（`--maxWorkers=10`） | 全绿通过 | 单包串行 |
| C2 | `apps/server` 全量 Vitest（`vitest run --maxWorkers=10`） | **72 files passed / 1 skipped（共 73）；482 tests passed / 4 skipped（共 486）；0 failed** | Duration **750.68s**（墙钟约 754.9s），与分支自审报告第 28 行的服务端数字完全一致 |
| C3 | `apps/client` 全量 Vitest（`vitest run --maxWorkers=10`） | **89 files passed / 2 failed（共 91）；610 tests passed / 2 failed（共 612）** | Duration **268.80s**；失败的 2 个均经核实非 6C 代码回归（见下） |

**客户端 2 个失败项的独立归因（按 `bugfix-review-loop` §4「只有证明与本次改动无关后才能作为基线问题单独报告」）**：
1. `src/__tests__/ws.test.ts > WebSocket 断线重连与心跳 > 异常断开后按退避重连并复位重试计数` → `ReferenceError: CloseEvent is not defined`（`ws.test.ts:32` `new CloseEvent('close')`）。
   - **单独串行复跑验证**：全量测试结束后单独执行 `pnpm exec vitest run src/__tests__/ws.test.ts --maxWorkers=1`，结果仍为 `1 failed / 2 passed`，同样报 `CloseEvent is not defined`。
   - **与 6C 无关证明**：`git diff --name-only main...HEAD -- apps/client/src/__tests__/ws.test.ts apps/client/src/net/ws.ts apps/client/vitest.config.ts apps/client/package.json` **为空**——被测实现、测试文件、测试配置与依赖声明相对 `main` 零改动；运行环境为 Node **v22.23.2**（Node 环境全局无 DOM `CloseEvent` 构造器）。属**基线环境性问题**。
   - 对比：分支自审报告第 29 行写客户端 `--maxWorkers=4` 为 `91 passed (612 passed)`，在当前本机 Node v22.23.2 环境下即使单 worker 跑该文件也必现失败——自审的客户端测试环境或记录与当前环境不一致（不影响本次对其代码问题的判断）。
2. `src/__tests__/wave-a2-vfx-sfx.test.ts > 所有已内置 VFX 资产...GLB 与紧凑 meta 成对存在` → 全量 10 worker 满载时 `Test timed out in 5000ms`（`collect` 阶段累计 2024s，机器同时运行其它服务负载较高）。
   - **单独串行复跑验证**：紧接着单独执行 `vitest run src/__tests__/wave-a2-vfx-sfx.test.ts --maxWorkers=1` → **16 tests 全部通过（16/16 passed）**，该条测试单独用时约 **1997ms**。属**并发满载下的偶发超时**，非代码或资产缺失。
3. **分支内 6C 自带的全部测试在两个包的全量运行中均通过**（`wave6c-patrol*`、`wave6c-guild-*`、`wave6c-capital-monsters*`、`wave6c-boss-and-premium-ui`、`wave6c-quest-conditions` 等全绿）——再次印证核心风险不是测试红，而是**测试未覆盖真实玩家路径或把错误实现反锚定为预期**。

**工作区卫生核验**：审查结束 `worktrees/wave-6c` 的 `git status --porcelain=v1` 输出为空（0 业务代码修改、0 未跟踪源码残留、0 提交）；本报告按 `docs/AGENTS.md` §3.1 落在 `E:\google\workspace\js\js-next\audit\bugs\`（主仓审计目录），未覆盖该目录已有的其它未跟踪审计文档。

---

## 六、核对通过项（确认做对的方面，避免修复时误伤）

1. **冻结边界与迁移契约合规**：未修改任何迁移 SQL（SQLite `drizzle` / PG `drizzle-pg`）、未改 `meta/_journal.json`、未改 `schema.sqlite.ts`/`schema.pg.ts` 表定义；消费的是契约预置的 6C 11 张表与 `wave6c-guild-city.schema.ts`（`player_friend_monster_assists` 确在 `WAVE-6-SCHEMA-CONTRACT.md:55` 清单内，PK `(player_id, friend_id, date_key)` 合规）。未触碰任务单禁改的 6A/6B 服务、路由或面板文件；`routes/index.ts`（+10）与 `ModalHost.tsx`（+9）均为最小必要追加注册。
2. **原表数据保真与 ZigZag 正确**：
   - `wave6c-premium-quests.json` 的 `premium_quests` 9 行与原版 `premium_quests.json` 逐字段 0 差异；`premium_general_quests` 2 行、`premium_purple_gens` 3 行、`premium_quest_news` 均导出；`guild_lotterys` 80 行原表导出完整保留 `ratio` 与 `level`；
   - `buyPatrolSlots` 原样保留原表 `slot = 2/4/6/8`（正确以原表优先于任务单括号误写的“4”）；
   - `building_monsters` / `building_monster_types` 原始字段值照搬未篡改（错的是前端坐标系直接使用方式，不是数据造假）；
   - `questTargetFromCondition` 的 `ceil(condition_param1 / 2)` 是正确的 **ZigZag 解码**（10000→5000 对应“5000 钱币”、6→3 对应“3 次攻城”、2→1 对应“1 个珠宝”，与 `desc_condition` 完全一致），不是 bug。
3. **局部功能与工程实现达标的部分**：
   - 新面板 3D 战报回放接入既有真实管线 `openReportReplay`（`CapitalMonstersPanel`、`Wp13BossSection`、`Wp12ContentPanel` 巡查回放均走既有 `BattleReport` / 回放接口而非假回放）；
   - 黑市 `buyBlackMarketOffer` 外层 `buyMystery` 先 `findByIdForUpdate` 锁玩家行、先查 `requestId` 幂等回放（`idempotentReplay`）再进黑市分支，触发与货架同 seed 可复现，日切时 `ensureMysteryState` 同步刷新 `rollSeed` 与 `dateKey` 限购计数（无跨日重置错配）；
   - 同盟任务 `claimGuildTask` 通过 `getGuildStateTx` 读取表驱动 `stateBefore.tasks`（自定义行能进入列表），领奖走 `grantClaim` 账本幂等（首次发奖、重复领取拒绝、账本仅 1 条），内置 4 条逐字段对齐原硬编码行为；
   - 军团抽奖测试包含 80 行加权区间中点逐一命中与固定种子确定性断言（有效部分应予保留，仅需修 P2-8 的大样本容忍带）。
4. **不可达标注中合理的部分**：type 66（`tutorial`）在 js-next 服务端确无 `CSTutorialFinish_0x111` 引导完成协议与状态，`wave6c-condition-map.md:61` 给出了对应原版协议与表证据，符合任务单“原版废弃/不可达并给出证据”的豁免口径；type 5（`cost_relic` 文物古籍）目前 js-next 无师门/国家古籍捐献业务入口，标不可达可暂接受（建议把证据从只引 `chargeRewards` 改为说明捐献接口与古籍资源钱包现状）。因此这两项不作为误报，唯一明确错标的是 type 39。

---

## 七、已排除的误报（审查过程自查后撤回，供后续复审避免重复踩坑）

1. **误以为 `questTargetFromCondition` 把目标减半算错**：原表 `condition_param1` 是 protobuf ZigZag 编码（奇偶位），`/2` 解码正确。
2. **误以为 `premium_quests` 有 18 行 / `premium_purple_gens` 是武将模板字段**：早前误用不存在于当前仓库的 `data/tables/extracted/...` 路径印象产生了混淆，实查 `js-origin` 与种子后确认 `premium_quests` 为 9 行（`id` 2,4,...,18），`premium_purple_gens` 字段为 `{num, type, amount}`。报告中所有引用均已重新用真实磁盘文件复核。
3. **误以为 `buyPatrolSlots` 的 `2/4/6/8` 应改成 `1/2/3/4` 或最大 4**：原表就是 2/4/6/8，任务单括号注“4”有误，§5.7 规定原表优先。
4. **误以为 `player_friend_monster_assists` 是分支私建契约外表**：实查在 `0029`/`0027` 预建迁移与契约第 55 行清单内。
5. **误以为 WP21 从不扣 `premium_quest_points` 钱包积分**：最初用单行正则 `trySpend\(.*PREMIUM` 漏匹配了多行格式化调用；实读 `hero-systems.ts:2715-2722, 2910-2917` 确认 WP21 在 `points` 条件领取时确实也 `trySpend` 该积分。故本报告只将“两套平行线竞争同一积分钱包并重复领同表奖励”作为问题（P1-3），不声称“WP21 把积分当只读累计值”。
6. **误以为抽奖容忍带 ±620 会导致小权重行 0 命中也能通过**：实算 level 1 最小权重 `ratio=10` 期望为 1000 > 620，0 命中会失败；故只报告“容忍带过宽导致权重减半级误差也能通过”（P2-8）。
7. **误以为极限操作相机也绝对看不到怪物**：经真实 `CameraRig` 参数域网格枚举证实极端贴边拉远可瞥见远景点，因此报告只主张“初始与常规视角 0/5 可见、模型漂在岛外虚空且无直达 UI 入口”（P0-1 的真实成立部分）。

---

## 八、建议修复顺序与复审门禁清单（可直接交给修复方）

1. **第一批（先修经济漏洞与两个 P0 阻断）**：
   - P1-1：停止向 `player_consume_ledger` 写 `practice/copper/item` 非元宝金额，并给 `consumeStatsInTx` / `buildWallet` 加 `spendKind='gold'` 过滤；先补“兑换特训符不增加 `consumeUnits`”的红转绿测试。
   - P0-2：修正 `254`/缺省进度的真实读取源（接 WP21 `wp9.quests` 进度或评审确认的进度源），去掉对 `premium_quest_progress` 钱包的 `trySpend`；删除测试中的 `grantCurrency` DB 直充，用真实玩法接口走通明月、赵云两条线通关和领奖。
   - P0-1：做原版刷新点到本仓浮岛 `layout.ts` 范围内的坐标映射与角度转弧度；注册 HUD/`ModalHost` 直达入口并补好友面板「助战」入口；把源码字符串测试换成从 `CapitalScene` 点击打开面板的测试与初始视角可见性断言。
2. **第二批（修 P1 经济与任务逻辑）**：P1-2（紫将里程碑按原版逐档与账号级去重）、P1-3（与 WP21 `premium_quests` 链路归并或按原表行去重发奖）、P1-4（恢复未购玩家默认巡查行为）、P1-5/P1-6（撤掉/纠正同盟捐献错埋点、接通 type 39 历练兑换上报并修正分类测试断言，取消自证常量）。
3. **第三批（P2 契约、并发、UI、文案与测试门禁）**：按 P2-1～P2-10 顺序逐项处理；重点同步删除 `practiceReward` 死配置与任务 2006 虚假来源文案、补齐 `resetPeriod` 与 `date_key` 契约格式、统一特训符接口解锁门槛、收紧抽奖分布容忍带。
4. **复审硬门禁（修复方必须满足，避免第三次“全绿但 BLOCKED”）**：
   - 所有货币扣费、奖励与任务进度断言必须有指向原版表 `id/字段`、原版 C# 行号或契约条款的相邻 `// ref:`，禁止引用被测函数返回值或本分支自写说明文档；
   - 新增验收必须**正反成双**且走真实可达路径（HTTP 路由 / UI 交互）——禁止用 `repos.wp7.currencies.add` 直接写钱包或绕过门禁接口直调底层 service 来冒充“玩家达成条件”；
   - 禁止新增源码字符串 `toContain` 类断言替代行为断言；
   - 修复完成后严格单包串行跑 `shared` build、`shared/server/client` 三包 `typecheck` 与三包全量 Vitest（`--maxWorkers=10`），并对基线 `ws.test.ts` 环境失败单独用 `main` 同环境基线说明归因，如实记录实测结果，不得把环境失败静默略过后宣称全量绿。
