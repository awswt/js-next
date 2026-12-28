# HANDOFF — 阶段 5 长尾 Ch.14 全量武将表同名去重清洗与存档迁移（2026-12-28）

> 对应 [`FULL-GAMEPLAY-PARITY-DIFF-REPORT-20261225.md`](../../FULL-GAMEPLAY-PARITY-DIFF-REPORT-20261225.md) 阶段 5 第 14 项「全量武将表 448 将同名去重清洗」。
> 工作树 `E:\google\workspace\js\worktrees\stage5-hero-dedupe`，分支 `feat/stage5-hero-dedupe`（基线 `origin/main fe776fd`），实现提交 `613a070`（`feat(heroes): dedupe full hero catalog onto canonical original ids`），**仅本地提交，未推送、未合并**。未触碰 `wp10-*`、p7 地宫/洞天文件、其他工作树与 `raw_assets/`。

## 1. 结论与真源

- 以原版 `general_templates`（448 行，含主角与 13 个过滤行/空名行）为唯一真源；canonical hero id 统一为 `hero_gen_<原版 gid>`，保留手写主角 `hero_main`。
- 全量武将表由 **448 → 421 将**：`hero_main` + 420 个 `hero_gen_<gid>`；BLUE 235 / PURPLE 48 / GOLD 64 / RED 3 / GOD 71。
- 27 个历史行被清理并映射（12 个手写种子 + 15 个原版占位/同品质脏行）；**23 组原版跨品质同名刻意保留**（如蓝/紫/橙同将的高低阶设计）；另有 4 组种子撞车在移除手写行后归并为原版高低阶同名（关羽 64/67、张飞 65/68、赵云 66/69、孙尚香 83/3003）。清理后共 27 组同名，每组恰为 2 行且品质不同；无同名同品质碰撞，无 `？？？` 占位名。
- 映射唯一数据源：`data/tables/seed/hero-dedupe-map.json`（27 条 entries + 40 个 removedSkills）；TS 镜像与工具函数在 `packages/shared/src/heroes/canonical-hero-id.ts` 并由 `@js/shared` 导出，测试断言两者一致。

## 2. 决策表（27 个移除/映射行）

### 2.1 手写种子与原版撞车（12 行，全部移除并映射到原版完整行）

| 旧 id | 名称 | 旧品质 | 决策 | canonical 目标 |
| --- | --- | --- | --- | --- |
| `hero_guanyu` | 关羽 | GOLD | 移除手写种子，保留原版 64(PURPLE 低阶)/67(GOLD) 跨品质同名 | `hero_gen_67` |
| `hero_zhangfei` | 张飞 | GOLD | 移除手写种子，保留原版 65/68 | `hero_gen_68` |
| `hero_zhaoyun` | 赵云 | GOLD | 移除手写种子，保留原版 66/69 | `hero_gen_69` |
| `hero_zhugeliang` | 诸葛亮 | GOD | 移除手写种子（原版仅 GOLD） | `hero_gen_101` |
| `hero_huangzhong` | 黄忠 | GOLD | 移除手写种子 | `hero_gen_96` |
| `hero_caocao` | 曹操 | RED | 移除手写种子（原版仅 GOLD） | `hero_gen_102` |
| `hero_dianwei` | 典韦 | GOLD | 移除手写种子（原版仅 PURPLE） | `hero_gen_95` |
| `hero_zhangliao` | 张辽 | GOLD | 移除手写种子 | `hero_gen_76` |
| `hero_zhouyu` | 周瑜 | RED | 移除手写种子（原版仅 GOLD） | `hero_gen_77` |
| `hero_sunshangxiang` | 孙尚香 | GOLD | 移除手写种子，保留原版 83(PURPLE)/3003(GOD) | `hero_gen_3003` |
| `hero_lvbu` | 吕布 | GOD | 移除手写种子（原版仅 GOLD） | `hero_gen_86` |
| `hero_diaochan` | 貂蝉 | PURPLE | 移除手写种子（原版仅 GOLD） | `hero_gen_99` |

### 2.2 原版占位/同品质脏行（15 行，全部移除并映射到完整 canonical 行）

依据：原版 `general_templates` 中同一 gid 缺 `idarmy_template`/技能/传记，或 `？？？` 占位名；优先保留有 army/skill/bio/场景引用的完整行，必要时取高品阶 active 行。

| 旧 id（gid） | 名称 | 品质 | 决策 | canonical 目标（gid） | 依据摘要 |
| --- | --- | --- | --- | --- | --- |
| `hero_gen_231` | 苏全忠 | BLUE | 移除 stub | `hero_gen_39` 苏全忠 | 39 有 army203/bio/skill2008；231 仅 icon |
| `hero_gen_245` | 马元 | BLUE | 移除 stub | `hero_gen_43` 马元 | 43 有 army101/bio/skill2046；245 仅 icon |
| `hero_gen_290` | 洪锦 | BLUE | 移除 stub | `hero_gen_46` 洪锦 | 46 有 army701/bio/skill2025；290 无 skill/bio |
| `hero_gen_291` | 陈奇 | BLUE | 移除 stub | `hero_gen_50` 陈奇 | 50 有 army203/bio/skill2037；291 无 skill/bio |
| `hero_gen_249` | 戴礼 | BLUE | 移除弱 stub | `hero_gen_256` 戴礼 | 256 有 army101 且 21 处场景引用；249 仅 icon |
| `hero_gen_278` | ？？？ | BLUE | 移除占位 | `hero_gen_1119` 陆压 | bio 陆压、icon230 对应 1119(GOLD active skill2711) |
| `hero_gen_279` | ？？？ | BLUE | 移除占位 | `hero_gen_209` 南华老仙 | bio/icon4092 对应 209 |
| `hero_gen_280` | ？？？ | BLUE | 移除占位 | `hero_gen_1216` 多宝道人 | bio/icon226 对应 1216 |
| `hero_gen_281` | ？？？ | BLUE | 移除占位 | `hero_gen_272` 火灵圣母 | bio/icon212 对应 272(GOLD active)；49 BLUE 低阶保留 |
| `hero_gen_289` | ？？？ | BLUE | 移除占位 | `hero_gen_211` 明月仙子 | icon508/场景台词对应 211(GOD active)；22 明月为另一紫将 |
| `hero_gen_292` | ？？？ | BLUE | 移除占位 | `hero_gen_293` 鸡祥大仙 | bio/icon114 对应 293 |
| `hero_gen_1219` | ？？？ | BLUE | 移除占位 | `hero_gen_1220` 斗姆元君 | bio 对应 1220(RED active skill2620) |
| `hero_gen_2018` | 惧留孙 | BLUE | 移除 stub | `hero_gen_1107` 惧留孙 | 1107 有 army303/bio/skill2010；2018 无 skill/bio |
| `hero_gen_2021` | 普贤真人 | BLUE | 移除 stub | `hero_gen_1112` 普贤真人 | 1112(BLUE) 与 1244(GOD) 跨品质同名保留；2021 无 skill/bio |
| `hero_gen_2024` | 通天教主 | BLUE | 移除 stub | `hero_gen_1218` 通天教主 | 1218 有 army101/skill2001；2024 仅 icon |

### 2.3 保留的跨品质同名（23 组原版同名）

`魔礼青(9/216)`、`雷震子(16/1246)`、`明月(22/1221)`、`清风(23/1242)`、`崇黑虎(24/218)`、`黄天化(32/215)`、`菡芝仙(35/233)`、`郑伦(40/213)`、`龙吉公主(45/271)`、`火灵圣母(49/272)`、`敖丙(62/1227)`、`黄月英(84/282)`、`孙权(123/1238)`、`荀攸(125/156)`、`袁绍(196/199)`、`李靖(270/1262)`、`定光仙(273/1202)`、`碧霄(275/1203)`、`金灵圣母(277/1217)`、`慈航道人(1116/2020)`、`元始天尊(1118/1271)`、`玉帝(1270/3015)`、`普贤真人(1112/1244)`。另保留清理后形成的 `关羽(64/67)`、`张飞(65/68)`、`赵云(66/69)`、`孙尚香(83/3003)`。

## 3. 存档迁移与运行时规范化

- **启动迁移**：`apps/server/src/db/hero-id-migration.ts` 导出 `canonicalizePersistedHeroSaves(handle)`，由 `migrateDatabase()` 在 SQLite 与 PostgreSQL 两条分支（`ensureP7Schema` 之后）调用；`handle.withTransaction` 内执行，幂等。**未新增 SQL migration 文件**（sqlite 最新仍 `0026_wave_r5_main_hero_star_tech_level.sql`，pg 最新仍 `0024_wave_r5_main_hero_star_tech_level.sql`）。
- **player_heroes**：按 `(player_id, canonical template_id)` 分组；重复时优先保留已是 canonical 模板、is_main、星级/等级/经验高的行，合并取 max(level/star/exp)、OR is_main、保留非空装备/护符与最早 created_at/最新 updated_at；旧行 UUID → 幸存行 UUID 全部迁移后删除旧行。
- **引用迁移**：`player_formations.slot0..8`（幸存者已在阵则去重槽位置空）、`formation_set_heroes`（同 set 冲突保留幸存者）、`player_equipment/player_amulets/p7_player_artifacts/gems/runes/p9_wp10_player_equipment/amulets/artifacts` 的 `equipped_hero_id`、`p9_wp10_player_runes` 槽位冲突置空装备、`p7_hero_gem_suits`（合并/重建 PK `playerId:heroId`）、`player_souls`（四色魂/技能点/等级合并）、`player_hero_talents`（取高 rank/次数）、`player_soul_transforms.hero_id`。
- **模板维度数据**：`player_fragments` 同名 canonical 碎片数量合并；`player_general_upgrades.general_id` 的 `general_<dirtyGid>` 归一并合并等级/经验；`wp7_player_currencies` 的 `hero:<id>` / `hero_fragment:<id>` 归一合并数量；所有表文本/JSON 列递归重写 27 个旧模板 id、`general_<dirtyGid>`、旧英雄行 UUID 与 `currencyId`。
- **备份恢复**：`apps/server/src/db/backup-repository.ts` 的 `replacePlayerBackupRows` 与 `apps/server/src/services/backup.ts` 的导入校验前均调用 `canonicalizeBackupRows`（合并重复英雄/碎片/魂/天赋/货币，重写阵型、装备、JSON），旧备份可安全恢复且幂等。
- **运行时入口**：`apps/server/src/services/hero-systems.ts`（通用解锁、至尊奖励、`premium_chain`、`purple_gen_free`、战斗目标）与 `apps/server/src/services/p97-monetization-events.ts`（发将/发碎片）统一对 gid/templateId 做 canonicalize；`apps/server/src/services/rewards.ts` 在合并/发奖/流水落库前把 `hero:`/`hero_fragment:` currencyId 归一，避免旧配置或旧客户端再写入历史 id。

## 4. 数据/资产/目录重生成

- 核心数据：`data/tables/seed/heroes.json` 421 行（produced 前缀 394 + 非产尾 27）、`skills.json` 3320 行（移除 40 个旧技能）；`stages/p7-scenarios/p7-pve-towers/game-config/wp9-hero-systems` 中旧 id 全部替换；`wp14a-godlist-world.json` 改为 gid 基准映射（435 条：干净 gid→自身 `hero_gen_<gid>`，15 个脏 gid→canonical），脚本 `scripts/extract/build-wp14a-godlist-world.py` 同步修复。
- 客户端目录：`full-hero-catalog.generated.json` 421；`hero-design-cards.json` 与 compact map、`hero-audio-profiles.ts`、`hero-vfx-profiles.generated.json` 均 421；`hero-produced-art-ids.generated.json` 394；`hero-art-aliases.generated.json` 27；`hero-visual-index.generated.json` 395（394 produced + `hero_main_female`）；`hero-rig-index.generated.json` 映射 279 / usable 264；`models-manifest.json` 394；cutin 70（66 张 RED/GOD 产图 + 4 张保留的旧种子 cutin `hero_gen_101/102/77/86`，`hero_gen_3003` 标记无 cutin 文件）。
- 资源重命名（git mv，均跟踪普通 blob）：12 个种子武将的 portraits/avatar/glb → canonical `hero_gen_<gid>`；`hero_gen_249` 资源 → `hero_gen_256`；删除 `hero_gen_278` 的 5 个文件（1119 已有自有资源）；4 张 cutin 同步改名。
- 生成/转换脚本：`tools/extractor/apply_hero_dedupe.py`、`tools/extractor/apply_hero_dedupe_artifacts.py`（一次性可重入清洗/校验）、`tools/extractor/sync_full_heroes.py`（读取 dedupe map 跳过已移除项）、`tools/extractor/backfill_r3c_hero_meta.mjs`（`BASE_COUNT=394`）；技能媒体索引已按新 skills.json 重生成（VFX 2474/3320 命中、SFX 1358/3320 命中，缺失落盘 0）。

## 5. 验证结果

- Typecheck：`pnpm --filter @js/shared typecheck`、`pnpm --filter @js/server typecheck`、`pnpm --filter @js/client typecheck` 全部通过（修改 shared 后先执行 `pnpm --filter @js/shared build`）。
- 新增测试：`packages/shared/src/heroes/canonical-hero-id.test.ts`（5 项：映射与 JSON 一致、421 唯一 id/无脏名/无同名同品质、后续 27 组跨品质同名、40 个旧技能全移除、helper 幂等）；`apps/server/src/__tests__/hero-id-migration.test.ts`（3 项：旧/新英雄合并与全部引用/JSON/货币/碎片/升级迁移并幂等、`migrateDatabase` 启动自动迁移、旧备份行导入前规范化）。
- 定向回归（串行 `--maxWorkers=2`）：
  - shared：`hero-design-cards.test.ts`、`wp14a-godlist-world.test.ts`、`tables.test.ts`、`p7-5-migration.test.ts`、`canonical-hero-id.test.ts` 全绿。
  - client：`hero-visuals.test.ts`、`vfx-profiles.test.ts`、`audio.test.ts`、`wave-r3d-hero-rig.test.ts`、`wave-a2-vfx-sfx.test.ts`（改用 canonical 技能 id `skill_gen_ult_1107/73`）、`p7-assets.test.ts`、`spectate.test.ts`、`p7-scenarios.test.tsx`、`p7-seal-devil-group.test.tsx`、`p8-batch2-ui.test.tsx`、`campaign-parity-ui.test.tsx`、`vfx-resilience.test.ts`、`voice-channel.test.ts` 全绿（旧技能 icon 映射保留作旧配置兼容）。
  - server：`hero-id-migration.test.ts`（3）、`backup-coverage`、`wp8-progression.e2e`、`wp9-hero-systems.e2e`、`wp14a-godlist-world`、`core-loop.e2e`、`campaign-stages`、`auth-transport-config`、`phase5.e2e`、`wp7-shops-economy`、`quests-mail`、`wp8-r3c-divine`、`p97-monetization-events.e2e`、`p97-limited-shops`、`p97-festivals.e2e`（共 82 项）全绿。

## 6. 提交与遗留

- `613a070` `feat(heroes): dedupe full hero catalog onto canonical original ids`（142 文件：数据、资产重命名、目录/脚本、客户端/服务端/共享代码与测试、存档迁移）
- 紧随的 docs 提交：更新本交接单、`docs/FULL-GAMEPLAY-PARITY-DIFF-REPORT-20261225.md` 阶段 5 第 14 项与 `docs/ROADMAP.md` Ch.14 勾选。
- 风险/后续：旧技能 icon/sfx 手写兼容映射（`apps/client/src/lib/p7-assets.ts`）仍保留但新 skills.json 已不包含这些技能；`hero_gen_102/101/77/86` 4 张 GOLD 武将 cutin 为保留既有种子资源（已通过 `PRESERVED_CUTIN_ART_IDS` 显式声明）；本分支仅本地提交，待主代理审计后合并推送。
