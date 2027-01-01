/**
 * Wave M0-03 / M0-04 服务端权威集成测试（真实 Fastify + 内存 SQLite）：
 * - M0-03 (TD-SRV-056): condition_type=3 按原版 campaign+troop 节点精准判定，
 *   禁止重复刷第 1 章第 1 关推进高章战役任务；case 27 走事件埋点。
 * - M0-04 (TD-SRV-057): 14 条死任务（ct=2/5/6/7/66）消费点接入真实业务写接口。
 * 断言期望值来源：原版 quests.json / campaigns.json / campaign_troops.json / quest_condition_types
 * 与 js-next data/tables/seed/stages.json 章节名映射（见各断言紧邻 // ref:）。
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { AuthResponseSchema, QuestsResponseSchema } from '@js/shared';
import { buildApp } from '../app.js';
import { createRepositories } from '../db/repositories.js';

const TEST_JWT_SECRET = 'wave-m0-quest-conditions-test-secret-0123456789';
const NOW = Date.UTC(2026, 11, 30, 10, 0, 0);

let app: FastifyInstance;
const seedBox = { value: 9001 };

interface GuestSession {
  playerId: string;
  headers: Record<string, string>;
}

beforeAll(async () => {
  app = await buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: TEST_JWT_SECRET,
    jwtTtlSec: 30 * 86_400,
    now: () => NOW,
    seedGenerator: () => seedBox.value,
    authRateLimit: false,
    gmEnabled: false,
    gmAccount: false,
    redisUrl: null,
  });
});

afterAll(async () => {
  await app.close();
});

async function execSql(sql: string, args: unknown[] = []): Promise<void> {
  await app.context.db.client.execute({ sql, args: args as never[] });
}

async function queryRow<T>(sql: string, args: unknown[] = []): Promise<T | undefined> {
  const res = await app.context.db.client.execute({ sql, args: args as never[] });
  return res.rows[0] as unknown as T | undefined;
}

async function createGuest(): Promise<GuestSession> {
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
  expect(res.statusCode).toBe(201);
  const auth = AuthResponseSchema.parse(JSON.parse(res.body) as unknown);
  return { playerId: auth.playerId, headers: { authorization: `Bearer ${auth.token}` } };
}

function errCode(res: { body: string }): string | undefined {
  const body = JSON.parse(res.body) as { code?: string; error?: { code?: string } };
  return body.error?.code ?? body.code;
}

function post(session: GuestSession, url: string, payload: unknown) {
  return app.inject({ method: 'POST', url, headers: session.headers, payload: payload as never });
}

async function fetchQuests(session: GuestSession) {
  const res = await app.inject({ method: 'GET', url: '/api/v1/quests', headers: session.headers });
  expect(res.statusCode, res.body).toBe(200);
  return QuestsResponseSchema.parse(JSON.parse(res.body) as unknown);
}

async function questOf(session: GuestSession, id: number) {
  const view = await fetchQuests(session);
  const found = view.quests.find((quest) => quest.id === String(id));
  if (!found) throw new Error(`missing quest ${id}`);
  return found;
}

async function claim(session: GuestSession, id: number) {
  return post(session, `/api/v1/quests/${id}/claim`, {});
}

async function donate(session: GuestSession, id: number) {
  return post(session, `/api/v1/quests/${id}/donate`, {});
}

async function inventoryQuantity(playerId: string, itemId: string): Promise<number> {
  const row = await queryRow<{ quantity: unknown }>(
    'SELECT quantity FROM player_inventory WHERE player_id = ? AND item_id = ? AND enhance_level = 0',
    [playerId, itemId],
  );
  return row ? Number(row.quantity) : 0;
}

async function addInventory(playerId: string, itemId: string, quantity: number): Promise<void> {
  await execSql(
    'INSERT INTO player_inventory (player_id, item_id, quantity, enhance_level, extra_stats_json, updated_at) VALUES (?, ?, ?, 0, ?, ?)',
    [playerId, itemId, quantity, '{}', NOW],
  );
}

async function setPlayer(
  playerId: string,
  opts: { level?: number; copper?: number; spirit?: number; gold?: number; stamina?: number; heroLevel?: number; star?: number } = {},
): Promise<void> {
  await execSql(
    'UPDATE players SET level = ?, copper = ?, spirit = ?, gold = ?, stamina = ?, max_stamina = ?, vip_level = 5 WHERE id = ?',
    [
      opts.level ?? 1,
      opts.copper ?? 1000,
      opts.spirit ?? 500,
      opts.gold ?? 0,
      opts.stamina ?? 100,
      opts.stamina ?? 100,
      playerId,
    ],
  );
  await execSql('UPDATE player_heroes SET level = ?, star = ? WHERE player_id = ?', [
    opts.heroLevel ?? 1,
    opts.star ?? 1,
    playerId,
  ]);
}

/** 按 campaign-parity 测试相同方式铺满 9 名高练度武将并上阵，保证征战胜利。 */
async function boostRoster(playerId: string): Promise<void> {
  const tables = app.context.tables;
  await app.context.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const owned = await repos.heroes.listByPlayer(playerId);
    const ownedByTemplate = new Map(owned.map((row) => [row.templateId, row]));
    const teamIds = owned.slice(0, 9).map((row) => row.id);
    for (const row of owned) {
      await repos.heroes.update(row.id, { level: 300, star: 15, updatedAt: NOW });
    }
    const ranked = [...tables.heroes].sort(
      (a, b) => b.base.hp + b.base.atk * 5 - (a.base.hp + a.base.atk * 5),
    );
    for (const template of ranked) {
      if (teamIds.length >= 9) break;
      if (ownedByTemplate.has(template.id)) continue;
      if (!tables.heroesById.has(template.id)) continue;
      const id = randomUUID();
      await repos.heroes.createMany([
        {
          id,
          playerId,
          templateId: template.id,
          level: 300,
          star: 15,
          exp: 0,
          isMainHero: false,
          equipmentJson: '{}',
          amuletId: null,
          createdAt: NOW,
          updatedAt: NOW,
        },
      ]);
      ownedByTemplate.set(template.id, owned[0]!);
      teamIds.push(id);
    }
    const slots = Array.from({ length: 9 }, (_, index) => teamIds[index] ?? null);
    await repos.formations.upsert(playerId, slots, NOW);
  });
}

async function challengeStage(session: GuestSession, stageId: string) {
  return post(session, '/api/v1/campaign/challenge', { stageId });
}

describe('M0-03 condition_type=3 指定战役节点判定（TD-SRV-056）', () => {
  it('负向：反复通关第1章第1关 20 次不得推进高章 ct=3 任务；任务 5019 进度 0 且不可领奖', async () => {
    const guest = await createGuest();
    await boostRoster(guest.playerId);
    await setPlayer(guest.playerId, { level: 300, stamina: 500, copper: 1000, spirit: 500 });
    for (let i = 0; i < 20; i += 1) {
      const res = await challengeStage(guest, 'stage_1_1');
      expect(res.statusCode, res.body).toBe(200);
      const body = JSON.parse(res.body) as { battleReport: { summary: { winnerSide: string } } };
      expect(body.battleReport.summary.winnerSide).toBe('PLAYER');
    }
    // ref: quests.id=5019 condition_type=3 condition_param0=70（原版 campaigns.id=70 五丈原风云突变，troop_count=5）condition_param1=5；stages.json 第3章 chapterName=五丈原风云突变
    const q5019 = await questOf(guest, 5019);
    expect(q5019.progress).toBe(0);
    expect(q5019.status).toBe('ACTIVE');
    expect(q5019.claimable).toBe(false);
    // ref: quests.id=11 condition_type=3 condition_param0=1 condition_param1=20；原版 campaigns.id=1 troop_count=20，target stage_1_6
    const q11 = await questOf(guest, 11);
    expect(q11.progress).toBe(0);
    expect(q11.claimable).toBe(false);
    // ref: quests.id=6 condition_type=3 condition_param0=1 condition_param1=1；campaign_troops.id=1 idtroop=1 → stage_1_1，target=questTargetFromCondition(1)=1
    const q6 = await questOf(guest, 6);
    expect(q6.progress).toBe(1);
    expect(q6.status).toBe('COMPLETE');
    expect(q6.claimable).toBe(true);
    const rejected = await claim(guest, 5019);
    // ref: apps/server/src/lib/errors.ts DEFAULT_ERROR_STATUS.PREREQUISITE_NOT_MET=400（任务未达标拒绝领奖）
    expect(rejected.statusCode).toBe(400);
    expect(errCode(rejected)).toBe('PREREQUISITE_NOT_MET');
  });

  it('正向：通关目标指定关卡后 ct=3 任务立即达标且可领奖一次，重复领奖幂等拒绝', async () => {
    const guest = await createGuest();
    await boostRoster(guest.playerId);
    await setPlayer(guest.playerId, { level: 300, stamina: 500, copper: 1000, spirit: 500 });
    for (const chapter of [1, 2, 3]) {
      for (let index = 1; index <= 6; index += 1) {
        const res = await challengeStage(guest, `stage_${chapter}_${index}`);
        expect(res.statusCode, `${chapter}-${index}: ${res.body}`).toBe(200);
        const body = JSON.parse(res.body) as { battleReport: { summary: { winnerSide: string } } };
        expect(body.battleReport.summary.winnerSide).toBe('PLAYER');
      }
    }
    // ref: quests.id=5019 ct=3 p0=70 p1=5；campaign_troops campaign 70 idtroop=[1,2,3,4,5]，p1=5 为最后节点 → stage_3_6；target=questTargetFromCondition(5)=5
    const q5019 = await questOf(guest, 5019);
    expect(q5019.target).toBe(5);
    expect(q5019.progress).toBe(5);
    expect(q5019.status).toBe('COMPLETE');
    expect(q5019.claimable).toBe(true);
    // ref: quests.id=12 ct=3 p0=3 p1=2；campaign-parity-report.json chestAndBountyCampaigns "3":27（原版 campaigns.id=3 黄飞虎过五关）；未通关 stage_27_1 前必须为 0
    const q12 = await questOf(guest, 12);
    expect(q12.progress).toBe(0);
    expect(q12.status).toBe('ACTIVE');
    const first = await claim(guest, 5019);
    expect(first.statusCode, first.body).toBe(200);
    const claimed = JSON.parse(first.body) as { quest: { status: string; claimed: boolean; claimable: boolean }; rewards: unknown[] };
    expect(claimed.quest.claimed).toBe(true);
    expect(claimed.quest.status).toBe('CLAIMED');
    expect(claimed.quest.claimable).toBe(false);
    expect(claimed.rewards.length).toBeGreaterThan(0);
    const second = await claim(guest, 5019);
    expect(second.statusCode).toBe(409);
    expect(errCode(second)).toBe('EVENT_ALREADY_CLAIMED');
  });
});

describe('M0-04 ct=2/5/6/7 师门与国家捐献任务（TD-SRV-057）', () => {
  it('2001 捐献钱币：不足拒绝不扣款；足额扣 5000 铜钱并达标，领奖一次后重复领奖拒绝', async () => {
    const guest = await createGuest();
    await setPlayer(guest.playerId, { level: 50, copper: 4999, spirit: 0 });
    const poor = await donate(guest, 2001);
    expect(poor.statusCode, poor.body).toBe(400);
    expect(errCode(poor)).toBe('INSUFFICIENT_RESOURCES');
    const afterPoor = await queryRow<{ copper: number }>('SELECT copper FROM players WHERE id = ?', [guest.playerId]);
    expect(Number(afterPoor?.copper)).toBe(4999);
    expect((await questOf(guest, 2001)).progress).toBe(0);

    await setPlayer(guest.playerId, { level: 50, copper: 12000, spirit: 0 });
    const ok = await donate(guest, 2001);
    expect(ok.statusCode, ok.body).toBe(200);
    // ref: quests.id=2001 condition_type=2(cost_money param1_name=money) condition_param1=5000 向师门捐献5000钱币
    const afterOk = await queryRow<{ copper: number }>('SELECT copper FROM players WHERE id = ?', [guest.playerId]);
    expect(Number(afterOk?.copper)).toBe(7000);
    const q2001 = await questOf(guest, 2001);
    expect(q2001.target).toBe(5000);
    expect(q2001.progress).toBe(5000);
    expect(q2001.status).toBe('COMPLETE');
    expect(q2001.claimable).toBe(true);
    const first = await claim(guest, 2001);
    expect(first.statusCode, first.body).toBe(200);
    const second = await claim(guest, 2001);
    expect(second.statusCode).toBe(409);
    expect(errCode(second)).toBe('EVENT_ALREADY_CLAIMED');
  });

  it('2002/3002 灵气、2004/3004 珠宝、2005/3005 古籍 按原版资源扣减；不足拒绝；非捐献任务拒绝', async () => {
    // ref: quests.id=2002/3002 ct=7(cost_mana param1_name=mana) p1=5000 捐献灵气/进贡灵气
    for (const id of [2002, 3002]) {
      const guest = await createGuest();
      await setPlayer(guest.playerId, { level: 50, copper: 0, spirit: 5000 });
      const res = await donate(guest, id);
      expect(res.statusCode, res.body).toBe(200);
      const row = await queryRow<{ spirit: number }>('SELECT spirit FROM players WHERE id = ?', [guest.playerId]);
      expect(Number(row?.spirit)).toBe(0);
      const quest = await questOf(guest, id);
      expect(quest.progress).toBe(5000);
      expect(quest.claimable).toBe(true);
      const poorGuest = await createGuest();
      await setPlayer(poorGuest.playerId, { level: 50, copper: 0, spirit: 4999 });
      const poor = await donate(poorGuest, id);
      expect(poor.statusCode).toBe(400);
      expect(errCode(poor)).toBe('INSUFFICIENT_RESOURCES');
      expect((await questOf(poorGuest, id)).progress).toBe(0);
    }
    // ref: quests.id=2004/3004 ct=6(cost_gem param1_name=gem) p1=1；珠宝 = item_treasure_orig_14（seed p7-items-codex.json name=珠宝）
    for (const id of [2004, 3004]) {
      const guest = await createGuest();
      await setPlayer(guest.playerId, { level: 50 });
      await addInventory(guest.playerId, 'item_treasure_orig_14', 1);
      const res = await donate(guest, id);
      expect(res.statusCode, res.body).toBe(200);
      expect(await inventoryQuantity(guest.playerId, 'item_treasure_orig_14')).toBe(0);
      const quest = await questOf(guest, id);
      expect(quest.progress).toBe(1);
      expect(quest.claimable).toBe(true);
      const poorGuest = await createGuest();
      await setPlayer(poorGuest.playerId, { level: 50 });
      const poor = await donate(poorGuest, id);
      expect(poor.statusCode).toBe(400);
      expect(errCode(poor)).toBe('INSUFFICIENT_RESOURCES');
      expect((await questOf(poorGuest, id)).progress).toBe(0);
    }
    // ref: quests.id=2005/3005 ct=5(cost_relic param1_name=relic) p1=1；古籍 = item_treasure_orig_13（seed p7-items-codex.json name=文物古籍）
    for (const id of [2005, 3005]) {
      const guest = await createGuest();
      await setPlayer(guest.playerId, { level: 50 });
      await addInventory(guest.playerId, 'item_treasure_orig_13', 1);
      const res = await donate(guest, id);
      expect(res.statusCode, res.body).toBe(200);
      expect(await inventoryQuantity(guest.playerId, 'item_treasure_orig_13')).toBe(0);
      const quest = await questOf(guest, id);
      expect(quest.progress).toBe(1);
      expect(quest.claimable).toBe(true);
      const poorGuest = await createGuest();
      await setPlayer(poorGuest.playerId, { level: 50 });
      const poor = await donate(poorGuest, id);
      expect(poor.statusCode).toBe(400);
      expect(errCode(poor)).toBe('INSUFFICIENT_RESOURCES');
    }
    // ref: quests.id=5003 condition_type=66（tutorial），非捐献类任务不得走捐献入口
    const guest = await createGuest();
    await setPlayer(guest.playerId, { level: 50, copper: 100000 });
    const wrongType = await donate(guest, 5003);
    expect(wrongType.statusCode).toBe(400);
    expect(errCode(wrongType)).toBe('VALIDATION_ERROR');
    const missing = await donate(guest, 999999);
    expect(missing.statusCode).toBe(404);
    expect(errCode(missing)).toBe('NOT_FOUND');
  });
});

describe('M0-04 ct=66 教学任务六项埋点（TD-SRV-057）', () => {
  it('5003 装备强化：强化成功后 5003 达标可领奖；他人装备强化失败不推进', async () => {
    const guest = await createGuest();
    await setPlayer(guest.playerId, { level: 200, copper: 5_000_000, spirit: 500_000, gold: 1_000_000 });
    await addInventory(guest.playerId, 'item_mat_enhance_stone', 60);
    const stateRes = await app.inject({ method: 'GET', url: '/api/v1/wp10/state', headers: guest.headers });
    expect(stateRes.statusCode, stateRes.body).toBe(200);
    const state = JSON.parse(stateRes.body) as { state: { equipment: Array<{ id: string; equipmentType: number }> } };
    const weapon = state.state.equipment.find((row) => row.equipmentType === 1);
    expect(weapon).toBeDefined();
    const enchant = await post(guest, `/api/v1/equipment/${weapon!.id}/enchant`, {});
    expect(enchant.statusCode, enchant.body).toBe(200);
    // ref: quests.id=5003 condition_type=66 p0=1 desc_detail=强化装备1次
    const q5003 = await questOf(guest, 5003);
    expect(q5003.progress).toBe(1);
    expect(q5003.status).toBe('COMPLETE');
    expect(q5003.claimable).toBe(true);
    const first = await claim(guest, 5003);
    expect(first.statusCode, first.body).toBe(200);
    const second = await claim(guest, 5003);
    expect(second.statusCode).toBe(409);
    expect(errCode(second)).toBe('EVENT_ALREADY_CLAIMED');

    const other = await createGuest();
    await setPlayer(other.playerId, { level: 200, copper: 5_000_000, spirit: 500_000, gold: 1_000_000 });
    await addInventory(other.playerId, 'item_mat_enhance_stone', 60);
    const otherStateRes = await app.inject({ method: 'GET', url: '/api/v1/wp10/state', headers: other.headers });
    const otherState = JSON.parse(otherStateRes.body) as { state: { equipment: Array<{ id: string; equipmentType: number }> } };
    const otherWeapon = otherState.state.equipment.find((row) => row.equipmentType === 1)!;
    // 未成功强化过的攻击者尝试强化他人装备：越权失败且其 5003 不得推进
    const attacker = await createGuest();
    await setPlayer(attacker.playerId, { level: 200, copper: 5_000_000, spirit: 500_000, gold: 1_000_000 });
    await addInventory(attacker.playerId, 'item_mat_enhance_stone', 60);
    const foreign = await post(attacker, `/api/v1/equipment/${otherWeapon.id}/enchant`, {});
    expect(foreign.statusCode).toBeGreaterThanOrEqual(400);
    expect((await questOf(attacker, 5003)).progress).toBe(0);
  });

  it('5007 洞天探宝：探索 dongtian_1 成功后 5007 达标可领奖', async () => {
    const guest = await createGuest();
    await setPlayer(guest.playerId, { level: 80, copper: 1000, spirit: 500 });
    const explore = await post(guest, '/api/v1/p7/dongtian-grave/explore', { kind: 'dongtian', id: 'dongtian_1' });
    expect(explore.statusCode, explore.body).toBe(200);
    // ref: quests.id=5007 condition_type=66 p0=1 desc_detail=挑战1次洞天探宝
    const q5007 = await questOf(guest, 5007);
    expect(q5007.progress).toBe(1);
    expect(q5007.status).toBe('COMPLETE');
    expect(q5007.claimable).toBe(true);
    const first = await claim(guest, 5007);
    expect(first.statusCode, first.body).toBe(200);
    const second = await claim(guest, 5007);
    expect(second.statusCode).toBe(409);
    expect(errCode(second)).toBe('EVENT_ALREADY_CLAIMED');
  });

  it('5008 无限洞天：无限幻境第1层胜利后 5008 达标；未开启战斗失败不推进', async () => {
    const guest = await createGuest();
    await setPlayer(guest.playerId, { level: 300, copper: 1000, spirit: 500, gold: 500, heroLevel: 200, star: 5 });
    const started = await post(guest, '/api/v1/heaven/1/start', {});
    expect(started.statusCode, started.body).toBe(200);
    seedBox.value = 9001;
    const battle = await post(guest, '/api/v1/heaven/1/battle', {});
    expect(battle.statusCode, battle.body).toBe(200);
    const body = JSON.parse(battle.body) as { won: boolean; battleReport: { summary: { winnerSide: string } } };
    expect(body.won).toBe(true);
    expect(body.battleReport.summary.winnerSide).toBe('PLAYER');
    // ref: quests.id=5008 condition_type=66 p0=1 desc_detail=挑战1次无限洞天；原版 heavens.id=1 无限幻境 Lv.20 10层
    const q5008 = await questOf(guest, 5008);
    expect(q5008.progress).toBe(1);
    expect(q5008.status).toBe('COMPLETE');
    expect(q5008.claimable).toBe(true);
    const first = await claim(guest, 5008);
    expect(first.statusCode, first.body).toBe(200);
    const second = await claim(guest, 5008);
    expect(second.statusCode).toBe(409);
    expect(errCode(second)).toBe('EVENT_ALREADY_CLAIMED');

    const other = await createGuest();
    await setPlayer(other.playerId, { level: 300, copper: 1000, spirit: 500, gold: 500, heroLevel: 200, star: 5 });
    const notStarted = await post(other, '/api/v1/heaven/1/battle', {});
    expect(notStarted.statusCode).toBeGreaterThanOrEqual(400);
    expect((await questOf(other, 5008)).progress).toBe(0);
  });

  it('5010 排兵布阵：保存阵型成功后 5010 达标可领奖', async () => {
    const guest = await createGuest();
    const stateRes = await app.inject({ method: 'GET', url: '/api/v1/player/state', headers: guest.headers });
    expect(stateRes.statusCode, stateRes.body).toBe(200);
    const state = JSON.parse(stateRes.body) as { heroes: Array<{ id: string; isMainHero?: boolean }> };
    const hero = state.heroes.find((row) => row.isMainHero) ?? state.heroes[0];
    expect(hero).toBeDefined();
    const saved = await app.inject({
      method: 'PUT',
      url: '/api/v1/formation',
      headers: guest.headers,
      payload: { formation: [{ slot: 0, heroId: hero!.id }] } as never,
    });
    expect(saved.statusCode, saved.body).toBe(200);
    // ref: quests.id=5010 condition_type=66 p0=1 desc_detail=把将领配置到阵上
    const q5010 = await questOf(guest, 5010);
    expect(q5010.progress).toBe(1);
    expect(q5010.status).toBe('COMPLETE');
    expect(q5010.claimable).toBe(true);
    const first = await claim(guest, 5010);
    expect(first.statusCode, first.body).toBe(200);
    const second = await claim(guest, 5010);
    expect(second.statusCode).toBe(409);
    expect(errCode(second)).toBe('EVENT_ALREADY_CLAIMED');
  });

  it('5015 门派宝箱：门派贡献兑换成功后 5015 达标；贡献不足拒绝不推进', async () => {
    const guest = await createGuest();
    await setPlayer(guest.playerId, { level: 80, copper: 100_000, spirit: 500 });
    const factionRes = await app.inject({ method: 'GET', url: '/api/v1/factions', headers: guest.headers });
    expect(factionRes.statusCode, factionRes.body).toBe(200);
    const faction = JSON.parse(factionRes.body) as { drops: Array<{ id: string; factionSide: number; treasureType: number }> };
    const drop = faction.drops.find((row) => row.factionSide === 1 && row.treasureType === 18);
    expect(drop).toBeDefined();
    const contribute = await post(guest, '/api/v1/factions/exchange', { action: 'contribute', side: 1, copper: 20_000 });
    expect(contribute.statusCode, contribute.body).toBe(200);
    const exchanged = await post(guest, '/api/v1/factions/exchange', { action: 'exchange', side: 1, dropId: drop!.id });
    expect(exchanged.statusCode, exchanged.body).toBe(200);
    // ref: quests.id=5015 condition_type=66 p0=1 desc_detail=兑换1个【门派宝箱】；scenario_sections id=409 获得门派贡献后可以兑换门派宝
    const q5015 = await questOf(guest, 5015);
    expect(q5015.progress).toBe(1);
    expect(q5015.status).toBe('COMPLETE');
    expect(q5015.claimable).toBe(true);
    const first = await claim(guest, 5015);
    expect(first.statusCode, first.body).toBe(200);
    const second = await claim(guest, 5015);
    expect(second.statusCode).toBe(409);
    expect(errCode(second)).toBe('EVENT_ALREADY_CLAIMED');

    const poor = await createGuest();
    await setPlayer(poor.playerId, { level: 80, copper: 1000, spirit: 500 });
    const denied = await post(poor, '/api/v1/factions/exchange', { action: 'exchange', side: 1, dropId: drop!.id });
    expect(denied.statusCode).toBeGreaterThanOrEqual(400);
    expect((await questOf(poor, 5015)).progress).toBe(0);
  });

  it('5016 自动探索：地宫自动出征成功后 5016 达标可领奖；非法请求不推进', async () => {
    const guest = await createGuest();
    await setPlayer(guest.playerId, { level: 200, copper: 1000, spirit: 500, gold: 5000, heroLevel: 200, star: 5 });
    seedBox.value = 900001;
    const auto = await post(guest, '/api/v1/p7/dongtian-grave/grave/auto', {
      graveId: 'grave_1',
      times: 1,
      autobuy: false,
      autosell: false,
      sellblue: false,
    });
    expect(auto.statusCode, auto.body).toBe(200);
    const body = JSON.parse(auto.body) as { runtimes: number };
    expect(body.runtimes).toBeGreaterThanOrEqual(1);
    // ref: quests.id=5016 condition_type=66 p0=1 desc_detail=进行1次自动探索；scenario_sections id=316 自动探索已通关洞天副本；原版 0x345 CSGraveAuto
    const q5016 = await questOf(guest, 5016);
    expect(q5016.progress).toBe(1);
    expect(q5016.status).toBe('COMPLETE');
    expect(q5016.claimable).toBe(true);
    const first = await claim(guest, 5016);
    expect(first.statusCode, first.body).toBe(200);
    const second = await claim(guest, 5016);
    expect(second.statusCode).toBe(409);
    expect(errCode(second)).toBe('EVENT_ALREADY_CLAIMED');

    const other = await createGuest();
    await setPlayer(other.playerId, { level: 200, copper: 1000, spirit: 500, gold: 5000, heroLevel: 200, star: 5 });
    const invalid = await post(other, '/api/v1/p7/dongtian-grave/grave/auto', {
      graveId: 'grave_1',
      times: 0,
      autobuy: false,
      autosell: false,
      sellblue: false,
    });
    expect(invalid.statusCode).toBeGreaterThanOrEqual(400);
    expect((await questOf(other, 5016)).progress).toBe(0);
  });
});
