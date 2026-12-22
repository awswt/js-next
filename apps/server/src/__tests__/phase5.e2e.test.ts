/**
 * Phase 5 端到端集成测试（真实 Fastify + 临时 SQLite）：
 * 覆盖养成（聚贤馆/升级升星/图鉴/装备/背包/护符/灵兽/星灵/科技）、神将榜、福利、聊天、
 * 秘宝迷宫、押镖劫镖，以及 WebSocket 实时单人/好友房 PvP。
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';

/** 最小 WebSocket 客户端类型（Node 22 内置全局 WebSocket，避免额外依赖）。 */
interface WsMessageEventLike {
  data: unknown;
}
interface WsCloseEventLike {
  code: number;
  reason: string;
}
interface WsLike {
  readyState: number;
  send(data: string): void;
  close(): void;
  addEventListener(type: 'open', listener: () => void): void;
  addEventListener(type: 'message', listener: (ev: WsMessageEventLike) => void): void;
  addEventListener(type: 'close', listener: (ev: WsCloseEventLike) => void): void;
  addEventListener(type: 'error', listener: (ev: unknown) => void): void;
}
interface WsCtor {
  new (url: string): WsLike;
  readonly OPEN: number;
}
const WebSocket = (globalThis as unknown as { WebSocket: WsCtor }).WebSocket;
import {
  AchievementClaimResponseSchema,
  AmuletEquipResponseSchema,
  AmuletsResponseSchema,
  ArenaChallengeResponseSchema,
  ArenaClaimResponseSchema,
  ArenaDefenseResponseSchema,
  ArenaRankingResponseSchema,
  AuthResponseSchema,
  AutoEquipResponseSchema,
  CatalogResponseSchema,
  ChatHistoryResponseSchema,
  CodexResponseSchema,
  EnhanceResponseSchema,
  EquipResponseSchema,
  EquipmentListResponseSchema,
  FairiesResponseSchema,
  FairyDeployResponseSchema,
  HeroAscendResponseSchema,
  HeroLevelUpResponseSchema,
  InventoryViewResponseSchema,
  MazeMoveResponseSchema,
  MazeStateResponseSchema,
  PvpRoomViewSchema,
  RecruitResponseSchema,
  ReforgeResponseSchema,
  SellResponseSchema,
  StarSpiritActivateResponseSchema,
  TechResearchResponseSchema,
  WelfareResponseSchema,
  YabiaoClaimResponseSchema,
  YabiaoRaidResponseSchema,
  YabiaoStartResponseSchema,
  YabiaoViewResponseSchema,
  WsServerMessageSchema,
  type PvpRoomView,
  type WsServerMessage,
} from '@js/shared';
import { buildApp } from '../app.js';
import { createRepositories } from '../db/repositories.js';

const TEST_JWT_SECRET = 'phase5-e2e-test-secret-0123456789abcdef';
let app: FastifyInstance;
let tempDir: string;

interface Guest {
  token: string;
  playerId: string;
  userId: string;
  headers: Record<string, string>;
}

async function createGuest(level = 20): Promise<Guest> {
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
  expect(res.statusCode).toBe(201);
  const auth = AuthResponseSchema.parse(JSON.parse(res.body) as unknown);
  if (level > 1) {
    await app.context.db.client.execute({
      sql: 'UPDATE players SET level = ? WHERE id = ?',
      args: [level, auth.playerId],
    });
  }
  return { token: auth.token, playerId: auth.playerId, userId: auth.user.id, headers: { authorization: `Bearer ${auth.token}` } };
}

async function topUp(playerId: string, copper = 500_000, gold = 50_000, spirit = 50_000): Promise<void> {
  await app.context.db.client.execute({
    sql: 'UPDATE players SET copper = ?, gold = ?, spirit = ?, stamina = 500, max_stamina = 500 WHERE id = ?',
    args: [copper, gold, spirit, playerId],
  });
}

function parse<T>(schema: { parse: (v: unknown) => T }, res: { statusCode: number; body: string }, expected = 200): T {
  if (res.statusCode !== expected) {
    throw new Error(`期望 HTTP ${expected}，实际 ${res.statusCode}：${res.body}`);
  }
  return schema.parse(JSON.parse(res.body) as unknown);
}

beforeAll(async () => {
  tempDir = await mkdtemp(path.join(tmpdir(), 'js-phase5-e2e-'));
  app = await buildApp({
    logger: false,
    databaseUrl: `file:${path.join(tempDir, 'phase5.db')}`,
    jwtSecret: TEST_JWT_SECRET,
    seedGenerator: () => 12345,
    heartbeatIntervalMs: 40,
  });
}, 30_000);

afterAll(async () => {
  try {
    await app.close();
  } catch {
    // ignore
  }
  await new Promise((r) => setTimeout(r, 150));
  await rm(tempDir, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
}, 30_000);

describe('Phase 5 静态目录与鉴权边界', () => {
  it('GET /catalog 公开可读且包含配置驱动的武将/物品/星灵/科技', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/catalog' });
    const catalog = parse(CatalogResponseSchema, res);
    expect(catalog.heroes.length).toBeGreaterThan(5);
    expect(catalog.items.length).toBeGreaterThan(5);
    expect(catalog.starSpirits.length).toBeGreaterThan(0);
    expect(catalog.techTree.length).toBeGreaterThan(0);
    const pools = (catalog.gameConfig as { recruit: { pools: { id: string }[] } }).recruit.pools;
    expect(pools.map((p) => p.id)).toEqual(['pool_normal', 'pool_gold']);
  });

  it('未登录访问养成接口一律 401', async () => {
    for (const [method, url] of [
      ['POST', '/api/v1/recruit'],
      ['GET', '/api/v1/inventory'],
      ['GET', '/api/v1/arena/ranking'],
      ['GET', '/api/v1/welfare'],
      ['GET', '/api/v1/maze'],
      ['GET', '/api/v1/yabiao'],
    ] as const) {
      const res = await app.inject({ method, url, payload: method === 'POST' ? {} : undefined });
      expect(res.statusCode, `${method} ${url}`).toBe(401);
    }
  });
});

describe('Phase 5 养成闭环（聚贤馆 → 升级升星 → 图鉴 → 装备 → 背包 → 护符/灵兽/星灵/科技）', () => {
  it('聚贤馆十连、升级、升星与将谱图鉴', async () => {
    const g = await createGuest();
    await topUp(g.playerId);
    const before = parse(
      { parse: (v: unknown) => v as { player: { gold: number; copper: number } } },
      await app.inject({ method: 'GET', url: '/api/v1/player/state', headers: g.headers }),
    );

    const recruitRes = await app.inject({ method: 'POST', url: '/api/v1/recruit', headers: g.headers, payload: { poolId: 'pool_gold', count: 10 } });
    const recruit = parse(RecruitResponseSchema, recruitRes);
    expect(recruit.results).toHaveLength(10);
    expect(recruit.results.some((r) => ['GOLD', 'RED', 'GOD'].includes(r.quality))).toBe(true);
    expect(recruit.cost).toEqual([{ type: 'GOLD', amount: 880 }]);
    expect(recruit.playerState.player.gold).toBe(before.player.gold - 880);
    const fresh = recruit.results.find((r) => r.isNew && r.heroId);
    expect(fresh, '十连应至少获得一名新武将').toBeDefined();

    // 重复武将转化为碎片
    const dup = recruit.results.find((r) => !r.isNew);
    if (dup) expect(dup.fragments).toBeGreaterThan(0);

    const heroId = fresh!.heroId!;
    const lvlRes = await app.inject({ method: 'POST', url: `/api/v1/heroes/${heroId}/level-up`, headers: g.headers, payload: { steps: 3 } });
    const lvl = parse(HeroLevelUpResponseSchema, lvlRes);
    expect(lvl.levelsGained).toBe(3);
    expect(lvl.hero.level).toBeGreaterThanOrEqual(4);
    expect(lvl.playerState.player.copper).toBeLessThan(recruit.playerState.player.copper);

    // 直接补足碎片后升星
    await app.context.db.withTransaction(async (tx) => {
      await createRepositories(tx).p5.fragments.add(g.playerId, fresh!.templateId, 20, app.context.now());
    });
    const ascRes = await app.inject({ method: 'POST', url: `/api/v1/heroes/${heroId}/ascend`, headers: g.headers, payload: {} });
    const asc = parse(HeroAscendResponseSchema, ascRes);
    expect(asc.toStar).toBe(asc.fromStar + 1);

    // 碎片不足再次升星 → 400/409 业务错误，且不升级
    const ascAgain = await app.inject({ method: 'POST', url: `/api/v1/heroes/${heroId}/ascend`, headers: g.headers, payload: {} });
    expect(ascAgain.statusCode).toBeGreaterThanOrEqual(400);
    expect(ascAgain.statusCode).toBeLessThan(500);

    const codexRes = await app.inject({ method: 'GET', url: '/api/v1/codex', headers: g.headers });
    const codex = parse(CodexResponseSchema, codexRes);
    expect(codex.totalCount).toBeGreaterThanOrEqual(6);
    expect(codex.ownedCount).toBeGreaterThanOrEqual(2);
    expect(codex.entries.length).toBe(codex.totalCount);
    expect(codex.entries.filter((e) => e.owned)).toHaveLength(codex.ownedCount);
    const freshEntry = codex.entries.find((e) => e.templateId === fresh!.templateId);
    expect(freshEntry).toMatchObject({ owned: true, star: asc.toStar });
  });

  it('装备穿戴/强化/洗练/一键装备/背包整理/出售 与 护符/灵兽/星灵/科技', async () => {
    const g = await createGuest();
    await topUp(g.playerId);
    const codex0 = parse(CodexResponseSchema, await app.inject({ method: 'GET', url: '/api/v1/codex', headers: g.headers }));
    const ownedHero = codex0.entries.find((e) => e.owned);
    expect(ownedHero).toBeDefined();
    // 找出己方武将实例 id
    const state = JSON.parse((await app.inject({ method: 'GET', url: '/api/v1/player/state', headers: g.headers })).body) as { heroes: { id: string; templateId: string }[] };
    const hero = state.heroes.find((h) => h.templateId === ownedHero!.templateId);
    expect(hero).toBeDefined();

    const list0 = parse(EquipmentListResponseSchema, await app.inject({ method: 'GET', url: '/api/v1/equipment', headers: g.headers }));
    expect(list0.instances.length).toBeGreaterThanOrEqual(4);
    const weapon = list0.instances.find((i) => i.slot === 'WEAPON');
    expect(weapon).toBeDefined();

    const equipRes = await app.inject({ method: 'POST', url: '/api/v1/equipment/equip', headers: g.headers, payload: { heroId: hero!.id, equipmentId: weapon!.id } });
    const equip = parse(EquipResponseSchema, equipRes);
    expect(equip.instances.find((i) => i.id === weapon!.id)?.equippedHeroId).toBe(hero!.id);
    expect(equip.hero.id).toBe(hero!.id);

    const enhanceRes = await app.inject({ method: 'POST', url: '/api/v1/equipment/enhance', headers: g.headers, payload: { equipmentId: weapon!.id } });
    const enhance = parse(EnhanceResponseSchema, enhanceRes);
    expect(enhance.instance.enhanceLevel).toBeGreaterThanOrEqual(1);

    const reforgeRes = await app.inject({ method: 'POST', url: '/api/v1/equipment/reforge', headers: g.headers, payload: { equipmentId: weapon!.id } });
    const reforge = parse(ReforgeResponseSchema, reforgeRes);
    expect(reforge.after.length).toBeGreaterThan(0);
    expect(reforge.instance.extraStats).toEqual(reforge.after);

    const autoRes = await app.inject({ method: 'POST', url: '/api/v1/equipment/auto-equip', headers: g.headers, payload: {} });
    const auto = parse(AutoEquipResponseSchema, autoRes);
    expect(auto.instances.some((i) => i.equippedHeroId !== null)).toBe(true);

    const invRes = await app.inject({ method: 'POST', url: '/api/v1/inventory/sort', headers: g.headers, payload: { by: 'QUALITY' } });
    const inv = parse(InventoryViewResponseSchema, invRes);
    expect(inv.orderKey.length).toBeGreaterThan(0);
    const invQ = parse(InventoryViewResponseSchema, await app.inject({ method: 'GET', url: '/api/v1/inventory?by=CATEGORY', headers: g.headers }));
    expect(invQ.orderKey).toBe('CATEGORY');

    // 出售一件未穿戴的装备
    const sellable = inv.equipment.find((i) => i.equippedHeroId === null);
    if (sellable) {
      const copperBefore = (JSON.parse((await app.inject({ method: 'GET', url: '/api/v1/player/state', headers: g.headers })).body) as { player: { copper: number } }).player.copper;
      const sellRes = await app.inject({ method: 'POST', url: '/api/v1/inventory/sell', headers: g.headers, payload: { kind: 'EQUIPMENT', targetId: sellable.id } });
      const sell = parse(SellResponseSchema, sellRes);
      expect(sell.copperGained).toBeGreaterThanOrEqual(0);
      expect(sell.playerState.player.copper).toBe(copperBefore + sell.copperGained);
      expect(sell.equipment.some((i) => i.id === sellable.id)).toBe(false);
    }

    // 护符
    const amulets = parse(AmuletsResponseSchema, await app.inject({ method: 'GET', url: '/api/v1/amulets', headers: g.headers }));
    expect(amulets.owned.length).toBeGreaterThanOrEqual(1);
    const amuRes = await app.inject({ method: 'POST', url: '/api/v1/amulets/equip', headers: g.headers, payload: { heroId: hero!.id, amuletInstanceId: amulets.owned[0]!.id } });
    const amu = parse(AmuletEquipResponseSchema, amuRes);
    expect(amu.owned.find((a) => a.id === amulets.owned[0]!.id)?.equippedHeroId).toBe(hero!.id);

    // 灵兽
    const fairies = parse(FairiesResponseSchema, await app.inject({ method: 'GET', url: '/api/v1/fairies', headers: g.headers }));
    expect(fairies.unlockedIds.length).toBeGreaterThanOrEqual(1);
    const fairyId = fairies.unlockedIds[0]!;
    const deployRes = await app.inject({ method: 'POST', url: '/api/v1/fairies/deploy', headers: g.headers, payload: { fairyId } });
    const deployed = parse(FairyDeployResponseSchema, deployRes);
    expect(deployed.fairyId).toBe(fairyId);
    expect(deployed.aura.length).toBeGreaterThan(0);

    // 星灵（配置驱动取首个无前置节点）
    const catalog = parse(CatalogResponseSchema, await app.inject({ method: 'GET', url: '/api/v1/catalog' }));
    const starRows = catalog.starSpirits as unknown as { id: string; prerequisiteId: string | null }[];
    const rootStar = starRows.find((s) => !s.prerequisiteId) ?? starRows[0]!;
    const starRes = await app.inject({ method: 'POST', url: '/api/v1/star-spirits/activate', headers: g.headers, payload: { nodeId: rootStar.id } });
    const star = parse(StarSpiritActivateResponseSchema, starRes);
    expect(star.level).toBe(1);

    // 科技（前置为空且主殿等级足够的首个科技）
    const techRows = catalog.techTree as unknown as { id: string; prerequisiteId: string | null; levels: { requiredMainHallLevel: number }[] }[];
    const rootTech = techRows.find((t) => !t.prerequisiteId && t.levels[0]!.requiredMainHallLevel <= 1) ?? techRows.find((t) => !t.prerequisiteId) ?? techRows[0]!;
    const techRes = await app.inject({ method: 'POST', url: `/api/v1/tech/${rootTech.id}/research`, headers: g.headers, payload: {} });
    const tech = parse(TechResearchResponseSchema, techRes);
    expect(tech.level).toBe(1);
    expect(tech.maxLevel).toBeGreaterThanOrEqual(1);
  });
});

describe('Phase 5 神将榜 / 福利 / 聊天历史 / 秘宝迷宫 / 押镖', () => {
  it('神将榜：排行、真实玩家防守阵容、挑战换位、每日奖励与历史', async () => {
    const a = await createGuest();
    const b = await createGuest();
    await topUp(a.playerId);
    await topUp(b.playerId);

    // 先让 b 入榜（排名 6），随后 a 入榜（排名 7）：b 排名高于 a 且差距 1 在挑战范围内
    const rankB0 = parse(ArenaRankingResponseSchema, await app.inject({ method: 'GET', url: '/api/v1/arena/ranking', headers: b.headers }));
    expect(rankB0.myRank).toBeGreaterThan(5);
    const rankA = parse(ArenaRankingResponseSchema, await app.inject({ method: 'GET', url: '/api/v1/arena/ranking', headers: a.headers }));
    expect(rankA.myRank).toBeGreaterThan(5);
    expect(rankA.entries.some((e) => e.kind === 'NPC' && e.id === 'npc_arena_1' && e.rank === 1)).toBe(true);
    expect(rankA.targets.length).toBeGreaterThan(0);
    expect(rankA.currentTier.rewards.length).toBeGreaterThan(0);
    expect(rankA.targets.some((t) => t.kind === 'PLAYER' && t.id === b.playerId)).toBe(true);

    // b 设置防守阵容：从自身武将取一名
    const bState = JSON.parse((await app.inject({ method: 'GET', url: '/api/v1/player/state', headers: b.headers })).body) as { heroes: { id: string }[] };
    const defenderHero = bState.heroes[0]!;
    const defenseRes = await app.inject({ method: 'PUT', url: '/api/v1/arena/defense', headers: b.headers, payload: { formation: [{ slot: 0, heroId: defenderHero.id }] } });
    const defense = parse(ArenaDefenseResponseSchema, defenseRes);
    expect(defense.defenseFormation).toEqual([{ slot: 0, heroId: defenderHero.id }]);
    // 非法阵容（未拥有武将）→ 4xx
    const badDefense = await app.inject({ method: 'PUT', url: '/api/v1/arena/defense', headers: b.headers, payload: { formation: [{ slot: 0, heroId: 'not-a-hero' }] } });
    expect(badDefense.statusCode).toBeGreaterThanOrEqual(400);

    // a 挑战 b（真实玩家防守阵容）
    const challengeRes = await app.inject({
      method: 'POST',
      url: '/api/v1/arena/challenge',
      headers: a.headers,
      payload: { defenderKind: 'PLAYER', defenderId: b.playerId },
    });
    const challenge = parse(ArenaChallengeResponseSchema, challengeRes);
    expect(challenge.opponent.id).toBe(b.playerId);
    expect(challenge.opponent.kind).toBe('PLAYER');
    expect(challenge.battleReport.summary.winnerSide === 'PLAYER' || challenge.battleReport.summary.winnerSide === 'ENEMY').toBe(true);
    if (challenge.won) expect(challenge.rankAfter).toBe(challenge.rankBefore - 1);
    else expect(challenge.rankAfter).toBe(challenge.rankBefore);

    // 挑战 NPC 第一名合法但通常打不过 → 至少返回合法结构
    const npcRes = await app.inject({ method: 'POST', url: '/api/v1/arena/challenge', headers: a.headers, payload: { defenderKind: 'NPC', defenderId: 'npc_arena_1' } });
    expect([200, 400, 409]).toContain(npcRes.statusCode);

    const claimRes = await app.inject({ method: 'POST', url: '/api/v1/arena/claim', headers: a.headers, payload: {} });
    const claim = parse(ArenaClaimResponseSchema, claimRes);
    expect(claim.rewards.length).toBeGreaterThan(0);
    // 重复领取冲突
    const claimAgain = await app.inject({ method: 'POST', url: '/api/v1/arena/claim', headers: a.headers, payload: {} });
    expect(claimAgain.statusCode).toBe(409);

    const historyRes = await app.inject({ method: 'GET', url: '/api/v1/arena/history', headers: a.headers });
    const history = JSON.parse(historyRes.body) as { replays: { opponentId: string; opponentKind: string }[] };
    expect(history.replays.length).toBeGreaterThanOrEqual(1);
    expect(history.replays.some((r) => r.opponentId === b.playerId && r.opponentKind === 'PLAYER')).toBe(true);
  });

  it('福利：成就列表与领取（达到条件可领，重复领取冲突）', async () => {
    const g = await createGuest();
    const welfare = parse(WelfareResponseSchema, await app.inject({ method: 'GET', url: '/api/v1/welfare', headers: g.headers }));
    expect(welfare.achievements.length).toBeGreaterThanOrEqual(5);
    expect(welfare.achievements.every((a) => a.claimed === false)).toBe(true);
    const notReady = welfare.achievements.find((a) => !a.claimable);
    if (notReady) {
      const badRes = await app.inject({ method: 'POST', url: '/api/v1/welfare/claim', headers: g.headers, payload: { achievementId: notReady.id } });
      expect(badRes.statusCode).toBeGreaterThanOrEqual(400);
    }
    // 将玩家等级调到 12 级以满足 ach_level_10 且解锁仙缘礼册（WP5a social Lv.12）
    await app.context.db.client.execute({ sql: 'UPDATE players SET level = 12 WHERE id = ?', args: [g.playerId] });
    const welfare2 = parse(WelfareResponseSchema, await app.inject({ method: 'GET', url: '/api/v1/welfare', headers: g.headers }));
    const ready = welfare2.achievements.find((a) => a.id === 'ach_level_10');
    expect(ready?.claimable).toBe(true);
    const claimRes = await app.inject({ method: 'POST', url: '/api/v1/welfare/claim', headers: g.headers, payload: { achievementId: 'ach_level_10' } });
    const claim = parse(AchievementClaimResponseSchema, claimRes);
    expect(claim.achievement.claimed).toBe(true);
    expect(claim.rewards.length).toBeGreaterThan(0);
    const again = await app.inject({ method: 'POST', url: '/api/v1/welfare/claim', headers: g.headers, payload: { achievementId: 'ach_level_10' } });
    expect(again.statusCode).toBe(409);
  });

  it('秘宝迷宫：进入、移动、当日状态持久化', async () => {
    const g = await createGuest();
    await topUp(g.playerId);
    const maze = parse(MazeStateResponseSchema, await app.inject({ method: 'GET', url: '/api/v1/maze', headers: g.headers }));
    const { width, height } = maze.state;
    expect(maze.state.cells).toHaveLength(width * height);
    expect(maze.state.status).toBe('ACTIVE');
    expect(maze.state.stepsLeft).toBeGreaterThan(0);
    // 找相邻可走格（未越界）
    const dirs: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    const target = dirs
      .map(([dx, dy]) => ({ x: maze.state.x + dx, y: maze.state.y + dy }))
      .find((p) => p.x >= 0 && p.x < width && p.y >= 0 && p.y < height);
    expect(target).toBeDefined();
    const moveRes = await app.inject({ method: 'POST', url: '/api/v1/maze/move', headers: g.headers, payload: target! });
    const moved = parse(MazeMoveResponseSchema, moveRes);
    expect(moved.state.x).toBe(target!.x);
    expect(moved.state.y).toBe(target!.y);
    expect(moved.state.stepsLeft).toBe(maze.state.stepsLeft - 1);
    // 越界格 → 400
    const bad = await app.inject({ method: 'POST', url: '/api/v1/maze/move', headers: g.headers, payload: { x: 99, y: 99 } });
    expect(bad.statusCode).toBeGreaterThanOrEqual(400);
    // 再次读取状态一致
    const again = parse(MazeStateResponseSchema, await app.inject({ method: 'GET', url: '/api/v1/maze', headers: g.headers }));
    expect(again.state.x).toBe(target!.x);
    expect(again.state.stepsLeft).toBe(maze.state.stepsLeft - 1);
  });

  it('押镖劫镖：开始押镖、队列可见、劫镖结算与到达领取', async () => {
    const a = await createGuest();
    const b = await createGuest();
    await topUp(a.playerId);
    await topUp(b.playerId);
    const view0 = parse(YabiaoViewResponseSchema, await app.inject({ method: 'GET', url: '/api/v1/yabiao', headers: a.headers }));
    expect(view0.state.status).toBe('IDLE');
    expect(view0.dailyStartLimit).toBe(3);

    const startRes = await app.inject({ method: 'POST', url: '/api/v1/yabiao/start', headers: a.headers, payload: { qualityId: 'yabiao_common' } });
    const started = parse(YabiaoStartResponseSchema, startRes);
    expect(started.state.status).toBe('ESCORTING');
    expect(started.state.rewardCopper).toBe(6000);

    const viewB = parse(YabiaoViewResponseSchema, await app.inject({ method: 'GET', url: '/api/v1/yabiao', headers: b.headers }));
    expect(viewB.queue.some((q) => q.playerId === a.playerId && q.qualityId === 'yabiao_common')).toBe(true);

    // 自己劫自己 → 400
    const selfRaid = await app.inject({ method: 'POST', url: '/api/v1/yabiao/raid', headers: a.headers, payload: { targetPlayerId: a.playerId } });
    expect(selfRaid.statusCode).toBeGreaterThanOrEqual(400);

    const raidRes = await app.inject({ method: 'POST', url: '/api/v1/yabiao/raid', headers: b.headers, payload: { targetPlayerId: a.playerId } });
    const raid = parse(YabiaoRaidResponseSchema, raidRes);
    expect(raid.targetPlayerId).toBe(a.playerId);
    expect(raid.battleReport).toBeTruthy();
    expect(raid.rewards.length).toBeGreaterThanOrEqual(0);
    if (raid.won) expect(raid.lootCopper).toBe(Math.floor(6000 * 0.25));

    // 未到时间领取 → 4xx
    const early = await app.inject({ method: 'POST', url: '/api/v1/yabiao/claim', headers: a.headers, payload: {} });
    expect(early.statusCode).toBeGreaterThanOrEqual(400);

    // 用未来时间应用（新 app 注入 now）验证到期领取：直接改 startedAt/endsAt 为过去
    await app.context.db.client.execute({ sql: "UPDATE player_yabiao SET ends_at = ? WHERE player_id = ?", args: [Date.now() - 1000, a.playerId] });
    const claimRes = await app.inject({ method: 'POST', url: '/api/v1/yabiao/claim', headers: a.headers, payload: {} });
    const claimed = parse(YabiaoClaimResponseSchema, claimRes);
    expect(claimed.state.status).toBe('IDLE');
    expect(claimed.rewards.some((r) => r.type === 'COPPER' && r.amount > 0)).toBe(true);
  });
});

/* ------------------------------ WebSocket 实时 ------------------------------ */

class WsClient {
  socket: WsLike;
  messages: WsServerMessage[] = [];
  waiters: { pred: (m: WsServerMessage) => boolean; resolve: (m: WsServerMessage) => void }[] = [];
  closeInfo: { code: number; reason: string } | null = null;
  constructor(url: string) {
    this.socket = new WebSocket(url);
    this.socket.addEventListener('message', (ev: WsMessageEventLike) => {
      const raw = ev.data;
      const text = typeof raw === 'string' ? raw : raw instanceof ArrayBuffer ? Buffer.from(raw).toString('utf8') : String(raw);
      // 忽略原生 ping 以外的所有帧，只解析 JSON
      let parsed: WsServerMessage;
      try {
        parsed = WsServerMessageSchema.parse(JSON.parse(text) as unknown);
      } catch {
        return;
      }
      this.messages.push(parsed);
      for (const w of [...this.waiters]) {
        if (w.pred(parsed)) {
          this.waiters = this.waiters.filter((x) => x !== w);
          w.resolve(parsed);
        }
      }
    });
    this.socket.addEventListener('close', (ev: WsCloseEventLike) => {
      this.closeInfo = { code: ev.code, reason: String(ev.reason ?? '') };
    });
    this.socket.addEventListener('error', () => undefined);
  }
  async open(): Promise<void> {
    if (this.socket.readyState === WebSocket.OPEN) return;
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('WS open timeout')), 3000);
      this.socket.addEventListener('open', () => {
        clearTimeout(timer);
        resolve();
      });
      this.socket.addEventListener('error', (err: unknown) => {
        clearTimeout(timer);
        reject(err instanceof Error ? err : new Error(String(err)));
      });
    });
  }
  send(obj: unknown): void {
    this.socket.send(JSON.stringify(obj));
  }
  waitFor(pred: (m: WsServerMessage) => boolean, label: string, timeoutMs = 4000): Promise<WsServerMessage> {
    const existing = this.messages.find(pred);
    if (existing) return Promise.resolve(existing);
    if (this.closeInfo) return Promise.reject(new Error(`连接已关闭 (${label}) code=${this.closeInfo.code} reason=${this.closeInfo.reason}`));
    return new Promise<WsServerMessage>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiters = this.waiters.filter((w) => w.resolve !== wrappedResolve);
        reject(new Error(`等待「${label}」超时；已收消息=${JSON.stringify(this.messages)}`));
      }, timeoutMs);
      const wrappedResolve = (msg: WsServerMessage): void => {
        clearTimeout(timer);
        resolve(msg);
      };
      this.waiters.push({ pred, resolve: wrappedResolve });
    });
  }
  close(): void {
    try {
      this.socket.close();
    } catch {
      // ignore
    }
  }
}

let wsPort = 0;
/** 确保测试用真实监听端口（只 listen 一次，后续 WS 用例复用）。 */
async function ensureWsPort(): Promise<number> {
  if (wsPort === 0) {
    const address = await app.listen({ port: 0, host: '127.0.0.1' });
    wsPort = Number(new URL(address).port);
  }
  return wsPort;
}

async function wsConnect(token: string, port: number): Promise<WsClient> {
  const client = new WsClient(`ws://127.0.0.1:${port}/ws?token=${encodeURIComponent(token)}`);
  await client.open();
  await client.waitFor((m) => m.type === 'hello', 'hello');
  return client;
}

describe('Phase 5 WebSocket：世界聊天 + 实时在线 PK', () => {
  it('世界聊天：历史上限校验、实时广播、限流与持久化', async () => {
    const port = await ensureWsPort();
    const a = await createGuest();
    const b = await createGuest();
    const wsA = await wsConnect(a.token, port);
    const wsB = await wsConnect(b.token, port);
    try {
      wsA.send({ type: 'chat:send', content: '   ' });
      const invalid = await wsA.waitFor((m) => m.type === 'error', '空消息校验错误');
      expect(invalid.type).toBe('error');

      wsA.send({ type: 'chat:send', content: '  诸位将军，共伐董卓！  ' });
      const msgB = await wsB.waitFor((m) => m.type === 'chat:message', 'B 收到世界消息');
      expect(msgB.type === 'chat:message' && msgB.message.content).toBe('诸位将军，共伐董卓！');
      expect(msgB.type === 'chat:message' && msgB.message.senderPlayerId).toBe(a.playerId);

      // 立即再发触发限流
      wsA.send({ type: 'chat:send', content: '第二条' });
      const limited = await wsA.waitFor((m) => m.type === 'error' && m.code === 'RATE_LIMITED', '限流错误');
      expect(limited.type).toBe('error');

      // REST 历史可读
      const hist = parse(ChatHistoryResponseSchema, await app.inject({ method: 'GET', url: '/api/v1/chat/history', headers: a.headers }));
      expect(hist.messages.some((m) => m.content === '诸位将军，共伐董卓！' && m.senderName.length > 0)).toBe(true);
    } finally {
      wsA.close();
      wsB.close();
    }
  }, 20_000);

  it('好友房：建房 → 房间号加入 → 盲选调阵（互不可见）→ 权威结算一致', async () => {
    const port = await ensureWsPort();
    const a = await createGuest();
    const b = await createGuest();
    await topUp(a.playerId);
    await topUp(b.playerId);
    const stateA = JSON.parse((await app.inject({ method: 'GET', url: '/api/v1/player/state', headers: a.headers })).body) as { heroes: { id: string }[] };
    const stateB = JSON.parse((await app.inject({ method: 'GET', url: '/api/v1/player/state', headers: b.headers })).body) as { heroes: { id: string }[] };
    expect(stateA.heroes.length).toBeGreaterThan(0);
    expect(stateB.heroes.length).toBeGreaterThan(0);

    const wsA = await wsConnect(a.token, port);
    const wsB = await wsConnect(b.token, port);
    try {
      wsA.send({ type: 'pvp:room:create' });
      const created = await wsA.waitFor((m) => m.type === 'pvp:room:update', 'A 收到房间创建');
      const room = PvpRoomViewSchema.parse((created as { room: PvpRoomView }).room);
      expect(room.mode).toBe('FRIEND');
      expect(room.players).toHaveLength(1);
      expect(room.hostId).toBe(a.playerId);

      wsB.send({ type: 'pvp:room:join', roomCode: room.code.toLowerCase() });
      const joinedB = await wsB.waitFor((m) => m.type === 'pvp:room:update' && m.room.players.length === 2, 'B 加入房间');
      const room2 = PvpRoomViewSchema.parse((joinedB as { room: PvpRoomView }).room);
      expect(room2.deadlineAt).not.toBeNull();
      expect(room2.players.every((p) => p.submitted === false)).toBe(true);

      // A 提交阵容 → 双方只看到 submitted 布尔值，不含对方阵容
      wsA.send({ type: 'pvp:formation:set', formation: [{ slot: 0, heroId: stateA.heroes[0]!.id }] });
      const aReady = await wsB.waitFor((m) => m.type === 'pvp:room:update' && m.room.players.some((p) => p.playerId === a.playerId && p.submitted), 'B 看到 A 已提交');
      expect(JSON.stringify(aReady)).not.toContain(stateA.heroes[0]!.id);

      // 非法阵容（未拥有武将）→ pvp:error 且不结算
      wsB.send({ type: 'pvp:formation:set', formation: [{ slot: 0, heroId: 'hero_not_owned' }] });
      const err = await wsB.waitFor((m) => m.type === 'pvp:error', '非法阵容错误');
      expect(err.type).toBe('pvp:error');

      // B 提交合法阵容 → 双方收到结算
      wsB.send({ type: 'pvp:formation:set', formation: [{ slot: 3, heroId: stateB.heroes[0]!.id }] });
      const [resA, resB] = await Promise.all([
        wsA.waitFor((m) => m.type === 'pvp:match:result', 'A 收到结果'),
        wsB.waitFor((m) => m.type === 'pvp:match:result', 'B 收到结果'),
      ]);
      if (resA.type !== 'pvp:match:result' || resB.type !== 'pvp:match:result') throw new Error('unexpected');
      expect(resA.result.seed).toBe(resB.result.seed);
      expect(resA.result.roomId).toBe(resB.result.roomId);
      expect(resA.result.won).toBe(!resB.result.won);
      expect(resA.result.opponent.playerId).toBe(b.playerId);
      expect(resB.result.opponent.playerId).toBe(a.playerId);
      expect(resA.result.myFormation).toEqual([{ slot: 0, heroId: stateA.heroes[0]!.id }]);
      expect(resA.result.battleReport.summary.roundsPlayed).toBe(resB.result.battleReport.summary.roundsPlayed);
      expect(resA.result.battleReport.seed).toBe(resB.result.battleReport.seed);
      expect(resA.result.rewards.length).toBeGreaterThan(0);

      // 战报落库：双方历史各有一条 pvp_online 记录
      const rowsA = await app.context.db.client.execute({ sql: "SELECT COUNT(*) AS c FROM battle_replays WHERE player_id = ? AND stage_id = 'pvp_online'", args: [a.playerId] });
      const rowsB = await app.context.db.client.execute({ sql: "SELECT COUNT(*) AS c FROM battle_replays WHERE player_id = ? AND stage_id = 'pvp_online'", args: [b.playerId] });
      expect(Number((rowsA.rows[0] as unknown as { c: number }).c)).toBe(1);
      expect(Number((rowsB.rows[0] as unknown as { c: number }).c)).toBe(1);
    } finally {
      wsA.close();
      wsB.close();
    }
  }, 20_000);

  it('随机匹配：两人入队自动开房，对方离开房间时收到 pvp:room:closed', async () => {
    const port = await ensureWsPort();
    const a = await createGuest();
    const b = await createGuest();
    const c = await createGuest();
    const wsA = await wsConnect(a.token, port);
    const wsB = await wsConnect(b.token, port);
    const wsC = await wsConnect(c.token, port);
    try {
      wsA.send({ type: 'pvp:queue:join' });
      const queued = await wsA.waitFor((m) => m.type === 'pvp:queue:status' && m.status === 'QUEUED', 'A 排队中');
      expect(queued.type === 'pvp:queue:status' && queued.searchingCount).toBe(1);

      wsB.send({ type: 'pvp:queue:join' });
      const [roomA, roomB] = await Promise.all([
        wsA.waitFor((m) => m.type === 'pvp:room:update', 'A 匹配成功房间'),
        wsB.waitFor((m) => m.type === 'pvp:room:update', 'B 匹配成功房间'),
      ]);
      if (roomA.type !== 'pvp:room:update' || roomB.type !== 'pvp:room:update') throw new Error('unexpected');
      expect(roomA.room.roomId).toBe(roomB.room.roomId);
      expect(roomA.room.mode).toBe('RANDOM');
      expect(roomA.room.players.map((p) => p.playerId).sort()).toEqual([a.playerId, b.playerId].sort());
      expect(roomA.room.deadlineAt).not.toBeNull();

      // C 排队后离开
      wsC.send({ type: 'pvp:queue:join' });
      await wsC.waitFor((m) => m.type === 'pvp:queue:status' && m.status === 'QUEUED', 'C 排队');
      wsC.send({ type: 'pvp:queue:leave' });
      await wsC.waitFor((m) => m.type === 'pvp:queue:status' && m.status === 'IDLE', 'C 离队');

      // A 离开房间 → B 收到 room:closed
      wsA.send({ type: 'pvp:room:leave' });
      const closedForB = await wsB.waitFor((m) => m.type === 'pvp:room:closed', 'B 收到对手离开');
      expect(closedForB.type === 'pvp:room:closed' && closedForB.reason.length > 0).toBe(true);
    } finally {
      wsA.close();
      wsB.close();
      wsC.close();
    }
  }, 20_000);

  it('审计回归：护符改穿不复制属性、一键装备清空被剥离武将、实时 PK 拒绝超额/重复提交并生效灵兽光环', async () => {
    const port = await ensureWsPort();
    const a = await createGuest();
    const b = await createGuest();
    await topUp(a.playerId);
    await topUp(b.playerId);

    // 1) 护符改穿：同一护符从 hero0 改穿给 hero1 后，hero0.amuletId 必须归 null
    const st0 = JSON.parse((await app.inject({ method: 'GET', url: '/api/v1/player/state', headers: a.headers })).body) as {
      heroes: { id: string; amuletId: string | null; equipment: Record<string, string> }[];
    };
    expect(st0.heroes.length).toBeGreaterThanOrEqual(3);
    const [hero0, hero1, hero2] = [st0.heroes[0]!, st0.heroes[1]!, st0.heroes[2]!];
    const amulets = parse(AmuletsResponseSchema, await app.inject({ method: 'GET', url: '/api/v1/amulets', headers: a.headers }));
    const amuletInst = amulets.owned[0]!;
    const eqA0 = parse(AmuletEquipResponseSchema, await app.inject({
      method: 'POST',
      url: '/api/v1/amulets/equip',
      headers: a.headers,
      payload: { heroId: hero0.id, amuletInstanceId: amuletInst.id },
    }));
    expect(eqA0.playerState.heroes.find((h) => h.id === hero0.id)?.amuletId).toBe(amuletInst.amuletId);

    const eqA1 = parse(AmuletEquipResponseSchema, await app.inject({
      method: 'POST',
      url: '/api/v1/amulets/equip',
      headers: a.headers,
      payload: { heroId: hero1.id, amuletInstanceId: amuletInst.id },
    }));
    expect(eqA1.playerState.heroes.find((h) => h.id === hero1.id)?.amuletId).toBe(amuletInst.amuletId);
    expect(eqA1.playerState.heroes.find((h) => h.id === hero0.id)?.amuletId).toBeNull();

    // 2) 一键装备：只保留 1 件武器并先穿给 hero2，调用 auto-equip 剥离后 hero2 的 equipmentJson 必须清空为 '{}'
    const eqList = parse(EquipmentListResponseSchema, await app.inject({ method: 'GET', url: '/api/v1/equipment', headers: a.headers }));
    const keepWeapon = eqList.instances.find((i) => i.slot === 'WEAPON')!;
    for (const inst of eqList.instances) {
      if (inst.id === keepWeapon.id) continue;
      await app.inject({ method: 'POST', url: '/api/v1/inventory/sell', headers: a.headers, payload: { kind: 'EQUIPMENT', targetId: inst.id } });
    }
    parse(EquipResponseSchema, await app.inject({
      method: 'POST',
      url: '/api/v1/equipment/equip',
      headers: a.headers,
      payload: { heroId: hero2.id, equipmentId: keepWeapon.id },
    }));
    const autoAfter = parse(AutoEquipResponseSchema, await app.inject({ method: 'POST', url: '/api/v1/equipment/auto-equip', headers: a.headers, payload: {} }));
    const weaponOwner = autoAfter.instances.find((i) => i.id === keepWeapon.id)?.equippedHeroId;
    expect(weaponOwner).toBeTruthy();
    const strippedHero = autoAfter.playerState.heroes.find((h) => h.id !== weaponOwner && h.id === hero2.id);
    if (strippedHero) {
      expect(Object.keys(strippedHero.equipment)).toHaveLength(0);
    }
    const dbHeroes = await app.context.db.client.execute({ sql: 'SELECT id, equipment_json FROM player_heroes WHERE player_id = ?', args: [a.playerId] });
    for (const row of dbHeroes.rows as unknown as { id: string; equipment_json: string }[]) {
      if (row.id !== weaponOwner) {
        expect(row.equipment_json).toBe('{}');
      }
    }

    // 3) 实时 PK：抽卡补足 >=4 名武将 + 派遣灵兽，校验超额上阵被拒、重复提交被拒、灵兽光环进入战报属性
    parse(RecruitResponseSchema, await app.inject({ method: 'POST', url: '/api/v1/recruit', headers: a.headers, payload: { poolId: 'pool_gold', count: 10 } }));
    const fairies = parse(FairiesResponseSchema, await app.inject({ method: 'GET', url: '/api/v1/fairies', headers: a.headers }));
    const fairyId = fairies.unlockedIds[0]!;
    const deployed = parse(FairyDeployResponseSchema, await app.inject({ method: 'POST', url: '/api/v1/fairies/deploy', headers: a.headers, payload: { fairyId } }));
    expect(deployed.fairyId).toBe(fairyId);

    const stA = JSON.parse((await app.inject({ method: 'GET', url: '/api/v1/player/state', headers: a.headers })).body) as {
      heroes: { id: string; stats: { hp: number } }[];
    };
    const stB = JSON.parse((await app.inject({ method: 'GET', url: '/api/v1/player/state', headers: b.headers })).body) as {
      heroes: { id: string }[];
    };
    expect(stA.heroes.length).toBeGreaterThanOrEqual(4);

    const wsA = await wsConnect(a.token, port);
    const wsB = await wsConnect(b.token, port);
    try {
      wsA.send({ type: 'pvp:room:create' });
      const created = await wsA.waitFor((m) => m.type === 'pvp:room:update', 'A 建房');
      const code = (created as { room: PvpRoomView }).room.code;
      wsB.send({ type: 'pvp:room:join', roomCode: code });
      await wsB.waitFor((m) => m.type === 'pvp:room:update' && m.room.players.length === 2, 'B 进房');

      // Lv.1 上限 3 人，提交 4 人应返回 FORMATION_INVALID
      wsA.send({
        type: 'pvp:formation:set',
        formation: stA.heroes.slice(0, 4).map((h, idx) => ({ slot: idx, heroId: h.id })),
      });
      const capErr = await wsA.waitFor((m) => m.type === 'pvp:error' && m.code === 'FORMATION_INVALID', '超额上阵被拒');
      expect(capErr.type).toBe('pvp:error');

      // 合法提交 1 人后，再次重复提交应返回 CONFLICT
      const fighterA = stA.heroes[0]!;
      wsA.send({ type: 'pvp:formation:set', formation: [{ slot: 0, heroId: fighterA.id }] });
      await wsA.waitFor((m) => m.type === 'pvp:room:update' && m.room.players.some((p) => p.playerId === a.playerId && p.submitted), 'A 已提交');
      wsA.send({ type: 'pvp:formation:set', formation: [{ slot: 1, heroId: fighterA.id }] });
      const dupErr = await wsA.waitFor((m) => m.type === 'pvp:error' && m.code === 'CONFLICT', '重复提交被拒');
      expect(dupErr.type).toBe('pvp:error');

      // B 提交触发结算，验证战报中 A 单位的 maxHp 与含灵兽光环的面板 hp 一致
      wsB.send({ type: 'pvp:formation:set', formation: [{ slot: 0, heroId: stB.heroes[0]!.id }] });
      const resA = await wsA.waitFor((m) => m.type === 'pvp:match:result', 'A 收到结算');
      if (resA.type !== 'pvp:match:result') throw new Error('unexpected');
      const unitA = resA.result.battleReport.finalUnits.find((u) => u.id === fighterA.id);
      expect(unitA?.maxHp).toBe(fighterA.stats.hp);
    } finally {
      wsA.close();
      wsB.close();
    }
  }, 20_000);
});
