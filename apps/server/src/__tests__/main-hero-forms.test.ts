import { describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  AuthResponseSchema,
  BattleUnitSnapshotSchema,
  GmActionResponseSchema,
  INITIAL_MAIN_HERO_PRACTICE,
  MAIN_HERO_BATTLE_READY_SKILL_IDS,
  MAIN_HERO_SKILL_BY_ID,
  MAIN_HERO_SKILL_DEFS,
  MainHeroFormsResponseSchema,
  MainHeroStarTechUpgradeResponseSchema,
  MainHeroSwitchResponseSchema,
  PlayerStateResponseSchema,
  isMainHeroSkillBattleReady,
  isMainHeroSkillCompatible,
  isMainHeroSkillDomainCompatible,
  resolveMainHeroBattleSkills,
  selectTargets,
  simulateBattle,
  type MainHeroStarTechUpgradeResponse,
} from '@js/shared';
import { buildApp } from '../app.js';
import { createRepositories } from '../db/repositories.js';
import { loadPlayerBattleContext } from '../services/battle-context.js';
import { createBattleUnitSnapshot } from '../domain/battle-units.js';

const TEST_JWT_SECRET = 'p9-wp7-main-hero-forms-test-secret-012345';

async function createTestApp(): Promise<FastifyInstance> {
  return buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: TEST_JWT_SECRET,
    jwtTtlSec: 30 * 86_400,
    now: () => Date.UTC(2026, 11, 22, 8, 0, 0),
    authRateLimit: false,
    gmEnabled: true,
    gmAccount: false,
    gmAllowedUsernames: ['gm_p9_player'],
    redisUrl: null,
  });
}

async function createPlayer(app: FastifyInstance) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/register',
    payload: { username: 'gm_p9_player', password: 'p9-test-pass' },
  });
  expect(res.statusCode).toBe(201);
  return AuthResponseSchema.parse(res.json());
}

async function getForms(app: FastifyInstance, token: string) {
  const res = await app.inject({
    method: 'GET',
    url: '/api/v1/main-hero/forms',
    headers: { authorization: `Bearer ${token}` },
  });
  expect(res.statusCode).toBe(200);
  return MainHeroFormsResponseSchema.parse(res.json());
}

async function gmUnlockStarters(app: FastifyInstance, token: string) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/gm/main-hero-unlock-starters',
    headers: { authorization: `Bearer ${token}` },
    payload: {},
  });
  expect(res.statusCode).toBe(200);
  return GmActionResponseSchema.parse(res.json());
}

async function setAuthoritativeProbeState(
  app: FastifyInstance,
  playerId: string,
  level: number,
  nodes: Record<string, number>,
) {
  await app.context.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    await repos.players.update(playerId, { level, updatedAt: Date.now() });
    await repos.p5.growth.upsertTechSpirit(playerId, '{}', JSON.stringify(nodes), Date.now());
  });
}

describe('Phase 9 WP7 主角形态与原版权威规则', () => {
  it('新号只默认拥有 1001+2189；等级与星灵节点均不会自动发放未授权流派或英雄形态', async () => {
    const app = await createTestApp();
    try {
      const guest = await createPlayer(app);
      const initial = await getForms(app, guest.token);
      expect(initial.currentFormId).toBe('1001');
      expect(initial.currentActiveSkillId).toBe('2189');
      expect(initial.progression).toMatchObject({
        playerLevel: 1,
        practice: INITIAL_MAIN_HERO_PRACTICE,
        starTechValue: 0,
        starTechEligibleCount: 0,
        talentPagePreviewThreshold: 0.75,
      });
      expect(initial.forms.filter((f) => f.owned).map((f) => f.id)).toEqual(['1001']);
      expect(initial.skills.filter((s) => s.owned).map((s) => s.id)).toEqual(['2189']);

      const locked = await app.inject({
        method: 'POST',
        url: '/api/v1/main-hero/switch',
        headers: { authorization: `Bearer ${guest.token}` },
        payload: { formId: '1101' },
      });
      expect(locked.statusCode).toBe(403);
      expect(locked.json().code).toBe('MAIN_HERO_FORM_LOCKED');
      expect(locked.json().message).not.toContain('Lv.5');
      expect(locked.json().message).toContain('创角流程或 GM 调试');

      // 即使满级且伪造任意高阶星灵节点，P0 也不会把等级/节点冒充成原版解锁权威。
      await setAuthoritativeProbeState(app, guest.playerId, 999, {
        spirit_qinglong: 999,
        spirit_orig_98: 1,
        spirit_orig_378: 1,
      });
      const probed = await getForms(app, guest.token);
      expect(probed.forms.filter((f) => f.owned).map((f) => f.id)).toEqual(['1001']);
      expect(probed.skills.filter((s) => s.owned).map((s) => s.id)).toEqual(['2189']);
      expect(probed.forms.find((f) => f.id === '1002')?.unlock).toEqual({
        kind: 'star-tech',
        level: 70,
        requirePractice: 310,
      });
      expect(probed.forms.find((f) => f.id === '1101')?.unlock).toEqual({ kind: 'initial' });
    } finally {
      await app.close();
    }
  });

  it('即使 GM 总开关开启，游客与不在显式白名单的正式账号也不能调用任何 GM 指令', async () => {
    const app = await createTestApp();
    try {
      const guest = AuthResponseSchema.parse(
        (await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} })).json(),
      );
      const other = AuthResponseSchema.parse(
        (await app.inject({
          method: 'POST', url: '/api/v1/auth/register',
          payload: { username: 'ordinary_player', password: 'ordinary-test-pass' },
        })).json(),
      );
      for (const token of [guest.token, other.token]) {
        const denied = await app.inject({
          method: 'POST', url: '/api/v1/gm/main-hero-unlock-starters',
          headers: { authorization: `Bearer ${token}` }, payload: {},
        });
        expect(denied.statusCode).toBe(403);
        expect(denied.json().code).toBe('FORBIDDEN');
      }
    } finally {
      await app.close();
    }
  });

  it('GM 总开关开启但未配置白名单或密码时默认拒绝，不会放行姓名相近的普通账号', async () => {
    const saved = {
      password: process.env.GM_PASSWORD,
      allowed: process.env.GM_ALLOWED_USERNAMES,
      username: process.env.GM_USERNAME,
    };
    delete process.env.GM_PASSWORD;
    delete process.env.GM_ALLOWED_USERNAMES;
    delete process.env.GM_USERNAME;
    const app = await buildApp({
      logger: false,
      databaseUrl: ':memory:',
      jwtSecret: TEST_JWT_SECRET,
      jwtTtlSec: 30 * 86_400,
      now: () => Date.UTC(2026, 11, 22, 8, 0, 0),
      authRateLimit: false,
      gmEnabled: true,
      gmAccount: false,
      redisUrl: null,
    });
    try {
      for (const username of ['gm_admin', 'gm_admin_extra']) {
        const member = await app.inject({
          method: 'POST', url: '/api/v1/auth/register',
          payload: { username, password: 'ordinary-test-pass' },
        });
        const denied = await app.inject({
          method: 'POST', url: '/api/v1/gm/main-hero-unlock-starters',
          headers: { authorization: `Bearer ${AuthResponseSchema.parse(member.json()).token}` },
          payload: {},
        });
        expect(denied.statusCode).toBe(403);
        expect(denied.json().code).toBe('FORBIDDEN');
      }
    } finally {
      await app.close();
      for (const [key, value] of [
        ['GM_PASSWORD', saved.password],
        ['GM_ALLOWED_USERNAMES', saved.allowed],
        ['GM_USERNAME', saved.username],
      ] as const) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });

  it('GM 仅向白名单正式账号幂等发放六个流派与可结算初始战技，未接入规则的战技不入池不可装备，切换免费', async () => {
    const app = await createTestApp();
    try {
      const guest = await createPlayer(app);
      const headers = { authorization: `Bearer ${guest.token}` };
      const firstGrant = await gmUnlockStarters(app, guest.token);
      expect(firstGrant.message).toContain('6 个初始流派');
      expect(firstGrant.message).toContain('2 个可用初始战技');
      expect(firstGrant.playerState.player.mainHeroFormId).toBe('1001');
      expect(firstGrant.playerState.player.mainHeroActiveSkillId).toBe('2189');

      const secondGrant = await gmUnlockStarters(app, guest.token);
      expect(secondGrant.message).toContain('已全部拥有');

      const afterGrant = await getForms(app, guest.token);
      expect(afterGrant.forms.filter((f) => f.owned).map((f) => f.id)).toEqual([
        '1001', '1101', '1201', '1301', '1401', '1601', '1701',
      ]);
      const grantedSkillIds = afterGrant.skills.filter((s) => s.owned).map((s) => s.id);
      expect(grantedSkillIds).toHaveLength(3);
      expect(grantedSkillIds).toEqual(expect.arrayContaining(['2189', '2005', '2006']));
      expect(afterGrant.forms.find((f) => f.id === '1002')?.owned).toBe(false);
      expect(afterGrant.skills.find((s) => s.id === '2190')?.owned).toBe(false);
      expect(afterGrant.currentFormId).toBe('1001');
      // 发池只增加所有权，不擅自把玩家当前默认选择换招。
      expect(afterGrant.currentActiveSkillId).toBe('2189');

      const beforeState = PlayerStateResponseSchema.parse(
        (await app.inject({ method: 'GET', url: '/api/v1/player/state', headers })).json(),
      );

      // 1701 虽已拥有，但雷击需要尚未接入的混乱状态，禁止装备出战。
      const pendingNormal = await app.inject({
        method: 'POST',
        url: '/api/v1/main-hero/switch',
        headers,
        payload: { formId: '1701', activeSkillId: '2006' },
      });
      expect(pendingNormal.statusCode).toBe(400);
      expect(pendingNormal.json().code).toBe('PREREQUISITE_NOT_MET');

      // 1201（疾风轻骑）的普攻与通用战技 2005 均已接入，可零消耗切换。
      const crossStarter = await app.inject({
        method: 'POST',
        url: '/api/v1/main-hero/switch',
        headers,
        payload: { formId: '1201', activeSkillId: '2005' },
      });
      expect(crossStarter.statusCode).toBe(200);
      expect(MainHeroSwitchResponseSchema.parse(crossStarter.json())).toMatchObject({
        formId: '1201', activeSkillId: '2005', normalSkillId: '1001', changed: true,
      });

      // 1001 英雄形态也可使用六流派通用战技 2006；不引入额外货币、等级或冷却门槛。
      const crossHero = await app.inject({
        method: 'POST',
        url: '/api/v1/main-hero/switch',
        headers,
        payload: { formId: '1001', activeSkillId: '2006' },
      });
      expect(crossHero.statusCode).toBe(200);
      expect(MainHeroSwitchResponseSchema.parse(crossHero.json())).toMatchObject({
        formId: '1001', activeSkillId: '2006', changed: true,
      });

      const repeat = await app.inject({
        method: 'POST',
        url: '/api/v1/main-hero/switch',
        headers,
        payload: { formId: '1001', activeSkillId: '2006' },
      });
      expect(MainHeroSwitchResponseSchema.parse(repeat.json()).changed).toBe(false);

      const autoSwitch = await app.inject({
        method: 'POST',
        url: '/api/v1/main-hero/switch',
        headers,
        payload: { formId: '1101' },
      });
      expect(autoSwitch.statusCode).toBe(200);
      expect(MainHeroSwitchResponseSchema.parse(autoSwitch.json())).toMatchObject({
        formId: '1101', activeSkillId: '2006',
      });

      // 即便旧版本错误写入拥有的不可结算战技，也拒绝装备，避免空转/错范围进入战斗。
      await app.context.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        for (const legacyPendingId of ['2025', '2027', '2004']) {
          await repos.mainHero.addSkill(guest.playerId, legacyPendingId, 'gm', Date.now());
        }
      });
      for (const unsupportedId of ['2025', '2027', '2004']) {
        const unsupported = await app.inject({
          method: 'POST', url: '/api/v1/main-hero/switch', headers,
          payload: { formId: '1101', activeSkillId: unsupportedId },
        });
        expect(unsupported.statusCode, unsupportedId).toBe(400);
        expect(unsupported.json().code, unsupportedId).toBe('PREREQUISITE_NOT_MET');
      }
      // 2189 已接入战斗白名单，但在 1101 形态下仍应因星域不兼容被拒绝。
      const wrongDomainDefault = await app.inject({
        method: 'POST', url: '/api/v1/main-hero/switch', headers,
        payload: { formId: '1101', activeSkillId: '2189' },
      });
      expect(wrongDomainDefault.statusCode).toBe(400);
      expect(wrongDomainDefault.json().code).toBe('MAIN_HERO_SKILL_INCOMPATIBLE');

      const afterState = PlayerStateResponseSchema.parse(
        (await app.inject({ method: 'GET', url: '/api/v1/player/state', headers })).json(),
      );
      expect(afterState.player.gold).toBe(beforeState.player.gold);
      expect(afterState.player.copper).toBe(beforeState.player.copper);
      expect(afterState.player.spirit).toBe(beforeState.player.spirit);
      expect(afterState.player.stamina).toBe(beforeState.player.stamina);
      expect(afterState.player.level).toBe(beforeState.player.level);
    } finally {
      await app.close();
    }
  });

  it('星域限定战技保留归属元数据，但未接入结算前不能跨星域或提前装配', async () => {
    const app = await createTestApp();
    try {
      const guest = await createPlayer(app);
      await gmUnlockStarters(app, guest.token);
      // 仅为验证兼容分支，直接写入原版星域战技与 1002 形态；正常 P1 入口尚未开放。
      await app.context.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        const now = Date.now();
        await repos.mainHero.addForm(guest.playerId, '1002', 'gm', now);
        await repos.mainHero.addSkill(guest.playerId, '2190', 'gm', now);
      });
      const headers = { authorization: `Bearer ${guest.token}` };
      const wrongDomain = await app.inject({
        method: 'POST', url: '/api/v1/main-hero/switch', headers,
        payload: { formId: '1001', activeSkillId: '2190' },
      });
      expect(isMainHeroSkillDomainCompatible('2190', '1001')).toBe(false);
      expect(isMainHeroSkillDomainCompatible('2190', '1002')).toBe(true);
      expect(isMainHeroSkillCompatible('2190', '1002')).toBe(true);
      expect(wrongDomain.statusCode).toBe(400);
      expect(wrongDomain.json().code).toBe('MAIN_HERO_SKILL_INCOMPATIBLE');

      const rightDomain = await app.inject({
        method: 'POST', url: '/api/v1/main-hero/switch', headers,
        payload: { formId: '1002', activeSkillId: '2190' },
      });
      expect(rightDomain.statusCode).toBe(200);
      expect(isMainHeroSkillBattleReady('2190')).toBe(true);
    } finally {
      await app.close();
    }
  });

  it('42 个主角战技沿用原版抽取表数值，不再手写虚构倍率或附加效果', () => {
    expect(MAIN_HERO_SKILL_BY_ID.size).toBe(42);
    const expected = {
      '2189': { type: 'ULTIMATE', range: 'RANK', damageType: 'PHYSICAL', multiplier: 1.5 },
      '2190': { type: 'ULTIMATE', range: 'SINGLE_FRONT', damageType: 'PHYSICAL', multiplier: 1 },
      '2192': { type: 'ULTIMATE', range: 'SINGLE_FRONT', damageType: 'PHYSICAL', multiplier: 2 },
      '2193': { type: 'ULTIMATE', range: 'SINGLE_FRONT', damageType: 'MAGICAL', multiplier: 1 },
      '2027': { type: 'ULTIMATE', range: 'SINGLE_FRONT', damageType: 'PHYSICAL', multiplier: 2 },
      '2054': { type: 'ULTIMATE', range: 'ALL', damageType: 'MAGICAL', multiplier: 4 },
      '2004': { type: 'ULTIMATE', range: 'SINGLE_FRONT', damageType: 'PHYSICAL', multiplier: 5 },
      '2025': { type: 'ULTIMATE', range: 'BUFF_ALLY', damageType: 'NONE', multiplier: 0 },
      '2197': { type: 'ULTIMATE', range: 'HEAL_ALLY', damageType: 'HEAL', multiplier: 1 },
    } as const;
    for (const [id, fields] of Object.entries(expected)) {
      expect(MAIN_HERO_SKILL_BY_ID.get(id)?.battleSkill, id).toMatchObject(fields);
      expect(MAIN_HERO_SKILL_BY_ID.get(id)?.battleSkill.effects, id).toBeUndefined();
    }
    for (const skill of MAIN_HERO_SKILL_BY_ID.values()) {
      expect(skill.battleSkill.effects, skill.id).toBeUndefined();
      if (skill.kind === 'active') expect(skill.battleSkill.rageCost, skill.id).toBe(100);
    }
  });

  it('R3-C 白名单包含 2005/2006 与 16 个星灵/默认绝技；逐项验证 2005/2006 的范围、伤害类型、怒气与实际战斗结算', () => {
    const readyIds = [
      '2005', '2006',
      '2189', '2190', '2192', '2193',
      '2188', '2147', '2148', '2194', '2197', '2175',
      '2195', '2198', '2176', '2196', '2199', '2200',
    ];
    expect([...MAIN_HERO_BATTLE_READY_SKILL_IDS]).toEqual(readyIds);
    for (const skill of MAIN_HERO_SKILL_DEFS.filter((s) => s.kind === 'active')) {
      expect(isMainHeroSkillBattleReady(skill.id), skill.id).toBe(readyIds.includes(skill.id));
    }
    for (const pending of ['2027', '2004', '2025', '2054']) {
      expect(isMainHeroSkillBattleReady(pending), pending).toBe(false);
    }

    const targetIds = ['e0', 'e1', 'e2', 'e3', 'e4', 'e5', 'e6', 'e7', 'e8'];
    const enemies = targetIds.map((id, slot) => ({
      id, side: 'ENEMY' as const, slot, hp: 50_000, maxHp: 50_000, alive: true,
    }));
      const expected = {
        '2005': { formId: '1201', range: 'LANE', targets: ['e0', 'e3', 'e6'] },
        '2006': { formId: '1101', range: 'RANK', targets: ['e0', 'e1', 'e2'] },
      } as const;

    for (const id of ['2005', '2006'] as const) {
      const skill = MAIN_HERO_SKILL_BY_ID.get(id)!;
      const def = expected[id as keyof typeof expected];
      const resolved = resolveMainHeroBattleSkills(def.formId, id);
      expect(resolved.ultimateSkill, id).toMatchObject({
        id: `mh_skill_${id}`, range: def.range, damageType: 'PHYSICAL', multiplier: 2.5, rageCost: 100,
      });
      expect(skill.battleSkill.effects, id).toBeUndefined();
      expect(skill.battleSkill.range).toBe(def.range);
      const caster = { id: 'main', side: 'PLAYER' as const, slot: 0, hp: 50_000, maxHp: 50_000, alive: true };
      expect(
        selectTargets([caster, ...enemies], 'main', skill.battleSkill.range, skill.battleSkill.maxTargets).map((u) => u.id),
      ).toEqual(def.targets);

      const enemyUnits = enemies.map((enemy) => BattleUnitSnapshotSchema.parse({
        id: enemy.id, side: 'ENEMY', slot: enemy.slot, name: enemy.id,
        maxHp: enemy.hp, atk: 1, def: 0, speed: 1, critRate: 0, critDamage: 1.5,
        blockRate: 0, dodgeRate: 0, dmgBonus: 0, dmgReduction: 0, initRage: 0,
        normalSkill: MAIN_HERO_SKILL_BY_ID.get('1020')!.battleSkill,
      }));
      const main = BattleUnitSnapshotSchema.parse({
        id: 'main', side: 'PLAYER', slot: 0, name: 'main', maxHp: 50_000,
        atk: 400, def: 0, speed: 10_000, critRate: 0, critDamage: 1.5,
        blockRate: 0, dodgeRate: 0, dmgBonus: 0, dmgReduction: 0, initRage: 100,
        normalSkill: resolved.normalSkill, ultimateSkill: resolved.ultimateSkill,
      });
      const report = simulateBattle({ mode: 'PVE', seed: 20261222, maxRounds: 1, units: [main, ...enemyUnits] });
      const action = report.rounds[0]?.actions[0];
      expect(action, id).toMatchObject({ actionType: 'ULTIMATE_SKILL', skillId: `mh_skill_${id}`, targetIds: def.targets });
      expect(action?.actorRageAfter, id).toBe(0);
      const damage = action?.events.filter((event) => event.kind === 'DAMAGE') ?? [];
      expect(damage.map((event) => event.targetId), id).toEqual(def.targets);
      for (const event of damage) {
        expect(event.kind === 'DAMAGE' && event.amount, id).toBeGreaterThan(0);
      }
    }
  });

  it('相同 Seed 下默认形态使用 2189 原版绝技，切换到 2005 战技后战斗确定且结果不同', async () => {
    const app = await createTestApp();
    try {
      const guest = await createPlayer(app);
      const tables = app.context.tables;
      const firstStage = tables.stages[0];
      expect(firstStage).toBeDefined();
      const enemies = firstStage!.enemies.map((enemy, idx) => {
        const hero = tables.heroesById.get(enemy.heroId);
        expect(hero).toBeDefined();
        return createBattleUnitSnapshot({
          id: `enemy_${idx}`,
          side: 'ENEMY',
          slot: enemy.slot,
          hero: hero!,
          stats: {
            hp: 600, atk: 45, def: 12, speed: 90, critRate: 0.05, critDamage: 1.5,
            blockRate: 0, dodgeRate: 0, dmgBonus: 0, dmgReduction: 0, initRage: 0,
          },
          tables,
          name: hero!.name,
        });
      });
      const seed = 20261222;
      const emptyTechSpirit = { techLevels: {}, starSpiritNodes: {} };
      const ctxA = await app.context.db.withTransaction((tx) =>
        loadPlayerBattleContext(createRepositories(tx), tables, guest.playerId, emptyTechSpirit),
      );
      const mainA = ctxA.units.find((u) => u.templateId === 'hero_main');
      // R3-C：默认形态 1001 与绝技 2189 已接入战斗白名单，使用原版普攻与绝技快照。
      expect(mainA).toBeDefined();
      expect(mainA?.normalSkill.id).toBe('mh_skill_1115');
      expect(mainA?.ultimateSkill?.id).toBe('mh_skill_2189');
      const reportA1 = simulateBattle({ mode: 'PVE', seed, units: [...ctxA.units, ...enemies] });
      const reportA2 = simulateBattle({ mode: 'PVE', seed, units: [...ctxA.units, ...enemies] });
      expect(reportA1).toEqual(reportA2);

      await gmUnlockStarters(app, guest.token);
      const switchRes = await app.inject({
        method: 'POST',
        url: '/api/v1/main-hero/switch',
        headers: { authorization: `Bearer ${guest.token}` },
        payload: { formId: '1201', activeSkillId: '2005' },
      });
      expect(switchRes.statusCode).toBe(200);
      const ctxB = await app.context.db.withTransaction((tx) =>
        loadPlayerBattleContext(createRepositories(tx), tables, guest.playerId, emptyTechSpirit),
      );
      const mainB = ctxB.units.find((u) => u.normalSkill.id === 'mh_skill_1001');
      expect(mainB?.ultimateSkill?.id).toBe('mh_skill_2005');
      expect(mainB?.ultimateSkill?.multiplier).toBe(2.5);
      const reportB = simulateBattle({ mode: 'PVE', seed, units: [...ctxB.units, ...enemies] });
      expect(reportB.rounds).not.toEqual(reportA1.rounds);
    } finally {
      await app.close();
    }
  });

  it('R3-C/Wave R5 星灵科技扣费参悟到节点 70 解锁 1002，天赋升星不改变星灵进度', async () => {
    const app = await createTestApp();
    try {
      const player = await createPlayer(app);
      const headers = { authorization: `Bearer ${player.token}` };
      await app.context.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        await repos.mainHero.upsertCurrencies(player.playerId, 5000, 100, Date.now());
      });

      const initialForms = await getForms(app, player.token);
      expect(initialForms.forms.find((f) => f.id === '1002')?.owned).toBe(false);
      expect(initialForms.progression.starTechValue).toBe(0);

      // Wave R5：星灵科技逐节点扣 require_practice；前 35 个节点累计消耗 3705 修为，
      // 第 35 个节点 id=70（require_practice 310）点亮即解锁形态 1002 与其默认绝技 2190。
      let lastUpgrade: MainHeroStarTechUpgradeResponse | null = null;
      for (let step = 1; step <= 35; step += 1) {
        const up = await app.inject({
          method: 'POST',
          url: '/api/v1/main-hero/star-tech/upgrade',
          headers,
        });
        expect(up.statusCode).toBe(200);
        lastUpgrade = MainHeroStarTechUpgradeResponseSchema.parse(up.json());
        expect(lastUpgrade.value).toBe(step);
      }
      expect(lastUpgrade?.nodeId).toBe(70);
      expect(lastUpgrade?.level).toBe(70);
      expect(lastUpgrade?.cost).toBe(310);
      expect(lastUpgrade?.currencies.practice).toBe(5000 - 3705);
      expect(lastUpgrade?.newlyUnlockedFormIds).toContain('1002');
      expect(lastUpgrade?.newlyUnlockedSkillIds).toContain('2190');

      const unlocked = await getForms(app, player.token);
      expect(unlocked.progression.starTechLevel).toBe(70);
      expect(unlocked.progression.starTechValue).toBe(35);
      expect(unlocked.progression.practice).toBe(1295);
      expect(unlocked.progression.starTechNextRequirePractice).toBe(150);
      expect(unlocked.forms.find((f) => f.id === '1002')?.owned).toBe(true);
      expect(unlocked.skills.find((s) => s.id === '2190')?.owned).toBe(true);
      const beforeEligible = unlocked.progression.starTechEligibleCount ?? 0;
      expect(beforeEligible).toBe(35);

      const stateBefore = PlayerStateResponseSchema.parse(
        (await app.inject({ method: 'GET', url: '/api/v1/player/state', headers })).json(),
      );
      const heroBefore = stateBefore.heroes.find((h) => h.isMainHero)!;

      // 余额不足时参悟星灵被 INSUFFICIENT_RESOURCES 拒绝，且不改变进度
      await app.context.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        await repos.mainHero.upsertCurrencies(player.playerId, 0, 100, Date.now());
      });
      const poor = await app.inject({
        method: 'POST',
        url: '/api/v1/main-hero/star-tech/upgrade',
        headers,
      });
      expect(poor.statusCode).toBe(400);
      expect(poor.json().code).toBe('INSUFFICIENT_RESOURCES');
      expect(poor.json().message).toContain('修为不足');
      const stillLocked = await getForms(app, player.token);
      expect(stillLocked.progression.starTechValue).toBe(35);

      // 补充修为后给 1001 连升 3 颗天赋星（每颗 2000 修为），星灵科技进度保持不变
      await app.context.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        await repos.mainHero.upsertCurrencies(player.playerId, 6000, 100, Date.now());
      });
      for (let i = 0; i < 3; i += 1) {
        const up = await app.inject({
          method: 'POST',
          url: '/api/v1/main-hero/talents/upgrade',
          headers,
          payload: { formId: '1001' },
        });
        expect(up.statusCode).toBe(200);
      }

      const after = await getForms(app, player.token);
      expect(after.progression.practice).toBe(0);
      expect(after.progression.starTechLevel).toBe(70);
      expect(after.progression.starTechValue).toBe(35);
      expect(after.progression.starTechEligibleCount).toBe(beforeEligible);
      expect(after.forms.find((f) => f.id === '1002')?.owned).toBe(true);

      const stateAfter = PlayerStateResponseSchema.parse(
        (await app.inject({ method: 'GET', url: '/api/v1/player/state', headers })).json(),
      );
      const heroAfter = stateAfter.heroes.find((h) => h.isMainHero)!;
      // 3 颗天赋星（1 星 spec_attack 240 / 2 星 spec_defence 180 / 3 星 spec_spell 120）叠加星灵科技平战属性
      expect(heroAfter.stats.atk).toBeGreaterThan(heroBefore.stats.atk);
      expect(heroAfter.stats.def).toBeGreaterThanOrEqual(heroBefore.stats.def);
      expect(stateAfter.player.combatPower).toBeGreaterThanOrEqual(stateBefore.player.combatPower);
    } finally {
      await app.close();
    }
  });
});
