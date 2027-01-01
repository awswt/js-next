import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import {
  AuthResponseSchema,
  BattleReportSchema,
  CraftBetClaimSeasonGiftResponseSchema,
  CraftBetMatchReplayResponseSchema,
  CraftBetStateResponseSchema,
  CraftBetSubmitResponseSchema,
  ENABLED_CRAFT_BET_IDS,
  craftBetSeasonKey,
  craftBetSeasonStartMs,
  resolveCraftBetWindow,
  scoreCraftBetAnswer,
  computeBetPointsForRank,
  type CraftBetScoreRules,
} from '@js/shared';
import { buildApp } from '../app.js';
import { ensureSeasonSettled, loadCraftBetSeed } from '../services/wave7-craft-bet.js';

const TEST_JWT_SECRET = 'wave7-craft-bet-test-secret-0123456789';
let app: FastifyInstance;
let tempDir: string;
let seedCounter = 30_000;
const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
// ref: 2026-08-03 周一 17:00 (UTC+8) = 2026-08-03T09:00:00Z，第1轮窗口刚开启
let currentNow = Date.UTC(2026, 7, 3, 9, 0, 0);

interface Guest { token: string; playerId: string; headers: Record<string, string>; }
const guestTokens = new Map<string, Guest>();

async function createGuest(level = 30): Promise<Guest> {
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
  expect(res.statusCode).toBe(201);
  const auth = AuthResponseSchema.parse(JSON.parse(res.body) as unknown);
  await app.context.db.client.execute({
    sql: 'UPDATE players SET level = ?, copper = 500000, gold = 50000 WHERE id = ?',
    args: [level, auth.playerId],
  });
  const guest = { token: auth.token, playerId: auth.playerId, headers: { authorization: `Bearer ${auth.token}` } };
  guestTokens.set(guest.playerId, guest);
  return guest;
}

async function currencyOf(playerId: string, currency: string): Promise<number> {
  const r = await app.context.db.client.execute({
    sql: 'SELECT amount FROM wp7_player_currencies WHERE player_id = ? AND currency = ?',
    args: [playerId, currency],
  });
  return r.rows[0] ? Number(r.rows[0].amount) : 0;
}

async function getState(g: Guest) {
  const res = await app.inject({ method: 'GET', url: '/api/v1/craft-bet/state', headers: g.headers });
  expect(res.statusCode).toBe(200);
  return CraftBetStateResponseSchema.parse(JSON.parse(res.body) as unknown);
}

async function submitBet(g: Guest, betId: number, betChoice: string) {
  return app.inject({
    method: 'POST',
    url: '/api/v1/craft-bet/submit',
    headers: g.headers,
    payload: { betId, betChoice },
  });
}

const ENABLED_BET_IDS = ENABLED_CRAFT_BET_IDS;

interface SeedLike {
  betDefs: Array<{ id: number; startHour: number; endHour: number; enabled: boolean }>;
  enabledBetIds: number[];
  bet4Candidates: Array<{ choice: number }>;
  bet5Candidates: Array<{ choice: number }>;
  bet6Candidates: Array<{ choice: number }>;
  bet8ScoreOptions: Array<[number, number]>;
  betPointParams: Array<{ rank: number; top: number; adjust: number }>;
  rules: CraftBetScoreRules & {
    seasonWeekMode: string;
    topFourContestantCount: number;
    pointRankThreshold: number;
    consolationBetPoints: number;
    participantBonusMultiplier: number;
  };
}

let seed: SeedLike;

function timeRules(): Array<{ betId: number; startHour: number; endHour: number }> {
  return seed.betDefs.filter((b) => b.enabled).map((b) => ({ betId: b.id, startHour: b.startHour, endHour: b.endHour }));
}

beforeAll(async () => {
  tempDir = await mkdtemp(path.join(tmpdir(), 'js-wave7d-cb-'));
  app = await buildApp({
    logger: false,
    databaseUrl: `file:${path.join(tempDir, 'wave7d.db')}`,
    jwtSecret: TEST_JWT_SECRET,
    now: () => currentNow,
    seedGenerator: () => {
      seedCounter += 7919;
      return seedCounter >>> 0;
    },
    authRateLimit: false,
    gmAccount: false,
    redisUrl: null,
  });
  seed = JSON.parse(await readFile(path.join(app.context.tables.dir, 'wave7-craft-bet.json'), 'utf8')) as SeedLike;
}, 30_000);

afterAll(async () => {
  try {
    await app.close();
  } catch {
    /* ignore */
  }
  await new Promise((r) => setTimeout(r, 50));
  await rm(tempDir, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
});

describe('T7-D3 跨服争霸竞猜', () => {
  it('锦标赛模拟同种子双次字节级一致，赛季快照落库可重复读取', async () => {
    currentNow = Date.UTC(2026, 7, 3, 9, 0, 0);
    const g = await createGuest(41);
    const first = await getState(g);
    expect(first.seasonKey).toBe('2026-08-03');
    const rows1 = await app.context.db.client.execute({
      sql: 'SELECT tournament_json FROM wave7_craft_bet_seasons WHERE season_key = ?',
      args: ['2026-08-03'],
    });
    const matches1 = await app.context.db.client.execute({
      sql: 'SELECT match_index, stage, winner_contestant_id, win_a, win_b, reports_json FROM wave7_craft_bet_matches WHERE season_key = ? ORDER BY match_index',
      args: ['2026-08-03'],
    });
    const m1 = await app.context.db.client.execute({
      sql: 'SELECT count(*) AS c FROM wave7_craft_bet_matches WHERE season_key = ?',
      args: ['2026-08-03'],
    });
    expect(Number(m1.rows[0]!.c)).toBe(16);
    // 清空赛季与对阵后重新模拟，验证确定性 // ref: T7-D3 任务卡单测#1
    await app.context.db.client.execute({ sql: 'DELETE FROM wave7_craft_bet_seasons WHERE season_key = ?', args: ['2026-08-03'] });
    await app.context.db.client.execute({ sql: 'DELETE FROM wave7_craft_bet_matches WHERE season_key = ?', args: ['2026-08-03'] });
    const second = await getState(g);
    expect(second.rounds).toHaveLength(5);
    expect(second.matches).toHaveLength(16);
    const rows2 = await app.context.db.client.execute({
      sql: 'SELECT tournament_json FROM wave7_craft_bet_seasons WHERE season_key = ?',
      args: ['2026-08-03'],
    });
    expect(String(rows2.rows[0]!.tournament_json)).toBe(String(rows1.rows[0]!.tournament_json));
    const matches2 = await app.context.db.client.execute({
      sql: 'SELECT match_index, stage, winner_contestant_id, win_a, win_b, reports_json FROM wave7_craft_bet_matches WHERE season_key = ? ORDER BY match_index',
      args: ['2026-08-03'],
    });
    expect(JSON.stringify(matches2.rows)).toBe(JSON.stringify(matches1.rows));
  });

  it('等级门禁、窗口边界、答案格式校验与重复提交覆盖', async () => {
    currentNow = Date.UTC(2026, 7, 3, 9, 0, 0);
    const low = await createGuest(40);
    const denied = await submitBet(low, 1, '1,2,3,4');
    expect(denied.statusCode).toBe(403);
    const deniedBody = JSON.parse(denied.body) as { code: string; message: string };
    expect(deniedBody.code).toBe('PREREQUISITE_NOT_MET');
    expect(deniedBody.message).toContain('Lv.41');

    const g = await createGuest(41);
    currentNow = Date.UTC(2026, 7, 3, 8, 0, 0);
    const notOpen = await submitBet(g, 1, '1,2,3,4');
    expect(notOpen.statusCode).toBe(409);
    expect((JSON.parse(notOpen.body) as { message: string }).message).toContain('尚未开启');

    currentNow = Date.UTC(2026, 7, 3, 9, 0, 0);
    const badLen = await submitBet(g, 1, '1,2,3');
    expect(badLen.statusCode).toBe(400);
    const dup = await submitBet(g, 1, '1,2,1,3');
    expect(dup.statusCode).toBe(400);
    const outOfPool = await submitBet(g, 1, '1,2,3,99');
    expect(outOfPool.statusCode).toBe(400);
    const badScore = await submitBet(g, 8, '9,9');
    expect(badScore.statusCode).toBe(400);

    const ok = await submitBet(g, 1, '1,2,3,4');
    expect(ok.statusCode).toBe(200);
    expect(CraftBetSubmitResponseSchema.parse(JSON.parse(ok.body) as unknown).betChoice).toBe('1,2,3,4');
    const resubmit = await submitBet(g, 1, '2,3,4,5');
    expect(resubmit.statusCode).toBe(200);
    const rows = await app.context.db.client.execute({
      sql: 'SELECT bet_choice, is_auto FROM wave7_craft_bet_entries WHERE season_key = ? AND bet_id = 1 AND member_id = ?',
      args: ['2026-08-03', g.playerId],
    });
    expect(rows.rows).toHaveLength(1);
    expect(String(rows.rows[0]!.bet_choice)).toBe('2,3,4,5');
    expect(Number(rows.rows[0]!.is_auto)).toBe(0);

    const st = await getState(g);
    const r1 = st.rounds.find((r) => r.betId === 1)!;
    expect(r1.windowStatus).toBe('OPEN');
    expect(r1.myChoice).toBe('2,3,4,5');
    expect(r1.correctChoice).toBeNull();
    expect(r1.myPoint).toBeNull();
    // 防剧透：OPEN 状态响应中任何轮次都不得含正确答案
    for (const r of st.rounds) {
      expect(r.correctChoice).toBeNull();
      expect(r.myPoint).toBeNull();
    }
  });

  it('封盘右端点拒绝提交，随后防剧透解锁并返回真实得分', async () => {
    const g = await createGuest(41);
    const seasonKey = craftBetSeasonKey(currentNow, seed.rules.seasonWeekMode);
    const w1 = resolveCraftBetWindow(1, seasonKey, timeRules(), ENABLED_BET_IDS);
    currentNow = w1.windowStartMs + 3600_000;
    expect((await submitBet(g, 1, '1,2,3,4')).statusCode).toBe(200);
    currentNow = w1.windowEndMs;
    const closed = await submitBet(g, 1, '1,2,3,4');
    expect(closed.statusCode).toBe(409);
    expect((JSON.parse(closed.body) as { code: string }).code).toBe('CONFLICT');

    const seasons = await app.context.db.client.execute({
      sql: 'SELECT tournament_json FROM wave7_craft_bet_seasons WHERE season_key = ?',
      args: [seasonKey],
    });
    const tournament = JSON.parse(String(seasons.rows[0]!.tournament_json)) as { answers: Record<string, string> };
    const correct = tournament.answers['1']!;
    const st = await getState(g);
    const r1 = st.rounds.find((r) => r.betId === 1)!;
    expect(r1.windowStatus).toBe('CLOSED');
    expect(r1.correctChoice).toBe(correct);
    expect(r1.myPoint).toBe(scoreCraftBetAnswer(1, '1,2,3,4', correct, seed.rules).point);
  });

  it('第五轮结束后统一结算：代选、积分发放、前15礼包领取幂等与押注商店闭环', async () => {
    const a = await createGuest(45);
    const b = await createGuest(45);
    const spectator = await createGuest(45);
    const seasonKey = craftBetSeasonKey(currentNow, seed.rules.seasonWeekMode);
    const rules = timeRules();
    const picksA: Record<number, string> = {
      1: '1,2,3,4',
      4: seed.bet4Candidates.slice(0, 4).map((c) => c.choice).join(','),
      5: seed.bet5Candidates.slice(0, 4).map((c) => c.choice).join(','),
      6: seed.bet6Candidates.slice(0, 4).map((c) => c.choice).join(','),
      8: seed.bet8ScoreOptions[0]!.join(','),
    };
    for (const betId of [1, 4, 5, 6, 8]) {
      const w = resolveCraftBetWindow(betId, seasonKey, rules, ENABLED_BET_IDS);
      currentNow = Math.floor((w.windowStartMs + w.windowEndMs) / 2);
      const r = await submitBet(a, betId, picksA[betId]!);
      expect(r.statusCode).toBe(200);
    }
    // B 只在第 1 题窗口内提交，其余 4 题逾期由系统确定性代选
    const w1 = resolveCraftBetWindow(1, seasonKey, rules, ENABLED_BET_IDS);
    const w24 = resolveCraftBetWindow(4, seasonKey, rules, ENABLED_BET_IDS);
    const w8 = resolveCraftBetWindow(8, seasonKey, rules, ENABLED_BET_IDS);
    // 回到第 1 题窗口内替 B 提交（结算前允许，过期窗口已不能改，因此直接写库模拟 B 在窗口内提交）
    await app.context.db.client.execute({
      sql: `INSERT INTO wave7_craft_bet_entries (season_key, bet_id, member_id, bet_choice, is_auto, point, submitted_at, updated_at)
            VALUES (?, 1, ?, '5,6,7,8', 0, 0, ?, ?)`,
      args: [seasonKey, b.playerId, w1.windowStartMs + 1000, w1.windowStartMs + 1000],
    });
    expect(w24.windowStartMs).toBeGreaterThan(w1.windowEndMs);

    currentNow = w8.windowEndMs + 1000;
    const stA = await getState(a);
    expect(stA.seasonSettled).toBe(true);
    const stB = await getState(b);
    expect(stB.seasonSettled).toBe(true);
    const stSpec = await getState(spectator);
    expect(stSpec.seasonSettled).toBe(true);

    const settleRows = await app.context.db.client.execute({
      sql: 'SELECT member_id, final_rank, total_point, bet_points_granted, gift_triples_json, gift_claimed FROM wave7_craft_bet_season_settlements WHERE season_key = ? ORDER BY final_rank',
      args: [seasonKey],
    });
    // ref: T7-D3 任务卡单测#4 — 手动参与的玩家有结算账本，未参与者 C 无账本且获得 0 积分（前两用例的两名玩家也参与过）
    const members = settleRows.rows.map((r) => String(r.member_id));
    expect(members).toContain(a.playerId);
    expect(members).toContain(b.playerId);
    expect(members).not.toContain(spectator.playerId);
    expect(settleRows.rows).toHaveLength(4);
    const participantCount = settleRows.rows.length;
    const bEntries = await app.context.db.client.execute({
      sql: 'SELECT bet_id, is_auto, point FROM wave7_craft_bet_entries WHERE season_key = ? AND member_id = ? ORDER BY bet_id',
      args: [seasonKey, b.playerId],
    });
    expect(bEntries.rows).toHaveLength(5);
    expect(bEntries.rows.filter((r) => Number(r.is_auto) === 0)).toHaveLength(1);
    expect(bEntries.rows.filter((r) => Number(r.is_auto) === 1)).toHaveLength(4);
    expect(await currencyOf(spectator.playerId, 'craft_bet_point')).toBe(0);

    const rowA = settleRows.rows.find((r) => String(r.member_id) === a.playerId)!;
    const rowB = settleRows.rows.find((r) => String(r.member_id) === b.playerId)!;
    const rankA = Number(rowA.final_rank);
    const rankB = Number(rowB.final_rank);
    expect(rankA).not.toBe(rankB);
    // ref: 押注积分公式 computeBetPointsForRank（bet_point_params 表）
    const expectPointsA = computeBetPointsForRank(rankA, seed.betPointParams, participantCount, seed.rules);
    expect(Number(rowA.bet_points_granted)).toBe(expectPointsA);
    expect(await currencyOf(a.playerId, 'craft_bet_point')).toBe(expectPointsA);
    expect(expectPointsA).toBeGreaterThan(0);

    const replayBefore = await app.inject({
      method: 'GET',
      url: `/api/v1/craft-bet/matches/15/replay?seasonKey=${seasonKey}`,
      headers: a.headers,
    });
    expect(replayBefore.statusCode).toBe(200);
    const replay = CraftBetMatchReplayResponseSchema.parse(JSON.parse(replayBefore.body) as unknown);
    expect(replay.reports.length).toBeGreaterThanOrEqual(3);
    expect(replay.reports.length).toBeLessThanOrEqual(5);
    for (const rep of replay.reports) BattleReportSchema.parse(rep);

    // 第 1 名领奖：5级符石×2（template 45 / 2 个）+ 金钻×5000；重复领取幂等不双发
    const topRow = settleRows.rows.find((r) => Number(r.final_rank) === 1)!;
    const topId = String(topRow.member_id);
    const topGuest = guestTokens.get(topId)!;
    expect(Number(topRow.bet_points_granted)).toBe(
      computeBetPointsForRank(1, seed.betPointParams, participantCount, seed.rules),
    );
    const beforeRunes = await app.context.db.client.execute({
      sql: "SELECT COUNT(*) AS c FROM p9_wp10_player_runes WHERE player_id = ? AND template_id = '45'",
      args: [topId],
    });
    const beforeDiamond = await currencyOf(topId, 'diamond');
    const beforeHeroToken = await currencyOf(topId, 'hero_token');
    const claim1 = await app.inject({
      method: 'POST',
      url: '/api/v1/craft-bet/claim-season-gift',
      headers: topGuest.headers,
      payload: { seasonKey, requestId: 'claim-gift-req-1' },
    });
    expect(claim1.statusCode).toBe(200);
    const cr1 = CraftBetClaimSeasonGiftResponseSchema.parse(JSON.parse(claim1.body) as unknown);
    expect(cr1.alreadyClaimed).toBe(false);
    expect(cr1.rewardLabels.join(',')).toContain('5级符石×2');
    expect(cr1.rewardLabels.join(',')).toContain('金钻×5000');
    // ref: M0-06 争霸竞猜排名礼包兑奖额外发 1 张英雄帖（treasure_types#56 hero_token）
    expect(cr1.rewardLabels.join(',')).toContain('英雄帖×1');
    const afterRunes = await app.context.db.client.execute({
      sql: "SELECT COUNT(*) AS c FROM p9_wp10_player_runes WHERE player_id = ? AND template_id = '45'",
      args: [topId],
    });
    expect(Number(afterRunes.rows[0]!.c) - Number(beforeRunes.rows[0]!.c)).toBe(2);
    expect((await currencyOf(topId, 'diamond')) - beforeDiamond).toBe(5000);
    expect((await currencyOf(topId, 'hero_token')) - beforeHeroToken).toBe(1);

    const claim2 = await app.inject({
      method: 'POST',
      url: '/api/v1/craft-bet/claim-season-gift',
      headers: topGuest.headers,
      payload: { seasonKey, requestId: 'claim-gift-req-2' },
    });
    const cr2 = CraftBetClaimSeasonGiftResponseSchema.parse(JSON.parse(claim2.body) as unknown);
    expect(cr2.alreadyClaimed).toBe(true);
    const afterRunes2 = await app.context.db.client.execute({
      sql: "SELECT COUNT(*) AS c FROM p9_wp10_player_runes WHERE player_id = ? AND template_id = '45'",
      args: [topId],
    });
    expect(Number(afterRunes2.rows[0]!.c)).toBe(Number(afterRunes.rows[0]!.c));
    // ref: M0-06 重复领取排名礼包不双发英雄帖
    expect((await currencyOf(topId, 'hero_token')) - beforeHeroToken).toBe(1);

    // 押注商店：商品 id=6 消耗 1000 押注积分兑换 20000 铜钱
    const beforePts = await currencyOf(topId, 'craft_bet_point');
    const beforeCopperRes = await app.context.db.client.execute({
      sql: 'SELECT copper FROM players WHERE id = ?',
      args: [topId],
    });
    const beforeCopper = Number(beforeCopperRes.rows[0]!.copper);
    const buy = await app.inject({
      method: 'POST',
      url: '/api/v1/simple-shop/buy',
      headers: topGuest.headers,
      payload: { id: 6, requestId: 'buy-bet-shop-1' },
    });
    expect(buy.statusCode).toBe(200);
    expect(await currencyOf(topId, 'craft_bet_point')).toBe(beforePts - 1000);
    const afterCopperRes = await app.context.db.client.execute({
      sql: 'SELECT copper FROM players WHERE id = ?',
      args: [topId],
    });
    expect(Number(afterCopperRes.rows[0]!.copper) - beforeCopper).toBe(20000);
  });

  it('未封盘前战报回放被拒，未参与且无排名者领奖 404', async () => {
    // 新开一个独立赛季日测试封盘前禁看：用当前已结算赛季做“他人无账本”验证
    const nobody = await createGuest(45);
    const r = await app.inject({
      method: 'POST',
      url: '/api/v1/craft-bet/claim-season-gift',
      headers: nobody.headers,
      payload: { seasonKey: '2026-08-03', requestId: 'nobody-claim-1' },
    });
    expect(r.statusCode).toBe(404);
    // 当前处于最终窗口结束之后，若请求未来赛季（下一周）的战报应被 CONFLICT 拒绝
    const nextWeek = await app.inject({
      method: 'GET',
      url: '/api/v1/craft-bet/matches/15/replay?seasonKey=2026-08-10',
      headers: nobody.headers,
    });
    expect(nextWeek.statusCode).toBe(409);
  });

  it('存档备份排除表覆盖 5 张新表', async () => {
    const repo = await readFile(path.join(process.cwd(), 'src/db/backup-repository.ts'), 'utf8');
    for (const t of [
      'wave7_craft_bet_seasons',
      'wave7_craft_bet_entries',
      'wave7_craft_bet_matches',
      'wave7_craft_bet_season_settlements',
      'wave7_craft_support_reward_claims',
    ]) {
      expect(repo).toContain(t);
    }
  });

  it('种子规则校验：默认 seed 合法且保留 supportSuccess 契约文案，topFourContestantCount≠16 被加载期拒绝', async () => {
    // ref: PHASE-7-TASK-LIST.md L3900/L5181 texts.supportSuccess 契约键与 L3779 原文
    const loaded = await loadCraftBetSeed(app.context.tables.dir);
    expect(loaded.rules.topFourContestantCount).toBe(16);
    expect(loaded.texts.supportSuccess).toBe('支持成功。如果您支持的选手获胜，您将获得支持奖励。');
    // ref: PHASE-7-TASK-LIST.md L4392 SNAKE_SEED_ORDER 固定 16 强签表，非法 seed 加载期拒绝
    const dir = await mkdtemp(path.join(tmpdir(), 'js-wave7d-cb-badseed-'));
    try {
      const tablesDir = path.join(dir, 'seed');
      await cp(app.context.tables.dir, tablesDir, { recursive: true });
      const seedPath = path.join(tablesDir, 'wave7-craft-bet.json');
      const raw = JSON.parse(await readFile(seedPath, 'utf8')) as { rules: Record<string, unknown> };
      raw.rules.topFourContestantCount = 15;
      await writeFile(seedPath, JSON.stringify(raw), 'utf8');
      await expect(loadCraftBetSeed(tablesDir)).rejects.toThrow('签表固定 16');
    } finally {
      await rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
    }
  });

  it('计分系数由种子 rules 驱动且无封顶（自定义 2/3/额外 4,2,1/比分 7 生效）', async () => {
    // ref: PHASE-7-TASK-LIST.md L3844-3857 原版公式 point = hitCount*scorePerSetItem + exactPos*scorePerExactPosItem + extra，总分 = 5 题之和无 cap
    // ref: PHASE-7-TASK-LIST.md L5194-5195 rules.maxSingleBetPoint/maxTotalSeasonPoint 为契约数据字段，不参与计分
    const dir = await mkdtemp(path.join(tmpdir(), 'js-wave7d-cb-cfg-'));
    const tablesDir = path.join(dir, 'seed');
    await cp(app.context.tables.dir, tablesDir, { recursive: true });
    const seedPath = path.join(tablesDir, 'wave7-craft-bet.json');
      const raw = JSON.parse(await readFile(seedPath, 'utf8')) as { rules: Record<string, unknown> };
    raw.rules.scorePerSetItem = 2;
    raw.rules.scorePerExactPosItem = 3;
    raw.rules.extraBonusByExactPos = { '4': 4, '3': 2, '2': 1 };
    raw.rules.scorelineFullPoint = 7;
    await writeFile(seedPath, JSON.stringify(raw), 'utf8');
    let cfgNow = Date.UTC(2026, 7, 10, 9, 30, 0); // 2026-08-10 周一 17:30 UTC+8（第1轮 OPEN）
    const app2 = await buildApp({
      logger: false,
      databaseUrl: `file:${path.join(dir, 'cfg.db')}`,
      tablesDir,
      jwtSecret: TEST_JWT_SECRET,
      now: () => cfgNow,
      seedGenerator: () => {
        seedCounter += 7919;
        return seedCounter >>> 0;
      },
      authRateLimit: false,
      gmAccount: false,
      redisUrl: null,
    });
    try {
      const reg = await app2.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
      expect(reg.statusCode).toBe(201);
      const auth = AuthResponseSchema.parse(JSON.parse(reg.body) as unknown);
      await app2.context.db.client.execute({
        sql: 'UPDATE players SET level = ? WHERE id = ?',
        args: [45, auth.playerId],
      });
      const headers = { authorization: `Bearer ${auth.token}` };
      const st = await app2.inject({ method: 'GET', url: '/api/v1/craft-bet/state', headers });
      expect(st.statusCode, st.body).toBe(200);
      const seasonRow = await app2.context.db.client.execute({
        sql: 'SELECT tournament_json FROM wave7_craft_bet_seasons WHERE season_key = ?',
        args: ['2026-08-10'],
      });
      const tournament = JSON.parse(String(seasonRow.rows[0]!.tournament_json)) as {
        answers: Record<string, string>;
      };
      // 五题全部按正确答案手动提交：排序题 hit=4*2 + exact=4*3 + extra=4 = 24 分；比分题 7 分
      for (const betId of [...ENABLED_BET_IDS]) {
        await app2.context.db.client.execute({
          sql: `INSERT INTO wave7_craft_bet_entries
                (season_key, bet_id, member_id, bet_choice, is_auto, point, submitted_at, updated_at)
                VALUES (?, ?, ?, ?, 0, 0, ?, ?)`,
          args: ['2026-08-10', betId, auth.playerId, tournament.answers[String(betId)]!, cfgNow, cfgNow],
        });
      }
      // 2026-08-15 20:00 UTC+8：总决赛竞猜已封盘，触发统一结算
      cfgNow = Date.UTC(2026, 7, 15, 12, 0, 0);
      const cfgSeed = await loadCraftBetSeed(tablesDir);
      await ensureSeasonSettled(app2.context, cfgSeed, '2026-08-10', cfgNow);
      const entries = await app2.context.db.client.execute({
        sql: 'SELECT bet_id, point FROM wave7_craft_bet_entries WHERE season_key = ? AND member_id = ? ORDER BY bet_id',
        args: ['2026-08-10', auth.playerId],
      });
      // ref: L3849 每道排序题 4*2 + 4*3 + 4 = 24，比分题 7
      expect(entries.rows.map((r) => Number(r.point))).toEqual([24, 24, 24, 24, 7]);
      const settle = await app2.context.db.client.execute({
        sql: `SELECT final_rank, total_point, bet_points_granted FROM wave7_craft_bet_season_settlements
              WHERE season_key = ? AND member_id = ?`,
        args: ['2026-08-10', auth.playerId],
      });
      expect(Number(settle.rows[0]!.final_rank)).toBe(1);
      // ref: L3857 赛季总分 = 5 题之和 = 24*4 + 7 = 103（无封顶）
      expect(Number(settle.rows[0]!.total_point)).toBe(103);
      // ref: 押注积分公式由 betPointParams 与参赛人数计算
      const expectedPoints = computeBetPointsForRank(
        1,
        cfgSeed.betPointParams,
        1,
        cfgSeed.rules,
      );
      expect(Number(settle.rows[0]!.bet_points_granted)).toBe(expectedPoints);
      const st2 = await app2.inject({ method: 'GET', url: '/api/v1/craft-bet/state', headers });
      expect(st2.statusCode, st2.body).toBe(200);
      const stateAfter = CraftBetStateResponseSchema.parse(JSON.parse(st2.body) as unknown);
      expect(stateAfter.rounds.map((r) => r.myPoint)).toEqual([24, 24, 24, 24, 7]);
      expect(stateAfter.rounds.map((r) => r.windowStatus)).toEqual([
        'REWARDED',
        'REWARDED',
        'REWARDED',
        'REWARDED',
        'REWARDED',
      ]);
    } finally {
      await app2.close().catch(() => undefined);
      await rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
    }
  }, 30_000);
});
