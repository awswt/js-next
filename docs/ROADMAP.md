# ROADMAP.md — 《将神》现代重制版开发路线图

> 本路线图采用 **Vertical Slice（垂直切片）** 与分阶段收敛策略，协作模式为 **DSH + Codex + Antigravity** 三方分工推进（详见 [`AGENTS.md`](./AGENTS.md)）。
> 原版逻辑、数值与协议查证统一通过 `js-origin` skill（`origin_query.py`）检索 `E:\google\workspace\js\js-origin`；当前真实剩余差异与待办总账见 [`REMAINING-PARITY-AND-BACKLOG.md`](./REMAINING-PARITY-AND-BACKLOG.md)，最新玩法对齐任务单索引见 [`plans/PARITY-GAP-AUDIT-PLANS-INDEX.md`](./plans/PARITY-GAP-AUDIT-PLANS-INDEX.md)。
> 依据 [`AGENTS.md`](./AGENTS.md) §2「开工必有任务单」规约，所有待开工波次均在 `docs/plans/` 下维护详细任务单。

---

## 一、已完成里程碑总表（截至 2026-12-30 `main`）

| 阶段 | 状态 | 核心交付与关键提交 |
| --- | --- | --- |
| Phase 0–6 | 已完成 | Monorepo 四包脚手架、确定性战斗引擎、Fastify 5 + Drizzle 权威服务端、3D 浮空岛主城、首轮清透二次元 UI、Capacitor 7 Android 壳、一键启动与 Docker 编排（`0763800` ~ `8233a13`） |
| Phase 7–9.7 | 已完成 | 全量原版数据表接入、75 章 450 关主线/试炼、双轨解锁引导、限时与商业化运营活动全链路、`sfx_v2` 126 条与 `bgm_v2` 音频（`ab9db2a` / `7c641df`） |
| Phase 10 与 UI 双线重构 | 已完成 | 独立 `apps/admin` LiveOps 后台退役旧 `vip-console.html`、PG16 + SQLite 双栈同步、「象牙宣纸 × 琉璃星穹」`WanbaoMallPanel` / `FestivalHubPanel` 重构与 WebView 110 门禁（`c67a6b4` / `8fca234` / `4997204`） |
| 离线美术底座 v2.1.0 + 阶段 0（Wave A0/A1/A2/C/D） | 已完成 | 16 批次 / 1,494 项原模翻新全绿、主城四灵兽与特效纠错、首批技能 VFX 与原版 88 战斗 SFX/怀旧 BGM、离线 3D 压缩管线与 3 试点高骨武将、新商城入口与全局 16:9 横屏画框（`1494b1d` / `cdbd919` / `1d1fdc5` / `a7d9abb`） |
| 阶段 1–4（Wave R1–R4 + R4-Art） | 已完成 | 全服发奖与安全守卫、4×4 战斗与灵兽 3D 回放、双轨清理与统一战力管道、主城 14 地块/10 景观建筑、军团国战与社交闭环、全量内置 63 章节战场 + 23 通用战场 + 780/780 VFX + 共享骨架重建（`de958d4` ~ `f4847a7`） |
| 阶段 5（Wave R5 + 长尾追补） | 已完成 | RMB 直购礼包框架（fail-closed）、主角星灵科技扣费与 760 行 `army_stars`、主城/战场 DrawCall <= 80 与 Chrome 110 CSS 门禁、448→421 武将同名去重与存量迁移、地宫 12 协议与洞天加速事件、WP10 橙宝石摘除与法宝降级原版对齐（`fe776fd` ~ `a51a881`，`v1.0.0-ts` 基准） |
| 阶段 6（Wave 6A / 6B / 6C） | 已完成 | 6A 主线自动征战托管/修为兑换/武将互换/神格采矿/橙魂/圣阶/将星/封神榜成就（`01c5db9`）；6B 镇妖/八卦/地阁/镜湖深化与外传精英/大富翁试炼迷宫/天界征战三大新副本（`a1b9e2c`）；6C 巡查槽位与特训符黑市/主城驱怪助战/军团任务·Boss·神树·抽奖（随 `d53a13d` 合入） |
| 阶段 7（v1.2 全量外围与视听专项） | 已完成 | 01 战斗冷却、06 洛书阵核拼图、41 木人机关、42 打坐冥想、57/58/59 组队战积分/旧商店/跨服竞猜、62 校场夺帅、63 好友侦察、70 全服战报管理、71 俱乐部福利会、72 点将台、73 小秘书、74 防沉迷开关、78 首批 12 将 48 条中文 VO 与 D-01 首批 12 将三阶差异立绘 + `webgl-rig-v2` Live2D 运行时（`d53a13d`；MuMu 16 项真机证据待补录） |
| `backlog-v2` 专属任务与解码收口 | 已完成 | `Q-01`～`Q-04`（3 条神将专属链、9 部橙将幻境 46 节点、`quest_gens` 跨链解锁与宝箱）、`P-01`～`P-05`（统一明月/赵云线、下线误用新闻直领与 422/468 错误硬编码、紫将将魂奖池）、`D-01`～`D-04` + 部分 `D-05` 解码迁移与三轮独立审计闭环（`3541d61`） |
| 战斗性能与美术专项升级 | 已完成 | 灵兽龙姿态穿模修复、试点 GLB 瘦身、共享骨架补修（137 套）、关闭战斗 `EffectComposer`/`shadowMap`、着色器分片常驻预热与玩法对齐任务单 F01–F12 同步（`6315d06` ~ `f4a1d76`） |

---

## 二、当前待推进排期（2026-12-30 起）

> 详细表名、协议号与阻塞说明见 [`REMAINING-PARITY-AND-BACKLOG.md`](./REMAINING-PARITY-AND-BACKLOG.md) 与 [`plans/PARITY-GAP-AUDIT-PLANS-INDEX.md`](./plans/PARITY-GAP-AUDIT-PLANS-INDEX.md)。

- [ ] **玩法与活动缺口补齐（`PARITY-F01`～`F12`）**：
  - **P0（4 项）**：`F-02` 活跃活动任务（21 条）→ `F-04` 珍宝阁英雄帖商店 → `F-03` 强袭商店 → `F-01` 主界面练功 / 试炼（`TrialUI`）。
  - **P1（2 项）**：`F-05` 驰援子功能闭环 → `F-06` 国战子系统（荣耀抽卡 / 幻影部队 / 击杀奖励 / 卡牌套装）。
  - **P2（6 项，先决策后落地）**：`F-07` 八卦双倍配置、`F-08` wp13 剩余 21 张未消费表分诊、`F-09` 区域化与手机绑定、`F-10` 节日活动关卡、`F-11` 战役掉落表、`F-12` 答题结算三选一宝箱。
- [ ] **数据解码尾项（`D-05` 剩余 12 个 `pkl` 提取脚本）**：按域独立 PR 将剩余 12 个直读 `raw_assets/_decoded_tables.pkl` 的脚本迁移至已解码 `js-origin`（同步更新 Zod schema 与消费逻辑），迁移完成后再清理 `ORIGINAL_TREASURE_REWARD_SPECS` 中 26 个 `>99` 旧 raw 键。
- [ ] **产品拍板尾项**：`B-P1-2` 赵云线 `id=9`（`quest69 == 5 && VIP >= 7` 领 31 号法宝）独立入口形态；`Q-04` 外传/节日/活动幻境其余 3 页签开放节奏。
- [ ] **发版与资产治理观察项**：补录阶段 7 MuMu 12 16 项真机验收证据；评估退役旧 15 骨 `models/heroes/`（396 文件）；重建并同步 Android APK 静态资源（`apps/client/android/`）及重打发布标签。
