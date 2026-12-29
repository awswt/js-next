import {
  integer as sqliteInteger,
  sqliteTable,
  text as sqliteText,
  index as sqliteIndex,
  primaryKey as sqlitePrimaryKey,
} from 'drizzle-orm/sqlite-core';
import {
  bigint as pgBigint,
  pgTable,
  text as pgText,
  index as pgIndex,
  primaryKey as pgPrimaryKey,
} from 'drizzle-orm/pg-core';
import { getActiveSchemaDialect } from './schema.js';
import { ensureWave7ModuleSchema, type Wave7DdlDialectTypes } from './wave7-ddl.js';
import type { DatabaseHandle } from './client.js';

const pgInt = (name: string) => pgBigint(name, { mode: 'number' });

/**
 * 阶段 7 · 01 战斗冷却（T7-A1）两张表：
 * - wave7_player_cooldowns：玩家冷却账本（scope + cooldown_id 1..6 + sub_key 复合主键）
 * - wave7_cooldown_clear_orders：元宝清冷却幂等订单
 * 双方言 Drizzle 定义；通过 ensureWave7ModuleSchema 幂等建表，不写 journal、不 ALTER 旧表。
 */
const wave7PlayerCooldownsSqlite = sqliteTable(
  'wave7_player_cooldowns',
  {
    playerId: sqliteText('player_id').notNull(),
    scope: sqliteText('scope').notNull().default('ACCOUNT'),
    cooldownId: sqliteInteger('cooldown_id').notNull(),
    subKey: sqliteText('sub_key').notNull().default(''),
    failCount: sqliteInteger('fail_count').notNull().default(0),
    untilMs: sqliteInteger('until_ms').notNull().default(0),
    dayKey: sqliteText('day_key').notNull().default(''),
    updatedAt: sqliteInteger('updated_at').notNull(),
  },
  (t) => [
    sqlitePrimaryKey({ columns: [t.playerId, t.scope, t.cooldownId, t.subKey] }),
    sqliteIndex('idx_wave7_cd_until').on(t.untilMs),
  ],
);

const wave7PlayerCooldownsPg = pgTable(
  'wave7_player_cooldowns',
  {
    playerId: pgText('player_id').notNull(),
    scope: pgText('scope').notNull().default('ACCOUNT'),
    cooldownId: pgInt('cooldown_id').notNull(),
    subKey: pgText('sub_key').notNull().default(''),
    failCount: pgInt('fail_count').notNull().default(0),
    untilMs: pgInt('until_ms').notNull().default(0),
    dayKey: pgText('day_key').notNull().default(''),
    updatedAt: pgInt('updated_at').notNull(),
  },
  (t) => [
    pgPrimaryKey({ columns: [t.playerId, t.scope, t.cooldownId, t.subKey] }),
    pgIndex('idx_wave7_cd_until').on(t.untilMs),
  ],
);

const wave7CooldownClearOrdersSqlite = sqliteTable(
  'wave7_cooldown_clear_orders',
  {
    playerId: sqliteText('player_id').notNull(),
    requestId: sqliteText('request_id').notNull(),
    cooldownId: sqliteInteger('cooldown_id').notNull(),
    goldConsume: sqliteInteger('gold_consume').notNull().default(0),
    resultJson: sqliteText('result_json').notNull().default('{}'),
    createdAt: sqliteInteger('created_at').notNull(),
  },
  (t) => [sqlitePrimaryKey({ columns: [t.playerId, t.requestId] })],
);

const wave7CooldownClearOrdersPg = pgTable(
  'wave7_cooldown_clear_orders',
  {
    playerId: pgText('player_id').notNull(),
    requestId: pgText('request_id').notNull(),
    cooldownId: pgInt('cooldown_id').notNull(),
    goldConsume: pgInt('gold_consume').notNull().default(0),
    resultJson: pgText('result_json').notNull().default('{}'),
    createdAt: pgInt('created_at').notNull(),
  },
  (t) => [pgPrimaryKey({ columns: [t.playerId, t.requestId] })],
);

export type Wave7PlayerCooldownRow = typeof wave7PlayerCooldownsSqlite.$inferSelect;
export type Wave7CooldownClearOrderRow = typeof wave7CooldownClearOrdersSqlite.$inferSelect;

export function getWave7CooldownTables(
  dialect: ReturnType<typeof getActiveSchemaDialect> = getActiveSchemaDialect(),
) {
  const sqliteTables = {
    wave7PlayerCooldowns: wave7PlayerCooldownsSqlite,
    wave7CooldownClearOrders: wave7CooldownClearOrdersSqlite,
  };
  const pgTables = {
    wave7PlayerCooldowns: wave7PlayerCooldownsPg,
    wave7CooldownClearOrders: wave7CooldownClearOrdersPg,
  };
  return (dialect === 'postgres' ? pgTables : sqliteTables) as unknown as typeof sqliteTables;
}

function cooldownStatements({ big }: Wave7DdlDialectTypes): string[] {
  return [
    `CREATE TABLE IF NOT EXISTS wave7_player_cooldowns (
      player_id TEXT NOT NULL,
      scope TEXT NOT NULL DEFAULT 'ACCOUNT',
      cooldown_id ${big} NOT NULL,
      sub_key TEXT NOT NULL DEFAULT '',
      fail_count ${big} NOT NULL DEFAULT 0,
      until_ms ${big} NOT NULL DEFAULT 0,
      day_key TEXT NOT NULL DEFAULT '',
      updated_at ${big} NOT NULL,
      PRIMARY KEY (player_id, scope, cooldown_id, sub_key)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_wave7_cd_until ON wave7_player_cooldowns (until_ms)`,
    `CREATE TABLE IF NOT EXISTS wave7_cooldown_clear_orders (
      player_id TEXT NOT NULL,
      request_id TEXT NOT NULL,
      cooldown_id ${big} NOT NULL,
      gold_consume ${big} NOT NULL DEFAULT 0,
      result_json TEXT NOT NULL DEFAULT '{}',
      created_at ${big} NOT NULL,
      PRIMARY KEY (player_id, request_id)
    )`,
  ];
}

export function ensureWave7CooldownSchema(handle: DatabaseHandle): Promise<void> {
  return ensureWave7ModuleSchema(handle, 'wave7-cooldown', (types) => cooldownStatements(types));
}
