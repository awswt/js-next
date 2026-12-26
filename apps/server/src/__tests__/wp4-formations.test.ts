import { describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  AuthResponseSchema,
  FormationOptionsResponseSchema,
  FormationSetActivateResponseSchema,
  FormationSetSaveResponseSchema,
  FormationSetsResponseSchema,
  FormationUpdateResponseSchema,
  PlayerStateResponseSchema,
  type FormationSlot,
  type PlayerStateResponse,
} from '@js/shared';
import { buildApp } from '../app.js';
import { createRepositories } from '../db/repositories.js';
import { emptyTechSpiritState } from '../domain/player-modifiers.js';
import { loadPlayerBattleContext } from '../services/battle-context.js';

const TEST_JWT_SECRET = 'p9-wp4-formations-test-secret-0123456789';

async function createTestApp(): Promise<FastifyInstance> {
  return buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: TEST_JWT_SECRET,
    jwtTtlSec: 30 * 86_400,
    now: () => Date.UTC(2026, 11, 22, 8, 0, 0),
    authRateLimit: false,
    gmAccount: false,
    redisUrl: null,
  });
}

interface ApiResult {
  status: number;
  body: any;
}

async function call(
  app: FastifyInstance,
  method: 'GET' | 'PUT' | 'POST',
  url: string,
  token?: string,
  payload?: unknown,
): Promise<ApiResult> {
  const res = await app.inject({
    method,
    url,
    ...(token ? { headers: { authorization: `Bearer ${token}` } } : {}),
    ...(payload !== undefined ? { payload: payload as object } : {}),
  });
  const body: unknown = res.body ? res.json() : null;
  return { status: res.statusCode, body };
}

async function createGuest(app: FastifyInstance): Promise<{ token: string; playerId: string }> {
  const res = await call(app, 'POST', '/api/v1/auth/guest', undefined, {});
  expect(res.status).toBe(201);
  return AuthResponseSchema.parse(res.body);
}

async function getState(app: FastifyInstance, token: string): Promise<PlayerStateResponse> {
  const res = await call(app, 'GET', '/api/v1/player/state', token);
  expect(res.status).toBe(200);
  return PlayerStateResponseSchema.parse(res.body);
}

async function setPlayerLevel(app: FastifyInstance, playerId: string, level: number): Promise<void> {
  await app.context.db.withTransaction(async (tx) => {
    await createRepositories(tx).players.update(playerId, { level, updatedAt: Date.now() });
  });
}

async function setTechLevels(
  app: FastifyInstance,
  playerId: string,
  techLevels: Record<string, number>,
): Promise<void> {
  await app.context.db.withTransaction(async (tx) => {
    await createRepositories(tx).techSpirit.upsert(
      playerId,
      JSON.stringify(techLevels),
      '{}',
      Date.UTC(2026, 11, 22, 8, 0, 0),
    );
  });
}

function toHeroes(formation: readonly FormationSlot[]) {
  return formation.map((item) => ({ slot: item.slot, heroId: item.heroId }));
}

describe('Phase 9.5 WP4 八大阵型 + 多套阵容预设', () => {
  it('options 投影真实 8 阵/16 新手阵；切换阵型校验解锁并持久化到玩家快照与战斗单位', async () => {
    const app = await createTestApp();
    try {
      const guest = await createGuest(app);
      const initialState = await getState(app, guest.token);

      const optionsRes = await call(app, 'GET', '/api/v1/formation/options', guest.token);
      expect(optionsRes.status).toBe(200);
      const options = FormationOptionsResponseSchema.parse(optionsRes.body);
      expect(options.currentTemplateId).toBe('1');
      expect(options.luoshuLevel).toBe(0);
      expect(options.formations.map((item) => item.name)).toEqual([
        '天覆阵',
        '鸟翔阵',
        '地载阵',
        '蛇蟠阵',
        '风扬阵',
        '龙飞阵',
        '虎翼阵',
        '云垂阵',
      ]);
      expect(options.formations.filter((item) => item.unlocked).map((item) => item.id)).toEqual(['1']);
      expect(options.formations[0]).toMatchObject({ modifierKey: 'critRate', modifierValue: 0.15, addition: 15 });
      expect(options.newbieFormations).toHaveLength(16);
      expect(options.newbieFormations.find((item) => item.id === 2)?.spots).toEqual([null, 208, 1, 1, 1, 1, 1, 1]);
      expect(options.luoshu.reserved).toBe(true);

      // 1 级切 2 号阵（需先研习鸟翔阵科技 tech_orig_22）→ 403 PREREQUISITE_NOT_MET
      const locked = await call(app, 'PUT', '/api/v1/formation', guest.token, {
        formation: toHeroes(initialState.formation),
        formationTemplateId: '2',
      });
      expect(locked.status).toBe(403);
      expect(locked.body.code).toBe('PREREQUISITE_NOT_MET');
      expect(locked.body.details).toMatchObject({
        reason: 'formation_tech_locked',
        feature: 'formation',
        formationTemplateId: '2',
        requiredTechId: 'tech_orig_22',
        requiredTechLevel: 1,
        techLevel: 0,
      });

      // 非法阵型 ID → 400 VALIDATION_ERROR
      const invalid = await call(app, 'PUT', '/api/v1/formation', guest.token, {
        formation: toHeroes(initialState.formation),
        formationTemplateId: '9',
      });
      expect(invalid.status).toBe(400);
      expect(invalid.body.code).toBe('VALIDATION_ERROR');

      // 研习鸟翔阵科技 Lv.1 → 成功切换为鸟翔阵
      await setTechLevels(app, guest.playerId, { tech_orig_22: 1 });
      const switched = await call(app, 'PUT', '/api/v1/formation', guest.token, {
        formation: toHeroes(initialState.formation),
        formationTemplateId: '2',
      });
      expect(switched.status).toBe(200);
      const update = FormationUpdateResponseSchema.parse(switched.body);
      expect(update.formationTemplateId).toBe('2');
      expect(update.formationEffects.hitRate).toBe(0.2);
      expect(update.playerState.formationTemplateId).toBe('2');
      expect(update.playerState.formationEffects?.hitRate).toBe(0.2);
      expect(update.combatPower).toBe(update.playerState.player.combatPower);

      // 旧请求体（不带 formationTemplateId）保持兼容并保留已选阵型
      const legacy = await call(app, 'PUT', '/api/v1/formation', guest.token, {
        formation: toHeroes(initialState.formation),
      });
      expect(legacy.status).toBe(200);
      expect(FormationUpdateResponseSchema.parse(legacy.body).formationTemplateId).toBe('2');

      // 持久化到 GET /player/state
      const persisted = await getState(app, guest.token);
      expect(persisted.formationTemplateId).toBe('2');
      expect(persisted.luoshuLevel).toBe(0);
      expect(persisted.formationEffects?.hitRate).toBe(0.2);

      // 战斗单位按玩家阵型注入命中 +20%
      const battleCtx = await app.context.db.withTransaction(async (tx) => {
        return loadPlayerBattleContext(createRepositories(tx), app.context.tables, guest.playerId, emptyTechSpiritState());
      });
      expect(battleCtx.formationTemplateId).toBe('2');
      expect(battleCtx.units.length).toBe(initialState.formation.length);
      for (const unit of battleCtx.units) {
        expect(unit.hitRate).toBe(0.2);
        expect(unit.critRate).toBeGreaterThanOrEqual(0);
      }

      // options 随等级刷新解锁状态
      const unlockedOptions = await call(app, 'GET', '/api/v1/formation/options', guest.token);
      const optionsAfter = FormationOptionsResponseSchema.parse(unlockedOptions.body);
      expect(optionsAfter.currentTemplateId).toBe('2');
      expect(optionsAfter.formations.filter((item) => item.unlocked).map((item) => item.id)).toEqual(['1', '2']);
      expect(optionsAfter.formations.find((item) => item.id === '2')).toMatchObject({
        requiredTechId: 'tech_orig_22',
        techLevel: 1,
      });
    } finally {
      await app.close();
    }
  });

  it('阵容预设：保存/激活/旧接口兼容，校验重复将领/重复护符/未拥有装备/锁定阵型', async () => {
    const app = await createTestApp();
    try {
      const guest = await createGuest(app);
      await setPlayerLevel(app, guest.playerId, 8);
      await setTechLevels(app, guest.playerId, { tech_orig_22: 1 });
      const initialState = await getState(app, guest.token);
      const mainHero = initialState.heroes.find((hero) => hero.isMainHero)!;
      const otherHero = initialState.heroes.find((hero) => !hero.isMainHero)!;

      const emptyList = await call(app, 'GET', '/api/v1/formation/sets', guest.token);
      expect(emptyList.status).toBe(200);
      expect(FormationSetsResponseSchema.parse(emptyList.body)).toEqual({ sets: [], activeSetId: null });

      // 重复将领
      const dupHero = await call(app, 'PUT', '/api/v1/formation/sets', guest.token, {
        name: '非法重复',
        heroes: [
          { slot: 0, heroId: mainHero.id },
          { slot: 1, heroId: mainHero.id },
        ],
      });
      expect(dupHero.status).toBe(400);
      expect(dupHero.body.code).toBe('FORMATION_INVALID');
      expect(dupHero.body.details).toMatchObject({ reason: 'duplicate_hero', heroId: mainHero.id });

      // 缺少主角
      const noMain = await call(app, 'PUT', '/api/v1/formation/sets', guest.token, {
        name: '缺少主角',
        heroes: [{ slot: 0, heroId: otherHero.id }],
      });
      expect(noMain.status).toBe(400);
      expect(noMain.body.code).toBe('FORMATION_INVALID');
      expect(noMain.body.details).toMatchObject({ reason: 'main_hero_required' });

      // 未拥有装备
      const unknownEquip = await call(app, 'PUT', '/api/v1/formation/sets', guest.token, {
        name: '未拥有装备',
        heroes: [{ slot: 0, heroId: mainHero.id, weaponEquipmentId: 'not-owned-equipment' }],
      });
      expect(unknownEquip.status).toBe(400);
      expect(unknownEquip.body.code).toBe('FORMATION_INVALID');
      expect(unknownEquip.body.details).toMatchObject({ reason: 'equipment_not_owned' });

      // 重复护符（同一护符实例不能复制给两名武将）
      // Wave R3 S1-3：新玩家不再由 seed 发放旧护符；此处手工插入一条旧存档护符行，验证祖父兼容的归属校验仍生效。
      const legacyAmuletId = 'legacy-amulet-wp4-test';
      const ownedAmulet = await app.context.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        await repos.p5.amulets.insert({
          id: legacyAmuletId,
          playerId: guest.playerId,
          amuletId: 'amulet_legacy_test',
          equippedHeroId: null,
          createdAt: Date.now(),
        });
        return (await repos.p5.amulets.listByPlayer(guest.playerId))[0];
      });
      expect(ownedAmulet).toBeDefined();
      const dupAmulet = await call(app, 'PUT', '/api/v1/formation/sets', guest.token, {
        name: '复制护符',
        heroes: [
          { slot: 0, heroId: mainHero.id, amuletInstanceId: ownedAmulet!.id },
          { slot: 1, heroId: otherHero.id, amuletInstanceId: ownedAmulet!.id },
        ],
      });
      expect(dupAmulet.status).toBe(400);
      expect(dupAmulet.body.code).toBe('FORMATION_INVALID');
      expect(dupAmulet.body.details).toMatchObject({ reason: 'duplicate_amulet', value: ownedAmulet!.id });

      // 锁定阵型（Lv.8 时 3 号阵地载阵需 Lv.16）
      const lockedTemplate = await call(app, 'PUT', '/api/v1/formation/sets', guest.token, {
        name: '锁定阵型',
        formationTemplateId: '3',
        heroes: toHeroes(initialState.formation),
      });
      expect(lockedTemplate.status).toBe(403);
      expect(lockedTemplate.body.code).toBe('PREREQUISITE_NOT_MET');

      // 保存两套合法预设
      const savedA = await call(app, 'PUT', '/api/v1/formation/sets', guest.token, {
        name: '推图阵',
        formationTemplateId: '1',
        heroes: toHeroes(initialState.formation),
      });
      expect(savedA.status).toBe(200);
      const setA = FormationSetSaveResponseSchema.parse(savedA.body).set;
      expect(setA).toMatchObject({ idset: 1, name: '推图阵', formationTemplateId: '1', active: false });

      const savedB = await call(app, 'PUT', '/api/v1/formation/sets', guest.token, {
        name: '命中阵',
        formationTemplateId: '2',
        heroes: toHeroes(initialState.formation),
      });
      expect(savedB.status).toBe(200);
      const setB = FormationSetSaveResponseSchema.parse(savedB.body).set;
      expect(setB).toMatchObject({ idset: 2, name: '命中阵', formationTemplateId: '2', active: false });

      const listed = await call(app, 'GET', '/api/v1/formation/sets', guest.token);
      expect(FormationSetsResponseSchema.parse(listed.body)).toMatchObject({
        activeSetId: null,
        sets: [
          { id: setA.id, name: '推图阵' },
          { id: setB.id, name: '命中阵' },
        ],
      });

      // 激活 A：当前阵位与阵型切换为 A
      const actA = await call(app, 'POST', `/api/v1/formation/sets/${setA.id}/activate`, guest.token, {});
      expect(actA.status).toBe(200);
      const activatedA = FormationSetActivateResponseSchema.parse(actA.body);
      expect(activatedA.set.active).toBe(true);
      expect(activatedA.formationTemplateId).toBe('1');
      expect(activatedA.formation).toEqual(initialState.formation);
      expect(activatedA.playerState.formationTemplateId).toBe('1');
      expect(activatedA.playerState.formationEffects?.critRate).toBe(0.15);

      let listedAfterA = FormationSetsResponseSchema.parse(
        (await call(app, 'GET', '/api/v1/formation/sets', guest.token)).body,
      );
      expect(listedAfterA.activeSetId).toBe(setA.id);
      expect(listedAfterA.sets.find((item) => item.id === setA.id)?.active).toBe(true);
      expect(listedAfterA.sets.find((item) => item.id === setB.id)?.active).toBe(false);

      // 激活 B：原子切换到鸟翔阵并翻转 active 标记
      const actB = await call(app, 'POST', `/api/v1/formation/sets/${setB.id}/activate`, guest.token, {});
      expect(actB.status).toBe(200);
      const activatedB = FormationSetActivateResponseSchema.parse(actB.body);
      expect(activatedB.set.id).toBe(setB.id);
      expect(activatedB.formationTemplateId).toBe('2');
      const listedAfterB = FormationSetsResponseSchema.parse(
        (await call(app, 'GET', '/api/v1/formation/sets', guest.token)).body,
      );
      expect(listedAfterB.activeSetId).toBe(setB.id);
      expect(listedAfterB.sets.find((item) => item.id === setA.id)?.active).toBe(false);
      expect(listedAfterB.sets.find((item) => item.id === setB.id)?.active).toBe(true);

      // 不存在的预设 → 404
      const missing = await call(app, 'POST', '/api/v1/formation/sets/no-such-set/activate', guest.token, {});
      expect(missing.status).toBe(404);

      // 手动 PUT /formation 后清除 active 标记（不再伪装正在使用某预设）
      const manual = await call(app, 'PUT', '/api/v1/formation', guest.token, {
        formation: toHeroes(initialState.formation),
        formationTemplateId: '2',
      });
      expect(manual.status).toBe(200);
      const listedAfterManual = FormationSetsResponseSchema.parse(
        (await call(app, 'GET', '/api/v1/formation/sets', guest.token)).body,
      );
      expect(listedAfterManual.activeSetId).toBeNull();
      expect(listedAfterManual.sets.every((item) => !item.active)).toBe(true);

      // 手动布阵保持所选阵型为鸟翔阵
      expect((await getState(app, guest.token)).formationTemplateId).toBe('2');
    } finally {
      await app.close();
    }
  });

  it('激活预设原子同步装备/护符归属，旧 P7 法宝绑定已下线（请求中的 artifactId 被忽略）；校验失败时整体回滚不产生半更新', async () => {
    const app = await createTestApp();
    try {
      const guest = await createGuest(app);
      await setPlayerLevel(app, guest.playerId, 8);
      await setTechLevels(app, guest.playerId, { tech_orig_22: 1 });
      const initialState = await getState(app, guest.token);
      const mainHero = initialState.heroes.find((hero) => hero.isMainHero)!;
      const otherHero = initialState.heroes.find((hero) => !hero.isMainHero)!;

      const now = Date.UTC(2026, 11, 22, 8, 0, 0);
      const { equipmentRows, amuletRows, artifactId } = await app.context.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        // Wave R3 S1-3：新玩家不再由 seed 发放旧装备/旧护符；手工插入旧存档行，验证祖父兼容的归属同步与回滚仍生效。
        await repos.p5.equipment.insert({
          id: 'legacy-wp4-weapon',
          playerId: guest.playerId,
          itemId: 'legacy_weapon_test',
          enhanceLevel: 0,
          extraStatsJson: '[]',
          equippedHeroId: null,
          createdAt: now,
          updatedAt: now,
        });
        await repos.p5.equipment.insert({
          id: 'legacy-wp4-armor',
          playerId: guest.playerId,
          itemId: 'legacy_armor_test',
          enhanceLevel: 0,
          extraStatsJson: '[]',
          equippedHeroId: null,
          createdAt: now,
          updatedAt: now,
        });
        await repos.p5.amulets.insert({
          id: 'legacy-wp4-amulet',
          playerId: guest.playerId,
          amuletId: 'amulet_legacy_test',
          equippedHeroId: null,
          createdAt: now,
        });
        const equipment = await repos.p5.equipment.listByPlayer(guest.playerId);
        const amulets = await repos.p5.amulets.listByPlayer(guest.playerId);
        await repos.p7ArtifactGem.artifacts.insert({
          id: 'wp4-artifact-1',
          playerId: guest.playerId,
          templateId: 'artifact_test_1',
          level: 1,
          forgeTier: 0,
          equippedHeroId: null,
          createdAt: now,
          updatedAt: now,
        });
        return { equipmentRows: equipment, amuletRows: amulets, artifactId: 'wp4-artifact-1' };
      });
      expect(equipmentRows.length).toBeGreaterThanOrEqual(2);
      const [weapon, armor] = equipmentRows;
      const amulet = amuletRows[0]!;

      // 保存包含武器/防具/护符/神格槽位与旧 artifactId 字段的预设（以当前真实阵位为基础覆盖主角装备）
      const saved = await call(app, 'PUT', '/api/v1/formation/sets', guest.token, {
        name: '全装阵容',
        formationTemplateId: '2',
        heroes: initialState.formation.map((item) =>
          item.heroId === mainHero.id
            ? {
                slot: item.slot,
                heroId: item.heroId,
                weaponEquipmentId: weapon!.id,
                armorEquipmentId: armor!.id,
                amuletInstanceId: amulet.id,
                artifactId,
                godListSlotId: '103',
              }
            : { slot: item.slot, heroId: item.heroId },
        ),
      });
      expect(saved.status).toBe(200);
      const set = FormationSetSaveResponseSchema.parse(saved.body).set;

      const activated = await call(app, 'POST', `/api/v1/formation/sets/${set.id}/activate`, guest.token, {});
      expect(activated.status).toBe(200);
      const activatedBody = FormationSetActivateResponseSchema.parse(activated.body);
      expect(activatedBody.formationTemplateId).toBe('2');
      expect(activatedBody.set.heroes.find((hero) => hero.heroId === mainHero.id)).toMatchObject({
        weaponEquipmentId: weapon!.id,
        armorEquipmentId: armor!.id,
        amuletInstanceId: amulet.id,
        artifactId: null,
        godListSlotId: '103',
      });

      const assignments = await app.context.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        return {
          weapon: await repos.p5.equipment.findById(guest.playerId, weapon!.id),
          armor: await repos.p5.equipment.findById(guest.playerId, armor!.id),
          amulet: await repos.p5.amulets.findById(guest.playerId, amulet.id),
          artifact: await repos.p7ArtifactGem.artifacts.findById(guest.playerId, artifactId),
          hero: (await repos.heroes.listByPlayer(guest.playerId)).find((row) => row.id === mainHero.id),
        };
      });
      expect(assignments.weapon?.equippedHeroId).toBe(mainHero.id);
      expect(assignments.armor?.equippedHeroId).toBe(mainHero.id);
      expect(assignments.amulet?.equippedHeroId).toBe(mainHero.id);
      // 旧 P7 法宝归属绑定已随 Wave R3 下线：请求里的 artifactId 被忽略，旧表行不再被改绑。
      expect(assignments.artifact?.equippedHeroId).toBeNull();
      expect(assignments.hero?.amuletId).toBe(amulet.amuletId);

      // 保存并激活不带装备的预设：本套上阵武将旧归属被清空
      const plainSaved = await call(app, 'PUT', '/api/v1/formation/sets', guest.token, {
        name: '裸装阵容',
        formationTemplateId: '1',
        heroes: toHeroes(initialState.formation),
      });
      const plainSet = FormationSetSaveResponseSchema.parse(plainSaved.body).set;
      const plainActivated = await call(app, 'POST', `/api/v1/formation/sets/${plainSet.id}/activate`, guest.token, {});
      expect(plainActivated.status).toBe(200);
      const cleared = await app.context.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        return {
          weapon: await repos.p5.equipment.findById(guest.playerId, weapon!.id),
          armor: await repos.p5.equipment.findById(guest.playerId, armor!.id),
          amulet: await repos.p5.amulets.findById(guest.playerId, amulet.id),
          artifact: await repos.p7ArtifactGem.artifacts.findById(guest.playerId, artifactId),
          hero: (await repos.heroes.listByPlayer(guest.playerId)).find((row) => row.id === mainHero.id),
        };
      });
      expect(cleared.weapon?.equippedHeroId).toBeNull();
      expect(cleared.armor?.equippedHeroId).toBeNull();
      expect(cleared.amulet?.equippedHeroId).toBeNull();
      expect(cleared.artifact?.equippedHeroId).toBeNull();
      expect(cleared.hero?.amuletId).toBeNull();

      // 损坏预设（同一护符复制给两名武将）激活时必须 400，且不修改当前阵型与装备归属
      await app.context.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        await repos.formationSets.replaceHeroes(guest.playerId, set.id, [
          { playerId: guest.playerId, setId: set.id, heroId: mainHero.id, slot: 0, weaponEquipmentId: weapon!.id, armorEquipmentId: null, amuletInstanceId: amulet.id, artifactId: null, godListSlotId: null, createdAt: now },
          { playerId: guest.playerId, setId: set.id, heroId: otherHero.id, slot: 1, weaponEquipmentId: null, armorEquipmentId: null, amuletInstanceId: amulet.id, artifactId: null, godListSlotId: null, createdAt: now },
        ]);
      });
      const stateBeforeBad = await getState(app, guest.token);
      const badActivate = await call(app, 'POST', `/api/v1/formation/sets/${set.id}/activate`, guest.token, {});
      expect(badActivate.status).toBe(400);
      expect(badActivate.body.code).toBe('FORMATION_INVALID');
      expect(badActivate.body.details).toMatchObject({ reason: 'duplicate_amulet' });
      const stateAfterBad = await getState(app, guest.token);
      expect(stateAfterBad.formation).toEqual(stateBeforeBad.formation);
      expect(stateAfterBad.formationTemplateId).toBe(stateBeforeBad.formationTemplateId);
      const equipmentAfterBad = await app.context.db.withTransaction(async (tx) => {
        return createRepositories(tx).p5.equipment.findById(guest.playerId, weapon!.id);
      });
      expect(equipmentAfterBad?.equippedHeroId).toBeNull();
    } finally {
      await app.close();
    }
  });
});

