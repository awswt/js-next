/**
 * Wave M0-07（TD-SRV-059）铁匠铺 EQUIP_ENHANCE_CAP / EQUIP_ENHANCE_PCT 接入现行 WP10 装备链路：
 * - 铁匠铺等级约束 WP10 装备附魔强化上限（铁匠铺等级 × maxEnhancePerForgeLevel）
 * - 铁匠铺 EQUIP_ENHANCE_PCT（seed buildings bld_forge effects）放大 WP10 装备主属性强化成长部分
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  AuthResponseSchema,
  Wp10MutationResponseSchema,
  Wp10StateResponseSchema,
} from '@js/shared';
import { buildApp } from '../app.js';
import { computeWp10Bonuses, loadWp10Tables } from '../services/wp10-equipment-tech.js';

const TEST_JWT_SECRET = 'wave-m0-forge-equip-enhance-test-secret-0123456789abcdef';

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
  return { token: auth.token, playerId: auth.playerId, headers: { authorization: `Bearer ${auth.token}` } };
}

async function unlockClean(playerId: string): Promise<void> {
  await app.context.db.client.execute({
    sql: 'UPDATE players SET copper = ?, spirit = ?, gold = ?, level = 200, vip_level = 5 WHERE id = ?',
    args: [5_000_000, 500_000, 1_000_000, playerId],
  });
}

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

async function balances(playerId: string): Promise<{ copper: number; gold: number; spirit: number }> {
  const res = await app.context.db.client.execute({
    sql: 'SELECT copper, gold, spirit FROM players WHERE id = ?',
    args: [playerId],
  });
  const row = res.rows[0] as unknown as Record<string, unknown>;
  return { copper: Number(row.copper), gold: Number(row.gold), spirit: Number(row.spirit) };
}

async function getState(headers: Record<string, string>) {
  const res = await app.inject({ method: 'GET', url: '/api/v1/wp10/state', headers });
  expect(res.statusCode).toBe(200);
  return Wp10StateResponseSchema.parse(JSON.parse(res.body) as unknown).state;
}

async function postMutation(url: string, headers: Record<string, string>, payload?: unknown) {
  return app.inject({
    method: 'POST',
    url,
    headers,
    ...(payload !== undefined ? { payload: payload as Record<string, unknown> } : {}),
  });
}

async function expectMutation(url: string, headers: Record<string, string>, payload?: unknown) {
  const res = await postMutation(url, headers, payload);
  expect(res.statusCode, `${url} -> ${res.body.slice(0, 300)}`).toBe(200);
  return Wp10MutationResponseSchema.parse(JSON.parse(res.body) as unknown);
}

function flatOf(bonus: { flatBonuses: ReadonlyArray<{ stat: string; value: number }> } | undefined): Record<string, number> {
  return Object.fromEntries((bonus?.flatBonuses ?? []).map((entry) => [entry.stat, entry.value])) as Record<string, number>;
}

beforeAll(async () => {
  tempDir = await mkdtemp(path.join(tmpdir(), 'js-wave-m0-forge-enhance-'));
  app = await buildApp({
    logger: false,
    databaseUrl: `file:${path.join(tempDir, 'forge-enhance.db')}`,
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

describe('Wave M0-07 铁匠铺强化属性接入 WP10 装备链路', () => {
  it('computeWp10Bonuses 按铁匠铺 EQUIP_ENHANCE_PCT 放大 WP10 装备强化成长部分（基础值不放大，未强化不生效）', async () => {
    const wp10Tables = await loadWp10Tables(app.context.tables.dir);
    const baseRow = {
      id: 'eq_forge_pct',
      playerId: 'p',
      kind: 'EQUIPMENT' as const,
      slot: 'WEAPON',
      equipmentType: 1,
      quality: 4,
      rank: 0,
      forgeLevel: 0,
      forgeExp: 0,
      enhanceLevel: 2,
      locked: false,
      templateId: 'main_1',
      name: '铁刀',
      setId: 0,
      specialityId: null,
      equippedHeroId: 'hero_forge_pct',
      createdAt: 1,
      updatedAt: 1,
    };
    const atkOf = (enhanceLevel: number, equipEnhancePct: number | undefined): number => {
      const result = computeWp10Bonuses(wp10Tables, {
        heroIds: ['hero_forge_pct'],
        equipment: [{ ...baseRow, enhanceLevel }] as never,
        amulets: [],
        artifacts: [],
        gems: [],
        runes: [],
        techLevels: {},
        ...(equipEnhancePct !== undefined ? { equipEnhancePct } : {}),
      });
      return result.bonusesByHeroId.get('hero_forge_pct')?.flatBonuses.find((b) => b.stat === 'ATK')?.value ?? 0;
    };
    // ref: data/tables/seed/wp10-equipment-tech.json equipment_mains id=1 attack=100 attack_add=3800 spell_add=2700
    //      → +2 级主属性 ATK = 100 + (3800+2700)*2/100 = 230（基础 100 + 强化成长 130）
    expect(atkOf(2, 0)).toBeCloseTo(230, 6);
    expect(atkOf(2, undefined)).toBeCloseTo(230, 6);
    // ref: data/tables/seed/buildings.json bld_forge level1 effects EQUIP_ENHANCE_PCT=5 → 100 + 130*1.05 = 236.5
    expect(atkOf(2, 5)).toBeCloseTo(236.5, 6);
    // ref: data/tables/seed/buildings.json bld_forge level2 effects EQUIP_ENHANCE_PCT=10 → 100 + 130*1.10 = 243
    expect(atkOf(2, 10)).toBeCloseTo(243, 6);
    // 反向：未强化（enhanceLevel=0）无强化成长部分，提升铁匠铺百分比不产生加成
    expect(atkOf(0, 10)).toBeCloseTo(100, 6);
  });

  it('铁匠铺等级约束 WP10 装备强化上限：L1 上限 2 级拒绝 +3 且不扣资源；升到 L2 后上限 4 级允许 +3', async () => {
    const guest = await createGuest();
    await unlockClean(guest.playerId);
    await seedMaterials(guest.playerId, { item_mat_enhance_stone: 60 });
    const state = await getState(guest.headers);
    const weapon = state.equipment.find((row) => row.equipmentType === 1)!;
    // ref: data/tables/seed/game-config.json:198 maxEnhancePerForgeLevel=2
    //      → 新玩家 seed buildings bld_forge level1 强化上限 = 1*2 = 2（maxEnhanceLevel=20 属旧四槽装备遗留，不约束 WP10 原版 enchant_prices 110 档）
    expect(weapon.enhanceLevel).toBe(0);
    // ref: data/tables/seed/wp10-equipment-tech.json enchant_prices level=1 weapon=600 weapon_value=6
    const w1 = await expectMutation('/api/v1/equipment/' + weapon.id + '/enchant', guest.headers);
    expect(w1.result).toMatchObject({
      kind: 'equipment-enchant',
      equipmentId: weapon.id,
      enhanceLevel: 1,
      stat: 'ATK',
      statGain: 6,
      copperCost: 600,
      stoneCost: 0,
    });
    // ref: data/tables/seed/wp10-equipment-tech.json enchant_prices level=2 weapon=1200 weapon_value=18
    const w2 = await expectMutation('/api/v1/equipment/' + weapon.id + '/enchant', guest.headers);
    expect(w2.result).toMatchObject({ kind: 'equipment-enchant', enhanceLevel: 2, stat: 'ATK', statGain: 18, copperCost: 1200, stoneCost: 0 });
    const beforeReject = await balances(guest.playerId);
    const stoneBefore = await materialQuantity(guest.playerId, 'item_mat_enhance_stone');
    // 反向：+3 超过铁匠铺 L1 上限 2 → 409 CONFLICT，不扣铜钱/强化石，装备等级保持 +2
    const reject = await postMutation('/api/v1/equipment/' + weapon.id + '/enchant', guest.headers);
    expect(reject.statusCode).toBe(409);
    expect(reject.json()).toMatchObject({
      code: 'CONFLICT',
      message: '强化等级不能超过铁匠铺强化上限',
      details: { enhanceLevel: 2, targetLevel: 3, enhanceCap: 2 },
    });
    expect((await balances(guest.playerId)).copper).toBe(beforeReject.copper);
    expect(await materialQuantity(guest.playerId, 'item_mat_enhance_stone')).toBe(stoneBefore);
    expect((await getState(guest.headers)).equipment.find((row) => row.id === weapon.id)?.enhanceLevel).toBe(2);
    // ref: data/tables/seed/buildings.json bld_forge level2 → 上限 = min(20, 2*2) = 4
    await app.context.db.client.execute({
      sql: "UPDATE player_buildings SET level = 2 WHERE player_id = ? AND building_type = 'FORGE'",
      args: [guest.playerId],
    });
    const beforeUp = await balances(guest.playerId);
    // ref: data/tables/seed/wp10-equipment-tech.json enchant_prices level=3 weapon=1800 weapon_value=36
    const w3 = await expectMutation('/api/v1/equipment/' + weapon.id + '/enchant', guest.headers);
    expect(w3.result).toMatchObject({ kind: 'equipment-enchant', enhanceLevel: 3, stat: 'ATK', statGain: 36, copperCost: 1800, stoneCost: 0 });
    expect(beforeUp.copper - (await balances(guest.playerId)).copper).toBe(1800);
  });

  it('铁匠铺 EQUIP_ENHANCE_PCT 接入玩家/战前属性汇聚：同一 +2 武器在 L1(5%) 与 L2(10%) 面板 ATK 精确相差 6.5', async () => {
    const guest = await createGuest();
    await unlockClean(guest.playerId);
    await seedMaterials(guest.playerId, { item_mat_enhance_stone: 60 });
    const state = await getState(guest.headers);
    const weapon = state.equipment.find((row) => row.equipmentType === 1)!;
    const heroId = weapon.equippedHeroId!;
    expect(heroId).toBeTruthy();
    const baselineAtk = flatOf(state.bonusesByHeroId[heroId]!).ATK ?? 0;
    // ref: seed enchant_prices level1/level2（weapon_value=6/18）且铁匠铺 L1 上限 2 允许 +1/+2
    await expectMutation('/api/v1/equipment/' + weapon.id + '/enchant', guest.headers);
    const w2 = await expectMutation('/api/v1/equipment/' + weapon.id + '/enchant', guest.headers);
    // ref: data/tables/seed/wp10-equipment-tech.json equipment_mains id=1 attack=100 attack_add=3800 spell_add=2700
    //      → +2 强化成长 ATK = (3800+2700)*2/100 = 130（其余初始装备 enhanceLevel=0，无成长部分）
    // ref: data/tables/seed/buildings.json bld_forge level1 EQUIP_ENHANCE_PCT=5 → 面板 ATK = 基线 + 130*1.05 = 基线 + 136.5
    const l1Atk = flatOf(w2.state.bonusesByHeroId[heroId]!).ATK ?? 0;
    expect(l1Atk).toBeCloseTo(baselineAtk + 130 * 1.05, 6);
    // ref: data/tables/seed/buildings.json bld_forge level2 EQUIP_ENHANCE_PCT=10 → 面板 ATK = 基线 + 130*1.10 = 基线 + 143
    await app.context.db.client.execute({
      sql: "UPDATE player_buildings SET level = 2 WHERE player_id = ? AND building_type = 'FORGE'",
      args: [guest.playerId],
    });
    const l2 = await getState(guest.headers);
    const l2Atk = flatOf(l2.bonusesByHeroId[heroId]!).ATK ?? 0;
    expect(l2Atk).toBeCloseTo(baselineAtk + 130 * 1.10, 6);
    expect(l2Atk - l1Atk).toBeCloseTo(6.5, 6);
    // 反向：装备强化等级未变（仍 +2），提升铁匠铺不改变主属性基础值与装备本身
    expect(l2.equipment.find((row) => row.id === weapon.id)?.enhanceLevel).toBe(2);
  });
});
