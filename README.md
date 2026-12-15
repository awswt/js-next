# js-next

> 面向现代引擎与跨端体验重构的 3D 东方奇幻策略回合制游戏工程（灵感致敬经典《将神》），支持 **Web 3D 浏览器** 与 **Android APK** 双端游玩，并内置权威服务端支持异步神将榜与实时联网 PK 对战。

## 项目定位

- **玩法核心**：浮空岛领地建设 + 九宫格（3×3）排兵布阵 + 怒气回合制 3D 战斗 + 武将/装备/星灵/护符/科技树养成 + 联网 PK 对战。
- **次世代技术重构**：摒弃老旧页游架构，采用现代 WebGPU/WebGL2 渲染管线、PBR 物理材质、GPU 实例化粒子特效与权威服务端战报回放架构，追求 60 FPS 流畅体验与现代新国潮 UI 审美。

## 技术栈

| 模块 | 技术选型 |
| --- | --- |
| **Monorepo** | `pnpm` Workspaces + `Turborepo` + TypeScript 5 (Strict) |
| **前端 3D 客户端** | Vite 6 + React 19 + Three.js (`@react-three/fiber` / `@react-three/drei` / `wawa-vfx`) + Tailwind CSS 4 + Zustand |
| **权威游戏服务端** | Node.js + Fastify 5 + WebSocket（可选 Colyseus 房间）+ Drizzle ORM（本地 SQLite / 联机 PostgreSQL + Redis） |
| **共享引擎内核** | `@js/shared`（Zod 协议、确定性九宫格战斗引擎、属性与战力公式） |
| **移动端封装** | Capacitor 7（横屏沉浸式 Android APK） |
| **资产处理管线** | Python 3.13 (`UnityPy` + `Pillow`) + `glTF-Transform`（Meshopt/Draco/WebP/KTX2） |

## 仓库目录结构（规划）

```text
js-next/
├── apps/
│   ├── client/          # React 19 + Three.js (R3F) 3D 前端客户端（含 Capacitor Android 壳）
│   └── server/          # Fastify 5 + WebSocket + Drizzle 权威游戏服务端
├── packages/
│   └── shared/          # 前后端共享：协议 Schema、确定性九宫格战斗引擎、数值公式
├── data/
│   └── tables/          # 数据驱动游戏配置表（JSON）
├── tools/
│   └── extractor/       # 资产转换与压缩脚本
└── docker-compose.yml   # 多人联机公网部署配置
```

## 快速开始（Phase 1 脚手架就绪后）

```bash
# 安装依赖
pnpm install

# 一键并发启动前端 (:5173) 与权威服务端 (:3001)
pnpm dev

# 全仓类型检查与战斗引擎单元测试
pnpm typecheck
pnpm test
```

## 声明

本项目仅用于个人技术研究、现代 3D 全栈工程实践与经典玩法纪念，**不包含也不分发任何第三方受版权保护的原版美术、音频或 APK 文件**，且无任何商业充值与付费功能。
