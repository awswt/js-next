/**
 * Wave R3 收口回归门禁：
 * 1. 空 SQLite 库直接执行 migrateDatabase，17 张 R3 新表全部落库（不依赖运行期 ensure*）；
 * 2. SQLite 与 PostgreSQL 迁移清单 _journal.json 均已登记 Wave R3 迁移且 SQL 含语句断点；
 * 3. 主角 16 个主动绝技在 main-hero-progression.json 均配置了非空实战效果；
 * 4. GET /api/v1/p7/dongtian-grave/state 返回与服务端配置一致的 dispatchMaxHeroes（3 名）。
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import {
  AuthResponseSchema,
  MAIN_HERO_PROGRESSION_CONFIG_FILE,
  MainHeroProgressionConfigSchema,
} from '@js/shared';
import { buildApp } from '../app.js';
import { createDatabase, migrateDatabase } from '../db/client.js';

const SERVER_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SEED_DIR = path.resolve(SERVER_DIR, '../../data/tables/seed');
const SECRET = 'wave-r3-closure-test-secret-0123456789abcdef';

const EXPECTED_R3_TABLES = [
  'p7_player_artifacts',
  'p7_player_gems',
  'p7_player_runes',
  'p7_hero_gem_suits',
  'p7_grave_progress',
  'p7_grave_clears',
  'p7_dongtian_dispatches',
  'p7_dongtian_research',
  'player_p7_tower_progress',
  'player_p7_sealdevil_daily',
  'player_p7_trial_progress',
  'p7_sealdevil_groups',
  'p7_sealdevil_members',
  'p7_sealdevil_messages',
  'player_onboarding_state',
  'p9_wp10_player_enchant_state',
  'p9_wp10_player_rune_slots',
] as const;

const tempDirs: string[] = [];

afterEach(async () => {
  for (const dir of tempDirs.splice(0)) {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
});

describe('Wave R3 收口门禁', () => {
  it('空 SQLite 库仅通过 migrateDatabase 即可创建全部 17 张 R3 新表，且 PG 迁移清单同步登记', async () => {
    const dir = await fs.mkdtemp(path.join(tmpdir(), 'js-r3-mig-'));
    tempDirs.push(dir);
    const dbFile = path.join(dir, 'fresh.db');
    const handle = await createDatabase({ dialect: 'sqlite', url: `file:${dbFile}` });
    try {
      await migrateDatabase(handle);
      const rows = (await handle.db.all(
        sql`SELECT name FROM sqlite_master WHERE type = 'table'`,
      )) as Array<{ name: string }>;
      const tableNames = new Set(rows.map((r) => r.name));
      for (const expected of EXPECTED_R3_TABLES) {
        expect(tableNames.has(expected), `缺少迁移表 ${expected}`).toBe(true);
      }
    } finally {
      await handle.close();
    }

    // 校验 SQLite 与 PostgreSQL 两套迁移清单和语句断点一致
    const sqliteJournal = JSON.parse(
      await fs.readFile(path.join(SERVER_DIR, 'drizzle/meta/_journal.json'), 'utf8'),
    ) as { entries: Array<{ tag: string; breakpoints: boolean }> };
    const pgJournal = JSON.parse(
      await fs.readFile(path.join(SERVER_DIR, 'drizzle-pg/meta/_journal.json'), 'utf8'),
    ) as { entries: Array<{ tag: string; breakpoints: boolean }> };

    expect(sqliteJournal.entries.some((e) => e.tag === '0024_wave_r3_progression_tables' && e.breakpoints)).toBe(true);
    expect(pgJournal.entries.some((e) => e.tag === '0022_wave_r3_progression_tables' && e.breakpoints)).toBe(true);

    const sqliteSql = await fs.readFile(path.join(SERVER_DIR, 'drizzle/0024_wave_r3_progression_tables.sql'), 'utf8');
    const pgSql = await fs.readFile(path.join(SERVER_DIR, 'drizzle-pg/0022_wave_r3_progression_tables.sql'), 'utf8');
    expect(sqliteSql).toContain('--> statement-breakpoint');
    expect(pgSql).toContain('--> statement-breakpoint');
  });

  it('主角 16 个主动绝技均配置了非空实战效果且通过 Schema 校验', async () => {
    const raw = JSON.parse(
      await fs.readFile(path.join(SEED_DIR, MAIN_HERO_PROGRESSION_CONFIG_FILE), 'utf8'),
    );
    const parsed = MainHeroProgressionConfigSchema.parse(raw);
    const entries = Object.entries(parsed.activeSkillCombat);
    expect(entries.length).toBe(16);
    for (const [skillId, combat] of entries) {
      expect(combat.effects.length, `绝技 ${skillId} 缺少实战效果`).toBeGreaterThan(0);
    }
  });

  it('洞天状态接口下发 dispatchMaxHeroes=3 与服务端上限一致', async () => {
    const dir = await fs.mkdtemp(path.join(tmpdir(), 'js-r3-dt-'));
    tempDirs.push(dir);
    const app = await buildApp({
      logger: false,
      databaseUrl: `file:${path.join(dir, 'dt.db')}`,
      jwtSecret: SECRET,
    });
    try {
      const reg = await app.inject({ method: 'POST', url: '/api/v1/auth/guest' });
      expect(reg.statusCode).toBe(201);
      const auth = AuthResponseSchema.parse(reg.json());
      const res = await app.inject({
        method: 'GET',
        url: '/api/v1/p7/dongtian-grave/state',
        headers: { authorization: `Bearer ${auth.token}` },
      });
      expect(res.statusCode).toBe(200);
      const state = res.json() as { dispatchMaxHeroes?: number };
      expect(state.dispatchMaxHeroes).toBe(3);
    } finally {
      await app.close();
    }
  });
});
