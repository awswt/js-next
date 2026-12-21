# P8 全局 UI 系统性重构 · 任务落地方案与 DSH 执行手册

| 字段 | 内容 |
| --- | --- |
| **文档 ID / 版本** | `P8-UI-001` / `v1.0` |
| **日期** | 2026-12-20 |
| **状态** | 方案定稿 → 交由 DSH 按批次执行 |
| **代码仓库与基线** | `E:\google\workspace\js\js-next`（`main @ fea879f`，已合入并推送 `feat/p7-5-data-wiring-supplement`） |
| **建议开发分支** | `feat/p8-global-ui-redesign`（从 `main @ fea879f` 切出） |
| **改造范围** | `apps/client/src/ui/` 全局 UI 底座、主城 HUD（含底部正中区域）、全部核心玩法面板与弹窗 |
| **视觉上位规范** | [`ART_DIRECTION.md`](./ART_DIRECTION.md)（D9 原神/璃月式清透二次元东方幻想规范） |

---

## 0. DSH 接手须知与执行红线（开工前必读）

1. **禁止触碰的边界**：
   - **不修改** `packages/shared` Schema 字段、`apps/server` 业务接口契约、`data/tables/extracted/` 只读基线。
   - **不破坏** 既有业务主链路（推图 → 战前剧情 `ScenarioOverlay` → 布阵 → 战斗 → 扫荡/回放；建筑升级与收菜；武将升级/突破/3D 预览；抽卡；P7 神器/宝石/符文/通天塔）。
2. **视觉与材质红线**：
   - 彻底停止新建 `P5Card` 四边重框套娃；禁止“边框卡片里再套边框卡片”。
   - 严禁出现原生浏览器 `<input type="checkbox">` / `<select>`，统一使用新版 `ui/kit/ToggleSwitch` 等手游控件。
   - 严禁使用 `transition-all` / `transition: all`，仅允许对 `transform`、`opacity`、`border-color`、`background-color` 做明确过渡（`160–240ms`，`cubic-bezier(0.22, 1, 0.36, 1)`），并尊重 `prefers-reduced-motion`。
3. **排版与移动端横屏红线**：
   - 清除 `9px / 10px` 蚂蚁字；正文字阶锁定三档：**大标题 18–22px（衬线） / 核心数值与正文 14px（无衬线 `tabular-nums`） / 辅助说明 12px**。
   - 所有高频交互按钮触控热区 **≥ 44×44px**，每屏主行动键（Primary CTA）**≥ 52px**。
   - 所有容器遵守 `hud-safe` 安全区，在 `1280×720` 与 `844×390` 横屏下做到 **零横向溢出**（`scrollWidth <= clientWidth`）。
4. **测试锚点兼容**：
   - 保留或平滑兼容既有核心 `data-testid`（`campaign-panel`、`stage-detail`、`gameplay-menu-toggle`、`p7-pve-towers-panel`、`p7-hero-selector`、`formation-panel` 等）；若因合并不再存在旧入口（如 `MorePanel` / `RosterPanel`），同步更新对应单测与路由重定向。
5. **分批门禁纪律**：
   - 严格按 **Batch 0 → Batch 1 → Batch 2 → Batch 3 → Batch 4** 顺序推进；每批次完成后必须通过 §4 的全量回归门禁，禁止跨批次积压报错。

---

## 1. 全仓“表格化 / 后台化”界面排查清单

| 所属模块 | 源码文件（`apps/client/src/` 下） | 当前核心问题 | 优先级 |
| --- | --- | --- | --- |
| **全局公共外壳** | `ui/phase5/kit.tsx`（`P5Shell` / `P5Card` / `P5Chip`） | 36px 顶栏 + 28px 胶囊页签 + 深黑厚框卡片套娃，把所有玩法锁死在 Web 后台表单范式 | **P0（根源）** |
| **主城底部正中间 & HUD** | `ui/hud/HudRoot.tsx`、`BottomNavBar.tsx`、`GameplayMenuDock.tsx`、`MorePanel.tsx` | 底部正中 32px 矮小 4 格扁平栏压在 3D 浮空岛正中轴；低于 44px 触控红线；「仙城」为死按钮；「征战」无主角重心；`MorePanel` 与右侧抽屉重复 | **P0** |
| **征战天下** | `ui/panels/CampaignPanel.tsx`、`campaign/StageSidebar.tsx`、`StageDetailPane.tsx` | 典型 Master-Detail 后台两栏表（左 39% 堆 3 层过滤条 + 关卡列表），右侧把章节大地图压扁成 64px 细条，下方铺 2/3 列敌将方框与 2 列奖励格 | **P0** |
| **武将养成 / 图鉴** | `ui/panels/HeroStagePanel.tsx`、`ui/panels/RosterPanel.tsx` | 双重入口分裂；`HeroStagePanel` 右侧用厚重 `game-panel` 套 `grid-cols-3` 六格灰框；`RosterPanel` 为纯左列表 + 右属性格后台页 | **P0** |
| **神兵行囊（装备）** | `ui/panels/EquipmentPanel.tsx` | 上方 4 列槽位盒 + 原生 `<input type="checkbox">` + 下方 3 列大卡片列表，像电商 SKU 管理后台 | **P0** |
| **星灵 / 护符 / 科技** | `ui/panels/GrowthPanel.tsx` | 星灵星座被画成 `grid-cols-3` 等大卡片网格（每卡塞一个按钮），毫无星盘美感；护符/灵兽/科技均为左右分栏表 | **P1** |
| **神器 / 宝石 / 符文** | `ui/panels/p7/ArtifactGemRunePanel.tsx` | 骨架仍为 `38% / 62%` 左列右格，宝石背包为 `grid-cols-4` 分页文字表格 | **P1** |
| **通天降魔录** | `ui/panels/p7/PveTowersPanel.tsx`、`pve-towers-parts.tsx` | `31% / 69%` 左栏 5 段切换 + 垂直层数列表 + 右栏文字详情，缺少攀登/讨伐的空间感 | **P1** |
| **神将榜 / 实时 PVP** | `ui/panels/ArenaPanel.tsx`、`ui/panels/PvpPanel.tsx` | 3 列对手卡片 + `border-b` 逐行堆叠的 Excel 式排行榜；PVP 为居中灰框表单 + 胶囊栏 | **P1** |
| **社交 · 日常大杂烩** | `ui/panels/SocialPanel.tsx` | 聊天、签到、福利、迷宫、押镖、答题、洞天/帮派 7 个无关玩法硬塞进同一个 7-Tab 弹窗 | **P1** |
| **建筑详情弹窗** | `ui/panels/BuildingModal.tsx` | 居中弹出两栏卡片 + `<dl>` 键值对表格，遮挡被点击的 3D 建筑 | **P2** |

---

## 2. 统一视觉与空间范式（Liyue-Lite Design System）

### 2.1 三层材质纪律
- **L0 舞台层（Stage）**：3D 场景 / 角色立绘 / 沙盘地图 / 星空星盘，**占视口 60%–100%**，永远是视觉主角。
- **L1 轻雾浮层（Scrim / Glass）**：`rgba(16, 24, 40, 0.42)` + `backdrop-filter: blur(14px)`，**仅用单侧 1px 渐变暖金线（底线或左侧线）** 分隔，禁止四边厚重封闭框。
- **L2 焦点操作层（Action Pill / Seal）**：每屏最多 **1 个** 高饱和鎏金印章/斜切主行动键（Primary CTA），其余切换统一用 **纯文字 + 亮金下划线** 或 **圆形图标切换器**。

### 2.2 四大空间范式（全站界面必须归入其一）
1. **范式 A · 全屏沉浸舞台**：主城 HUD、武将殿、聚贤招贤、星灵星盘（视觉主体居中 + 左侧无框竖排页签 + 右侧无框数值列）。
2. **范式 B · 交互沙盘 / 路径图**：征战天下、通天塔、押镖、秘宝迷宫（地图/高塔/路线 100% 铺底，发光节点分布路径上，点击右侧滑出轻量抽屉）。
3. **范式 C · 中心检视台**：神兵装备、神器/宝石/符文、九宫格布阵（人物剪影/兵器台/宝石圆盘/3×3 符文阵直观槽位 + 右侧纯净图标网格 + 悬浮对比卡）。
4. **范式 D · 剧场对决 / 贴边浮窗**：神将榜、实时 PVP（左右 VS 对峙构图）；世界聊天、建筑详情（贴边 320px 半透明抽屉，不遮挡 3D 主城）。

---

## 3. 分批次施工任务清单（Batch 0 → Batch 4）

### Batch 0：统一轻透 UI 底座（`apps/client/src/ui/kit/`）
**目标**：建立全站唯一轻透组件底座，后续所有 Batch 均基于此构建，冻结 `ui/phase5/kit.tsx` 新建使用。

- **新建文件**：
  1. `ui/kit/StageShell.tsx`：全屏舞台容器（透明顶栏、安全区 `hud-safe`、单行标题 + 纯文字亮金下划线页签 + 48px 返回/关闭键 + 资源读数槽）。
  2. `ui/kit/FloatingDrawer.tsx`：贴边半透明滑出抽屉（`side: 'left' | 'right'`，宽 `320–360px`，支持 Esc 与点击遮罩边缘关闭，180ms 缓出）。
  3. `ui/kit/StatLine.tsx`：无框属性行（左标签 12–13px + 右 `tabular-nums` 14–15px 数值 + 可选绿色/红色对比增量 + 1px 渐变暖金底线）。
  4. `ui/kit/SealButton.tsx`：主行动鎏金按钮（`variant: 'primary' | 'secondary' | 'ghost'`，高度 ≥ 44px，主按钮 ≥ 52px，内建 loading 态与触控微压 `active:scale-[0.96]`）。
  5. `ui/kit/ItemSlot.tsx`：统一正方形物品/装备/宝石图标槽（品质光边、`+强化等级`、数量角标、选中态暖金流光边）。
  6. `ui/kit/ToggleSwitch.tsx`：手游鎏金拨动开关（替代原生 checkbox，44px 触控热区）。
  7. `ui/kit/index.ts`：统一导出入口。
- **验收**：`pnpm -r typecheck` 全绿，组件支持键盘聚焦与 `prefers-reduced-motion`。

---

### Batch 1：主城底部正中间清空 & 非对称 HUD 重构（P0）
**涉及文件**：
- 修改：`ui/hud/HudRoot.tsx`、`ui/hud/BottomNavBar.tsx`、`ui/hud/GameplayMenuDock.tsx`、`ui/hud/gameplay-menu-data.ts`、`ui/overlays/ModalHost.tsx`
- 下线/重定向：`ui/panels/MorePanel.tsx`（路由 `more` 改为触发新版右侧快启抽屉）
- 同步测试：`__tests__/gameplay-menu.test.tsx`、`stories/BottomNavBar.stories.tsx`、`stories/HudStage.stories.tsx`

**改前 vs 改后规格**：
- **主城底部正中间**：
  - 改前：居中悬浮 32px 高的 4 格扁平条（`仙城 | 武将 | 征战 | 灵囊`），压在 3D 浮空岛正中轴。
  - 改后：**彻底清空底部正中央**，仅保留极淡底部暗角渐变托底，把 80%+ 屏幕中心与底部中轴完整还给 3D 浮空仙城。
- **右下角“黄金拇指弧区”**：
  - 最右下角：超大圆形/菱形鎏金主入口 **「征战」**（`64×64px`，外圈带当前主线进度弧环与微光），作为全屏唯一最高视觉焦点。
  - 「征战」左侧横向轻浮排布 **4 枚无框圆形图标键**：`武将`、`布阵`、`神兵`、`聚贤`（触控区 ≥ `48×48px`，仅圆形轻雾图标 + 带描边投影 2 字短名，零厚重底框）。
  - 「一键收菜」改为 **上下文动态浮标**：仅当 `pendingTotal > 0` 时在「征战」正上方轻盈浮现，收取完毕后自动收起。
- **左下角**：
  - 保留极简圆形「回正视角」按钮（`44×44px`）+ 「世界聊天迷你一行条」（半透明显示最新一条世界消息，点击直接滑出左侧聊天抽屉）。
- **右侧玩法快启抽屉**：
  - 重构 `GameplayMenuDock` 为按 **「历练 / 竞技 / 社交」** 分组的轻量半透明滑出抽屉（收纳通天降魔、星灵科技、神器符石、神将榜、实时 PVP、仙缘礼册、GM 台等），彻底消除与 `MorePanel` 的入口重复。

---

### Batch 2：核心高频界面重构 — 征战天下 + 武将殿合一（P0）

#### 任务 2A：征战天下（`ui/panels/CampaignPanel.tsx` + `ui/panels/campaign/*`）
- **改前**：左侧 39% 表格侧栏（篇章 + 章节 Tab + 关卡行）+ 右侧 64px 压扁地图条 + 敌将灰框网格 + 2 列奖励盒。
- **改后（范式 B · 全屏沙盘行军图 + 右侧滑出战前简报）**：
  1. **100% 全屏章节大地图**（`getChapterMapUrl(currentChapter.chapter)`）铺满视口，带轻微边缘暗角与星尘氛围。
  2. 地图上按 SVG 虚线行军路线渲染当前章 **6 个可点击发光关卡节点**（预设优雅的 S 型/弧形坐标模板，区分：已通金星、当前关呼吸烽火、Boss 关红金将旗、未解锁半透云雾）。
  3. 底部悬浮极简 **章节卷轴导航条**：左/右切章箭头 + 当前篇章/章节名 + 「当前进度」一键跳转键 + 章节快速选择浮层。
  4. 点击任意关卡节点后，右侧滑出 `FloatingDrawer`（宽 `340px` 战前简报）：
     - 顶部：关卡名、难度标、三星进度、推荐战力对比；
     - 中部：**横向紧凑敌将头像条**（头像 + 职业/Boss 角标 + 血/攻精简数值，取代 2/3 列大灰框）；
     - 下部：首通/常规掉落图标行；
     - 底部固定操作栏：「布阵」次键 + 「扫荡/回放」图标键 + **「出征」鎏金主按钮**（保留 `ScenarioOverlay` 战前剧情触发逻辑）。

#### 任务 2B：武将殿合一（`ui/panels/HeroStagePanel.tsx` 吸收 `ui/panels/RosterPanel.tsx`）
- **改前**：`HeroStagePanel` 与 `RosterPanel` 双重入口分裂；属性区均为 `grid-cols-3` 六格灰框，右侧套厚重 `game-panel`。
- **改后（范式 A · 唯一全屏沉浸武将舞台）**：
  1. **全屏阵营星轨舞台**：角色立绘 / 3D 可旋转模型居视口中央 55% 区域，支持左右手势切换武将。
  2. **顶部横向头像胶片带**：正方形切角头像 + 阵营底光 + 上阵绿玉角标；右侧新增 **「全量图鉴 / 筛选」按钮**，点击滑出左侧/全屏图鉴筛选抽屉（支持按阵营、品质、已拥有/未拥有过滤全量 395 将与模型品鉴，完整承接原 `RosterPanel` 图鉴能力）。
  3. **左侧无框竖排文字页签**：`总览` / `装备` / `绝技` / `突破` / `传记`（纯文字 + 暖金菱形指示点，无边框箱体）。
  4. **右侧通透悬浮数值列**：彻底移除 `game-panel` 厚框与 `grid-cols-3` 六格灰框，改用 **6 行 `StatLine`**（生命、攻击、防御、速度、暴击、暴伤 + 战力顶行），底部固定 **唯一鎏金主按钮**（升级 / 升星突破）。
  5. **路由收敛**：`ModalHost.tsx` 中原有 `roster` 类型统一重定向打开 `HeroStagePanel`（可带默认展开图鉴抽屉参数），标记并下线旧 `RosterPanel.tsx`。

---

### Batch 3：深度养成去表格化 — 装备 / 神器 / 星灵 / 通天降魔（P1）

#### 任务 3A：神兵行囊 & 神器符石（`EquipmentPanel.tsx`、`p7/ArtifactGemRunePanel.tsx`）
- **EquipmentPanel（范式 C · 中心检视台）**：
  - 左侧：当前选中武将半身立绘/剪影 + **4 个环绕式 `ItemSlot` 物理槽位**（武器、护甲、饰品、坐骑），点击槽位自动筛选右侧对应部位，顶部提供「一键装备」；
  - 右侧：纯净正方形装备图标网格（仅显示图标、品质光边、`+强化等级`、已穿戴角标）；
  - 选中单件装备时展示底部/侧边悬浮对比卡（用 `StatLine` 绿/红箭头标出战力差值 + 强化 / 洗练 / 穿戴按钮）；
  - 将原生 `<input type="checkbox">`（洗练锁定首条词条）替换为 `ToggleSwitch`。
- **ArtifactGemRunePanel（范式 C）**：
  - 宝石镶嵌页签重构为 **可视化宝石孔位圆盘**（点击圆盘孔位直接从右侧纯净图标格选宝石嵌入/摘除），消除 4 列分页文字表格；保留既有 `data-testid="p7-hero-selector"` 与全套业务操作。

#### 任务 3B：星灵科技 / 护符 / 灵兽（`GrowthPanel.tsx`）
- **星灵（范式 A/B · 可交互星盘星轨图）**：
  - 彻底移除 `grid-cols-3` 星灵大卡片网格；改为全屏深邃星穹底图 + **SVG 发光星座连线图**，每个星位为可点击发光星点（已点亮暖金光晕、可点亮呼吸脉冲、未解锁暗星尘）；
  - 点击任意星点在右侧滑出轻量 `FloatingDrawer` 展示当前阶数、词条加成与唯一「点亮」主按钮。
- **护符与灵兽**：改为居中轮播展示台 + 右侧 3 行精炼 `StatLine` 与装备/升级按钮，告别左右表单。

#### 任务 3C：通天降魔录（`p7/PveTowersPanel.tsx`、`pve-towers-parts.tsx`）
- **通天塔（范式 B）**：左侧改为 **竖向发光古塔阶梯缩略轴**（高亮当前层与每 5 层 Boss 节点），中央展示守关 Boss 半身立绘 + 推荐战力对比条 + 掉落图标，底部单键「登塔挑战 / 一键扫荡」。
- **封魔 / 试炼**：改为 **3 张并排竖向“悬赏令”大卡**（带 Boss 裁剪图、倒计时/剩余次数、奖励与直接开战按钮），无需左右来回翻查。

---

### Batch 4：竞技对峙、社交拆解、建筑抽屉与收官清理（P1–P2）

#### 任务 4A：神将榜 & 实时 PVP（`ArenaPanel.tsx`、`PvpPanel.tsx`）
- **神将榜（范式 D）**：演武场背景 + 同屏横向排布 **3 位可挑战对手的立绘底座卡片**（排名徽章 + 主力将立绘 + 战力对比 + 单键「挑战」）；原 Excel 式排行榜收拢至右上角图标点击滑出的侧边榜单抽屉。
- **实时 PVP（范式 D）**：进入即呈现 **左右分屏 VS 对峙构图**（左侧己方主将与阵容槽、右侧匹配雷达/好友房码），去掉居中灰框表单。

#### 任务 4B：拆解 `SocialPanel.tsx` 7-Tab 大杂烩
将 7 个无关功能按玩家心智拆分为 3 个独立轻量体验：
1. **世界聊天**：独立组件 `ChatDrawer.tsx`，从主城左下迷你聊天条滑出左侧半透明抽屉（不遮挡 3D 主城）。
2. **仙缘礼册（签到 + 福利成就）**：独立组件 `WelfarePanel.tsx`，采用日历式 7 日签到大图标网格 + 顶部一键领取成就奖励。
3. **历练奇遇（押镖 / 秘宝迷宫 / 科举答题 / 洞天帮派）**：归入右侧「历练」入口，其中押镖重构为 **横向马车进度路线图**，秘宝迷宫改为全屏棋盘视口 + 右侧精简步数/战利品栏。

#### 任务 4C：建筑交互抽屉（`BuildingModal.tsx`）
- **改前**：居中弹出两栏卡片 + `<dl>` 键值对表格，遮挡被点击的 3D 建筑。
- **改后（范式 D · 右侧轻雾抽屉）**：改用 `FloatingDrawer`（右侧 `320px`），保留左侧 3D 建筑视野；内部用 `StatLine` 展示当前产出与升级收益对比（当前 → 下一级玉青色箭头），底部固定「升级」与「直达玩法」按钮。

#### 任务 4D：冗余代码清理
- 确认全仓无剩余引用后，清理废弃的 `MorePanel.tsx`、`RosterPanel.tsx` 与 `ui/phase5/kit.tsx` 中已无人使用的 `P5Card` / `P5Shell`。

---

## 4. 回归门禁与双端验收标准

### 4.1 每批次必跑命令（全部绿灯方可进入下一 Batch）
```powershell
# 工作目录：E:\google\workspace\js\js-next
pnpm -r typecheck
pnpm --filter @js/client test
pnpm --filter @js/client build
```

### 4.2 双端视口与交互验收清单（Batch 1 / 2 / 4 完成后必验）
在 **桌面横屏 `1280×720`** 与 **移动横屏 `844×390`**（浏览器 DevTools + MuMu 模拟器）逐屏核查：
1. **主城 HUD**：底部正中完全清空，3D 浮空岛无遮挡；右下角「征战」主入口清晰突出，周围 4 枚图标触控互不误触。
2. **零溢出与可读性**：所有重构页面 `document.documentElement.scrollWidth <= window.innerWidth`，无 `9px/10px` 蚂蚁字，无文字截断叠字。
3. **零原生表单泄露**：全站无原生 checkbox / select / 网页表格边框感。
4. **3D 与 WebGL 稳定性**：主城 ↔ 征战 ↔ 武将 3D 预览 ↔ 3D 战斗反复切换无 WebGL context lost 或控制台报错。
