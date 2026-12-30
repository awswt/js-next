import { describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  AuthResponseSchema,
  PlayerStateResponseSchema,
  SpiritStateResponseSchema,
  resolveWp10PropertyAttributeBonuses,
} from '@js/shared';
import { buildApp } from '../app.js';
import { createRepositories } from '../db/repositories.js';
import { getSpiritIndex, loadSpiritsParity } from '../services/spirits-config.js';
import { loadPlayerBattleContext } from '../services/battle-context.js';
import { buildTeamAttributeBonuses, combineTeamAttributeBonuses } from '../services/team-attribute-bonuses.js';

const TEST_JWT_SECRET = 'p9-r3-s0-3-spirit-spec-secret-0123456789abcd';
const NOW = Date.UTC(2026, 11, 26, 8, 0, 0);

async function createTestApp(): Promise<FastifyInstance> {
  return buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: TEST_JWT_SECRET,
    jwtTtlSec: 30 * 86_400,
    now: () => NOW,
    authRateLimit: false,
    gmEnabled: false,
    gmAccount: false,
    redisUrl: null,
  });
}

interface Guest {
  token: string;
  playerId: string;
  headers: Record<string, string>;
}

async function createGuest(app: FastifyInstance): Promise<Guest> {
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
  expect(res.statusCode).toBe(201);
  const auth = AuthResponseSchema.parse(res.json());
  await app.context.db.client.execute({
    sql: 'UPDATE players SET level = ?, copper = ?, gold = ?, stamina = ?, max_stamina = ? WHERE id = ?',
    args: [10, 500_000, 50_000, 500, 500, auth.playerId],
  });
  return { token: auth.token, playerId: auth.playerId, headers: { authorization: `Bearer ${auth.token}` } };
}

/** 事务内加载玩家战斗上下文（与征战/竞技场同一入口）。 */
async function loadContext(app: FastifyInstance, playerId: string) {
  return app.context.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    return loadPlayerBattleContext(repos, app.context.tables, playerId, {
      techLevels: {},
      starSpiritNodes: {},
    });
  });
}

describe('R3-A S0-3 — 灵兽专精加成接入统一战力管道', () => {
  it('体质特技 Lv.5（param=400）→ 面板 HP、玩家战力与战斗单位 maxHp 同步提升；未解锁灵兽等级不加成', async () => {
    const app = await createTestApp();
    try {
      const guest = await createGuest(app);
      const parity = await loadSpiritsParity(app.context.tables.dir);
      const index = getSpiritIndex(parity);

      // 灵兽 Lv.80 解锁体质专精（unlockSpiritLevel=80）；spec 1 累计经验 = 前 5 级经验之和 → Lv.5
      let exp5 = 0;
      for (let level = 1; level <= 5; level += 1) exp5 += index.specExpByLevel.get(level) ?? 0;
      const expectedParam = index.specParamById.get(1005) ?? 0;
      expect(expectedParam).toBeGreaterThan(0);

      const baselineState = PlayerStateResponseSchema.parse(
        (await app.inject({ method: 'GET', url: '/api/v1/player/state', headers: guest.headers })).json(),
      );
      const baselineCtx = await loadContext(app, guest.playerId);
      expect(baselineCtx.roster.mods.teamAttributeBonuses).toBeUndefined();
      expect(baselineCtx.units.length).toBeGreaterThan(0);

      // 先访问一次灵兽面板以确保状态行已建立（ensureSpiritState 惰性建行）
      expect((await app.inject({ method: 'GET', url: '/api/v1/spirits/state', headers: guest.headers })).statusCode).toBe(200);

      // 写入灵兽状态行：等级 80 + 体质专精经验
      await app.context.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        await repos.spiritStates.update(guest.playerId, {
          level: 80,
          specsJson: JSON.stringify({ '1': { exp: exp5 } }),
        });
      });

      // 面板口径：专精已解锁且 param 与配置一致
      const spiritState = SpiritStateResponseSchema.parse(
        (await app.inject({ method: 'GET', url: '/api/v1/spirits/state', headers: guest.headers })).json(),
      );
      const hpSpec = spiritState.specs.find((spec) => spec.spec === 'spec_hp')!;
      expect(hpSpec.level).toBe(5);
      expect(hpSpec.unlocked).toBe(true);
      expect(hpSpec.param).toBe(expectedParam);

      const afterState = PlayerStateResponseSchema.parse(
        (await app.inject({ method: 'GET', url: '/api/v1/player/state', headers: guest.headers })).json(),
      );
      expect(spiritState.totalPower).toBe(afterState.player.combatPower);
      const afterCtx = await loadContext(app, guest.playerId);

      // 修正集合：专精加成按统一管道并入
      expect(afterCtx.roster.mods.teamAttributeBonuses?.flatBonuses).toEqual([{ stat: 'HP', value: expectedParam }]);

      // 面板 HP：每名武将提升 ≈ param × (1 + hpPct)（四舍五入误差 ≤ 1）
      const hpPct = afterCtx.roster.mods.percentage.hpPct ?? 0;
      const expectedHpDelta = expectedParam * (1 + hpPct);
      for (const before of baselineState.heroes) {
        const after = afterState.heroes.find((hero) => hero.id === before.id)!;
        expect(after).toBeDefined();
        expect(Math.abs(after.stats.hp - before.stats.hp - expectedHpDelta)).toBeLessThanOrEqual(1);
      }

      // 玩家总战力：随 HP 提升而上升
      expect(afterState.player.combatPower).toBeGreaterThan(baselineState.player.combatPower);

      // 战斗单位：maxHp 与面板 HP 同口径提升
      const baselineHpById = new Map(baselineCtx.units.map((unit) => [unit.id, unit.maxHp]));
      for (const unit of afterCtx.units) {
        const beforeHp = baselineHpById.get(unit.id);
        expect(beforeHp).toBeDefined();
        expect(Math.abs(unit.maxHp - beforeHp! - expectedHpDelta)).toBeLessThanOrEqual(1);
      }

      // 未达解锁灵兽等级（ref: spirit_spec_types.json spec_hp unlockSpiritLevel=40 → Lv.39 未解锁）
      await app.context.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        await repos.spiritStates.update(guest.playerId, { level: 39 });
      });
      const lockedState = PlayerStateResponseSchema.parse(
        (await app.inject({ method: 'GET', url: '/api/v1/player/state', headers: guest.headers })).json(),
      );
      const lockedCtx = await loadContext(app, guest.playerId);
      expect(lockedCtx.roster.mods.teamAttributeBonuses?.flatBonuses ?? []).toEqual([]);
      for (const before of baselineState.heroes) {
        const locked = lockedState.heroes.find((hero) => hero.id === before.id)!;
        expect(locked.stats.hp).toBe(before.stats.hp);
      }
      expect(lockedState.player.combatPower).toBe(baselineState.player.combatPower);
    } finally {
      await app.close();
    }
  });

  it('百分比专精同管道：敏捷→暴击率、幸运→免爆；等级/前置未满足的专精（力量、灵巧）不计入加成', async () => {
    const app = await createTestApp();
    try {
      const guest = await createGuest(app);
      const parity = await loadSpiritsParity(app.context.tables.dir);
      const index = getSpiritIndex(parity);
      const expFor = (target: number): number => {
        let total = 0;
        for (let level = 1; level <= target; level += 1) total += index.specExpByLevel.get(level) ?? 0;
        return total;
      };

      expect((await app.inject({ method: 'GET', url: '/api/v1/spirits/state', headers: guest.headers })).statusCode).toBe(200);
      const baselineState = PlayerStateResponseSchema.parse(
        (await app.inject({ method: 'GET', url: '/api/v1/player/state', headers: guest.headers })).json(),
      );
      const baselineCtx = await loadContext(app, guest.playerId);

      // ref: spirit_spec_types.json 解码后链路：
      //   2 精神(unlockSpiritLevel 40) → 3 幸运(45, 前置 2 Lv.20) → 4 敏捷(50, 前置 3 Lv.20)
      //   → 5 灵巧(55, 前置 4 Lv.20) → 6 力量(60, 前置 5 Lv.20) → 7 智慧(65, 前置 6 Lv.20)
      // 灵兽 Lv.100：精神 Lv.20 / 幸运 Lv.20 / 敏捷 Lv.40 解锁 → 免爆 6.0%→0.06、暴击 12.0→0.12；
      // 灵巧未培养(Lv.0, param=0)不加成；力量虽培养到 Lv.40 但前置灵巧 Lv.0<20 → locked 不加成。
      await app.context.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        await repos.spiritStates.update(guest.playerId, {
          level: 100,
          specsJson: JSON.stringify({
            '2': { exp: expFor(20) },
            '3': { exp: expFor(20) },
            '4': { exp: expFor(40) },
            '6': { exp: expFor(40) },
          }),
        });
      });

      const stateRes = await app.inject({ method: 'GET', url: '/api/v1/spirits/state', headers: guest.headers });
      if (stateRes.statusCode !== 200) throw new Error(`spirits/state ${stateRes.statusCode}: ${stateRes.body}`);
      const spiritState = SpiritStateResponseSchema.parse(stateRes.json());
      const unlockedBySpec = new Map(spiritState.specs.map((spec) => [spec.spec, spec.unlocked]));
      expect(unlockedBySpec.get('spec_crit')).toBe(true);
      expect(unlockedBySpec.get('spec_crit_reduce')).toBe(true);
      expect(unlockedBySpec.get('spec_attack')).toBe(false);
      // 灵巧前置满足(unlocked=true)但未培养 → param=0 不加成
      expect(unlockedBySpec.get('spec_defence')).toBe(true);
      // 体质 unlockSpiritLevel=40 已满足但未培养（等级 0、param=0）→ 不加成
      expect(unlockedBySpec.get('spec_hp')).toBe(true);
      expect(spiritState.specs.find((spec) => spec.spec === 'spec_hp')?.level).toBe(0);
      expect(spiritState.specs.find((spec) => spec.spec === 'spec_attack')?.level).toBe(40);

      const afterState = PlayerStateResponseSchema.parse(
        (await app.inject({ method: 'GET', url: '/api/v1/player/state', headers: guest.headers })).json(),
      );
      const afterCtx = await loadContext(app, guest.playerId);

      const specBonuses = afterCtx.roster.mods.teamAttributeBonuses!;
      expect(specBonuses.flatBonuses).toEqual([]);
      // ref: spirit_specs.json id=4040 param=12.0 → 0.12；id=3020 param=6.0 → 0.06
      expect(specBonuses.percentageBonuses.critRateBonus).toBeCloseTo(0.12, 6);
      expect(specBonuses.percentageBonuses.dmgReduction).toBeCloseTo(0.06, 6);
      expect(specBonuses.percentageBonuses.atkPct ?? 0).toBe(0);
      expect(specBonuses.percentageBonuses.defPct ?? 0).toBe(0);

      for (const before of baselineState.heroes) {
        const after = afterState.heroes.find((hero) => hero.id === before.id)!;
        const baseCrit = baselineCtx.roster.statsByHeroId.get(before.id)!.critRate;
        const baseReduction = baselineCtx.roster.statsByHeroId.get(before.id)!.dmgReduction;
        expect(after.stats.critRate).toBeCloseTo(Math.min(1, baseCrit + 0.12), 6);
        expect(after.stats.dmgReduction).toBeCloseTo(Math.min(0.95, baseReduction + 0.06), 6);
        // 力量/灵巧未解锁：攻击与防御不因专精变化
        expect(after.stats.atk).toBeCloseTo(before.stats.atk, 6);
        expect(after.stats.def).toBeCloseTo(before.stats.def, 6);
      }
      expect(afterState.player.combatPower).toBeGreaterThan(baselineState.player.combatPower);
    } finally {
      await app.close();
    }
  });

  it('S0-4 统一挂载点：多来源汇聚累加固定值并封顶减伤，空来源返回 undefined', () => {
    expect(buildTeamAttributeBonuses({})).toBeUndefined();
    expect(buildTeamAttributeBonuses({ spiritsParity: null, spiritRow: null })).toBeUndefined();
    expect(combineTeamAttributeBonuses([null, undefined])).toBeUndefined();
    expect(
      combineTeamAttributeBonuses([{ key: 'spiritSpec', bonuses: { flatBonuses: [], percentageBonuses: {} } }]),
    ).toBeUndefined();

    const merged = combineTeamAttributeBonuses([
      {
        key: 'spiritSpec',
        bonuses: resolveWp10PropertyAttributeBonuses({ spec_attack: 400, spec_crit: 300, spec_protection: 6000 }),
      },
      null,
      {
        key: 'legionTech',
        bonuses: resolveWp10PropertyAttributeBonuses({ spec_attack: 600, spec_hp: 1000, spec_protection: 6000, spec_dodge: 500 }),
      },
      {
        key: 'title',
        bonuses: { flatBonuses: [{ stat: 'ATK', value: 100 }, { stat: 'DEF', value: 50 }], percentageBonuses: { atkPct: 0.05 } },
      },
    ]);
    expect(merged).toBeDefined();
    expect(merged!.flatBonuses).toEqual([
      { stat: 'ATK', value: 1100 },
      { stat: 'DEF', value: 50 },
      { stat: 'HP', value: 1000 },
    ]);
    expect(merged!.percentageBonuses.critRateBonus).toBeCloseTo(3, 6);
    expect(merged!.percentageBonuses.dodgeRateBonus).toBeCloseTo(5, 6);
    expect(merged!.percentageBonuses.dmgReduction).toBeCloseTo(0.95, 6);
    expect(merged!.percentageBonuses.atkPct).toBeCloseTo(0.05, 6);
  });
});
