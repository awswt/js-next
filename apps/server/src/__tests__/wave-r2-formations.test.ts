import { describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  AuthResponseSchema,
  FormationOptionsResponseSchema,
  FormationSetActivateResponseSchema,
  FormationSetSaveResponseSchema,
  FormationSetsResponseSchema,
  PlayerStateResponseSchema,
} from '@js/shared';
import { buildApp } from '../app.js';
import { createRepositories } from '../db/repositories.js';
import { buildOwnRosterSummary } from '../services/arena.js';

const TEST_JWT_SECRET = 'wave-r2-formations-test-secret-0123456789';

async function createTestApp(): Promise<FastifyInstance> {
  return buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: TEST_JWT_SECRET,
    jwtTtlSec: 30 * 86_400,
    now: () => Date.UTC(2026, 11, 26, 8, 0, 0),
    authRateLimit: false,
    gmAccount: false,
    redisUrl: null,
  });
}

async function call(
  app: FastifyInstance,
  method: 'GET' | 'PUT' | 'POST',
  url: string,
  token?: string,
  payload?: unknown,
): Promise<{ status: number; body: any }> {
  const res = await app.inject({
    method,
    url,
    ...(token ? { headers: { authorization: `Bearer ${token}` } } : {}),
    ...(payload !== undefined ? { payload: payload as object } : {}),
  });
  return { status: res.statusCode, body: res.body ? res.json() : null };
}

async function guest(app: FastifyInstance) {
  const res = await call(app, 'POST', '/api/v1/auth/guest', undefined, {});
  expect(res.status).toBe(201);
  return AuthResponseSchema.parse(res.body);
}

async function setLevel(app: FastifyInstance, playerId: string, level: number) {
  await app.context.db.withTransaction(async (tx) => {
    await createRepositories(tx).players.update(playerId, {
      level,
      updatedAt: Date.UTC(2026, 11, 26, 8, 0, 0),
    });
  });
}

describe('Wave R2 Ch.05：阵容预设同步 WP10 装备/护符/法宝/宝石/符石与封神榜槽位', () => {
  it('阵型科技解锁链路：科技等级每 5 级 +1 出战位且封顶 8 人', async () => {
    const app = await createTestApp();
    try {
      const token = (await guest(app)).token;
      const before = FormationOptionsResponseSchema.parse(
        (await call(app, 'GET', '/api/v1/formation/options', token)).body,
      );
      expect(before.unlockSource).toBe('tech-tree:formation_level');
      expect(before.formations.filter((item) => item.unlocked).map((item) => item.id)).toEqual(['1']);
      expect(before.formations.find((item) => item.id === '1')).toMatchObject({
        requiredTechId: 'tech_orig_16',
        techLevel: 0,
      });
      const baseDeploy = before.deploySlots ?? 3;
      // 通过 guest 响应的 playerId 直接写科技等级
      const state = PlayerStateResponseSchema.parse((await call(app, 'GET', '/api/v1/player/state', token)).body);
      await app.context.db.withTransaction(async (tx) => {
        await createRepositories(tx).techSpirit.upsert(
          state.player.id,
          JSON.stringify({ tech_orig_16: 5 }),
          '{}',
          Date.UTC(2026, 11, 26, 8, 0, 0),
        );
      });
      const after = FormationOptionsResponseSchema.parse(
        (await call(app, 'GET', '/api/v1/formation/options', token)).body,
      );
      expect(after.formations.find((item) => item.id === '1')?.techLevel).toBe(5);
      expect(after.deploySlots).toBe(Math.min(8, baseDeploy + 1));
      expect(after.baseDeploySlots).toBe(baseDeploy);
    } finally {
      await app.close();
    }
  });

  it('激活预设原子换装并把神格槽位绑定到对应武将', async () => {
    const app = await createTestApp();
    try {
      const token = (await guest(app)).token;
      const stateRes = await call(app, 'GET', '/api/v1/player/state', token);
      expect(stateRes.status).toBe(200);
      const state = PlayerStateResponseSchema.parse(stateRes.body);
      const playerId = state.player.id;
      await setLevel(app, playerId, 8);
      const mainHero = state.heroes.find((hero) => hero.isMainHero)!;
      const otherHero = state.heroes.find((hero) => !hero.isMainHero)!;
      const now = Date.UTC(2026, 11, 26, 8, 0, 0);

      await app.context.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        const baseEquipment = {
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
          createdAt: now,
          updatedAt: now,
        };
        // 初始：主角穿 eq1+amu1+art1+rune1；eq2 穿在另一武将；神格 110→主角、103→另一武将
        await repos.wp10.equipment.insert({ ...baseEquipment, id: 'eq1', slot: 'weapon', equippedHeroId: mainHero.id });
        await repos.wp10.equipment.insert({ ...baseEquipment, id: 'eq2', slot: 'weapon', equippedHeroId: otherHero.id });
        await repos.wp10.equipment.insert({ ...baseEquipment, id: 'eq3', slot: 'armor', equippedHeroId: null });
        await repos.wp10.amulets.insert({
          id: 'amu1',
          playerId,
          templateId: 1,
          name: '护符A',
          quality: 2,
          rank: 1,
          socketOpens: 2,
          forgeCount: 0,
          activeGemSuitId: null,
          equippedHeroId: mainHero.id,
          createdAt: now,
          updatedAt: now,
        });
        await repos.wp10.amulets.insert({
          id: 'amu2',
          playerId,
          templateId: 1,
          name: '护符B',
          quality: 2,
          rank: 1,
          socketOpens: 2,
          forgeCount: 0,
          activeGemSuitId: null,
          equippedHeroId: null,
          createdAt: now,
          updatedAt: now,
        });
        await repos.wp10.gems.insert({
          id: 'gem1',
          playerId,
          templateId: 1,
          name: '宝石1',
          quality: 2,
          level: 2,
          exp: 0,
          equippedAmuletId: 'amu1',
          socketIndex: 0,
          createdAt: now,
          updatedAt: now,
        });
        await repos.wp10.artifacts.insert({
          id: 'art1',
          playerId,
          templateId: 1,
          name: '法宝1',
          quality: 2,
          level: 1,
          exp: 0,
          forgeLevel: 0,
          equippedHeroId: mainHero.id,
          inheritCount: 0,
          zhihengCount: 0,
          createdAt: now,
          updatedAt: now,
        });
        await repos.wp10.artifacts.insert({
          id: 'art2',
          playerId,
          templateId: 1,
          name: '法宝2',
          quality: 2,
          level: 1,
          exp: 0,
          forgeLevel: 0,
          equippedHeroId: null,
          inheritCount: 0,
          zhihengCount: 0,
          createdAt: now,
          updatedAt: now,
        });
        await repos.wp10.runes.insert({
          id: 'rune1',
          playerId,
          templateId: 1,
          runeType: 1,
          rank: 1,
          level: 1,
          equippedHeroId: mainHero.id,
          slotIndex: 0,
          createdAt: now,
          updatedAt: now,
        });
        await repos.wp10.runes.insert({
          id: 'rune2',
          playerId,
          templateId: 1,
          runeType: 1,
          rank: 1,
          level: 1,
          equippedHeroId: null,
          slotIndex: null,
          createdAt: now,
          updatedAt: now,
        });
        await repos.wp14a.godList.upsert({
          playerId,
          slotLevelsJson: JSON.stringify({ '103': 1, '110': 1 }),
          slotEquipsJson: JSON.stringify({ '110': mainHero.id, '103': otherHero.id }),
          updatedAt: now,
        });
      });

      const saved = await call(app, 'PUT', '/api/v1/formation/sets', token, {
        name: 'WP10 全装预设',
        formationTemplateId: '1',
        heroes: [
          {
            slot: 0,
            heroId: mainHero.id,
            wp10EquipmentIds: ['eq2', 'eq3'],
            wp10AmuletId: 'amu1',
            wp10ArtifactId: 'art1',
            wp10RuneIds: ['rune1'],
            godListSlotId: '103',
          },
          {
            slot: 1,
            heroId: otherHero.id,
            wp10AmuletId: 'amu2',
            wp10ArtifactId: 'art2',
            wp10RuneIds: ['rune2'],
            godListSlotId: '110',
          },
        ],
      });
      expect(saved.status).toBe(200);
      const savedSet = FormationSetSaveResponseSchema.parse(saved.body).set;
      expect(savedSet.heroes[0]).toMatchObject({
        heroId: mainHero.id,
        wp10EquipmentIds: ['eq2', 'eq3'],
        wp10AmuletId: 'amu1',
        wp10ArtifactId: 'art1',
        wp10RuneIds: ['rune1'],
        godListSlotId: '103',
      });
      expect(savedSet.heroes[1]).toMatchObject({
        heroId: otherHero.id,
        wp10EquipmentIds: [],
        wp10AmuletId: 'amu2',
        wp10ArtifactId: 'art2',
        wp10RuneIds: ['rune2'],
        godListSlotId: '110',
      });

      const activated = await call(app, 'POST', `/api/v1/formation/sets/${savedSet.id}/activate`, token, {});
      expect(activated.status).toBe(200);
      const activatedBody = FormationSetActivateResponseSchema.parse(activated.body);
      expect(activatedBody.set.heroes[0]?.wp10EquipmentIds).toEqual(['eq2', 'eq3']);

      const after = await app.context.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        const equipment = await repos.wp10.equipment.listByPlayer(playerId);
        const amulets = await repos.wp10.amulets.listByPlayer(playerId);
        const artifacts = await repos.wp10.artifacts.listByPlayer(playerId);
        const runes = await repos.wp10.runes.listByPlayer(playerId);
        const gems = await repos.wp10.gems.listByPlayer(playerId);
        const godRow = await repos.wp14a.godList.findByPlayerId(playerId);
        return {
          equipment: new Map(equipment.map((row) => [row.id, row.equippedHeroId])),
          amulets: new Map(amulets.map((row) => [row.id, row.equippedHeroId])),
          artifacts: new Map(artifacts.map((row) => [row.id, row.equippedHeroId])),
          runes: new Map(runes.map((row) => [row.id, { heroId: row.equippedHeroId, slotIndex: row.slotIndex }])),
          gems: new Map(gems.map((row) => [row.id, { amuletId: row.equippedAmuletId, socketIndex: row.socketIndex }])),
          godEquips: JSON.parse(godRow?.slotEquipsJson ?? '{}') as Record<string, string>,
          godLevels: JSON.parse(godRow?.slotLevelsJson ?? '{}') as Record<string, number>,
        };
      });
      expect(after.equipment.get('eq1')).toBeNull();
      expect(after.equipment.get('eq2')).toBe(mainHero.id);
      expect(after.equipment.get('eq3')).toBe(mainHero.id);
      expect(after.amulets.get('amu1')).toBe(mainHero.id);
      expect(after.amulets.get('amu2')).toBe(otherHero.id);
      expect(after.artifacts.get('art1')).toBe(mainHero.id);
      expect(after.artifacts.get('art2')).toBe(otherHero.id);
      expect(after.runes.get('rune1')).toEqual({ heroId: mainHero.id, slotIndex: 0 });
      expect(after.runes.get('rune2')).toEqual({ heroId: otherHero.id, slotIndex: 0 });
      expect(after.gems.get('gem1')).toEqual({ amuletId: 'amu1', socketIndex: 0 });
      expect(after.godEquips).toEqual({ '103': mainHero.id, '110': otherHero.id });
      expect(after.godLevels).toEqual({ '103': 1, '110': 1 });
    } finally {
      await app.close();
    }
  });

  it('校验未拥有 WP10 实例/重复绑定/无效神格槽并保持原状态不变', async () => {
    const app = await createTestApp();
    try {
      const token = (await guest(app)).token;
      const state = PlayerStateResponseSchema.parse((await call(app, 'GET', '/api/v1/player/state', token)).body);
      const mainHero = state.heroes.find((hero) => hero.isMainHero)!;
      const otherHero = state.heroes.find((hero) => !hero.isMainHero)!;
      const baseHeroes = [
        { slot: 0, heroId: mainHero.id },
        { slot: 1, heroId: otherHero.id },
      ];

      const invalidGodSlot = await call(app, 'PUT', '/api/v1/formation/sets', token, {
        name: '非法神格',
        heroes: [{ slot: 0, heroId: mainHero.id, godListSlotId: 'not-a-slot' }, baseHeroes[1]],
      });
      expect(invalidGodSlot.status).toBe(400);
      expect(invalidGodSlot.body.details).toMatchObject({ reason: 'god_slot_not_found' });

      const notAllowedGodSlot = await call(app, 'PUT', '/api/v1/formation/sets', token, {
        name: '武将不可用该神格',
        heroes: [{ slot: 0, heroId: mainHero.id, godListSlotId: '1' }, baseHeroes[1]],
      });
      expect(notAllowedGodSlot.status).toBe(400);
      expect(notAllowedGodSlot.body.details).toMatchObject({ reason: 'god_slot_hero_not_allowed' });

      const unowned = await call(app, 'PUT', '/api/v1/formation/sets', token, {
        name: '未拥有WP10装备',
        heroes: [{ slot: 0, heroId: mainHero.id, wp10EquipmentIds: ['not-owned'] }, baseHeroes[1]],
      });
      expect(unowned.status).toBe(400);
      expect(unowned.body.details).toMatchObject({ reason: 'equipment_not_owned', kind: 'WP10装备' });

      const dupGod = await call(app, 'PUT', '/api/v1/formation/sets', token, {
        name: '重复神格',
        heroes: [
          { slot: 0, heroId: mainHero.id, godListSlotId: '103' },
          { slot: 1, heroId: otherHero.id, godListSlotId: '103' },
        ],
      });
      expect(dupGod.status).toBe(400);
      expect(dupGod.body.details).toMatchObject({ reason: 'duplicate_god_slot' });

      // 失败的保存不会写入预设列表
      const listed = await call(app, 'GET', '/api/v1/formation/sets', token);
      expect(FormationSetsResponseSchema.parse(listed.body).sets).toHaveLength(0);
    } finally {
      await app.close();
    }
  });

  it('旧前端缺省字段保存时快照当前穿戴，旧存档预设激活保留 WP10 与神格', async () => {
    const app = await createTestApp();
    try {
      const token = (await guest(app)).token;
      const state = PlayerStateResponseSchema.parse((await call(app, 'GET', '/api/v1/player/state', token)).body);
      const playerId = state.player.id;
      await setLevel(app, playerId, 8);
      const mainHero = state.heroes.find((hero) => hero.isMainHero)!;
      const otherHero = state.heroes.find((hero) => !hero.isMainHero)!;
      const now = Date.UTC(2026, 11, 26, 8, 0, 0);

      await app.context.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        const equipmentBase = {
          playerId,
          kind: 'EQUIPMENT',
          templateId: 'eq_tpl',
          name: '旧存档装备',
          equipmentType: 1,
          quality: 2,
          setId: 0,
          rank: 2,
          forgeLevel: 0,
          forgeExp: 0,
          enhanceLevel: 0,
          locked: false,
          createdAt: now,
          updatedAt: now,
        };
        await repos.wp10.equipment.insert({ ...equipmentBase, id: 'eq_main', slot: 'weapon', equippedHeroId: mainHero.id });
        await repos.wp10.equipment.insert({ ...equipmentBase, id: 'eq_other', slot: 'weapon', equippedHeroId: otherHero.id });
        const insertAmulet = (id: string, heroId: string) =>
          repos.wp10.amulets.insert({
            id,
            playerId,
            templateId: 1,
            name: id,
            quality: 2,
            rank: 1,
            socketOpens: 2,
            forgeCount: 0,
            activeGemSuitId: null,
            equippedHeroId: heroId,
            createdAt: now,
            updatedAt: now,
          });
        await insertAmulet('amu_main', mainHero.id);
        await insertAmulet('amu_other', otherHero.id);
        await repos.wp10.gems.insert({
          id: 'gem_main',
          playerId,
          templateId: 1,
          name: '旧存档宝石',
          quality: 2,
          level: 2,
          exp: 0,
          equippedAmuletId: 'amu_main',
          socketIndex: 0,
          createdAt: now,
          updatedAt: now,
        });
        const insertArtifact = (id: string, heroId: string) =>
          repos.wp10.artifacts.insert({
            id,
            playerId,
            templateId: 1,
            name: id,
            quality: 2,
            level: 1,
            exp: 0,
            forgeLevel: 0,
            equippedHeroId: heroId,
            inheritCount: 0,
            zhihengCount: 0,
            createdAt: now,
            updatedAt: now,
          });
        await insertArtifact('art_main', mainHero.id);
        await insertArtifact('art_other', otherHero.id);
        const insertRune = (id: string, heroId: string) =>
          repos.wp10.runes.insert({
            id,
            playerId,
            templateId: 1,
            runeType: 1,
            rank: 1,
            level: 1,
            equippedHeroId: heroId,
            slotIndex: 0,
            createdAt: now,
            updatedAt: now,
          });
        await insertRune('rune_main', mainHero.id);
        await insertRune('rune_other', otherHero.id);
        await repos.wp14a.godList.upsert({
          playerId,
          slotLevelsJson: JSON.stringify({ '103': 1, '110': 1 }),
          slotEquipsJson: JSON.stringify({ '103': mainHero.id, '110': otherHero.id }),
          updatedAt: now,
        });
      });

      const saved = await call(app, 'PUT', '/api/v1/formation/sets', token, {
        name: '旧前端无装备字段预设',
        formationTemplateId: '1',
        heroes: [
          { slot: 0, heroId: mainHero.id },
          { slot: 1, heroId: otherHero.id },
        ],
      });
      expect(saved.status).toBe(200);
      const savedSet = FormationSetSaveResponseSchema.parse(saved.body).set;
      expect(savedSet.heroes.find((hero) => hero.heroId === mainHero.id)).toMatchObject({
        wp10EquipmentIds: ['eq_main'],
        wp10AmuletId: 'amu_main',
        wp10ArtifactId: 'art_main',
        wp10RuneIds: ['rune_main'],
        godListSlotId: '103',
      });
      expect(savedSet.heroes.find((hero) => hero.heroId === otherHero.id)).toMatchObject({
        wp10EquipmentIds: ['eq_other'],
        wp10AmuletId: 'amu_other',
        wp10ArtifactId: 'art_other',
        wp10RuneIds: ['rune_other'],
        godListSlotId: '110',
      });

      const legacyId = 'legacy-set-no-wp10';
      await app.context.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        await repos.formationSets.create({
          id: legacyId,
          playerId,
          idset: 42,
          name: '旧存档预设',
          formationTemplateId: '1',
          maincharArmyId: null,
          maincharSkillId: null,
          isActive: false,
          createdAt: now,
          updatedAt: now,
        });
        await repos.formationSets.replaceHeroes(playerId, legacyId, [
          {
            playerId,
            setId: legacyId,
            heroId: mainHero.id,
            slot: 0,
            weaponEquipmentId: null,
            armorEquipmentId: null,
            amuletInstanceId: null,
            artifactId: null,
            godListSlotId: null,
            wp10EquipmentIdsJson: null,
            wp10AmuletId: null,
            wp10ArtifactId: null,
            wp10RuneIdsJson: null,
            createdAt: now,
          },
          {
            playerId,
            setId: legacyId,
            heroId: otherHero.id,
            slot: 1,
            weaponEquipmentId: null,
            armorEquipmentId: null,
            amuletInstanceId: null,
            artifactId: null,
            godListSlotId: null,
            wp10EquipmentIdsJson: null,
            wp10AmuletId: null,
            wp10ArtifactId: null,
            wp10RuneIdsJson: null,
            createdAt: now,
          },
        ]);
      });

      const activated = await call(app, 'POST', `/api/v1/formation/sets/${legacyId}/activate`, token, {});
      expect(activated.status).toBe(200);
      const after = await app.context.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        const [equipment, amulets, artifacts, runes, gems, godRow] = await Promise.all([
          repos.wp10.equipment.listByPlayer(playerId),
          repos.wp10.amulets.listByPlayer(playerId),
          repos.wp10.artifacts.listByPlayer(playerId),
          repos.wp10.runes.listByPlayer(playerId),
          repos.wp10.gems.listByPlayer(playerId),
          repos.wp14a.godList.findByPlayerId(playerId),
        ]);
        return {
          equipment: new Map(equipment.map((row) => [row.id, row.equippedHeroId])),
          amulets: new Map(amulets.map((row) => [row.id, row.equippedHeroId])),
          artifacts: new Map(artifacts.map((row) => [row.id, row.equippedHeroId])),
          runes: new Map(runes.map((row) => [row.id, { heroId: row.equippedHeroId, slotIndex: row.slotIndex }])),
          gems: new Map(gems.map((row) => [row.id, { amuletId: row.equippedAmuletId, socketIndex: row.socketIndex }])),
          godEquips: JSON.parse(godRow?.slotEquipsJson ?? '{}') as Record<string, string>,
        };
      });
      expect(after.equipment.get('eq_main')).toBe(mainHero.id);
      expect(after.equipment.get('eq_other')).toBe(otherHero.id);
      expect(after.amulets.get('amu_main')).toBe(mainHero.id);
      expect(after.amulets.get('amu_other')).toBe(otherHero.id);
      expect(after.artifacts.get('art_main')).toBe(mainHero.id);
      expect(after.artifacts.get('art_other')).toBe(otherHero.id);
      expect(after.runes.get('rune_main')).toEqual({ heroId: mainHero.id, slotIndex: 0 });
      expect(after.runes.get('rune_other')).toEqual({ heroId: otherHero.id, slotIndex: 0 });
      expect(after.gems.get('gem_main')).toEqual({ amuletId: 'amu_main', socketIndex: 0 });
      expect(after.godEquips).toEqual({ '103': mainHero.id, '110': otherHero.id });
    } finally {
      await app.close();
    }
  });

  it('godListSlotId 前导零归一化并参与去重，槽位 9 被 Schema 拒绝', async () => {
    const app = await createTestApp();
    try {
      const token = (await guest(app)).token;
      const state = PlayerStateResponseSchema.parse((await call(app, 'GET', '/api/v1/player/state', token)).body);
      const mainHero = state.heroes.find((hero) => hero.isMainHero)!;
      const otherHero = state.heroes.find((hero) => !hero.isMainHero)!;

      const normalized = await call(app, 'PUT', '/api/v1/formation/sets', token, {
        name: '前导零归一化',
        formationTemplateId: '1',
        heroes: [
          { slot: 0, heroId: mainHero.id, godListSlotId: '0103' },
          { slot: 1, heroId: otherHero.id, godListSlotId: '110' },
        ],
      });
      expect(normalized.status).toBe(200);
      const saved = FormationSetSaveResponseSchema.parse(normalized.body).set;
      expect(saved.heroes.find((hero) => hero.heroId === mainHero.id)?.godListSlotId).toBe('103');

      const duplicate = await call(app, 'PUT', '/api/v1/formation/sets', token, {
        name: '前导零重复神格',
        formationTemplateId: '1',
        heroes: [
          { slot: 0, heroId: mainHero.id, godListSlotId: '103' },
          { slot: 1, heroId: otherHero.id, godListSlotId: '0103' },
        ],
      });
      expect(duplicate.status).toBe(400);
      expect(duplicate.body.details).toMatchObject({ reason: 'duplicate_god_slot' });

      const slot8 = await call(app, 'PUT', '/api/v1/formation/sets', token, {
        name: '越界九宫格槽',
        formationTemplateId: '1',
        heroes: [
          { slot: 8, heroId: mainHero.id },
          { slot: 1, heroId: otherHero.id },
        ],
      });
      expect(slot8.status).toBe(400);
    } finally {
      await app.close();
    }
  });

  it('显式空单值预设激活可卸下 WP10 护符/法宝与封神榜神格', async () => {
    const app = await createTestApp();
    try {
      const token = (await guest(app)).token;
      const state = PlayerStateResponseSchema.parse(
        (await call(app, 'GET', '/api/v1/player/state', token)).body,
      );
      const playerId = state.player.id;
      await setLevel(app, playerId, 8);
      const mainHero = state.heroes.find((hero) => hero.isMainHero)!;
      const now = Date.UTC(2026, 11, 26, 8, 0, 0);

      await app.context.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        await repos.wp10.amulets.insert({
          id: 'amu_equipped',
          playerId,
          templateId: 1,
          name: '待卸下护符',
          quality: 2,
          rank: 1,
          socketOpens: 2,
          forgeCount: 0,
          activeGemSuitId: null,
          equippedHeroId: mainHero.id,
          createdAt: now,
          updatedAt: now,
        });
        await repos.wp10.artifacts.insert({
          id: 'art_equipped',
          playerId,
          templateId: 1,
          name: '待卸下法宝',
          quality: 2,
          level: 1,
          exp: 0,
          forgeLevel: 0,
          equippedHeroId: mainHero.id,
          inheritCount: 0,
          zhihengCount: 0,
          createdAt: now,
          updatedAt: now,
        });
        await repos.wp14a.godList.upsert({
          playerId,
          slotLevelsJson: JSON.stringify({ '103': 1 }),
          slotEquipsJson: JSON.stringify({ '103': mainHero.id }),
          updatedAt: now,
        });
      });

      const saved = await call(app, 'PUT', '/api/v1/formation/sets', token, {
        name: '显式空单值预设',
        formationTemplateId: '1',
        heroes: [
          {
            slot: 0,
            heroId: mainHero.id,
            wp10EquipmentIds: [],
            wp10AmuletId: null,
            wp10ArtifactId: null,
            wp10RuneIds: [],
            godListSlotId: null,
          },
        ],
      });
      expect(saved.status).toBe(200);
      const savedSet = FormationSetSaveResponseSchema.parse(saved.body).set;
      expect(savedSet.heroes[0]).toMatchObject({
        wp10EquipmentIds: [],
        wp10AmuletId: null,
        wp10ArtifactId: null,
        wp10RuneIds: [],
        godListSlotId: null,
      });

      const activated = await call(app, 'POST', `/api/v1/formation/sets/${savedSet.id}/activate`, token, {});
      expect(activated.status).toBe(200);
      const after = await app.context.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        const [amulets, artifacts, godRow] = await Promise.all([
          repos.wp10.amulets.listByPlayer(playerId),
          repos.wp10.artifacts.listByPlayer(playerId),
          repos.wp14a.godList.findByPlayerId(playerId),
        ]);
        return {
          amuletEquipped: amulets.find((row) => row.id === 'amu_equipped')?.equippedHeroId,
          artifactEquipped: artifacts.find((row) => row.id === 'art_equipped')?.equippedHeroId,
          godEquips: JSON.parse(godRow?.slotEquipsJson ?? '{}') as Record<string, string>,
          godLevels: JSON.parse(godRow?.slotLevelsJson ?? '{}') as Record<string, number>,
        };
      });
      expect(after.amuletEquipped).toBeNull();
      expect(after.artifactEquipped).toBeNull();
      expect(after.godEquips).toEqual({});
      expect(after.godLevels).toEqual({ '103': 1 });
    } finally {
      await app.close();
    }
  });

  it('神将榜防守战力摘要沿用玩家真实阵型模板而非默认天覆阵', async () => {
    const app = await createTestApp();
    try {
      const token = (await guest(app)).token;
      const state = PlayerStateResponseSchema.parse((await call(app, 'GET', '/api/v1/player/state', token)).body);
      const playerId = state.player.id;
      await setLevel(app, playerId, 8);
      const mainHero = state.heroes.find((hero) => hero.isMainHero)!;
      const roster = await app.context.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        const [player, buildings, heroes] = await Promise.all([
          repos.players.findById(playerId),
          repos.buildings.listByPlayer(playerId),
          repos.heroes.listByPlayer(playerId),
        ]);
        return buildOwnRosterSummary(
          repos,
          app.context.tables,
          player!,
          buildings,
          heroes,
          [{ slot: 0, heroId: mainHero.id }],
          '8',
          0,
        );
      });
      expect(roster.formationTemplateId).toBe('8');
    } finally {
      await app.close();
    }
  });
});
