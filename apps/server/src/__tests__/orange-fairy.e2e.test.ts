/**
 * Q-02/Q-03 橙将幻境（campaign_type=13）服务端 E2E 验收。
 *
 * 真源：
 * - js-origin/extracted/tables/device/campaigns.json（idcampaign_type=13 共 9 部：258/259/260、343/344/345、723/725/726）
 * - campaign_troops / campaign_troop_armys / campaign_troop_drops / campaign_troop_conditions / campaign_drops
 * - data/tables/seed/orange-fairy.json（构建产物，测试内断言期望值均注明原表出处）
 * - docs/REMAINING-PARITY-AND-BACKLOG-v2.md Q-02/Q-03/Q-04
 *
 * 覆盖：
 * 1) 状态聚合：9 部战役、3 条链默认开放顺序（guanyu→yangjian→doumuyuanjun）、节点/宝箱初始态；
 * 2) 幻境挑战徽章进度查询：未全节点 bit1 置位 → allBadges=false；全节点 bit1 置位 → allBadges=true；
 * 3) 链状态流转：guanyu 已开放 → 领终步任务 5 后 completed、yangjian 解锁 → 再领终步 10 解锁 doumuyuanjun → 全 completed；
 * 4) 节点挑战：真实战斗引擎权威判定、胜利置 clear 位、重复通关幂等不重复发奖、非法节点拒绝；
 * 5) 宝箱领取：未达成拒绝、达成领取一次并发真值奖励、重复领取拒绝且不双发、下一档未达成拒绝。
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  AuthResponseSchema,
  OrangeFairyChestClaimResponseSchema,
  OrangeFairyNodeChallengeResponseSchema,
  OrangeFairyStateResponseSchema,
} from '@js/shared';
import { buildApp } from '../app.js';
import { createRepositories } from '../db/repositories.js';
import {
  getOrangeFairyCampaignStatuses,
  getOrangeIllusionCampaignBadgeProgress,
  getOrangeFairyChainStates,
  isOrangeFairyQuestChainOpen,
} from '../services/orange-fairy.js';

const TEST_SECRET = 'orange-fairy-e2e-secret-0123456789abcdef';
const BASE_NOW = Date.UTC(2026, 11, 30, 2, 0, 0);

const apps = new Set<FastifyInstance>();

interface TestHarness {
  app: FastifyInstance;
  playerId: string;
  headers: Record<string, string>;
}

async function openHarness(): Promise<TestHarness> {
  const app = await buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: TEST_SECRET,
    now: () => BASE_NOW,
    seedGenerator: () => 42,
    authRateLimit: false,
    gmEnabled: false,
    gmAccount: false,
    redisUrl: null,
  });
  apps.add(app);
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
  expect(res.statusCode).toBe(201);
  const auth = AuthResponseSchema.parse(res.json());
  return {
    app,
    playerId: auth.playerId,
    headers: { authorization: `Bearer ${auth.token}` },
  };
}

afterEach(async () => {
  for (const app of [...apps]) {
    apps.delete(app);
    await app.close().catch(() => undefined);
  }
});

async function execSql(
  app: FastifyInstance,
  sqlText: string,
  args: Array<string | number | null> = [],
): Promise<void> {
  await app.context.db.client.execute({ sql: sqlText, args });
}

async function bumpPlayer(app: FastifyInstance, playerId: string): Promise<void> {
  await execSql(app, 'UPDATE players SET stamina = ?, max_stamina = ?, gold = ? WHERE id = ?', [
    500,
    500,
    0,
    playerId,
  ]);
  // ref: 与原版幻境敌军 Lv.68 级差对齐（campaign_troops.level=68）；复用既有 e2e 的满级武将压测口径。
  await execSql(app, 'UPDATE player_heroes SET level = ?, star = ? WHERE player_id = ?', [200, 5, playerId]);
}

async function readCopper(app: FastifyInstance, playerId: string): Promise<number> {
  const rs = await app.context.db.client.execute({
    sql: 'SELECT copper FROM players WHERE id = ?',
    args: [playerId],
  });
  return Number((rs.rows[0] as Record<string, unknown>).copper);
}

/** 直接写 orange_fairy_progress（测试夹具：模拟玩家已完成某战役指定节点的星位）。 */
async function setNodeStar(
  h: TestHarness,
  campaignId: number,
  troopId: number,
  starLevel: number,
): Promise<void> {
  await execSql(
    h.app,
    `INSERT INTO orange_fairy_progress (id, player_id, campaign_id, troop_id, star_level, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (player_id, campaign_id, troop_id)
     DO UPDATE SET star_level = excluded.star_level, updated_at = excluded.updated_at`,
    [`t-${campaignId}-${troopId}`, h.playerId, campaignId, troopId, starLevel, BASE_NOW],
  );
}

/** 直接写 wp9_claims 通用任务（claimKind='general_quest', claimKey=String(questId)）。 */
async function insertQuestClaim(h: TestHarness, questId: number): Promise<void> {
  await execSql(
    h.app,
    `INSERT INTO wp9_claims (id, player_id, claim_kind, claim_key, claimed_at, payload_json)
     VALUES (?, ?, 'general_quest', ?, ?, '{}')`,
    [`q-${questId}`, h.playerId, String(questId), BASE_NOW],
  );
}

async function getState(h: TestHarness) {
  const res = await h.app.inject({ method: 'GET', url: '/api/v1/orange-fairy/state', headers: h.headers });
  expect(res.statusCode).toBe(200);
  return OrangeFairyStateResponseSchema.parse(res.json());
}

function errorCode(res: { statusCode: number; body: string }): string {
  expect(res.statusCode).toBeGreaterThanOrEqual(400);
  return (JSON.parse(res.body) as { code: string }).code;
}

describe('橙将幻境（campaign_type=13）', () => {
  it('状态聚合：未登录 401；9 部战役、3 条链默认 guanyu 开放、节点与宝箱初始为未达成', async () => {
    const h = await openHarness();
    const unauth = await h.app.inject({ method: 'GET', url: '/api/v1/orange-fairy/state' });
    expect(unauth.statusCode).toBe(401);

    const state = await getState(h);
    // ref: device/campaigns.json idcampaign_type=13 → 258/259/260、343/344/345、723/725/726 共 9 部
    expect(state.campaigns.map((c) => c.id)).toEqual([258, 259, 260, 343, 344, 345, 723, 725, 726]);
    // ref: device/campaign_troops 节点数 6/6/5、5/3/4、8/6/3
    expect(state.campaigns.map((c) => c.nodes.length)).toEqual([6, 6, 5, 5, 3, 4, 8, 6, 3]);
    // ref: device/campaigns 任务绑定：2,3,4；7,8,9；12,13,14
    expect(state.campaigns.map((c) => c.questId)).toEqual([2, 3, 4, 7, 8, 9, 12, 13, 14]);
    // ref: 任务单 Q-03 建议默认链顺序 212(guanyu)→247(yangjian)→1220(doumuyuanjun)
    expect(state.productChainOrder).toEqual(['guanyu', 'yangjian', 'doumuyuanjun']);
    const chains = state.chains.slice().sort((a, b) => a.order - b.order);
    expect(chains.map((c) => c.id)).toEqual(['guanyu', 'yangjian', 'doumuyuanjun']);
    expect(chains.map((c) => c.status)).toEqual(['open', 'locked', 'locked']);
    expect(chains.map((c) => c.claimedCount)).toEqual([0, 0, 0]);
    // ref: seed chains questIds [1..5]/[6..10]/[11..15]，finalQuestId 5/10/15
    expect(chains.map((c) => c.finalQuestId)).toEqual([5, 10, 15]);

    const first = state.campaigns[0]!;
    expect(first.nodes.map((n) => n.troopId)).toEqual([1, 2, 3, 4, 5, 6]);
    // ref: 新玩家无进度：star_level 默认 0（orange_fairy_progress.star_level DEFAULT 0）
    expect(first.nodes.every((n) => n.starLevel === 0 && !n.cleared && !n.challengeBadge && !n.perfectBadge)).toBe(true);
    expect(first.chests.every((c) => !c.achieved && !c.claimed && c.claimedAt === null)).toBe(true);
    expect(first.chests.map((c) => c.starBit)).toEqual([1, 2, 4]);
  });

  it('任务链门禁查询：未全节点挑战徽章不可领任务（allBadges=false）；全部节点 bit1 置位后可领（allBadges=true）', async () => {
    const h = await openHarness();
    await getState(h); // 确保表已建立

    const check = async (campaignId: number) =>
      h.app.context.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        return getOrangeIllusionCampaignBadgeProgress(repos, h.playerId, campaignId);
      });

    // ref: campaign_troops 258 共 6 个节点；新玩家全未置位
    expect(await check(258)).toEqual({ cleared: 0, total: 6, allBadges: false });

    // 5/6 节点有挑战徽章（bit0|bit1=3）→ 仍不可领（还差第 6 个节点）
    for (const troopId of [1, 2, 3, 4, 5]) {
      await setNodeStar(h, 258, troopId, 3);
    }
    expect(await check(258)).toEqual({ cleared: 5, total: 6, allBadges: false });

    // 第 6 个节点仅通关（bit0=1，无 bit1 挑战徽章）→ 仍不可领
    await setNodeStar(h, 258, 6, 1);
    expect(await check(258)).toEqual({ cleared: 5, total: 6, allBadges: false });

    // 第 6 个节点也置位 bit1（bit0|bit1=3）→ 全部节点挑战徽章达成，可领任务
    await setNodeStar(h, 258, 6, 3);
    expect(await check(258)).toEqual({ cleared: 6, total: 6, allBadges: true });

    // 其它战役不受影响（259 仍为 6 节点 0 徽章）
    expect(await check(259)).toEqual({ cleared: 0, total: 6, allBadges: false });

    // 汇总查询覆盖 9 部
    const all = await h.app.context.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return getOrangeFairyCampaignStatuses(repos, h.playerId);
    });
    expect(all).toHaveLength(9);
    const c258 = all.find((s) => s.campaignId === 258)!;
    expect(c258).toMatchObject({ total: 6, badgeCleared: 6, cleared: 6, perfect: 0, allCleared: true, allBadges: true, allPerfect: false });
    // ref: Campaign.cs makeStarLevel — 全部节点缺 bit2 → 聚合星位 bit2 清空（6 节点均只有 bit0|bit1 → 聚合星位=3）
    expect(c258.starLevel).toBe(3);
  });

  it('链状态流转：完成 guanyu 终步解锁 yangjian，再完成 yangjian 终步解锁 doumuyuanjun，全部 completed', async () => {
    const h = await openHarness();
    await getState(h);

    const chains = async () =>
      h.app.context.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        return getOrangeFairyChainStates(repos, h.playerId);
      });
    const chainOpen = async (questId: number) =>
      h.app.context.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        return isOrangeFairyQuestChainOpen(repos, h.playerId, questId);
      });

    // ref: 初始仅 guanyu（order 0）开放；quest 1..5 属于 guanyu，6..10 属于 yangjian，11..15 属于 doumuyuanjun
    expect((await chains()).map((c) => c.status)).toEqual(['open', 'locked', 'locked']);
    expect(await chainOpen(5)).toBe(true);
    expect(await chainOpen(10)).toBe(false);
    expect(await chainOpen(15)).toBe(false);

    // 只领部分任务（1..4）未领终步 5 → guanyu 仍 open，yangjian 仍 locked
    for (const questId of [1, 2, 3, 4]) await insertQuestClaim(h, questId);
    let cs = await chains();
    expect(cs.map((c) => c.status)).toEqual(['open', 'locked', 'locked']);
    expect(cs[0]!.claimedCount).toBe(4);
    expect(await chainOpen(7)).toBe(false);

    // 领终步 5 → guanyu completed（5/5），yangjian open
    await insertQuestClaim(h, 5);
    cs = await chains();
    expect(cs.map((c) => c.status)).toEqual(['completed', 'open', 'locked']);
    expect(cs[0]!.claimedCount).toBe(5);
    expect(cs[0]!.claimedQuestIds).toEqual([1, 2, 3, 4, 5]);
    expect(cs[1]!.claimedCount).toBe(0);
    expect(await chainOpen(7)).toBe(true);
    expect(await chainOpen(12)).toBe(false);

    // 领 yangjian 6..10 → yangjian completed，doumuyuanjun open
    for (const questId of [6, 7, 8, 9, 10]) await insertQuestClaim(h, questId);
    cs = await chains();
    expect(cs.map((c) => c.status)).toEqual(['completed', 'completed', 'open']);
    expect(await chainOpen(12)).toBe(true);

    // 领 doumuyuanjun 11..15 → 全部 completed
    for (const questId of [11, 12, 13, 14, 15]) await insertQuestClaim(h, questId);
    cs = await chains();
    expect(cs.map((c) => c.status)).toEqual(['completed', 'completed', 'completed']);
    expect(cs[2]!.claimedCount).toBe(5);
    expect(cs.map((c) => c.nextChainId)).toEqual(['yangjian', 'doumuyuanjun', null]);
  });

  it('节点挑战：真实战斗胜利置 clear 位、重复通关幂等不重复发奖、非法节点拒绝', async () => {
    const h = await openHarness();
    await bumpPlayer(h.app, h.playerId);
    await getState(h);

    const copperBefore = await readCopper(h.app, h.playerId);
    const firstRes = await h.app.inject({
      method: 'POST',
      url: '/api/v1/orange-fairy/node/challenge',
      headers: h.headers,
      payload: { campaignId: 258, troopId: 1 },
    });
    expect(firstRes.statusCode).toBe(200);
    const first = OrangeFairyNodeChallengeResponseSchema.parse(firstRes.json());
    expect(first.won).toBe(true);
    expect(first.battleReport.summary.winnerSide).toBe('PLAYER');
    // ref: v2 文档 Q-02：clear 位 bit0=1（star_level |= 1）
    expect(first.starLevel & 1).toBe(1);
    const node1 = first.state.campaigns.find((c) => c.id === 258)!.nodes.find((n) => n.troopId === 1)!;
    expect(node1.starLevel).toBe(first.starLevel);
    expect(node1.cleared).toBe(true);
    // ref: campaign_troop_drops 258/节点1/star_level=0 → COPPER 20000（通关档奖励在置位时一次性发放）
    const tier0 = node1.rewardTiers.find((t) => t.starLevel === 0)!;
    expect(tier0.achieved).toBe(true);
    expect(tier0.claimed).toBe(true);
    expect(tier0.rewards).toEqual([{ type: 'COPPER', amount: 20000 }]);
    const copperAfterFirst = await readCopper(h.app, h.playerId);
    expect(copperAfterFirst - copperBefore).toBe(20000);
    // 通关（bit0=1）本身不满足任何宝箱条件（宝箱需全部节点聚合星位）
    expect(first.state.campaigns.find((c) => c.id === 258)!.chests.every((c) => !c.achieved)).toBe(true);

    // 重复通关：星位不变、奖励不再发放
    const secondRes = await h.app.inject({
      method: 'POST',
      url: '/api/v1/orange-fairy/node/challenge',
      headers: h.headers,
      payload: { campaignId: 258, troopId: 1 },
    });
    expect(secondRes.statusCode).toBe(200);
    const second = OrangeFairyNodeChallengeResponseSchema.parse(secondRes.json());
    expect(second.won).toBe(true);
    expect(second.starLevel).toBe(first.starLevel);
    expect(await readCopper(h.app, h.playerId)).toBe(copperAfterFirst);
    // 进度表 (player_id, campaign_id, troop_id) 仅一行唯一约束
    const rows = await h.app.context.db.client.execute({
      sql: 'SELECT star_level FROM orange_fairy_progress WHERE player_id = ? AND campaign_id = ? AND troop_id = ?',
      args: [h.playerId, 258, 1],
    });
    expect(rows.rows).toHaveLength(1);
    expect(Number((rows.rows[0] as Record<string, unknown>).star_level)).toBe(first.starLevel);

    // 非法节点 / 非法战役拒绝
    const badNode = await h.app.inject({
      method: 'POST',
      url: '/api/v1/orange-fairy/node/challenge',
      headers: h.headers,
      payload: { campaignId: 258, troopId: 999 },
    });
    expect(errorCode(badNode)).toBe('NOT_FOUND');
    const badCampaign = await h.app.inject({
      method: 'POST',
      url: '/api/v1/orange-fairy/node/challenge',
      headers: h.headers,
      payload: { campaignId: 999_999, troopId: 1 },
    });
    expect(errorCode(badCampaign)).toBe('NOT_FOUND');
    // 越界 troopId 触发 Zod 校验
    const badBody = await h.app.inject({
      method: 'POST',
      url: '/api/v1/orange-fairy/node/challenge',
      headers: h.headers,
      payload: { campaignId: 258, troopId: 0 },
    });
    expect(errorCode(badBody)).toBe('VALIDATION_ERROR');
  });

  it('节点挑战并发（Promise.all 同一节点）：档位奖励只发一次、进度与 wp9_claims 账本幂等', async () => {
    const h = await openHarness();
    await bumpPlayer(h.app, h.playerId);
    await getState(h);
    const copperBefore = await readCopper(h.app, h.playerId);
    const challenge = () =>
      h.app.inject({
        method: 'POST',
        url: '/api/v1/orange-fairy/node/challenge',
        headers: h.headers,
        payload: { campaignId: 258, troopId: 1 },
      });
    const results = await Promise.all([challenge(), challenge()]);
    const parsed = results.map((res) => {
      expect(res.statusCode, res.body).toBe(200);
      return OrangeFairyNodeChallengeResponseSchema.parse(res.json());
    });
    for (const body of parsed) {
      expect(body.won).toBe(true);
      // ref: orange-fairy.json 战役258节点1 conditions = REQUIRE_HERO 67（游客初始拥有 hero_gen_67 且上阵）→ 胜利同时点亮 bit0|bit1
      expect(body.starLevel & 1).toBe(1);
      expect(body.starLevel & 2).toBe(2);
    }
    // ref: campaign_troop_drops 258/节点1/star_level0 → COPPER 20000；并发两个请求只应发一次
    expect((await readCopper(h.app, h.playerId)) - copperBefore).toBe(20000);
    // ref: 审计 P2-1：每个新达成档位以 wp9_claims (claimKind=orange_fairy_node_reward, claimKey=258:1:<starLevel>) 记账一次
    const claimRows = await h.app.context.db.client.execute({
      sql: `SELECT claim_key, COUNT(*) AS n FROM wp9_claims
            WHERE player_id = ? AND claim_kind = 'orange_fairy_node_reward'
            GROUP BY claim_key ORDER BY claim_key`,
      args: [h.playerId],
    });
    const ledger = claimRows.rows.map((row) => ({
      key: String((row as Record<string, unknown>).claim_key),
      n: Number((row as Record<string, unknown>).n),
    }));
    expect(ledger).toEqual([
      { key: '258:1:0', n: 1 },
      { key: '258:1:1', n: 1 },
      // ref: orange-fairy.json 战役258节点1 rewardTiers 含 starLevel=2（CURRENCY practice 200）；
      // 首战无阵亡同时点亮 bit2，并发两请求仅记一次
      { key: '258:1:2', n: 1 },
    ]);
    const progressRows = await h.app.context.db.client.execute({
      sql: 'SELECT star_level FROM orange_fairy_progress WHERE player_id = ? AND campaign_id = 258 AND troop_id = 1',
      args: [h.playerId],
    });
    expect(progressRows.rows).toHaveLength(1);
    const finalStar = Number((progressRows.rows[0] as Record<string, unknown>).star_level);
    expect(finalStar).toBe(parsed[0]!.starLevel);
    // 三档奖励均已入账且返回状态一致
    for (const body of parsed) {
      const node = body.state.campaigns.find((c) => c.id === 258)!.nodes.find((n) => n.troopId === 1)!;
      expect(node.rewardTiers.find((t) => t.starLevel === 0)!.claimed).toBe(true);
      expect(node.rewardTiers.find((t) => t.starLevel === 1)!.claimed).toBe(true);
      expect(node.rewardTiers.find((t) => t.starLevel === 2)!.claimed).toBe(true);
    }
  });

  it('宝箱领取：未达成拒绝、达成领一次发真值奖励、重复领拒绝、下一档未达成拒绝、空险达成依次领取', async () => {
    const h = await openHarness();
    await getState(h);

    // 初始全未达成：claim chest0 → PREREQUISITE_NOT_MET
    const early = await h.app.inject({
      method: 'POST',
      url: '/api/v1/orange-fairy/chest/claim',
      headers: h.headers,
      payload: { campaignId: 258, chestIndex: 0 },
    });
    expect(errorCode(early)).toBe('PREREQUISITE_NOT_MET');

    // 场景 A：仅全部节点通关（bit0）→ chest0 可领；chest1（需 bit1）拒绝
    for (const troopId of [1, 2, 3, 4, 5, 6]) await setNodeStar(h, 258, troopId, 1);

    const claim0 = await h.app.inject({
      method: 'POST',
      url: '/api/v1/orange-fairy/chest/claim',
      headers: h.headers,
      payload: { campaignId: 258, chestIndex: 0 },
    });
    expect(claim0.statusCode).toBe(200);
    const res0 = OrangeFairyChestClaimResponseSchema.parse(claim0.json());
    expect(res0.campaignId).toBe(258);
    expect(res0.chestIndex).toBe(0);
    // ref: campaign_drops 258/star_level=0（chestIndex 0）→ PLAYER_EXP 100000
    expect(res0.rewards).toEqual([{ type: 'PLAYER_EXP', amount: 100000 }]);
    const c258a = res0.state.campaigns.find((c) => c.id === 258)!;
    expect(c258a.chests.find((c) => c.index === 0)!.claimed).toBe(true);
    expect(c258a.chests.find((c) => c.index === 0)!.achieved).toBe(true);
    expect(c258a.chests.find((c) => c.index === 0)!.claimedAt).toBe(BASE_NOW);
    expect(c258a.chests.find((c) => c.index === 1)!.achieved).toBe(false);

    // 重复领 → EVENT_ALREADY_CLAIMED，且 wp9_claims 仅 1 行
    const dup0 = await h.app.inject({
      method: 'POST',
      url: '/api/v1/orange-fairy/chest/claim',
      headers: h.headers,
      payload: { campaignId: 258, chestIndex: 0 },
    });
    expect(errorCode(dup0)).toBe('EVENT_ALREADY_CLAIMED');
    const claimRows = async (campaignId: number, chestIndex: number) => {
      const rs = await h.app.context.db.client.execute({
        sql: `SELECT claim_key FROM wp9_claims
              WHERE player_id = ? AND claim_kind = 'orange_fairy_chest' AND claim_key = ?`,
        args: [h.playerId, `${campaignId}:${chestIndex}`],
      });
      return rs.rows.length;
    };
    expect(await claimRows(258, 0)).toBe(1);

    // chest1 需全部节点挑战徽章（bit1）：当前均只有 bit0 → 拒绝
    const early1 = await h.app.inject({
      method: 'POST',
      url: '/api/v1/orange-fairy/chest/claim',
      headers: h.headers,
      payload: { campaignId: 258, chestIndex: 1 },
    });
    expect(errorCode(early1)).toBe('PREREQUISITE_NOT_MET');

    // 场景 B：全部节点通关 + 挑战徽章（bit0|bit1=3）→ chest1 可领，chest2 仍拒绝
    for (const troopId of [1, 2, 3, 4, 5, 6]) await setNodeStar(h, 258, troopId, 3);
    const claim1 = await h.app.inject({
      method: 'POST',
      url: '/api/v1/orange-fairy/chest/claim',
      headers: h.headers,
      payload: { campaignId: 258, chestIndex: 1 },
    });
    expect(claim1.statusCode).toBe(200);
    const res1 = OrangeFairyChestClaimResponseSchema.parse(claim1.json());
    // ref: campaign_drops 258/star_level=1（chestIndex 1）→ CURRENCY stone 4000
    expect(res1.rewards).toHaveLength(1);
    expect(res1.rewards[0]).toMatchObject({ type: 'CURRENCY', currencyId: 'stone', amount: 4000 });
    expect(res1.state.campaigns.find((c) => c.id === 258)!.chests.find((c) => c.index === 1)!.claimed).toBe(true);

    const early2 = await h.app.inject({
      method: 'POST',
      url: '/api/v1/orange-fairy/chest/claim',
      headers: h.headers,
      payload: { campaignId: 258, chestIndex: 2 },
    });
    expect(errorCode(early2)).toBe('PREREQUISITE_NOT_MET');

    // 场景 C：全部节点完美（bit0|bit1|bit2=7）→ chest2 可领；再领 dup 拒绝
    for (const troopId of [1, 2, 3, 4, 5, 6]) await setNodeStar(h, 258, troopId, 7);
    const claim2 = await h.app.inject({
      method: 'POST',
      url: '/api/v1/orange-fairy/chest/claim',
      headers: h.headers,
      payload: { campaignId: 258, chestIndex: 2 },
    });
    expect(claim2.statusCode).toBe(200);
    const res2 = OrangeFairyChestClaimResponseSchema.parse(claim2.json());
    // ref: campaign_drops 258/star_level=2（chestIndex 2）→ CURRENCY soul_orange 200
    expect(res2.rewards).toHaveLength(1);
    expect(res2.rewards[0]).toMatchObject({ type: 'CURRENCY', currencyId: 'soul_orange', amount: 200 });
    const c258 = res2.state.campaigns.find((c) => c.id === 258)!;
    expect(c258.chests.map((c) => c.claimed)).toEqual([true, true, true]);
    // ref: Campaign.cs makeStarLevel — 全部节点 7 → 聚合星位 7
    expect(c258.starLevel).toBe(7);

    const dup2 = await h.app.inject({
      method: 'POST',
      url: '/api/v1/orange-fairy/chest/claim',
      headers: h.headers,
      payload: { campaignId: 258, chestIndex: 2 },
    });
    expect(errorCode(dup2)).toBe('EVENT_ALREADY_CLAIMED');
    expect(await claimRows(258, 2)).toBe(1);

    // 越界 chestIndex 触发 Zod 校验
    const badIdx = await h.app.inject({
      method: 'POST',
      url: '/api/v1/orange-fairy/chest/claim',
      headers: h.headers,
      payload: { campaignId: 258, chestIndex: 3 },
    });
    expect(errorCode(badIdx)).toBe('VALIDATION_ERROR');
    // 不存在战役 → NOT_FOUND
    const badCampaign = await h.app.inject({
      method: 'POST',
      url: '/api/v1/orange-fairy/chest/claim',
      headers: h.headers,
      payload: { campaignId: 424242, chestIndex: 0 },
    });
    expect(errorCode(badCampaign)).toBe('NOT_FOUND');
  });

  it('宝箱并发重复领取：两个并发请求只成功一个，另一个 409 EVENT_ALREADY_CLAIMED 且奖励/claim 仅记账一次', async () => {
    const h = await openHarness();
    await getState(h);
    for (const troopId of [1, 2, 3, 4, 5, 6]) await setNodeStar(h, 258, troopId, 1);
    const readProgress = async (): Promise<{ level: number; exp: number }> => {
      const res = await h.app.inject({ method: 'GET', url: '/api/v1/player/state', headers: h.headers });
      expect(res.statusCode, res.body).toBe(200);
      return { level: Number(res.json().player.level), exp: Number(res.json().player.exp) };
    };
    const progressBefore = await readProgress();

    const payload = { campaignId: 258, chestIndex: 0 };
    const [first, second] = await Promise.all([
      h.app.inject({ method: 'POST', url: '/api/v1/orange-fairy/chest/claim', headers: h.headers, payload }),
      h.app.inject({ method: 'POST', url: '/api/v1/orange-fairy/chest/claim', headers: h.headers, payload }),
    ]);
    const statuses = [first.statusCode, second.statusCode].sort((a, b) => a - b);
    expect(statuses, `${first.body} | ${second.body}`).toEqual([200, 409]);
    const rejected = first.statusCode === 409 ? first : second;
    expect(rejected.json().code).toBe('EVENT_ALREADY_CLAIMED');
    // ref: campaign_drops 258/star_level=0 → PLAYER_EXP 100000，仅发一次
    const claimCount = Number(
      (
        await h.app.context.db.client.execute({
          sql: `SELECT COUNT(*) AS c FROM wp9_claims
                WHERE player_id = ? AND claim_kind = 'orange_fairy_chest' AND claim_key = '258:0'`,
          args: [h.playerId],
        })
      ).rows[0]?.c ?? 0,
    );
    expect(claimCount).toBe(1);
    const progressAfter = await readProgress();
    // ref: campaign_drops 258/star_level=0 → PLAYER_EXP 100000 只入账一次；
    // 玩家初始 Lv1 exp0，按 packages/shared/src/formulas/player-level.ts applyPlayerExpGain 结算后为 Lv24 exp23005。
    expect(progressBefore).toEqual({ level: 1, exp: 0 });
    expect(progressAfter).toEqual({ level: 24, exp: 23005 });
  });

  it('A-P1-1 门禁校验：锁定链战役拒绝挑战与领箱；未通关前置节点跳关拒绝', async () => {
    // ref: FairySelectUI.cs:428（checkUI 锁链门禁）& CampaignBaseUI.cs:1038-1052（makeTroopVisible 前置节点门禁）
    const h = await openHarness();
    await getState(h);

    // 初始仅 guanyu(258/259/260) 开放，yangjian(343) 为 locked：直调挑战与领箱均返回 400 PREREQUISITE_NOT_MET
    const lockedChallenge = await h.app.inject({
      method: 'POST',
      url: '/api/v1/orange-fairy/node/challenge',
      headers: h.headers,
      payload: { campaignId: 343, troopId: 1 },
    });
    expect(lockedChallenge.statusCode).toBe(400);
    expect(errorCode(lockedChallenge)).toBe('PREREQUISITE_NOT_MET');

    for (const troopId of [1, 2, 3, 4, 5]) await setNodeStar(h, 343, troopId, 1);
    const lockedChest = await h.app.inject({
      method: 'POST',
      url: '/api/v1/orange-fairy/chest/claim',
      headers: h.headers,
      payload: { campaignId: 343, chestIndex: 0 },
    });
    expect(lockedChest.statusCode).toBe(400);
    expect(errorCode(lockedChest)).toBe('PREREQUISITE_NOT_MET');

    // 已开放战役 258：未通关节点 1 直接跳打节点 2 → 400 PREREQUISITE_NOT_MET
    const skipNode258 = await h.app.inject({
      method: 'POST',
      url: '/api/v1/orange-fairy/node/challenge',
      headers: h.headers,
      payload: { campaignId: 258, troopId: 2 },
    });
    expect(skipNode258.statusCode).toBe(400);
    expect(errorCode(skipNode258)).toBe('PREREQUISITE_NOT_MET');

    // 已开放战役 260（原版拓扑 1→2→4→3→5）：仅通关 1、2 时跳打 3 → 400 PREREQUISITE_NOT_MET
    await setNodeStar(h, 260, 1, 1);
    await setNodeStar(h, 260, 2, 1);
    const skipNode260 = await h.app.inject({
      method: 'POST',
      url: '/api/v1/orange-fairy/node/challenge',
      headers: h.headers,
      payload: { campaignId: 260, troopId: 3 },
    });
    expect(skipNode260.statusCode).toBe(400);
    expect(errorCode(skipNode260)).toBe('PREREQUISITE_NOT_MET');
  });
});
