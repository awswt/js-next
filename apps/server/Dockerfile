# syntax=docker/dockerfile:1.7
# 权威服务端镜像：pnpm monorepo 多阶段构建（Node 22 LTS / Debian bookworm-slim，glibc 以兼容 @libsql 原生预编译件）
# 构建上下文必须是仓库根目录：docker build -f apps/server/Dockerfile .

ARG NODE_IMAGE=node:22-bookworm-slim

FROM ${NODE_IMAGE} AS toolchain
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
# 与 package.json 的 packageManager 保持一致，避免 corepack 联网抖动
RUN npm install -g pnpm@11.25.0 && pnpm --version
WORKDIR /app

# ---------- 1) 安装全仓依赖并编译 shared + server ----------
FROM toolchain AS build
# 先复制清单以最大化依赖层缓存（lockfile 未变时无需重装）
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json turbo.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/server/package.json apps/server/
COPY apps/client/package.json apps/client/
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm --filter @js/shared build && pnpm --filter @js/server build

# ---------- 2) 仅安装 server 的生产依赖（@js/server... 含 workspace 依赖 @js/shared） ----------
FROM toolchain AS prod-deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/shared/package.json packages/shared/
COPY apps/server/package.json apps/server/
COPY apps/client/package.json apps/client/
RUN pnpm install --frozen-lockfile --prod --filter @js/server...

# ---------- 3) 精简运行阶段：非 root ----------
FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production \
    PORT=3001 \
    HOST=0.0.0.0 \
    DB_DIALECT=sqlite \
    DATABASE_URL=file:/app/data/db/jiangshen.db \
    TABLES_DIR=/app/data/tables/seed \
    VIP_CONFIG_PATH=/app/config/vip-config.json \
    LOG_DIR=/app/logs \
    LOG_LEVEL=info
WORKDIR /app

# 生产依赖（含 pnpm 的 .pnpm 存储与 workspace 软链，保持相对路径不变）
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=prod-deps --chown=node:node /app/apps/server/node_modules ./apps/server/node_modules
COPY --from=prod-deps --chown=node:node /app/packages/shared/node_modules ./packages/shared/node_modules

# 编译产物与运行期清单
COPY --from=build --chown=node:node /app/package.json ./package.json
COPY --from=build --chown=node:node /app/apps/server/package.json ./apps/server/package.json
COPY --from=build --chown=node:node /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=build --chown=node:node /app/packages/shared/dist ./packages/shared/dist
COPY --from=build --chown=node:node /app/apps/server/dist ./apps/server/dist

# 数据库迁移目录（SQLite: drizzle/，PostgreSQL: drizzle-pg/），由 migrateDatabase 在启动时按方言执行
COPY --from=build --chown=node:node /app/apps/server/drizzle ./apps/server/drizzle
COPY --from=build --chown=node:node /app/apps/server/drizzle-pg ./apps/server/drizzle-pg

# 配置表（TABLES_DIR=/app/data/tables/seed）；SQLite 持久卷挂载在 /app/data/db，不遮蔽配置表
COPY --from=build --chown=node:node /app/data/tables/seed ./data/tables/seed

# SQLite 持久目录、外部配置目录与日志落盘目录预先归属 node 用户（uid 1000）
RUN mkdir -p /app/data/db /app/config /app/logs && chown -R node:node /app/data/db /app/config /app/logs

USER node
WORKDIR /app/apps/server
EXPOSE 3001

# 容器内健康检查：直接探测 /health（server 镜像自带 node，无需 curl/wget）
HEALTHCHECK --interval=10s --timeout=5s --start-period=20s --retries=12 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3001) + '/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "dist/index.js"]
