/**
 * Phase 7 旧神器/宝石/符文双轨下线回归（Wave R3 S1-5）：
 * - 旧 /api/v1/p7/* 神器/宝石/符文路由全部移除（未登录与已登录均 404），
 *   法宝/宝石/符石统一归口 WP10 炼器阁（/api/v1/wp10/*）；
 * - 保留 SQLite / PostgreSQL 双方言表定义与动态切换，仅作为旧存档祖父兼容。
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { getTableConfig as getPgTableConfig } from 'drizzle-orm/pg-core';
import { getTableConfig as getSqliteTableConfig } from 'drizzle-orm/sqlite-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuthResponseSchema } from '@js/shared';
import { buildApp } from '../app.js';
import { getActiveSchemaDialect, setActiveSchemaDialect } from '../db/schema.js';
import { getP7Tables, p7PgTables, p7SqliteTables } from '../db/p7-artifact-gem.schema.js';

const TEST_JWT_SECRET = 'p7-artifact-gem-test-secret-0123456789abcdef';

let app: FastifyInstance;
let tempDir: string;

beforeAll(async () => {
  tempDir = await mkdtemp(path.join(tmpdir(), 'js-p7-artifact-gem-'));
  app = await buildApp({
    logger: false,
    databaseUrl: `file:${path.join(tempDir, 'p7.db')}`,
    jwtSecret: TEST_JWT_SECRET,
    seedGenerator: () => 54321,
    heartbeatIntervalMs: 60,
  });
}, 30_000);

afterAll(async () => {
  try {
    await app.close();
  } catch {
    // ignore
  }
  await new Promise((r) => setTimeout(r, 150));
  await rm(tempDir, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
}, 30_000);

describe('Phase 7 WT-2 双方言 Drizzle Schema（祖父兼容保留）', () => {
  it('同时定义 SQLite 与 PostgreSQL 表，且随活动方言动态切换而非静态绑定', () => {
    const sqliteArtifactCfg = getSqliteTableConfig(p7SqliteTables.p7PlayerArtifacts);
    const pgArtifactCfg = getPgTableConfig(p7PgTables.p7PlayerArtifacts);
    expect(sqliteArtifactCfg.name).toBe('p7_player_artifacts');
    expect(pgArtifactCfg.name).toBe('p7_player_artifacts');
    expect(sqliteArtifactCfg.columns.map((c) => c.name)).toEqual(pgArtifactCfg.columns.map((c) => c.name));

    const sqliteGemCfg = getSqliteTableConfig(p7SqliteTables.p7PlayerGems);
    const pgGemCfg = getPgTableConfig(p7PgTables.p7PlayerGems);
    expect(sqliteGemCfg.columns.map((c) => c.name)).toEqual(pgGemCfg.columns.map((c) => c.name));

    const sqliteRuneCfg = getSqliteTableConfig(p7SqliteTables.p7PlayerRunes);
    const pgRuneCfg = getPgTableConfig(p7PgTables.p7PlayerRunes);
    expect(sqliteRuneCfg.columns.map((c) => c.name)).toEqual(pgRuneCfg.columns.map((c) => c.name));

    const sqliteSuitCfg = getSqliteTableConfig(p7SqliteTables.p7HeroGemSuits);
    const pgSuitCfg = getPgTableConfig(p7PgTables.p7HeroGemSuits);
    expect(sqliteSuitCfg.columns.map((c) => c.name)).toEqual(pgSuitCfg.columns.map((c) => c.name));

    const prev = getActiveSchemaDialect();
    try {
      setActiveSchemaDialect('postgres');
      expect(getP7Tables().p7PlayerArtifacts).toBe(p7PgTables.p7PlayerArtifacts);
      setActiveSchemaDialect('sqlite');
      expect(getP7Tables().p7PlayerArtifacts).toBe(p7SqliteTables.p7PlayerArtifacts);
    } finally {
      setActiveSchemaDialect(prev);
    }
  });
});

describe('Wave R3 S1-5 旧 P7 神器/宝石/符文双轨下线', () => {
  it('旧 /api/v1/p7/* 私有接口无论是否登录一律 404（路由已移除，不再有 401 守卫）', async () => {
    const guestRes = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
    expect(guestRes.statusCode).toBe(201);
    const auth = AuthResponseSchema.parse(JSON.parse(guestRes.body) as unknown);
    const headers = { authorization: `Bearer ${auth.token}` };
    const routes = [
      ['GET', '/api/v1/p7/catalog'],
      ['GET', '/api/v1/p7/state'],
      ['POST', '/api/v1/p7/artifacts/forge'],
      ['POST', '/api/v1/p7/artifacts/upgrade'],
      ['POST', '/api/v1/p7/artifacts/equip'],
      ['POST', '/api/v1/p7/gems/craft'],
      ['POST', '/api/v1/p7/gems/socket'],
      ['POST', '/api/v1/p7/gems/synthesize'],
      ['POST', '/api/v1/p7/gems/activate-suit'],
      ['POST', '/api/v1/p7/runes/craft'],
      ['POST', '/api/v1/p7/runes/synthesize'],
      ['POST', '/api/v1/p7/runes/equip'],
    ] as const;
    for (const [method, url] of routes) {
      for (const [label, reqHeaders] of [
        ['匿名', undefined],
        ['已登录', headers],
      ] as const) {
        const res = await app.inject({
          method,
          url,
          headers: reqHeaders,
          payload: method === 'POST' ? {} : undefined,
        });
        expect(res.statusCode, `${label} ${method} ${url}`).toBe(404);
      }
    }
  });
});
