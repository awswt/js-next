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
  ActivityResponseSchema,
  AuthResponseSchema,
  Wp10CatalogResponseSchema,
  Wp10EquipmentSetsResponseSchema,
  Wp10MutationResponseSchema,
  Wp10StateResponseSchema,
  Wp10TechBranchResponseSchema,
  Wp10TechBranchesResponseSchema,
  computeHeroStats,
  getArtifactAttributeBonuses,
  getEquipmentMainStatBonuses,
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
    expect(heroBonus?.flatBonuses.some((bonus) => bonus.stat === 'ATK' && bonus.value >= 300)).toBe(true);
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
    // T6A-9 原版对齐：免费降级返还累计消耗的 90%（100 铜钱 → 90，5 灵石 → 4），重置为 1 级
    expect(a.copper - b.copper).toBe(90);
    expect(a.spirit - b.spirit).toBe(4);
    expect(a.gold).toBe(b.gold);
    expect(down.state.artifacts.find((row) => row.id === artifact.id)?.level).toBe(1);
    expect(down.result).toMatchObject({
      kind: 'artifact-downgrade',
      fromLevel: 2,
      level: 1,
      useGold: false,
      goldCost: 0,
      refundCopper: 90,
      refundSpirit: 4,
    });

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

  it('T6A-9 原版对齐：法宝降级 90% / 10 元宝 100%，橙宝石摘除 10 元宝 6.5 碎片且需 ≥9 颗煌彩', async () => {
    // ---------- 法宝降级：原版 ArtifactDowngradeUI.cs + Artifact.GetCost(0, level) ----------
    const guest = await createGuest();
    await topUp(guest.playerId);
    const state = await getState(guest.headers);
    const artifact = state.artifacts[0]!;
    // 升到 3 级：累计消耗 100 + 200 = 300 铜钱，5 + 10 = 15 灵石
    await expectMutation(`/api/v1/artifacts/${artifact.id}/upgrade`, guest.headers);
    await expectMutation(`/api/v1/artifacts/${artifact.id}/upgrade`, guest.headers);

    let before = await balances(guest.playerId);
    const freeDown = await expectMutation(`/api/v1/artifacts/${artifact.id}/downgrade`, guest.headers, { useGold: false });
    let after = await balances(guest.playerId);
    // 免费档：90% → floor(300 × 0.9) = 270 铜钱，floor(15 × 0.9) = 13 灵石，不扣元宝
    expect(after.copper - before.copper).toBe(270);
    expect(after.spirit - before.spirit).toBe(13);
    expect(after.gold).toBe(before.gold);
    expect(freeDown.state.artifacts.find((row) => row.id === artifact.id)?.level).toBe(1);
    expect(freeDown.result).toMatchObject({
      kind: 'artifact-downgrade',
      fromLevel: 3,
      level: 1,
      useGold: false,
      goldCost: 0,
      refundCopper: 270,
      refundSpirit: 13,
    });

    // 再升到 2 级后走 10 元宝档：全额返还 100 铜钱 / 5 灵石
    await expectMutation(`/api/v1/artifacts/${artifact.id}/upgrade`, guest.headers);
    before = await balances(guest.playerId);
    const paidDown = await expectMutation(`/api/v1/artifacts/${artifact.id}/downgrade`, guest.headers, { useGold: true });
    after = await balances(guest.playerId);
    expect(before.gold - after.gold).toBe(10);
    expect(after.copper - before.copper).toBe(100);
    expect(after.spirit - before.spirit).toBe(5);
    expect(paidDown.state.artifacts.find((row) => row.id === artifact.id)?.level).toBe(1);
    expect(paidDown.result).toMatchObject({
      kind: 'artifact-downgrade',
      fromLevel: 2,
      level: 1,
      useGold: true,
      goldCost: 10,
      refundCopper: 100,
      refundSpirit: 5,
    });

    // 元宝不足：整事务回滚，等级保持 2 级且不返还
    await expectMutation(`/api/v1/artifacts/${artifact.id}/upgrade`, guest.headers);
    const balBeforePoor = await balances(guest.playerId);
    await app.context.db.client.execute({ sql: 'UPDATE players SET gold = 0 WHERE id = ?', args: [guest.playerId] });
    const poor = await postMutation(`/api/v1/artifacts/${artifact.id}/downgrade`, guest.headers, { useGold: true });
    expect(poor.statusCode).toBe(400);
    expect((await getState(guest.headers)).artifacts.find((row) => row.id === artifact.id)?.level).toBe(2);
    expect(await balances(guest.playerId)).toMatchObject({ copper: balBeforePoor.copper, spirit: balBeforePoor.spirit });

    // ---------- 橙宝石（煌彩）摘除：原版 AmuletUI.cs cs_remove_orange_gem ----------
    const gemsGuest = await createGuest();
    await topUp(gemsGuest.playerId);
    const insertGem = async (id: string, level: number, exp: number) => {
      await app.context.db.client.execute({
        sql: `INSERT INTO p9_wp10_player_gems (id, player_id, template_id, name, quality, level, exp, equipped_amulet_id, socket_index, created_at, updated_at)
              VALUES (?, ?, 43, '煌彩宝石', 5, ?, ?, NULL, NULL, ?, ?)`,
        args: [id, gemsGuest.playerId, level, exp, clock, clock],
      });
    };
    await insertGem('orange-1', 3, 50);
    const gemsState = await getState(gemsGuest.headers);
    const orange1 = gemsState.gems.find((row) => row.id === 'orange-1');
    // 模板 43（q5）是唯一 color=3 的煌彩模板；Lv.3 exp50 → 成长值 200 + 400 + 50 = 650
    expect(orange1).toMatchObject({ templateId: 43, quality: 5, color: 3, level: 3, exp: 50 });
    const normalGem = gemsState.gems[0]!;

    // 普通宝石不可走橙宝石摘除；煌彩宝石不可走普通拆解
    const notOrange = await postMutation(`/api/v1/gems/${normalGem.id}/remove-orange`, gemsGuest.headers, { useGold: false });
    expect(notOrange.statusCode).toBe(400);
    const orangeDisassemble = await postMutation('/api/v1/gems/orange-1/disassemble', gemsGuest.headers);
    expect(orangeDisassemble.statusCode).toBe(409);

    // 仅 1 颗煌彩 → 未达原版“持有 > 8 颗”门槛（≥9）
    const notEnough = await postMutation('/api/v1/gems/orange-1/remove-orange', gemsGuest.headers, { useGold: false });
    expect(notEnough.statusCode).toBe(400);
    expect((await getState(gemsGuest.headers)).gems.some((row) => row.id === 'orange-1')).toBe(true);

    // 补到 10 颗煌彩；orange-2、orange-3 为 Lv.2（成长值 200），其余 Lv.1（成长值 0）
    for (let index = 2; index <= 10; index += 1) {
      await insertGem(`orange-${index}`, index <= 3 ? 2 : 1, 0);
    }

    // 免费档：650 × 5 = 3250 宝石碎片，无精华、不扣元宝
    const shardsBeforeFree = await materialQuantity(gemsGuest.playerId, 'gem_shard');
    const essenceBeforeFree = await materialQuantity(gemsGuest.playerId, 'gem_essence');
    const balBeforeFree = await balances(gemsGuest.playerId);
    const removedFree = await expectMutation('/api/v1/gems/orange-1/remove-orange', gemsGuest.headers, { useGold: false });
    const balAfterFree = await balances(gemsGuest.playerId);
    expect(await materialQuantity(gemsGuest.playerId, 'gem_shard')).toBe(shardsBeforeFree + 3250);
    expect(await materialQuantity(gemsGuest.playerId, 'gem_essence')).toBe(essenceBeforeFree);
    expect(balAfterFree.gold).toBe(balBeforeFree.gold);
    expect(removedFree.state.gems.some((row) => row.id === 'orange-1')).toBe(false);
    expect(removedFree.result).toMatchObject({
      kind: 'orange-gem-remove',
      gemId: 'orange-1',
      useGold: false,
      goldCost: 0,
      growValue: 650,
      materialId: 'gem_shard',
      materialCount: 3250,
    });

    // 余 9 颗，orange-2 走 10 元宝档：200 × 6.5 = 1300 宝石碎片，扣 10 元宝
    const shardsBeforePaid = await materialQuantity(gemsGuest.playerId, 'gem_shard');
    const balBeforePaid = await balances(gemsGuest.playerId);
    const removedPaid = await expectMutation('/api/v1/gems/orange-2/remove-orange', gemsGuest.headers, { useGold: true });
    const balAfterPaid = await balances(gemsGuest.playerId);
    expect(balBeforePaid.gold - balAfterPaid.gold).toBe(10);
    expect(await materialQuantity(gemsGuest.playerId, 'gem_shard')).toBe(shardsBeforePaid + 1300);
    expect(removedPaid.result).toMatchObject({
      kind: 'orange-gem-remove',
      gemId: 'orange-2',
      useGold: true,
      goldCost: 10,
      growValue: 200,
      materialId: 'gem_shard',
      materialCount: 1300,
    });

    // 余 8 颗，低于“> 8”门槛 → 拒绝
    const blockedAgain = await postMutation('/api/v1/gems/orange-3/remove-orange', gemsGuest.headers, { useGold: false });
    expect(blockedAgain.statusCode).toBe(400);
    expect((await getState(gemsGuest.headers)).gems.some((row) => row.id === 'orange-3')).toBe(true);

    // 成长值为 0 的煌彩宝石：原版直接免费摘除，即使传 useGold=true 也不扣元宝、不返还碎片
    for (let index = 11; index <= 12; index += 1) {
      await insertGem(`orange-${index}`, 1, 0);
    }
    const balBeforeZero = await balances(gemsGuest.playerId);
    const shardsBeforeZero = await materialQuantity(gemsGuest.playerId, 'gem_shard');
    const removedZero = await expectMutation('/api/v1/gems/orange-11/remove-orange', gemsGuest.headers, { useGold: true });
    expect((await balances(gemsGuest.playerId)).gold).toBe(balBeforeZero.gold);
    expect(await materialQuantity(gemsGuest.playerId, 'gem_shard')).toBe(shardsBeforeZero);
    expect(removedZero.result).toMatchObject({
      kind: 'orange-gem-remove',
      gemId: 'orange-11',
      useGold: true,
      goldCost: 0,
      growValue: 0,
      materialCount: 0,
    });

    // 元宝不足走元宝档：拒绝且宝石保留（余 9 颗，含成长值 200 的 orange-3）
    await app.context.db.client.execute({ sql: 'UPDATE players SET gold = 0 WHERE id = ?', args: [gemsGuest.playerId] });
    const poorOrange = await postMutation('/api/v1/gems/orange-3/remove-orange', gemsGuest.headers, { useGold: true });
    expect(poorOrange.statusCode).toBe(400);
    expect((await getState(gemsGuest.headers)).gems.some((row) => row.id === 'orange-3')).toBe(true);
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

    const actBeforeFuse = ActivityResponseSchema.parse(
      (await app.inject({ method: 'GET', url: '/api/v1/activity', headers: guest.headers })).json(),
    );
    const before = await balances(guest.playerId);
    const fused = await expectMutation(`/api/v1/runes/${runeA!.id}/fuse`, guest.headers, {
      materialRuneIds: [runeB!.id],
    });
    const after = await balances(guest.playerId);
    expect(before.copper - after.copper).toBe(1000);
    expect(before.spirit - after.spirit).toBe(100);
    const newRuneId = String(fused.result?.runeId);
    expect(fused.result).toMatchObject({ runeType: 1, rank: 2 });
    // ref: 原版 activitys.json id=7 收获铭石 属神格采矿 divinityHarvest；符石合成不触发 id=7
    const actAfterFuse = ActivityResponseSchema.parse(
      (await app.inject({ method: 'GET', url: '/api/v1/activity', headers: guest.headers })).json(),
    );
    expect(actAfterFuse.tasks.find((task) => task.id === '7')?.dailyCount ?? 0).toBe(
      actBeforeFuse.tasks.find((task) => task.id === '7')?.dailyCount ?? 0,
    );
    expect(actAfterFuse.score).toBe(actBeforeFuse.score);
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
    expect(maxed.statusCode, maxed.body).toBe(409);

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

  it('08 装备附魔（对照原版 EquipmentReinforceUI / CSEquipmentEnchant_0x450）：仅武器/盔甲可附魔；按 enchant_prices[+1] 扣铜钱与强化石；不超过玩家等级；+N 属性进入战力', async () => {
    const guest = await createGuest();
    await unlockClean(guest.playerId);
    await seedMaterials(guest.playerId, { item_mat_enhance_stone: 60 });
    const state = await getState(guest.headers);
    const weapon = state.equipment.find((row) => row.equipmentType === 1)!;
    const armor = state.equipment.find((row) => row.equipmentType === 2)!;
    const accessory = state.equipment.find((row) => row.equipmentType !== 1 && row.equipmentType !== 2)!;
    expect(weapon && armor && accessory).toBeTruthy();
    const heroId = weapon.equippedHeroId!;
    expect(heroId).toBeTruthy();
    const wp10Tables = await loadWp10Tables(app.context.tables.dir);
    const mainAtk = (rows: typeof state.equipment): number => rows
      .filter((row) => row.equippedHeroId === heroId)
      .flatMap((row) => getEquipmentMainStatBonuses(wp10Tables, {
        templateId: row.templateId,
        enhanceLevel: row.enhanceLevel,
      }))
      .filter((bonus) => bonus.stat === 'ATK')
      .reduce((sum, bonus) => sum + bonus.value, 0);
    const atkBefore = flatOf(state.bonusesByHeroId[heroId]!).ATK ?? 0;
    const oldMainAtk = mainAtk(state.equipment);

    // 武器 +1：600 铜钱 + 0 强化石 → ATK +6
    const before1 = await balances(guest.playerId);
    const w1 = await expectMutation('/api/v1/equipment/' + weapon.id + '/enchant', guest.headers);
    expect(w1.result).toMatchObject({
      kind: 'equipment-enchant',
      equipmentId: weapon.id,
      enhanceLevel: 1,
      stat: 'ATK',
      statGain: 6,
      copperCost: 600,
      stoneCost: 0,
      raisedMainTemplateId: null,
    });
    expect(before1.copper - (await balances(guest.playerId)).copper).toBe(600);
    expect(w1.state.equipment.find((row) => row.id === weapon.id)?.enhanceLevel).toBe(1);
    // ref: data/tables/seed/buildings.json bld_forge level1 effects EQUIP_ENHANCE_PCT=5 → 强化成长部分 ×1.05
    expect(flatOf(w1.state.bonusesByHeroId[heroId]!).ATK ?? 0).toBeCloseTo(
      atkBefore + (mainAtk(w1.state.equipment) - oldMainAtk) * 1.05,
      6,
    );

    // 武器 +2：价格档升到 level 2 → 1200 铜钱，ATK 词条值 18（enchant_prices[level=2].weapon_value）
    const w2 = await expectMutation('/api/v1/equipment/' + weapon.id + '/enchant', guest.headers);
    expect(w2.result).toMatchObject({ kind: 'equipment-enchant', enhanceLevel: 2, statGain: 18, copperCost: 1200, stoneCost: 0 });
    // ref: data/tables/seed/buildings.json bld_forge level1 effects EQUIP_ENHANCE_PCT=5 → 强化成长部分 ×1.05
    expect(flatOf(w2.state.bonusesByHeroId[heroId]!).ATK ?? 0).toBeCloseTo(
      atkBefore + (mainAtk(w2.state.equipment) - oldMainAtk) * 1.05,
      6,
    );

    // 盔甲 +1：400 铜钱 → DEF +4
    const beforeArmor = await balances(guest.playerId);
    const a1 = await expectMutation('/api/v1/equipment/' + armor.id + '/enchant', guest.headers);
    expect(a1.result).toMatchObject({ kind: 'equipment-enchant', enhanceLevel: 1, stat: 'DEF', statGain: 4, copperCost: 400, stoneCost: 0 });
    expect(beforeArmor.copper - (await balances(guest.playerId)).copper).toBe(400);

    // 饰品（兵魂/兵戎石）不可附魔 → 409，铜钱与装备不变
    const beforeAcc = await balances(guest.playerId);
    const accRes = await postMutation('/api/v1/equipment/' + accessory.id + '/enchant', guest.headers);
    expect(accRes.statusCode).toBe(409);
    expect(accRes.json()).toMatchObject({ code: 'CONFLICT', message: '该类型装备不可附魔' });
    expect((await balances(guest.playerId)).copper).toBe(beforeAcc.copper);
    expect((await getState(guest.headers)).equipment.find((row) => row.id === accessory.id)?.enhanceLevel).toBe(0);

    // 不存在 / 不属于自己的装备 → 404 NOT_FOUND
    const missing = await postMutation('/api/v1/equipment/not-exist-equipment/enchant', guest.headers);
    expect(missing.statusCode).toBe(404);
    const otherGuest = await createGuest();
    await unlockClean(otherGuest.playerId);
    const otherState = await getState(otherGuest.headers);
    const otherWeapon = otherState.equipment.find((row) => row.equipmentType === 1)!;
    const foreign = await postMutation('/api/v1/equipment/' + otherWeapon.id + '/enchant', guest.headers);
    expect(foreign.statusCode).toBe(404);
    expect(foreign.json()).toMatchObject({ code: 'NOT_FOUND' });

    // 附魔等级不得超过玩家等级（原版 Global.character_.level 硬上限）
    await app.context.db.client.execute({ sql: 'UPDATE players SET level = 25 WHERE id = ?', args: [guest.playerId] });
    await app.context.db.client.execute({
      sql: 'UPDATE p9_wp10_player_equipment SET enhance_level = 30 WHERE id = ? AND player_id = ?',
      args: [weapon.id, guest.playerId],
    });
    const capped = await postMutation('/api/v1/equipment/' + weapon.id + '/enchant', guest.headers);
    expect(capped.statusCode).toBe(409);
    expect(capped.json()).toMatchObject({ code: 'CONFLICT', message: '附魔等级不能超过玩家等级' });
    await app.context.db.client.execute({ sql: 'UPDATE players SET level = 200 WHERE id = ?', args: [guest.playerId] });

    // 铁匠铺强化上限 = 铁匠铺等级 × maxEnhancePerForgeLevel(2)：+10→+11 需上限≥11，故 FORGE 升至 6 级（上限 12）
    // ref: data/tables/seed/game-config.json:198 maxEnhancePerForgeLevel=2；原版 enchant_prices level=11 为 up=1 升阶档
    await app.context.db.client.execute({
      sql: "UPDATE player_buildings SET level = 6 WHERE player_id = ? AND building_type = 'FORGE'",
      args: [guest.playerId],
    });
    // up=1 升阶档（level 11）：enchant_prices 行 weapon 9000 / enchant 50 / weapon_value 420，主模板由真实 main_1 升到 main_2
    await app.context.db.client.execute({
      sql: 'UPDATE p9_wp10_player_equipment SET enhance_level = 10, template_id = ? WHERE id = ? AND player_id = ?',
      args: ['main_1', weapon.id, guest.playerId],
    });
    // 强化石不足 → 400 回滚，铜钱不扣
    await app.context.db.client.execute({
      sql: 'UPDATE player_inventory SET quantity = 0 WHERE player_id = ? AND item_id = ? AND enhance_level = 0',
      args: [guest.playerId, 'item_mat_enhance_stone'],
    });
    const beforeStonePoor = await balances(guest.playerId);
    const stonePoor = await postMutation('/api/v1/equipment/' + weapon.id + '/enchant', guest.headers);
    expect(stonePoor.statusCode).toBe(400);
    expect(stonePoor.json()).toMatchObject({
      code: 'INSUFFICIENT_RESOURCES',
      details: { materialId: 'item_mat_enhance_stone', required: 50, owned: 0 },
    });
    expect((await balances(guest.playerId)).copper).toBe(beforeStonePoor.copper);
    expect((await getState(guest.headers)).equipment.find((row) => row.id === weapon.id)?.enhanceLevel).toBe(10);
    await seedMaterials(guest.playerId, { item_mat_enhance_stone: 60 });
    const beforeUp = await balances(guest.playerId);
    const up = await expectMutation('/api/v1/equipment/' + weapon.id + '/enchant', guest.headers);
    expect(up.result).toMatchObject({
      kind: 'equipment-enchant',
      enhanceLevel: 11,
      stat: 'ATK',
      statGain: 420,
      copperCost: 9000,
      stoneCost: 50,
      raisedMainTemplateId: 2,
    });
    expect(beforeUp.copper - (await balances(guest.playerId)).copper).toBe(9000);
    expect(await materialQuantity(guest.playerId, 'item_mat_enhance_stone')).toBe(10);
    const nextMain = wp10Tables.equipment_mains.find((row) => row.id === 2)!;
    const raisedRow = up.state.equipment.find((row) => row.id === weapon.id)!;
    expect(raisedRow.enhanceLevel).toBe(11);
    expect(raisedRow.templateId).toBe('main_2');
    expect(raisedRow.name).toBe(nextMain.name_fix ?? nextMain.name);
    const raisedBonuses = getEquipmentMainStatBonuses(wp10Tables, {
      templateId: raisedRow.templateId,
      enhanceLevel: raisedRow.enhanceLevel,
    });
    expect(raisedBonuses.length).toBeGreaterThan(0);
    expect(raisedBonuses.some((bonus) => bonus.value > 0)).toBe(true);

    // 超过最高价格档（enchant_prices 最大 level=110）→ 409 装备已达附魔上限
    await app.context.db.client.execute({
      sql: 'UPDATE p9_wp10_player_equipment SET enhance_level = 110 WHERE id = ? AND player_id = ?',
      args: [weapon.id, guest.playerId],
    });
    const maxed = await postMutation('/api/v1/equipment/' + weapon.id + '/enchant', guest.headers);
    expect(maxed.statusCode, maxed.body.slice(0, 300)).toBe(409);
    expect(maxed.json()).toMatchObject({ code: 'CONFLICT', message: '装备已达附魔上限' });
  });

  it('PARITY-F02：两件装备强化至 40 级累计活动任务 id11；39 级/41 级不计，领奖入账且重复领幂等', async () => {
    const guest = await createGuest();
    await unlockClean(guest.playerId);
    await seedMaterials(guest.playerId, { item_mat_enhance_stone: 500 });
    // 铁匠铺强化上限 = 铁匠铺等级 × maxEnhancePerForgeLevel(2)：本用例需强化至 40/41 级 → FORGE 21 级（上限 42）
    // ref: data/tables/seed/game-config.json:198 maxEnhancePerForgeLevel=2；原版 activity_quest_templates id=11 tips='强化两件装备至40级'
    await app.context.db.client.execute({
      sql: "UPDATE player_buildings SET level = 21 WHERE player_id = ? AND building_type = 'FORGE'",
      args: [guest.playerId],
    });
    const state = await getState(guest.headers);
    const weapon = state.equipment.find((row) => row.equipmentType === 1)!;
    const armor = state.equipment.find((row) => row.equipmentType === 2)!;
    expect(weapon && armor).toBeTruthy();

    // 负向：两件装备停在 39 级时尚未达成 id11（need_clear_times=2）
    await app.context.db.client.execute({
      sql: 'UPDATE p9_wp10_player_equipment SET enhance_level = 39 WHERE id IN (?, ?) AND player_id = ?',
      args: [weapon.id, armor.id, guest.playerId],
    });
    const actBefore = await app.inject({ method: 'GET', url: '/api/v1/activity', headers: guest.headers });
    expect(actBefore.statusCode).toBe(200);
    // ref: js-origin device/activity_quest_templates.json id=11 need_clear_times=2 tips='强化两件装备至40级'
    expect(actBefore.json().activityQuests.items.find((i: { id: number }) => i.id === 11).progress).toBe(0);
    const earlyClaim = await postMutation('/api/v1/activity/quest-templates/11/claim', guest.headers, {});
    expect(earlyClaim.statusCode).toBe(400);
    expect(earlyClaim.json().code).toBe('PREREQUISITE_NOT_MET');

    // 正向 1：武器 39→40 计 1 件
    const w40 = await expectMutation('/api/v1/equipment/' + weapon.id + '/enchant', guest.headers);
    expect(w40.result).toMatchObject({ kind: 'equipment-enchant', enhanceLevel: 40 });
    const act1 = await app.inject({ method: 'GET', url: '/api/v1/activity', headers: guest.headers });
    const item11After1 = act1.json().activityQuests.items.find((i: { id: number }) => i.id === 11);
    expect(item11After1.progress).toBe(1);
    expect(item11After1.claimable).toBe(false);

    // 负向：继续强化到 41 不再累计（仅 40 级达标计一次）
    const w41 = await expectMutation('/api/v1/equipment/' + weapon.id + '/enchant', guest.headers);
    expect(w41.result).toMatchObject({ kind: 'equipment-enchant', enhanceLevel: 41 });
    const act2 = await app.inject({ method: 'GET', url: '/api/v1/activity', headers: guest.headers });
    expect(act2.json().activityQuests.items.find((i: { id: number }) => i.id === 11).progress).toBe(1);

    // 正向 2：盔甲 39→40 计第 2 件 → 达标可领
    const a40 = await expectMutation('/api/v1/equipment/' + armor.id + '/enchant', guest.headers);
    expect(a40.result).toMatchObject({ kind: 'equipment-enchant', enhanceLevel: 40 });
    const act3 = await app.inject({ method: 'GET', url: '/api/v1/activity', headers: guest.headers });
    const item11After2 = act3.json().activityQuests.items.find((i: { id: number }) => i.id === 11);
    expect(item11After2.progress).toBe(2);
    expect(item11After2.claimable).toBe(true);

    const walletBefore = await balances(guest.playerId);
    const claim11 = await postMutation('/api/v1/activity/quest-templates/11/claim', guest.headers, {});
    expect(claim11.statusCode, claim11.body).toBe(200);
    // ref: js-origin device/activity_quest_templates.json id=11 award_type=4 award_param=100000（铜钱）
    expect(claim11.json().rewards).toEqual([{ type: 'COPPER', amount: 100000 }]);
    expect((await balances(guest.playerId)).copper).toBe(walletBefore.copper + 100000);
    const dup11 = await postMutation('/api/v1/activity/quest-templates/11/claim', guest.headers, {});
    expect(dup11.statusCode).toBe(409);
    expect((await balances(guest.playerId)).copper).toBe(walletBefore.copper + 100000);
  });

  it('08 采石（对照原版 EnchantUI / vip_templates / sc_player_refresh_fiveclock）：时段窗口、VIP 金镐次数、银镐购买上限、龙脉保护、连抽与跨天 05:00 重置', async () => {
    const guest = await createGuest();
    await unlockClean(guest.playerId);
    // 窗口外（UTC+8 00:15:00 整）全部采石接口拒绝
    alignUtc8Clock(900);
    const outsideState = await getState(guest.headers);
    expect(outsideState.enchant.inWindow).toBe(false);
    expect(outsideState.enchant.windowId).toBeUndefined();
    expect(outsideState.enchant.goldenHarvestTimes).toBe(10);
    expect(outsideState.enchant.buySilverLimit).toBe(20);
    expect(outsideState.enchant.goldPickTimes).toBe(0);
    expect(outsideState.enchant.sliverPick).toBe(1);
    for (const url of ['/api/v1/enchant/dig-sliver', '/api/v1/enchant/dig-gold']) {
      const res = await postMutation(url, guest.headers);
      expect(res.statusCode, url).toBe(409);
      expect(res.json()).toMatchObject({ code: 'CONFLICT', message: '当前不在采石时段内' });
    }
    const manyOutside = await postMutation('/api/v1/enchant/dig-gold-many', guest.headers, { times: 1 });
    expect(manyOutside.statusCode).toBe(409);
    expect(manyOutside.json()).toMatchObject({ message: '当前不在采石时段内' });

    // 非法 times / 非法兑换批次 → 400（schema 校验，先于业务）
    for (const bad of [0, -1, 151, 2.5, '3', null]) {
      const res = await postMutation('/api/v1/enchant/dig-gold-many', guest.headers, { times: bad });
      expect(res.statusCode, 'times=' + String(bad)).toBe(400);
    }
    for (const badCount of [0, -5, 100, 1.5, '2']) {
      const res = await postMutation('/api/v1/artifacts/material/exchange', guest.headers, { count: badCount });
      expect(res.statusCode, 'count=' + String(badCount)).toBe(400);
    }

    // 窗口外可购买银镐：元宝 5、银镐 +1、buySilverPick +1
    const beforeBuy = await balances(guest.playerId);
    const bought = await expectMutation('/api/v1/enchant/buy-silver-pick', guest.headers);
    expect(bought.result).toMatchObject({ kind: 'enchant-buy-silver-pick', goldCost: 5, sliverPick: 2, buySilverPick: 1, buySilverLimit: 20 });
    expect(beforeBuy.gold - (await balances(guest.playerId)).gold).toBe(5);

    // 元宝不足 → 400 INSUFFICIENT_RESOURCES
    await app.context.db.client.execute({ sql: 'UPDATE players SET gold = 4 WHERE id = ?', args: [guest.playerId] });
    const poorGold = await postMutation('/api/v1/enchant/buy-silver-pick', guest.headers);
    expect(poorGold.statusCode).toBe(400);
    expect(poorGold.json()).toMatchObject({ code: 'INSUFFICIENT_RESOURCES', details: { required: { gold: 5 } } });
    await app.context.db.client.execute({ sql: 'UPDATE players SET gold = 1000000 WHERE id = ?', args: [guest.playerId] });

    // 进入采石窗口（UTC+8 00:01:40）
    alignUtc8Clock(100);
    const inWindow = await getState(guest.headers);
    expect(inWindow.enchant.inWindow).toBe(true);
    expect(inWindow.enchant.windowId).toBe(1);
    const goldStart = (await balances(guest.playerId)).gold;

    // 银镐单抽：roll=0.05 → sliver 池 5/100 → id2 少量石头 num 3 → 强化石 ×3；sliverPick 2→1
    nextSeedValue = Math.floor(0.05 * 0x1_0000_0000);
    const sliver1 = await expectMutation('/api/v1/enchant/dig-sliver', guest.headers);
    expect(sliver1.result).toMatchObject({
      kind: 'enchant-dig-sliver',
      type: 2,
      name: '少量石头',
      stoneGain: 3,
      stoneItemId: 'item_mat_enhance_stone',
      enchantDouble: 0,
      noDragon: 1,
      sliverPick: 1,
      windowId: 1,
    });
    expect(await materialQuantity(guest.playerId, 'item_mat_enhance_stone')).toBe(3);
    expect(sliver1.state.enchant.stoneCount).toBe(3);

    // 银镐耗尽后再采 → 409
    nextSeedValue = Math.floor(0.05 * 0x1_0000_0000);
    await expectMutation('/api/v1/enchant/dig-sliver', guest.headers);
    const noPick = await postMutation('/api/v1/enchant/dig-sliver', guest.headers);
    expect(noPick.statusCode).toBe(409);
    expect(noPick.json()).toMatchObject({ code: 'CONFLICT', message: '银镐不足，可花费元宝购买' });

    // 金镐单抽 #1：roll=0.72 → gold 池 70..100 → 龙脉（isdouble）→ 层数 0→1，花费 golds[1]=10 元宝
    nextSeedValue = Math.floor(0.72 * 0x1_0000_0000);
    const gold1 = await expectMutation('/api/v1/enchant/dig-gold', guest.headers);
    expect(gold1.result).toMatchObject({
      kind: 'enchant-dig-gold',
      type: 10,
      protect: false,
      nodouble: 0,
      goldCost: 10,
      stoneGain: 0,
      stoneItemId: null,
      enchantDouble: 1,
      goldPickTimes: 1,
      windowId: 1,
    });
    expect(goldStart - (await balances(guest.playerId)).gold).toBe(10);

    // 金镐单抽 #2：已有 1 层龙脉 → buffed gold 池 130（海量石头 100 + 龙脉 30）；roll=0.8 → 104 → 龙脉 → 触发保护待确认，不立即结算
    nextSeedValue = Math.floor(0.8 * 0x1_0000_0000);
    const gold2 = await expectMutation('/api/v1/enchant/dig-gold', guest.headers);
    expect(gold2.result).toMatchObject({
      kind: 'enchant-dig-gold',
      type: 10,
      protect: true,
      nodouble: 0,
      goldCost: 15,
      stoneGain: 0,
      stoneItemId: null,
      enchantDouble: 1,
      goldPickTimes: 2,
    });
    expect(gold2.state.enchant.dragonProtectPending).toBe(true);
    expect(gold2.state.enchant.enchantDouble).toBe(1);

    // 待确认期间禁止任何继续采集（防绕过保护刷取）
    const blockedCalls: Array<[string, unknown]> = [['/api/v1/enchant/dig-sliver', undefined], ['/api/v1/enchant/dig-gold', undefined], ['/api/v1/enchant/dig-gold-many', { times: 1 }]];
    for (const [url, payload] of blockedCalls) {
      const blocked = await postMutation(url, guest.headers, payload);
      expect(blocked.statusCode, url).toBe(409);
      expect(blocked.json()).toMatchObject({ message: '存在待处理的龙脉保护选择，请先确认保护或放弃' });
    }

    // 保护：保留 1 层龙脉，领取 id=2 档 num 3 × 2^1 = 6 强化石
    const protect = await expectMutation('/api/v1/enchant/dragon-protect', guest.headers, { protect: true });
    expect(protect.result).toMatchObject({
      kind: 'enchant-dragon-protect',
      protect: true,
      type: 2,
      name: '少量石头',
      stoneGain: 6,
      stoneItemId: 'item_mat_enhance_stone',
      enchantDouble: 1,
      noDragon: 1,
    });
    expect(protect.state.enchant.dragonProtectPending).toBe(false);
    expect(await materialQuantity(guest.playerId, 'item_mat_enhance_stone')).toBe(12);

    // 再次触发保护后选择放弃：id=4 档 num 5 × 2^1 = 10 强化石，龙脉清零
    nextSeedValue = Math.floor(0.8 * 0x1_0000_0000);
    const gold3 = await expectMutation('/api/v1/enchant/dig-gold', guest.headers);
    expect(gold3.result).toMatchObject({ kind: 'enchant-dig-gold', protect: true, goldCost: 15, goldPickTimes: 3 });
    const release = await expectMutation('/api/v1/enchant/dragon-protect', guest.headers, { protect: false });
    expect(release.result).toMatchObject({
      kind: 'enchant-dragon-protect',
      protect: false,
      type: 4,
      name: '一些石头',
      stoneGain: 10,
      stoneItemId: 'item_mat_enhance_stone',
      enchantDouble: 0,
      noDragon: 2,
    });
    expect(release.state.enchant.enchantDouble).toBe(0);
    expect(await materialQuantity(guest.playerId, 'item_mat_enhance_stone')).toBe(22);

    // 无待确认时调用保护 → 409
    const noPending = await postMutation('/api/v1/enchant/dragon-protect', guest.headers, { protect: true });
    expect(noPending.statusCode).toBe(409);
    expect(noPending.json()).toMatchObject({ message: '当前没有待处理的龙脉保护' });

    // 金镐连抽 3 次：goldPickTimes 3→6，花费 golds[4]+golds[5]+golds[6]=15+15+25=55；roll=0.05 → 海量石头 num 25 ×3 = 75 强化石
    nextSeedValue = Math.floor(0.05 * 0x1_0000_0000);
    const beforeManyGold = (await balances(guest.playerId)).gold;
    const many = await expectMutation('/api/v1/enchant/dig-gold-many', guest.headers, { times: 3 });
    expect(many.result).toMatchObject({
      kind: 'enchant-dig-gold-many',
      times: 3,
      enchant: 75,
      stoneItemId: 'item_mat_enhance_stone',
      doubleTimes: 0,
      gold: 55,
      goldPickTimes: 6,
      noDragon: 5,
    });
    expect(beforeManyGold - (await balances(guest.playerId)).gold).toBe(55);
    expect(await materialQuantity(guest.playerId, 'item_mat_enhance_stone')).toBe(97);
    expect(goldStart - (await balances(guest.playerId)).gold).toBe(10 + 15 + 15 + 55);

    // 超出 VIP5 每日 10 次上限：goldPickTimes=6 时连抽 5 次 → 409 今日金镐次数不足
    const over = await postMutation('/api/v1/enchant/dig-gold-many', guest.headers, { times: 5 });
    expect(over.statusCode).toBe(409);
    expect(over.json()).toMatchObject({ code: 'CONFLICT', message: '今日金镐次数不足' });
    await app.context.db.client.execute({
      sql: 'UPDATE p9_wp10_player_enchant_state SET gold_pick_times = 10 WHERE player_id = ?',
      args: [guest.playerId],
    });
    const noGoldPick = await postMutation('/api/v1/enchant/dig-gold', guest.headers);
    expect(noGoldPick.statusCode).toBe(409);
    expect(noGoldPick.json()).toMatchObject({ code: 'CONFLICT', message: '今日金镐次数已用尽' });

    // 银镐购买上限（VIP5 buy_silver=20）：buySilverPick=19 时再买 1 次成功，之后 409
    await app.context.db.client.execute({
      sql: 'UPDATE p9_wp10_player_enchant_state SET buy_silver_pick = 19 WHERE player_id = ?',
      args: [guest.playerId],
    });
    const lastBuy = await expectMutation('/api/v1/enchant/buy-silver-pick', guest.headers);
    expect(lastBuy.result).toMatchObject({ kind: 'enchant-buy-silver-pick', buySilverPick: 20, buySilverLimit: 20 });
    const beforeUpperGold = (await balances(guest.playerId)).gold;
    const overBuy = await postMutation('/api/v1/enchant/buy-silver-pick', guest.headers);
    expect(overBuy.statusCode).toBe(409);
    expect(overBuy.json()).toMatchObject({ code: 'CONFLICT', message: '银镐购买次数已达上限' });
    expect((await balances(guest.playerId)).gold).toBe(beforeUpperGold);

    // 跨天（UTC+8 05:00 业务日切换）：goldPickTimes 归零、每日银镐 +1、待确认清空；终身统计与龙脉层数保持
    const day1 = await getState(guest.headers);
    clock += 86_400_000;
    const day2 = await getState(guest.headers);
    expect(day2.enchant.dayKey).not.toBe(day1.enchant.dayKey);
    expect(day2.enchant.goldPickTimes).toBe(0);
    expect(day2.enchant.sliverPick).toBe(day1.enchant.sliverPick + 1);
    expect(day2.enchant.buySilverPick).toBe(20);
    expect(day2.enchant.dragonProtectPending).toBe(false);
    expect(day2.enchant.noDragon).toBe(day1.enchant.noDragon);
    expect(day2.enchant.inWindow).toBe(true);
    nextSeedValue = Math.floor(0.05 * 0x1_0000_0000);
    const day2Gold = await expectMutation('/api/v1/enchant/dig-gold-many', guest.headers, { times: 1 });
    expect(day2Gold.result).toMatchObject({ kind: 'enchant-dig-gold-many', times: 1, gold: 10, goldPickTimes: 1, enchant: 25 });
  });

  it('安全不变量：并发提交不突破 VIP 金镐上限、并发扣费不出现负余额', async () => {
    // (a) 并发金镐连抽：goldPickTimes=5 时同时提交两次 times=5（上限 10）→ 仅一次成功，另一次 409
    const g1 = await createGuest();
    await unlockClean(g1.playerId);
    alignUtc8Clock(100);
    await getState(g1.headers);
    await app.context.db.client.execute({
      sql: 'UPDATE p9_wp10_player_enchant_state SET gold_pick_times = 5 WHERE player_id = ?',
      args: [g1.playerId],
    });
    nextSeedValue = Math.floor(0.05 * 0x1_0000_0000);
    const beforeRaceGold = (await balances(g1.playerId)).gold;
    const race = await Promise.all([
      postMutation('/api/v1/enchant/dig-gold-many', g1.headers, { times: 5 }),
      postMutation('/api/v1/enchant/dig-gold-many', g1.headers, { times: 5 }),
    ]);
    const statuses = race.map((res) => res.statusCode).sort((a, b) => a - b);
    expect(statuses, race.map((res) => `${res.statusCode}:${res.body.slice(0, 120)}`).join(' | ')).toEqual([200, 409]);
    const afterRaceGold = (await balances(g1.playerId)).gold;
    expect(afterRaceGold).toBeGreaterThanOrEqual(0);
    const raceTables = await loadWp10Tables(app.context.tables.dir);
    const expectedRaceCost = [6, 7, 8, 9, 10].reduce(
      (sum, time) => sum + (raceTables.enchant_harvest_golds.find((row) => row.time === time)?.gold ?? 0),
      0,
    );
    expect(expectedRaceCost).toBeGreaterThan(0);
    expect(beforeRaceGold - afterRaceGold).toBe(expectedRaceCost);
    const raceState = await getState(g1.headers);
    expect(raceState.enchant.goldPickTimes).toBe(10);
    expect(raceState.enchant.goldDigCount).toBe(5);

    // (b) 并发扣铜钱：铜钱只够一次武器附魔（600），同时提交两次 → 仅一次成功，余额为 0 不为负
    const g2 = await createGuest();
    await unlockClean(g2.playerId, 600, 500_000, 1_000_000);
    const s2 = await getState(g2.headers);
    const w2 = s2.equipment.find((row) => row.equipmentType === 1)!;
    const race2 = await Promise.all([
      postMutation('/api/v1/equipment/' + w2.id + '/enchant', g2.headers),
      postMutation('/api/v1/equipment/' + w2.id + '/enchant', g2.headers),
    ]);
    const st2 = race2.map((res) => res.statusCode).sort((a, b) => a - b);
    expect(st2[0], race2.map((res) => `${res.statusCode}:${res.body.slice(0, 120)}`).join(' | ')).toBe(200);
    expect([400, 409], race2.map((res) => `${res.statusCode}:${res.body.slice(0, 120)}`).join(' | ')).toContain(st2[1]);
    const bal2 = await balances(g2.playerId);
    expect(bal2.copper).toBe(0);
    expect(bal2.copper).toBeGreaterThanOrEqual(0);
    expect((await getState(g2.headers)).equipment.find((row) => row.id === w2.id)?.enhanceLevel).toBe(1);

    // (c) 并发符石兑换（库存 20 碎片只够 2 次 runeType 1）：同时 3 次 → 2 成功 1 失败，碎片不为负
    const g3 = await createGuest();
    await unlockClean(g3.playerId);
    await getState(g3.headers);
    await seedMaterials(g3.playerId, { rune1: 20 });
    const race3 = await Promise.all([
      postMutation('/api/v1/runes/exchange', g3.headers, { runeType: 1, count: 1 }),
      postMutation('/api/v1/runes/exchange', g3.headers, { runeType: 1, count: 1 }),
      postMutation('/api/v1/runes/exchange', g3.headers, { runeType: 1, count: 1 }),
    ]);
    const st3 = race3.map((res) => res.statusCode).sort((a, b) => a - b);
    expect(st3, race3.map((res) => `${res.statusCode}:${res.body.slice(0, 120)}`).join(' | ')).toEqual([200, 200, 400]);
    expect(await materialQuantity(g3.playerId, 'rune1')).toBe(0);
  }, 30_000);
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
    const actBeforeExchange = ActivityResponseSchema.parse(
      (await app.inject({ method: 'GET', url: '/api/v1/activity', headers: guest.headers })).json(),
    );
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
    // ref: 原版 activitys.json id=7 收获铭石 属神格采矿 divinityHarvest；符石兑换不触发 id=7
    const actAfterExchange = ActivityResponseSchema.parse(
      (await app.inject({ method: 'GET', url: '/api/v1/activity', headers: guest.headers })).json(),
    );
    expect(actAfterExchange.tasks.find((task) => task.id === '7')?.dailyCount ?? 0).toBe(
      actBeforeExchange.tasks.find((task) => task.id === '7')?.dailyCount ?? 0,
    );
    expect(actAfterExchange.score).toBe(actBeforeExchange.score);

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
    const actBeforeFuse2 = ActivityResponseSchema.parse(
      (await app.inject({ method: 'GET', url: '/api/v1/activity', headers: guest.headers })).json(),
    );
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
    const actAfterFuse2 = ActivityResponseSchema.parse(
      (await app.inject({ method: 'GET', url: '/api/v1/activity', headers: guest.headers })).json(),
    );
    // ref: 原版 activitys.json id=7 收获铭石 属神格采矿 divinityHarvest；符石合成不触发 id=7
    expect(actAfterFuse2.tasks.find((task) => task.id === '7')?.dailyCount ?? 0).toBe(
      actBeforeFuse2.tasks.find((task) => task.id === '7')?.dailyCount ?? 0,
    );
    expect(actAfterFuse2.score).toBe(actBeforeFuse2.score);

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

  it('11 护符：兑换/开槽/神铸消耗护符工具 amulet；护符互换（原版 CSAmuletSwap_0x4D1）在两武将间换位、不耗材料', async () => {
    const guest = await createGuest();
    await unlockClean(guest.playerId);
    const state0 = await getState(guest.headers);
    // 兑换 ×3（1×3） + 开槽 1 + 神铸 2 = 6 个护符工具
    await seedMaterials(guest.playerId, { amulet: 6 });

    const beforeEx = await balances(guest.playerId);
    const ex = await expectMutation('/api/v1/amulets/exchange', guest.headers, { templateId: 24 });
    const amuletA = (ex.result as { amuletId: string }).amuletId;
    expect(ex.result).toMatchObject({ kind: 'amulet-exchange', materialId: 'amulet', materialCount: 1 });
    expect(beforeEx.copper - (await balances(guest.playerId)).copper).toBe(40000);
    expect(await materialQuantity(guest.playerId, 'amulet')).toBe(5);
    expect(ex.state.amulets.find((row) => row.id === amuletA)).toMatchObject({ templateId: 24, rank: 1, socketOpens: 0 });

    // 开槽 ×1：200 铜钱 + 1 工具
    const opened = await expectMutation('/api/v1/amulets/' + amuletA + '/slot-open', guest.headers);
    expect(opened.result).toMatchObject({ kind: 'amulet-slot-open', materialId: 'amulet', materialCount: 1 });
    expect(opened.state.amulets.find((row) => row.id === amuletA)?.socketOpens).toBe(1);
    expect(await materialQuantity(guest.playerId, 'amulet')).toBe(4);

    // 神铸 1→2 阶：400×50×2 = 40000 铜钱 + 2 工具
    const beforeForge = await balances(guest.playerId);
    const forged = await expectMutation('/api/v1/amulets/' + amuletA + '/forge', guest.headers);
    expect(beforeForge.copper - (await balances(guest.playerId)).copper).toBe(40000);
    expect(forged.result).toMatchObject({ kind: 'amulet-forge', amuletId: amuletA, rank: 2, copperCost: 40000, materialId: 'amulet', materialCount: 2 });
    expect(await materialQuantity(guest.playerId, 'amulet')).toBe(2);
    const forgedSpecial = (forged.result as { specialId: number | null }).specialId ?? null;
    expect(forged.state.amulets.find((row) => row.id === amuletA)).toMatchObject({ rank: 2, specialId: forgedSpecial });

    // 工具消耗与不足：兑换 amuletB（剩 1），开槽（剩 0），第 3 次兑换 → 400 回滚
    const exB = await expectMutation('/api/v1/amulets/exchange', guest.headers, { templateId: 24 });
    const amuletB = (exB.result as { amuletId: string }).amuletId;
    expect(await materialQuantity(guest.playerId, 'amulet')).toBe(1);
    await expectMutation('/api/v1/amulets/' + amuletB + '/slot-open', guest.headers);
    expect(await materialQuantity(guest.playerId, 'amulet')).toBe(0);
    const beforePoor = await balances(guest.playerId);
    const poor = await postMutation('/api/v1/amulets/exchange', guest.headers, { templateId: 24 });
    expect(poor.statusCode).toBe(400);
    expect(poor.json()).toMatchObject({ code: 'INSUFFICIENT_RESOURCES', details: { materialId: 'amulet', required: 1, owned: 0 } });
    expect((await balances(guest.playerId)).copper).toBe(beforePoor.copper);

    // 护符互换：主武将初始佩戴首发护符；把 amuletA 换给副武将（无佩戴护符）→ 直接改配
    let heroRows = await app.context.db.client.execute({ sql: 'SELECT id FROM player_heroes WHERE player_id = ? ORDER BY id', args: [guest.playerId] });
    const existingMainHero = state0.equipment.find((row) => row.equippedHeroId)!.equippedHeroId!;
    if (heroRows.rows.length < 2) {
      await app.context.db.client.execute({
        sql: 'INSERT INTO player_heroes (id, player_id, template_id, level, star, exp, is_main_hero, equipment_json, amulet_id, created_at, updated_at) VALUES (?, ?, ?, 1, 1, 0, 0, ?, NULL, ?, ?)',
        args: ['second-hero-' + guest.playerId, guest.playerId, 'hero_second_fixture', '{}', clock, clock],
      });
      heroRows = await app.context.db.client.execute({ sql: 'SELECT id FROM player_heroes WHERE player_id = ? ORDER BY id', args: [guest.playerId] });
    }
    expect(heroRows.rows.length).toBeGreaterThanOrEqual(2);
    const heroIds = heroRows.rows.map((r) => String((r as Record<string, unknown>).id));
    const mainHeroId = state0.equipment.find((row) => row.equippedHeroId)!.equippedHeroId!;
    expect(heroIds).toContain(mainHeroId);
    const secondHeroId = heroIds.find((id) => id !== mainHeroId)!;
    expect(secondHeroId).toBeTruthy();
    const beforeSwapBal = await balances(guest.playerId);
    const swap1 = await expectMutation('/api/v1/amulets/' + amuletA + '/swap', guest.headers, { heroId: secondHeroId });
    expect(swap1.result).toMatchObject({ kind: 'amulet-swap', amuletId: amuletA, heroId: secondHeroId, swappedAmuletId: null });
    expect(swap1.state.amulets.find((row) => row.id === amuletA)?.equippedHeroId).toBe(secondHeroId);
    expect((await balances(guest.playerId)).copper).toBe(beforeSwapBal.copper);
    expect(await materialQuantity(guest.playerId, 'amulet')).toBe(0);

    // amuletB 通过 equip 给主武将；再把 amuletA（在副武将）互换给主武将 → amuletB 被换到副武将
    await expectMutation('/api/v1/amulets/' + amuletB + '/equip', guest.headers, { heroId: mainHeroId });
    const swap2 = await expectMutation('/api/v1/amulets/' + amuletA + '/swap', guest.headers, { heroId: mainHeroId });
    expect(swap2.result).toMatchObject({ kind: 'amulet-swap', amuletId: amuletA, heroId: mainHeroId, swappedAmuletId: amuletB });
    const afterSwap2 = await getState(guest.headers);
    expect(afterSwap2.amulets.find((row) => row.id === amuletA)?.equippedHeroId).toBe(mainHeroId);
    expect(afterSwap2.amulets.find((row) => row.id === amuletB)?.equippedHeroId).toBe(secondHeroId);

    // 已佩戴在同一武将 → 409
    const same = await postMutation('/api/v1/amulets/' + amuletA + '/swap', guest.headers, { heroId: mainHeroId });
    expect(same.statusCode).toBe(409);
    expect(same.json()).toMatchObject({ code: 'CONFLICT', message: '护符已佩戴在该武将身上' });

    // 把未佩戴的首发护符换给副武将 → 副武将原佩戴的 amuletB 被卸下
    const starterAmulet = afterSwap2.amulets.find((row) => row.id !== amuletA && row.id !== amuletB)!.id;
    const starterBefore = afterSwap2.amulets.find((row) => row.id === starterAmulet)!.equippedHeroId;
    if (starterBefore) {
      await expectMutation('/api/v1/amulets/' + starterAmulet + '/equip', guest.headers, { heroId: null });
    }
    const swap3 = await expectMutation('/api/v1/amulets/' + starterAmulet + '/swap', guest.headers, { heroId: secondHeroId });
    expect(swap3.result).toMatchObject({ kind: 'amulet-swap', amuletId: starterAmulet, heroId: secondHeroId, swappedAmuletId: amuletB });
    const afterSwap3 = await getState(guest.headers);
    expect(afterSwap3.amulets.find((row) => row.id === starterAmulet)?.equippedHeroId).toBe(secondHeroId);
    expect(afterSwap3.amulets.find((row) => row.id === amuletB)?.equippedHeroId).toBeNull();

    // 不属于自己的武将 → HERO_NOT_OWNED（403）；不存在的护符 → 404
    const outsider = await createGuest();
    const outsiderHero = await app.context.db.client.execute({ sql: 'SELECT id FROM player_heroes WHERE player_id = ? LIMIT 1', args: [outsider.playerId] });
    const outsiderHeroId = String((outsiderHero.rows[0] as Record<string, unknown>).id);
    const foreignHero = await postMutation('/api/v1/amulets/' + amuletA + '/swap', guest.headers, { heroId: outsiderHeroId });
    expect(foreignHero.statusCode).toBe(400);
    expect(foreignHero.json()).toMatchObject({ code: 'HERO_NOT_OWNED' });
    const missingAmulet = await postMutation('/api/v1/amulets/no-such-amulet/swap', guest.headers, { heroId: secondHeroId });
    expect(missingAmulet.statusCode).toBe(404);
    expect((await getState(guest.headers)).amulets.find((row) => row.id === amuletA)?.equippedHeroId).toBe(mainHeroId);

    // 护符自身神铸特技仍进入战力管道
    const finalState = await getState(guest.headers);
    expect(finalState.bonusesByHeroId[mainHeroId]).toBeTruthy();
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
    const equippedAtk = flatOf(equipped.state.bonusesByHeroId[heroId]!).ATK ?? 0;
    expect(equippedAtk).toBeGreaterThanOrEqual(900);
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
    expect(flatOf(forged.state.bonusesByHeroId[heroId]!).ATK).toBe(equippedAtk + 30);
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
