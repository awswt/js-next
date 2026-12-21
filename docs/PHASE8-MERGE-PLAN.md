# P8 全局 UI 重构 · 三方审查融合收口执行手册

| 字段 | 内容 |
| --- | --- |
| **文档 ID / 版本** | `P8-MERGE-001` / `v1.0` |
| **日期** | 2026-12-20 |
| **状态** | 终审定案 → 交由执行代理按阶段落地 |
| **主干基线（施工目录）** | `E:\google\workspace\js\worktrees\p8-global-ui-redesign-codex`（分支 `feat/p8-global-ui-redesign-codex`） |
| **参考移植源（只读对照）** | `E:\google\workspace\js\worktrees\p8-global-ui-redesign-dsh`（分支 `feat/p8-global-ui-redesign-dsh`） |
| **合并目标** | 收口验绿后合并进 `E:\google\workspace\js\js-next` 的 `main` 分支 |
| **上位方案** | [`PHASE8-UI-REDESIGN-PLAN.md`](./PHASE8-UI-REDESIGN-PLAN.md) 与 [`ART_DIRECTION.md`](./ART_DIRECTION.md) |
| **审查依据** | 综合三方实盘审查：Gemini Chrome 双视口真机实测 + DSH 33 项全仓排雷清单 + Antigravity 像素级截图对比 |

---

## 0. 核心决策与六条一票否决红线

### 0.1 为什么采用“Codex 骨架 + DSH 底座/状态层 + 定点 6 项收口”
- **保留 Codex 版作为 UI 布局主干**：全屏无框沉浸比例、主城底部清空、主城「布阵」1 步直达、`844×390` 横屏零按钮重叠、旧表格文件清理彻底。
- **吸收 DSH 版的高价值工程成果**：单行 `56px` `StageShell` 顶栏、Portal 抽屉与返回键栈、以及 DSH 深度排雷中已验证的底层真 Bug 修复（PvP 状态机、宝石/符文配置化、断签权威字段、聊天错误态、防误触手势等）。
- **明确不采纳**：不引入 DSH 将 8 个核心玩法重新锁进带金边居中弹窗盒子的布局方式。

### 0.2 六条验收红线（任意一条不达标即不合格）
1. **更简洁**：全站统一无框轻雾浮层 + 1px 渐变暖金分隔线，消灭厚重边框套娃与冗余说明废话。
2. **有效信息更多但不臃肿**：在单屏内直接露出核心属性、收益/奖励明文与状态，禁止大面积空白壳或隐藏在多层点击之后。
3. **不让用户多点操作**：
   - 主城点「布阵」1 步直达九宫格；
   - 主城点「征战」进图自动定位并默认展开当前最新关简报（2 步直达出征，不得退回 3 步）；
   - 星灵连续点亮不通过全屏遮罩抽屉反复开关，侧边常驻当前星位信息与点亮键；
   - 武将殿提供直达「布阵」快捷入口。
4. **不因拥挤而看不清**：`844×390` 与 `1280×720` 下全站 **0 按钮重叠、0 文字腰斩、0 背包窄缝挤压**；正文与数值 ≥ `12px`，高频热区 ≥ `44×44px`（主 CTA ≥ `52px`）。
5. **核心操作无需下拉完成**：`844×390` 横屏下，玩法快启抽屉、仙缘礼册、建筑抽屉、战前简报、装备、星灵、神将榜、实时 PK、通天降魔的核心行动按钮与关键决策信息**必须一屏可见、免下拉直达**。
6. **严守工程纪律**：禁止 `transition-all` / 原生 `<input type="checkbox">`；仅允许为 **#20 断签权威字段** 向后兼容地追加可选字段至 `packages/shared` 与 `apps/server`（不改写既有必填契约）。

---

## 1. 分阶段融合施工清单（Stage 1 → Stage 5）

> **施工约定**：全部改动在 `E:\google\workspace\js\worktrees\p8-global-ui-redesign-codex` 下进行；涉及移植 DSH 代码时，先对照只读源 `E:\google\workspace\js\worktrees\p8-global-ui-redesign-dsh` 对应文件再合入，确保与 Codex 现有样式和类型无缝衔接。

### Stage 1：顶栏合一、抽屉底座与无障碍/层级收口（最优先，全站追回 48px 高度）

| 任务编号 | 目标文件（Codex worktree） | 改造规格与对照源 |
| --- | --- | --- |
| **S1-1** | `apps/client/src/ui/kit/StageShell.tsx` | **双行顶栏改单行 `56px` 顶栏**：参考 `DSH/ui/kit/StageShell.tsx:158-210`，把返回/标题、纯文字亮金下划线页签、资源读数、操作键与关闭键整合至单行 `min-h-[56px]`（`sm` 以上强制单行不折行），为 `844×390` 手机横屏立刻追回约 `48px` 纵向空间；body 区确保 `min-h-0 flex-1` 正常约束高度。 |
| **S1-2** | `apps/client/src/ui/kit/FloatingDrawer.tsx`、`apps/client/src/ui/overlays/ModalHost.tsx`、`apps/client/src/lib/native-shell.ts` | 1. 吸收 DSH Portal 抽屉渲染与返回键栈管理，保证 Android 硬件返回键优先关闭聊天抽屉/玩法抽屉/弹层；<br>2. **修 #9 焦点归还错位**：`FloatingDrawer` cleanup 仅在 `document.activeElement` 仍位于抽屉内部时归还焦点；`ModalHost` 打开时主动聚焦 `role="dialog"` 根节点；<br>3. **修 #12 输入法 Esc 误关**：`ModalHost` 与 `FloatingDrawer` 统一判断 `if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented) return;`；<br>4. 修正 `ModalHost.tsx:72` 过期注释。 |
| **S1-3** | `apps/client/src/ui/overlays/ToastViewport.tsx` | **修 #10 Toast 被抽屉遮挡**：将 `ToastViewport` 从 `z-50` 提升至 `z-[100]`（高于 `FloatingDrawer` 的 `z-[60]`/`z-[80]` 与 `SpectateBattleOverlay` 的 `z-[70]`），确保抽屉打开期间所有报错/成功提示清晰可见。 |

---

### Stage 2：主城 HUD 与右侧玩法抽屉“零下拉 + 防吞手势”改造

| 任务编号 | 目标文件（Codex worktree） | 改造规格与对照源 |
| --- | --- | --- |
| **S2-1** | `apps/client/src/ui/hud/BottomNavBar.tsx` | 1. **移除左下容器多余触控拦截**：`[data-testid="hud-left-utilities"]`（第 108–109 行）改回 `pointer-events-none`，仅保留内部「回正视角」与「世界聊天」按钮上的 `pointer-events-auto`，彻底释放左下半屏 3D 仙城拖拽旋转手势；<br>2. **吸收 DSH 进度环兜底计算**：参考 `DSH/ui/hud/BottomNavBar.tsx:36-52` 的 `getMainStageProgress`，在目录尚未拉取时依据 `mainStageId` 给出保守视觉进度，避免首屏短暂显示 `0%`。 |
| **S2-2** | `apps/client/src/ui/hud/GameplayMenuDock.tsx` | **玩法抽屉改 2 列 4 行紧凑宫格（消灭下拉）**：<br>1. 删除第 117–119 行无意义的顶部提示废话；<br>2. 将 8 个玩法入口从单列 `min-h-[56px]` 长条（实测高度 `614px`，严重溢出 `327px` 视口）改为 **2 列 4 行紧凑图标格**（每格图标 + 清晰短名 + 红点/推荐等级微标，触控区 ≥ `48px`），按分组精简顶标（去副标题描述），确保 `844×390` 打开后 **一屏看全全部 8 个入口，零下拉**。 |
| **S2-3** | `apps/client/src/ui/panels/ChatDrawer.tsx`、`apps/client/src/stores/social-store.ts` | **修 #7 滚底时序 & #31 聊天历史错误态**：<br>1. 参考 `DSH/stores/social-store.ts` 补齐 `historyStatus` 与 `historyError`，区分“请求失败（带重试键）”与“真无消息空态”；<br>2. `ChatDrawer` 使用回调 ref 在列表挂载时立刻滚到底部，确保已预热历史时打开停在最新一条消息。 |

---

### Stage 3：征战天下、仙缘礼册、建筑抽屉“减步数 + 一屏零下拉”改造

| 任务编号 | 目标文件（Codex worktree） | 改造规格与对照源 |
| --- | --- | --- |
| **S3-1** | `apps/client/src/ui/panels/CampaignPanel.tsx`、`apps/client/src/ui/panels/campaign/StageBriefingDrawer.tsx` | 1. **进图 2 步直达出征**：`CampaignPanel` 在 `initialMode === 'map'` 且目录就绪、已定位当前最新关时，默认自动展开该关的 `StageBriefingDrawer`（玩家点主城「征战」→ 直接点「出征」即可开打，同时点击地图空白或其它节点可随时切换/收起）；<br>2. **简报一屏装完（去下拉）**：去掉简报内与抽屉顶栏重复的标题行，压紧推荐战力条与敌将横向头像条间距，保留首通/常规掉落图标紧凑排布，确保 `844×390` 下敌将、掉落与底部「布阵 / 扫荡 / 出征」同时完整露出。 |
| **S3-2** | `apps/client/src/ui/panels/WelfarePanel.tsx` | 1. **断点从 `lg:`（1024px）下调至 `sm:`（640px）**：`844×390` 下直接呈现左/右横屏双栏，彻底消灭上下单列下拉；<br>2. 左列 7 日签到格补充每日具体奖励预览 + 清晰今日高亮边框 + 固定底部「立即签到」键；右列展示成就列表与顶部「一键领取」；<br>3. **修 #21 一键领取部分失败假象**：串行领取每成功一项立即函数式更新本地状态，并在 `finally` 中强制 `loadWelfare()` 对齐服务端；<br>4. **修 #32 签到重复 Toast**：移除 `WelfarePanel.tsx:30-36` 的重复 `pushToast`，统一由 `player-store.ts` 提示。 |
| **S3-3** | `apps/client/src/ui/panels/BuildingModal.tsx` | 1. **底栏改单行双按钮**（收取/前往 + 升级，高度压至约 `64px`，不再占去 `124px` 双行底栏）；<br>2. 压缩头部描述与 `StatLine` 垂直间距，使当前产出、建筑效果（当前→下级）与升级铜钱消耗在 `844×390` 下**一屏可见无需下拉**；<br>3. **修 #24 退场动画语义**：内部维护 `open` 状态或交由 `ModalHost` `AnimatePresence` 驱动，补齐进退场过渡。 |

---

### Stage 4：装备、星灵、武将殿、通天降魔“去挤压 + 补齐业务闭环”

| 任务编号 | 目标文件（Codex worktree） | 改造规格与对照源 |
| --- | --- | --- |
| **S4-1** | `apps/client/src/ui/panels/EquipmentPanel.tsx` | 1. **消除 `27px` 背包窄缝**：配合 Stage 1 单行顶栏释放的 `48px` 高度，重构右侧下半区的选中装备详情条（压成紧凑双列横条：左半显名/词条/战力差，右半单行放强化/洗练/穿戴与 `ToggleSwitch`），保证上方图标网格在 `844×390` 下至少保留 **2–3 行完整图标（≥ `150px` 高度）**；<br>2. **修 #29 背包排序 GET/POST 竞态**：`useEffect` 仅在切入背包时初次加载，点击排序只发一次 `sortInventory(by)` 并用递增 `requestId` 丢弃过期响应；<br>3. **修 #30 首屏加载失败卡死**：为装备与背包加载增加 `error` 状态与重试按钮。 |
| **S4-2** | `apps/client/src/ui/panels/GrowthPanel.tsx` | 1. **星灵重做（消灭 32 宿超长横滑 + 反复开关抽屉）**：<br>   - 顶部星座切换改为 **四象（青龙/白虎/朱雀/玄武）4 切 + 对应 7 宿短签**（两行紧凑导航，零超长横滚）；<br>   - 废弃全屏遮罩抽屉，改为 **左 60% SVG 星盘 + 右 40% 常驻轻雾信息栏**（默认选中当前可点亮星位，直接展示加成与唯一「点亮」按钮，连续点 N 颗星仅需点击 `N` 次而非 `3N-1` 次）；<br>2. **修 #16 护符实例不刷新**：`equipAmulet` 成功后调用 `setAmulets(response.owned)` 再 `applySnapshot(response.playerState)`，区分装备/转移/卸下提示并支持卸下；<br>3. **修 #30 首屏加载失败态**：增加失败提示与重试按钮。 |
| **S4-3** | `apps/client/src/ui/panels/HeroStagePanel.tsx`、`apps/client/src/ui/panels/hero/HeroCollectionDrawer.tsx` | 1. **补齐快捷「布阵」入口**：在武将殿右侧栏顶/底部提供直达排兵布阵按钮（`openModal({ type: 'campaign', initialMode: 'formation' })`），看完新将 1 步去布阵；<br>2. **吸收 DSH 防误触滑动与灯箱无障碍修复（#11 / #25 / #26）**：参考 `DSH/ui/panels/hero-stage/stage-swipe.ts`，多指触摸、竖滑或落点在 `button, canvas` 上不触发左右切人；2D 立绘灯箱 Esc 在 capture 阶段阻断冒泡、补焦点环与关闭归还焦点；<br>3. **补全图鉴闭环（#14 / #15 / #27）**：`codex` 请求失败显示错误与重试按钮（未知碎片显示 `—` 而非 `0`）；在 `HeroCollectionDrawer` 中补全 `nextTier` 下一档加成预告、正确百分比计算与模型品鉴切换入口；筛选与卡片显示统一品质/阵营来源。 |
| **S4-4** | `apps/client/src/ui/panels/p7/PveTowersPanel.tsx`、`apps/client/src/ui/panels/p7/ArtifactGemRunePanel.tsx` | 1. **恢复 `PveTowersPanel` 阉割的业务**：<br>   - 封魔页签（第 662、749 行）：删除残留的 `<main className="hidden">`，在每张封魔悬赏卡内或顶栏提供 **1/2/3 波次难度分段切换器**，确保精英与英雄难度可达；<br>   - 试炼页签（第 896 行）：移除 `.slice(0, 3)` 硬截断，改为横向可滑动卡片带（一屏可见 3 张，第 4 关起平滑横滑可达）；<br>   - 补齐首屏 `loadState` 失败错误态与重试按钮（#30）；<br>2. **`ArtifactGemRunePanel` 移植 DSH 配置化与校验修复（#17 / #18 / #19）**：<br>   - 参考 `DSH/ui/panels/p7/ArtifactGemRunePanel.tsx:98-195`，耗材数量改读 `growRule.promoteCount - 1` 与 `runes.synthCount - 1`；<br>   - 选材前校验兼容性（同模板/同品阶/未满级），不兼容项置灰；<br>   - `runAction` 返回成功布尔值，仅服务端确认成功才清空主石与耗材选择；<br>   - 当已有神器为 0 时默认切至「铸造」子页签，消灭空态大面积空白；<br>   - 顺手清理残留的 11px 小字（如上阵角标 `阵`）。 |

---

### Stage 5：底层真 Bug 一次性移植（PvP 状态机、竞技错误态、断签权威字段）

| 任务编号 | 目标文件（Codex worktree） | 改造规格与对照源 |
| --- | --- | --- |
| **S5-1** | `apps/client/src/stores/pvp-store.ts`、`apps/client/src/ui/panels/PvpPanel.tsx` | **修 #1 PvP 第二局卡死 & #5 Esc 留幽灵房**：<br>1. 完整对照 `DSH/stores/pvp-store.ts:54-200`，在 `joinQueue / leaveQueue / createRoom / joinRoom / leaveRoom / clearResult / roomId 变更 / 结算` 全入口清空 `lastSubmitted`；<br>2. `PvpPanel` 监听 `room?.roomId` 变化重置 `picked` 并预填默认阵容；<br>3. 将离队/离房/清结果收口为幂等清理并挂到组件 `useEffect` unmount cleanup，确保 Esc/遮罩/返回键关闭全部执行离队离房。 |
| **S5-2** | `apps/client/src/ui/panels/ArenaPanel.tsx` | **修 #22 神将榜首屏失败卡死**：增加 `rankingStatus: 'idle' | 'loading' | 'ready' | 'error'`，请求失败展示错误提示与「重试」按钮。 |
| **S5-3** | `packages/shared/src/schemas/api.schema.ts`、`apps/server/src/services/player-state.ts`、`apps/server/src/routes/player.ts`、`apps/server/src/__tests__/audit-regressions.test.ts`、`apps/client/src/ui/panels/WelfarePanel.tsx` | **修 #20 断签后显示错误连续天数与奖励档位**：<br>直接从 DSH worktree 精准移植这 4 个文件的最小向后兼容补丁（约 78 行）：<br>- `PlayerProfileSchema` 与 `PlayerCheckinResponseSchema` 追加可选字段 `effectiveStreak`、`nextCheckinDay`；<br>- 服务端新增纯函数 `resolveCheckinProgress` 计算权威有效连续天数与当日档位；<br>- `WelfarePanel` 优先读取权威字段展示，彻底杜绝前端自推导断签天数出错。 |

---

## 2. 涉及改动文件总览（按优先级排序）

- **底座与全局浮层（5 文件）**：`ui/kit/StageShell.tsx`、`ui/kit/FloatingDrawer.tsx`、`ui/overlays/ModalHost.tsx`、`ui/overlays/ToastViewport.tsx`、`lib/native-shell.ts`
- **主城 HUD 与聊天（4 文件）**：`ui/hud/BottomNavBar.tsx`、`ui/hud/GameplayMenuDock.tsx`、`ui/panels/ChatDrawer.tsx`、`stores/social-store.ts`
- **核心玩法面板（10 文件）**：
  - `ui/panels/CampaignPanel.tsx`、`ui/panels/campaign/StageBriefingDrawer.tsx`
  - `ui/panels/HeroStagePanel.tsx`、`ui/panels/hero/HeroCollectionDrawer.tsx`
  - `ui/panels/EquipmentPanel.tsx`、`ui/panels/GrowthPanel.tsx`
  - `ui/panels/p7/PveTowersPanel.tsx`、`ui/panels/p7/ArtifactGemRunePanel.tsx`
  - `ui/panels/WelfarePanel.tsx`、`ui/panels/BuildingModal.tsx`
- **竞技与权威状态（6 文件）**：`stores/pvp-store.ts`、`ui/panels/PvpPanel.tsx`、`ui/panels/ArenaPanel.tsx`、`packages/shared/src/schemas/api.schema.ts`、`apps/server/src/services/player-state.ts`、`apps/server/src/routes/player.ts`
- **同步单测**：更新 `apps/client/src/__tests__/` 中受影响的布局断言，并移植 `apps/server/src/__tests__/audit-regressions.test.ts` 的断签单测。

---

## 3. 强制回归门禁与双视口真机验收表

### 3.1 静态与单测门禁（全部绿灯才允许收官）
```powershell
# 在 E:\google\workspace\js\worktrees\p8-global-ui-redesign-codex 下执行
pnpm -r typecheck
pnpm --filter @js/shared test
pnpm --filter @js/server test
pnpm --filter @js/client test
pnpm --filter @js/client build
```

### 3.2 真浏览器双视口（`844×390` + `1280×720`）逐项核查表
必须在**已登录游客态（连本地 `3001` 服务端）**下实测并逐项打钩：

- [ ] **Console 零报错**：游客一键开局 + 连续切换全部 13 个面板 + 发起一次主线战斗，控制台 **0 React Error / 0 WebGL Context Lost**。
- [ ] **主城手势与步数**：左下空白区可正常拖动旋转 3D 浮空仙城；点「布阵」1 步直达九宫格；点「征战」2 步直达出征。
- [ ] **全站免下拉检查（`844×390`）**：
  - [ ] 右侧「玩法」抽屉 2×4 宫格一屏露出全部 8 个入口；
  - [ ] 征战战前简报一屏同时可见敌将头像条 + 掉落 + 出征按钮；
  - [ ] 仙缘礼册双栏一屏同时可见 7 日签到与立即签到 + 成就与一键领取；
  - [ ] 建筑抽屉单行底栏，一屏完整可见产出、收益对比与升级铜钱消耗；
  - [ ] 装备页背包图标网格至少保留 2–3 行清晰可见（无 27px 窄缝）；
  - [ ] 星灵页四象+7宿切换无长横滑，侧边栏常驻属性与点亮键，连续点亮不弹遮罩抽屉；
  - [ ] 神将榜 3 位对手卡与挑战键一屏完整露出；
  - [ ] 实时 PK 盲选区与提交按钮无底边裁切；
  - [ ] 封魔可切 1/2/3 难度，试炼第 4 关起可横滑选到。
- [ ] **无障碍与状态机回归**：抽屉打开时 Toast 置顶可见；中文输入法 Esc 不误关弹窗；立绘灯箱 Esc 不误关武将殿；PvP 结算/Esc 后第二局可正常提交阵容。
- [ ] **收尾入库**：所有检查通过后，在 `feat/p8-global-ui-redesign-codex` 做清晰原子提交，合入 `main` 并清理冗余 worktree。
