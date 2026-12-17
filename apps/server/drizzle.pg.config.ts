import { defineConfig } from 'drizzle-kit';

/**
 * Drizzle Kit 配置（PostgreSQL）。
 * `pnpm --filter @js/server db:generate:pg` 依据 `schema.pg.ts` 生成版本化迁移到 `apps/server/drizzle-pg`；
 * 服务端以 `DB_DIALECT=postgres` 启动时由 drizzle-orm/node-postgres/migrator 自动应用。
 * 仅在执行 push/pull 等需要直连数据库的命令时才读取 DATABASE_URL。
 */
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema.pg.ts',
  out: './drizzle-pg',
  dbCredentials: {
    url: process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/jiangshen',
  },
  verbose: true,
  strict: true,
});
