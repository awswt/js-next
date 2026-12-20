# B0-4 / P3-1: 模块迁移与未开发 Backlog 清单

> 说明：本表按实仓文件自动核对 18 个历史零数据模块与 2 个对照行；其余 6 个仍为 0 的模块属 **未开发（out of scope for P7/P7.5）**，并非当前版本缺陷。

| 模块 | 当前 seed 条目 | 状态 | 建议优先级 | 备注 |
|---|---:|---|---|---|
| `quiz` | 500 | 已接入（Wave 4 题库 + 权威答题路由） | 已完成 | `data/tables/seed/p7-quiz.json` + `/api/v1/p7/quiz/*` |
| `dongtian` | 14 | 已接入（Wave 4/5 配置 + 探索结算） | 已完成 | `p7-dongtian-grave.json` + `/api/v1/p7/dongtian-grave/explore` |
| `grave` | 23 | 已接入（Wave 4/5 配置 + 探宝结算） | 已完成 | `p7-dongtian-grave.json` + `/api/v1/p7/dongtian-grave/explore` |
| `shengjie` | 165 | 已迁入只读配置（Wave 5A） | P2 交互待扩 | `p7-progression.json` + `GET /api/v1/p7/progression` |
| `divinity` | 450 | 已迁入神将星盘只读配置（Wave 5A） | P2 交互待扩 | `p7-progression.json`（divineStarBoard） |
| `guild` | 2 | 已迁入只读配置（Wave 5B） | P2 交互待扩 | `p7-guild-nation.json` + `GET /api/v1/p7/guild-nation` |
| `nation` | 47 | 已迁入只读配置（Wave 5B 官渡47城） | P2 交互待扩 | `p7-guild-nation.json` + `GET /api/v1/p7/guild-nation` |
| `ladder` | 10 | 已迁入只读配置（Wave 5C） | P2 交互待扩 | `p7-pvp-coop.json` + `GET /api/v1/p7/pvp-coop` |
| `brawl` | 21 | 已迁入只读配置（Wave 5C） | P2 交互待扩 | `p7-pvp-coop.json` |
| `teamfight` | 47 | 已迁入只读配置（Wave 5C 47城） | P2 交互待扩 | `p7-pvp-coop.json` |
| `assault` | 10 | 已迁入只读配置（Wave 5C） | P2 交互待扩 | `p7-pvp-coop.json` |
| `rescue` | 12 | 已迁入只读配置（Wave 5C） | P2 交互待扩 | `p7-pvp-coop.json` |
| `mail` | 0 | 未开发（out of scope） | P3 / 远期 | 待核心养成与战斗闭环稳定后按需立项 |
| `chesttotem` | 0 | 未开发（out of scope） | P3 / 远期 | 待核心养成与战斗闭环稳定后按需立项 |
| `xuanren` | 0 | 未开发（out of scope） | P3 / 远期 | 待核心养成与战斗闭环稳定后按需立项 |
| `secretary` | 0 | 未开发（out of scope） | P3 / 远期 | 待核心养成与战斗闭环稳定后按需立项 |
| `pointrace` | 0 | 未开发（out of scope） | P3 / 远期 | 待核心养成与战斗闭环稳定后按需立项 |
| `woodwar` | 0 | 未开发（out of scope） | P3 / 远期 | 待核心养成与战斗闭环稳定后按需立项 |
| `friend（对照）` | 10 | 已有基础数据 | — | 对照行 |
| `generalbook（对照）` | 83 | 已迁入全量兵书（Wave 5A） | — | 对照行（已扩量至 `p7-progression.json`） |
