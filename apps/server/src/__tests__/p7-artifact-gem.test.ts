/**
 * Phase 7 WT-2 服务端权威校验与双方言 Schema 单元测试：
 * - 验证 SQLite / PostgreSQL 双方言表定义与动态切换（非静态单方言绑定）；
 * - 验证神器铸造/升阶/极品突破/佩戴、宝石雕琢/孔位校验/镶嵌/同阶与升品合成/套装激活与失效、
 *   符文铭刻/二合一合成/装配/共鸣套装全链路的权威校验与资源扣减。
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { getTableConfig as getPgTableConfig } from 'drizzle-orm/pg-core';
import { getTableConfig as getSqliteTableConfig } from 'drizzle-orm/sqlite-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuthResponseSchema } from '@js/shared';
import {
  P7CatalogResponseSchema,
  P7MutationResponseSchema,
  P7StateResponseSchema,
  type P7CatalogResponse,
} from '@js/shared';
import { buildApp } from '../app.js';
import { getActiveSchemaDialect, setActiveSchemaDialect } from '../db/schema.js';
import { getP7Tables, p7PgTables, p7SqliteTables } from '../db/p7-artifact-gem.schema.js';

const TEST_JWT_SECRET = 'p7-artifact-gem-test-secret-0123456789abcdef';

let app: FastifyInstance;
let tempDir: string;
let catalog: P7CatalogResponse;

interface Guest {
  token: string;
  playerId: string;
  headers: Record<string, string>;
}

async function createGuest(): Promise<Guest> {
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
  expect(res.statusCode).toBe(201);
  const auth = AuthResponseSchema.parse(JSON.parse(res.body) as unknown);
  await app.context.db.client.execute({
    sql: 'UPDATE players SET level = 40 WHERE id = ?',
    args: [auth.playerId],
  });
  return {
    token: auth.token,
    playerId: auth.playerId,
    headers: { authorization: `Bearer ${auth.token}` },
  };
}

async function topUp(playerId: string, copper = 5_000_000, spirit = 500_000): Promise<void> {
  await app.context.db.client.execute({
    sql: 'UPDATE players SET copper = ?, spirit = ? WHERE id = ?',
    args: [copper, spirit, playerId],
  });
}

async function getHeroes(headers: Record<string, string>): Promise<Array<{ id: string; isMainHero: boolean; name: string }>> {
  const res = await app.inject({ method: 'GET', url: '/api/v1/player/state', headers });
  expect(res.statusCode).toBe(200);
  const body = JSON.parse(res.body) as { heroes: Array<{ id: string; isMainHero: boolean; name: string }> };
  return body.heroes;
}

beforeAll(async () => {
  tempDir = await mkdtemp(path.join(tmpdir(), 'js-p7-artifact-gem-'));
  app = await buildApp({
    logger: false,
    databaseUrl: `file:${path.join(tempDir, 'p7.db')}`,
    jwtSecret: TEST_JWT_SECRET,
    seedGenerator: () => 54321,
    heartbeatIntervalMs: 60,
  });
  // Ch.76：法宝/宝石图鉴配置纳入登录门禁（匿名 401）。
  const anonCat = await app.inject({ method: 'GET', url: '/api/v1/p7/catalog' });
  expect(anonCat.statusCode).toBe(401);
  const guest = await createGuest();
  const catRes = await app.inject({ method: 'GET', url: '/api/v1/p7/catalog', headers: guest.headers });
  expect(catRes.statusCode).toBe(200);
  catalog = P7CatalogResponseSchema.parse(JSON.parse(catRes.body) as unknown);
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

describe('Phase 7 WT-2 双方言 Drizzle Schema', () => {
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

describe('Phase 7 WT-2 神器/宝石/符文权威服务端校验', () => {
  it('未登录访问 P7 私有接口一律返回 401', async () => {
    for (const [method, url] of [
      ['GET', '/api/v1/p7/state'],
      ['POST', '/api/v1/p7/artifacts/forge'],
      ['POST', '/api/v1/p7/gems/craft'],
      ['POST', '/api/v1/p7/runes/craft'],
    ] as const) {
      const res = await app.inject({
        method,
        url,
        payload: method === 'POST' ? {} : undefined,
      });
      expect(res.statusCode).toBe(401);
    }
  });

  it('神器全链路：余额不足拦截 → 铸造 → 升阶 → 极品重铸 → 佩戴转移与跨玩家隔离', async () => {
    const guestA = await createGuest();
    const guestB = await createGuest();
    const heroesA = await getHeroes(guestA.headers);
    const heroesB = await getHeroes(guestB.headers);
    const mainHeroA = heroesA[0]!;
    const secondHeroA = heroesA[1]!;

    // 余额归零验证铸造拦截
    await topUp(guestA.playerId, 10, 0);
    const failForge = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/artifacts/forge',
      headers: guestA.headers,
      payload: { templateId: 'artifact_28' },
    });
    expect(failForge.statusCode).toBe(400);
    expect((JSON.parse(failForge.body) as { code: string }).code).toBe('INSUFFICIENT_RESOURCES');

    await topUp(guestA.playerId, 2_000_000, 200_000);
    const forged = P7MutationResponseSchema.parse(
      JSON.parse(
        (
          await app.inject({
            method: 'POST',
            url: '/api/v1/p7/artifacts/forge',
            headers: guestA.headers,
            payload: { templateId: 'artifact_28' },
          })
        ).body,
      ) as unknown,
    );
    expect(forged.state.artifacts).toHaveLength(1);
    const art = forged.state.artifacts[0]!;
    expect(art.level).toBe(1);
    expect(art.forgeTier).toBe(0);
    expect(forged.playerState.player.copper).toBeLessThan(2_000_000);

    // 未满 32 级尝试极品进阶应被拒绝
    const earlyAscend = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/artifacts/upgrade',
      headers: guestA.headers,
      payload: { artifactId: art.id, mode: 'ASCEND' },
    });
    expect(earlyAscend.statusCode).toBe(400);
    expect((JSON.parse(earlyAscend.body) as { code: string }).code).toBe('PREREQUISITE_NOT_MET');

    // 升至 32 级后成功进阶为 ·极
    for (let lv = 1; lv < 32; lv += 1) {
      const upRes = await app.inject({
        method: 'POST',
        url: '/api/v1/p7/artifacts/upgrade',
        headers: guestA.headers,
        payload: { artifactId: art.id, mode: 'LEVEL' },
      });
      expect(upRes.statusCode).toBe(200);
    }
    const ascended = P7MutationResponseSchema.parse(
      JSON.parse(
        (
          await app.inject({
            method: 'POST',
            url: '/api/v1/p7/artifacts/upgrade',
            headers: guestA.headers,
            payload: { artifactId: art.id, mode: 'ASCEND' },
          })
        ).body,
      ) as unknown,
    );
    expect(ascended.state.artifacts[0]?.forgeTier).toBe(1);
    expect(ascended.state.artifacts[0]?.level).toBe(1);

    // 佩戴给主角，不可佩戴给他人武将
    const badEquip = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/artifacts/equip',
      headers: guestA.headers,
      payload: { heroId: heroesB[0]!.id, artifactId: art.id },
    });
    expect(badEquip.statusCode).toBe(400);

    const eq1 = P7MutationResponseSchema.parse(
      JSON.parse(
        (
          await app.inject({
            method: 'POST',
            url: '/api/v1/p7/artifacts/equip',
            headers: guestA.headers,
            payload: { heroId: mainHeroA.id, artifactId: art.id },
          })
        ).body,
      ) as unknown,
    );
    const bonusA1 = eq1.state.heroBonuses.find((b) => b.heroId === mainHeroA.id)?.summary;
    expect(bonusA1?.powerDelta).toBeGreaterThan(0);

    // 转移给第二名武将
    const eq2 = P7MutationResponseSchema.parse(
      JSON.parse(
        (
          await app.inject({
            method: 'POST',
            url: '/api/v1/p7/artifacts/equip',
            headers: guestA.headers,
            payload: { heroId: secondHeroA.id, artifactId: art.id },
          })
        ).body,
      ) as unknown,
    );
    expect(eq2.state.heroBonuses.find((b) => b.heroId === mainHeroA.id)?.summary.powerDelta).toBe(0);
    expect(eq2.state.heroBonuses.find((b) => b.heroId === secondHeroA.id)?.summary.powerDelta).toBeGreaterThan(0);
  });

  it('宝石全链路：雕琢 → 孔位掩码校验 → 镶嵌 → 套装激活/卸下自动失效 → 升级与三合一升品合成', async () => {
    const guest = await createGuest();
    await topUp(guest.playerId, 3_000_000, 300_000);
    const heroes = await getHeroes(guest.headers);
    const heroId = heroes[0]!.id;

    // 雕琢 gem_1 (蓝, socketMask=255), gem_2 (蓝, socketMask=192 仅限 6/7 孔), gem_5 (黄, socketMask=252 限 2..7 孔)
    const craft = async (templateId: string) => {
      const r = await app.inject({
        method: 'POST',
        url: '/api/v1/p7/gems/craft',
        headers: guest.headers,
        payload: { templateId },
      });
      expect(r.statusCode).toBe(200);
      return P7MutationResponseSchema.parse(JSON.parse(r.body) as unknown);
    };

    await craft('gem_1');
    await craft('gem_1');
    await craft('gem_2');
    const s1 = await craft('gem_5');
    const blue1a = s1.state.gems[0]!;
    const blue1b = s1.state.gems[1]!;
    const blueMask192 = s1.state.gems[2]!;
    const yellow5 = s1.state.gems[3]!;

    // gem_2 socketMask=192 不能镶嵌到 0 号孔
    const badSocket = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/gems/socket',
      headers: guest.headers,
      payload: { heroId, socketIndex: 0, gemId: blueMask192.id },
    });
    expect(badSocket.statusCode).toBe(400);

    // 镶嵌 blue1a 到 0 号孔，此时尚未满足 蓝1+黄1 套装
    await app.inject({
      method: 'POST',
      url: '/api/v1/p7/gems/socket',
      headers: guest.headers,
      payload: { heroId, socketIndex: 0, gemId: blue1a.id },
    });

    const hitSuit = catalog.gems.suits.find(
      (s) => s.blueCount === 1 && s.yellowCount === 1 && s.redCount === 0 && s.rank === 1,
    )!;
    const failSuit = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/gems/activate-suit',
      headers: guest.headers,
      payload: { heroId, suitId: hitSuit.id },
    });
    expect(failSuit.statusCode).toBe(400);
    expect((JSON.parse(failSuit.body) as { code: string }).code).toBe('PREREQUISITE_NOT_MET');

    // 已镶嵌的 blue1a 不可作为合成耗材
    const failSynthEquipped = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/gems/synthesize',
      headers: guest.headers,
      payload: { mode: 'UPGRADE', primaryGemId: blue1b.id, materialGemIds: [blue1a.id] },
    });
    expect(failSynthEquipped.statusCode).toBe(409);

    // 镶嵌 yellow5 到 2 号孔，激活套装成功
    await app.inject({
      method: 'POST',
      url: '/api/v1/p7/gems/socket',
      headers: guest.headers,
      payload: { heroId, socketIndex: 2, gemId: yellow5.id },
    });
    const suitOk = P7MutationResponseSchema.parse(
      JSON.parse(
        (
          await app.inject({
            method: 'POST',
            url: '/api/v1/p7/gems/activate-suit',
            headers: guest.headers,
            payload: { heroId, suitId: hitSuit.id },
          })
        ).body,
      ) as unknown,
    );
    expect(suitOk.state.heroActiveSuits).toHaveLength(1);
    const bonusWithSuit = suitOk.state.heroBonuses.find((b) => b.heroId === heroId)!.summary;
    expect(bonusWithSuit.activeGemSuit?.satisfied).toBe(true);

    // 卸下 yellow5 后套装自动失效清除
    const afterUnequip = P7MutationResponseSchema.parse(
      JSON.parse(
        (
          await app.inject({
            method: 'POST',
            url: '/api/v1/p7/gems/socket',
            headers: guest.headers,
            payload: { heroId, socketIndex: 2, gemId: null },
          })
        ).body,
      ) as unknown,
    );
    expect(afterUnequip.state.heroActiveSuits).toHaveLength(0);

    // 卸下 blue1a 并执行同阶升级合成（blue1a + blue1b → blue1a Lv.2）
    await app.inject({
      method: 'POST',
      url: '/api/v1/p7/gems/socket',
      headers: guest.headers,
      payload: { heroId, socketIndex: 0, gemId: null },
    });
    const upgRes = P7MutationResponseSchema.parse(
      JSON.parse(
        (
          await app.inject({
            method: 'POST',
            url: '/api/v1/p7/gems/synthesize',
            headers: guest.headers,
            payload: { mode: 'UPGRADE', primaryGemId: blue1a.id, materialGemIds: [blue1b.id] },
          })
        ).body,
      ) as unknown,
    );
    expect(upgRes.state.gems.find((g) => g.id === blue1a.id)?.level).toBe(2);
    expect(upgRes.state.gems.find((g) => g.id === blue1b.id)).toBeUndefined();

    // 三合一升品合成：3 颗蓝品（blue1a + blueMask192 + yellow5）→ 1 颗紫品
    const promoRes = P7MutationResponseSchema.parse(
      JSON.parse(
        (
          await app.inject({
            method: 'POST',
            url: '/api/v1/p7/gems/synthesize',
            headers: guest.headers,
            payload: {
              mode: 'PROMOTE',
              primaryGemId: blue1a.id,
              materialGemIds: [blueMask192.id, yellow5.id],
            },
          })
        ).body,
      ) as unknown,
    );
    expect(promoRes.state.gems).toHaveLength(1);
    const promotedTmpl = catalog.gems.templates.find((t) => t.id === promoRes.state.gems[0]!.templateId)!;
    expect(promotedTmpl.quality).toBe('PURPLE');
  });

  it('符文全链路：铭刻 → 二合一合成晋阶 → 装配 8 槽与共鸣套装激活', async () => {
    const guest = await createGuest();
    await topUp(guest.playerId, 5_000_000, 500_000);
    const heroes = await getHeroes(guest.headers);
    const heroId = heroes[0]!.id;

    // 合成 3 枚 5 阶伤害符石（每次二合一需要 2 枚同阶，5阶需要 16 枚 1 阶 → 3 枚 5 阶共 48 枚？太慢，直接用 4 枚合成测试 1→2→3，且测 8 槽装配）
    // 先验证 1->2->3 合成与异种拒绝，再用直接升级方式构建 3 枚 5 阶验证套装或直接合成 48 枚（48次内存inject很快，<100ms）
    const craftRune = async (runeType: number) => {
      const r = await app.inject({
        method: 'POST',
        url: '/api/v1/p7/runes/craft',
        headers: guest.headers,
        payload: { runeType },
      });
      expect(r.statusCode).toBe(200);
      return P7MutationResponseSchema.parse(JSON.parse(r.body) as unknown);
    };

    await craftRune(1);
    const rDiff = await craftRune(2);
    const state1 = P7StateResponseSchema.parse(
      JSON.parse((await app.inject({ method: 'GET', url: '/api/v1/p7/state', headers: guest.headers })).body) as unknown,
    );
    const runeA = state1.state.runes.find((r) => r.runeType === 1)!;
    const runeB = rDiff.state.runes.find((r) => r.runeType === 2)!;

    // 异种符文禁止合成
    const badSynth = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/runes/synthesize',
      headers: guest.headers,
      payload: { primaryRuneId: runeA.id, materialRuneIds: [runeB.id] },
    });
    expect(badSynth.statusCode).toBe(400);

    // 批量合成出 3 枚 5 阶伤害符石（1 阶 -> 5 阶需 16 枚/颗，共 48 枚，仅 48 次内存 inject）
    const makeRank5 = async () => {
      let pool: string[] = [];
      for (let i = 0; i < 16; i += 1) {
        const res = await craftRune(1);
        const created = res.state.runes.filter((r) => r.rank === 1 && r.runeType === 1 && !pool.includes(r.id));
        pool.push(...created.map((c) => c.id));
      }
      // 只取新造的 16 枚逐级两两合成 4 轮
      pool = pool.slice(-16);
      for (let round = 0; round < 4; round += 1) {
        const nextPool: string[] = [];
        for (let i = 0; i < pool.length; i += 2) {
          const sr = await app.inject({
            method: 'POST',
            url: '/api/v1/p7/runes/synthesize',
            headers: guest.headers,
            payload: { primaryRuneId: pool[i]!, materialRuneIds: [pool[i + 1]!] },
          });
          expect(sr.statusCode).toBe(200);
          nextPool.push(pool[i]!);
        }
        pool = nextPool;
      }
      return pool[0]!;
    };

    const r5a = await makeRank5();
    const r5b = await makeRank5();
    const r5c = await makeRank5();

    for (const [slotIndex, runeId] of [
      [0, r5a],
      [1, r5b],
      [2, r5c],
    ] as const) {
      const er = await app.inject({
        method: 'POST',
        url: '/api/v1/p7/runes/equip',
        headers: guest.headers,
        payload: { heroId, slotIndex, runeId },
      });
      expect(er.statusCode).toBe(200);
    }

    const finalState = P7StateResponseSchema.parse(
      JSON.parse((await app.inject({ method: 'GET', url: '/api/v1/p7/state', headers: guest.headers })).body) as unknown,
    );
    const heroBonus = finalState.state.heroBonuses.find((b) => b.heroId === heroId)!.summary;
    expect(heroBonus.activeRuneSet?.requiredCount).toBe(3);
    expect(heroBonus.activeRuneSet?.minRank).toBe(5);
    expect(heroBonus.percentageBonuses.dmgBonus).toBeGreaterThan(0.02);
    expect(heroBonus.percentageBonuses.dmgReduction).toBeGreaterThanOrEqual(0.02);
  });
});
