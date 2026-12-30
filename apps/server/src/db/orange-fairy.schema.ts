/**
 * Q-02 橙将幻境进度表（orange_fairy_progress）。
 *
 * 一行 = 某玩家在某战役某节点的星位达成状态：
 * - star_level bit0(1)：通关（获胜）
 * - star_level bit1(2)：挑战徽章（获胜且 campaign_troop_conditions 全满足）
 * - star_level bit2(4)：完美徽章（获胜且我方无阵亡）
 * 证据：TooltipDraw_FairyCond.cs:11-63 / CampaignTroopUI.cs:289 /
 *       FairyBonusUI.cs:157 / texts.json(device) 321-328。
 *
 * 唯一约束 (player_id, campaign_id, troop_id) 保证重复挑战幂等。
 * 宝箱领取记录复用 wp9_claims（claimKind='orange_fairy_chest'）。
 */
import type { DatabaseHandle } from './client.js';
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { bigint, integer as pgInteger, pgTable, text as pgText } from 'drizzle-orm/pg-core';

export const orangeFairyProgressSqlite = sqliteTable('orange_fairy_progress', {
  id: text('id').primaryKey(),
  playerId: text('player_id').notNull(),
  campaignId: integer('campaign_id').notNull(),
  troopId: integer('troop_id').notNull(),
  starLevel: integer('star_level').notNull().default(0),
  updatedAt: integer('updated_at').notNull(),
});

export const orangeFairyProgressPg = pgTable('orange_fairy_progress', {
  id: pgText('id').primaryKey(),
  playerId: pgText('player_id').notNull(),
  campaignId: pgInteger('campaign_id').notNull(),
  troopId: pgInteger('troop_id').notNull(),
  starLevel: pgInteger('star_level').notNull().default(0),
  updatedAt: bigint('updated_at', { mode: 'number' }).notNull(),
});

export const orangeFairySchema = {
  sqlite: { orangeFairyProgress: orangeFairyProgressSqlite },
  pg: { orangeFairyProgress: orangeFairyProgressPg },
};

const SQLITE_DDL: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS orange_fairy_progress (
    id TEXT PRIMARY KEY NOT NULL,
    player_id TEXT NOT NULL,
    campaign_id INTEGER NOT NULL,
    troop_id INTEGER NOT NULL,
    star_level INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_orange_fairy_progress_unique ON orange_fairy_progress(player_id, campaign_id, troop_id)`,
  `CREATE INDEX IF NOT EXISTS idx_orange_fairy_progress_player ON orange_fairy_progress(player_id)`,
];

const PG_DDL: readonly string[] = SQLITE_DDL.map((statement) =>
  statement.replace(/\bINTEGER\b/g, 'BIGINT'),
);

export async function ensureOrangeFairySchema(handle: DatabaseHandle): Promise<void> {
  const statements = handle.dialect === 'postgres' ? PG_DDL : SQLITE_DDL;
  for (const statement of statements) {
    await handle.client.execute(statement);
  }
}
