import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  AuthResponseSchema,
  Wp8ActionResponseSchema,
  Wp8GeneralBookResponseSchema,
  Wp8GeneralUpgradePageResponseSchema,
  Wp8ProgressionStateSchema,
} from '@js/shared';
import { buildApp } from '../app.js';
import { createRepositories } from '../db/repositories.js';

const TEST_SECRET = 'wp8-progression-e2e-secret-0123456789abcdef';
const apps = new Set<FastifyInstance>();

async function openApp(now: () => number, seed: () => number): Promise<FastifyInstance> {
  const app = await buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: TEST_SECRET,
    now,
    seedGenerator: seed,
    authRateLimit: false,
    gmEnabled: false,
    gmAccount: false,
    redisUrl: null,
  });
  apps.add(app);
  return app;
}

async function login(app: FastifyInstance) {
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
  expect(res.statusCode).toBe(201);
  const auth = AuthResponseSchema.parse(res.json());
  // Ch.75：WP8 深度养成（将星录/兵书/圣阶/神将）路由级等级门禁 Lv.30；用例账号登录后统一拉到高等级，
  // 后续 setPlayer 只再补资源/个别等级覆盖。
  await app.context.db.client.execute({
    sql: 'UPDATE players SET level = 200 WHERE id = ?',
    args: [auth.playerId],
  });
  return auth;
}

async function setPlayer(
  app: FastifyInstance,
  playerId: string,
  patch: Partial<{ level: number; copper: number; gold: number; spirit: number; stamina: number }>,
): Promise<void> {
  await app.context.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    await repos.players.update(playerId, { ...patch, updatedAt: Date.now() });
  });
}

async function readState(app: FastifyInstance, headers: Record<string, string>) {
  const res = await app.inject({ method: 'GET', url: '/api/v1/p7/progression/state', headers });
  expect(res.statusCode).toBe(200);
  return Wp8ProgressionStateSchema.parse(res.json());
}

async function action(
  app: FastifyInstance,
  headers: Record<string, string>,
  url: string,
  payload: Record<string, unknown> = {},
) {
  const res = await app.inject({ method: 'POST', url, headers, payload });
  expect(res.statusCode).toBe(200);
  return Wp8ActionResponseSchema.parse(res.json());
}

afterEach(async () => {
  for (const app of [...apps]) {
    apps.delete(app);
    await app.close().catch(() => undefined);
  }
});

describe('Phase 9 WP8 深度养成 E2E', () => {
  it('状态/图鉴分页/神将录获取与上阵：真实加成进入战力且不可重复收录', async () => {
    const app = await openApp(() => Date.UTC(2026, 11, 22, 8, 0, 0), () => 1);
    const auth = await login(app);
    const headers = { authorization: `Bearer ${auth.token}` };

    const initial = await readState(app, headers);
    // ref: js-origin device general_star_params.max_round=5（已解码原表）
    expect(initial.generalStar.dailyLimit).toBe(5);
    expect(initial.generalStar.maxRound).toBe(5);
    expect(initial.generalUpgrades.configRows).toBe(8800);
    expect(initial.shengjie.totalCards).toBe(0);

    const oldRes = await app.inject({ method: 'GET', url: '/api/v1/p7/progression', headers });
    expect(oldRes.statusCode).toBe(200);

    const pageRes = await app.inject({
      method: 'GET',
      url: '/api/v1/p7/general-star-record?page=2&pageSize=25',
      headers,
    });
    expect(pageRes.statusCode).toBe(200);
    const page = Wp8GeneralUpgradePageResponseSchema.parse(pageRes.json());
    expect(page.total).toBe(8800);
    expect(page.rows).toHaveLength(25);
    expect(page.rows[0]?.id).toBe(26);

    const bookListRes = await app.inject({ method: 'GET', url: '/api/v1/p7/general-book', headers });
    expect(bookListRes.statusCode).toBe(200);
    const bookList = Wp8GeneralBookResponseSchema.parse(bookListRes.json());
    expect(bookList.summary.total).toBe(83);
    expect(bookList.items.every((item) => !item.owned)).toBe(true);

    const stateRes = await app.inject({ method: 'GET', url: '/api/v1/player/state', headers });
    const powerBefore = (stateRes.json() as { player: { combatPower: number } }).player.combatPower;

    await setPlayer(app, auth.playerId, { level: 200, copper: 100_000_000 });
    const acquired = await action(app, headers, '/api/v1/p7/general-book/acquire', {
      bookId: 'book_5',
    });
    expect(acquired.result.origId).toBe(5);
    const powerAfter = acquired.state.player.combatPower;
    expect(powerAfter).toBeGreaterThan(powerBefore);

    const duplicateAcquire = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/general-book/acquire',
      headers,
      payload: { bookId: 'book_5' },
    });
    expect(duplicateAcquire.statusCode).toBe(409);

    await action(app, headers, '/api/v1/p7/general-book/acquire', { bookId: 'book_14' });
    const deployed = await action(app, headers, '/api/v1/p7/general-book/deploy', {
      bookId: 'book_5',
      slot: 2,
    });
    expect(deployed.state.generalBook.deployedSlots).toEqual([
      { slot: 2, bookId: 'book_5', origId: 5 },
    ]);
    const swapped = await action(app, headers, '/api/v1/p7/general-book/deploy', {
      bookId: 'book_14',
      slot: 2,
    });
    expect(swapped.state.generalBook.deployedSlots).toEqual([
      { slot: 2, bookId: 'book_14', origId: 14 },
    ]);

    // PARITY-F02：book_5/book_14 不累计 id12；只有明月联军（原版 general_book_templates id=22）累计
    const actBefore = await app.inject({ method: 'GET', url: '/api/v1/activity', headers });
    expect(actBefore.statusCode).toBe(200);
    // ref: js-origin device/activity_quest_templates.json id=12 tips='神将录-明月联军' need_clear_times=1
    expect(actBefore.json().activityQuests.items.find((i: { id: number }) => i.id === 12).progress).toBe(0);

    await setPlayer(app, auth.playerId, { level: 200, copper: 100_000_000 });
    const mingyue = await action(app, headers, '/api/v1/p7/general-book/acquire', { bookId: 'book_22' });
    expect(mingyue.result.origId).toBe(22);
    const actAfter = await app.inject({ method: 'GET', url: '/api/v1/activity', headers });
    expect(actAfter.statusCode).toBe(200);
    const item12 = actAfter.json().activityQuests.items.find((i: { id: number }) => i.id === 12);
    expect(item12.progress).toBe(1);
    expect(item12.claimable).toBe(true);
    const dupBook = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/general-book/acquire',
      headers,
      payload: { bookId: 'book_22' },
    });
    expect(dupBook.statusCode).toBe(409);
    const actAfterDup = await app.inject({ method: 'GET', url: '/api/v1/activity', headers });
    expect(actAfterDup.json().activityQuests.items.find((i: { id: number }) => i.id === 12).progress).toBe(1);
    const claim12 = await app.inject({
      method: 'POST',
      url: '/api/v1/activity/quest-templates/12/claim',
      headers,
      payload: {},
    });
    expect(claim12.statusCode).toBe(200);
    // ref: js-origin device/activity_quest_templates.json id=12 award_type=8 award_param=80000（玩家经验）
    expect(claim12.json().rewards).toEqual([{ type: 'PLAYER_EXP', amount: 80000 }]);
    const dupClaim12 = await app.inject({
      method: 'POST',
      url: '/api/v1/activity/quest-templates/12/claim',
      headers,
      payload: {},
    });
    expect(dupClaim12.statusCode).toBe(409);
  });

  it('名将录抽卡/升阶/批量解析/分解：防重复扣卡与资源不足回滚', async () => {
    const app = await openApp(() => Date.UTC(2026, 11, 22, 8, 0, 0), () => 20261222);
    const auth = await login(app);
    const headers = { authorization: `Bearer ${auth.token}` };
    await setPlayer(app, auth.playerId, { gold: 10_000, copper: 100_000_000 });

    const draw1 = await action(app, headers, '/api/v1/p7/shengjie/draw', { mode: 'free' });
    const card = draw1.result.card as { id: string; templateId: string; upgradeId: number };
    expect(draw1.state.shengjie.totalCards).toBe(1);
    expect(draw1.state.shengjie.freeDrawsRemaining).toBe(1);
    const draw2 = await action(app, headers, '/api/v1/p7/shengjie/draw', { mode: 'free' });
    expect(draw2.state.shengjie.totalCards).toBe(2);
    const noFree = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/shengjie/draw',
      headers,
      payload: { mode: 'free' },
    });
    expect(noFree.statusCode).toBe(409);

    const beforeGold = draw2.state.player.gold;
    const goldDraw = await action(app, headers, '/api/v1/p7/shengjie/draw', { mode: 'gold' });
    expect(goldDraw.state.player.gold).toBe(beforeGold - 50);

    // 为目标卡牌补 20 张同名实例，验证单步与批量解析消耗
    await app.context.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      const now = Date.UTC(2026, 11, 22, 8, 0, 0);
      for (let i = 0; i < 20; i += 1) {
        await repos.wp8.shengjieCards.insert({
          id: `dup_${i}`,
          playerId: auth.playerId,
          templateId: card.templateId,
          upgradeId: card.upgradeId,
          source: 'seed',
          acquiredDateKey: '2026-12-22',
          createdAt: now + i,
          updatedAt: now + i,
        });
      }
    });

    const beforeUpgrade = await readState(app, headers);
    const targetBefore = beforeUpgrade.shengjie.cards.find((item) => item.id === card.id)!;
    const upgraded = await action(app, headers, '/api/v1/p7/shengjie/upgrade', {
      cardId: card.id,
    });
    const upgradedCard = upgraded.result.card as { upgradeId: number };
    expect(upgradedCard.upgradeId).toBeGreaterThan(targetBefore.upgradeId);
    expect(upgraded.state.shengjie.totalCards).toBeLessThan(23);

    const resolved = await action(app, headers, '/api/v1/p7/shengjie/resolve', {
      cardId: card.id,
      steps: 2,
    });
    expect(Number(resolved.result.stepsApplied)).toBeGreaterThanOrEqual(1);

    const beforeExchange = resolved.state.player.spirit;
    const exchanged = await action(app, headers, '/api/v1/p7/shengjie/exchange', {
      cardId: card.id,
    });
    expect(exchanged.state.player.spirit).toBeGreaterThan(beforeExchange);
    const doubleExchange = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/shengjie/exchange',
      headers,
      payload: { cardId: card.id },
    });
    expect(doubleExchange.statusCode).toBe(404);
    const afterDouble = await readState(app, headers);
    expect(afterDouble.player.spirit).toBe(exchanged.state.player.spirit);

    // 失败回滚：铜钱不足时金抽不新增卡
    await setPlayer(app, auth.playerId, { gold: 0 });
    const cardsBefore = afterDouble.shengjie.totalCards;
    const poorDraw = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/shengjie/draw',
      headers,
      payload: { mode: 'gold' },
    });
    expect(poorDraw.statusCode).toBe(400);
    expect((await readState(app, headers)).shengjie.totalCards).toBe(cardsBefore);
  });

  it('将星挑战/刷新/选将/复活：10 回合真实战斗、扣费与失败态拦截', async () => {
    let currentNow = Date.UTC(2026, 11, 22, 8, 0, 0);
    let seedValue = 100;
    const app = await openApp(() => currentNow, () => ++seedValue);
    const auth = await login(app);
    const headers = { authorization: `Bearer ${auth.token}` };
    await setPlayer(app, auth.playerId, {
      level: 30,
      copper: 100_000_000,
      gold: 100_000_000,
      spirit: 100_000_000,
    });

    const refreshed = await action(app, headers, '/api/v1/p7/general-star/refresh');
    expect(refreshed.state.generalStar.pool).toHaveLength(6);
    // ref: general_star_refresh_costs.param1=1000（已解码原表）
    expect(Number(refreshed.result.cost && (refreshed.result.cost as { amount: number }).amount)).toBe(1000);
    const pool = refreshed.state.generalStar.pool;
    const selected = await action(app, headers, '/api/v1/p7/general-star/select', {
      poolId: pool[0]!.id,
    });
    expect(selected.state.generalStar.selectedPoolId).toBe(pool[0]!.id);

    const challenged = await action(app, headers, '/api/v1/p7/general-star/challenge', {});
    const battleReport = challenged.result.battleReport as { maxRounds: number };
    expect(battleReport.maxRounds).toBe(5);
    expect(challenged.state.generalStar.dailyUsed).toBe(1);
    expect(typeof challenged.result.won).toBe('boolean');

    // 制造一个未结算失败挑战（若这次已获胜），验证复活与重复挑战拦截
    await app.context.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      const row = await repos.wp8.generalStar.findByPlayerId(auth.playerId);
      const active = {
        id: 'wp8-failed-challenge',
        enemyTemplateIds: ['hero_gen_67', 'hero_gen_68'],
        seed: 123,
        round: 1,
        usedRevives: 0,
        won: false,
        rounds: 5,
        createdAt: currentNow,
      };
      await repos.wp8.generalStar.upsert({
        playerId: auth.playerId,
        starLevel: row?.starLevel ?? 0,
        starExp: row?.starExp ?? 0,
        dailyDateKey: row?.dailyDateKey ?? '2026-12-22',
        dailyUsed: row?.dailyUsed ?? 1,
        refreshUsed: row?.refreshUsed ?? 1,
        poolJson: row?.poolJson ?? JSON.stringify(pool),
        selectedPoolId: row?.selectedPoolId ?? pool[0]!.id,
        activeChallengeJson: JSON.stringify(active),
        updatedAt: currentNow,
      });
    });
    const blocked = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/general-star/challenge',
      headers,
      payload: {},
    });
    expect(blocked.statusCode).toBe(409);
    const revived = await action(app, headers, '/api/v1/p7/general-star/revive', {
      challengeId: 'wp8-failed-challenge',
    });
    expect(revived.result.free).toBe(true);
    expect(Number(revived.result.cost && (revived.result.cost as { amount: number }).amount)).toBe(0);

    // 付费挑战按表扣铜钱：把已用次数放到免费次数之后
    await app.context.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      const row = await repos.wp8.generalStar.findByPlayerId(auth.playerId);
      await repos.wp8.generalStar.upsert({
        playerId: auth.playerId,
        starLevel: row?.starLevel ?? 0,
        starExp: row?.starExp ?? 0,
        dailyDateKey: '2026-12-22',
        dailyUsed: 2,
        refreshUsed: row?.refreshUsed ?? 1,
        poolJson: row?.poolJson ?? JSON.stringify(pool),
        selectedPoolId: row?.selectedPoolId ?? pool[0]!.id,
        activeChallengeJson: 'null',
        updatedAt: currentNow,
      });
    });
    const beforeCopper = (await readState(app, headers)).player.copper;
    const paid = await action(app, headers, '/api/v1/p7/general-star/challenge', {});
    // ref: general_star_challenge_costs idchallenge_time=2 param1=50000（已解码原表；免费次数 challenge_free_times=1）
    expect(beforeCopper - paid.state.player.copper).toBe(50_000);
  });

  it('将星录注入/升级与神将培养/兑换/任务/星图：失败回滚且加成进战力', async () => {
    const app = await openApp(() => Date.UTC(2026, 11, 22, 8, 0, 0), () => 77);
    const auth = await login(app);
    const headers = { authorization: `Bearer ${auth.token}` };
    await setPlayer(app, auth.playerId, { copper: 100_000_000, gold: 100_000_000 });

    const injected = await action(app, headers, '/api/v1/p7/general-star-record/inject', {
      generalId: '77',
      exp: 1000,
    });
    expect(injected.result.exp).toBe(1000);
    expect(injected.result.copperCost).toBe(100_000);

    const powerBeforeUpgrade = injected.state.player.combatPower;
    const upgraded = await action(app, headers, '/api/v1/p7/general-star-record/upgrade', {
      generalId: '77',
    });
    expect(upgraded.result.level).toBe(2);
    expect(upgraded.state.player.combatPower).toBeGreaterThan(powerBeforeUpgrade);

    const notEnoughExp = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/general-star-record/upgrade',
      headers,
      payload: { generalId: '77' },
    });
    expect(notEnoughExp.statusCode).toBe(400);

    await setPlayer(app, auth.playerId, { copper: 0 });
    const injectBefore = await readState(app, headers);
    const poorInject = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/general-star-record/inject',
      headers,
      payload: { generalId: '77', exp: 100 },
    });
    expect(poorInject.statusCode).toBe(400);
    expect((await readState(app, headers)).generalUpgrades.records[0]?.exp).toBe(
      injectBefore.generalUpgrades.records[0]?.exp,
    );

    // 神将任务 -> 橙魂 -> 技能点 -> 点亮星图
    const quest = await action(app, headers, '/api/v1/p7/divine-general/finish-quest', {
      questId: 'divine_quest_1',
    });
    expect(quest.state.divineGeneral.soul).toBe(1);
    const duplicateQuest = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/divine-general/finish-quest',
      headers,
      payload: { questId: 'divine_quest_1' },
    });
    expect(duplicateQuest.statusCode).toBe(409);

    const skill = await action(app, headers, '/api/v1/p7/divine-general/exchange', {
      kind: 'skill',
      amount: 1,
    });
    expect(skill.state.divineGeneral.soul).toBe(0);
    expect(skill.state.divineGeneral.skillPoints).toBeGreaterThanOrEqual(100);

    const powerBeforeStar = skill.state.player.combatPower;
    const starred = await action(app, headers, '/api/v1/p7/divine-general/star', {
      nodeId: '2',
    });
    expect(starred.state.divineGeneral.ownedNodeIds).toContain('2');
    expect(starred.state.player.combatPower).toBeGreaterThan(powerBeforeStar);
    const doubleStar = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/divine-general/star',
      headers,
      payload: { nodeId: '2' },
    });
    expect(doubleStar.statusCode).toBe(409);

    await setPlayer(app, auth.playerId, { copper: 100_000_000 });
    const soul = await action(app, headers, '/api/v1/p7/divine-general/exchange', {
      kind: 'soul',
      amount: 2,
    });
    expect(soul.state.divineGeneral.soul).toBe(2);
    const trained = await action(app, headers, '/api/v1/p7/divine-general/train', { count: 5 });
    expect(trained.state.divineGeneral.level).toBeGreaterThanOrEqual(2);
    expect(trained.state.divineGeneral.exp).toBeGreaterThanOrEqual(0);
  });

  it('残卷抄录队列：免费冷却/延迟领取/金币抄录/防重复领取/跨日重置', async () => {
    let currentNow = Date.UTC(2026, 11, 22, 8, 0, 0);
    let seed = 300;
    const app = await openApp(() => currentNow, () => ++seed);
    const auth = await login(app);
    const headers = { authorization: `Bearer ${auth.token}` };
    await setPlayer(app, auth.playerId, { gold: 1000 });

    const free = await action(app, headers, '/api/v1/p7/book-copy/free');
    const freeJob = free.result.job as { id: string; readyAt: number };
    expect(freeJob.readyAt).toBe(currentNow + 600_000);
    expect(free.state.bookCopy.queue).toHaveLength(1);

    currentNow += 10_000;
    const cooling = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/book-copy/free',
      headers,
      payload: {},
    });
    expect(cooling.statusCode).toBe(429);
    const notReady = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/book-copy/claim',
      headers,
      payload: { jobId: freeJob.id },
    });
    expect(notReady.statusCode).toBe(409);

    currentNow += 600_000;
    const claimed = await action(app, headers, '/api/v1/p7/book-copy/claim', {
      jobId: freeJob.id,
    });
    expect(claimed.state.bookCopy.scrolls).toBeGreaterThanOrEqual(2);
    expect(claimed.state.bookCopy.queue).toHaveLength(0);
    const doubleClaim = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/book-copy/claim',
      headers,
      payload: { jobId: freeJob.id },
    });
    expect(doubleClaim.statusCode).toBe(404);

    const goldBefore = claimed.state.player.gold;
    const gold = await action(app, headers, '/api/v1/p7/book-copy/gold');
    const goldJob = gold.result.job as { id: string };
    expect(gold.state.player.gold).toBe(goldBefore - 100);
    const goldClaim = await action(app, headers, '/api/v1/p7/book-copy/claim', {
      jobId: goldJob.id,
    });
    expect(goldClaim.state.bookCopy.scrolls).toBeGreaterThan(claimed.state.bookCopy.scrolls);

    await setPlayer(app, auth.playerId, { gold: 0 });
    const queuedBefore = goldClaim.state.bookCopy.queue.length;
    const poorGold = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/book-copy/gold',
      headers,
      payload: {},
    });
    expect(poorGold.statusCode).toBe(400);
    expect((await readState(app, headers)).bookCopy.queue.length).toBe(queuedBefore);

    currentNow += 24 * 60 * 60 * 1000;
    const nextDay = await readState(app, headers);
    expect(nextDay.bookCopy.freeUsed).toBe(0);
  });
});

describe('Phase 9 WP8 等级硬锁（Ch.75）', () => {
  it('1 级账号直调 WP8 路由返回 403 PREREQUISITE_NOT_MET，达到 Lv.30 后放行', async () => {
    const app = await openApp(() => Date.UTC(2026, 11, 22, 8, 0, 0), () => 1);
    // 绕过 login() 的等级提升，直接创建 1 级访客验证服务端硬锁。
    const guestRes = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
    expect(guestRes.statusCode).toBe(201);
    const guest = AuthResponseSchema.parse(guestRes.json());
    const headers = { authorization: `Bearer ${guest.token}` };

    const anon = await app.inject({ method: 'GET', url: '/api/v1/p7/progression/state' });
    expect(anon.statusCode).toBe(401);

    const locked = await app.inject({ method: 'GET', url: '/api/v1/p7/progression/state', headers });
    expect(locked.statusCode).toBe(403);
    expect(locked.json()).toMatchObject({
      code: 'PREREQUISITE_NOT_MET',
      details: { feature: 'wp8-progression', requiredLevel: 30, currentLevel: 1 },
    });
    // 旧入口 /p7/progression 同样归入 WP8 硬锁。
    const lockedOld = await app.inject({ method: 'GET', url: '/api/v1/p7/progression', headers });
    expect(lockedOld.statusCode).toBe(403);

    await setPlayer(app, guest.playerId, { level: 30 });
    const unlocked = await app.inject({ method: 'GET', url: '/api/v1/p7/progression/state', headers });
    expect(unlocked.statusCode).toBe(200);
    const unlockedOld = await app.inject({ method: 'GET', url: '/api/v1/p7/progression', headers });
    expect(unlockedOld.statusCode).toBe(200);
  });
});
