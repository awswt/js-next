import { defineConfig } from 'drizzle-kit';

/**
 * Drizzle Kit 配置（SQLite / libSQL）。
 * `pnpm db:push` 会按 schema 同步本地开发库；版本化迁移位于 apps/server/drizzle，
 * 服务端启动时通过 drizzle-orm/libsql/migrator 自动应用。
 */
export default defineConfig({
  dialect: 'sqlite',
  schema: './src/db/schema.ts',
  out: './drizzle',
  dbCredentials: {
    url: process.env.DATABASE_URL ?? 'file:./data/jiangshen.db',
  },
  verbose: true,
  strict: true,
});
