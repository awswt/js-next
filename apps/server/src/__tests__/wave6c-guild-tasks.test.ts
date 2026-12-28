import { afterEach, describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import {
  AuthResponseSchema,
  Wp13GuildStateResponseSchema,
  Wp13GuildTaskClaimResponseSchema,
  type Wp13GuildSummary,
  type Wp13GuildTask,
} from '@js/shared';
import { buildApp } from '../app.js';
import { ensureWave6cGuildCitySchema } from '../db/wave6c-guild-city.schema.js';
import { buildGuildTasks, loadGuildTaskDefs, resetGuildTaskCatalogCacheForTests } from '../services/wp13-guild-nation.js';

/**
 * T6C-4 同盟任务表驱动。
 * 权威基线：改造前 wp13-guild-nation.ts buildGuildTasks 硬编码 4 条任务（donate_1/donate_3/tech_1/nation_win_1），
 * 改造后 data/tables/seed/guild-tasks.json 必须与之逐字段一致；表缺失/损坏时回退这 4 条。
 */

const TEST_SECRET = 'wave6c-guild-tasks-test-secret-0123456789';
const NOW = Date.UTC(2026, 11, 28, 12, 0, 0);
const DATE_KEY = '2026-12-28';
const SEED_DIR = path.resolve(process.cwd(), '../../data/tables/seed');

const BASELINE_TASKS: Wp13GuildTask[] = [
  {
    id: 'donate_1',
    title: '同盟捐献 I',
    description: '今日向同盟捐献 1 次资源。',
    progress: 0,
    target: 1,
    claimed: false,
    claimable: false,
    rewards: [
      { type: 'COPPER', amount: 500 },
      { type: 'SPIRIT', amount: 5 },
    ],
  },
  {
    id: 'donate_3',
    title: '同盟捐献 III',
    description: '今日完成 3 次同盟捐献。',
    progress: 0,
    target: 3,
    claimed: false,
    claimable: false,
    rewards: [
      { type: 'COPPER', amount: 1200 },
      { type: 'SPIRIT', amount: 12 },
    ],
  },
  {
    id: 'tech_1',
    title: '共研同盟科技',
    description: '同盟任意科技达到 1 级。',
    progress: 0,
    target: 1,
    claimed: false,
    claimable: false,
    rewards: [
      { type: 'COPPER', amount: 800 },
      { type: 'SPIRIT', amount: 10 },
    ],
  },
  {
    id: 'nation_win_1',
    title: '国战首胜',
    description: '本赛季在国战中取得 1 场胜利。',
    progress: 0,
    target: 1,
    claimed: false,
    claimable: false,
    rewards: [
      { type: 'COPPER', amount: 2000 },
      { type: 'SPIRIT', amount: 20 },
    ],
  },
];

const apps = new Set<FastifyInstance>();
const tempDirs: string[] = [];

async function openApp(): Promise<FastifyInstance> {
  const app = await buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: TEST_SECRET,
    now: () => NOW,
    seedGenerator: () => 12345,
    authRateLimit: false,
    gmEnabled: false,
    gmAccount: false,
    redisUrl: null,
  });
  apps.add(app);
  return app;
}

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), 'js-guild-tasks-'));
  tempDirs.push(dir);
  return dir;
}

interface Guest {
  token: string;
  playerId: string;
  headers: Record<string, string>;
}

async function guest(app: FastifyInstance): Promise<Guest> {
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
  expect(res.statusCode).toBe(201);
  const auth = AuthResponseSchema.parse(res.json());
  // 与 wp13 e2e 夹具一致：guest 默认 1 级，需抬到可创建同盟的等级并给足资源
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

async function createGuild(app: FastifyInstance, leader: Guest): Promise<string> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/wp13/guilds',
    headers: leader.headers,
    payload: { name: '许愿同盟', tag: 'XY', joinPolicy: 'OPEN' },
  });
  expect(res.statusCode, res.body).toBe(200);
  const state = Wp13GuildStateResponseSchema.parse(res.json());
  return state.guild!.id;
}

async function rawExec(
  app: FastifyInstance,
  sqlText: string,
  args: Array<string | number | null> = [],
): Promise<void> {
  await app.context.db.client.execute({ sql: sqlText, args });
}

afterEach(async () => {
  for (const app of apps) {
    await app.close().catch(() => undefined);
  }
  apps.clear();
  for (const dir of tempDirs.splice(0)) {
    await rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
  }
  resetGuildTaskCatalogCacheForTests();
});

describe('T6C-4 同盟任务表驱动', () => {
  it('基线快照：默认 4 条任务的字段/目标/奖励/进度键与改造前一致（锁定基线）', async () => {
    const app = await openApp();
    const leader = await guest(app);
    await createGuild(app, leader);

    const res = await app.inject({ method: 'GET', url: '/api/v1/wp13/guilds/me', headers: leader.headers });
    expect(res.statusCode, res.body).toBe(200);
    const state = Wp13GuildStateResponseSchema.parse(res.json());
    // ref: 改造前 apps/server/src/services/wp13-guild-nation.ts buildGuildTasks 硬编码 4 条任务（L649-693）
    expect(state.tasks).toEqual(BASELINE_TASKS);
  });

  it('seed/guild-tasks.json 逐字段等价于基线 4 条，且可加载', async () => {
    const defs = await loadGuildTaskDefs(SEED_DIR);
    const mapToTask = (def: (typeof defs)[number]): Omit<Wp13GuildTask, 'progress' | 'claimed' | 'claimable'> => ({
      id: def.id,
      title: def.title,
      description: def.description,
      target: def.target,
      rewards: def.rewards,
    });
    const metricsByTask: Record<string, string> = {
      donate_1: 'donations_today',
      donate_3: 'donations_today',
      tech_1: 'max_tech_level',
      nation_win_1: 'nation_wins',
    };
    expect(defs.map(mapToTask)).toEqual(
      BASELINE_TASKS.map(({ progress: _p, claimed: _c, claimable: _cl, ...rest }) => rest),
    );
    // ref: 原进度键语义（donations_today / max tech level / nation wins）
    for (const def of defs) expect(def.metric).toBe(metricsByTask[def.id]);
  });

  it('表缺失、JSON 损坏、schema 非法时回退内置 4 条并 console.warn', async () => {
    const missingDir = await makeTempDir();
    const brokenDir = await makeTempDir();
    await writeFile(path.join(brokenDir, 'guild-tasks.json'), '{not-json', 'utf8');
    const invalidDir = await makeTempDir();
    await writeFile(
      path.join(invalidDir, 'guild-tasks.json'),
      JSON.stringify([{ id: 'x', title: 't', description: 'd', metric: 'unknown_metric', target: 0, rewards: [] }]),
      'utf8',
    );
    const emptyDir = await makeTempDir();
    await mkdir(path.join(emptyDir, 'sub'), { recursive: true });
    await writeFile(path.join(emptyDir, 'guild-tasks.json'), '[]', 'utf8');

    for (const dir of [missingDir, brokenDir, invalidDir, emptyDir]) {
      const warnings: string[] = [];
      const defs = await loadGuildTaskDefs(dir, { warn: (message) => warnings.push(message) });
      expect(defs.map((def) => def.id)).toEqual(['donate_1', 'donate_3', 'tech_1', 'nation_win_1']);
      expect(defs[0]).toEqual({
        id: 'donate_1',
        title: '同盟捐献 I',
        description: '今日向同盟捐献 1 次资源。',
        metric: 'donations_today',
        target: 1,
        rewards: [
          { type: 'COPPER', amount: 500 },
          { type: 'SPIRIT', amount: 5 },
        ],
      });
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toContain('guild-tasks');
    }
  });

  it('自定义表目录注入：新增行无需改代码，新指标键 guild_lottery_draws / guild_tree_water / guild_boss_hits 生效', async () => {
    const app = await openApp();
    await ensureWave6cGuildCitySchema(app.context.db);
    const leader = await guest(app);
    const guildId = await createGuild(app, leader);

    const customDir = await makeTempDir();
    const customDefs = [
      {
        id: 'donate_1',
        title: '同盟捐献 I',
        description: '今日向同盟捐献 1 次资源。',
        metric: 'donations_today',
        target: 1,
        rewards: [{ type: 'COPPER', amount: 500 }],
      },
      {
        id: 'lottery_2',
        title: '同盟抽奖 II',
        description: '今日在同盟抽奖中抽取 2 次。',
        metric: 'guild_lottery_draws',
        target: 2,
        rewards: [{ type: 'GOLD', amount: 77 }],
      },
      {
        id: 'tree_water_1',
        title: '许愿树浇水',
        description: '今日为同盟许愿树浇水 1 次。',
        metric: 'guild_tree_water',
        target: 1,
        rewards: [{ type: 'SPIRIT', amount: 33 }],
      },
      {
        id: 'boss_hit_3',
        title: '讨伐同盟 Boss',
        description: '在同盟 Boss 战中累计命中 3 次。',
        metric: 'guild_boss_hits',
        target: 3,
        rewards: [{ type: 'COPPER', amount: 999 }],
      },
    ];
    await writeFile(path.join(customDir, 'guild-tasks.json'), JSON.stringify(customDefs), 'utf8');
    const defs = await loadGuildTaskDefs(customDir);
    expect(defs).toHaveLength(4);

    // ref: T6C-6/T6C-7 表列定义（guild_tree_participants.water_times / guild_lottery_draws.draws / guild_boss_damage.hits）
    await rawExec(
      app,
      `INSERT INTO guild_lottery_draws (guild_id, player_id, date_key, week_key, draws, week_draws, last_draw_at, updated_at)
       VALUES (?, ?, ?, ?, 2, 2, ?, ?)`,
      [guildId, leader.playerId, DATE_KEY, '2026-W53', NOW, NOW],
    );
    await rawExec(
      app,
      `INSERT INTO guild_tree_participants (guild_id, player_id, date_key, water_times, summon_times, updated_at)
       VALUES (?, ?, ?, 1, 0, ?)`,
      [guildId, leader.playerId, DATE_KEY, NOW],
    );
    await rawExec(
      app,
      `INSERT INTO guild_boss_damage (guild_id, campaign_id, player_id, damage, hits, date_key, updated_at)
       VALUES (?, 1, ?, 1000, 2, ?, ?), (?, 2, ?, 2000, 1, ?, ?)`,
      [guildId, leader.playerId, DATE_KEY, NOW, guildId, leader.playerId, DATE_KEY, NOW],
    );

    const tasks = await app.context.db.withTransaction(async (tx) =>
      buildGuildTasks(
        tx,
        leader.playerId,
        guildId,
        { id: guildId } as Wp13GuildSummary,
        { last_donate_date: DATE_KEY, donations_today: 1 },
        NOW,
        defs,
      ),
    );
    // ref: 自定义表目标值（lottery 2 / tree 1 / boss 3 / donate 1）与奖励
    expect(tasks.find((task) => task.id === 'donate_1')).toMatchObject({ progress: 1, claimable: true, rewards: [{ type: 'COPPER', amount: 500 }] });
    expect(tasks.find((task) => task.id === 'lottery_2')).toMatchObject({ progress: 2, target: 2, claimable: true, rewards: [{ type: 'GOLD', amount: 77 }] });
    expect(tasks.find((task) => task.id === 'tree_water_1')).toMatchObject({ progress: 1, target: 1, claimable: true, rewards: [{ type: 'SPIRIT', amount: 33 }] });
    expect(tasks.find((task) => task.id === 'boss_hit_3')).toMatchObject({ progress: 3, target: 3, claimable: true, rewards: [{ type: 'COPPER', amount: 999 }] });

    // 负向：新指标为 0 时不得可领取（用另一个什么都没有的玩家验证）
    const other = await guest(app);
    await app.inject({
      method: 'POST',
      url: `/api/v1/wp13/guilds/${guildId}/join`,
      headers: other.headers,
      payload: {},
    });
    const otherTasks = await app.context.db.withTransaction(async (tx) =>
      buildGuildTasks(
        tx,
        other.playerId,
        guildId,
        { id: guildId } as Wp13GuildSummary,
        { last_donate_date: '', donations_today: 0 },
        NOW,
        defs,
      ),
    );
    expect(otherTasks.every((task) => task.progress === 0 && task.claimable === false)).toBe(true);
  });

  it('领取幂等仍走 claim ledger：首次发奖、重复领取 409 且余额不变、账本仅 1 条', async () => {
    const app = await openApp();
    const leader = await guest(app);
    await createGuild(app, leader);
    // ref: 捐献接口（docs/plans/WAVE-6C-TASK-LIST.md T6C-4 领取幂等走既有 claim ledger）
    const donate = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/guilds/me/donate',
      headers: leader.headers,
      payload: { resource: 'COPPER', amount: 1000 },
    });
    expect(donate.statusCode, donate.body).toBe(200);
    const beforeRes = await app.inject({ method: 'GET', url: '/api/v1/player/state', headers: leader.headers });
    expect(beforeRes.statusCode, beforeRes.body).toBe(200);
    const before = (beforeRes.json() as { player: { copper: number; spirit: number } }).player;

    const first = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/guilds/me/tasks/donate_1/claim',
      headers: leader.headers,
      payload: {},
    });
    expect(first.statusCode, first.body).toBe(200);
    const claimed = Wp13GuildTaskClaimResponseSchema.parse(first.json());
    // ref: buildGuildTasks donate_1 奖励 COPPER 500 + SPIRIT 5；guild exp +100、member contribution +20
    expect(claimed.rewards).toEqual([
      { type: 'COPPER', amount: 500 },
      { type: 'SPIRIT', amount: 5 },
    ]);
    expect(claimed.playerState.player.copper).toBe(before.copper + 500);
    expect(claimed.playerState.player.spirit).toBe(before.spirit + 5);
    const state = await app.context.db.client.execute({
      sql: "SELECT copper, spirit FROM players WHERE id = ?",
      args: [leader.playerId],
    });
    const ledger = await app.context.db.client.execute({
      sql: "SELECT COUNT(*) AS n FROM p9_wp13_claim_ledger WHERE player_id = ? AND claim_type = 'guild_task' AND claim_key = ?",
      args: [leader.playerId, `${DATE_KEY}:donate_1`],
    });
    expect(Number((ledger.rows[0] as unknown as { n: number }).n)).toBe(1);

    const second = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/guilds/me/tasks/donate_1/claim',
      headers: leader.headers,
      payload: {},
    });
    expect(second.statusCode, second.body).toBe(409);
    const after = await app.context.db.client.execute({
      sql: 'SELECT copper, spirit FROM players WHERE id = ?',
      args: [leader.playerId],
    });
    expect(after.rows[0]).toEqual(state.rows[0]);
  });
});
