import {
  integer as sqliteInteger,
  sqliteTable,
  text as sqliteText,
  index as sqliteIndex,
} from 'drizzle-orm/sqlite-core';
import {
  bigint as pgBigint,
  pgTable,
  text as pgText,
  index as pgIndex,
} from 'drizzle-orm/pg-core';
import { getActiveSchemaDialect } from './schema.js';
import { ensureWave7ModuleSchema, type Wave7DdlDialectTypes } from './wave7-ddl.js';
import type { DatabaseHandle } from './client.js';

const pgInt = (name: string) => pgBigint(name, { mode: 'number' });

/**
 * 阶段 7 · 70 战报管理（T7-C1）：世界聊天战报卡片关联表。
 * message_id 关联既有 chat_messages.id（整数主键）；sender_id 故意不命名 playerId，避免被存档自动收录。
 */
const wave7BattleReportChatCardsSqlite = sqliteTable(
  'wave7_battle_report_chat_cards',
  {
    messageId: sqliteInteger('message_id').primaryKey().notNull(),
    reportId: sqliteText('report_id').notNull(),
    shareToken: sqliteText('share_token').notNull(),
    senderId: sqliteText('sender_id').notNull(),
    title: sqliteText('title').notNull().default(''),
    createdAt: sqliteInteger('created_at').notNull(),
  },
  (t) => [
    sqliteIndex('idx_w7_rc_report').on(t.reportId),
    sqliteIndex('idx_w7_rc_sender_created').on(t.senderId, t.createdAt),
  ],
);

const wave7BattleReportChatCardsPg = pgTable(
  'wave7_battle_report_chat_cards',
  {
    messageId: pgInt('message_id').primaryKey().notNull(),
    reportId: pgText('report_id').notNull(),
    shareToken: pgText('share_token').notNull(),
    senderId: pgText('sender_id').notNull(),
    title: pgText('title').notNull().default(''),
    createdAt: pgInt('created_at').notNull(),
  },
  (t) => [
    pgIndex('idx_w7_rc_report').on(t.reportId),
    pgIndex('idx_w7_rc_sender_created').on(t.senderId, t.createdAt),
  ],
);

export type Wave7BattleReportChatCardRow = typeof wave7BattleReportChatCardsSqlite.$inferSelect;

export function getWave7BattleReportCardTables(
  dialect: ReturnType<typeof getActiveSchemaDialect> = getActiveSchemaDialect(),
) {
  const sqliteTables = { wave7BattleReportChatCards: wave7BattleReportChatCardsSqlite };
  const pgTables = { wave7BattleReportChatCards: wave7BattleReportChatCardsPg };
  return (dialect === 'postgres' ? pgTables : sqliteTables) as unknown as typeof sqliteTables;
}

function reportCardStatements({ big }: Wave7DdlDialectTypes): string[] {
  return [
    `CREATE TABLE IF NOT EXISTS wave7_battle_report_chat_cards (
      message_id ${big} NOT NULL PRIMARY KEY,
      report_id TEXT NOT NULL,
      share_token TEXT NOT NULL,
      sender_id TEXT NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      created_at ${big} NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_w7_rc_report ON wave7_battle_report_chat_cards (report_id)`,
    `CREATE INDEX IF NOT EXISTS idx_w7_rc_sender_created ON wave7_battle_report_chat_cards (sender_id, created_at)`,
  ];
}

export function ensureWave7ReportCardSchema(handle: DatabaseHandle): Promise<void> {
  return ensureWave7ModuleSchema(handle, 'wave7-report-card', (types) => reportCardStatements(types));
}
