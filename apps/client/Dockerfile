# syntax=docker/dockerfile:1.7
# 前端镜像：多阶段构建 Vite 静态产物 → nginx 反代 /api 与 /ws（WebSocket 升级）
# 构建上下文必须是仓库根目录：docker build -f apps/client/Dockerfile .

ARG NODE_IMAGE=node:22-bookworm-slim

FROM ${NODE_IMAGE} AS build
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN npm install -g pnpm@11.25.0 && pnpm --version
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json turbo.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/server/package.json apps/server/
COPY apps/client/package.json apps/client/
RUN pnpm install --frozen-lockfile --filter @js/client...
COPY . .
# @js/shared 先构建出 dist（client 运行时/打包均引用 workspace 包）；client 的 build 会自动触发 prebuild（生成英雄 GLB）
RUN pnpm --filter @js/shared build && pnpm --filter @js/client build

FROM nginx:1.27-alpine AS runtime
# 只部署自定义站点配置（替换默认 conf.d/default.conf）
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/client/dist /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=6 \
  CMD wget -q -O /dev/null http://127.0.0.1/ || exit 1
