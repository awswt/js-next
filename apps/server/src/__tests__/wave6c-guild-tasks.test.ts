import { afterEach, describe, expect, it } from 'vitest';
import { copyFile, mkdtemp, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import {
  AuthResponseSchema,
  Wp13GuildStateResponseSchema,
  Wp13GuildTaskClaimResponseSchema,
  type Wp13GuildTask,
} from '@js/shared';
import { buildApp } from '../app.js';
import { ensureWave6cGuildCitySchema } from '../db/wave6c-guild-city.schema.js';
import { loadGuildTaskDefs, resetGuildTaskCatalogCacheForTests } from '../services/wp13-guild-nation.js';

/**
 * T6C-4 同盟任务表驱动。
 * 权威基线：
 * - WAVE-6C-TASK-LIST.md T6C-4 第 1 条 / WAVE-6-PRODUCT-DECISIONS.md D4：任务定义字段
 *   {id,title,description,metric,target,rewards[],resetPeriod}，内置 4 条 donate_1/donate_3/tech_1/nation_win_1 原样迁入；
 * - T6C-4 第 2 条：数据表缺失/损坏时回退内置 4 条；
 * - T6C-4 第 3 条 / D4：自定义指标 guild_lottery_draws / guild_tree_water / guild_boss_hits，追加表行即生效；
 * - T6C-4 第 4 条：领取幂等走既有 claim ledger。
 */

const TEST_SECRET = 'wave6c-guild-tasks-test-secret-0123456789';
const NOW = Date.UTC(2026, 11, 28, 12, 0, 0);
const DATE_KEY = '2026-12-28';
const SEED_DIR = fileURLToPath(new URL('../../../../data/tables/seed', import.meta.url));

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

async function openApp(
  now: () => number = () => NOW,
  tablesDir?: string,
): Promise<FastifyInstance> {
  const app = await buildApp({
    logger: false,
    databaseUrl: ':memory:',
    ...(tablesDir ? { tablesDir } : {}),
    jwtSecret: TEST_SECRET,
    now,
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

/**
 * 生成一个完整可用的自定义配置目录：复制 seed 下除 guild-tasks.json 外的全部表文件，
 * 使 buildApp({ tablesDir }) 的真实装配（loadTables + 各服务按 ctx.tables.dir 读表）全部成立。
 * 调用方随后写入自己的 guild-tasks.json（追加/修改任务行，无需改代码）。
 */
async function makeCustomTablesDir(): Promise<string> {
  const dir = await makeTempDir();
  for (const name of await readdir(SEED_DIR)) {
    if (name === 'guild-tasks.json') continue;
    await copyFile(path.join(SEED_DIR, name), path.join(dir, name));
  }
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
  // 与 wp13 e2e 夹具一致（apps/server/src/__tests__/wp13-guild-nation.e2e.test.ts）：guest 默认 1 级，需抬到可创建同盟的等级并给足资源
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

interface PlayerBalances {
  copper: number;
  gold: number;
  spirit: number;
}

async function getPlayer(app: FastifyInstance, actor: Guest): Promise<PlayerBalances> {
  const res = await app.inject({ method: 'GET', url: '/api/v1/player/state', headers: actor.headers });
  expect(res.statusCode, res.body).toBe(200);
  const player = (res.json() as { player: PlayerBalances }).player;
  return { copper: player.copper, gold: player.gold, spirit: player.spirit };
}

async function getTasks(app: FastifyInstance, actor: Guest): Promise<Wp13GuildTask[]> {
  const res = await app.inject({ method: 'GET', url: '/api/v1/wp13/guilds/me', headers: actor.headers });
  expect(res.statusCode, res.body).toBe(200);
  return Wp13GuildStateResponseSchema.parse(res.json()).tasks;
}

async function claimTask(app: FastifyInstance, actor: Guest, taskId: string) {
  return app.inject({
    method: 'POST',
    url: `/api/v1/wp13/guilds/me/tasks/${taskId}/claim`,
    headers: actor.headers,
    payload: {},
  });
}

async function ledgerCount(app: FastifyInstance, playerId: string, claimKey: string): Promise<number> {
  const res = await app.context.db.client.execute({
    sql: "SELECT COUNT(*) AS n FROM p9_wp13_claim_ledger WHERE player_id = ? AND claim_type = 'guild_task' AND claim_key = ?",
    args: [playerId, claimKey],
  });
  return Number((res.rows[0] as unknown as { n: number }).n);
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

    const tasks = await getTasks(app, leader);
    // ref: docs/plans/WAVE-6C-TASK-LIST.md T6C-4 第 1 条（donate_1/donate_3/tech_1/nation_win_1 原样迁入：同 id/文案/target/奖励）+ WAVE-6-PRODUCT-DECISIONS.md D4
    expect(tasks).toEqual(BASELINE_TASKS);
  });

  it('seed/guild-tasks.json 逐字段等价于基线 4 条，且 resetPeriod 全为 DAILY', async () => {
    const defs = await loadGuildTaskDefs(`${path.resolve(process.cwd(), '../../data/tables/seed')}`);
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
    // ref: docs/plans/WAVE-6C-TASK-LIST.md T6C-4 第 1 条（seed 导出字段与改造前 4 条逐字段一致）
    expect(defs.map(mapToTask)).toEqual(
      BASELINE_TASKS.map(({ progress: _p, claimed: _c, claimable: _cl, ...rest }) => rest),
    );
    // ref: WAVE-6-PRODUCT-DECISIONS.md D4 / 任务单 T6C-4 第 1 条：resetPeriod 字段，既有 4 条保持既有每日重置行为（DAILY）
    for (const def of defs) expect(def.resetPeriod).toBe('DAILY');
    // ref: 改造前 4 条进度键（donations_today / max tech level / nation wins；WAVE-6C-TASK-LIST.md T6C-4 第 1 条进度键原样）
    for (const def of defs) expect(def.metric).toBe(metricsByTask[def.id]);
  });

  it('resetPeriod 缺省时归一化为 DAILY，非法枚举值被判为非法', async () => {
    const dir = await makeTempDir();
    await writeFile(
      path.join(dir, 'guild-tasks.json'),
      JSON.stringify([
        {
          id: 'no_period',
          title: '缺省周期',
          description: '未写 resetPeriod 的旧格式行。',
          metric: 'guild_lottery_draws',
          target: 1,
          rewards: [{ type: 'COPPER', amount: 10 }],
        },
      ]),
      'utf8',
    );
    const defs = await loadGuildTaskDefs(dir);
    // ref: docs/plans/WAVE-6C-TASK-LIST.md T6C-4 第 1 条 / D4：字段缺省时保持既有默认行为 DAILY
    expect(defs).toEqual([
      {
        id: 'no_period',
        title: '缺省周期',
        description: '未写 resetPeriod 的旧格式行。',
        metric: 'guild_lottery_draws',
        target: 1,
        rewards: [{ type: 'COPPER', amount: 10 }],
        resetPeriod: 'DAILY',
      },
    ]);

    const badDir = await makeTempDir();
    await writeFile(
      path.join(badDir, 'guild-tasks.json'),
      JSON.stringify([
        {
          id: 'bad_period',
          title: '非法周期',
          description: 'resetPeriod 枚举外取值。',
          metric: 'donations_today',
          target: 1,
          rewards: [{ type: 'COPPER', amount: 10 }],
          resetPeriod: 'HOURLY',
        },
      ]),
      'utf8',
    );
    const badDefs = await loadGuildTaskDefs(badDir, { warn: () => undefined });
    // ref: 任务单 T6C-4 第 2 条：非法表内容回退内置 4 条
    expect(badDefs.map((def) => def.id)).toEqual(['donate_1', 'donate_3', 'tech_1', 'nation_win_1']);
  });

  it('表缺失、JSON 损坏、schema 非法、空表时回退内置 4 条并 console.warn', async () => {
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
      // ref: docs/plans/WAVE-6C-TASK-LIST.md T6C-4 第 2 条（表缺失/损坏回退内置 4 条）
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
        resetPeriod: 'DAILY',
      });
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toContain('guild-tasks');
    }
  });

  it('HTTP 闭环·自定义配置目录：新增行无需改代码即生效，GET 可见、领取发奖、重复领取 409 且余额与账本不变', async () => {
    const customDir = await makeCustomTablesDir();
    // 测试夹具：自定义任务表（追加行即生效，无需改代码）
    const customDefs = [
      {
        id: 'donate_1',
        title: '同盟捐献 I',
        description: '今日向同盟捐献 1 次资源。',
        metric: 'donations_today',
        target: 1,
        rewards: [{ type: 'COPPER', amount: 500 }],
        resetPeriod: 'DAILY',
      },
      {
        id: 'lottery_2',
        title: '同盟抽奖 II',
        description: '今日在同盟抽奖中抽取 2 次。',
        metric: 'guild_lottery_draws',
        target: 2,
        rewards: [{ type: 'GOLD', amount: 77 }],
        resetPeriod: 'DAILY',
      },
      {
        id: 'tree_water_1',
        title: '许愿树浇水',
        description: '今日为同盟许愿树浇水 1 次。',
        metric: 'guild_tree_water',
        target: 1,
        rewards: [{ type: 'SPIRIT', amount: 33 }],
        resetPeriod: 'DAILY',
      },
      {
        id: 'boss_hit_3',
        title: '讨伐同盟 Boss',
        description: '在同盟 Boss 战中累计命中 3 次。',
        metric: 'guild_boss_hits',
        target: 3,
        rewards: [{ type: 'COPPER', amount: 999 }],
        resetPeriod: 'DAILY',
      },
    ];
    await writeFile(path.join(customDir, 'guild-tasks.json'), JSON.stringify(customDefs), 'utf8');

    // 真实装配：buildApp({ tablesDir: customDir }) → ctx.tables.dir 指向自定义配置目录
    const app = await openApp(() => NOW, customDir);
    await ensureWave6cGuildCitySchema(app.context.db);
    const leader = await guest(app);
    const guildId = await createGuild(app, leader);
    const other = await guest(app);
    const joinRes = await app.inject({
      method: 'POST',
      url: `/api/v1/wp13/guilds/${guildId}/join`,
      headers: other.headers,
      payload: {},
    });
    expect(joinRes.statusCode, joinRes.body).toBe(200);

    // 真实捐献一次 → donations_today=1（WAVE-6C-TASK-LIST.md T6C-4：donate_1 进度来自捐献）
    const donate = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/guilds/me/donate',
      headers: leader.headers,
      payload: { resource: 'COPPER', amount: 1000 },
    });
    expect(donate.statusCode, donate.body).toBe(200);

    // ref: WAVE-6C-TASK-LIST.md T6C-4 第 3 条指标口径：guild_lottery_draws.draws / guild_tree_participants.water_times / guild_boss_hits 当日命中次数
    // ref: data/tables/seed/wave6c-guild-lottery.json、wave6c-guild-tree.json 及 guild_boss_records（每次命中一行，按 created_at 归日）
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
      `INSERT INTO guild_boss_records (id, guild_id, campaign_id, player_id, boss_id, damage, killed, report_json, created_at)
       VALUES (?, ?, 1, ?, 1, 500, 0, '{}', ?), (?, ?, 1, ?, 1, 500, 0, '{}', ?), (?, ?, 2, ?, 1, 2000, 0, '{}', ?)`,
      [
        'fixture-boss-1', guildId, leader.playerId, NOW,
        'fixture-boss-2', guildId, leader.playerId, NOW,
        'fixture-boss-3', guildId, leader.playerId, NOW,
      ],
    );

    const tasks = await getTasks(app, leader);
    // ref: 本用例自定义表 fixture（customDefs：donate_1 target1 → COPPER 500；lottery_2 target2 → GOLD 77；tree_water_1 target1 → SPIRIT 33；boss_hit_3 target3 → COPPER 999）
    expect(tasks.map((task) => task.id)).toEqual(['donate_1', 'lottery_2', 'tree_water_1', 'boss_hit_3']);
    expect(tasks.find((task) => task.id === 'donate_1')).toEqual({
      id: 'donate_1',
      title: '同盟捐献 I',
      description: '今日向同盟捐献 1 次资源。',
      progress: 1,
      target: 1,
      claimed: false,
      claimable: true,
      rewards: [{ type: 'COPPER', amount: 500 }],
    });
    expect(tasks.find((task) => task.id === 'lottery_2')).toMatchObject({
      progress: 2,
      target: 2,
      claimed: false,
      claimable: true,
      rewards: [{ type: 'GOLD', amount: 77 }],
    });
    expect(tasks.find((task) => task.id === 'tree_water_1')).toMatchObject({
      progress: 1,
      target: 1,
      claimed: false,
      claimable: true,
      rewards: [{ type: 'SPIRIT', amount: 33 }],
    });
    expect(tasks.find((task) => task.id === 'boss_hit_3')).toMatchObject({
      progress: 3,
      target: 3,
      claimed: false,
      claimable: true,
      rewards: [{ type: 'COPPER', amount: 999 }],
    });

    // 负向：同帮派另一成员无任何进度，全部 progress=0 且不可领取；强行领取 400 PREREQUISITE_NOT_MET
    const otherTasks = await getTasks(app, other);
    expect(otherTasks).toHaveLength(4);
    for (const task of otherTasks) {
      expect(task.progress, task.id).toBe(0);
      expect(task.claimable, task.id).toBe(false);
      expect(task.claimed, task.id).toBe(false);
    }
    const otherClaim = await claimTask(app, other, 'tree_water_1');
    expect(otherClaim.statusCode, otherClaim.body).toBe(400);
    expect((otherClaim.json() as { code: string }).code).toBe('PREREQUISITE_NOT_MET');

    const before = await getPlayer(app, leader);
    const expectedRewards: Array<{ taskId: string; rewards: Array<{ type: string; amount: number }>; key: string }> = [
      { taskId: 'donate_1', rewards: [{ type: 'COPPER', amount: 500 }], key: `${DATE_KEY}:donate_1` },
      { taskId: 'lottery_2', rewards: [{ type: 'GOLD', amount: 77 }], key: `${DATE_KEY}:lottery_2` },
      { taskId: 'tree_water_1', rewards: [{ type: 'SPIRIT', amount: 33 }], key: `${DATE_KEY}:tree_water_1` },
      { taskId: 'boss_hit_3', rewards: [{ type: 'COPPER', amount: 999 }], key: `${DATE_KEY}:boss_hit_3` },
    ];
    let expectedCopper = before.copper;
    let expectedGold = before.gold;
    let expectedSpirit = before.spirit;
    for (const item of expectedRewards) {
      const first = await claimTask(app, leader, item.taskId);
      expect(first.statusCode, first.body).toBe(200);
      const claimed = Wp13GuildTaskClaimResponseSchema.parse(first.json());
      // ref: 自定义表 fixture 各任务 rewards + WAVE-6C-TASK-LIST.md T6C-4 第 4 条（领取走既有 claim ledger 发奖）
      expect(claimed.rewards).toEqual(item.rewards);
      expect(claimed.task.id).toBe(item.taskId);
      expect(claimed.task.claimed).toBe(true);
      expect(claimed.task.claimable).toBe(false);
      for (const reward of item.rewards) {
        if (reward.type === 'COPPER') expectedCopper += reward.amount;
        if (reward.type === 'GOLD') expectedGold += reward.amount;
        if (reward.type === 'SPIRIT') expectedSpirit += reward.amount;
      }
      expect(claimed.playerState.player.copper).toBe(expectedCopper);
      expect(claimed.playerState.player.gold).toBe(expectedGold);
      expect(claimed.playerState.player.spirit).toBe(expectedSpirit);
      // ref: WAVE-6-CONTRACT/任务单 T6C-4 第 4 条：claim ledger 键 = 周期键:taskId（DAILY=UTC YYYY-MM-DD）
      expect(await ledgerCount(app, leader.playerId, item.key)).toBe(1);
    }

    const afterAll = await getPlayer(app, leader);
    expect(afterAll).toEqual({
      copper: before.copper + 500 + 999,
      gold: before.gold + 77,
      spirit: before.spirit + 33,
    });

    // 负向：重复领取全部 409 CONFLICT，余额不变，账本仍各 1 条
    for (const item of expectedRewards) {
      const second = await claimTask(app, leader, item.taskId);
      expect(second.statusCode, `${item.taskId}: ${second.body}`).toBe(409);
      expect((second.json() as { code: string }).code).toBe('CONFLICT');
      expect(await ledgerCount(app, leader.playerId, item.key)).toBe(1);
    }
    expect(await getPlayer(app, leader)).toEqual(afterAll);
    const claimedAgain = await getTasks(app, leader);
    for (const task of claimedAgain) {
      expect(task.claimed, task.id).toBe(true);
      expect(task.claimable, task.id).toBe(false);
    }
  });

  it('resetPeriod 周期语义·HTTP 时钟：DAILY 跨日归零、WEEKLY 按 ISO 周重置、NONE 终身一次', async () => {
    let clockNow = Date.UTC(2026, 11, 28, 12, 0, 0);
    const customDir = await makeCustomTablesDir();
    const customDefs = [
      {
        id: 'boss_day_3',
        title: '每日讨伐 III',
        description: '今日在同盟 Boss 战中命中 3 次。',
        metric: 'guild_boss_hits',
        target: 3,
        rewards: [{ type: 'COPPER', amount: 111 }],
        resetPeriod: 'DAILY',
      },
      {
        id: 'boss_week_5',
        title: '每周讨伐 V',
        description: '本周在同盟 Boss 战中命中 5 次。',
        metric: 'guild_boss_hits',
        target: 5,
        rewards: [{ type: 'SPIRIT', amount: 44 }],
        resetPeriod: 'WEEKLY',
      },
      {
        id: 'boss_all_4',
        title: '讨伐累计 IV',
        description: '在同盟 Boss 战中累计命中 4 次。',
        metric: 'guild_boss_hits',
        target: 4,
        rewards: [{ type: 'GOLD', amount: 22 }],
        resetPeriod: 'NONE',
      },
    ];
    await writeFile(path.join(customDir, 'guild-tasks.json'), JSON.stringify(customDefs), 'utf8');

    // 真实装配：buildApp({ tablesDir: customDir }) + 注入时钟
    const app = await openApp(() => clockNow, customDir);
    await ensureWave6cGuildCitySchema(app.context.db);
    const leader = await guest(app);
    const guildId = await createGuild(app, leader);

    let recordSeq = 0;
    const insertBossHits = async (campaignId: number, hits: number, at: number): Promise<void> => {
      // ref: wave6c-guild-boss.ts 每次命中写入一行 guild_boss_records(..., created_at=now)；
      //      T6C-4 guild_boss_hits 的 DAILY/WEEKLY/NONE 均按 created_at 统计（与 countTodayHits 同源）
      for (let i = 0; i < hits; i += 1) {
        await rawExec(
          app,
          `INSERT INTO guild_boss_records (id, guild_id, campaign_id, player_id, boss_id, damage, killed, report_json, created_at)
           VALUES (?, ?, ?, ?, 1, 100, 0, '{}', ?)`,
          [`fixture-hit-${recordSeq}`, guildId, campaignId, leader.playerId, at],
        );
        recordSeq += 1;
      }
    };
    const taskById = async (id: string) => {
      const tasks = await getTasks(app, leader);
      const task = tasks.find((item) => item.id === id);
      expect(task, id).toBeDefined();
      return task!;
    };

    const before = await getPlayer(app, leader);

    // ---------- 第 1 日：2026-12-28（2026-W53 周一）----------
    // ref: 测试夹具：当日命中 3+1=4（campaign 1=3、campaign 2=1，created_at 均为 2026-12-28T12:00Z）
    await insertBossHits(1, 3, clockNow);
    await insertBossHits(2, 1, clockNow);

    const day1Daily = await taskById('boss_day_3');
    // ref: 夹具当日命中 4，target 3 → progress 截断为 3；WAVE-6C-TASK-LIST.md T6C-4 第 3 条（guild_boss_hits=次数合计）
    expect(day1Daily).toMatchObject({ progress: 3, target: 3, claimed: false, claimable: true });
    const day1Weekly = await taskById('boss_week_5');
    // ref: 夹具当日命中 4 < target 5 → 不可领
    expect(day1Weekly).toMatchObject({ progress: 4, target: 5, claimed: false, claimable: false });
    const day1All = await taskById('boss_all_4');
    // ref: 夹具累计命中 4 ≥ target 4 → 可领（resetPeriod=NONE 全历史累计）
    expect(day1All).toMatchObject({ progress: 4, target: 4, claimed: false, claimable: true });

    const claimDay1Daily = await claimTask(app, leader, 'boss_day_3');
    expect(claimDay1Daily.statusCode, claimDay1Daily.body).toBe(200);
    const parsedDay1Daily = Wp13GuildTaskClaimResponseSchema.parse(claimDay1Daily.json());
    expect(parsedDay1Daily.rewards).toEqual([{ type: 'COPPER', amount: 111 }]);
    expect(parsedDay1Daily.playerState.player.copper).toBe(before.copper + 111);
    // ref: D4 / 任务单 T6C-4 第 1 条：DAILY 领取键 = UTC 日 YYYY-MM-DD:taskId
    expect(parsedDay1Daily.claimKey).toBe('2026-12-28:boss_day_3');
    expect(await ledgerCount(app, leader.playerId, '2026-12-28:boss_day_3')).toBe(1);

    const repeatDay1Daily = await claimTask(app, leader, 'boss_day_3');
    expect(repeatDay1Daily.statusCode, repeatDay1Daily.body).toBe(409);
    expect((repeatDay1Daily.json() as { code: string }).code).toBe('CONFLICT');
    expect((await getPlayer(app, leader)).copper).toBe(before.copper + 111);

    const notReadyWeekly = await claimTask(app, leader, 'boss_week_5');
    expect(notReadyWeekly.statusCode, notReadyWeekly.body).toBe(400);
    expect(notReadyWeekly.json()).toMatchObject({
      code: 'PREREQUISITE_NOT_MET',
      details: { progress: 4, target: 5 },
    });
    expect(await getPlayer(app, leader)).toEqual({ copper: before.copper + 111, gold: before.gold, spirit: before.spirit });

    const claimDay1All = await claimTask(app, leader, 'boss_all_4');
    expect(claimDay1All.statusCode, claimDay1All.body).toBe(200);
    const parsedDay1All = Wp13GuildTaskClaimResponseSchema.parse(claimDay1All.json());
    expect(parsedDay1All.rewards).toEqual([{ type: 'GOLD', amount: 22 }]);
    expect(parsedDay1All.playerState.player.gold).toBe(before.gold + 22);
    // ref: D4 / 任务单 T6C-4 第 1 条：NONE 领取键固定为 ALL:taskId（终身一次）
    expect(parsedDay1All.claimKey).toBe('ALL:boss_all_4');
    expect(await ledgerCount(app, leader.playerId, 'ALL:boss_all_4')).toBe(1);

    const repeatDay1All = await claimTask(app, leader, 'boss_all_4');
    expect(repeatDay1All.statusCode, repeatDay1All.body).toBe(409);
    expect((await getPlayer(app, leader)).gold).toBe(before.gold + 22);

    // ---------- 第 2 日：2026-12-29（仍在 2026-W53）----------
    clockNow = Date.UTC(2026, 11, 29, 12, 0, 0);
    // ref: 夹具：第 2 日新增命中 1（created_at=2026-12-29T12:00Z）→ DAILY 只计第 2 日 = 1；
    //      第 1 日的 4 次仍计入本周（周一 2026-12-28 00:00Z 起）= 5
    await insertBossHits(2, 1, clockNow);

    const day2Daily = await taskById('boss_day_3');
    // ref: 夹具第 2 日当日命中 1 → progress 1；若未按日过滤会累计 5→截断 3
    expect(day2Daily).toMatchObject({ progress: 1, target: 3, claimed: false, claimable: false });
    const day2Weekly = await taskById('boss_week_5');
    // ref: 夹具本周命中合计 4+1=5 ≥ target 5 → progress 截断 5，可领
    expect(day2Weekly).toMatchObject({ progress: 5, target: 5, claimed: false, claimable: true });
    const day2All = await taskById('boss_all_4');
    // ref: 累计 5 ≥ 4，但 NONE 已于第 1 日领取 → 永不再可领
    expect(day2All).toMatchObject({ progress: 4, target: 4, claimed: true, claimable: false });

    const day2ClaimDaily = await claimTask(app, leader, 'boss_day_3');
    expect(day2ClaimDaily.statusCode, day2ClaimDaily.body).toBe(400);
    expect(day2ClaimDaily.json()).toMatchObject({
      code: 'PREREQUISITE_NOT_MET',
      details: { progress: 1, target: 3 },
    });
    expect(await ledgerCount(app, leader.playerId, '2026-12-29:boss_day_3')).toBe(0);

    const claimDay2Weekly = await claimTask(app, leader, 'boss_week_5');
    expect(claimDay2Weekly.statusCode, claimDay2Weekly.body).toBe(200);
    const parsedDay2Weekly = Wp13GuildTaskClaimResponseSchema.parse(claimDay2Weekly.json());
    expect(parsedDay2Weekly.rewards).toEqual([{ type: 'SPIRIT', amount: 44 }]);
    expect(parsedDay2Weekly.playerState.player.spirit).toBe(before.spirit + 44);
    // ref: D4 / 任务单 T6C-4 第 1 条 + ISO-8601（2026-12-28 为周一，2026 年共 53 个 ISO 周）→ WEEKLY 键 2026-W53:boss_week_5
    expect(parsedDay2Weekly.claimKey).toBe('2026-W53:boss_week_5');
    expect(await ledgerCount(app, leader.playerId, '2026-W53:boss_week_5')).toBe(1);

    const repeatDay2Weekly = await claimTask(app, leader, 'boss_week_5');
    expect(repeatDay2Weekly.statusCode, repeatDay2Weekly.body).toBe(409);
    expect((await getPlayer(app, leader)).spirit).toBe(before.spirit + 44);

    // ---------- 第 3 日：2026-12-30（仍属 2026-W53），无新增命中 ----------
    clockNow = Date.UTC(2026, 11, 30, 12, 0, 0);
    const day3Daily = await taskById('boss_day_3');
    // ref: 跨日无新命中 → DAILY progress 归零、不可领（不因前一日达成自动可领）
    expect(day3Daily).toMatchObject({ progress: 0, target: 3, claimed: false, claimable: false });
    const day3ClaimDaily = await claimTask(app, leader, 'boss_day_3');
    expect(day3ClaimDaily.statusCode, day3ClaimDaily.body).toBe(400);
    expect(day3ClaimDaily.json()).toMatchObject({
      code: 'PREREQUISITE_NOT_MET',
      details: { progress: 0, target: 3 },
    });
    expect(await ledgerCount(app, leader.playerId, '2026-12-30:boss_day_3')).toBe(0);
    const day3Weekly = await taskById('boss_week_5');
    // ref: 本周命中合计仍为 5（截断 5），已领 → claimed true claimable false
    expect(day3Weekly).toMatchObject({ progress: 5, target: 5, claimed: true, claimable: false });
    const day3All = await taskById('boss_all_4');
    expect(day3All).toMatchObject({ progress: 4, target: 4, claimed: true, claimable: false });

    // ---------- 次周：2027-01-04（2027-W01 周一）----------
    // 注意：guest JWT 以签发时 ctx.now() 为 iat（TTL 7 天），这里取 11:00 仍在 token 有效期内
    clockNow = Date.UTC(2027, 0, 4, 11, 0, 0);
    const nextWeek = await taskById('boss_week_5');
    // ref: ISO-8601 周（2027-01-04 为 2027-W01 周一）→ 上周命中不计入 → progress 0、未领不可领
    expect(nextWeek).toMatchObject({ progress: 0, target: 5, claimed: false, claimable: false });
    const nextWeekClaim = await claimTask(app, leader, 'boss_week_5');
    expect(nextWeekClaim.statusCode, nextWeekClaim.body).toBe(400);
    expect(nextWeekClaim.json()).toMatchObject({
      code: 'PREREQUISITE_NOT_MET',
      details: { progress: 0, target: 5 },
    });
    expect(await ledgerCount(app, leader.playerId, '2027-W01:boss_week_5')).toBe(0);
    const nextWeekAll = await taskById('boss_all_4');
    // ref: NONE 周期键 ALL 不随周漂移，仍为已领
    expect(nextWeekAll).toMatchObject({ progress: 4, target: 4, claimed: true, claimable: false });
  });

  it('领取幂等仍走 claim ledger：首次发奖、重复领取 409 且余额不变、账本仅 1 条（默认表 donate_1）', async () => {
    const app = await openApp();
    const leader = await guest(app);
    await createGuild(app, leader);
    // ref: WAVE-6C-TASK-LIST.md T6C-4 第 2/4 条：真实捐献驱动 donate_1 进度；领取幂等走既有 claim ledger
    const donate = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/guilds/me/donate',
      headers: leader.headers,
      payload: { resource: 'COPPER', amount: 1000 },
    });
    expect(donate.statusCode, donate.body).toBe(200);
    const before = await getPlayer(app, leader);

    const first = await claimTask(app, leader, 'donate_1');
    expect(first.statusCode, first.body).toBe(200);
    const claimed = Wp13GuildTaskClaimResponseSchema.parse(first.json());
    // ref: data/tables/seed/guild-tasks.json donate_1 rewards（COPPER 500 + SPIRIT 5；与改造前硬编码逐字段一致，WAVE-6C-TASK-LIST.md T6C-4 第 1 条）
    expect(claimed.rewards).toEqual([
      { type: 'COPPER', amount: 500 },
      { type: 'SPIRIT', amount: 5 },
    ]);
    expect(claimed.playerState.player.copper).toBe(before.copper + 500);
    expect(claimed.playerState.player.spirit).toBe(before.spirit + 5);
    const state = await app.context.db.client.execute({
      sql: 'SELECT copper, spirit FROM players WHERE id = ?',
      args: [leader.playerId],
    });
    // ref: 任务单 T6C-4 第 1 条（DAILY 默认周期键 = UTC 日 YYYY-MM-DD）→ 2026-12-28:donate_1
    expect(await ledgerCount(app, leader.playerId, `${DATE_KEY}:donate_1`)).toBe(1);

    const second = await claimTask(app, leader, 'donate_1');
    expect(second.statusCode, second.body).toBe(409);
    expect((second.json() as { code: string }).code).toBe('CONFLICT');
    const after = await app.context.db.client.execute({
      sql: 'SELECT copper, spirit FROM players WHERE id = ?',
      args: [leader.playerId],
    });
    expect(after.rows[0]).toEqual(state.rows[0]);
    expect(await ledgerCount(app, leader.playerId, `${DATE_KEY}:donate_1`)).toBe(1);
  });
});
