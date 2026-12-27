import { describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  AuthResponseSchema,
  MAIN_HERO_TALENT_FORM_IDS,
  MAIN_HERO_TALENT_MAX_STARS,
  MainHeroFormsResponseSchema,
  MainHeroStarTechUpgradeResponseSchema,
  MainHeroTalentUpgradeResponseSchema,
  MainHeroTalentsResponseSchema,
  PlayerStateResponseSchema,
  calcMainHeroFormTalentBonus,
  calcMainHeroTalentActiveBonus,
  calcMainHeroTalentUpgradeCost,
  getMainHeroTalentFormRows,
  getMainHeroTalentNextStep,
  type MainHeroStarTechUpgradeResponse,
} from '@js/shared';
import { buildApp } from '../app.js';
import { createRepositories } from '../db/repositories.js';
import { computeHeroStatsForRow, emptyTechSpiritState } from '../domain/player-modifiers.js';
import { loadMainHeroProgressionConfig } from '../services/main-hero-star-progression.js';
import { loadMainHeroTalentBonuses } from '../services/main-hero-talents.js';

const TEST_JWT_SECRET = 'wave-r5-main-hero-star-tech-test-secret-012345';

async function createTestApp(): Promise<FastifyInstance> {
  return buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: TEST_JWT_SECRET,
    jwtTtlSec: 30 * 86_400,
    now: () => Date.UTC(2026, 11, 22, 8, 0, 0),
    authRateLimit: false,
    gmEnabled: false,
    gmAccount: false,
    redisUrl: null,
  });
}

async function createPlayer(app: FastifyInstance) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/register',
    payload: { username: 'r5_star_player', password: 'r5-test-pass' },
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

describe('Wave R5 主角星灵科技与 army_stars 完整天赋表', () => {
  it('army_stars 760 行按四形态各 190 星归属，消耗/门槛与词条映射对齐原版', async () => {
    const config = await loadMainHeroProgressionConfig();
    expect(config.armyStarStarts.map((s) => s.armyid)).toEqual([2002, 2004, 2006, 2008]);
    expect(config.armyStars).toHaveLength(760);
    for (const formId of MAIN_HERO_TALENT_FORM_IDS) {
      const rows = getMainHeroTalentFormRows(config.armyStars, config.armyStarStarts, formId);
      expect(rows).toHaveLength(190);
      expect(rows[0]).toMatchObject({ value: 1, practice: 2000 });
      expect(rows[rows.length - 1]?.value).toBe(190);
      expect(rows.reduce((sum, row) => sum + row.practice, 0)).toBe(4_950_000);
      expect(
        calcMainHeroTalentUpgradeCost(config.armyStars, config.armyStarStarts, formId, 189),
      ).toEqual({ practice: 120_000, divineSoul: 14 });
      expect(
        calcMainHeroTalentUpgradeCost(
          config.armyStars,
          config.armyStarStarts,
          formId,
          MAIN_HERO_TALENT_MAX_STARS,
        ),
      ).toBeNull();
      expect(
        getMainHeroTalentNextStep(config.armyStars, config.armyStarStarts, formId, 9),
      ).toMatchObject({ stars: 10, practice: 3000, divineSoul: 0 });
      expect(
        getMainHeroTalentNextStep(config.armyStars, config.armyStarStarts, formId, 20),
      ).toMatchObject({ stars: 21, practice: 2800, divineSoul: 0, reqLevel: 120 });
      expect(
        getMainHeroTalentNextStep(config.armyStars, config.armyStarStarts, formId, 109),
      ).toMatchObject({ stars: 110, practice: 10_000, divineSoul: 2, reqLevel: 180 });
    }
    expect(getMainHeroTalentNextStep(config.armyStars, config.armyStarStarts, '9999', 0)).toBeNull();

    const page9 = calcMainHeroFormTalentBonus(config.armyStars, config.armyStarStarts, '1001', 9);
    expect(page9).toMatchObject({ atkFlat: 920, defFlat: 360, hpFlat: 360 });

    const full1001 = calcMainHeroFormTalentBonus(
      config.armyStars,
      config.armyStarStarts,
      '1001',
      190,
    );
    expect(full1001).toMatchObject({
      atkFlat: 30_600,
      defFlat: 14_400,
      hpFlat: 8_400,
      atkPct: 2.1,
      hpPct: 2.0,
      defPct: 1.8,
      dmgBonus: 6,
      dmgReduction: 6,
      critDamageBonus: 6,
      spdFlat: 0,
      critRateBonus: 0,
    });

    const allNine = { '1001': 9, '1002': 9, '1003': 9, '1004': 9 };
    expect(
      calcMainHeroTalentActiveBonus(config.armyStars, config.armyStarStarts, '1001', allNine),
    ).toMatchObject({ atkFlat: 1620, defFlat: 360, hpFlat: 360 });
    expect(
      calcMainHeroTalentActiveBonus(config.armyStars, config.armyStarStarts, '1002', allNine),
    ).toMatchObject({ atkFlat: 1220, defFlat: 560, hpFlat: 560 });
    expect(
      calcMainHeroTalentActiveBonus(config.armyStars, config.armyStarStarts, '1001', {
        '1001': 0,
        '1002': 8,
      }),
    ).toMatchObject({ atkFlat: 0, defFlat: 0, hpFlat: 0 });
    expect(
      calcMainHeroTalentActiveBonus(config.armyStars, config.armyStarStarts, '1001', {
        '1001': 0,
        '1002': 9,
      }),
    ).toMatchObject({ atkFlat: 100, defFlat: 0, hpFlat: 0 });
  });

  it('形态解锁进度按星灵科技节点等级计算，75% 预览门槛生效', async () => {
    const app = await createTestApp();
    try {
      const guest = await createPlayer(app);
      const now = Date.UTC(2026, 11, 22, 8, 0, 0);
      const setLevel = async (level: number) => {
        await app.context.db.withTransaction(async (tx) => {
          await createRepositories(tx).mainHero.upsertCurrencies(
            guest.playerId,
            500,
            50,
            now,
            level,
          );
        });
        return getForms(app, guest.token);
      };

      const start = await setLevel(0);
      expect(start.forms.find((f) => f.id === '1002')).toMatchObject({
        owned: false,
        unlockProgress: 0,
        previewUnlocked: false,
        requiredLevel: 70,
        requiredPractice: 310,
      });

      const below = await setLevel(52);
      expect(below.forms.find((f) => f.id === '1002')).toMatchObject({
        owned: false,
        unlockProgress: 0.7429,
        previewUnlocked: false,
      });

      const above = await setLevel(53);
      expect(above.forms.find((f) => f.id === '1002')).toMatchObject({
        owned: false,
        unlockProgress: 0.7571,
        previewUnlocked: true,
      });

      const unlocked = await setLevel(70);
      expect(unlocked.forms.find((f) => f.id === '1002')?.owned).toBe(true);
      expect(unlocked.forms.find((f) => f.id === '1002')).toMatchObject({
        owned: true,
        unlockProgress: 1,
        previewUnlocked: true,
      });
      expect(unlocked.forms.find((f) => f.id === '1003')?.owned).toBe(false);
    } finally {
      await app.close();
    }
  });

  it('星灵科技逐节点扣费并解锁四形态与战技，196 节点后不可再参悟', async () => {
    const app = await createTestApp();
    try {
      const guest = await createPlayer(app);
      const headers = { authorization: `Bearer ${guest.token}` };
      const now = Date.UTC(2026, 11, 22, 8, 0, 0);
      await app.context.db.withTransaction(async (tx) => {
        await createRepositories(tx).mainHero.upsertCurrencies(guest.playerId, 200_000, 100, now);
      });

      const unlockedFormsAt = new Map<number, string[]>();
      let last: MainHeroStarTechUpgradeResponse | null = null;
      for (let step = 1; step <= 49; step += 1) {
        const res = await app.inject({
          method: 'POST',
          url: '/api/v1/main-hero/star-tech/upgrade',
          headers,
        });
        expect(res.statusCode).toBe(200);
        const parsed = MainHeroStarTechUpgradeResponseSchema.parse(res.json());
        expect(parsed.value).toBe(step);
        expect(parsed.nodeValue).toBe(step);
        expect(parsed.nodeId).toBe(step * 2);
        expect(parsed.starTech.totalCount).toBe(196);
        expect(parsed.starTech.eligibleCount).toBe(step);
        expect(parsed.starTech.nextValue).toBe(step + 1);
        if (parsed.newlyUnlockedFormIds.length > 0) {
          unlockedFormsAt.set(step, parsed.newlyUnlockedFormIds);
        }
        last = parsed;
      }
      expect(last).not.toBeNull();
      expect(last!.level).toBe(98);
      expect(last!.value).toBe(49);
      expect(last!.cost).toBe(330);
      expect(last!.currencies).toEqual({ practice: 200_000 - 6365, divineSoul: 100 });
      expect(unlockedFormsAt.get(35)).toContain('1002');
      expect(unlockedFormsAt.get(42)).toContain('1003');
      expect(unlockedFormsAt.get(49)).toContain('1004');

      const forms = await getForms(app, guest.token);
      expect(forms.forms.filter((f) => f.owned).map((f) => f.id)).toEqual([
        '1001',
        '1002',
        '1003',
        '1004',
      ]);
      const ownedSkills = forms.skills.filter((s) => s.owned).map((s) => s.id);
      for (const skillId of ['2188', '2147', '2148', '2189', '2190', '2192', '2193']) {
        expect(ownedSkills).toContain(skillId);
      }
      expect(forms.progression.starTechLevel).toBe(98);
      expect(forms.progression.starTechValue).toBe(49);
      expect(forms.progression.practice).toBe(200_000 - 6365);

      // 旧 4 参 upsertCurrencies（修为/神魂变动）不得重置 starTechLevel
      await app.context.db.withTransaction(async (tx) => {
        await createRepositories(tx).mainHero.upsertCurrencies(guest.playerId, 100, 100, now);
      });
      const preserved = await getForms(app, guest.token);
      expect(preserved.progression.starTechLevel).toBe(98);
      expect(preserved.progression.practice).toBe(100);

      await app.context.db.withTransaction(async (tx) => {
        await createRepositories(tx).mainHero.upsertCurrencies(guest.playerId, 1000, 100, now, 392);
      });
      const full = await getForms(app, guest.token);
      expect(full.progression.starTechLevel).toBe(392);
      expect(full.progression.starTechValue).toBe(196);
      expect(full.progression.starTechNextName ?? null).toBeNull();

      const exhausted = await app.inject({
        method: 'POST',
        url: '/api/v1/main-hero/star-tech/upgrade',
        headers,
      });
      expect(exhausted.statusCode).toBe(409);
      expect(exhausted.json().code).toBe('CONFLICT');
      expect(exhausted.json().message).toContain('星灵科技已全部点亮（196/196）');
    } finally {
      await app.close();
    }
  });

  it('星阶天赋等级/星级/神魂门槛、当前形态+四形态共鸣加成与平战属性接入', async () => {
    const app = await createTestApp();
    try {
      const guest = await createPlayer(app);
      const headers = { authorization: `Bearer ${guest.token}` };
      const now = Date.UTC(2026, 11, 22, 8, 0, 0);
      await app.context.db.withTransaction(async (tx) => {
        await createRepositories(tx).mainHero.upsertCurrencies(guest.playerId, 100_000, 100, now);
      });

      for (let star = 1; star <= 20; star += 1) {
        const res = await app.inject({
          method: 'POST',
          url: '/api/v1/main-hero/talents/upgrade',
          headers,
          payload: { formId: '1001' },
        });
        expect(res.statusCode).toBe(200);
      }

      const gated = await app.inject({
        method: 'POST',
        url: '/api/v1/main-hero/talents/upgrade',
        headers,
        payload: { formId: '1001' },
      });
      expect(gated.statusCode).toBe(400);
      expect(gated.json().code).toBe('PREREQUISITE_NOT_MET');
      expect(gated.json().message).toContain('需要 Lv.120');

      await app.context.db.withTransaction(async (tx) => {
        await createRepositories(tx).players.update(guest.playerId, { level: 120, updatedAt: now });
      });
      const level21 = await app.inject({
        method: 'POST',
        url: '/api/v1/main-hero/talents/upgrade',
        headers,
        payload: { formId: '1001' },
      });
      expect(level21.statusCode).toBe(200);
      const up21 = MainHeroTalentUpgradeResponseSchema.parse(level21.json());
      expect(up21.stars).toBe(21);
      expect(up21.cost).toEqual({ practice: 2800, divineSoul: 0 });
      // 1..20 星合计 46000 修为（1..9=2000、10=3000、11..19=2400、20=3400），21 星 2800
      expect(up21.currencies).toEqual({ practice: 100_000 - 46_000 - 2800, divineSoul: 100 });

      await app.context.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        await repos.players.update(guest.playerId, { level: 180, updatedAt: now });
        await repos.mainHero.upsertTalent(guest.playerId, '1001', 109, now);
        await repos.mainHero.upsertCurrencies(guest.playerId, 1_000_000, 1, now);
      });
      const soulPoor = await app.inject({
        method: 'POST',
        url: '/api/v1/main-hero/talents/upgrade',
        headers,
        payload: { formId: '1001' },
      });
      expect(soulPoor.statusCode).toBe(400);
      expect(soulPoor.json().code).toBe('INSUFFICIENT_RESOURCES');
      expect(soulPoor.json().message).toContain('神魂不足：需要 2');

      await app.context.db.withTransaction(async (tx) => {
        await createRepositories(tx).mainHero.upsertCurrencies(guest.playerId, 1_000_000, 2, now);
      });
      const soulRich = await app.inject({
        method: 'POST',
        url: '/api/v1/main-hero/talents/upgrade',
        headers,
        payload: { formId: '1001' },
      });
      expect(soulRich.statusCode).toBe(200);
      const up110 = MainHeroTalentUpgradeResponseSchema.parse(soulRich.json());
      expect(up110.stars).toBe(110);
      expect(up110.cost).toEqual({ practice: 10_000, divineSoul: 2 });
      expect(up110.currencies).toEqual({ practice: 990_000, divineSoul: 0 });

      await app.context.db.withTransaction(async (tx) => {
        await createRepositories(tx).mainHero.upsertTalent(guest.playerId, '1001', 190, now);
      });
      const maxed = await app.inject({
        method: 'POST',
        url: '/api/v1/main-hero/talents/upgrade',
        headers,
        payload: { formId: '1001' },
      });
      expect(maxed.statusCode).toBe(409);
      expect(maxed.json().code).toBe('CONFLICT');
      expect(maxed.json().message).toContain('已达满星');

      // 四形态独立页签 + 当前形态(1001, 0 星) 只吃 1002 的 isall 共鸣行
      await app.context.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        for (const formId of ['1002', '1003', '1004']) {
          await repos.mainHero.addForm(guest.playerId, formId, 'test', now);
        }
        await repos.mainHero.upsertTalent(guest.playerId, '1001', 0, now);
        await repos.mainHero.upsertTalent(guest.playerId, '1002', 9, now);
      });
      const talents = MainHeroTalentsResponseSchema.parse(
        (
          await app.inject({
            method: 'GET',
            url: '/api/v1/main-hero/talents',
            headers,
          })
        ).json(),
      );
      const page1002 = talents.pages.find((p) => p.formId === '1002')!;
      expect(page1002.stars).toBe(9);
      expect(page1002.bonuses).toMatchObject({ atkFlat: 420, defFlat: 560, hpFlat: 560 });
      expect(talents.pages.find((p) => p.formId === '1001')?.stars).toBe(0);
      expect(talents.totalBonuses).toMatchObject({ atkFlat: 100, defFlat: 0, hpFlat: 0 });

      // 1001 满 190 星：页签值与 loadMainHeroTalentBonuses 一致，并接入主角平战属性
      await app.context.db.withTransaction(async (tx) => {
        await createRepositories(tx).mainHero.upsertTalent(guest.playerId, '1001', 190, now);
      });
      const { heroRow, bonus } = await app.context.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        const heroes = await repos.heroes.listByPlayer(guest.playerId);
        return {
          heroRow: heroes.find((h) => h.isMainHero)!,
          bonus: await loadMainHeroTalentBonuses(repos, guest.playerId),
        };
      });
      expect(bonus).toMatchObject({
        atkFlat: 30_700,
        defFlat: 14_400,
        hpFlat: 8_400,
        atkPct: 2.1,
        hpPct: 2.0,
        defPct: 1.8,
        dmgBonus: 6,
        dmgReduction: 6,
        critDamageBonus: 6,
      });

      const baseStats = computeHeroStatsForRow(heroRow, app.context.tables, {
        percentage: { hpPct: 0, atkPct: 0, defPct: 0, critRateBonus: 0, initRage: 0 },
        techSpirit: emptyTechSpiritState(),
      });
      const boosted = computeHeroStatsForRow(heroRow, app.context.tables, {
        percentage: { hpPct: 0, atkPct: 0, defPct: 0, critRateBonus: 0, initRage: 0 },
        techSpirit: emptyTechSpiritState(),
        mainHeroTalentBonuses: bonus,
      });
      expect(boosted.hp).toBeGreaterThan(baseStats.hp);
      expect(boosted.atk).toBeGreaterThan(baseStats.atk);
      expect(boosted.def).toBeGreaterThan(baseStats.def);
      expect(boosted.dmgBonus).toBeCloseTo(6);
      expect(boosted.dmgReduction).toBeCloseTo(0.95);
      expect(boosted.critDamage).toBeGreaterThan(baseStats.critDamage);

      const state = PlayerStateResponseSchema.parse(
        (
          await app.inject({
            method: 'GET',
            url: '/api/v1/player/state',
            headers,
          })
        ).json(),
      );
      expect(state.heroes.find((h) => h.isMainHero)?.stats.atk).toBeGreaterThanOrEqual(
        baseStats.atk,
      );
    } finally {
      await app.close();
    }
  });
});
