import { afterEach, describe, expect, it } from 'vitest';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import {
  AuthResponseSchema,
  Wave6cGuildLotteryDrawResponseSchema,
  Wave6cGuildLotteryStateResponseSchema,
  Wp13GuildStateResponseSchema,
  resolveOriginalTreasureReward,
  type Wave6cGuildLotteryPack,
  type Wave6cGuildLotteryRow,
} from '@js/shared';
import { buildApp } from '../app.js';
import { ensureWave6cGuildCitySchema } from '../db/wave6c-guild-city.schema.js';
import { loadWp13Catalog } from '../services/wp13-guild-nation.js';
import {
  drawWave6cGuildLottery,
  getWave6cGuildLotteryState,
  guildLotteryWeekKey,
  loadWave6cGuildLotteryPack,
  pickWeightedLotteryRow,
  resolveLotteryPool,
} from '../services/wave6c-guild-lottery.js';

/**
 * T6C-7 同盟抽奖（服务端权威）。
 *
 * 权威真源：
 * - js-origin/extracted/tables/device/guild_lotterys.json（80 行，10 个同盟等级 × 每级 8 行）；
 * - js-origin/source/.../GuildUI_3.cs：lottery_cost = 400（个人贡献），每日 5 次，概率按 ratio 加权；
 * - data/tables/seed/wave6c-guild-lottery.json（全量导出 + meta：costPerDraw 400 / dailyLimit 5 /
 *   singleDrawCount 1 / multiDrawCount 5）；
 * - 随机数：ctx.nextSeed() = 测试注入常量 12345 → Mulberry32 确定性 PRNG；
 *   测试侧用独立参考实现 mulberry32Ref 推导期望（不复用被测实现的 createSeededRng）。
 */

const TEST_SECRET = 'wave6c-guild-lottery-test-secret-0123456789';
const NOW = Date.UTC(2026, 11, 28, 12, 0, 0);
const DATE_KEY = '2026-12-28';
// ref: ISO-8601 周（2026-12-28 为周一，2026 年第 53 周）
const WEEK_KEY = '2026-W53';
const SEED = 12345;
const SEED_DIR = path.resolve(process.cwd(), '../../data/tables/seed');
const DEFAULT_PRACTICE = 200; // ref: apps/server/src/db/schema.sqlite.ts player_main_hero_currencies.practice 默认 200

const apps = new Set<FastifyInstance>();

async function openApp(): Promise<FastifyInstance> {
  const app = await buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: TEST_SECRET,
    now: () => NOW,
    seedGenerator: () => SEED,
    authRateLimit: false,
    gmEnabled: false,
    gmAccount: false,
    redisUrl: null,
  });
  await ensureWave6cGuildCitySchema(app.context.db);
  apps.add(app);
  return app;
}

afterEach(async () => {
  for (const app of apps) {
    await app.close();
  }
  apps.clear();
});

interface Guest {
  token: string;
  playerId: string;
  headers: Record<string, string>;
}

async function rawRows(
  app: FastifyInstance,
  sqlText: string,
  args: Array<string | number | null> = [],
): Promise<Record<string, unknown>[]> {
  const res = await app.context.db.client.execute({ sql: sqlText, args });
  return res.rows as Record<string, unknown>[];
}

async function rawExec(
  app: FastifyInstance,
  sqlText: string,
  args: Array<string | number | null> = [],
): Promise<void> {
  await app.context.db.client.execute({ sql: sqlText, args });
}

async function guest(app: FastifyInstance): Promise<Guest> {
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
  expect(res.statusCode).toBe(201);
  const auth = AuthResponseSchema.parse(res.json());
  // ref: 夹具参考 apps/server/src/__tests__/wp13-guild-nation.e2e.test.ts 建盟前置（玩家 30 级 + 足量货币）
  await rawExec(
    app,
    'UPDATE players SET level = 30, copper = 500000, gold = 50000, spirit = 50000, stamina = 500, max_stamina = 500 WHERE id = ?',
    [auth.playerId],
  );
  return {
    token: auth.token,
    playerId: auth.playerId,
    headers: { authorization: `Bearer ${auth.token}` },
  };
}

async function createGuild(app: FastifyInstance, leader: Guest, name = '许愿同盟'): Promise<string> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/wp13/guilds',
    headers: leader.headers,
    payload: { name, tag: `L${Math.floor(Math.random() * 9000 + 1000)}`, joinPolicy: 'OPEN' },
  });
  expect(res.statusCode, res.body).toBe(200);
  const state = Wp13GuildStateResponseSchema.parse(res.json());
  return state.guild!.id;
}

async function joinGuild(app: FastifyInstance, member: Guest, guildId: string): Promise<void> {
  const res = await app.inject({
    method: 'POST',
    url: `/api/v1/wp13/guilds/${guildId}/join`,
    headers: member.headers,
    payload: {},
  });
  expect(res.statusCode, res.body).toBe(200);
}

async function setContribution(app: FastifyInstance, playerId: string, value: number): Promise<void> {
  await rawExec(app, 'UPDATE p9_wp13_guild_members SET contribution = ? WHERE player_id = ?', [
    value,
    playerId,
  ]);
}

async function contributionOf(app: FastifyInstance, playerId: string): Promise<number> {
  const rows = await rawRows(
    app,
    'SELECT contribution FROM p9_wp13_guild_members WHERE player_id = ?',
    [playerId],
  );
  return Number(rows[0]!.contribution);
}

async function practiceOf(app: FastifyInstance, playerId: string): Promise<number> {
  const rows = await rawRows(
    app,
    'SELECT practice FROM player_main_hero_currencies WHERE player_id = ?',
    [playerId],
  );
  if (rows.length === 0) return DEFAULT_PRACTICE;
  return Number(rows[0]!.practice);
}

interface WalletRow {
  copper: number;
  gold: number;
  spirit: number;
  name: string;
}

async function walletOf(app: FastifyInstance, playerId: string): Promise<WalletRow> {
  const rows = await rawRows(app, 'SELECT copper, gold, spirit, name FROM players WHERE id = ?', [
    playerId,
  ]);
  const row = rows[0]!;
  return {
    copper: Number(row.copper),
    gold: Number(row.gold),
    spirit: Number(row.spirit),
    name: String(row.name),
  };
}

async function countNotices(app: FastifyInstance, guildId: string, kind: string): Promise<number> {
  const rows = await rawRows(
    app,
    'SELECT COUNT(*) AS n FROM guild_notices WHERE guild_id = ? AND kind = ?',
    [guildId, kind],
  );
  return Number(rows[0]!.n);
}

async function drawRows(
  app: FastifyInstance,
  guildId: string,
  playerId: string,
): Promise<Record<string, unknown>[]> {
  return rawRows(
    app,
    'SELECT draws, week_draws, week_key, date_key, last_draw_at FROM guild_lottery_draws WHERE guild_id = ? AND player_id = ? AND date_key = ?',
    [guildId, playerId, DATE_KEY],
  );
}

async function getState(app: FastifyInstance, user: Guest) {
  const res = await app.inject({
    method: 'GET',
    url: '/api/v1/guild/lottery/state',
    headers: user.headers,
  });
  return res;
}

async function draw(app: FastifyInstance, user: Guest, times?: number) {
  return app.inject({
    method: 'POST',
    url: '/api/v1/guild/lottery/draw',
    headers: user.headers,
    payload: times === undefined ? {} : { times },
  });
}

/**
 * 独立重算加权抽取（不复用服务实现）：按配置顺序累计 ratio 区间，roll ∈ [0,1) 命中。
 * ref: guild_lotterys.ratio 加权；区间划分由配置表决定（测试独立实现，用于核对被测服务）。
 */
function expectedPickFromRatio(
  pool: readonly Wave6cGuildLotteryRow[],
  roll: number,
): Wave6cGuildLotteryRow {
  const total = pool.reduce((sum, row) => sum + row.ratio, 0);
  let ticket = roll * total;
  for (const row of pool) {
    ticket -= row.ratio;
    if (ticket < 0) return row;
  }
  return pool[pool.length - 1]!;
}

function expectedSequence(
  pack: Wave6cGuildLotteryPack,
  level: number,
  seed: number,
  count: number,
): Wave6cGuildLotteryRow[] {
  const pool = pack.rows.filter((row) => row.level === level);
  const next = mulberry32Ref(seed);
  return Array.from({ length: count }, () => expectedPickFromRatio(pool, next()));
}

/**
 * 测试侧独立 Mulberry32 参考实现（公开标准算法，不复用被测实现的 createSeededRng）。
 * ref: Mulberry32 标准算法（state += 0x6D2B79F5; imul 混洗; (t ^ (t >>> 14)) / 2^32）
 */
function mulberry32Ref(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* -------------------------------------------------------------------------- */
/* 配置与概率规则（纯函数级）                                                     */
/* -------------------------------------------------------------------------- */

describe('T6C-7 同盟抽奖配置导出与概率规则', () => {
  it('配置导出：80 行原表逐字段保留（每级 8 行、ratio 合计与原表一致）', async () => {
    const pack = await loadWave6cGuildLotteryPack(SEED_DIR);
    // ref: data/tables/seed/wave6c-guild-lottery.json meta（GuildUI_3.cs lottery_cost=400 / 每日 5 次）
    expect(pack.version).toBe(1);
    expect(pack.meta).toEqual({
      costPerDraw: 400,
      dailyLimit: 5,
      singleDrawCount: 1,
      multiDrawCount: 5,
    });
    // ref: js-origin/extracted/tables/device/guild_lotterys.json 全表 80 行（WAVE-6C-TASK-LIST.md T6C-7 完整导出 80 行）
    expect(pack.rows).toHaveLength(80);
    // ref: js-origin/extracted/tables/device/guild_lotterys.json id 1..80 唯一
    expect(pack.rows.map((row) => row.id).sort((a, b) => a - b)).toEqual(
      Array.from({ length: 80 }, (_, index) => index + 1),
    );
    // ref: js-origin/extracted/tables/device/guild_lotterys.json 每级（level 1..10）8 行
    const levels = new Map<number, Wave6cGuildLotteryRow[]>();
    for (const row of pack.rows) {
      const list = levels.get(row.level) ?? [];
      list.push(row);
      levels.set(row.level, list);
    }
    expect([...levels.keys()].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    for (let level = 1; level <= 10; level += 1) {
      expect(levels.get(level), `level ${level}`).toHaveLength(8);
    }
    // ref: js-origin/extracted/tables/device/guild_lotterys.json 各 level ratio 合计（L1/L2=155，L3-L6=135，L7=165，L8-L10=135，解码真值）
    const ratioSum = (level: number): number =>
      (levels.get(level) ?? []).reduce((sum, row) => sum + row.ratio, 0);
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(ratioSum)).toEqual([
      155, 155, 135, 135, 135, 135, 165, 135, 135, 135,
    ]);
    // ref: js-origin/extracted/tables/device/guild_lotterys.json 首行与末行原样字段（id,level,idtreasure_type,param1,ratio,message,quality）
    expect(pack.rows[0]).toEqual({
      id: 1,
      level: 1,
      idtreasure_type: 4,
      param1: 20000,
      ratio: 50,
      message: true,
      quality: 3,
    });
    expect(pack.rows[79]).toEqual({
      id: 80,
      level: 10,
      idtreasure_type: 6,
      param1: 400,
      ratio: 5,
      message: true,
      quality: 4,
    });
    // ref: guild_lotterys level=1 全部 8 行（逐字段解码真值）
    expect(levels.get(1)).toEqual([
      { id: 1, level: 1, idtreasure_type: 4, param1: 20000, ratio: 50, message: true, quality: 3 },
      { id: 2, level: 1, idtreasure_type: 6, param1: 50, ratio: 20, message: true, quality: 3 },
      { id: 3, level: 1, idtreasure_type: 7, param1: 10, ratio: 10, message: true, quality: 4 },
      { id: 4, level: 1, idtreasure_type: 8, param1: 5000, ratio: 20, message: true, quality: 3 },
      { id: 5, level: 1, idtreasure_type: 9, param1: 2, ratio: 20, message: true, quality: 3 },
      { id: 6, level: 1, idtreasure_type: 10, param1: 25, ratio: 20, message: true, quality: 3 },
      { id: 7, level: 1, idtreasure_type: 4, param1: 50000, ratio: 10, message: true, quality: 4 },
      { id: 8, level: 1, idtreasure_type: 6, param1: 200, ratio: 5, message: true, quality: 4 },
    ]);
  });

  it('80 行全部可被抽中（加权区间中点逐一命中）+ 大样本比例贴近 ratio + 固定种子确定性', async () => {
    const pack = await loadWave6cGuildLotteryPack(SEED_DIR);
    // 1) 覆盖：对每一级的每一行，取该行加权区间中点作为 roll，必须命中该行 → 80 行全覆盖
    let covered = 0;
    for (let level = 1; level <= 10; level += 1) {
      const pool = resolveLotteryPool(pack, level);
      expect(pool).toHaveLength(8);
      const total = pool.reduce((sum, row) => sum + row.ratio, 0);
      let cumulative = 0;
      for (const row of pool) {
        const roll = (cumulative + row.ratio / 2) / total;
        cumulative += row.ratio;
        expect(pickWeightedLotteryRow(pool, roll).id, `level ${level} row ${row.id}`).toBe(row.id);
        covered += 1;
      }
    }
    expect(covered).toBe(80);

    // 2) 大样本分布：level 1 奖池（total ratio 155）抽 31000 次，逐行校验抽样频次落在二项分布容忍带内
    //    ref: guild_lotterys.ratio（每级 8 行，level 1 合计 155）决定命中概率 p=ratio/total；大样本期望 = N*p
    //    容忍带 = max(6σ, 期望×8%)：6σ = 6*sqrt(N*p*(1-p))，比固定 ±2%×N（620）更紧，能拒绝错误权重
    const level1 = resolveLotteryPool(pack, 1);
    const total1 = level1.reduce((sum, row) => sum + row.ratio, 0);
    expect(total1).toBe(155);
    const N = 31_000;
    const nextRoll = mulberry32Ref(20261228);
    const counts = new Map<number, number>();
    for (let index = 0; index < N; index += 1) {
      const picked = pickWeightedLotteryRow(level1, nextRoll());
      counts.set(picked.id, (counts.get(picked.id) ?? 0) + 1);
    }
    const expectedOf = (ratio: number, total: number): number => (ratio / total) * N;
    const bandOf = (expected: number, p: number): number =>
      Math.max(6 * Math.sqrt(expected * (1 - p)), expected * 0.08);
    const inBand = (observed: number, ratio: number, total: number): boolean => {
      const expected = expectedOf(ratio, total);
      return Math.abs(observed - expected) <= bandOf(expected, ratio / total);
    };
    for (const row of level1) {
      // ref: guild_lotterys.ratio → 期望频次 = ratio/155 × 31000 = ratio × 200（原表解码值直接推导）
      const expected = expectedOf(row.ratio, total1); // = ratio * 200
      expect(expected).toBe(row.ratio * 200);
      const observed = counts.get(row.id) ?? 0;
      const band = bandOf(expected, row.ratio / total1);
      expect(
        Math.abs(observed - expected),
        `row ${row.id} ratio ${row.ratio} observed ${observed} expected ${expected} band ${band.toFixed(1)}`,
      ).toBeLessThanOrEqual(band);
    }
    // 变异自检（P2-8）：容忍带必须能拒绝错误实现，而不是恒真
    // (a) 第 8 行（ratio=5）被误写为 ratio=2.5：其期望 N×2.5/152.5≈508，距正确期望 1000 远超容忍带
    const mutantHalfRatio = Math.round((2.5 / (total1 - 5 + 2.5)) * N);
    expect(inBand(mutantHalfRatio, 5, total1)).toBe(false);
    // (b) 退化为全部命中第一行（ratio=50 行观测 31000 次）也必须被拒绝
    expect(inBand(N, 50, total1)).toBe(false);

    // 3) 固定种子确定性：同 seed 两次生成的 200 连抽序列逐项一致（Mulberry32）
    const seqA = expectedSequence(pack, 1, SEED, 200).map((row) => row.id);
    const seqB = expectedSequence(pack, 1, SEED, 200).map((row) => row.id);
    expect(seqA).toEqual(seqB);
    expect(seqA).toHaveLength(200);
  });

  it('ISO 周键：2026-12-28 属于 2026-W53，跨年周归入 ISO 周', () => {
    // ref: ISO-8601（周一开始；2026-12-28 周一，2027-01-03 周日仍属 2026-W53）
    expect(guildLotteryWeekKey(NOW)).toBe(WEEK_KEY);
    expect(guildLotteryWeekKey(Date.UTC(2027, 0, 3, 23, 0, 0))).toBe('2026-W53');
    expect(guildLotteryWeekKey(Date.UTC(2027, 0, 4, 1, 0, 0))).toBe('2027-W01');
  });
});

/* -------------------------------------------------------------------------- */
/* 接口：state / draw                                                          */
/* -------------------------------------------------------------------------- */

describe('T6C-7 同盟抽奖路由（服务端权威）', () => {
  it('GET state：未入盟拒绝 PREREQUISITE_NOT_MET；入盟后返回等级奖池/次数/贡献', async () => {
    const app = await openApp();
    const outsider = await guest(app);
    const denied = await getState(app, outsider);
    expect(denied.statusCode).toBe(400);
    expect(denied.json().code).toBe('PREREQUISITE_NOT_MET');

    const leader = await guest(app);
    const guildId = await createGuild(app, leader, '抽奖同盟');
    await setContribution(app, leader.playerId, 5000);
    const res = await getState(app, leader);
    expect(res.statusCode, res.body).toBe(200);
    const state = Wave6cGuildLotteryStateResponseSchema.parse(res.json());
    // ref: data/tables/seed/wp13-guild-nation.json guild_exps（新建同盟 exp 0 → 同盟等级 1）+ js-origin/extracted/tables/device/guild_lotterys.json level=1 的 8 行
    expect(state.guildId).toBe(guildId);
    expect(state.guildName).toBe('抽奖同盟');
    expect(state.guildLevel).toBe(1);
    expect(state.pool).toHaveLength(8);
    expect(state.pool[0]).toEqual({
      rowId: 1,
      level: 1,
      treasureType: 4,
      param1: 20000,
      quality: 3,
      message: true,
      ratio: 50,
    // ref: apps/server/src/services/wp12-content.ts:18 ORIGINAL_TREASURE_REWARD_SPECS（idtreasure_type 4 → COPPER）
      reward: { type: 'COPPER', amount: 20000 },
    });
    // ref: js-origin/source/Assembly-CSharp-firstpass/GuildUI_3.cs:14 lottery_cost=400 + 每日 5 次；data/tables/seed/wave6c-guild-lottery.json meta（costPerDraw 400 / dailyLimit 5 / singleDrawCount 1 / multiDrawCount 5）
    expect(state.costPerDraw).toBe(400);
    expect(state.dailyLimit).toBe(5);
    expect(state.dailyUsed).toBe(0);
    expect(state.dailyRemaining).toBe(5);
    expect(state.singleDrawCount).toBe(1);
    expect(state.multiDrawCount).toBe(5);
    expect(state.singleCost).toBe(400);
    expect(state.multiCost).toBe(2000);
    expect(state.contribution).toBe(5000);
    expect(state.weekKey).toBe(WEEK_KEY);
    expect(state.weekDraws).toBe(0);
    expect(state.recent).toEqual([]);
  });

  it('单抽：扣贡献 400、按 ratio 确定性命中 row 8、发战魂 200、次数+1、写 1 条 guild_lottery 通知', async () => {
    const app = await openApp();
    const leader = await guest(app);
    const guildId = await createGuild(app, leader);
    await setContribution(app, leader.playerId, 5000);
    const pack = await loadWave6cGuildLotteryPack(SEED_DIR);
    // ref: 测试侧独立 Mulberry32 参考实现，seed 12345 首抽 = 0.979728；js-origin/extracted/tables/device/guild_lotterys.json level 1 累计 ratio id1..id7=150，id8 占 [150,155)
    //      → 0.979728 × 155 = 151.86 命中 row 8（type 6 practice 200 / ratio 5 / quality 4 / message true）
    const expected = expectedSequence(pack, 1, SEED, 1)[0]!;
    expect(expected.id).toBe(8);
    const expectedReward = resolveOriginalTreasureReward(expected.idtreasure_type, expected.param1);
    expect(expectedReward).toMatchObject({ type: 'CURRENCY', currencyId: 'practice', amount: 200 });

    const beforeWallet = await walletOf(app, leader.playerId);
    const beforePractice = await practiceOf(app, leader.playerId);

    const res = await draw(app, leader);
    expect(res.statusCode, res.body).toBe(200);
    const body = Wave6cGuildLotteryDrawResponseSchema.parse(res.json());
    expect(body.results).toEqual([
      {
        rowId: 8,
        level: 1,
        treasureType: 6,
        param1: 200,
        quality: 4,
        message: true,
        reward: expectedReward,
      },
    ]);
    expect(body.rewards).toEqual([expectedReward]);
    expect(body.contributionSpent).toBe(400);
    expect(body.contributionAfter).toBe(4600);
    expect(body.dailyUsed).toBe(1);
    expect(body.dailyLimit).toBe(5);
    expect(body.dailyRemaining).toBe(4);
    expect(body.weekKey).toBe(WEEK_KEY);
    expect(body.weekDraws).toBe(1);
    expect(body.noticesWritten).toBe(1);
    expect(body.playerState).not.toBeNull();

    // 扣贡献落库
    expect(await contributionOf(app, leader.playerId)).toBe(4600);
    // 发奖落库：战魂（practice）+200
    expect(await practiceOf(app, leader.playerId)).toBe(beforePractice + 200);
    // 未诱导其它钱包变化
    const afterWallet = await walletOf(app, leader.playerId);
    expect(afterWallet.copper).toBe(beforeWallet.copper);
    expect(afterWallet.gold).toBe(beforeWallet.gold);
    expect(afterWallet.spirit).toBe(beforeWallet.spirit);

    // 次数落库
    const localDrawRows = await drawRows(app, guildId, leader.playerId);
    expect(localDrawRows).toHaveLength(1);
    expect(Number(localDrawRows[0]!.draws)).toBe(1);
    expect(Number(localDrawRows[0]!.week_draws)).toBe(1);
    expect(localDrawRows[0]!.week_key).toBe(WEEK_KEY);
    expect(Number(localDrawRows[0]!.last_draw_at)).toBe(NOW);

    // 通知落库（kind=guild_lottery）
    expect(await countNotices(app, guildId, 'guild_lottery')).toBe(1);
    const noticeRows = await rawRows(
      app,
      'SELECT player_id, payload_json, created_at FROM guild_notices WHERE guild_id = ? AND kind = ?',
      [guildId, 'guild_lottery'],
    );
    const payload = JSON.parse(String(noticeRows[0]!.payload_json)) as {
      playerId: string;
      playerName: string;
      result: { rowId: number; quality: number; reward: { type: string; currencyId?: string; amount: number } };
    };
    expect(noticeRows[0]!.player_id).toBe(leader.playerId);
    expect(Number(noticeRows[0]!.created_at)).toBe(NOW);
    expect(payload.playerId).toBe(leader.playerId);
    expect(payload.playerName).toBe(beforeWallet.name);
    expect(payload.result.rowId).toBe(8);
    expect(payload.result.quality).toBe(4);
    expect(payload.result.reward).toMatchObject({ type: 'CURRENCY', currencyId: 'practice', amount: 200 });

    // state 反映：次数/贡献/最近记录
    const stateRes = await getState(app, leader);
    const state = Wave6cGuildLotteryStateResponseSchema.parse(stateRes.json());
    expect(state.dailyUsed).toBe(1);
    expect(state.dailyRemaining).toBe(4);
    expect(state.contribution).toBe(4600);
    expect(state.weekDraws).toBe(1);
    expect(state.recent).toHaveLength(1);
    expect(state.recent[0]!.playerId).toBe(leader.playerId);
    expect(state.recent[0]!.playerName).toBe(beforeWallet.name);
    expect(state.recent[0]!.createdAt).toBe(NOW);
    expect(state.recent[0]!.results).toHaveLength(1);
    expect(state.recent[0]!.results[0]!.rowId).toBe(8);
  });

  it('连抽 times=5：扣贡献 2000、5 连确定性结果 [8,1,3,6,3]、发奖合并落库、5 条通知、次数用尽', async () => {
    const app = await openApp();
    const leader = await guest(app);
    const guildId = await createGuild(app, leader);
    await setContribution(app, leader.playerId, 5000);
    const pack = await loadWave6cGuildLotteryPack(SEED_DIR);
    // ref: 测试侧独立 Mulberry32 参考实现，seed 12345 前 5 抽 = 0.979728 / 0.306752 / 0.484205 / 0.817934 / 0.509428
    //      × 155 = 151.86(id8) / 47.55(id1, [0,50)) / 75.05(id3, [70,80)) / 126.78(id6, [120,140)) / 78.96(id3)
    const expectedRows = expectedSequence(pack, 1, SEED, 5);
    expect(expectedRows.map((row) => row.id)).toEqual([8, 1, 3, 6, 3]);

    const beforeWallet = await walletOf(app, leader.playerId);
    const beforePractice = await practiceOf(app, leader.playerId);

    const res = await draw(app, leader, 5);
    expect(res.statusCode, res.body).toBe(200);
    const body = Wave6cGuildLotteryDrawResponseSchema.parse(res.json());
    expect(body.results.map((result) => result.rowId)).toEqual([8, 1, 3, 6, 3]);
    expect(body.results.map((result) => result.reward)).toEqual(
      expectedRows.map((row) => resolveOriginalTreasureReward(row.idtreasure_type, row.param1)),
    );
    // 发奖合并：战魂 200（id8）+ 铜钱 20000（id1）+ 元宝 10×2（id3×2）+ 强化石 25（id6）
    // （applyRewards 返回顺序以 canonical 顺序为准，此处按多重集合比对）
    const canonicalize = (value: unknown): unknown => {
      if (Array.isArray(value)) return value.map(canonicalize);
      if (value && typeof value === 'object') {
        const record = value as Record<string, unknown>;
        return Object.fromEntries(
          Object.keys(record)
            .sort()
            .map((key) => [key, canonicalize(record[key])]),
        );
      }
      return value;
    };
    const sortRewards = (list: readonly unknown[]) =>
      list.map((item) => JSON.stringify(canonicalize(item))).sort();
    expect(sortRewards(body.rewards)).toEqual(
      sortRewards([
        resolveOriginalTreasureReward(6, 200),
        resolveOriginalTreasureReward(4, 20000),
        resolveOriginalTreasureReward(7, 10),
        resolveOriginalTreasureReward(7, 10),
        resolveOriginalTreasureReward(10, 25),
      ]),
    );
    expect(body.contributionSpent).toBe(2000);
    expect(body.contributionAfter).toBe(3000);
    expect(body.dailyUsed).toBe(5);
    expect(body.dailyLimit).toBe(5);
    expect(body.dailyRemaining).toBe(0);
    expect(body.weekDraws).toBe(5);
    expect(body.noticesWritten).toBe(5);

    expect(await contributionOf(app, leader.playerId)).toBe(3000);
    expect(await practiceOf(app, leader.playerId)).toBe(beforePractice + 200);
    const afterWallet = await walletOf(app, leader.playerId);
    expect(afterWallet.copper).toBe(beforeWallet.copper + 20000);
    expect(afterWallet.gold).toBe(beforeWallet.gold + 20);
    expect(afterWallet.spirit).toBe(beforeWallet.spirit);
    expect(await countNotices(app, guildId, 'guild_lottery')).toBe(5);
    const localDrawRows = await drawRows(app, guildId, leader.playerId);
    expect(Number(localDrawRows[0]!.draws)).toBe(5);
    expect(Number(localDrawRows[0]!.week_draws)).toBe(5);

    // 负向：次数用尽后再抽 → PREREQUISITE_NOT_MET，不扣贡献不发奖不写通知
    const again = await draw(app, leader);
    expect(again.statusCode).toBe(400);
    expect(again.json().code).toBe('PREREQUISITE_NOT_MET');
    expect(await contributionOf(app, leader.playerId)).toBe(3000);
    expect(await practiceOf(app, leader.playerId)).toBe(beforePractice + 200);
    expect(await countNotices(app, guildId, 'guild_lottery')).toBe(5);
    expect(Number((await drawRows(app, guildId, leader.playerId))[0]!.draws)).toBe(5);
  });

  it('次数不足边界：非法 times 拒绝 VALIDATION_ERROR；剩余不足连抽拒绝 PREREQUISITE_NOT_MET', async () => {
    const app = await openApp();
    const leader = await guest(app);
    const guildId = await createGuild(app, leader);
    await setContribution(app, leader.playerId, 5000);

    // 非法 times（不在 singleDrawCount/multiDrawCount 内）
    const invalid = await draw(app, leader, 3);
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json().code).toBe('VALIDATION_ERROR');
    expect(await contributionOf(app, leader.playerId)).toBe(5000);
    expect(await drawRows(app, guildId, leader.playerId)).toHaveLength(0);
    expect(await countNotices(app, guildId, 'guild_lottery')).toBe(0);

    const invalidTwo = await draw(app, leader, 2);
    expect(invalidTwo.statusCode).toBe(400);
    expect(invalidTwo.json().code).toBe('VALIDATION_ERROR');

    // 先单抽 1 次（剩 4 次），连抽 5 次应被拒
    const first = await draw(app, leader);
    expect(first.statusCode, first.body).toBe(200);
    const tooMany = await draw(app, leader, 5);
    expect(tooMany.statusCode).toBe(400);
    expect(tooMany.json().code).toBe('PREREQUISITE_NOT_MET');
    expect(await contributionOf(app, leader.playerId)).toBe(4600);
    expect(Number((await drawRows(app, guildId, leader.playerId))[0]!.draws)).toBe(1);
    expect(await countNotices(app, guildId, 'guild_lottery')).toBe(1);
  });

  it('贡献不足拒绝：单抽 400 / 连抽 2000 不足 → INSUFFICIENT_RESOURCES，不扣不写', async () => {
    const app = await openApp();
    const leader = await guest(app);
    const guildId = await createGuild(app, leader);
    const pack = await loadWave6cGuildLotteryPack(SEED_DIR);
    expect(pack.meta.costPerDraw).toBe(400);
    const beforePractice = await practiceOf(app, leader.playerId);

    // 单抽：贡献 399 < 400
    await setContribution(app, leader.playerId, 399);
    const single = await draw(app, leader);
    expect(single.statusCode).toBe(400);
    expect(single.json().code).toBe('INSUFFICIENT_RESOURCES');
    expect(await contributionOf(app, leader.playerId)).toBe(399);
    expect(await practiceOf(app, leader.playerId)).toBe(beforePractice);
    expect(await drawRows(app, guildId, leader.playerId)).toHaveLength(0);
    expect(await countNotices(app, guildId, 'guild_lottery')).toBe(0);

    // 连抽：贡献 1999 < 2000
    await setContribution(app, leader.playerId, 1999);
    const multi = await draw(app, leader, 5);
    expect(multi.statusCode).toBe(400);
    expect(multi.json().code).toBe('INSUFFICIENT_RESOURCES');
    expect(await contributionOf(app, leader.playerId)).toBe(1999);
    expect(await drawRows(app, guildId, leader.playerId)).toHaveLength(0);

    // 边界：恰好 400 可抽一次，贡献归零
    await setContribution(app, leader.playerId, 400);
    const exact = await draw(app, leader);
    expect(exact.statusCode, exact.body).toBe(200);
    const body = Wave6cGuildLotteryDrawResponseSchema.parse(exact.json());
    expect(body.contributionSpent).toBe(400);
    expect(body.contributionAfter).toBe(0);
    expect(await contributionOf(app, leader.playerId)).toBe(0);
  });

  it('通知规则按原表 message：message=false 不写通知、message=true 写通知（注入自定义奖池）', async () => {
    const app = await openApp();
    const leader = await guest(app);
    const guildId = await createGuild(app, leader);
    await setContribution(app, leader.playerId, 5000);
    const pack = await loadWave6cGuildLotteryPack(SEED_DIR);
    const baseRow: Wave6cGuildLotteryRow = {
      id: 9001,
      level: 1,
      idtreasure_type: 4,
      param1: 1234,
      ratio: 1,
      message: false,
      quality: 3,
    };
    const quietPack: Wave6cGuildLotteryPack = {
      ...pack,
      rows: [
        { ...baseRow },
        { ...baseRow, id: 9002, param1: 2345 },
      ],
    };
    // ref: 测试侧独立 Mulberry32 参考实现 seed 12345 首抽 0.979728 × (1+1) = 1.959 → 命中第二行（id 9002, [1,2)）；message=false 不写通知（原表 guild_lotterys.message 语义）
    const quiet = await drawWave6cGuildLottery(app.context, quietPack, leader.playerId, undefined, NOW);
    expect(quiet.results).toHaveLength(1);
    expect(quiet.results[0]!.rowId).toBe(9002);
    expect(quiet.results[0]!.message).toBe(false);
    expect(quiet.results[0]!.reward).toEqual({ type: 'COPPER', amount: 2345 });
    expect(quiet.noticesWritten).toBe(0);
    expect(await countNotices(app, guildId, 'guild_lottery')).toBe(0);
    expect(await contributionOf(app, leader.playerId)).toBe(4600);

    // message=true 的奖池注入 → 写通知
    const loudPack: Wave6cGuildLotteryPack = {
      ...pack,
      rows: [
        { ...baseRow, message: true },
        { ...baseRow, id: 9002, param1: 2345, message: true },
      ],
    };
    const loud = await drawWave6cGuildLottery(app.context, loudPack, leader.playerId, undefined, NOW);
    expect(loud.results[0]!.rowId).toBe(9002);
    expect(loud.results[0]!.message).toBe(true);
    expect(loud.noticesWritten).toBe(1);
    expect(await countNotices(app, guildId, 'guild_lottery')).toBe(1);
    expect(await contributionOf(app, leader.playerId)).toBe(4200);
    const localDrawRows = await drawRows(app, guildId, leader.playerId);
    expect(Number(localDrawRows[0]!.draws)).toBe(2);
    expect(Number(localDrawRows[0]!.week_draws)).toBe(2);
  });

  it('并发安全：同玩家并发单抽串行化，不超每日 5 次且扣贡献/次数/通知一一对应', async () => {
    const app = await openApp();
    const leader = await guest(app);
    const guildId = await createGuild(app, leader);
    await setContribution(app, leader.playerId, 5000);
    const beforePractice = await practiceOf(app, leader.playerId);

    // 第一波 3 并发单抽：全部成功
    const wave1 = await Promise.all([draw(app, leader), draw(app, leader), draw(app, leader)]);
    for (const res of wave1) {
      expect(res.statusCode, res.body).toBe(200);
    }
    expect(await contributionOf(app, leader.playerId)).toBe(5000 - 400 * 3);
    expect(Number((await drawRows(app, guildId, leader.playerId))[0]!.draws)).toBe(3);
    expect(await countNotices(app, guildId, 'guild_lottery')).toBe(3);

    // 第二波 3 并发单抽：仅剩 2 次机会 → 2 成功 1 拒绝
    const wave2 = await Promise.all([draw(app, leader), draw(app, leader), draw(app, leader)]);
    const statuses = wave2.map((res) => res.statusCode).sort();
    expect(statuses).toEqual([200, 200, 400]);
    const rejected = wave2.find((res) => res.statusCode === 400)!;
    expect(rejected.json().code).toBe('PREREQUISITE_NOT_MET');
    expect(await contributionOf(app, leader.playerId)).toBe(5000 - 400 * 5);
    expect(Number((await drawRows(app, guildId, leader.playerId))[0]!.draws)).toBe(5);
    expect(Number((await drawRows(app, guildId, leader.playerId))[0]!.week_draws)).toBe(5);
    expect(await countNotices(app, guildId, 'guild_lottery')).toBe(5);
    // 每抽固定命中 row 8 → 战魂 +200 × 5 = +1000
    expect(await practiceOf(app, leader.playerId)).toBe(beforePractice + 1000);
  });

  it('P1-3 周累计次数 weekDraws 跨 UTC 自然日同周累加不归零', async () => {
    const app = await openApp();
    const leader = await guest(app);
    await createGuild(app, leader);
    await setContribution(app, leader.playerId, 10000);
    const pack = await loadWave6cGuildLotteryPack(SEED_DIR);

    // 周一 2026-12-28 抽 2 次
    const day1 = NOW;
    const d1 = await drawWave6cGuildLottery(app.context, pack, leader.playerId, 1, day1);
    const d2 = await drawWave6cGuildLottery(app.context, pack, leader.playerId, 1, day1);
    expect(d1.weekKey).toBe('2026-W53');
    expect(d2.weekDraws).toBe(2);

    // 周二 2026-12-29（同 ISO 周 2026-W53）：state 与 draw 均应累计为 2 → 3，不得归零
    const day2 = day1 + 86_400_000;
    const stateDay2 = await getWave6cGuildLotteryState(app.context, pack, leader.playerId, day2);
    expect(stateDay2.weekKey).toBe('2026-W53');
    expect(stateDay2.dailyUsed).toBe(0);
    expect(stateDay2.weekDraws).toBe(2);

    const d3 = await drawWave6cGuildLottery(app.context, pack, leader.playerId, 1, day2);
    expect(d3.weekKey).toBe('2026-W53');
    expect(d3.dailyUsed).toBe(1);
    expect(d3.weekDraws).toBe(3);

    // 跨入下一 ISO 周 2027-W01（2027-01-04）：weekDraws 归零重新统计
    const nextWeek = Date.UTC(2027, 0, 4, 12, 0, 0);
    const stateNextWeek = await getWave6cGuildLotteryState(app.context, pack, leader.playerId, nextWeek);
    expect(stateNextWeek.weekKey).toBe('2027-W01');
    expect(stateNextWeek.weekDraws).toBe(0);
  });
});

/* -------------------------------------------------------------------------- */
/* 跨级奖池：同盟等级决定奖池行                                                   */
/* -------------------------------------------------------------------------- */

describe('T6C-7 同盟等级奖池', () => {
  it('同盟经验提升等级后，state.pool 与抽奖命中切换到对应 level 的 8 行', async () => {
    const app = await openApp();
    const leader = await guest(app);
    const guildId = await createGuild(app, leader);
    await setContribution(app, leader.playerId, 5000);
    const pack = await loadWave6cGuildLotteryPack(SEED_DIR);

    // ref: data/tables/seed/wp13-guild-nation.json guild_exps level=1 的 exp=840（同盟等级由经验表驱动，
    //      p9_wp13_guilds.exp ≥ 840 → 同盟等级 2；T6C-7 同盟等级决定奖池行）
    const catalog = await loadWp13Catalog(app.context);
    const lv1Row = (catalog.tables['guild_exps'] ?? []).find((row) => Number(row.level) === 1);
    const threshold = Number(lv1Row?.exp ?? 0);
    expect(threshold).toBe(840);
    await rawExec(app, 'UPDATE p9_wp13_guilds SET exp = ? WHERE id = ?', [threshold, guildId]);

    const stateRes = await getState(app, leader);
    expect(stateRes.statusCode, stateRes.body).toBe(200);
    const state = Wave6cGuildLotteryStateResponseSchema.parse(stateRes.json());
    expect(state.guildLevel).toBe(2);
    const expectedPool = pack.rows.filter((row) => row.level === 2);
    expect(state.pool.map((view) => view.rowId)).toEqual(expectedPool.map((row) => row.id));
    expect(state.pool[0]!.reward).toEqual(
      resolveOriginalTreasureReward(expectedPool[0]!.idtreasure_type, expectedPool[0]!.param1),
    );

    const res = await draw(app, leader);
    expect(res.statusCode, res.body).toBe(200);
    const body = Wave6cGuildLotteryDrawResponseSchema.parse(res.json());
    const expectedRow = expectedPickFromRatio(expectedPool, mulberry32Ref(SEED)());
    expect(body.results[0]!.rowId).toBe(expectedRow.id);
    expect(body.results[0]!.rowId).toBeGreaterThanOrEqual(9);
    expect(body.results[0]!.rowId).toBeLessThanOrEqual(16);
  });
});
