import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import {
  AuthResponseSchema,
  HeroSwitchPreviewResponseSchema,
  HeroSwitchResponseSchema,
  type HeroSwitchPreviewResponse,
} from '@js/shared';
import { buildApp } from '../app.js';
import { createRepositories } from '../db/repositories.js';

const NOW = Date.UTC(2026, 11, 28, 12, 0, 0);
const TEST_JWT_SECRET = 'wave6a-hero-switch-test-secret-0123456789';

const openApps: FastifyInstance[] = [];
afterEach(async () => {
  while (openApps.length > 0) {
    const app = openApps.pop();
    if (app) await app.close();
  }
});

async function openApp(): Promise<FastifyInstance> {
  const app = await buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: TEST_JWT_SECRET,
    jwtTtlSec: 30 * 86_400,
    now: () => NOW,
    seedGenerator: () => 7,
    authRateLimit: false,
    gmEnabled: false,
    gmAccount: false,
    redisUrl: null,
  });
  openApps.push(app);
  return app;
}

async function guestLogin(app: FastifyInstance) {
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
  expect(res.statusCode).toBe(201);
  return AuthResponseSchema.parse(res.json());
}

async function post(
  app: FastifyInstance,
  url: string,
  token?: string,
  payload?: unknown,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await app.inject({
    method: 'POST',
    url,
    ...(token ? { headers: { authorization: `Bearer ${token}` } } : {}),
    ...(payload !== undefined ? { payload: payload as Record<string, unknown> } : { payload: {} }),
  });
  return { status: res.statusCode, body: res.body ? (res.json() as Record<string, unknown>) : {} };
}

interface FixtureIds {
  token: string;
  playerId: string;
  mainHeroId: string;
  heroAId: string;
  heroBId: string;
  eqAWeaponId: string;
  eqAArmorId: string;
  eqBWeaponId: string;
  eqBagId: string;
  amuAId: string;
  amuBId: string;
  gemAId: string;
  artAId: string;
  artBId: string;
  runeA0Id: string;
  runeA1Id: string;
  runeB0Id: string;
  p5EqAId: string;
  p5EqBId: string;
  p5AmuAId: string;
  p5AmuBId: string;
  p7ArtAId: string;
  p7ArtBId: string;
  presetBothId: string;
  presetOnlyAId: string;
  presetNeitherId: string;
}

interface SeedOptions {
  /** 主阵型是否让 B 上阵（默认 true：A 在 slot2、B 在 slot5；false 时 B 不上主阵型） */
  putBOnMain?: boolean;
}

/** 给 guest 玩家造两名非主角武将 A/B，配上装备/护符/法宝/符石/预设，并布置主阵型。 */
async function seedSwitchFixture(app: FastifyInstance, options: SeedOptions = {}): Promise<FixtureIds> {
  const putBOnMain = options.putBOnMain ?? true;
  const guest = await guestLogin(app);
  const playerId = guest.playerId;
  const tables = app.context.tables;

  return app.context.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const existing = await repos.heroes.listByPlayer(playerId);
    const ownedTemplates = new Set(existing.map((h) => h.templateId));
    const candidates = tables.heroes.filter((h) => !ownedTemplates.has(h.id));
    if (candidates.length < 2) throw new Error('测试武将模板池不足');
    const tplA = candidates[0]!.id;
    const tplB = candidates[1]!.id;

    const mainHeroRow = existing.find((h) => h.isMainHero)!;
    const heroAId = randomUUID();
    const heroBId = randomUUID();
    const ids: FixtureIds = {
      token: guest.token,
      playerId,
      mainHeroId: mainHeroRow.id,
      heroAId,
      heroBId,
      eqAWeaponId: 'eq_a_weapon',
      eqAArmorId: 'eq_a_armor',
      eqBWeaponId: 'eq_b_weapon',
      eqBagId: 'eq_bag',
      amuAId: 'amu_a',
      amuBId: 'amu_b',
      gemAId: 'gem_a',
      artAId: 'art_a',
      artBId: 'art_b',
      runeA0Id: 'rune_a0',
      runeA1Id: 'rune_a1',
      runeB0Id: 'rune_b0',
      p5EqAId: 'p5_eq_a',
      p5EqBId: 'p5_eq_b',
      p5AmuAId: 'p5_amu_a',
      p5AmuBId: 'p5_amu_b',
      p7ArtAId: 'p7_art_a',
      p7ArtBId: 'p7_art_b',
      presetBothId: randomUUID(),
      presetOnlyAId: randomUUID(),
      presetNeitherId: randomUUID(),
    };

    await repos.players.update(playerId, { level: 30, updatedAt: NOW });
    await repos.heroes.createMany([
      {
        id: heroAId,
        playerId,
        templateId: tplA,
        level: 20,
        exp: 1500,
        star: 3,
        isMainHero: false,
        equipmentJson: JSON.stringify({ legacy: 'A' }),
        amuletId: 'legacy_amu_A',
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: heroBId,
        playerId,
        templateId: tplB,
        level: 45,
        exp: 8200,
        star: 5,
        isMainHero: false,
        equipmentJson: JSON.stringify({ legacy: 'B' }),
        amuletId: 'legacy_amu_B',
        createdAt: NOW,
        updatedAt: NOW,
      },
    ]);

    const slots: (string | null)[] = Array<string | null>(9).fill(null);
    slots[0] = mainHeroRow.id;
    slots[2] = heroAId;
    if (putBOnMain) slots[5] = heroBId;
    await repos.formations.upsert(playerId, slots, NOW, { formationTemplateId: '1', luoshuLevel: 0 });

    // WP10 装备
    const baseEq = {
      playerId,
      kind: 'EQUIPMENT',
      templateId: 'eq_tpl',
      name: '测试装备',
      equipmentType: 1,
      quality: 2,
      setId: 0,
      rank: 2,
      forgeLevel: 0,
      forgeExp: 0,
      enhanceLevel: 0,
      locked: false,
      createdAt: NOW,
      updatedAt: NOW,
    };
    await repos.wp10.equipment.insert({ ...baseEq, id: ids.eqAWeaponId, slot: 'weapon', equippedHeroId: heroAId });
    await repos.wp10.equipment.insert({ ...baseEq, id: ids.eqAArmorId, slot: 'armor', equippedHeroId: heroAId });
    await repos.wp10.equipment.insert({ ...baseEq, id: ids.eqBWeaponId, slot: 'weapon', equippedHeroId: heroBId });
    await repos.wp10.equipment.insert({ ...baseEq, id: ids.eqBagId, slot: 'weapon', equippedHeroId: null });

    // WP10 护符 + 宝石
    for (const [id, owner] of [
      [ids.amuAId, heroAId],
      [ids.amuBId, heroBId],
    ] as const) {
      await repos.wp10.amulets.insert({
        id,
        playerId,
        templateId: 1,
        name: `护符-${id}`,
        quality: 2,
        rank: 1,
        socketOpens: 2,
        forgeCount: 0,
        activeGemSuitId: null,
        equippedHeroId: owner,
        createdAt: NOW,
        updatedAt: NOW,
      });
    }
    await repos.wp10.gems.insert({
      id: ids.gemAId,
      playerId,
      templateId: 1,
      name: '宝石A',
      quality: 2,
      level: 2,
      exp: 0,
      equippedAmuletId: ids.amuAId,
      socketIndex: 0,
      createdAt: NOW,
      updatedAt: NOW,
    });

    // WP10 法宝
    for (const [id, level, forgeLevel, owner] of [
      [ids.artAId, 7, 2, heroAId],
      [ids.artBId, 3, 5, heroBId],
    ] as const) {
      await repos.wp10.artifacts.insert({
        id,
        playerId,
        templateId: 1,
        name: `法宝-${id}`,
        quality: 2,
        level,
        exp: 100,
        forgeLevel,
        equippedHeroId: owner,
        inheritCount: 0,
        zhihengCount: 0,
        createdAt: NOW,
        updatedAt: NOW,
      });
    }

    // WP10 符石：A、B 都用 slotIndex=0，刻意构造唯一索引潜在冲突场景
    await repos.wp10.runes.insert({
      id: ids.runeA0Id,
      playerId,
      templateId: 1,
      runeType: 1,
      rank: 1,
      level: 3,
      equippedHeroId: heroAId,
      slotIndex: 0,
      createdAt: NOW,
      updatedAt: NOW,
    });
    await repos.wp10.runes.insert({
      id: ids.runeA1Id,
      playerId,
      templateId: 1,
      runeType: 1,
      rank: 1,
      level: 2,
      equippedHeroId: heroAId,
      slotIndex: 1,
      createdAt: NOW,
      updatedAt: NOW,
    });
    await repos.wp10.runes.insert({
      id: ids.runeB0Id,
      playerId,
      templateId: 1,
      runeType: 1,
      rank: 1,
      level: 4,
      equippedHeroId: heroBId,
      slotIndex: 0,
      createdAt: NOW,
      updatedAt: NOW,
    });

    // 旧 P5 装备/护符
    for (const [id, owner] of [
      [ids.p5EqAId, heroAId],
      [ids.p5EqBId, heroBId],
    ] as const) {
      await repos.p5.equipment.insert({
        id,
        playerId,
        itemId: `item_${id}`,
        enhanceLevel: 1,
        extraStatsJson: '[]',
        equippedHeroId: owner,
        createdAt: NOW,
        updatedAt: NOW,
      });
    }
    for (const [id, owner] of [
      [ids.p5AmuAId, heroAId],
      [ids.p5AmuBId, heroBId],
    ] as const) {
      await repos.p5.amulets.insert({
        id,
        playerId,
        amuletId: `amulet_${id}`,
        equippedHeroId: owner,
        createdAt: NOW,
      });
    }

    // 旧 P7 法宝
    for (const [id, owner] of [
      [ids.p7ArtAId, heroAId],
      [ids.p7ArtBId, heroBId],
    ] as const) {
      await repos.p7ArtifactGem.artifacts.insert({
        id,
        playerId,
        templateId: `p7_tpl_${id}`,
        level: 2,
        forgeTier: 1,
        equippedHeroId: owner,
        createdAt: NOW,
        updatedAt: NOW,
      });
    }

    // 阵型预设
    const createSet = async (
      id: string,
      idset: number,
      name: string,
      isActive: boolean,
      rows: Array<{ heroId: string; slot: number; wp10Snapshot?: boolean }>,
    ) => {
      await repos.formationSets.create({
        id,
        playerId,
        idset,
        name,
        formationTemplateId: '1',
        maincharArmyId: null,
        maincharSkillId: null,
        isActive,
        createdAt: NOW,
        updatedAt: NOW,
      });
      await repos.formationSets.replaceHeroes(
        playerId,
        id,
        rows.map((r) => ({
          playerId,
          setId: id,
          heroId: r.heroId,
          slot: r.slot,
          weaponEquipmentId: null,
          armorEquipmentId: null,
          amuletInstanceId: null,
          artifactId: null,
          godListSlotId: null,
          wp10EquipmentIdsJson: r.wp10Snapshot
            ? JSON.stringify(r.heroId === heroAId ? [ids.eqAArmorId, ids.eqAWeaponId].sort() : [ids.eqBWeaponId])
            : null,
          wp10AmuletId: r.wp10Snapshot ? (r.heroId === heroAId ? ids.amuAId : ids.amuBId) : null,
          wp10ArtifactId: r.wp10Snapshot ? (r.heroId === heroAId ? ids.artAId : ids.artBId) : null,
          wp10RuneIdsJson: r.wp10Snapshot
            ? JSON.stringify(r.heroId === heroAId ? [ids.runeA0Id, ids.runeA1Id].sort() : [ids.runeB0Id])
            : null,
          createdAt: NOW,
        })),
      );
    };

    await createSet(ids.presetBothId, 1, '双将同阵预设', true, [
      { heroId: mainHeroRow.id, slot: 0 },
      { heroId: heroAId, slot: 2, wp10Snapshot: true },
      { heroId: heroBId, slot: 5, wp10Snapshot: true },
    ]);
    await createSet(ids.presetOnlyAId, 2, '仅A上阵预设', false, [
      { heroId: heroAId, slot: 1, wp10Snapshot: true },
      { heroId: mainHeroRow.id, slot: 3 },
    ]);
    await createSet(ids.presetNeitherId, 3, '不含互换目标预设', false, [
      { heroId: mainHeroRow.id, slot: 0 },
    ]);

    return ids;
  });
}

/** 抓取互换相关全部表的完整行快照（按稳定顺序排序），用于「完全未变 / 回滚一致」断言。 */
async function dumpSwitchState(app: FastifyInstance, playerId: string) {
  return app.context.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const sortBy = <T>(rows: T[], key: (r: T) => string): T[] =>
      [...rows].sort((a, b) => key(a).localeCompare(key(b)));
    return {
      heroes: sortBy(await repos.heroes.listByPlayer(playerId), (r) => r.id),
      formation: await repos.formations.findByPlayerId(playerId),
      formationSets: sortBy(await repos.formationSets.listByPlayer(playerId), (r) => r.id),
      setHeroes: sortBy(await repos.formationSets.listHeroesByPlayer(playerId), (r) => `${r.setId}:${r.slot}`),
      wp9Souls: sortBy(await repos.wp9.souls.listByPlayer(playerId), (r) => r.heroId),
      wp10Equipment: sortBy(await repos.wp10.equipment.listByPlayer(playerId), (r) => r.id),
      wp10Amulets: sortBy(await repos.wp10.amulets.listByPlayer(playerId), (r) => r.id),
      wp10Artifacts: sortBy(await repos.wp10.artifacts.listByPlayer(playerId), (r) => r.id),
      wp10Runes: sortBy(await repos.wp10.runes.listByPlayer(playerId), (r) => r.id),
      p5Equipment: sortBy(await repos.p5.equipment.listByPlayer(playerId), (r) => r.id),
      p5Amulets: sortBy(await repos.p5.amulets.listByPlayer(playerId), (r) => r.id),
      p7Artifacts: sortBy(await repos.p7ArtifactGem.artifacts.listByPlayer(playerId), (r) => r.id),
    };
  });
}

async function assertNoDuplicateFormationRefs(app: FastifyInstance, ids: FixtureIds): Promise<void> {
  await app.context.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const heroes = await repos.heroes.listByPlayer(ids.playerId);
    const heroIds = new Set(heroes.map((h) => h.id));
    const formation = await repos.formations.findByPlayerId(ids.playerId);
    const mainIds = formation
      ? [formation.slot0, formation.slot1, formation.slot2, formation.slot3, formation.slot4, formation.slot5, formation.slot6, formation.slot7, formation.slot8].filter(
          (v): v is string => v !== null,
        )
      : [];
    expect(new Set(mainIds).size).toBe(mainIds.length);
    for (const id of mainIds) expect(heroIds.has(id)).toBe(true);

    const setHeroes = await repos.formationSets.listHeroesByPlayer(ids.playerId);
    const bySet = new Map<string, string[]>();
    for (const row of setHeroes) {
      expect(heroIds.has(row.heroId)).toBe(true);
      const list = bySet.get(row.setId) ?? [];
      list.push(row.heroId);
      bySet.set(row.setId, list);
    }
    for (const list of bySet.values()) {
      expect(new Set(list).size).toBe(list.length);
    }
  });
}

describe('Wave 6A · T6A-3 武将互换 / 培养无损转换（/heroes/switch*）', () => {
  it('preview 纯只读不落库且准确展示等级/经验/星级/装备/法宝/阵位变化，execute 与 preview 完全一致', async () => {
    const app = await openApp();
    const ids = await seedSwitchFixture(app);
    const before = await dumpSwitchState(app, ids.playerId);

    const previewRes = await post(app, '/api/v1/heroes/switch/preview', ids.token, {
      heroIdA: ids.heroAId,
      heroIdB: ids.heroBId,
    });
    expect(previewRes.status).toBe(200);
    const preview: HeroSwitchPreviewResponse = HeroSwitchPreviewResponseSchema.parse(previewRes.body);

    // preview 前后所有相关表（含 updatedAt）完全未变
    expect(await dumpSwitchState(app, ids.playerId)).toEqual(before);

    expect(preview.swapEquipment).toBe(true);
    expect(preview.swapArtifact).toBe(true);
    expect(preview.heroA.before).toMatchObject({
      heroId: ids.heroAId,
      level: 20,
      exp: 1500,
      star: 3,
      equipmentCount: 2,
      equipmentIds: [ids.eqAArmorId, ids.eqAWeaponId].sort(),
      amuletId: ids.amuAId,
      artifactId: ids.artAId,
      formationSlots: [2],
    });
    expect(preview.heroA.after).toMatchObject({
      heroId: ids.heroAId,
      level: 45,
      exp: 8200,
      star: 5,
      equipmentCount: 1,
      equipmentIds: [ids.eqBWeaponId],
      amuletId: ids.amuBId,
      artifactId: ids.artBId,
      formationSlots: [5],
    });
    expect(preview.heroB.before).toMatchObject({ level: 45, exp: 8200, star: 5, formationSlots: [5] });
    expect(preview.heroB.after).toMatchObject({
      heroId: ids.heroBId,
      level: 20,
      exp: 1500,
      star: 3,
      equipmentIds: [ids.eqAArmorId, ids.eqAWeaponId].sort(),
      amuletId: ids.amuAId,
      artifactId: ids.artAId,
      formationSlots: [2],
    });
    expect(preview.heroA.after.combatPower).not.toBe(preview.heroA.before.combatPower);

    const mainChange = preview.formationChanges.find((c) => c.formationId === 'main');
    expect(mainChange?.kind).toBe('main');
    expect(mainChange?.before).toEqual([
      { slot: 0, heroId: ids.mainHeroId },
      { slot: 2, heroId: ids.heroAId },
      { slot: 5, heroId: ids.heroBId },
    ]);
    expect(mainChange?.after).toEqual([
      { slot: 0, heroId: ids.mainHeroId },
      { slot: 2, heroId: ids.heroBId },
      { slot: 5, heroId: ids.heroAId },
    ]);
    const presetBothChange = preview.formationChanges.find((c) => c.formationId === ids.presetBothId);
    expect(presetBothChange?.after).toEqual([
      { slot: 0, heroId: ids.mainHeroId },
      { slot: 2, heroId: ids.heroBId },
      { slot: 5, heroId: ids.heroAId },
    ]);
    const presetOnlyAChange = preview.formationChanges.find((c) => c.formationId === ids.presetOnlyAId);
    expect(presetOnlyAChange?.after).toEqual([
      { slot: 1, heroId: ids.heroBId },
      { slot: 3, heroId: ids.mainHeroId },
    ]);
    expect(preview.formationChanges.some((c) => c.formationId === ids.presetNeitherId)).toBe(false);

    // 执行互换
    const switchRes = await post(app, '/api/v1/heroes/switch', ids.token, {
      heroIdA: ids.heroAId,
      heroIdB: ids.heroBId,
    });
    expect(switchRes.status).toBe(200);
    const switched = HeroSwitchResponseSchema.parse(switchRes.body);
    expect(switched.ok).toBe(true);
    expect(switched.heroA).toEqual(preview.heroA);
    expect(switched.heroB).toEqual(preview.heroB);
    expect(switched.formationChanges).toEqual(preview.formationChanges);
    expect(switched.playerState.player.combatPower).toBe(switched.combatPowerAfter);
    expect(typeof switched.combatPowerBefore).toBe('number');

    // 核对 DB 落库
    const after = await dumpSwitchState(app, ids.playerId);
    const rowA = after.heroes.find((h) => h.id === ids.heroAId)!;
    const rowB = after.heroes.find((h) => h.id === ids.heroBId)!;
    expect(rowA).toMatchObject({
      templateId: preview.heroA.before.templateId,
      level: 45,
      exp: 8200,
      star: 5,
      amuletId: 'legacy_amu_B',
      equipmentJson: JSON.stringify({ legacy: 'B' }),
      isMainHero: false,
    });
    expect(rowB).toMatchObject({
      templateId: preview.heroB.before.templateId,
      level: 20,
      exp: 1500,
      star: 3,
      amuletId: 'legacy_amu_A',
      equipmentJson: JSON.stringify({ legacy: 'A' }),
      isMainHero: false,
    });

    const ownerOf = (rows: Array<{ id: string; equippedHeroId: string | null }>, id: string) =>
      rows.find((r) => r.id === id)?.equippedHeroId;
    expect(ownerOf(after.wp10Equipment, ids.eqAWeaponId)).toBe(ids.heroBId);
    expect(ownerOf(after.wp10Equipment, ids.eqAArmorId)).toBe(ids.heroBId);
    expect(ownerOf(after.wp10Equipment, ids.eqBWeaponId)).toBe(ids.heroAId);
    expect(ownerOf(after.wp10Equipment, ids.eqBagId)).toBeNull();
    expect(ownerOf(after.wp10Amulets, ids.amuAId)).toBe(ids.heroBId);
    expect(ownerOf(after.wp10Amulets, ids.amuBId)).toBe(ids.heroAId);
    // 法宝随穿戴归属互换，且法宝自身 level / forgeLevel 养成保留在法宝行上
    expect(ownerOf(after.wp10Artifacts, ids.artAId)).toBe(ids.heroBId);
    expect(ownerOf(after.wp10Artifacts, ids.artBId)).toBe(ids.heroAId);
    expect(after.wp10Artifacts.find((r) => r.id === ids.artAId)).toMatchObject({ level: 7, forgeLevel: 2 });
    expect(after.wp10Artifacts.find((r) => r.id === ids.artBId)).toMatchObject({ level: 3, forgeLevel: 5 });
    // 同 slotIndex 符石互换成功且无冲突
    expect(ownerOf(after.wp10Runes, ids.runeA0Id)).toBe(ids.heroBId);
    expect(ownerOf(after.wp10Runes, ids.runeA1Id)).toBe(ids.heroBId);
    expect(ownerOf(after.wp10Runes, ids.runeB0Id)).toBe(ids.heroAId);
    // 旧 P5 / 旧 P7 归属同步
    expect(ownerOf(after.p5Equipment, ids.p5EqAId)).toBe(ids.heroBId);
    expect(ownerOf(after.p5Equipment, ids.p5EqBId)).toBe(ids.heroAId);
    expect(ownerOf(after.p5Amulets, ids.p5AmuAId)).toBe(ids.heroBId);
    expect(ownerOf(after.p5Amulets, ids.p5AmuBId)).toBe(ids.heroAId);
    expect(ownerOf(after.p7Artifacts, ids.p7ArtAId)).toBe(ids.heroBId);
    expect(ownerOf(after.p7Artifacts, ids.p7ArtBId)).toBe(ids.heroAId);

    // 主阵型引用与预设引用
    expect(after.formation).toMatchObject({ slot0: ids.mainHeroId, slot2: ids.heroBId, slot5: ids.heroAId });
    const presetBothRows = after.setHeroes
      .filter((r) => r.setId === ids.presetBothId)
      .sort((a, b) => a.slot - b.slot);
    expect(presetBothRows.map((r) => ({ slot: r.slot, heroId: r.heroId }))).toEqual([
      { slot: 0, heroId: ids.mainHeroId },
      { slot: 2, heroId: ids.heroBId },
      { slot: 5, heroId: ids.heroAId },
    ]);
    // 预设快照字段同步刷新为该实例互换后的真实穿戴，不会把装备换回旧归属
    // slot 2 上现在是 B（heroBId），B 互换后真实穿戴的是原 A 的装备/护符/法宝/符石
    expect(presetBothRows[1]!.heroId).toBe(ids.heroBId);
    expect(JSON.parse(presetBothRows[1]!.wp10EquipmentIdsJson!)).toEqual(
      [ids.eqAArmorId, ids.eqAWeaponId].sort(),
    );
    expect(presetBothRows[1]!.wp10AmuletId).toBe(ids.amuAId);
    expect(presetBothRows[1]!.wp10ArtifactId).toBe(ids.artAId);
    expect(JSON.parse(presetBothRows[1]!.wp10RuneIdsJson!)).toEqual(
      [ids.runeA0Id, ids.runeA1Id].sort(),
    );
    // slot 5 上现在是 A（heroAId），A 互换后真实穿戴的是原 B 的装备/护符/法宝/符石
    expect(presetBothRows[2]!.heroId).toBe(ids.heroAId);
    expect(JSON.parse(presetBothRows[2]!.wp10EquipmentIdsJson!)).toEqual([ids.eqBWeaponId]);
    expect(presetBothRows[2]!.wp10AmuletId).toBe(ids.amuBId);
    expect(presetBothRows[2]!.wp10ArtifactId).toBe(ids.artBId);
    expect(JSON.parse(presetBothRows[2]!.wp10RuneIdsJson!)).toEqual([ids.runeB0Id]);

    // 未包含 A/B 的预设行完全未变（连主键 id 都没重写）
    const neitherBefore = before.setHeroes.filter((r) => r.setId === ids.presetNeitherId);
    const neitherAfter = after.setHeroes.filter((r) => r.setId === ids.presetNeitherId);
    expect(neitherAfter).toEqual(neitherBefore);

    await assertNoDuplicateFormationRefs(app, ids);
  });

  it('「A 上阵、B 未上阵」情形：互换后 B 顶替主阵型引用、A 下阵，其它含 B 的预设同步更新且无幽灵引用', async () => {
    const app = await openApp();
    const ids = await seedSwitchFixture(app, { putBOnMain: false });
    // 再建一个只含 B 的预设
    await app.context.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      const setId = 'preset-only-b';
      await repos.formationSets.create({
        id: setId,
        playerId: ids.playerId,
        idset: 9,
        name: '仅B预设',
        formationTemplateId: '1',
        maincharArmyId: null,
        maincharSkillId: null,
        isActive: false,
        createdAt: NOW,
        updatedAt: NOW,
      });
      await repos.formationSets.replaceHeroes(ids.playerId, setId, [
        {
          playerId: ids.playerId,
          setId,
          heroId: ids.heroBId,
          slot: 4,
          weaponEquipmentId: null,
          armorEquipmentId: null,
          amuletInstanceId: null,
          artifactId: null,
          godListSlotId: null,
          wp10EquipmentIdsJson: null,
          wp10AmuletId: null,
          wp10ArtifactId: null,
          wp10RuneIdsJson: null,
          createdAt: NOW,
        },
      ]);
    });

    const res = await post(app, '/api/v1/heroes/switch', ids.token, {
      heroIdA: ids.heroAId,
      heroIdB: ids.heroBId,
      swapEquipment: true,
      swapArtifact: true,
    });
    expect(res.status).toBe(200);
    const parsed = HeroSwitchResponseSchema.parse(res.body);
    expect(parsed.heroA.after.formationSlots).toEqual([]);
    expect(parsed.heroB.after.formationSlots).toEqual([2]);

    const state = await dumpSwitchState(app, ids.playerId);
    expect(state.formation?.slot2).toBe(ids.heroBId);
    expect(Object.values({
      slot0: state.formation?.slot0,
      slot1: state.formation?.slot1,
      slot2: state.formation?.slot2,
      slot3: state.formation?.slot3,
      slot4: state.formation?.slot4,
      slot5: state.formation?.slot5,
      slot6: state.formation?.slot6,
      slot7: state.formation?.slot7,
      slot8: state.formation?.slot8,
    })).not.toContain(ids.heroAId);

    const onlyB = state.setHeroes.filter((r) => r.setId === 'preset-only-b');
    expect(onlyB.map((r) => ({ slot: r.slot, heroId: r.heroId }))).toEqual([
      { slot: 4, heroId: ids.heroAId },
    ]);
    await assertNoDuplicateFormationRefs(app, ids);
  });

  it('swapEquipment=false 与 swapArtifact=false 独立生效：分别保留装备/法宝不动而等级与阵型照常互换', async () => {
    // 1) 只不换装备（法宝仍换）
    const app1 = await openApp();
    const ids1 = await seedSwitchFixture(app1);
    const res1 = await post(app1, '/api/v1/heroes/switch', ids1.token, {
      heroIdA: ids1.heroAId,
      heroIdB: ids1.heroBId,
      swapEquipment: false,
      swapArtifact: true,
    });
    expect(res1.status).toBe(200);
    const parsed1 = HeroSwitchResponseSchema.parse(res1.body);
    expect(parsed1.swapEquipment).toBe(false);
    expect(parsed1.swapArtifact).toBe(true);
    expect(parsed1.heroA.after).toMatchObject({
      level: 45,
      exp: 8200,
      star: 5,
      amuletId: ids1.amuAId,
      artifactId: ids1.artBId,
      formationSlots: [5],
    });
    expect(parsed1.heroA.after.equipmentIds).toEqual([ids1.eqAArmorId, ids1.eqAWeaponId].sort());
    const state1 = await dumpSwitchState(app1, ids1.playerId);
    expect(state1.heroes.find((h) => h.id === ids1.heroAId)?.equipmentJson).toBe(
      JSON.stringify({ legacy: 'A' }),
    );
    expect(state1.wp10Equipment.find((r) => r.id === ids1.eqAWeaponId)?.equippedHeroId).toBe(ids1.heroAId);
    expect(state1.wp10Amulets.find((r) => r.id === ids1.amuAId)?.equippedHeroId).toBe(ids1.heroAId);
    expect(state1.wp10Runes.find((r) => r.id === ids1.runeA0Id)?.equippedHeroId).toBe(ids1.heroAId);
    expect(state1.wp10Artifacts.find((r) => r.id === ids1.artAId)?.equippedHeroId).toBe(ids1.heroBId);

    // 2) 只换装备不换法宝
    const app2 = await openApp();
    const ids2 = await seedSwitchFixture(app2);
    const res2 = await post(app2, '/api/v1/heroes/switch', ids2.token, {
      heroIdA: ids2.heroAId,
      heroIdB: ids2.heroBId,
      swapEquipment: true,
      swapArtifact: false,
    });
    expect(res2.status).toBe(200);
    const parsed2 = HeroSwitchResponseSchema.parse(res2.body);
    expect(parsed2.heroA.after).toMatchObject({
      level: 45,
      equipmentCount: 1,
      amuletId: ids2.amuBId,
      artifactId: ids2.artAId,
    });
    const state2 = await dumpSwitchState(app2, ids2.playerId);
    expect(state2.wp10Artifacts.find((r) => r.id === ids2.artAId)?.equippedHeroId).toBe(ids2.heroAId);
    expect(state2.wp10Artifacts.find((r) => r.id === ids2.artBId)?.equippedHeroId).toBe(ids2.heroBId);
    expect(state2.p7Artifacts.find((r) => r.id === ids2.p7ArtAId)?.equippedHeroId).toBe(ids2.heroAId);
    expect(state2.wp10Equipment.find((r) => r.id === ids2.eqBWeaponId)?.equippedHeroId).toBe(ids2.heroAId);
  });

  it('边界与鉴权：主角不可互换、相同 id 报 400；他人/不存在武将报 404；非法入参 400；未登录 401，失败均不落库', async () => {
    const app = await openApp();
    const ids = await seedSwitchFixture(app);
    const otherGuest = await guestLogin(app);
    const otherHero = await app.context.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      const list = await repos.heroes.listByPlayer(otherGuest.playerId);
      return (list.find((h) => !h.isMainHero) ?? list[0])!;
    });

    const invalidCases: Array<{ payload: Record<string, unknown>; status: number; code: string }> = [
      { payload: { heroIdA: ids.mainHeroId, heroIdB: ids.heroAId }, status: 400, code: 'VALIDATION_ERROR' },
      { payload: { heroIdA: ids.heroAId, heroIdB: ids.mainHeroId }, status: 400, code: 'VALIDATION_ERROR' },
      { payload: { heroIdA: ids.heroAId, heroIdB: ids.heroAId }, status: 400, code: 'VALIDATION_ERROR' },
      { payload: { heroIdA: ids.heroAId, heroIdB: 'hero_not_exist_xxx' }, status: 404, code: 'NOT_FOUND' },
      { payload: { heroIdA: otherHero.id, heroIdB: ids.heroBId }, status: 404, code: 'NOT_FOUND' },
      { payload: { heroIdA: ids.heroAId, heroIdB: otherHero.id }, status: 404, code: 'NOT_FOUND' },
      { payload: { heroIdA: '', heroIdB: ids.heroBId }, status: 400, code: 'VALIDATION_ERROR' },
      { payload: { heroIdB: ids.heroBId }, status: 400, code: 'VALIDATION_ERROR' },
    ];

    const before = await dumpSwitchState(app, ids.playerId);
    for (const url of ['/api/v1/heroes/switch/preview', '/api/v1/heroes/switch']) {
      for (const c of invalidCases) {
        const res = await post(app, url, ids.token, c.payload);
        expect(res.status, `${url} ${JSON.stringify(c.payload)}`).toBe(c.status);
        expect(res.body.code).toBe(c.code);
      }
    }
    const unauth = await post(app, '/api/v1/heroes/switch', undefined, {
      heroIdA: ids.heroAId,
      heroIdB: ids.heroBId,
    });
    expect(unauth.status).toBe(401);

    expect(await dumpSwitchState(app, ids.playerId)).toEqual(before);
    await assertNoDuplicateFormationRefs(app, ids);
  });

  it('事务中途写入异常时整体回滚无脏数据，撤除故障后可正常重试', async () => {
    const app = await openApp();
    const ids = await seedSwitchFixture(app);
    const before = await dumpSwitchState(app, ids.playerId);

    // 在 player_formations 更新处注入故障：此时武将等级与装备归属已在事务内改过，验证全部回滚
    await app.context.db.client.execute({
      sql: "CREATE TRIGGER test_fail_switch_formation BEFORE UPDATE ON player_formations BEGIN SELECT RAISE(FAIL, 'injected switch failure'); END",
      args: [],
    });
    try {
      const failed = await post(app, '/api/v1/heroes/switch', ids.token, {
        heroIdA: ids.heroAId,
        heroIdB: ids.heroBId,
      });
      expect(failed.status).toBeGreaterThanOrEqual(400);
      expect(await dumpSwitchState(app, ids.playerId)).toEqual(before);
    } finally {
      await app.context.db.client.execute({
        sql: 'DROP TRIGGER IF EXISTS test_fail_switch_formation',
        args: [],
      });
    }

    // 故障撤除后重试成功
    const retry = await post(app, '/api/v1/heroes/switch', ids.token, {
      heroIdA: ids.heroAId,
      heroIdB: ids.heroBId,
    });
    expect(retry.status).toBe(200);
    expect(HeroSwitchResponseSchema.parse(retry.body).ok).toBe(true);
    const state = await dumpSwitchState(app, ids.playerId);
    expect(state.heroes.find((h) => h.id === ids.heroAId)?.level).toBe(45);
    await assertNoDuplicateFormationRefs(app, ids);
  });

  it('聚魂（WP9 player_souls）双侧互换与单侧迁移无损生效，且 preview 与 execute 战力一致、回滚无脏数据', async () => {
    const app = await openApp();
    const ids = await seedSwitchFixture(app);

    // 1) 双侧均有聚魂记录：验证所有字段精准对调且 preview/execute 战力完全一致
    await app.context.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      await repos.wp9.souls.insert({
        id: 'soul-row-a',
        playerId: ids.playerId,
        heroId: ids.heroAId,
        blue: 30,
        purple: 18,
        orange: 9,
        red: 4,
        soulLevel: 12,
        soulExp: 450,
        skillPoints: 7,
        gatherLevel: 3,
        gatherUsedToday: 2,
        gatherDate: '2026-06-01',
        updatedAt: NOW,
      });
      await repos.wp9.souls.insert({
        id: 'soul-row-b',
        playerId: ids.playerId,
        heroId: ids.heroBId,
        blue: 5,
        purple: 2,
        orange: 0,
        red: 0,
        soulLevel: 3,
        soulExp: 60,
        skillPoints: 1,
        gatherLevel: 1,
        gatherUsedToday: 0,
        gatherDate: '2026-06-01',
        updatedAt: NOW,
      });
    });

    const previewRes = await post(app, '/api/v1/heroes/switch/preview', ids.token, {
      heroIdA: ids.heroAId,
      heroIdB: ids.heroBId,
      swapEquipment: false,
      swapArtifact: false,
    });
    expect(previewRes.status).toBe(200);
    const preview = HeroSwitchPreviewResponseSchema.parse(previewRes.body);
    expect(preview.heroA.before.soul).toMatchObject({ soulLevel: 12, blue: 30, orange: 9, red: 4, skillPoints: 7 });
    expect(preview.heroA.after.soul).toMatchObject({ soulLevel: 3, blue: 5, orange: 0, red: 0, skillPoints: 1 });
    expect(preview.heroB.before.soul).toMatchObject({ soulLevel: 3, blue: 5 });
    expect(preview.heroB.after.soul).toMatchObject({ soulLevel: 12, blue: 30, orange: 9, red: 4, skillPoints: 7 });

    const execRes = await post(app, '/api/v1/heroes/switch', ids.token, {
      heroIdA: ids.heroAId,
      heroIdB: ids.heroBId,
      swapEquipment: false,
      swapArtifact: false,
    });
    expect(execRes.status).toBe(200);
    const executed = HeroSwitchResponseSchema.parse(execRes.body);
    expect(executed.heroA.after.combatPower).toBe(preview.heroA.after.combatPower);
    expect(executed.heroB.after.combatPower).toBe(preview.heroB.after.combatPower);

    const afterBoth = await dumpSwitchState(app, ids.playerId);
    const soulA = afterBoth.wp9Souls.find((r) => r.heroId === ids.heroAId);
    const soulB = afterBoth.wp9Souls.find((r) => r.heroId === ids.heroBId);
    expect(soulA).toMatchObject({
      blue: 5,
      purple: 2,
      orange: 0,
      red: 0,
      soulLevel: 3,
      soulExp: 60,
      skillPoints: 1,
      gatherLevel: 1,
      gatherUsedToday: 0,
    });
    expect(soulB).toMatchObject({
      blue: 30,
      purple: 18,
      orange: 9,
      red: 4,
      soulLevel: 12,
      soulExp: 450,
      skillPoints: 7,
      gatherLevel: 3,
      gatherUsedToday: 2,
    });

    // 2) 仅单侧有聚魂记录：删除 A 的记录，再互换一次，验证 B 的聚魂无损迁到 A 且 B 不留残留行
    await app.context.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      await repos.wp9.souls.deleteByPlayerHero(ids.playerId, ids.heroAId);
    });

    const singleRes = await post(app, '/api/v1/heroes/switch', ids.token, {
      heroIdA: ids.heroAId,
      heroIdB: ids.heroBId,
    });
    expect(singleRes.status).toBe(200);
    const afterSingle = await dumpSwitchState(app, ids.playerId);
    expect(afterSingle.wp9Souls).toHaveLength(1);
    expect(afterSingle.wp9Souls[0]).toMatchObject({
      heroId: ids.heroAId,
      blue: 30,
      purple: 18,
      orange: 9,
      red: 4,
      soulLevel: 12,
      soulExp: 450,
      skillPoints: 7,
      gatherLevel: 3,
      gatherUsedToday: 2,
    });
  });
});
