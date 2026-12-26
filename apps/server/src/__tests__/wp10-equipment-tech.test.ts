/**
 * Phase 9.5 WP10 权威服务端 E2E：
 * 配置表校验/懒加载、玄铁炼化（单件/批量/兑换）、护符开槽/神铸/兑换/拆解、
 * 法宝升级/降级/继承/制衡、宝石培养/镶嵌/套装/拆解、符石合成/装配/快速升级、
 * 1,200 节点科技树分支懒加载/前置/排队/队列扩容/CD 清除/自动结算、失败回滚与幂等。
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { getTableConfig as getPgTableConfig } from 'drizzle-orm/pg-core';
import { getTableConfig as getSqliteTableConfig } from 'drizzle-orm/sqlite-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  AuthResponseSchema,
  Wp10CatalogResponseSchema,
  Wp10EquipmentSetsResponseSchema,
  Wp10MutationResponseSchema,
  Wp10StateResponseSchema,
  Wp10TechBranchResponseSchema,
  Wp10TechBranchesResponseSchema,
  computeHeroStats,
  getArtifactAttributeBonuses,
  getUtc8SecondsOfDay,
} from '@js/shared';
import { buildApp } from '../app.js';
import { getActiveSchemaDialect, setActiveSchemaDialect } from '../db/schema.js';
import { getWp10Tables, wp10PgTables, wp10SqliteTables } from '../db/wp10-equipment-tech.schema.js';
import { createBattleUnitSnapshot } from '../domain/battle-units.js';
import { computeWp10Bonuses, loadWp10Tables } from '../services/wp10-equipment-tech.js';

const TEST_JWT_SECRET = 'wp10-equipment-tech-test-secret-0123456789abcdef';

let app: FastifyInstance;
let tempDir: string;
let clock = 1_800_000_000_000;
let nextSeedValue = 0;

interface Guest {
  token: string;
  playerId: string;
  headers: Record<string, string>;
}

async function createGuest(): Promise<Guest> {
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
  expect(res.statusCode).toBe(201);
  const auth = AuthResponseSchema.parse(JSON.parse(res.body) as unknown);
  return {
    token: auth.token,
    playerId: auth.playerId,
    headers: { authorization: `Bearer ${auth.token}` },
  };
}

/** R3-B 养成材料库存：默认给 topUp 玩家备足一份，避免旧用例因材料不足中断（消耗明细由新增用例单独断言）。 */
const DEFAULT_MATERIAL_STOCK: Record<string, number> = {
  item_mat_xuantie: 9_999,
  gem_essence: 9_999,
  gem_shard: 9_999,
  amulet: 9_999,
  rune1: 9_999,
  relic: 9_999,
};

async function seedMaterials(playerId: string, counts: Record<string, number>): Promise<void> {
  for (const [itemId, quantity] of Object.entries(counts)) {
    if (quantity <= 0) continue;
    const existing = await app.context.db.client.execute({
      sql: 'SELECT id, quantity FROM player_inventory WHERE player_id = ? AND item_id = ? AND enhance_level = 0',
      args: [playerId, itemId],
    });
    const row = existing.rows[0] as unknown as { id: unknown; quantity: unknown } | undefined;
    if (row) {
      await app.context.db.client.execute({
        sql: 'UPDATE player_inventory SET quantity = ?, updated_at = ? WHERE id = ?',
        args: [Number(row.quantity) + quantity, clock, Number(row.id)],
      });
    } else {
      await app.context.db.client.execute({
        sql: 'INSERT INTO player_inventory (player_id, item_id, quantity, enhance_level, extra_stats_json, updated_at) VALUES (?, ?, ?, 0, ?, ?)',
        args: [playerId, itemId, quantity, '{}', clock],
      });
    }
  }
}

async function materialQuantity(playerId: string, itemId: string): Promise<number> {
  const res = await app.context.db.client.execute({
    sql: 'SELECT quantity FROM player_inventory WHERE player_id = ? AND item_id = ? AND enhance_level = 0',
    args: [playerId, itemId],
  });
  const row = res.rows[0] as unknown as { quantity: unknown } | undefined;
  return row ? Number(row.quantity) : 0;
}

async function topUp(playerId: string, copper = 5_000_000, spirit = 500_000, gold = 1_000_000): Promise<void> {
  await app.context.db.client.execute({
    sql: 'UPDATE players SET copper = ?, spirit = ?, gold = ?, level = 200, vip_level = 5 WHERE id = ?',
    args: [copper, spirit, gold, playerId],
  });
  await seedMaterials(playerId, DEFAULT_MATERIAL_STOCK);
}

async function balances(playerId: string): Promise<{ copper: number; gold: number; spirit: number }> {
  const res = await app.context.db.client.execute({
    sql: 'SELECT copper, gold, spirit FROM players WHERE id = ?',
    args: [playerId],
  });
  const row = res.rows[0] as unknown as Record<string, unknown>;
  return { copper: Number(row.copper), gold: Number(row.gold), spirit: Number(row.spirit) };
}

function parseBody<T>(res: { body: string }): T {
  return JSON.parse(res.body) as T;
}

async function getState(headers: Record<string, string>) {
  const res = await app.inject({ method: 'GET', url: '/api/v1/wp10/state', headers });
  expect(res.statusCode).toBe(200);
  return Wp10StateResponseSchema.parse(parseBody(res)).state;
}

async function postMutation(
  url: string,
  headers: Record<string, string>,
  payload?: unknown,
) {
  const res = await app.inject({
    method: 'POST',
    url,
    headers,
    ...(payload !== undefined ? { payload: payload as Record<string, unknown> } : {}),
  });
  return res;
}

async function expectMutation(url: string, headers: Record<string, string>, payload?: unknown) {
  const res = await postMutation(url, headers, payload);
  expect(res.statusCode, `${url} -> ${res.body.slice(0, 300)}`).toBe(200);
  return Wp10MutationResponseSchema.parse(parseBody(res));
}

beforeAll(async () => {
  tempDir = await mkdtemp(path.join(tmpdir(), 'js-wp10-equipment-tech-'));
  app = await buildApp({
    logger: false,
    databaseUrl: `file:${path.join(tempDir, 'wp10.db')}`,
    jwtSecret: TEST_JWT_SECRET,
    now: () => clock,
    seedGenerator: () => nextSeedValue,
    heartbeatIntervalMs: 60,
  });
}, 60_000);

afterAll(async () => {
  try {
    await app.close();
  } catch {
    // ignore
  }
  await new Promise((resolve) => setTimeout(resolve, 150));
  await rm(tempDir, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
}, 60_000);

describe('WP10 双方言 Drizzle Schema', () => {
  it('SQLite 与 PostgreSQL 表列一致，且随活动方言动态切换', () => {
    const tableNames = Object.keys(wp10SqliteTables) as Array<keyof typeof wp10SqliteTables>;
    for (const key of tableNames) {
      const sqliteCfg = getSqliteTableConfig(wp10SqliteTables[key]);
      const pgCfg = getPgTableConfig(wp10PgTables[key]);
      expect(sqliteCfg.name).toMatch(/^p9_wp10_/);
      expect(pgCfg.name).toBe(sqliteCfg.name);
      expect(sqliteCfg.columns.map((column) => column.name)).toEqual(pgCfg.columns.map((column) => column.name));
    }
    const prev = getActiveSchemaDialect();
    try {
      setActiveSchemaDialect('postgres');
      expect(getWp10Tables().wp10Equipment).toBe(wp10PgTables.wp10Equipment);
      setActiveSchemaDialect('sqlite');
      expect(getWp10Tables().wp10Equipment).toBe(wp10SqliteTables.wp10Equipment);
    } finally {
      setActiveSchemaDialect(prev);
    }
  });
});

describe('WP10 未登录守卫 / 配置表 / 科技树懒加载', () => {
  it('私有写接口未登录一律 401', async () => {
    for (const url of [
      '/api/v1/wp10/state',
      '/api/v1/tech-tree/state',
      '/api/v1/tech-tree/node/1',
      '/api/v1/tech-tree/branches',
      '/api/v1/tech-tree/branch?branch=2&limit=10',
      '/api/v1/tech-tree/branch/6?offset=880&limit=60',
    ]) {
      const res = await app.inject({ method: 'GET', url });
      expect(res.statusCode).toBe(401);
    }
    const forge = await app.inject({ method: 'POST', url: '/api/v1/equipment/forge', payload: {} });
    expect(forge.statusCode).toBe(401);
    const techUp = await app.inject({ method: 'POST', url: '/api/v1/tech-tree/node/1/up', payload: {} });
    expect(techUp.statusCode).toBe(401);
  });

  it('GET /wp10/catalog 未登录 401，携带 JWT 后返回 62+ 表配置但不含 1,200 节点明细', async () => {
    // Ch.76：只读配置路由纳入登录门禁。
    const anon = await app.inject({ method: 'GET', url: '/api/v1/wp10/catalog' });
    expect(anon.statusCode).toBe(401);
    const guest = await createGuest();
    await topUp(guest.playerId);
    const res = await app.inject({ method: 'GET', url: '/api/v1/wp10/catalog', headers: guest.headers });
    expect(res.statusCode).toBe(200);
    const catalog = Wp10CatalogResponseSchema.parse(parseBody(res));
    // R3-B：护符锻造工具表已补齐（amulet_forge_tool 不再缺失）
    expect(catalog.meta.missingTables).not.toContain('amulet_forge_tool');
    expect(catalog.equipment.sets).toHaveLength(4);
    expect(catalog.equipment.specialitys).toHaveLength(160);
    expect(catalog.amulet.templates).toHaveLength(32);
    expect(catalog.amulet.forgeToolTableAvailable).toBe(true);
    expect(catalog.artifact.templates).toHaveLength(107);
    expect(catalog.artifact.attribParams).toHaveLength(5312);
    expect(catalog.gem.suits).toHaveLength(796);
    expect(catalog.rune.templates).toHaveLength(90);
    expect(catalog.tech.treeSummary.totalNodes).toBe(1200);
    expect(catalog.tech.treeSummary.totalInfos).toBe(8926);
    expect(catalog.tech.treeSummary.totalConnects).toBe(1176);
    expect(catalog.tech.treeSummary.branches.map((branch) => branch.nodeCount)).toEqual([150, 150, 900]);
    const catalogJson = JSON.stringify(catalog);
    expect(catalogJson).not.toContain('"idnode"');
    expect(catalogJson).not.toContain('"idtech_point"');
    expect(catalogJson).not.toContain('"id_ui"');
  });

  it('科技树按分支分页懒加载：匿名 401、未达 Lv.25 返回 403、达标登录后读写', async () => {
    // Ch.76 P1-3：科技树只读分支接口纳入鉴权 + WP10 等级硬锁，不再匿名回退 0 级。
    const locked = await createGuest();
    const lockedRes = await app.inject({ method: 'GET', url: '/api/v1/tech-tree/branches', headers: locked.headers });
    expect(lockedRes.statusCode).toBe(403);
    expect(lockedRes.json()).toMatchObject({
      code: 'PREREQUISITE_NOT_MET',
      details: { feature: 'wp10-equipment-tech', requiredLevel: 25, currentLevel: 1 },
    });

    const guest = await createGuest();
    await topUp(guest.playerId);
    const headers = guest.headers;

    const branchesRes = await app.inject({ method: 'GET', url: '/api/v1/tech-tree/branches', headers });
    expect(branchesRes.statusCode).toBe(200);
    const branches = Wp10TechBranchesResponseSchema.parse(parseBody(branchesRes));
    expect(branches.totalNodes).toBe(1200);
    expect(branches.branches.map((b) => b.nodeCount)).toEqual([150, 150, 900]);

    const pageRes = await app.inject({ method: 'GET', url: '/api/v1/tech-tree/branch?branch=2&limit=10', headers });
    expect(pageRes.statusCode).toBe(200);
    const page = Wp10TechBranchResponseSchema.parse(parseBody(pageRes));
    expect(page.total).toBe(150);
    expect(page.nodes).toHaveLength(10);
    expect(page.nodes[0]).toMatchObject({ id: 1, branch: 2, maxLevel: 2, prerequisiteIds: [] });
    expect(page.nodes.find((node) => node.id === 2)?.prerequisiteIds).toContain(1);

    const aliasRes = await app.inject({ method: 'GET', url: '/api/v1/tech-tree/branch/6?offset=880&limit=60', headers });
    expect(aliasRes.statusCode).toBe(200);
    const alias = Wp10TechBranchResponseSchema.parse(parseBody(aliasRes));
    expect(alias.total).toBe(900);
    expect(alias.nodes).toHaveLength(20);
  });
});

describe('WP10 完整养成闭环（单玩家事务）', () => {
  it('首次读取状态发放首发资产且重复读取幂等', async () => {
    const guest = await createGuest();
    await topUp(guest.playerId);
    const state = await getState(guest.headers);
    expect(state.equipment).toHaveLength(4);
    expect(state.amulets).toHaveLength(1);
    expect(state.artifacts).toHaveLength(1);
    expect(state.gems).toHaveLength(2);
    expect(state.runes).toHaveLength(2);
    const heroId = state.equipment.find((row) => row.equippedHeroId)?.equippedHeroId;
    expect(heroId).toBeTruthy();
    expect(state.activeSetsByHeroId[heroId!]).toEqual([1]);
    expect(state.heroicWillHeroIds).toEqual([]);
    const heroBonus = state.bonusesByHeroId[heroId!];
    expect(heroBonus?.activeSetIds).toEqual([1]);
    expect(heroBonus?.flatBonuses.some((bonus) => bonus.stat === 'ATK' && bonus.value === 300)).toBe(true);
    const again = await getState(guest.headers);
    expect(again.equipment.map((row) => row.id)).toEqual(state.equipment.map((row) => row.id));
    expect(again.amulets.map((row) => row.id)).toEqual(state.amulets.map((row) => row.id));
  });

  it('玄铁炼化（成功/失败/批量/兑换/套装查询）与服务端扣费', async () => {
    const guest = await createGuest();
    await topUp(guest.playerId);
    const state = await getState(guest.headers);
    const [eq0, eq1, eq2, eq3] = state.equipment;
    expect(eq0 && eq1 && eq2 && eq3).toBeTruthy();

    const setsRes = await app.inject({ method: 'GET', url: '/api/v1/equipment/sets', headers: guest.headers });
    expect(setsRes.statusCode).toBe(200);
    const sets = Wp10EquipmentSetsResponseSchema.parse(parseBody(setsRes));
    expect(sets.sets).toHaveLength(4);
    expect(sets.sets.find((set) => set.setId === 4)?.heroicWill).toBe(true);
    expect(sets.equippedCountBySet['1']).toBe(4);
    expect(sets.activeSetsByHeroId[eq0!.equippedHeroId!]).toEqual([1]);

    // 单件炼化：roll=0 → 必中最高权重档；锁 1 件成本 = 价 2000 + lock1 400
    nextSeedValue = 0;
    const before = await balances(guest.playerId);
    const forged = await expectMutation('/api/v1/equipment/forge', guest.headers, {
      equipmentId: eq0!.id,
      lockCount: 1,
    });
    const after = await balances(guest.playerId);
    expect(before.copper - after.copper).toBe(2400);
    expect(forged.result).toMatchObject({ success: true, chance: 10 / 32, copperCost: 2400, expGain: 20, newLevel: 1 });
    const forgedEq = forged.state.equipment.find((row) => row.id === eq0!.id);
    expect(forgedEq?.forgeLevel).toBe(1);
    expect(forgedEq?.forgeExp).toBe(20);
    expect(forgedEq?.specialityId).not.toBeNull();

    // 失败分支：roll≈1，仍累积炼化经验
    nextSeedValue = 0xffffffff;
    const failed = await expectMutation('/api/v1/equipment/forge', guest.headers, { equipmentId: eq1!.id });
    expect(failed.result).toMatchObject({ success: false, copperCost: 2200, newLevel: 0, expGain: 20 });
    expect(failed.state.equipment.find((row) => row.id === eq1!.id)?.forgeExp).toBe(20);

    // 批量炼化两件
    nextSeedValue = 0;
    const beforeBatch = await balances(guest.playerId);
    const batch = await expectMutation('/api/v1/equipment/batch-forge', guest.headers, {
      equipmentIds: [eq2!.id, eq3!.id],
    });
    const afterBatch = await balances(guest.playerId);
    expect(afterBatch.copper - beforeBatch.copper).toBe(-4400);
    expect(batch.result).toMatchObject({ count: 2, successes: 2 });

    // 卸下后玄铁兑换回收
    const unequipped = await expectMutation(`/api/v1/equipment/${eq3!.id}/equip`, guest.headers, {
      heroId: null,
    });
    expect(unequipped.state.equipment.find((row) => row.id === eq3!.id)?.equippedHeroId).toBeNull();
    const beforeExchange = await balances(guest.playerId);
    const exchanged = await expectMutation('/api/v1/equipment/forge/exchange', guest.headers, {
      equipmentId: eq3!.id,
    });
    const afterExchange = await balances(guest.playerId);
    // eq3 已炼化 1 级：price 2000 + 100 = 2100
    expect(exchanged.result).toMatchObject({ equipmentId: eq3!.id, copperGain: 2100 });
    expect(afterExchange.copper - beforeExchange.copper).toBe(2100);
    expect(exchanged.state.equipment.some((row) => row.id === eq3!.id)).toBe(false);
    // 只剩 3 件 1 套 → 套装失效
    expect(exchanged.state.activeSetsByHeroId[eq0!.equippedHeroId!] ?? []).toEqual([]);
  });

  it('护符开槽 / 神铸 / 兑换 / 穿戴 / 拆解', async () => {
    const guest = await createGuest();
    await topUp(guest.playerId);
    const state = await getState(guest.headers);
    const amulet = state.amulets[0]!;
    const heroId = state.equipment.find((row) => row.equippedHeroId)?.equippedHeroId!;
    expect(amulet.socketOpens).toBe(1);
    expect(amulet.maxSockets).toBe(4);

    const beforeOpen = await balances(guest.playerId);
    const opened = await expectMutation(`/api/v1/amulets/${amulet.id}/slot-open`, guest.headers);
    expect(await balances(guest.playerId)).toMatchObject({ copper: beforeOpen.copper - 200 });
    expect(opened.state.amulets.find((row) => row.id === amulet.id)?.socketOpens).toBe(2);
    const opened2 = await expectMutation(`/api/v1/amulets/${amulet.id}/slot-open`, guest.headers);
    expect(opened2.state.amulets.find((row) => row.id === amulet.id)?.socketOpens).toBe(3);

    const beforeForge = await balances(guest.playerId);
    const forged = await expectMutation(`/api/v1/amulets/${amulet.id}/forge`, guest.headers);
    const afterForge = await balances(guest.playerId);
    expect(beforeForge.copper - afterForge.copper).toBe(200 * 50 * 2);
    expect(forged.state.amulets.find((row) => row.id === amulet.id)?.rank).toBe(2);
    expect(forged.result).toMatchObject({ rank: 2, copperCost: 20000 });

    const exchanged = await expectMutation('/api/v1/amulets/exchange', guest.headers, { templateId: 24 });
    const newId = String(exchanged.result?.amuletId);
    expect(exchanged.state.amulets).toHaveLength(2);
    expect(exchanged.result).toMatchObject({ copperCost: 400 * 100 });

    const equipped = await expectMutation(`/api/v1/amulets/${newId}/equip`, guest.headers, { heroId });
    expect(equipped.state.amulets.find((row) => row.id === newId)?.equippedHeroId).toBe(heroId);
    // 原护符已被顶下
    expect(equipped.state.amulets.find((row) => row.id === amulet.id)?.equippedHeroId).toBeNull();
    const disassembled = await expectMutation(`/api/v1/amulets/${amulet.id}/disassemble`, guest.headers);
    expect(disassembled.state.amulets.some((row) => row.id === amulet.id)).toBe(false);
    expect(disassembled.result).toMatchObject({ copperGain: 4000 });
  });

  it('法宝升级 / 降级 / 继承 / 制衡（含冷却与回滚）', async () => {
    const guest = await createGuest();
    await topUp(guest.playerId);
    const state = await getState(guest.headers);
    const artifact = state.artifacts[0]!;

    let b = await balances(guest.playerId);
    const up1 = await expectMutation(`/api/v1/artifacts/${artifact.id}/upgrade`, guest.headers);
    let a = await balances(guest.playerId);
    expect(b.copper - a.copper).toBe(100);
    expect(b.spirit - a.spirit).toBe(5);
    expect(up1.state.artifacts.find((row) => row.id === artifact.id)?.level).toBe(2);

    b = a;
    const down = await expectMutation(`/api/v1/artifacts/${artifact.id}/downgrade`, guest.headers);
    a = await balances(guest.playerId);
    expect(a.copper - b.copper).toBe(50);
    expect(a.spirit - b.spirit).toBe(1);
    expect(down.state.artifacts.find((row) => row.id === artifact.id)?.level).toBe(1);

    await expectMutation(`/api/v1/artifacts/${artifact.id}/upgrade`, guest.headers);
    const up3 = await expectMutation(`/api/v1/artifacts/${artifact.id}/upgrade`, guest.headers);
    expect(up3.state.artifacts.find((row) => row.id === artifact.id)?.level).toBe(3);

    const exchanged = await expectMutation('/api/v1/artifacts/exchange', guest.headers, { templateId: 2 });
    const newId = String(exchanged.result?.artifactId);
    expect(exchanged.result).toMatchObject({ copperCost: 40000 });
    const upTarget = await expectMutation(`/api/v1/artifacts/${newId}/upgrade`, guest.headers);
    expect(upTarget.state.artifacts.find((row) => row.id === newId)?.level).toBe(2);

    b = await balances(guest.playerId);
    const inherited = await expectMutation(`/api/v1/artifacts/${newId}/inherit`, guest.headers, {
      sourceArtifactId: artifact.id,
    });
    a = await balances(guest.playerId);
    // 来源为 3 级：铜钱 1500 / 灵石 150
    expect(b.copper - a.copper).toBe(1500);
    expect(b.spirit - a.spirit).toBe(150);
    expect(inherited.state.artifacts.find((row) => row.id === newId)?.level).toBe(3);
    expect(inherited.state.artifacts.find((row) => row.id === artifact.id)?.level).toBe(1);

    b = await balances(guest.playerId);
    const zh = await expectMutation(`/api/v1/artifacts/${newId}/zhiheng`, guest.headers);
    a = await balances(guest.playerId);
    expect(b.gold - a.gold).toBe(2000);
    expect(zh.state.artifacts.find((row) => row.id === newId)?.zhihengCount).toBe(1);
    expect(zh.state.artifacts.find((row) => row.id === newId)?.lastZhihengAt).toBe(clock);

    // 冷却中再次制衡 → 409 且不扣金币
    const beforeBlocked = await balances(guest.playerId);
    const blocked = await postMutation(`/api/v1/artifacts/${newId}/zhiheng`, guest.headers);
    expect(blocked.statusCode).toBe(409);
    expect((await balances(guest.playerId)).gold).toBe(beforeBlocked.gold);

    // 同源继承/1 级降级 → 400
    const selfInherit = await postMutation(`/api/v1/artifacts/${newId}/inherit`, guest.headers, {
      sourceArtifactId: newId,
    });
    expect(selfInherit.statusCode).toBe(400);
    const lowDown = await postMutation(`/api/v1/artifacts/${artifact.id}/downgrade`, guest.headers);
    expect(lowDown.statusCode).toBe(409);
  });

  it('宝石培养 / 镶嵌 / 卸下 / 套装激活 / 拆解', async () => {
    const guest = await createGuest();
    await topUp(guest.playerId);
    const state = await getState(guest.headers);
    const amulet = state.amulets[0]!;
    const [gemBlue, gemYellow] = state.gems;
    expect(gemBlue && gemYellow).toBeTruthy();

    // 开第 2 个槽（当前 1 个）
    await expectMutation(`/api/v1/amulets/${amulet.id}/slot-open`, guest.headers);

    const b = await balances(guest.playerId);
    const trained = await expectMutation(`/api/v1/gems/${gemBlue!.id}/train`, guest.headers);
    const a = await balances(guest.playerId);
    expect(b.copper - a.copper).toBe(500);
    expect(trained.state.gems.find((row) => row.id === gemBlue!.id)).toMatchObject({ level: 1, exp: 5 });
    expect(trained.result).toMatchObject({ copperCost: 500, expGain: 5, levelsGained: 0 });

    // 未开槽位 → 400
    const locked = await postMutation(`/api/v1/gems/${gemBlue!.id}/swap`, guest.headers, {
      amuletId: amulet.id,
      socketIndex: 2,
    });
    expect(locked.statusCode).toBe(400);

    const placedBlue = await expectMutation(`/api/v1/gems/${gemBlue!.id}/swap`, guest.headers, {
      amuletId: amulet.id,
      socketIndex: 0,
    });
    expect(placedBlue.state.gems.find((row) => row.id === gemBlue!.id)).toMatchObject({
      equippedAmuletId: amulet.id,
      socketIndex: 0,
    });
    await expectMutation(`/api/v1/gems/${gemYellow!.id}/swap`, guest.headers, {
      amuletId: amulet.id,
      socketIndex: 1,
    });
    const activated = await expectMutation('/api/v1/gems/suits/activate', guest.headers, {
      amuletId: amulet.id,
      suitId: '1',
    });
    expect(activated.state.amulets.find((row) => row.id === amulet.id)?.activeGemSuitId).toBe('1');
    // 套装加成已进入武将聚合
    const heroId = state.equipment.find((row) => row.equippedHeroId)?.equippedHeroId!;
    expect(activated.state.bonusesByHeroId[heroId]?.percentageBonuses.critRateBonus).toBeGreaterThan(0.1);

    // 槽位互换：蓝宝石压到黄宝石槽位 → 黄宝石被顶下
    const swapped = await expectMutation(`/api/v1/gems/${gemBlue!.id}/swap`, guest.headers, {
      amuletId: amulet.id,
      socketIndex: 1,
    });
    expect(swapped.result).toMatchObject({ swappedGemId: gemYellow!.id });
    expect(swapped.state.gems.find((row) => row.id === gemYellow!.id)?.equippedAmuletId).toBeNull();

    const unloaded = await expectMutation(`/api/v1/gems/${gemBlue!.id}/unload`, guest.headers);
    expect(unloaded.state.gems.find((row) => row.id === gemBlue!.id)?.equippedAmuletId).toBeNull();
    const beforeDis = await balances(guest.playerId);
    const disassembled = await expectMutation(`/api/v1/gems/${gemBlue!.id}/disassemble`, guest.headers);
    const afterDis = await balances(guest.playerId);
    expect(afterDis.copper - beforeDis.copper).toBe(200);
    expect(disassembled.state.gems.some((row) => row.id === gemBlue!.id)).toBe(false);
    // 已镶嵌装备的宝石不可拆解
    await expectMutation(`/api/v1/gems/${gemYellow!.id}/swap`, guest.headers, {
      amuletId: amulet.id,
      socketIndex: 0,
    });
    const blocked = await postMutation(`/api/v1/gems/${gemYellow!.id}/disassemble`, guest.headers);
    expect(blocked.statusCode).toBe(409);
  });

  it('符石二合一 / 快速升级 / 装配 / 卸载', async () => {
    const guest = await createGuest();
    await topUp(guest.playerId);
    const state = await getState(guest.headers);
    const [runeA, runeB] = state.runes;
    expect(runeA && runeB).toBeTruthy();
    const heroId = state.equipment.find((row) => row.equippedHeroId)?.equippedHeroId!;

    // 两枚初始符石同类型同阶（type1 rank1）
    const unequipA = await expectMutation(`/api/v1/runes/${runeA!.id}/unequip`, guest.headers);
    expect(unequipA.state.runes.find((row) => row.id === runeA!.id)?.equippedHeroId).toBeNull();
    await expectMutation(`/api/v1/runes/${runeB!.id}/unequip`, guest.headers);

    const before = await balances(guest.playerId);
    const fused = await expectMutation(`/api/v1/runes/${runeA!.id}/fuse`, guest.headers, {
      materialRuneIds: [runeB!.id],
    });
    const after = await balances(guest.playerId);
    expect(before.copper - after.copper).toBe(1000);
    expect(before.spirit - after.spirit).toBe(100);
    const newRuneId = String(fused.result?.runeId);
    expect(fused.result).toMatchObject({ runeType: 1, rank: 2 });
    expect(fused.state.runes).toHaveLength(1);
    expect(fused.state.runes.find((row) => row.id === newRuneId)).toMatchObject({
      rank: 2,
      runeType: 1,
      equippedHeroId: null,
    });

    const beforeUp = await balances(guest.playerId);
    const rapid = await expectMutation(`/api/v1/runes/${newRuneId}/rapid-up`, guest.headers, { targetRank: 4 });
    const afterUp = await balances(guest.playerId);
    expect(beforeUp.copper - afterUp.copper).toBe(3500);
    expect(beforeUp.spirit - afterUp.spirit).toBe(350);
    expect(rapid.state.runes.find((row) => row.id === newRuneId)).toMatchObject({ rank: 4 });

    const equipped = await expectMutation(`/api/v1/runes/${newRuneId}/equip`, guest.headers, {
      heroId,
      slotIndex: 5,
    });
    expect(equipped.state.runes.find((row) => row.id === newRuneId)).toMatchObject({
      equippedHeroId: heroId,
      slotIndex: 5,
    });
    const invalid = await postMutation(`/api/v1/runes/${newRuneId}/rapid-up`, guest.headers, { targetRank: 3 });
    expect(invalid.statusCode).toBe(400);
    // 同阶材料不足/跨阶合成失败
    const missing = await postMutation(`/api/v1/runes/${newRuneId}/fuse`, guest.headers, {
      materialRuneIds: ['not-exist'],
    });
    expect(missing.statusCode).toBe(404);
  });

  it('科技树研究 / 前置 / 排队 / 队列扩容 / CD 清除 / 到期自动结算', async () => {
    const guest = await createGuest();
    await topUp(guest.playerId);
    const b0 = await balances(guest.playerId);
    const first = await expectMutation('/api/v1/tech-tree/node/1/up', guest.headers, {});
    const b1 = await balances(guest.playerId);
    expect(b0.copper - b1.copper).toBe(10000);
    expect(first.state.techNodes['1']).toBe(1);
    expect(first.result).toMatchObject({ kind: 'tech-up', nodeId: 1, targetLevel: 1 });

    // 2 级节点前置为节点 1：已满足
    const second = await expectMutation('/api/v1/tech-tree/node/2/up', guest.headers, {});
    expect(second.state.techNodes['2']).toBe(1);
    expect(second.state.techTotalLevels).toBe(2);
    // 节点 1（spec_attack, param 4）→ atkPct +0.04；节点 2（spec_attack, param 8）→ +0.08
    expect(second.state.techPercentageBonuses.atkPct).toBeCloseTo(0.12, 6);
    const heroId = second.state.equipment.find((row) => row.equippedHeroId)?.equippedHeroId;
    if (heroId) {
      expect(second.state.bonusesByHeroId[heroId]?.percentageBonuses.atkPct).toBeGreaterThanOrEqual(0.12);
    }

    // 排队研究节点 2 第 2 级（cd 600s）
    const queued = await expectMutation('/api/v1/tech-tree/node/2/up', guest.headers, { queue: true });
    expect(queued.state.techQueue).toHaveLength(1);
    expect(queued.state.techQueue[0]).toMatchObject({ nodeId: 2, targetLevel: 2, finishAt: clock + 600_000 });
    expect(queued.state.techNodes['2']).toBe(1);

    // 队列已满时再排队 → 409 且不扣费
    const full = await postMutation('/api/v1/tech-tree/node/3/up', guest.headers, { queue: true });
    expect(full.statusCode).toBe(409);

    const beforeBuy = await balances(guest.playerId);
    const bought = await expectMutation('/api/v1/tech-tree/queue-buy', guest.headers, {});
    const afterBuy = await balances(guest.playerId);
    expect(beforeBuy.gold - afterBuy.gold).toBe(200);
    expect(bought.state.techQueueSlots).toBe(2);
    expect(bought.state.techQueueBuys).toBe(1);

    // 再排节点 3（前置节点 2 已 1 级，满足）
    const queued2 = await expectMutation('/api/v1/tech-tree/node/3/up', guest.headers, { queue: true });
    expect(queued2.state.techQueue).toHaveLength(2);

    // CD 清除：两条 × gold_cost 5 = 10 金，立即结算全部排队研究
    const beforeClear = await balances(guest.playerId);
    const cleared = await expectMutation('/api/v1/tech-tree/cd-clear', guest.headers, {});
    const afterClear = await balances(guest.playerId);
    expect(beforeClear.gold - afterClear.gold).toBe(10);
    expect(cleared.state.techQueue).toEqual([]);
    expect(cleared.state.techNodes['2']).toBe(2);
    expect(cleared.state.techNodes['3']).toBe(1);
    expect(cleared.state.techCdClearCount).toBe(1);

    // 再次排队后靠时间到期自动结算
    const queued3 = await expectMutation('/api/v1/tech-tree/node/3/up', guest.headers, { queue: true });
    expect(queued3.state.techQueue).toHaveLength(1);
    clock += 601_000;
    const settled = await getState(guest.headers);
    expect(settled.techQueue).toEqual([]);
    expect(settled.techNodes['3']).toBe(2);

    // 节点 2 已满级（max 3? 数据 max_tech_point=3），连续研究到满级后继续 → 409
    await expectMutation('/api/v1/tech-tree/node/2/up', guest.headers, {});
    const maxed = await postMutation('/api/v1/tech-tree/node/2/up', guest.headers, {});
    expect(maxed.statusCode).toBe(409);

    // 未授权分支节点不存在 → 400/404
    const missing = await postMutation('/api/v1/tech-tree/node/999999/up', guest.headers, {});
    expect(missing.statusCode).toBe(404);
    const emptyClear = await postMutation('/api/v1/tech-tree/cd-clear', guest.headers, {});
    expect(emptyClear.statusCode).toBe(409);
  });

  it('科技树分支接口携带 Bearer Token 时返回玩家实时等级，匿名访问一律 401', async () => {
    const guest = await createGuest();
    await topUp(guest.playerId);
    const up = await expectMutation('/api/v1/tech-tree/node/1/up', guest.headers, {});
    const expectedLevel = up.state.techNodes['1'] ?? 0;
    expect(expectedLevel).toBeGreaterThan(0);

    const nodeRes = await app.inject({
      method: 'GET',
      url: '/api/v1/tech-tree/node/1',
      headers: guest.headers,
    });
    expect(nodeRes.statusCode).toBe(200);
    const nodeDetail = nodeRes.json<{ node: { id: number; branch: number; currentLevel: number } }>();
    expect(nodeDetail.node.currentLevel).toBe(expectedLevel);
    const branchId = nodeDetail.node.branch;

    const authedBranch = await app.inject({
      method: 'GET',
      url: `/api/v1/tech-tree/branch/${branchId}?limit=120`,
      headers: guest.headers,
    });
    expect(authedBranch.statusCode).toBe(200);
    const authedNode = authedBranch
      .json<{ nodes: Array<{ id: number; currentLevel: number }> }>()
      .nodes.find((node) => node.id === 1);
    expect(authedNode?.currentLevel).toBe(expectedLevel);

    const anonBranch = await app.inject({
      method: 'GET',
      url: `/api/v1/tech-tree/branch?branch=${branchId}&limit=120`,
    });
    expect(anonBranch.statusCode).toBe(401);
  });

  it('失败事务整体回滚：资源不足时不产生任何状态变更', async () => {
    const guest = await createGuest();
    // Ch.75：达到 WP10 开放等级但保留默认（资源不足）余额，验证事务回滚。
    await app.context.db.client.execute({
      sql: 'UPDATE players SET level = 200 WHERE id = ?',
      args: [guest.playerId],
    });
    const state = await getState(guest.headers);
    const eq = state.equipment[0]!;
    const before = await getState(guest.headers);
    const forge = await postMutation('/api/v1/equipment/forge', guest.headers, { equipmentId: eq.id });
    expect(forge.statusCode).toBe(400);
    const after = await getState(guest.headers);
    expect(after.equipment.find((row) => row.id === eq.id)).toEqual(before.equipment.find((row) => row.id === eq.id));
    expect(after.equipment).toHaveLength(before.equipment.length);

    const tech = await postMutation('/api/v1/tech-tree/node/1/up', guest.headers, {});
    expect(tech.statusCode).toBe(400);
    const afterTech = await getState(guest.headers);
    expect(afterTech.techNodes).toEqual({});

    // 批量炼化第二件失败 → 第一件也必须回滚
    await topUp(guest.playerId, 2000, 0, 0);
    const batch = await postMutation('/api/v1/equipment/batch-forge', guest.headers, {
      equipmentIds: [state.equipment[0]!.id, state.equipment[1]!.id],
    });
    expect(batch.statusCode).toBe(400);
    const afterBatch = await getState(guest.headers);
    expect(afterBatch.equipment.find((row) => row.id === state.equipment[0]!.id)?.forgeLevel).toBe(0);
    expect((await balances(guest.playerId)).copper).toBe(2000);
  });
});

describe('WP10 战斗/属性接入', () => {
  it('4 件英雄意志 → heroicWill 聚合 + BattleUnitSnapshot.fatalGuardOnce', async () => {
    const tables = app.context.tables;
    const wp10Tables = await loadWp10Tables(tables.dir);
    const hero = tables.heroes[0]!;
    const now = 1;
    const base = {
      playerId: 'p',
      kind: 'EQUIPMENT' as const,
      slot: 'WEAPON',
      equipmentType: 1,
      quality: 4,
      rank: 2,
      forgeLevel: 0,
      forgeExp: 0,
      enhanceLevel: 0,
      locked: false,
      createdAt: now,
      updatedAt: now,
    };
    const equipment = ['WEAPON', 'ARMOR', 'SOUL', 'GUARD_SOUL'].map((slot, index) => ({
      ...base,
      id: `e${index}`,
      templateId: `t${index}`,
      name: `装备${index}`,
      slot,
      setId: 4,
      specialityId: null,
      equippedHeroId: 'hero_1',
      locked: false,
    }));
    const bonus = computeWp10Bonuses(wp10Tables, {
        heroIds: ['hero_1'],
        equipment: equipment as never,
        amulets: [],
        artifacts: [],
        gems: [],
        runes: [],
        techLevels: {},
      });
    expect(bonus.heroicWillHeroIds).toEqual(['hero_1']);
    expect(bonus.bonusesByHeroId.get('hero_1')?.heroicWill).toBe(true);

    const stats = computeHeroStats({ hero, level: 1, star: 1 });
    const unit = createBattleUnitSnapshot({
      id: 'hero_1',
      side: 'PLAYER',
      slot: 0,
      hero,
      stats,
      tables,
      fatalGuardOnce: true,
    });
    expect(unit.fatalGuardOnce).toBe(true);
  });

  it('法宝自身词条按等级累加接入 bonusesByHeroId（flat ATK/DEF/HP + 百分比暴击/命中/闪避）', async () => {
    const guest = await createGuest();
    await topUp(guest.playerId);
    const state = await getState(guest.headers);
    const heroId = state.equipment.find((row) => row.equippedHeroId)?.equippedHeroId;
    expect(heroId).toBeTruthy();
    const artifact = state.artifacts[0]!;
    expect(artifact.templateId).toBe(1); // 首发法宝：神机锦囊
    expect(artifact.level).toBe(1);

    const flatOf = (bonus: { flatBonuses: ReadonlyArray<{ stat: string; value: number }> } | undefined) =>
      Object.fromEntries((bonus?.flatBonuses ?? []).map((entry) => [entry.stat, entry.value])) as Record<string, number>;

    // 1 级：只有 spec1=4076（特殊效果 ID）→ 不产生任何数值加成（仅保留首发套装等既有加成作为基线）
    const equipped = await expectMutation(`/api/v1/artifacts/${artifact.id}/equip`, guest.headers, { heroId });
    expect(equipped.state.artifacts.find((row) => row.id === artifact.id)?.equippedHeroId).toBe(heroId);
    const baseBonus = equipped.state.bonusesByHeroId[heroId!]!;
    const baseFlat = flatOf(baseBonus);
    const baseCrit = baseBonus.percentageBonuses.critRateBonus;
    const baseDodge = baseBonus.percentageBonuses.dodgeRateBonus;
    const baseAtkPct = baseBonus.percentageBonuses.atkPct;
    const baseDefPct = baseBonus.percentageBonuses.defPct;
    const baseHpPct = baseBonus.percentageBonuses.hpPct;

    // 逐级升到 8 级：2 级 spec_attack=400 → ATK+400；3 级 spec_defence=400 → DEF+400；
    // 4 级 spec_spell=400 → ATK 再 +400；5/6/7 级 hit/dodge/crit 各 10 → 暴击率+0.1、闪避+0.1、暴击率再+0.1；
    // 8 级 spec1=4078（特殊效果 ID）忽略，数值不变
    const expected: Array<{ level: number; atk: number; def: number; crit: number; dodge: number }> = [
      { level: 2, atk: 400, def: 0, crit: 0, dodge: 0 },
      { level: 3, atk: 400, def: 400, crit: 0, dodge: 0 },
      { level: 4, atk: 800, def: 400, crit: 0, dodge: 0 },
      { level: 5, atk: 800, def: 400, crit: 0.1, dodge: 0 },
      { level: 6, atk: 800, def: 400, crit: 0.1, dodge: 0.1 },
      { level: 7, atk: 800, def: 400, crit: 0.2, dodge: 0.1 },
      { level: 8, atk: 800, def: 400, crit: 0.2, dodge: 0.1 },
    ];
    let last = equipped;
    for (const step of expected) {
      last = await expectMutation(`/api/v1/artifacts/${artifact.id}/upgrade`, guest.headers);
      expect(last.state.artifacts.find((row) => row.id === artifact.id)?.level).toBe(step.level);
      const bonus = last.state.bonusesByHeroId[heroId!]!;
      const flat = flatOf(bonus);
      expect(flat.ATK ?? 0, `L${step.level} ATK`).toBe((baseFlat.ATK ?? 0) + step.atk);
      expect(flat.DEF ?? 0, `L${step.level} DEF`).toBe((baseFlat.DEF ?? 0) + step.def);
      expect(flat.HP ?? 0, `L${step.level} HP`).toBe(baseFlat.HP ?? 0);
      expect(bonus.percentageBonuses.critRateBonus, `L${step.level} critRateBonus`).toBeCloseTo(baseCrit + step.crit, 6);
      expect(bonus.percentageBonuses.dodgeRateBonus, `L${step.level} dodgeRateBonus`).toBeCloseTo(baseDodge + step.dodge, 6);
      // 法宝词条不走百分比攻击/防御/生命
      expect(bonus.percentageBonuses.atkPct).toBe(baseAtkPct);
      expect(bonus.percentageBonuses.defPct).toBe(baseDefPct);
      expect(bonus.percentageBonuses.hpPct).toBe(baseHpPct);
    }

    // 战力单一管道：同一武将在 computeHeroStats 带入 WP10 加成后，相对「仅套装基线」ATK +800 / DEF +400 / 暴击率 +0.2
    const tables = app.context.tables;
    const heroRes = await app.context.db.client.execute({
      sql: 'SELECT template_id FROM player_heroes WHERE id = ?',
      args: [heroId!],
    });
    const heroTemplateId = String((heroRes.rows[0] as unknown as Record<string, unknown>).template_id);
    const hero = tables.heroes.find((row) => row.id === heroTemplateId);
    expect(hero).toBeTruthy();
    const baseline = computeHeroStats({
      hero: hero!,
      level: 1,
      star: 1,
      equipmentBonuses: baseBonus.flatBonuses,
      percentageBonuses: baseBonus.percentageBonuses,
    });
    const bonus = last.state.bonusesByHeroId[heroId!]!;
    const withArtifact = computeHeroStats({
      hero: hero!,
      level: 1,
      star: 1,
      equipmentBonuses: bonus.flatBonuses,
      percentageBonuses: bonus.percentageBonuses,
    });
    expect(withArtifact.atk - baseline.atk).toBe(800);
    expect(withArtifact.def - baseline.def).toBe(400);
    expect(Number((withArtifact.critRate - baseline.critRate).toFixed(4))).toBe(0.2);
  });

  it('法宝词条累加口径：多行同属性累加、无对应字段词条忽略、减伤受 95% 上限约束', async () => {
    const wp10Tables = await loadWp10Tables(app.context.tables.dir);

    // 焦尾七弦琴（模板 2）24 级：
    // spec_spell 600+600+800+800+1000+1000=4800 → ATK；spec_defence 800+800+1200=2800 → DEF；
    // spec_hit/spec_dodge/spec_crit 各 10×3=30 → critRateBonus 0.3+0.3、dodgeRateBonus 0.3；spec1/spec2 为效果 ID 忽略
    const tpl2 = getArtifactAttributeBonuses(wp10Tables, 2, 24);
    expect(tpl2.totals.spec_spell).toBe(4800);
    expect(tpl2.totals.spec_defence).toBe(2800);
    expect(tpl2.totals.spec_hit).toBe(30);
    expect(tpl2.totals.spec2).toBe(10136 + 10138 + 10140);
    expect(tpl2.flatBonuses).toEqual([
      { stat: 'ATK', value: 4800 },
      { stat: 'DEF', value: 2800 },
    ]);
    expect(tpl2.percentageBonuses.critRateBonus).toBeCloseTo(0.6, 6);
    expect(tpl2.percentageBonuses.dodgeRateBonus).toBeCloseTo(0.3, 6);
    expect(tpl2.percentageBonuses.atkPct ?? 0).toBe(0);

    // 等级截断：21 级只统计 level<=21 的行（spell 600+600+800+800+1000=3800；defence 800+800=1600）
    const tpl2At21 = getArtifactAttributeBonuses(wp10Tables, 2, 21);
    expect(tpl2At21.totals.spec_spell).toBe(3800);
    expect(tpl2At21.totals.spec_defence).toBe(1600);
    expect(tpl2At21.totals.spec_hit).toBe(30);
    expect(tpl2At21.flatBonuses).toEqual([
      { stat: 'ATK', value: 3800 },
      { stat: 'DEF', value: 1600 },
    ]);

    // 韧性（模板 39）/ 先攻（模板 40）：本引擎无对应字段 → 显式忽略，不落 dmgReduction / speedPct
    const tpl39 = getArtifactAttributeBonuses(wp10Tables, 39, 24);
    expect(tpl39.totals.spec_resilience).toBe(200 + 400 + 600);
    expect(tpl39.percentageBonuses.dmgReduction ?? 0).toBe(0);
    expect(tpl39.percentageBonuses.speedPct ?? 0).toBe(0);
    const tpl40 = getArtifactAttributeBonuses(wp10Tables, 40, 24);
    expect(tpl40.totals.spec_initiative).toBe(2000 * 3);
    expect(tpl40.percentageBonuses.speedPct ?? 0).toBe(0);

    // 英勇（模板 38）→ critDamageBonus：200+400+600=1200 → +12.0；攻击/功法/防御按绝对值叠加
    const tpl38 = getArtifactAttributeBonuses(wp10Tables, 38, 24);
    expect(tpl38.percentageBonuses.critDamageBonus).toBeCloseTo(12, 6);
    expect(tpl38.flatBonuses).toEqual([
      { stat: 'ATK', value: 1200 + 1200 + 1400 + 1200 + 1200 + 1400 }, // spec_attack 3800 + spec_spell 3800
      { stat: 'DEF', value: 1200 + 1200 + 1400 },
    ]);

    // 极·法宝（模板 106）含两条均从 1 级起算的词条轨（40 行 + 32 行），累加口径下两条轨的 level<=7 行全部计入：
    // 轨一 L1-L7：attack 1000 / defence 1800 / spell 1800 / hp 400000 / crit_reduce 10 / hit 10 / protection 4
    // 轨二 L1-L7：attack 1600 / defence 3000 / spell 3000 / hp 600000 / crit_reduce 20 / attack 2000 / defence 3400
    const tpl106At7 = getArtifactAttributeBonuses(wp10Tables, 106, 7);
    expect(tpl106At7.flatBonuses).toEqual([
      { stat: 'ATK', value: 1000 + 1800 + 1600 + 3000 + 2000 },
      { stat: 'DEF', value: 1800 + 3000 + 3400 },
      { stat: 'HP', value: 400000 + 600000 },
    ]);
    expect(tpl106At7.percentageBonuses.critRateBonus).toBeCloseTo(0.1, 6);
    expect(tpl106At7.percentageBonuses.dmgReduction).toBeCloseTo((10 + 20 + 4) / 100, 6);

    // 40 级：减伤词条累加远超 100% → 受 MAX_DAMAGE_REDUCTION(0.95) 上限约束
    const tpl106At40 = getArtifactAttributeBonuses(wp10Tables, 106, 40);
    expect(tpl106At40.percentageBonuses.dmgReduction).toBe(0.95);
    // 同 level 重复行计入累加（模板 32 在 25 级有 spec_hp=1400 与 spec_hp=1800 两行）
    const tpl32At25 = getArtifactAttributeBonuses(wp10Tables, 32, 25);
    expect(tpl32At25.totals.spec_hp).toBe(200 + 400 + 600 + 800 + 1000 + 1200 + 1400 + 1800);
  });

  it('护符自身神铸特技按阶位接入 bonusesByHeroId（S0-1：英勇→暴击伤害、闪避、兵力→HP）', async () => {
    const guest = await createGuest();
    await topUp(guest.playerId);
    const state = await getState(guest.headers);
    const heroId = state.equipment.find((row) => row.equippedHeroId)?.equippedHeroId;
    expect(heroId).toBeTruthy();
    const starterAmulet = state.amulets[0]!;
    expect(starterAmulet.templateId).toBe(4); // 首发灵龟金符：1 阶桃符、未神铸、无神铸特技
    expect(starterAmulet.specialId).toBeNull();

    const flatOf = (bonus: { flatBonuses: ReadonlyArray<{ stat: string; value: number }> } | undefined) =>
      Object.fromEntries((bonus?.flatBonuses ?? []).map((entry) => [entry.stat, entry.value])) as Record<string, number>;
    const baseline = state.bonusesByHeroId[heroId!]!;
    const baseFlat = flatOf(baseline);

    // 兑换瑞凤神符（模板 24，唯一带 amulet_specials 神铸特技的护符）；1 阶桃符尚未神铸 → 自身不加成
    const exchanged = await expectMutation('/api/v1/amulets/exchange', guest.headers, { templateId: 24 });
    const amuletId = String(exchanged.result?.amuletId);
    const equipped = await expectMutation(`/api/v1/amulets/${amuletId}/equip`, guest.headers, { heroId });
    expect(equipped.state.amulets.find((row) => row.id === amuletId)).toMatchObject({
      templateId: 24,
      rank: 1,
      specialId: null,
      equippedHeroId: heroId,
    });
    expect(equipped.state.bonusesByHeroId[heroId!]).toEqual(baseline);

    // 神铸到 2 阶金符：特技 2（极效英勇线）→ idsuit_effect2=403 spec_heroic=160 → critDamageBonus +1.6
    const forged2 = await expectMutation(`/api/v1/amulets/${amuletId}/forge`, guest.headers);
    expect(forged2.state.amulets.find((row) => row.id === amuletId)).toMatchObject({ rank: 2, specialId: 2 });
    expect(forged2.result).toMatchObject({
      kind: 'amulet-forge',
      rank: 2,
      copperCost: 40000,
      specialId: 2,
      specialEffectIds: [387, 403, 419, 435],
    });
    const bonus2 = forged2.state.bonusesByHeroId[heroId!]!;
    expect(bonus2.percentageBonuses.critDamageBonus - baseline.percentageBonuses.critDamageBonus).toBeCloseTo(1.6, 6);
    expect(flatOf(bonus2)).toEqual(baseFlat);
    expect(bonus2.percentageBonuses.dodgeRateBonus).toBeCloseTo(baseline.percentageBonuses.dodgeRateBonus, 6);

    // 3 阶玉符：特技 3（极效闪避线）→ idsuit_effect3=418 spec_dodge=9 → dodgeRateBonus +0.09，英勇线不再生效
    const forged3 = await expectMutation(`/api/v1/amulets/${amuletId}/forge`, guest.headers);
    expect(forged3.result).toMatchObject({
      kind: 'amulet-forge',
      rank: 3,
      copperCost: 60000,
      specialId: 3,
      specialEffectIds: [386, 402, 418, 434],
    });
    const bonus3 = forged3.state.bonusesByHeroId[heroId!]!;
    expect(bonus3.percentageBonuses.dodgeRateBonus - baseline.percentageBonuses.dodgeRateBonus).toBeCloseTo(0.09, 6);
    expect(bonus3.percentageBonuses.critDamageBonus).toBeCloseTo(baseline.percentageBonuses.critDamageBonus, 6);

    // 4 阶秘符：特技 4（极效兵力线）→ idsuit_effect4=569 spec_hp=1600 → HP +1600，闪避线不再生效
    const forged4 = await expectMutation(`/api/v1/amulets/${amuletId}/forge`, guest.headers);
    expect(forged4.result).toMatchObject({
      kind: 'amulet-forge',
      rank: 4,
      copperCost: 80000,
      specialId: 4,
      specialEffectIds: [554, 559, 564, 569],
    });
    const bonus4 = forged4.state.bonusesByHeroId[heroId!]!;
    expect(flatOf(bonus4).HP ?? 0).toBe((baseFlat.HP ?? 0) + 1600);
    expect(flatOf(bonus4).ATK ?? 0).toBe(baseFlat.ATK ?? 0);
    expect(bonus4.percentageBonuses.dodgeRateBonus).toBeCloseTo(baseline.percentageBonuses.dodgeRateBonus, 6);

    // 已到最高阶位（4 阶）→ 409 且不扣费
    const beforeMaxed = await balances(guest.playerId);
    const maxed = await postMutation(`/api/v1/amulets/${amuletId}/forge`, guest.headers);
    expect(maxed.statusCode).toBe(409);
    expect((await balances(guest.playerId)).copper).toBe(beforeMaxed.copper);

    // 战力单一管道：computeHeroStats 中 2 阶暴击伤害 +1.6、4 阶 HP +1600 均真实生效
    const tables = app.context.tables;
    const heroRes = await app.context.db.client.execute({
      sql: 'SELECT template_id FROM player_heroes WHERE id = ?',
      args: [heroId!],
    });
    const heroTemplateId = String((heroRes.rows[0] as unknown as Record<string, unknown>).template_id);
    const hero = tables.heroes.find((row) => row.id === heroTemplateId);
    expect(hero).toBeTruthy();
    const baselineStats = computeHeroStats({
      hero: hero!,
      level: 1,
      star: 1,
      equipmentBonuses: baseline.flatBonuses,
      percentageBonuses: baseline.percentageBonuses,
    });
    const stats2 = computeHeroStats({
      hero: hero!,
      level: 1,
      star: 1,
      equipmentBonuses: bonus2.flatBonuses,
      percentageBonuses: bonus2.percentageBonuses,
    });
    expect(stats2.critDamage - baselineStats.critDamage).toBeCloseTo(1.6, 6);
    const stats4 = computeHeroStats({
      hero: hero!,
      level: 1,
      star: 1,
      equipmentBonuses: bonus4.flatBonuses,
      percentageBonuses: bonus4.percentageBonuses,
    });
    const hpPct = bonus4.percentageBonuses.hpPct ?? 0;
    const baseHpFlat = baseFlat.HP ?? 0;
    expect(stats4.hp).toBe(Math.max(1, Math.round((hero!.base.hp + baseHpFlat + 1600) * (1 + hpPct))));
    expect(stats4.hp).toBeGreaterThan(Math.max(1, Math.round((hero!.base.hp + baseHpFlat) * (1 + hpPct))));
    expect(stats4.atk).toBe(baselineStats.atk);
  });
});

describe('WP10 等级硬锁（Ch.75）', () => {
  it('1 级账号直调 WP10 读写路由返回 403 PREREQUISITE_NOT_MET，达到 Lv.25 后放行', async () => {
    const guest = await createGuest();
    const locked = await app.inject({ method: 'GET', url: '/api/v1/wp10/state', headers: guest.headers });
    expect(locked.statusCode).toBe(403);
    expect(locked.json()).toMatchObject({
      code: 'PREREQUISITE_NOT_MET',
      message: expect.stringContaining('Lv.25'),
      details: { feature: 'wp10-equipment-tech', requiredLevel: 25, currentLevel: 1 },
    });
    const lockedForge = await postMutation('/api/v1/equipment/forge', guest.headers, { equipmentId: 1 });
    expect(lockedForge.statusCode).toBe(403);

    await topUp(guest.playerId);
    const unlocked = await app.inject({ method: 'GET', url: '/api/v1/wp10/state', headers: guest.headers });
    expect(unlocked.statusCode).toBe(200);
  });
});

describe('R3-B 养成闭环：材料消耗 / 附魔挖矿采灵 / 宝石符石护符法宝', () => {
  /** 解锁等级与资源，但不预置任何养成材料（材料库存由各用例显式声明）。 */
  async function unlockClean(
    playerId: string,
    copper = 5_000_000,
    spirit = 500_000,
    gold = 1_000_000,
  ): Promise<void> {
    clock = 1_800_000_000_000;
    nextSeedValue = 0;
    await app.context.db.client.execute({
      sql: 'UPDATE players SET copper = ?, spirit = ?, gold = ?, level = 200, vip_level = 5 WHERE id = ?',
      args: [copper, spirit, gold, playerId],
    });
  }

  /** 把 clock 对齐到 UTC+8 当日指定秒数，用于采灵时间窗口测试。 */
  function alignUtc8Clock(targetSeconds: number): void {
    const base = 1_800_000_000_000;
    const current = getUtc8SecondsOfDay(base);
    clock = base + (targetSeconds - current) * 1000;
  }

  function flatOf(bonus: { flatBonuses: ReadonlyArray<{ stat: string; value: number }> }): Record<string, number> {
    return Object.fromEntries(bonus.flatBonuses.map((entry) => [entry.stat, entry.value]));
  }

  it('07 玄铁炼化：成功/失败/批量都扣玄铁（rank2×2），不足时 400 回滚', async () => {
    const guest = await createGuest();
    await unlockClean(guest.playerId);
    const state = await getState(guest.headers);
    const [eq0, eq1, eq2, eq3] = state.equipment;
    expect(eq0 && eq1 && eq2 && eq3).toBeTruthy();
    await seedMaterials(guest.playerId, { item_mat_xuantie: 5 });

    // 单件炼化成功：扣 2400 铜钱 + 2 玄铁
    nextSeedValue = 0;
    const before = await balances(guest.playerId);
    const forged = await expectMutation('/api/v1/equipment/forge', guest.headers, {
      equipmentId: eq0!.id,
      lockCount: 1,
    });
    expect(forged.result).toMatchObject({
      kind: 'forge',
      success: true,
      copperCost: 2400,
      newLevel: 1,
      materialId: 'item_mat_xuantie',
      materialCount: 2,
    });
    expect((await balances(guest.playerId)).copper).toBe(before.copper - 2400);
    expect(await materialQuantity(guest.playerId, 'item_mat_xuantie')).toBe(3);
    expect(forged.state.materials.item_mat_xuantie).toBe(3);

    // 单件炼化失败：同样消耗 2 玄铁
    nextSeedValue = 0xffffffff;
    const failed = await expectMutation('/api/v1/equipment/forge', guest.headers, { equipmentId: eq1!.id });
    expect(failed.result).toMatchObject({ kind: 'forge', success: false, materialId: 'item_mat_xuantie', materialCount: 2 });
    expect(await materialQuantity(guest.playerId, 'item_mat_xuantie')).toBe(1);

    // 玄铁不足（剩 1，需要 2）→ 400 INSUFFICIENT_RESOURCES，铜钱与装备均不变
    const beforePoor = await balances(guest.playerId);
    const poor = await postMutation('/api/v1/equipment/forge', guest.headers, { equipmentId: eq0!.id });
    expect(poor.statusCode).toBe(400);
    expect(poor.json()).toMatchObject({
      code: 'INSUFFICIENT_RESOURCES',
      details: { materialId: 'item_mat_xuantie', required: 2, owned: 1 },
    });
    expect((await balances(guest.playerId)).copper).toBe(beforePoor.copper);
    const afterPoor = await getState(guest.headers);
    expect(afterPoor.equipment.find((row) => row.id === eq0!.id)?.forgeExp).toBe(20);

    // 批量锻造真实生效：补 4 玄铁后批量两件 → 共扣 4 玄铁 + 4400 铜钱
    await seedMaterials(guest.playerId, { item_mat_xuantie: 4 });
    nextSeedValue = 0;
    const beforeBatch = await balances(guest.playerId);
    const batch = await expectMutation('/api/v1/equipment/batch-forge', guest.headers, {
      equipmentIds: [eq2!.id, eq3!.id],
    });
    expect(batch.result).toMatchObject({ kind: 'batch-forge', count: 2, successes: 2 });
    expect((await balances(guest.playerId)).copper).toBe(beforeBatch.copper - 4400);
    expect(await materialQuantity(guest.playerId, 'item_mat_xuantie')).toBe(1);
    expect(batch.state.equipment.find((row) => row.id === eq2!.id)?.forgeLevel).toBe(1);

    // 批量中任一件不足 → 整批回滚（玄铁只剩 1，批量两件必失败）
    const beforeBatchPoor = await balances(guest.playerId);
    const batchPoor = await postMutation('/api/v1/equipment/batch-forge', guest.headers, {
      equipmentIds: [eq2!.id, eq3!.id],
    });
    expect(batchPoor.statusCode).toBe(400);
    expect((await balances(guest.playerId)).copper).toBe(beforeBatchPoor.copper);
    expect(await materialQuantity(guest.playerId, 'item_mat_xuantie')).toBe(1);
  });

  it('08 装备附魔：+1 消耗铜钱并提升 ATK/DEF，饰品类不可附魔，跨档受玄铁炼化等级门槛限制', async () => {
    const guest = await createGuest();
    await unlockClean(guest.playerId);
    await seedMaterials(guest.playerId, { item_mat_xuantie: 50 });
    const state = await getState(guest.headers);
    const weapon = state.equipment.find((row) => row.equipmentType === 1)!;
    const armor = state.equipment.find((row) => row.equipmentType === 2)!;
    const accessory = state.equipment.find((row) => row.equipmentType !== 1 && row.equipmentType !== 2)!;
    const heroId = weapon.equippedHeroId!;
    expect(heroId).toBeTruthy();

    // 武器 +1：600 铜钱 → ATK +6
    const beforeWeapon = await balances(guest.playerId);
    const enchanted = await expectMutation(`/api/v1/equipment/${weapon.id}/enchant`, guest.headers);
    expect(enchanted.result).toMatchObject({
      kind: 'equipment-enchant',
      equipmentId: weapon.id,
      enhanceLevel: 1,
      stat: 'ATK',
      statGain: 6,
      copperCost: 600,
    });
    expect((await balances(guest.playerId)).copper).toBe(beforeWeapon.copper - 600);
    expect(enchanted.state.equipment.find((row) => row.id === weapon.id)?.enhanceLevel).toBe(1);
    // 套装 ATK 300 + 附魔 ATK 6 = 306
    expect(flatOf(enchanted.state.bonusesByHeroId[heroId]!).ATK).toBe(306);

    // 附魔 +2：1200 铜钱 → ATK 取新档位 18（不累加）→ 300 + 18 = 318
    const second = await expectMutation(`/api/v1/equipment/${weapon.id}/enchant`, guest.headers);
    expect(second.result).toMatchObject({ enhanceLevel: 2, stat: 'ATK', statGain: 18, copperCost: 1200 });
    expect(flatOf(second.state.bonusesByHeroId[heroId]!).ATK).toBe(318);

    // 盔甲 +1：400 铜钱 → DEF +4
    const armorRes = await expectMutation(`/api/v1/equipment/${armor.id}/enchant`, guest.headers);
    expect(armorRes.result).toMatchObject({ enhanceLevel: 1, stat: 'DEF', statGain: 4, copperCost: 400 });
    expect(flatOf(armorRes.state.bonusesByHeroId[heroId]!).DEF).toBe(4);

    // 饰品（兵魂/兵戎石）不可附魔 → 409 CONFLICT
    const accessoryRes = await postMutation(`/api/v1/equipment/${accessory.id}/enchant`, guest.headers);
    expect(accessoryRes.statusCode).toBe(409);
    expect(accessoryRes.json()).toMatchObject({ code: 'CONFLICT', message: expect.stringContaining('不可附魔') });

    // 跨档门槛：把武器附魔直接置为 +9（品质 2 的 10 档 require_enchant=1），炼化 0 级 → 400 PREREQUISITE_NOT_MET
    await app.context.db.client.execute({
      sql: 'UPDATE p9_wp10_player_equipment SET enhance_level = 9 WHERE id = ? AND player_id = ?',
      args: [weapon.id, guest.playerId],
    });
    const beforeGate = await balances(guest.playerId);
    const gate = await postMutation(`/api/v1/equipment/${weapon.id}/enchant`, guest.headers);
    expect(gate.statusCode).toBe(400);
    expect(gate.json()).toMatchObject({
      code: 'PREREQUISITE_NOT_MET',
      message: expect.stringContaining('玄铁炼化等级达到 1'),
      details: { requiresEnchant: 1, forgeLevel: 0, targetLevel: 10 },
    });
    expect((await balances(guest.playerId)).copper).toBe(beforeGate.copper);

    // 先玄铁炼化成功 1 次（forgeLevel 1）→ 附魔 +10 放行（费用 6000，ATK 取 +10 档 weapon_value=330）
    nextSeedValue = 0;
    const forged = await expectMutation('/api/v1/equipment/forge', guest.headers, { equipmentId: weapon.id });
    expect(forged.state.equipment.find((row) => row.id === weapon.id)?.forgeLevel).toBe(1);
    const pass = await expectMutation(`/api/v1/equipment/${weapon.id}/enchant`, guest.headers);
    expect(pass.result).toMatchObject({ enhanceLevel: 10, stat: 'ATK', statGain: 330, copperCost: 6000 });
    expect(flatOf(pass.state.bonusesByHeroId[heroId]!).ATK).toBe(300 + 330);
  });

  it('08 挖矿：灵石镐扣铜钱 / 金龙镐扣元宝，命中里程碑发放强化石', async () => {
    const guest = await createGuest();
    await unlockClean(guest.playerId);
    await getState(guest.headers);
    // 预置计数：普通挖矿 19 次、金龙镐 1 次 → 下一次分别命中 times=20（40 强化石）与 times=2（120 强化石）
    await app.context.db.client.execute({
      sql: 'INSERT INTO p9_wp10_player_enchant_state (player_id, dig_count, gold_dig_count, harvest_count, updated_at) VALUES (?, 19, 1, 0, ?)',
      args: [guest.playerId, clock],
    });

    const before = await balances(guest.playerId);
    const dug = await expectMutation('/api/v1/enchant/dig', guest.headers, { mode: 'sliver' });
    expect(dug.result).toMatchObject({
      kind: 'enchant-dig',
      mode: 'sliver',
      count: 20,
      copperCost: 200,
      goldCost: 0,
      awardCopper: 0,
      items: [{ itemId: 'item_mat_enhance_stone', count: 40 }],
    });
    expect((await balances(guest.playerId)).copper).toBe(before.copper - 200);
    expect(await materialQuantity(guest.playerId, 'item_mat_enhance_stone')).toBe(40);
    expect(dug.state.enchant.digCount).toBe(20);

    // 金龙镐：扣 70 元宝，命中 2 次里程碑 → 120 强化石
    const beforeGold = await balances(guest.playerId);
    const goldDig = await expectMutation('/api/v1/enchant/dig', guest.headers, { mode: 'gold' });
    expect(goldDig.result).toMatchObject({
      kind: 'enchant-dig',
      mode: 'gold',
      count: 2,
      copperCost: 0,
      goldCost: 70,
      items: [{ itemId: 'item_mat_enhance_stone', count: 120 }],
    });
    expect((await balances(guest.playerId)).gold).toBe(beforeGold.gold - 70);
    expect(await materialQuantity(guest.playerId, 'item_mat_enhance_stone')).toBe(160);
    expect(goldDig.state.enchant.goldDigCount).toBe(2);

    // 非里程碑次数：只扣费不发奖
    const plain = await expectMutation('/api/v1/enchant/dig', guest.headers, { mode: 'sliver' });
    expect(plain.result).toMatchObject({ count: 21, copperCost: 200, items: [], awardCopper: 0 });
    expect(await materialQuantity(guest.playerId, 'item_mat_enhance_stone')).toBe(160);
  });

  it('08 采灵：窗口外 409；强化时段产出强化石；元宝档按 harvest_golds 发放；失败档无产出', async () => {
    const guest = await createGuest();
    await unlockClean(guest.playerId);
    await getState(guest.headers);

    // UTC+8 00:16:40（1000s）不在任一 enchant_times 窗口内 → 409 CONFLICT
    alignUtc8Clock(1000);
    const outside = await postMutation('/api/v1/enchant/harvest', guest.headers);
    expect(outside.statusCode).toBe(409);
    expect(outside.json()).toMatchObject({ code: 'CONFLICT', message: '当前不在采灵时段内' });
    expect((await getState(guest.headers)).enchant.harvestCount).toBe(0);

    // 强化时段 43200..44100（id=2）：roll 0.05 → 档位 2「少量石头」，强化概率 30 → 3 颗强化石
    alignUtc8Clock(43_200);
    nextSeedValue = Math.floor(0.05 * 0x1_0000_0000);
    const buffed = await expectMutation('/api/v1/enchant/harvest', guest.headers);
    expect(buffed.result).toMatchObject({
      kind: 'enchant-harvest',
      chanceId: 2,
      name: '少量石头',
      stoneCount: 3,
      stoneItemId: 'item_mat_enhance_stone',
      gold: 0,
      isDouble: false,
      isBuffed: true,
      harvestCount: 1,
    });
    expect(await materialQuantity(guest.playerId, 'item_mat_enhance_stone')).toBe(3);
    expect(buffed.state.enchant.harvestCount).toBe(1);

    // 同窗口 roll 0.66 → 档位 8「海量石头」；强化时段 gold_chance=100 必中 → 第 2 次采灵基准元宝 15
    const beforeGold = await balances(guest.playerId);
    nextSeedValue = Math.floor(0.66 * 0x1_0000_0000);
    const goldHarvest = await expectMutation('/api/v1/enchant/harvest', guest.headers);
    expect(goldHarvest.result).toMatchObject({
      kind: 'enchant-harvest',
      chanceId: 8,
      name: '海量石头',
      stoneCount: 0,
      stoneItemId: null,
      gold: 15,
      isDouble: false,
      isBuffed: true,
      harvestCount: 2,
    });
    expect((await balances(guest.playerId)).gold).toBe(beforeGold.gold + 15);
    expect(await materialQuantity(guest.playerId, 'item_mat_enhance_stone')).toBe(3);

    // 普通窗口 [0, 900)（id=1，非强化）：roll 0.5 → 档位 6「大量石头」，非强化石头概率 8 → 未命中，无产出
    alignUtc8Clock(100);
    nextSeedValue = Math.floor(0.5 * 0x1_0000_0000);
    const failed = await expectMutation('/api/v1/enchant/harvest', guest.headers);
    expect(failed.result).toMatchObject({
      kind: 'enchant-harvest',
      chanceId: 6,
      stoneCount: 0,
      gold: 0,
      isBuffed: false,
      harvestCount: 3,
    });
    expect((await balances(guest.playerId)).gold).toBe(beforeGold.gold + 15);
  });

  it('09 宝石：合成消耗宝石精华与铜钱、培养消耗精华、分解返还宝石碎片（不足 400 回滚）', async () => {
    const guest = await createGuest();
    await unlockClean(guest.playerId);
    await getState(guest.headers);
    await seedMaterials(guest.playerId, { gem_essence: 5 });

    // 合成品质 2 宝石：5 精华 + 1000 铜钱；seed=0 → 池首 gem_templates[quality=2][0]=id 1
    nextSeedValue = 0;
    const before = await balances(guest.playerId);
    const synth = await expectMutation('/api/v1/gems/synthesize', guest.headers, { quality: 2 });
    expect(synth.result).toMatchObject({
      kind: 'gem-synthesize',
      templateId: 1,
      quality: 2,
      materialId: 'gem_essence',
      materialCount: 5,
      copperCost: 1000,
    });
    expect((await balances(guest.playerId)).copper).toBe(before.copper - 1000);
    expect(await materialQuantity(guest.playerId, 'gem_essence')).toBe(0);
    expect(synth.state.gems).toHaveLength(3);
    const newGemId = (synth.result as { gemId: string }).gemId;
    expect(synth.state.gems.find((gem) => gem.id === newGemId)).toMatchObject({
      templateId: 1,
      quality: 2,
      level: 1,
      exp: 0,
      equippedAmuletId: null,
      socketIndex: null,
    });

    // 精华不足 → 400 INSUFFICIENT_RESOURCES，铜钱不扣、宝石数量不变
    const poorBefore = await balances(guest.playerId);
    const poor = await postMutation('/api/v1/gems/synthesize', guest.headers, { quality: 2 });
    expect(poor.statusCode).toBe(400);
    expect(poor.json()).toMatchObject({
      code: 'INSUFFICIENT_RESOURCES',
      details: { materialId: 'gem_essence', required: 5, owned: 0 },
    });
    expect((await balances(guest.playerId)).copper).toBe(poorBefore.copper);
    expect((await getState(guest.headers)).gems).toHaveLength(3);

    // 培养（1 级宝石 → 档位 1）：2 精华 + 500 铜钱 → +5 经验
    await seedMaterials(guest.playerId, { gem_essence: 2 });
    const trainTarget = synth.state.gems.find((gem) => gem.id !== newGemId && gem.equippedAmuletId === null)!;
    const trainBefore = await balances(guest.playerId);
    const train = await expectMutation(`/api/v1/gems/${trainTarget.id}/train`, guest.headers, { trainId: 1 });
    expect(train.result).toMatchObject({
      kind: 'gem-train',
      gemId: trainTarget.id,
      copperCost: 500,
      expGain: 5,
      level: 1,
      exp: 5,
      levelsGained: 0,
    });
    expect((await balances(guest.playerId)).copper).toBe(trainBefore.copper - 500);
    expect(await materialQuantity(guest.playerId, 'gem_essence')).toBe(0);
    expect(train.state.materials.gem_essence ?? 0).toBe(0);

    // 分解未镶嵌的品质 2 宝石 → 宝石碎片 ×1 + 铜钱返还
    const shardBefore = await materialQuantity(guest.playerId, 'gem_shard');
    const dis = await expectMutation(`/api/v1/gems/${trainTarget.id}/disassemble`, guest.headers);
    const disResult = dis.result as { copperGain: number; materialId: string | null; materialCount: number };
    expect(disResult.materialId).toBe('gem_shard');
    expect(disResult.materialCount).toBe(1);
    expect(disResult.copperGain).toBeGreaterThan(0);
    expect(await materialQuantity(guest.playerId, 'gem_shard')).toBe(shardBefore + 1);
    expect(dis.state.gems.some((gem) => gem.id === trainTarget.id)).toBe(false);
  });

  it('10 符石：兑换/开孔/合成/快速升级均消耗符石碎片；扩展槽位需先开孔才可装配', async () => {
    const guest = await createGuest();
    await unlockClean(guest.playerId);
    await getState(guest.headers);
    // 初始需 10（兑换）+ 20（开孔）+ 5（合成）+ 10（快速升级）= 45
    await seedMaterials(guest.playerId, { rune1: 45 });
    const state0 = await getState(guest.headers);
    const [runeA, runeB] = state0.runes;
    expect(runeA && runeB).toBeTruthy();
    const heroId = state0.equipment.find((row) => row.equippedHeroId)!.equippedHeroId!;

    // 基础槽位 6：slotIndex 5 可直接装配；slotIndex 6 未开孔 → 400 PREREQUISITE_NOT_MET
    const baseEquip = await expectMutation(`/api/v1/runes/${runeA!.id}/equip`, guest.headers, {
      heroId,
      slotIndex: 5,
    });
    expect(baseEquip.result).toMatchObject({ kind: 'rune-equip', runeId: runeA!.id, slotIndex: 5 });
    const locked = await postMutation(`/api/v1/runes/${runeA!.id}/equip`, guest.headers, { heroId, slotIndex: 6 });
    expect(locked.statusCode).toBe(400);
    expect(locked.json()).toMatchObject({ code: 'PREREQUISITE_NOT_MET', message: '目标符石槽位尚未开启' });

    // 符石兑换：10 碎片 + 2000 铜钱 → 1 枚 type1 1 阶符石
    const beforeEx = await balances(guest.playerId);
    const ex = await expectMutation('/api/v1/runes/exchange', guest.headers, { runeType: 1 });
    expect(ex.result).toMatchObject({
      kind: 'rune-exchange',
      runeType: 1,
      rank: 1,
      count: 1,
      copperCost: 2000,
      materialId: 'rune1',
      materialCount: 10,
    });
    expect((await balances(guest.playerId)).copper).toBe(beforeEx.copper - 2000);
    expect(await materialQuantity(guest.playerId, 'rune1')).toBe(35);
    const exchangedRuneId = (ex.result as { runeIds: string[] }).runeIds[0]!;

    // 开孔下一槽位（slotIndex 6）：20 碎片 + 5000 铜钱
    const beforeOpen = await balances(guest.playerId);
    const open = await expectMutation('/api/v1/runes/slots/open', guest.headers, { slotIndex: 6 });
    expect(open.result).toMatchObject({
      kind: 'rune-slot-open',
      slotIndex: 6,
      openedCount: 1,
      copperCost: 5000,
      materialId: 'rune1',
      materialCount: 20,
    });
    expect(open.state.runeSlots).toEqual([6]);
    expect((await balances(guest.playerId)).copper).toBe(beforeOpen.copper - 5000);
    expect(await materialQuantity(guest.playerId, 'rune1')).toBe(15);
    // 开孔后可装配到 6 号槽位
    const equip6 = await expectMutation(`/api/v1/runes/${exchangedRuneId}/equip`, guest.headers, { heroId, slotIndex: 6 });
    expect(equip6.result).toMatchObject({ kind: 'rune-equip', runeId: exchangedRuneId, slotIndex: 6, swappedRuneId: null });

    // 非顺序开孔（下一槽位应为 7）→ 400 VALIDATION_ERROR
    const outOfOrder = await postMutation('/api/v1/runes/slots/open', guest.headers, { slotIndex: 6 });
    expect(outOfOrder.statusCode).toBe(409);
    const skip = await postMutation('/api/v1/runes/slots/open', guest.headers, { slotIndex: 5 });
    expect(skip.statusCode).toBe(400);

    // 合成（二合一）：两枚 type1 rank1 → rank2；5 碎片 + 1000 铜钱 + 100 灵石
    await expectMutation(`/api/v1/runes/${runeA!.id}/unequip`, guest.headers);
    await expectMutation(`/api/v1/runes/${runeB!.id}/unequip`, guest.headers);
    const beforeFuse = await balances(guest.playerId);
    const fused = await expectMutation(`/api/v1/runes/${runeA!.id}/fuse`, guest.headers, {
      materialRuneIds: [runeB!.id],
    });
    expect(fused.result).toMatchObject({
      kind: 'rune-fuse',
      runeType: 1,
      rank: 2,
      copperCost: 1000,
      spiritCost: 100,
      materialId: 'rune1',
      materialCount: 5,
    });
    expect(beforeFuse.copper - (await balances(guest.playerId)).copper).toBe(1000);
    expect(beforeFuse.spirit - (await balances(guest.playerId)).spirit).toBe(100);
    expect(await materialQuantity(guest.playerId, 'rune1')).toBe(10);

    // 一键升级到 4 阶：10 碎片 + 铜钱 3500 + 灵石 350
    const fusedId = (fused.result as { runeId: string }).runeId;
    const rapid = await expectMutation(`/api/v1/runes/${fusedId}/rapid-up`, guest.headers, { targetRank: 4 });
    expect(rapid.result).toMatchObject({
      kind: 'rune-rapid-up',
      runeId: fusedId,
      rank: 4,
      copperCost: 3500,
      spiritCost: 350,
      materialId: 'rune1',
      materialCount: 10,
    });
    expect(await materialQuantity(guest.playerId, 'rune1')).toBe(0);
    expect(rapid.state.runes.find((rune) => rune.id === fusedId)).toMatchObject({ rank: 4, templateId: expect.any(Number) });

    // 碎片耗尽后再兑换 → 400 INSUFFICIENT_RESOURCES，铜钱不变
    const beforeEmpty = await balances(guest.playerId);
    const empty = await postMutation('/api/v1/runes/exchange', guest.headers, { runeType: 1 });
    expect(empty.statusCode).toBe(400);
    expect(empty.json()).toMatchObject({
      code: 'INSUFFICIENT_RESOURCES',
      details: { materialId: 'rune1', required: 10, owned: 0 },
    });
    expect((await balances(guest.playerId)).copper).toBe(beforeEmpty.copper);
  });

  it('11 护符：兑换/开槽/神铸消耗护符工具，替换特技（swap）需工具×3+3000 铜钱并确定性重随机', async () => {
    const guest = await createGuest();
    await unlockClean(guest.playerId);
    await getState(guest.headers);
    // 兑换 1 + 开槽 1 + 神铸 2 + 替换 3 = 7
    await seedMaterials(guest.playerId, { amulet: 7 });

    // 兑换 templateId 24（quality 4 → 400×100=40000 铜钱）消耗 1 护符工具
    const beforeEx = await balances(guest.playerId);
    const ex = await expectMutation('/api/v1/amulets/exchange', guest.headers, { templateId: 24 });
    const amuletId = (ex.result as { amuletId: string }).amuletId;
    expect(beforeEx.copper - (await balances(guest.playerId)).copper).toBe(40000);
    expect(await materialQuantity(guest.playerId, 'amulet')).toBe(6);
    expect(ex.state.amulets.find((row) => row.id === amuletId)).toMatchObject({
      templateId: 24,
      rank: 1,
      socketOpens: 0,
    });

    // 开槽 ×1：200 铜钱 + 1 工具
    const opened = await expectMutation(`/api/v1/amulets/${amuletId}/slot-open`, guest.headers);
    expect(opened.state.amulets.find((row) => row.id === amuletId)?.socketOpens).toBe(1);
    expect(await materialQuantity(guest.playerId, 'amulet')).toBe(5);

    // 神铸 1→2 阶：400×50×2 = 40000 铜钱 + 2 工具；template 24 命中 specialId=2
    const beforeForge = await balances(guest.playerId);
    const forged = await expectMutation(`/api/v1/amulets/${amuletId}/forge`, guest.headers);
    expect(beforeForge.copper - (await balances(guest.playerId)).copper).toBe(40000);
    expect(forged.result).toMatchObject({ kind: 'amulet-forge', amuletId, rank: 2, copperCost: 40000, specialId: 2 });
    expect(await materialQuantity(guest.playerId, 'amulet')).toBe(3);
    expect(forged.state.amulets.find((row) => row.id === amuletId)).toMatchObject({ rank: 2, specialId: 2 });

    // 工具不足（剩 3 但先耗尽）→ 先换掉 1 次成功，再请求一次 400 回滚
    const beforeSwap = await balances(guest.playerId);
    nextSeedValue = 0;
    const swapped = await expectMutation(`/api/v1/amulets/${amuletId}/swap`, guest.headers);
    expect(swapped.result).toMatchObject({
      kind: 'amulet-swap',
      amuletId,
      previousSpecialId: 2,
      specialId: 1,
      copperCost: 3000,
      materialId: 'amulet',
      materialCount: 3,
    });
    expect(beforeSwap.copper - (await balances(guest.playerId)).copper).toBe(3000);
    expect(await materialQuantity(guest.playerId, 'amulet')).toBe(0);
    expect(swapped.state.amulets.find((row) => row.id === amuletId)?.specialId).toBe(1);

    // 工具耗尽 → 第二次 swap 400 INSUFFICIENT_RESOURCES，特技与铜钱不变
    const beforePoor = await balances(guest.playerId);
    const poor = await postMutation(`/api/v1/amulets/${amuletId}/swap`, guest.headers);
    expect(poor.statusCode).toBe(400);
    expect(poor.json()).toMatchObject({
      code: 'INSUFFICIENT_RESOURCES',
      details: { materialId: 'amulet', required: 3, owned: 0 },
    });
    expect((await balances(guest.playerId)).copper).toBe(beforePoor.copper);
    expect((await getState(guest.headers)).amulets.find((row) => row.id === amuletId)?.specialId).toBe(1);

    // 护符自身神铸特技仍进入战力管道（specialId=1 → 阶位 2 生效属性非空）
    const heroId = ex.state.equipment.find((row) => row.equippedHeroId)!.equippedHeroId!;
    expect(swapped.state.bonusesByHeroId[heroId]).toBeTruthy();
  });

  it('12 法宝：精魄兑换 / 锻造提升 forgeLevel 并放大词条战力 / 材料不足与满级冲突', async () => {
    const guest = await createGuest();
    await unlockClean(guest.playerId);
    await getState(guest.headers);

    // 法宝精魄兑换：2 批次 × 5000 铜钱 → 2 精魄
    const beforeBuy = await balances(guest.playerId);
    const bought = await expectMutation('/api/v1/artifacts/material/exchange', guest.headers, { count: 2 });
    expect(bought.result).toMatchObject({
      kind: 'artifact-material-exchange',
      materialId: 'relic',
      quantity: 2,
      copperCost: 10000,
    });
    expect(beforeBuy.copper - (await balances(guest.playerId)).copper).toBe(10000);
    expect(await materialQuantity(guest.playerId, 'relic')).toBe(2);

    // 兑换带 ATK 词条的法宝（template 2：ATK+600，40000 铜钱）并装备到主武将
    const ex = await expectMutation('/api/v1/artifacts/exchange', guest.headers, { templateId: 2 });
    const artifactId = (ex.result as { artifactId: string }).artifactId;
    const heroId = ex.state.equipment.find((row) => row.equippedHeroId)!.equippedHeroId!;
    const equipped = await expectMutation(`/api/v1/artifacts/${artifactId}/equip`, guest.headers, { heroId });
    // 套装 ATK 300 + 法宝词条 ATK 600 = 900
    expect(flatOf(equipped.state.bonusesByHeroId[heroId]!).ATK).toBe(900);
    const baseFlat = equipped.state.bonusesByHeroId[heroId]!.flatBonuses;
    // 与共享公式一致：forgeLevel=0 即 600，1 即 630
    const wp10Tables = await loadWp10Tables(app.context.tables.dir);
    expect(getArtifactAttributeBonuses(wp10Tables, 2, 1, 0).flatBonuses.map((b) => b.value)).toEqual([600]);
    expect(getArtifactAttributeBonuses(wp10Tables, 2, 1, 1).flatBonuses.map((b) => b.value)).toEqual([630]);

    // 锻造 0→1：2 精魄 + 1000 铜钱 → 词条 ×1.05 → ATK 300 + 630 = 930
    const beforeForge = await balances(guest.playerId);
    const forged = await expectMutation(`/api/v1/artifacts/${artifactId}/forge`, guest.headers);
    expect(forged.result).toMatchObject({
      kind: 'artifact-forge',
      artifactId,
      forgeLevel: 1,
      previousForgeLevel: 0,
      bonusPct: 5,
      materialId: 'relic',
      materialCount: 2,
      copperCost: 1000,
    });
    expect(beforeForge.copper - (await balances(guest.playerId)).copper).toBe(1000);
    expect(await materialQuantity(guest.playerId, 'relic')).toBe(0);
    expect(forged.state.artifacts.find((row) => row.id === artifactId)?.forgeLevel).toBe(1);
    expect(flatOf(forged.state.bonusesByHeroId[heroId]!).ATK).toBe(930);
    expect(flatOf(forged.state.bonusesByHeroId[heroId]!).ATK ?? 0).toBeGreaterThan(
      flatOf(equipped.state.bonusesByHeroId[heroId]!).ATK ?? 0,
    );
    expect(baseFlat.some((b) => b.stat === 'ATK')).toBe(true);

    // 精魄不足（需要 4，持有 0）→ 400 INSUFFICIENT_RESOURCES，铜钱不扣、forgeLevel 不变
    const beforePoor = await balances(guest.playerId);
    const poor = await postMutation(`/api/v1/artifacts/${artifactId}/forge`, guest.headers);
    expect(poor.statusCode).toBe(400);
    expect(poor.json()).toMatchObject({
      code: 'INSUFFICIENT_RESOURCES',
      details: { materialId: 'relic', required: 4, owned: 0 },
    });
    expect((await balances(guest.playerId)).copper).toBe(beforePoor.copper);
    expect((await getState(guest.headers)).artifacts.find((row) => row.id === artifactId)?.forgeLevel).toBe(1);

    // 满级（forgeLevel=5）→ 409 CONFLICT '法宝已达最高锻造等级'
    await app.context.db.client.execute({
      sql: 'UPDATE p9_wp10_player_artifacts SET forge_level = 5 WHERE id = ? AND player_id = ?',
      args: [artifactId, guest.playerId],
    });
    const maxed = await postMutation(`/api/v1/artifacts/${artifactId}/forge`, guest.headers);
    expect(maxed.statusCode).toBe(409);
    expect(maxed.json()).toMatchObject({ code: 'CONFLICT', message: '法宝已达最高锻造等级' });
  });
});
