import { defineConfig } from 'drizzle-kit';

/**
 * Drizzle Kit 配置（SQLite / libSQL）。
 * `pnpm db:push` 会按 schema 同步本地开发库；版本化迁移位于 apps/server/drizzle，
 * 服务端启动时通过 drizzle-orm/libsql/migrator 自动应用。
 * schema 指向 sqlite 定义文件（`schema.ts` 是运行时活动方言 facade，不用于生成迁移）。
 */
export default defineConfig({
  dialect: 'sqlite',
  schema: './src/db/schema.sqlite.ts',
  out: './drizzle',
  dbCredentials: {
    url: process.env.DATABASE_URL ?? 'file:./data/jiangshen.db',
  },
  verbose: true,
  strict: true,
});
