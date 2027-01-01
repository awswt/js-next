/**
 * Wave 6C · T6C-3 主城清剿怪物 — 服务端 e2e 验收（真实 Fastify 注入 + 内存 SQLite）。
 *
 * 期望值全部来自权威出处（// ref:）：
 * - 原表 data/tables/seed/wave6c-capital-monsters.json > building_monsters / building_monster_types
 * - 自设配置同文件 > refresh / combat / rewards / friendAssist（任务单 T6C-3 授权自设字段）
 * - 原版语义：CSFriendMonsterBattle_0x4C1（协助者击杀拿 bonuses、每日 5 次上限，见报告）
 *
 * 先红后绿：本文件在占位路由（空插件）上先跑出 404 红，再实现服务/路由转绿。
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ActivityResponseSchema,
  AuthResponseSchema,
  CapitalFriendMonsterAssistResponseSchema,
  CapitalFriendMonstersResponseSchema,
  CapitalMonsterBattleResponseSchema,
  CapitalMonsterClearResponseSchema,
  CapitalMonsterRefreshResponseSchema,
  CapitalMonstersResponseSchema,
  ReplayResponseSchema,
  type Reward,
} from '@js/shared';
import { buildApp } from '../app.js';
import { ensureWave6cGuildCitySchema } from '../db/wave6c-guild-city.schema.js';

const TEST_SECRET = 'wave6c-capital-monsters-e2e-secret-0123456789';
/** 2026-06-15T08:00:00Z：UTC 自然日 2026-06-15，周期起点 2026-06-15T00:00:00Z */
const BASE_NOW = Date.UTC(2026, 5, 15, 8, 0, 0);
const DAY_MS = 86_400_000;
const CYCLE_START = Date.UTC(2026, 5, 15, 0, 0, 0);
const NEXT_CYCLE_AT = CYCLE_START + DAY_MS;
const DAY2_CYCLE_START = CYCLE_START + DAY_MS;
const DAY2_NEXT_CYCLE_AT = DAY2_CYCLE_START + DAY_MS;

interface SeedFile {
  building_monsters: Array<{
    id: number;
    idarea: number;
    position: string;
    rotation: string;
    island_position: string;
    island_rotation: string;
  }>;
  building_monster_types: Array<{
    id?: number;
    name: string;
    bonus_ratio: number;
    model_name: string;
    mana_min: number;
    mana_max: number;
    food_min?: number;
    food_max: number;
  }>;
  refresh: { cycleMs: number; guaranteeTypeId: number };
  combat: { hpField: 'mana_max' | 'mana_min'; types: Array<{ typeId: number; heroId: string; level: number; star: number }> };
  rewards: { bonusRatioDivisor: number };
  friendAssist: { dailyLimit: number };
}

const SEED = JSON.parse(
  readFileSync(
    fileURLToPath(new URL('../../../../data/tables/seed/wave6c-capital-monsters.json', import.meta.url)),
    'utf8',
  ),
) as SeedFile;

interface Guest {
  playerId: string;
  headers: Record<string, string>;
}

interface Harness {
  app: FastifyInstance;
  advance: (ms: number) => void;
  guest: () => Promise<Guest>;
}

const apps = new Set<FastifyInstance>();

afterEach(async () => {
  for (const app of apps) {
    await app.close().catch(() => undefined);
  }
  apps.clear();
});

async function openApp(seed = 42): Promise<Harness> {
  const clock = { now: BASE_NOW };
  const app = await buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: TEST_SECRET,
    now: () => clock.now,
    seedGenerator: () => seed,
    authRateLimit: false,
    gmEnabled: false,
    gmAccount: false,
    redisUrl: null,
  });
  apps.add(app);
  await ensureWave6cGuildCitySchema(app.context.db);
  return {
    app,
    advance: (ms: number) => {
      clock.now += ms;
    },
    guest: async () => {
      const res = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
      expect(res.statusCode).toBe(201);
      const auth = AuthResponseSchema.parse(res.json());
      return { playerId: auth.playerId, headers: { authorization: `Bearer ${auth.token}` } };
    },
  };
}

async function execSql(
  app: FastifyInstance,
  sqlText: string,
  args: Array<string | number | null> = [],
): Promise<void> {
  await app.context.db.client.execute({ sql: sqlText, args });
}

async function queryRows(
  app: FastifyInstance,
  sqlText: string,
  args: Array<string | number | null> = [],
): Promise<Array<Record<string, unknown>>> {
  const res = await app.context.db.client.execute({ sql: sqlText, args });
  return res.rows as unknown as Array<Record<string, unknown>>;
}

async function readResources(
  app: FastifyInstance,
  playerId: string,
): Promise<{ spirit: number; copper: number }> {
  const rows = await queryRows(app, 'SELECT spirit, copper FROM players WHERE id = ?', [playerId]);
  return { spirit: Number(rows[0]?.spirit ?? -1), copper: Number(rows[0]?.copper ?? -1) };
}

function parseVec3(raw: string): { x: number; y: number; z: number } {
  const parts = raw.split(',').map((part) => Number(part.trim()));
  return { x: parts[0] as number, y: parts[1] as number, z: parts[2] as number };
}

function rewardMap(rewards: readonly Reward[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const reward of rewards) {
    out[reward.type] = (out[reward.type] ?? 0) + reward.amount;
  }
  return out;
}

interface InjectResult {
  statusCode: number;
  json: () => unknown;
}

function expectApiError(
  res: InjectResult,
  statusCode: number,
  code: string,
  detailsCode?: string,
): void {
  expect(res.statusCode).toBe(statusCode);
  const body = res.json() as { code?: string; details?: { code?: string } };
  expect(body.code).toBe(code);
  if (detailsCode !== undefined) expect(body.details?.code).toBe(detailsCode);
}

async function refreshMonsters(h: Harness, g: Guest) {
  const res = await h.app.inject({
    method: 'POST',
    url: '/api/v1/capital/monsters/refresh',
    headers: g.headers,
    payload: {},
  });
  expect(res.statusCode).toBe(200);
  return CapitalMonsterRefreshResponseSchema.parse(res.json());
}

async function listMonsters(h: Harness, g: Guest) {
  const res = await h.app.inject({
    method: 'GET',
    url: '/api/v1/capital/monsters',
    headers: g.headers,
  });
  expect(res.statusCode).toBe(200);
  return CapitalMonstersResponseSchema.parse(res.json());
}

async function battleMonster(h: Harness, g: Guest, monsterId: string) {
  const res = await h.app.inject({
    method: 'POST',
    url: `/api/v1/capital/monsters/${monsterId}/battle`,
    headers: g.headers,
    payload: {},
  });
  expect(res.statusCode).toBe(200);
  return CapitalMonsterBattleResponseSchema.parse(res.json());
}

async function clearMonster(h: Harness, g: Guest, monsterId: string) {
  const res = await h.app.inject({
    method: 'POST',
    url: `/api/v1/capital/monsters/${monsterId}/clear`,
    headers: g.headers,
    payload: {},
  });
  expect(res.statusCode).toBe(200);
  return CapitalMonsterClearResponseSchema.parse(res.json());
}

async function friendMonsters(h: Harness, g: Guest, friendId: string) {
  const res = await h.app.inject({
    method: 'GET',
    url: `/api/v1/capital/friends/${friendId}/monsters`,
    headers: g.headers,
  });
  expect(res.statusCode).toBe(200);
  return CapitalFriendMonstersResponseSchema.parse(res.json());
}

async function assistMonster(h: Harness, g: Guest, friendId: string, monsterId: string) {
  const res = await h.app.inject({
    method: 'POST',
    url: `/api/v1/capital/friends/${friendId}/monsters/${monsterId}/assist`,
    headers: g.headers,
    payload: {},
  });
  expect(res.statusCode).toBe(200);
  return CapitalFriendMonsterAssistResponseSchema.parse(res.json());
}

async function makeFriends(h: Harness, from: Guest, to: Guest): Promise<void> {
  // 好友关系 = 互相关注（canonicalFriendIds：following ∩ followers）
  const res = await h.app.inject({
    method: 'POST',
    url: '/api/v1/social/friends/follow',
    headers: from.headers,
    payload: { targetPlayerId: to.playerId },
  });
  expect(res.statusCode).toBeLessThan(300);
  const back = await h.app.inject({
    method: 'POST',
    url: '/api/v1/social/friends/follow',
    headers: to.headers,
    payload: { targetPlayerId: from.playerId },
  });
  expect(back.statusCode).toBeLessThan(300);
}

describe('Wave 6C T6C-3 主城清剿怪物 e2e', () => {
  it('刷新按原表 5 个刷新点确定性生成怪物（位置/区域/类型/奖励与奖励预览完整），同周期跨玩家布局一致', async () => {
    expect(SEED.building_monsters).toHaveLength(5); // ref: building_monsters 原表 5 行
    expect(SEED.building_monster_types).toHaveLength(4); // ref: building_monster_types 原表 4 行
    const h = await openApp();
    const g = await h.guest();
    const first = await refreshMonsters(h, g);
    // ref: refresh.cycleMs=86400000 + 任务单 T6C-3（5 个刷新点按表生成）
    expect(first.refreshed).toBe(true);
    expect(first.spawned).toBe(5);
    expect(first.dateKey).toBe('2026-06-15');
    expect(first.nextRefreshAt).toBe(NEXT_CYCLE_AT);
    expect(first.monsters).toHaveLength(5);
    // ref: building_monsters 原表 id = [1,2,3,5,6]
    expect([...first.monsters.map((m) => m.id)].sort((a, b) => Number(a) - Number(b))).toEqual([
      '1',
      '2',
      '3',
      '5',
      '6',
    ]);
    // ref: refresh.guaranteeTypeId=0（当日至少 1 只小妖）
    expect(first.monsters.filter((m) => m.typeId === SEED.refresh.guaranteeTypeId).length).toBeGreaterThanOrEqual(1);

    for (const monster of first.monsters) {
      const origin = SEED.building_monsters.find((row) => String(row.id) === monster.id);
      expect(origin).toBeDefined();
      expect(monster.spawnId).toBe(origin!.id);
      expect(monster.areaId).toBe(origin!.idarea); // ref: building_monsters.idarea=1
      // ref: building_monsters.island_position / island_rotation（本仓浮岛锚点；原表大场景坐标原样保留）
      expect(monster.position).toEqual(parseVec3(origin!.island_position));
      const deg = parseVec3(origin!.island_rotation);
      const rad = (v: number): number => v * Math.PI / 180;
      expect(monster.rotation.x).toBeCloseTo(rad(deg.x), 10);
      expect(monster.rotation.y).toBeCloseTo(rad(deg.y), 10);
      expect(monster.rotation.z).toBeCloseTo(rad(deg.z), 10);
      // ref: apps/client/src/scenes/capital/layout.ts:7 ISLAND_RADIUS=11.5 —— 5 只怪物都必须落在浮岛半径内
      expect(Math.hypot(monster.position.x, monster.position.z)).toBeLessThan(11.5);
      // ref: apps/client/src/scenes/capital/layout.ts:247-254 建筑/席位/事件点占地 —— 怪物锚点不得与任何占地重叠
      //      （MAIN_HALL 3.1，其余建筑 2.55，WP12 席位 2.15，事件点 1.5）
      const footprints: Array<[number, number, number]> = [
        [0, -3.5, 3.1],
        [-6.9, -2.1, 2.55],
        [7.0, -2.5, 2.55],
        [-5.6, 3.7, 2.55],
        [5.4, 5.2, 2.55],
        [7.4, 1.4, 2.55],
        [-7.09, -5.54, 2.15],
        [-4.36, -7.87, 2.15],
        [-0.94, -8.95, 2.15],
        [2.63, -8.61, 2.15],
        [5.79, -6.89, 2.15],
        [2.98, 8.17, 2.15],
        [0, 8.7, 2.15],
        [-2.98, 8.17, 2.15],
        [-8.62, 1.21, 2.15],
        [-5.2, 3.1, 1.5],
        [4.5, -2.5, 1.5],
        [2.4, 5.3, 1.5],
      ];
      for (const [fx, fz, fr] of footprints) {
        const gap = Math.hypot(monster.position.x - fx, monster.position.z - fz) - fr;
        expect(gap, `monster ${monster.id} overlaps footprint at ${fx},${fz}`).toBeGreaterThan(0.3);
      }
      // ref: data/tables/seed/wave6c-capital-monsters.json building_monsters.island_position y=0（地面高度由客户端叠加 GROUND_Y）
      expect(monster.position.y).toBe(0);

      const typeRow = SEED.building_monster_types.find((row) => (row.id ?? 0) === monster.typeId);
      expect(typeRow).toBeDefined();
      expect(monster.typeName).toBe(typeRow!.name); // ref: building_monster_types.name
      expect(monster.modelName).toBe(typeRow!.model_name); // ref: building_monster_types.model_name
      expect(monster.bonusRatio).toBe(typeRow!.bonus_ratio); // ref: building_monster_types.bonus_ratio
      // ref: combat.hpField=mana_max + building_monster_types.mana_max
      expect(monster.maxHp).toBe(typeRow![SEED.combat.hpField]);
      expect(monster.hp).toBe(typeRow![SEED.combat.hpField]);
      expect(monster.status).toBe('active');
      expect(monster.spawnedAt).toBe(BASE_NOW);
      expect(monster.clearedAt).toBeNull();
      expect(monster.dateKey).toBe('2026-06-15');
      // ref: rewards.notes（清剿奖励=floor(mana_max*bonus_ratio/100) 灵气 + floor(food_max*bonus_ratio/100) 铜钱）
      expect(monster.rewards).toHaveLength(2);
      expect(rewardMap(monster.rewards)).toEqual({
        SPIRIT: Math.floor((typeRow!.mana_max * typeRow!.bonus_ratio) / SEED.rewards.bonusRatioDivisor),
        COPPER: Math.floor((typeRow!.food_max * typeRow!.bonus_ratio) / SEED.rewards.bonusRatioDivisor),
      });
    }
    // ref: building_monster_types[0] 小妖 mana_max=30, food_max=2, bonus_ratio=100 / 100 → 30 灵气 + 2 铜钱
    const weak = first.monsters.find((m) => m.typeId === 0)!;
    expect(rewardMap(weak.rewards)).toEqual({ SPIRIT: 30, COPPER: 2 });

    // ref: refresh.notes（按周期序号作种子确定性生成）→ 同周期第二个玩家得到相同类型布局
    const g2 = await h.guest();
    const second = await refreshMonsters(h, g2);
    expect(second.monsters.map((m) => `${m.id}:${m.typeId}`)).toEqual(
      first.monsters.map((m) => `${m.id}:${m.typeId}`),
    );
  });

  it('未登录拒绝；GET 名单对当日懒刷新；同周期重复刷新幂等不重抽', async () => {
    const h = await openApp();
    const g = await h.guest();

    const anonList = await h.app.inject({ method: 'GET', url: '/api/v1/capital/monsters' });
    expectApiError(anonList, 401, 'UNAUTHORIZED');
    const anonRefresh = await h.app.inject({
      method: 'POST',
      url: '/api/v1/capital/monsters/refresh',
      headers: { authorization: 'Bearer invalid-token' },
      payload: {},
    });
    expectApiError(anonRefresh, 401, 'UNAUTHORIZED');

    const listed = await listMonsters(h, g);
    expect(listed.dateKey).toBe('2026-06-15');
    expect(listed.cycleStart).toBe(CYCLE_START); // ref: refresh.cycleMs=86400000，周期起点为 UTC 零点
    expect(listed.nextRefreshAt).toBe(NEXT_CYCLE_AT);
    expect(listed.cycleMs).toBe(DAY_MS);
    expect(listed.monsters).toHaveLength(5);

    // 同周期再次 refresh：不重抽、不报错、不重复写入
    const again = await refreshMonsters(h, g);
    expect(again.refreshed).toBe(false);
    expect(again.spawned).toBe(0);
    expect(again.monsters.map((m) => `${m.id}:${m.typeId}`)).toEqual(
      listed.monsters.map((m) => `${m.id}:${m.typeId}`),
    );
    const rows = await queryRows(
      h.app,
      'SELECT COUNT(*) AS count FROM player_building_monsters WHERE player_id = ?',
      [g.playerId],
    );
    expect(Number(rows[0]?.count)).toBe(5); // ref: player_building_monsters PRIMARY KEY(player_id, monster_id)
  });

  it('跨周期（UTC 次日）刷新生成新一批存活怪物，清剿奖励按日重新发放', async () => {
    const h = await openApp();
    const g = await h.guest();
    const day1 = await refreshMonsters(h, g);
    const weakDay1 = day1.monsters.find((m) => m.typeId === 0)!;
    const win = await battleMonster(h, g, weakDay1.id);
    expect(win.won).toBe(true);
    const cleared1 = await clearMonster(h, g, weakDay1.id);
    expect(cleared1.alreadyCleared).toBe(false);
    const afterDay1 = await readResources(h.app, g.playerId);

    h.advance(DAY_MS); // 2026-06-16T08:00:00Z
    const day2 = await refreshMonsters(h, g);
    // ref: refresh.cycleMs=86400000（UTC 自然日切换即新周期）
    expect(day2.refreshed).toBe(true);
    expect(day2.spawned).toBe(5);
    expect(day2.dateKey).toBe('2026-06-16');
    expect(day2.nextRefreshAt).toBe(DAY2_NEXT_CYCLE_AT);
    expect(day2.monsters).toHaveLength(5);
    for (const monster of day2.monsters) {
      expect(monster.status).toBe('active');
      expect(monster.clearedAt).toBeNull();
      expect(monster.dateKey).toBe('2026-06-16');
      expect(monster.spawnedAt).toBe(BASE_NOW + DAY_MS);
    }
    expect(day2.monsters.filter((m) => m.typeId === 0).length).toBeGreaterThanOrEqual(1);

    // 次日再次击败并清剿小妖：按日再次进账 30 灵气 + 2 铜钱（reward_ledger 幂等键带 dateKey）
    const weakDay2 = day2.monsters.find((m) => m.typeId === 0)!;
    const win2 = await battleMonster(h, g, weakDay2.id);
    expect(win2.won).toBe(true);
    const cleared2 = await clearMonster(h, g, weakDay2.id);
    expect(cleared2.alreadyCleared).toBe(false);
    expect(cleared2.monster.clearedAt).toBe(BASE_NOW + DAY_MS);
    expect(rewardMap(cleared2.rewards)).toEqual({ SPIRIT: 30, COPPER: 2 });
    const afterDay2 = await readResources(h.app, g.playerId);
    expect(afterDay2.spirit - afterDay1.spirit).toBe(30);
    expect(afterDay2.copper - afterDay1.copper).toBe(2);
  });

  it('击败小妖：写权威战报与回放（replay 可取回一致）、怪物转 defeated、战斗本身不发奖；再次挑战被拒', async () => {
    const h = await openApp();
    const g = await h.guest();
    const refreshed = await refreshMonsters(h, g);
    const target = refreshed.monsters.find((m) => m.typeId === 0)!;
    const before = await readResources(h.app, g.playerId);

    const res = await h.app.inject({
      method: 'POST',
      url: `/api/v1/capital/monsters/${target.id}/battle`,
      headers: g.headers,
      payload: {},
    });
    expect(res.statusCode).toBe(200);
    const body = CapitalMonsterBattleResponseSchema.parse(res.json());
    // ref: combat.types typeId=0（hero_gen_287 Lv1★1 小妖）弱于新建玩家初始阵容（云策/关羽/张飞 Lv1★1）
    expect(body.won).toBe(true);
    expect(body.battleReport.summary.winnerSide).toBe('PLAYER');
    expect(body.monster.status).toBe('defeated');
    expect(body.monster.hp).toBe(0);
    expect(body.monster.clearedAt).toBeNull();
    expect(body.nextRefreshAt).toBe(NEXT_CYCLE_AT);

    // 战斗只击败，不发奖：资源不变、无 reward_ledger 记录
    const afterBattle = await readResources(h.app, g.playerId);
    expect(afterBattle).toEqual(before);
    const ledgerRows = await queryRows(h.app, 'SELECT COUNT(*) AS count FROM reward_ledger WHERE player_id = ?', [
      g.playerId,
    ]);
    expect(Number(ledgerRows[0]?.count)).toBe(0);

    // 战报落库 battle_replays，经既有回放接口取回与战斗响应逐字段一致（3D 回放权威数据源）
    const replayRes = await h.app.inject({
      method: 'GET',
      url: `/api/v1/replays/${body.replayId}`,
      headers: g.headers,
    });
    expect(replayRes.statusCode).toBe(200);
    const replay = ReplayResponseSchema.parse(replayRes.json());
    expect(replay.id).toBe(body.replayId);
    expect(replay.playerId).toBe(g.playerId);
    expect(replay.mode).toBe('PVE');
    expect(replay.won).toBe(true);
    expect(replay.seed).toBe(42); // ctx.nextSeed() 固定种子源
    expect(replay.report).toEqual(body.battleReport);
    expect(replay.rewards).toEqual([]);

    // 正反成双：已击败未清剿的怪物再次战斗被拒绝
    const dup = await h.app.inject({
      method: 'POST',
      url: `/api/v1/capital/monsters/${target.id}/battle`,
      headers: g.headers,
      payload: {},
    });
    expectApiError(dup, 409, 'CONFLICT', 'MONSTER_ALREADY_DEFEATED');

    // 不存在的刷新点 / 非原表刷新点 id
    const missing = await h.app.inject({
      method: 'POST',
      url: '/api/v1/capital/monsters/4/battle',
      headers: g.headers,
      payload: {},
    });
    expect(missing.statusCode).toBe(404);
  });

  it('战斗失败（变异魔王）：won=false、怪物保持 active、不发奖但仍写战报；未击败不可清剿', async () => {
    const h = await openApp();
    const g = await h.guest();
    const refreshed = await refreshMonsters(h, g);
    const target = refreshed.monsters[0]!;
    // fixture：把该刷新点强制置换为变异魔王（building_monster_types id=3，combat.types typeId=3 强敌）
    await execSql(
      h.app,
      "UPDATE player_building_monsters SET type = '3', hp = 110, max_hp = 110 WHERE player_id = ? AND monster_id = ?",
      [g.playerId, target.id],
    );
    const listed = await listMonsters(h, g);
    const strong = listed.monsters.find((m) => m.id === target.id)!;
    expect(strong.typeId).toBe(3);
    expect(strong.typeName).toBe('变异魔王'); // ref: building_monster_types[3].name
    expect(strong.hp).toBe(110); // ref: combat.hpField=mana_max + building_monster_types[3].mana_max=110
    const before = await readResources(h.app, g.playerId);

    const res = await h.app.inject({
      method: 'POST',
      url: `/api/v1/capital/monsters/${target.id}/battle`,
      headers: g.headers,
      payload: {},
    });
    expect(res.statusCode).toBe(200);
    const body = CapitalMonsterBattleResponseSchema.parse(res.json());
    // ref: combat.types typeId=3（hero_gen_7 Lv60★4）强度高于新建玩家初始阵容（云策/关羽/张飞 Lv1★1）
    expect(body.won).toBe(false);
    expect(body.battleReport.summary.winnerSide).toBe('ENEMY');
    expect(body.monster.status).toBe('active');
    expect(body.monster.hp).toBe(110);
    expect(body.monster.clearedAt).toBeNull();

    // 失败不发奖、不改资源
    const afterBattle = await readResources(h.app, g.playerId);
    expect(afterBattle).toEqual(before);
    const ledgerRows = await queryRows(h.app, 'SELECT COUNT(*) AS count FROM reward_ledger WHERE player_id = ?', [
      g.playerId,
    ]);
    expect(Number(ledgerRows[0]?.count)).toBe(0);

    // 失败战报同样落库供回放
    const replayRes = await h.app.inject({
      method: 'GET',
      url: `/api/v1/replays/${body.replayId}`,
      headers: g.headers,
    });
    expect(replayRes.statusCode).toBe(200);
    const replay = ReplayResponseSchema.parse(replayRes.json());
    expect(replay.won).toBe(false);
    expect(replay.report).toEqual(body.battleReport);

    // 正反成双：未击败的怪物不可清剿领奖
    const clearRes = await h.app.inject({
      method: 'POST',
      url: `/api/v1/capital/monsters/${target.id}/clear`,
      headers: g.headers,
      payload: {},
    });
    expectApiError(clearRes, 409, 'CONFLICT', 'MONSTER_NOT_DEFEATED');
    const afterClearAttempt = await readResources(h.app, g.playerId);
    expect(afterClearAttempt).toEqual(before);
  });

  it('清剿奖励精确进账（30 灵气 + 2 铜钱）并写 reward_ledger；同周期重复清剿幂等不双发；已清剿不可再战', async () => {
    const h = await openApp();
    const g = await h.guest();
    const refreshed = await refreshMonsters(h, g);
    const target = refreshed.monsters.find((m) => m.typeId === 0)!;
    const win = await battleMonster(h, g, target.id);
    expect(win.won).toBe(true);
    const before = await readResources(h.app, g.playerId);

    const res = await h.app.inject({
      method: 'POST',
      url: `/api/v1/capital/monsters/${target.id}/clear`,
      headers: g.headers,
      payload: {},
    });
    expect(res.statusCode).toBe(200);
    const cleared = CapitalMonsterClearResponseSchema.parse(res.json());
    expect(cleared.alreadyCleared).toBe(false);
    // ref: building_monster_types[0] 小妖 mana_max=30 / food_max=2 / bonus_ratio=100；rewards.bonusRatioDivisor=100
    expect(cleared.rewards).toHaveLength(2);
    expect(rewardMap(cleared.rewards)).toEqual({ SPIRIT: 30, COPPER: 2 });
    expect(cleared.monster.status).toBe('cleared');
    expect(cleared.monster.clearedAt).toBe(BASE_NOW);
    expect(cleared.nextRefreshAt).toBe(NEXT_CYCLE_AT);

    const after = await readResources(h.app, g.playerId);
    expect(after.spirit - before.spirit).toBe(30); // ref: 同上，SPIRIT 30
    expect(after.copper - before.copper).toBe(2); // ref: 同上，COPPER 2
    const ledger = await queryRows(
      h.app,
      'SELECT source_type, source_id, idempotency_key, rewards_json FROM reward_ledger WHERE player_id = ?',
      [g.playerId],
    );
    expect(ledger).toHaveLength(1);
    expect(ledger[0]?.source_type).toBe('capital_monster');
    expect(ledger[0]?.source_id).toBe(`${target.id}:2026-06-15`);

    // 正反成双：重复清剿幂等返回 alreadyCleared=true、rewards=[]，资源与账本不再变化
    const repeatRes = await h.app.inject({
      method: 'POST',
      url: `/api/v1/capital/monsters/${target.id}/clear`,
      headers: g.headers,
      payload: {},
    });
    expect(repeatRes.statusCode).toBe(200);
    const repeat = CapitalMonsterClearResponseSchema.parse(repeatRes.json());
    expect(repeat.alreadyCleared).toBe(true);
    expect(repeat.rewards).toEqual([]);
    expect(repeat.monster.status).toBe('cleared');
    expect(repeat.monster.clearedAt).toBe(BASE_NOW);
    expect(await readResources(h.app, g.playerId)).toEqual(after);
    const ledgerAfter = await queryRows(
      h.app,
      'SELECT COUNT(*) AS count FROM reward_ledger WHERE player_id = ?',
      [g.playerId],
    );
    expect(Number(ledgerAfter[0]?.count)).toBe(1);

    // PARITY-F02：主城清剿精确累计 id2（击杀主城妖魔 need_clear_times=3），幂等重复清剿不重复计数
    const actRes = await h.app.inject({ method: 'GET', url: '/api/v1/activity', headers: g.headers });
    expect(actRes.statusCode).toBe(200);
    // ref: js-origin device/activity_quest_templates.json id=2 need_clear_times=3 tips='击杀主城妖魔'
    expect(actRes.json().activityQuests.items.find((i: { id: number }) => i.id === 2).progress).toBe(1);

    // 已清剿的怪物不可再次战斗
    const reBattle = await h.app.inject({
      method: 'POST',
      url: `/api/v1/capital/monsters/${target.id}/battle`,
      headers: g.headers,
      payload: {},
    });
    expectApiError(reBattle, 409, 'CONFLICT', 'MONSTER_ALREADY_CLEARED');
  });

  it('清剿魔王/变异魔王接入每日活跃度 id=24：+1 分；小妖与重复清剿不加分', async () => {
    const h = await openApp();
    const g = await h.guest();
    const refreshed = await refreshMonsters(h, g);
    const demon = refreshed.monsters[0]!;
    const weak = refreshed.monsters[1]!;
    // fixture：强制刷新点类型与已击败血量，走真实清剿入口（魔王=变异魔王 type 3；小妖 type 0）
    await execSql(
      h.app,
      "UPDATE player_building_monsters SET type = '3', hp = 0 WHERE player_id = ? AND monster_id = ?",
      [g.playerId, demon.id],
    );
    await execSql(
      h.app,
      "UPDATE player_building_monsters SET type = '0', hp = 0 WHERE player_id = ? AND monster_id = ?",
      [g.playerId, weak.id],
    );
    const readActivity = async () =>
      ActivityResponseSchema.parse(
        (await h.app.inject({ method: 'GET', url: '/api/v1/activity', headers: g.headers })).json(),
      );
    const before = await readActivity();
    const clearedWeak = await clearMonster(h, g, weak.id);
    expect(clearedWeak.alreadyCleared).toBe(false);
    const afterWeak = await readActivity();
    // ref: 原版 activitys.json id=24 击败复仇魔王；小妖 building_monster_types id=0 不触发
    expect(afterWeak.tasks.find((task) => task.id === '24')?.dailyCount ?? 0).toBe(
      before.tasks.find((task) => task.id === '24')?.dailyCount ?? 0,
    );
    expect(afterWeak.score).toBe(before.score);
    const clearedDemon = await clearMonster(h, g, demon.id);
    expect(clearedDemon.alreadyCleared).toBe(false);
    const afterDemon = await readActivity();
    // ref: 原版 activitys.json id=24 击败复仇魔王 cond_param=1；主城魔王/变异魔王清剿结算接入（M2 独立关落地后切回）
    const t24 = afterDemon.tasks.find((task) => task.id === '24')!;
    expect(t24.dailyCount - (before.tasks.find((task) => task.id === '24')?.dailyCount ?? 0)).toBe(1);
    expect(afterDemon.score - afterWeak.score).toBe(1);
    // 重复清剿幂等返回，不重复计活跃度
    const dup = await clearMonster(h, g, demon.id);
    expect(dup.alreadyCleared).toBe(true);
    const afterDup = await readActivity();
    expect(afterDup.tasks.find((task) => task.id === '24')!.dailyCount).toBe(t24.dailyCount);
    expect(afterDup.score).toBe(afterDemon.score);
  });

  it('并发重复清剿同一只已击败怪物：仅一次发奖、一次账本入账（条件更新 + 幂等键双保险）', async () => {
    const h = await openApp();
    const g = await h.guest();
    const refreshed = await refreshMonsters(h, g);
    const target = refreshed.monsters.find((m) => m.typeId === 0)!;
    const win = await battleMonster(h, g, target.id);
    expect(win.won).toBe(true);
    const before = await readResources(h.app, g.playerId);

    const [r1, r2] = await Promise.all([
      h.app.inject({
        method: 'POST',
        url: `/api/v1/capital/monsters/${target.id}/clear`,
        headers: g.headers,
        payload: {},
      }),
      h.app.inject({
        method: 'POST',
        url: `/api/v1/capital/monsters/${target.id}/clear`,
        headers: g.headers,
        payload: {},
      }),
    ]);
    expect(r1.statusCode).toBe(200);
    expect(r2.statusCode).toBe(200);
    const parsed = [
      CapitalMonsterClearResponseSchema.parse(r1.json()),
      CapitalMonsterClearResponseSchema.parse(r2.json()),
    ];
    expect(parsed.filter((item) => !item.alreadyCleared)).toHaveLength(1);
    expect(parsed.filter((item) => item.alreadyCleared)).toHaveLength(1);
    const granted = parsed.find((item) => !item.alreadyCleared)!;
    expect(rewardMap(granted.rewards)).toEqual({ SPIRIT: 30, COPPER: 2 });
    const denied = parsed.find((item) => item.alreadyCleared)!;
    expect(denied.rewards).toEqual([]);

    const after = await readResources(h.app, g.playerId);
    expect(after.spirit - before.spirit).toBe(30);
    expect(after.copper - before.copper).toBe(2);
    const ledger = await queryRows(
      h.app,
      'SELECT COUNT(*) AS count FROM reward_ledger WHERE player_id = ?',
      [g.playerId],
    );
    expect(Number(ledger[0]?.count)).toBe(1);
  });

  it('好友协助（0x4C1）：非好友/自己拒绝；助战胜利奖励给协助者、好友怪物转 defeated、次数落库；已被击杀与清剿归属', async () => {
    const h = await openApp();
    const owner = await h.guest();
    const helper = await h.guest();
    const stranger = await h.guest();
    await refreshMonsters(h, owner);

    // 越权：非好友读取/协助被拒
    const strangerRead = await h.app.inject({
      method: 'GET',
      url: `/api/v1/capital/friends/${owner.playerId}/monsters`,
      headers: stranger.headers,
    });
    expectApiError(strangerRead, 403, 'FORBIDDEN');
    const strangerAssist = await h.app.inject({
      method: 'POST',
      url: `/api/v1/capital/friends/${owner.playerId}/monsters/1/assist`,
      headers: stranger.headers,
      payload: {},
    });
    expectApiError(strangerAssist, 403, 'FORBIDDEN');

    // 自己不能以好友身份助战自己
    const selfRead = await h.app.inject({
      method: 'GET',
      url: `/api/v1/capital/friends/${helper.playerId}/monsters`,
      headers: helper.headers,
    });
    expectApiError(selfRead, 403, 'FORBIDDEN', 'CANNOT_ASSIST_SELF');
    const selfAssist = await h.app.inject({
      method: 'POST',
      url: `/api/v1/capital/friends/${helper.playerId}/monsters/1/assist`,
      headers: helper.headers,
      payload: {},
    });
    expectApiError(selfAssist, 403, 'FORBIDDEN', 'CANNOT_ASSIST_SELF');

    await makeFriends(h, helper, owner);

    const view = await friendMonsters(h, helper, owner.playerId);
    expect(view.friendId).toBe(owner.playerId);
    expect(view.friendName).toBe('新手指挥官');
    expect(view.dateKey).toBe('2026-06-15');
    expect(view.monsters).toHaveLength(5);
    expect(view.dailyLimit).toBe(SEED.friendAssist.dailyLimit); // ref: friendAssist.dailyLimit=5
    expect(view.assistsToday).toBe(0);
    expect(view.remainingAssists).toBe(5);

    // fixture：好友全部刷新点设为小妖（保证助战可胜，用于验证奖励与次数语义）
    await execSql(
      h.app,
      "UPDATE player_building_monsters SET type = '0', hp = 30, max_hp = 30, cleared_at = 0 WHERE player_id = ?",
      [owner.playerId],
    );
    const target = view.monsters[0]!;
    const ownerBefore = await readResources(h.app, owner.playerId);
    const helperBefore = await readResources(h.app, helper.playerId);

    const res = await h.app.inject({
      method: 'POST',
      url: `/api/v1/capital/friends/${owner.playerId}/monsters/${target.id}/assist`,
      headers: helper.headers,
      payload: {},
    });
    expect(res.statusCode).toBe(200);
    const assist = CapitalFriendMonsterAssistResponseSchema.parse(res.json());
    // ref: CSFriendMonsterBattle_0x4C1 语义（iswin + bonuses 发给协助者；协助者成为击杀者）
    expect(assist.friendId).toBe(owner.playerId);
    expect(assist.won).toBe(true);
    expect(assist.battleReport.summary.winnerSide).toBe('PLAYER');
    expect(assist.rewards).toHaveLength(2);
    expect(rewardMap(assist.rewards)).toEqual({ SPIRIT: 30, COPPER: 2 });
    expect(assist.monster.status).toBe('defeated');
    expect(assist.monster.hp).toBe(0);
    expect(assist.monster.clearedAt).toBeNull();
    expect(assist.assistsToday).toBe(1);
    expect(assist.remainingAssists).toBe(4);
    expect(assist.dailyLimit).toBe(5);

    // 奖励只发给协助者（0x4C1 bonuses 归协助参战方），房主资源不变
    const helperAfter = await readResources(h.app, helper.playerId);
    const ownerAfter = await readResources(h.app, owner.playerId);
    expect(helperAfter.spirit - helperBefore.spirit).toBe(30);
    expect(helperAfter.copper - helperBefore.copper).toBe(2);
    expect(ownerAfter).toEqual(ownerBefore);

    // 助战胜利战报也落库供 3D 回放
    const replayRes = await h.app.inject({
      method: 'GET',
      url: `/api/v1/replays/${assist.replayId}`,
      headers: helper.headers,
    });
    expect(replayRes.statusCode).toBe(200);
    const replay = ReplayResponseSchema.parse(replayRes.json());
    expect(replay.playerId).toBe(helper.playerId);
    expect(replay.won).toBe(true);
    expect(replay.report).toEqual(assist.battleReport);
    // 助战奖励记入该场战报（reward_ledger 同时留痕）
    expect(replay.rewards).toEqual(assist.rewards);

    // 次数落库 player_friend_monster_assists(player_id=协助者, friend_id=房主, date_key=UTC 日, assists)
    const assistRows = await queryRows(
      h.app,
      'SELECT player_id, friend_id, date_key, assists FROM player_friend_monster_assists WHERE player_id = ? AND friend_id = ?',
      [helper.playerId, owner.playerId],
    );
    expect(assistRows).toHaveLength(1);
    expect(assistRows[0]?.date_key).toBe('2026-06-15');
    expect(Number(assistRows[0]?.assists)).toBe(1);

    // 已被击杀（defeated）的怪物再次协助：按 0x4C1 result=1「已被击杀」拒绝
    const againRes = await h.app.inject({
      method: 'POST',
      url: `/api/v1/capital/friends/${owner.playerId}/monsters/${target.id}/assist`,
      headers: helper.headers,
      payload: {},
    });
    expectApiError(againRes, 409, 'CONFLICT', 'MONSTER_ALREADY_DEFEATED');
    expect(await readResources(h.app, helper.playerId)).toEqual(helperAfter);

    // 房主清剿被协助击杀的怪物：房主领奖并从当日名册清剿（归属清晰：协助者拿协助奖励，房主拿清剿奖励）
    const clear = await clearMonster(h, owner, target.id);
    expect(clear.alreadyCleared).toBe(false);
    expect(rewardMap(clear.rewards)).toEqual({ SPIRIT: 30, COPPER: 2 });
    const ownerAfterClear = await readResources(h.app, owner.playerId);
    expect(ownerAfterClear.spirit - ownerBefore.spirit).toBe(30);
    expect(ownerAfterClear.copper - ownerBefore.copper).toBe(2);
  });

  it('好友协助每日奖励上限 5 次：第 6 次仍可协助击杀但不再发奖（原版 20186）；跨日额度重置', async () => {
    const h = await openApp();
    const owner = await h.guest();
    const helper = await h.guest();
    await refreshMonsters(h, owner);
    await makeFriends(h, helper, owner);
    await execSql(
      h.app,
      "UPDATE player_building_monsters SET type = '0', hp = 30, max_hp = 30, cleared_at = 0 WHERE player_id = ?",
      [owner.playerId],
    );

    const list = await friendMonsters(h, helper, owner.playerId);
    expect(list.monsters).toHaveLength(5);
    const helperBefore = await readResources(h.app, helper.playerId);
    for (const monster of list.monsters) {
      // ref: wave7-cooldowns.json hooks.monster_help.cdTierIndex=5 → battleCds 第 6 档 60 秒（阶段7连接件）
      if (monster !== list.monsters[0]) h.advance(60_000);
      const assist = await assistMonster(h, helper, owner.playerId, monster.id);
      expect(assist.won).toBe(true);
      expect(rewardMap(assist.rewards)).toEqual({ SPIRIT: 30, COPPER: 2 });
      expect(assist.monster.status).toBe('defeated');
    }
    const afterFive = await friendMonsters(h, helper, owner.playerId);
    // ref: friendAssist.dailyLimit=5（原版 20186：协助击杀已达5次）
    expect(afterFive.assistsToday).toBe(5);
    expect(afterFive.remainingAssists).toBe(0);
    const helperAfterFive = await readResources(h.app, helper.playerId);
    expect(helperAfterFive.spirit - helperBefore.spirit).toBe(5 * 30);
    expect(helperAfterFive.copper - helperBefore.copper).toBe(5 * 2);

    // 第 6 次：fixture 复活一只怪，仍可协助击杀，但 rewardBlocked=true、不发奖励（原版 texts 20186）
    const revivedId = list.monsters[0]!.id;
    await execSql(
      h.app,
      'UPDATE player_building_monsters SET hp = 30, cleared_at = 0 WHERE player_id = ? AND monster_id = ?',
      [owner.playerId, revivedId],
    );
    // 越过阶段7协助降妖冷却（60 秒），确保第 6 次仅验证每日上限语义
    h.advance(60_000);
    const sixthRes = await h.app.inject({
      method: 'POST',
      url: `/api/v1/capital/friends/${owner.playerId}/monsters/${revivedId}/assist`,
      headers: helper.headers,
      payload: {},
    });
    expect(sixthRes.statusCode).toBe(200);
    const sixth = CapitalFriendMonsterAssistResponseSchema.parse(sixthRes.json());
    expect(sixth.won).toBe(true);
    expect(sixth.rewardBlocked).toBe(true);
    expect(sixth.rewards).toEqual([]);
    expect(sixth.message).toBe('协助击杀已达5次，不再获得奖励');
    expect(sixth.monster.status).toBe('defeated');
    expect(sixth.monster.hp).toBe(0);
    expect(sixth.assistsToday).toBe(6);
    expect(sixth.remainingAssists).toBe(0);
    const rowsAfterSixth = await queryRows(
      h.app,
      'SELECT hp, cleared_at FROM player_building_monsters WHERE player_id = ? AND monster_id = ?',
      [owner.playerId, revivedId],
    );
    expect(Number(rowsAfterSixth[0]?.hp)).toBe(0);
    expect(Number(rowsAfterSixth[0]?.cleared_at)).toBe(0);
    expect(await readResources(h.app, helper.playerId)).toEqual(helperAfterFive);
    const assistRowAfterSixth = await queryRows(
      h.app,
      'SELECT assists FROM player_friend_monster_assists WHERE player_id = ? AND friend_id = ? AND date_key = ?',
      [helper.playerId, owner.playerId, '2026-06-15'],
    );
    expect(Number(assistRowAfterSixth[0]?.assists)).toBe(6);

    // 跨日：额度按 date_key 重置，可再次协助好友当日新刷新的怪物
    h.advance(DAY_MS);
    const ownerDay2 = await refreshMonsters(h, owner);
    expect(ownerDay2.dateKey).toBe('2026-06-16');
    const viewDay2 = await friendMonsters(h, helper, owner.playerId);
    expect(viewDay2.dateKey).toBe('2026-06-16');
    expect(viewDay2.assistsToday).toBe(0);
    expect(viewDay2.remainingAssists).toBe(5);
    const weakDay2 = viewDay2.monsters.find((m) => m.typeId === 0)!;
    const day2Assist = await assistMonster(h, helper, owner.playerId, weakDay2.id);
    expect(day2Assist.won).toBe(true);
    expect(day2Assist.assistsToday).toBe(1);
    expect(day2Assist.remainingAssists).toBe(4);
  });

  it('阶段7接缝 01 冷却 × 6C 协助降妖：首次成功启动 60s 冷却，冷却内二次被拒且零副作用，冷却结束恢复', async () => {
    // ref: wave7-cooldowns.json hooks.monster_help { mode: EXTERNAL_TRIGGER, cdTierIndex: 5 } → battleCds 第 6 档 cd_time=60
    // ref: PHASE-7-TASK-LIST.md T7-A1 §6「6C 已在分支时补接缝」：两次紧邻协助第一次成功启动冷却、第二次被 01 冷却拦截、推进超过冷却后第三次成功
    const h = await openApp();
    const owner = await h.guest();
    const helper = await h.guest();
    await refreshMonsters(h, owner);
    await makeFriends(h, helper, owner);
    await execSql(
      h.app,
      "UPDATE player_building_monsters SET type = '0', hp = 30, max_hp = 30, cleared_at = 0 WHERE player_id = ?",
      [owner.playerId],
    );
    const list = await friendMonsters(h, helper, owner.playerId);
    expect(list.monsters).toHaveLength(5);
    const first = list.monsters[0]!;
    const second = list.monsters[1]!;

    const ok1 = await assistMonster(h, helper, owner.playerId, first.id);
    expect(ok1.won).toBe(true);
    expect(ok1.rewards).toHaveLength(2);
    expect(ok1.assistsToday).toBe(1);
    const helperBefore = await readResources(h.app, helper.playerId);

    // 紧邻第二次协助：被 01 冷却拦截（409 CONFLICT / details.reason COOLDOWN_ACTIVE）
    const blocked = await h.app.inject({
      method: 'POST',
      url: `/api/v1/capital/friends/${owner.playerId}/monsters/${second.id}/assist`,
      headers: helper.headers,
      payload: {},
    });
    expect(blocked.statusCode).toBe(409);
    const blockedBody = JSON.parse(blocked.body) as {
      code?: string;
      details?: { reason?: string; cooldownId?: number; remainingSec?: number };
    };
    expect(blockedBody.code).toBe('CONFLICT');
    expect(blockedBody.details).toMatchObject({ reason: 'COOLDOWN_ACTIVE', cooldownId: 4, remainingSec: 60 });
    // 被拒请求零副作用：资源不变、目标怪仍存活、协助次数不 +1
    expect(await readResources(h.app, helper.playerId)).toEqual(helperBefore);
    const targetRows = await queryRows(
      h.app,
      'SELECT hp, cleared_at FROM player_building_monsters WHERE player_id = ? AND monster_id = ?',
      [owner.playerId, second.id],
    );
    expect(Number(targetRows[0]?.hp)).toBe(30);
    expect(Number(targetRows[0]?.cleared_at)).toBe(0);
    const assistsRows = await queryRows(
      h.app,
      'SELECT assists FROM player_friend_monster_assists WHERE player_id = ? AND friend_id = ? AND date_key = ?',
      [helper.playerId, owner.playerId, '2026-06-15'],
    );
    expect(Number(assistsRows[0]?.assists)).toBe(1);

    // 59 秒仍在冷却
    h.advance(59_000);
    const stillBlocked = await h.app.inject({
      method: 'POST',
      url: `/api/v1/capital/friends/${owner.playerId}/monsters/${second.id}/assist`,
      headers: helper.headers,
      payload: {},
    });
    expect(stillBlocked.statusCode).toBe(409);
    expect((JSON.parse(stillBlocked.body) as { details?: { reason?: string; remainingSec?: number } }).details).toMatchObject({
      reason: 'COOLDOWN_ACTIVE',
      remainingSec: 1,
    });

    // 冷却结束（满 60 秒）后第三次协助成功
    h.advance(1_000);
    const ok3 = await assistMonster(h, helper, owner.playerId, second.id);
    expect(ok3.won).toBe(true);
    expect(ok3.rewards).toHaveLength(2);
    expect(ok3.assistsToday).toBe(2);
    expect(ok3.monster.status).toBe('defeated');
  });
});
