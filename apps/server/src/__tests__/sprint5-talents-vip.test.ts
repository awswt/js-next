import { describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  AuthResponseSchema,
  INITIAL_MAIN_HERO_DIVINE_SOUL,
  INITIAL_MAIN_HERO_PRACTICE,
  MainHeroTalentUpgradeResponseSchema,
  MainHeroTalentsResponseSchema,
  PlayerStateResponseSchema,
  VipClaimResponseSchema,
  VipMeResponseSchema,
} from '@js/shared';
import { buildApp } from '../app.js';
import { createRepositories } from '../db/repositories.js';

const TEST_JWT_SECRET = 'p9-sprint5-talents-vip-test-secret-012345';

async function createTestApp(nowFn: () => number): Promise<FastifyInstance> {
  return buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: TEST_JWT_SECRET,
    jwtTtlSec: 30 * 86_400,
    now: nowFn,
    authRateLimit: false,
    gmEnabled: false,
    gmAccount: false,
    redisUrl: null,
  });
}

async function registerPlayer(app: FastifyInstance, username: string) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/register',
    payload: { username, password: 'sprint5-password' },
  });
  expect(res.statusCode).toBe(201);
  return AuthResponseSchema.parse(res.json());
}

describe('Phase 9 Sprint 5: 主角四形态独立天赋升星 + VIP 等级礼包/每日福利', () => {
  it('四形态独立天赋升星：初始修为/神魂扣费、独立页面、未解锁拒绝与战力加成', async () => {
    const now = Date.UTC(2026, 11, 22, 8, 0, 0);
    const app = await createTestApp(() => now);
    try {
      const auth = await registerPlayer(app, 'talent_tester');
      const headers = { authorization: `Bearer ${auth.token}` };

      // 1. 初始状态：4 个独立天赋页，1001 已解锁，1002~1004 未解锁，初始货币 200 修为 / 50 神魂
      const stateBefore = PlayerStateResponseSchema.parse(
        (await app.inject({ method: 'GET', url: '/api/v1/player/state', headers })).json(),
      );
      const mainHeroBefore = stateBefore.heroes.find((h) => h.isMainHero)!;

      const initRes = await app.inject({ method: 'GET', url: '/api/v1/main-hero/talents', headers });
      expect(initRes.statusCode).toBe(200);
      const talents = MainHeroTalentsResponseSchema.parse(initRes.json());
      expect(talents.pages.map((p) => p.formId)).toEqual(['1001', '1002', '1003', '1004']);
      expect(talents.currencies.practice).toBe(INITIAL_MAIN_HERO_PRACTICE);
      expect(talents.currencies.divineSoul).toBe(INITIAL_MAIN_HERO_DIVINE_SOUL);
      expect(talents.pages[0]?.owned).toBe(true);
      expect(talents.pages[1]?.owned).toBe(false);

      // 2. 未解锁形态 1002 升星被 PREREQUISITE_NOT_MET 拒绝
      const lockedRes = await app.inject({
        method: 'POST',
        url: '/api/v1/main-hero/talents/upgrade',
        headers,
        payload: { formId: '1002' },
      });
      expect(lockedRes.statusCode).toBe(400);
      expect(lockedRes.json().code).toBe('PREREQUISITE_NOT_MET');

      // 3. 初始 200 修为不足以支付 1001 第 1 星（army_stars value=1 消耗 2000 修为）
      const initialPage1001 = talents.pages.find((p) => p.formId === '1001')!;
      expect(initialPage1001.nextCost).toEqual({ practice: 2000, divineSoul: 0 });
      const poorInitRes = await app.inject({
        method: 'POST',
        url: '/api/v1/main-hero/talents/upgrade',
        headers,
        payload: { formId: '1001' },
      });
      expect(poorInitRes.statusCode).toBe(400);
      expect(poorInitRes.json().code).toBe('INSUFFICIENT_RESOURCES');
      expect(poorInitRes.json().message).toContain('修为不足：需要 2000');

      // 4. 补充修为后 1001 连升 5 星（army_stars value 1..5 每星 2000 修为，共消耗 10000）
      await app.context.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        await repos.mainHero.upsertCurrencies(auth.playerId, 10000, 100, now);
      });
      for (let expectedStar = 1; expectedStar <= 5; expectedStar += 1) {
        const upRes = await app.inject({
          method: 'POST',
          url: '/api/v1/main-hero/talents/upgrade',
          headers,
          payload: { formId: '1001' },
        });
        expect(upRes.statusCode).toBe(200);
        const up = MainHeroTalentUpgradeResponseSchema.parse(upRes.json());
        expect(up.stars).toBe(expectedStar);
        expect(up.page.stars).toBe(expectedStar);
        expect(up.tier).toBe(0);
        expect(up.starInTier).toBe(expectedStar);
        expect(up.cost).toEqual({ practice: 2000, divineSoul: 0 });
        expect(up.currencies).toEqual({
          practice: 10000 - expectedStar * 2000,
          divineSoul: 100,
        });
      }

      // 5 星合计词条：spec_attack 240×2 + spec_spell 120 → atkFlat 600；spec_defence 180；spec_hp 180
      const midTalents = MainHeroTalentsResponseSchema.parse(
        (await app.inject({ method: 'GET', url: '/api/v1/main-hero/talents', headers })).json(),
      );
      const midPage1001 = midTalents.pages.find((p) => p.formId === '1001')!;
      expect(midPage1001.bonuses.atkFlat).toBe(600);
      expect(midPage1001.bonuses.defFlat).toBe(180);
      expect(midPage1001.bonuses.hpFlat).toBe(180);
      expect(midPage1001.nextCost).toEqual({ practice: 2000, divineSoul: 0 });

      // 5. 第 6 星需要 2000 修为，当前余额 0 → 400 INSUFFICIENT_RESOURCES
      const poorRes = await app.inject({
        method: 'POST',
        url: '/api/v1/main-hero/talents/upgrade',
        headers,
        payload: { formId: '1001' },
      });
      expect(poorRes.statusCode).toBe(400);
      expect(poorRes.json().code).toBe('INSUFFICIENT_RESOURCES');

      // 6. 校验主角属性与战力因星阶天赋而提升
      const stateAfter = PlayerStateResponseSchema.parse(
        (await app.inject({ method: 'GET', url: '/api/v1/player/state', headers })).json(),
      );
      const mainHeroAfter = stateAfter.heroes.find((h) => h.isMainHero)!;
      expect(mainHeroAfter.stats.atk).toBeGreaterThan(mainHeroBefore.stats.atk);
      expect(mainHeroAfter.stats.hp).toBeGreaterThan(mainHeroBefore.stats.hp);
      expect(stateAfter.player.combatPower).toBeGreaterThan(stateBefore.player.combatPower);

      // 7. 解锁 1002 并补充修为，验证四形态独立星级互不覆盖
      await app.context.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        await repos.mainHero.addForm(auth.playerId, '1002', 'test', now);
        await repos.mainHero.upsertCurrencies(auth.playerId, 4000, 100, now);
      });
      const up1002Res = await app.inject({
        method: 'POST',
        url: '/api/v1/main-hero/talents/upgrade',
        headers,
        payload: { formId: '1002' },
      });
      expect(up1002Res.statusCode).toBe(200);
      const up1002 = MainHeroTalentUpgradeResponseSchema.parse(up1002Res.json());
      expect(up1002.currencies).toEqual({ practice: 2000, divineSoul: 100 });
      const finalTalents = MainHeroTalentsResponseSchema.parse(
        (await app.inject({ method: 'GET', url: '/api/v1/main-hero/talents', headers })).json(),
      );
      expect(finalTalents.pages.find((p) => p.formId === '1001')?.stars).toBe(5);
      expect(finalTalents.pages.find((p) => p.formId === '1002')?.stars).toBe(1);
      // 当前形态 1001：生效总加成 = 1001 自身 5 星 + 四形态 isall（此时尚无 isall 星）
      expect(finalTalents.totalBonuses.atkFlat).toBe(600);
      expect(finalTalents.totalBonuses.defFlat).toBe(180);
      expect(finalTalents.totalBonuses.hpFlat).toBe(180);
    } finally {
      await app.close();
    }
  });

  it('VIP 等级礼包与每日福利：等级校验、一次性防重领、同日防重领与次日重置', async () => {
    let currentTime = Date.UTC(2026, 11, 22, 8, 0, 0);
    const app = await createTestApp(() => currentTime);
    try {
      const auth = await registerPlayer(app, 'vip_claims_tester');
      const headers = { authorization: `Bearer ${auth.token}` };

      // 1. VIP 0 无法领取每日福利或 VIP 1 礼包
      const dailyVip0 = await app.inject({ method: 'POST', url: '/api/v1/vip/claim-daily', headers });
      expect(dailyVip0.statusCode).toBe(400);
      expect(dailyVip0.json().code).toBe('PREREQUISITE_NOT_MET');
      const levelVip0 = await app.inject({
        method: 'POST',
        url: '/api/v1/vip/claim-level',
        headers,
        payload: { level: 1 },
      });
      expect(levelVip0.statusCode).toBe(400);
      expect(levelVip0.json().code).toBe('PREREQUISITE_NOT_MET');

      // 2. 提升至 VIP 2（growth = 350）
      await app.context.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        await repos.players.update(auth.playerId, { vipGrowth: 350, vipLevel: 2, updatedAt: currentTime });
      });

      const vipBefore = VipMeResponseSchema.parse(
        (await app.inject({ method: 'GET', url: '/api/v1/vip/me', headers })).json(),
      );
      expect(vipBefore.level).toBe(2);
      expect(vipBefore.claimedLevelGifts).toEqual([]);
      expect(vipBefore.dailyClaimedToday).toBe(false);
      expect(vipBefore.dailyGift?.level).toBe(2);

      // 3. 领取 VIP 1 等级礼包成功，重复领取返回 409
      const claimL1 = await app.inject({
        method: 'POST',
        url: '/api/v1/vip/claim-level',
        headers,
        payload: { level: 1 },
      });
      expect(claimL1.statusCode).toBe(200);
      const l1Parsed = VipClaimResponseSchema.parse(claimL1.json());
      expect(l1Parsed.kind).toBe('LEVEL_GIFT');
      expect(l1Parsed.level).toBe(1);
      expect(l1Parsed.vip.claimedLevelGifts).toContain(1);

      const dupL1 = await app.inject({
        method: 'POST',
        url: '/api/v1/vip/claim-level',
        headers,
        payload: { level: 1 },
      });
      expect(dupL1.statusCode).toBe(409);

      // 4. VIP 3 礼包仍被 PREREQUISITE_NOT_MET 拒绝
      const lockedL3 = await app.inject({
        method: 'POST',
        url: '/api/v1/vip/claim-level',
        headers,
        payload: { level: 3 },
      });
      expect(lockedL3.statusCode).toBe(400);
      expect(lockedL3.json().code).toBe('PREREQUISITE_NOT_MET');

      // 5. 领取当日每日福利成功，同日重领返回 409
      const claimDaily1 = await app.inject({ method: 'POST', url: '/api/v1/vip/claim-daily', headers });
      expect(claimDaily1.statusCode).toBe(200);
      const d1Parsed = VipClaimResponseSchema.parse(claimDaily1.json());
      expect(d1Parsed.kind).toBe('DAILY');
      expect(d1Parsed.level).toBe(2);
      expect(d1Parsed.vip.dailyClaimedToday).toBe(true);

      const dupDaily = await app.inject({ method: 'POST', url: '/api/v1/vip/claim-daily', headers });
      expect(dupDaily.statusCode).toBe(409);

      // 6. 推进到次日 UTC，再次领取每日福利成功
      currentTime += 24 * 60 * 60 * 1000;
      const claimDailyNext = await app.inject({ method: 'POST', url: '/api/v1/vip/claim-daily', headers });
      expect(claimDailyNext.statusCode).toBe(200);
    } finally {
      await app.close();
    }
  });
});
