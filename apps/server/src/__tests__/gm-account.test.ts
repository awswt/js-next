/**
 * 内置 GM 测试账号：环境解析、快照全满、幂等性与全关卡权威通关验证。
 * 使用临时 SQLite + 固定种子，不依赖外部服务。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import {
  ApiErrorResponseSchema,
  AuthResponseSchema,
  CampaignResultResponseSchema,
  CampaignStagesResponseSchema,
  CampaignSweepResponseSchema,
  PlayerStateResponseSchema,
  VIP_GROWTH_THRESHOLDS,
  type AuthResponse,
} from '@js/shared';
import { buildApp } from '../app.js';
import { loadTables } from '../config/table-loader.js';
import { createDatabase, migrateDatabase } from '../db/client.js';
import { createRepositories } from '../db/repositories.js';
import { hashPassword, verifyPassword } from '../lib/password.js';
import {
  GmProfileSchema,
  buildGmEquipment,
  ensureGmPlayer,
  resolveGmAccountConfig,
} from '../services/gm-account.js';

const TEST_JWT_SECRET = 'phase4-gm-account-test-secret-0123456789abcdef';
const GM_USERNAME = 'gm_tester';
const GM_PASSWORD = 'Gm#Phase4-LocalOnly-9f3c';
const cleanupApps = new Set<FastifyInstance>();
const cleanupDirs = new Set<string>();

async function removeTempDir(dir: string, maxWaitMs = 15_000): Promise<void> {
  const deadline = Date.now() + maxWaitMs;
  for (;;) {
    try {
      await rm(dir, { recursive: true, force: true, maxRetries: 0 });
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if ((code !== 'EBUSY' && code !== 'EPERM' && code !== 'ENOTEMPTY') || Date.now() >= deadline) return;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
}

async function openGmApp(databaseFile: string, resetProgress: boolean): Promise<FastifyInstance> {
  const app = await buildApp({
    logger: false,
    databaseUrl: `file:${databaseFile}`,
    jwtSecret: TEST_JWT_SECRET,
    seedGenerator: () => 6,
    now: () => 1_800_000_000_000,
    heartbeatIntervalMs: 40,
    authRateLimit: false,
    gmAccount: { username: GM_USERNAME, password: GM_PASSWORD, resetProgress },
  });
  cleanupApps.add(app);
  return app;
}

async function closeApp(app: FastifyInstance): Promise<void> {
  cleanupApps.delete(app);
  await app.close();
}

async function loginGm(app: FastifyInstance): Promise<AuthResponse> {
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    payload: { username: GM_USERNAME, password: GM_PASSWORD },
  });
  expect(response.statusCode).toBe(200);
  const auth = AuthResponseSchema.parse(JSON.parse(response.body) as unknown);
  expect(auth.user).toMatchObject({ username: GM_USERNAME, isGuest: false });
  return auth;
}

afterEach(async () => {
  for (const app of [...cleanupApps]) {
    cleanupApps.delete(app);
    try {
      await app.close();
    } catch {
      // 忽略重复关闭
    }
  }
  await new Promise((resolve) => setTimeout(resolve, 120));
  for (const dir of [...cleanupDirs]) {
    cleanupDirs.delete(dir);
    await removeTempDir(dir);
  }
}, 30_000);

describe('resolveGmAccountConfig', () => {
  it('未设置 GM_PASSWORD 不启用；显式 false 优先；环境变量可开启并解析开关', () => {
    expect(resolveGmAccountConfig(undefined, {})).toBeNull();
    expect(resolveGmAccountConfig(false, { GM_PASSWORD })).toBeNull();
    expect(
      resolveGmAccountConfig(undefined, {
        GM_USERNAME: ' gm_bot ',
        GM_PASSWORD,
        GM_NAME: ' 测试指挥官 ',
        GM_RESET_PROGRESS: 'TRUE',
      }),
    ).toEqual({
      username: 'gm_bot',
      password: GM_PASSWORD,
      name: '测试指挥官',
      resetProgress: true,
    });
    const defaults = resolveGmAccountConfig(undefined, { GM_PASSWORD });
    expect(defaults).toEqual({ username: 'gm_admin', password: GM_PASSWORD, resetProgress: false });
  });

  it('非法用户名/弱口令拒绝启用，错误信息不回显口令', () => {
    let message = '';
    try {
      resolveGmAccountConfig(undefined, { GM_USERNAME: 'bad name', GM_PASSWORD: 'weak' });
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toContain('内置 GM 账号配置非法');
    expect(message).not.toContain('weak');
  });
});

describe('内置 GM 账号启动夹具', () => {
  it('公开注册的同名普通账号不能被 GM provisioning 接管，密码与旧会话边界保持不变', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'js-gm-takeover-'));
    cleanupDirs.add(dir);
    const handle = await createDatabase({ dialect: 'sqlite', url: `file:${path.join(dir, 'takeover.db')}` });
    try {
      await migrateDatabase(handle);
      const repos = createRepositories(handle.db);
      const originalPassword = 'Ordinary#Player-2026';
      const now = 1_800_000_000_000;
      const ownerId = 'ordinary-gm-name-owner';
      await repos.users.create({
        id: ownerId,
        username: GM_USERNAME,
        passwordHash: await hashPassword(originalPassword),
        isGuest: false,
        createdAt: now,
        lastLoginAt: now,
      });
      const tables = await loadTables();

      await expect(
        ensureGmPlayer(handle, tables, { username: GM_USERNAME, password: GM_PASSWORD, resetProgress: false }, now),
      ).rejects.toThrow('拒绝接管既有账号');

      const unchanged = await repos.users.findById(ownerId);
      expect(unchanged?.username).toBe(GM_USERNAME);
      expect(unchanged?.isGuest).toBe(false);
      if (!unchanged?.passwordHash) throw new Error('GM 接管回归夹具缺少原密码散列');
      expect(await verifyPassword(originalPassword, unchanged.passwordHash)).toBe(true);
      expect(await verifyPassword(GM_PASSWORD, unchanged.passwordHash)).toBe(false);
    } finally {
      await handle.close();
    }
  });

  it('登录后全建筑/全武将/满装备/全科技星灵/全库存/满员上阵；可权威打通全部 12 关且反复启动幂等', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'js-gm-account-'));
    cleanupDirs.add(dir);
    const databaseFile = path.join(dir, 'gm.db');
    const tables = await loadTables();
    const profile = GmProfileSchema.parse(
      JSON.parse(await readFile(path.join(tables.dir, 'gm.json'), 'utf8')) as unknown,
    );
    const expectedEquipment = buildGmEquipment(tables, profile.equipEnhanceLevel);
    expect(expectedEquipment).toEqual({
      WEAPON: { itemId: 'item_weapon_fangtian', enhanceLevel: profile.equipEnhanceLevel },
      ARMOR: { itemId: 'item_armor_xuanwu', enhanceLevel: profile.equipEnhanceLevel },
      ACCESSORY: { itemId: 'item_accessory_hufu', enhanceLevel: profile.equipEnhanceLevel },
      MOUNT: { itemId: 'item_mount_chitu', enhanceLevel: profile.equipEnhanceLevel },
    });

    const firstApp = await openGmApp(databaseFile, true);

    // 错误口令必须被拒绝；游客入口不会泄漏 GM 权限。
    const badLogin = await firstApp.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: GM_USERNAME, password: 'Wrong-Password-123' },
    });
    expect(badLogin.statusCode).toBe(401);
    expect(ApiErrorResponseSchema.parse(JSON.parse(badLogin.body) as unknown).code).toBe('INVALID_CREDENTIALS');

    const auth = await loginGm(firstApp);
    const headers = { authorization: `Bearer ${auth.token}` };
    const readState = async (app: FastifyInstance, token: string) => {
      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/player/state',
        headers: { authorization: `Bearer ${token}` },
      });
      expect(response.statusCode).toBe(200);
      return PlayerStateResponseSchema.parse(JSON.parse(response.body) as unknown);
    };
    const state = await readState(firstApp, auth.token);

    // 1) 玩家资源/VIP/等级全部来自 gm.json
    expect(state.player).toMatchObject({
      name: profile.name,
      level: profile.playerLevel,
      exp: profile.playerExp,
      // GM 夹具的展示等级由成长值按当前 VIP 配置派生；默认阈值最高为 Lv.10。
      vipLevel: Math.min(profile.vipLevel, VIP_GROWTH_THRESHOLDS.length - 1),
      copper: profile.copper,
      gold: profile.gold,
      spirit: profile.spirit,
      stamina: profile.stamina,
      maxStamina: profile.maxStamina,
      friendship: profile.friendship,
      checkinStreak: profile.checkinStreak,
      mainStageId: null,
    });
    expect(state.player.combatPower).toBeGreaterThan(0);
    const gmPower = state.player.combatPower;

    // 2) 全建筑满级且无进行中的升级
    expect(state.buildings).toHaveLength(tables.buildings.length);
    for (const def of tables.buildings) {
      const building = state.buildings.find((item) => item.buildingType === def.type);
      expect(building, `建筑 ${def.type} 应存在`).toBeDefined();
      expect(building).toMatchObject({ level: def.maxLevel, isUpgrading: false, nextUpgrade: null });
    }

    // 3) 全武将满级满星 + 满强化装备 + 满法宝槽
    expect(state.heroes).toHaveLength(tables.heroes.length);
    for (const def of tables.heroes) {
      const hero = state.heroes.find((item) => item.templateId === def.id);
      expect(hero, `武将 ${def.id} 应存在`).toBeDefined();
      expect(hero).toMatchObject({
        level: 120,
        star: profile.heroStar,
        exp: profile.heroExp,
        isMainHero: def.isMainHero,
        equipment: expectedEquipment,
        amuletId: 'item_accessory_hufu',
      });
    }
    expect(state.heroes.filter((hero) => hero.isMainHero)).toHaveLength(1);

    // 4) 全科技满级、全星灵节点满级
    expect(state.techSpirit.techLevels).toEqual(
      Object.fromEntries(tables.techTree.map((tech) => [tech.id, tech.maxLevel])),
    );
    expect(state.techSpirit.starSpiritNodes).toEqual(
      Object.fromEntries(tables.starSpirits.map((spirit) => [spirit.id, spirit.maxLevel])),
    );

    // 5) 库存覆盖全部道具且数量充足（只保留 enhanceLevel=0 的常规堆叠）
    for (const item of tables.items) {
      const owned = state.inventory.find((row) => row.itemId === item.id && row.enhanceLevel === 0);
      expect(owned, `库存应包含 ${item.id}`).toBeDefined();
      expect(owned?.quantity).toBeGreaterThanOrEqual(profile.inventoryQuantity);
    }

    // 6) 满员上阵且槽位连续，主角必上阵
    const formationHeroIds = state.formation.map((slot) => slot.heroId);
    expect(state.formation.length).toBeGreaterThanOrEqual(6);
    expect(state.formation.map((slot) => slot.slot)).toEqual(
      Array.from({ length: state.formation.length }, (_, i) => i),
    );
    expect(new Set(formationHeroIds).size).toBe(state.formation.length);
    expect(formationHeroIds).toContain(state.heroes.find((hero) => hero.isMainHero)?.id);
    expect(state.campaign).toEqual([]);

    // 普通游客仍是正常初始号，不会被 GM 夹具污染
    const guestRes = await firstApp.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
    expect(guestRes.statusCode).toBe(201);
    const guestAuth = AuthResponseSchema.parse(JSON.parse(guestRes.body) as unknown);
    const guestState = await readState(firstApp, guestAuth.token);
    expect(guestState.player.level).toBe(1);
    expect(guestState.heroes).toHaveLength(3);
    expect(guestState.player.combatPower).toBeLessThan(gmPower);

    await closeApp(firstApp);

    // 7) 重复启动同一账号：不重复建用户/角色，库存不膨胀，重置开关清空旧进度
    const secondApp = await openGmApp(databaseFile, true);
    const secondAuth = await loginGm(secondApp);
    const secondState = await readState(secondApp, secondAuth.token);
    expect(secondAuth.user.id).toBe(auth.user.id);
    expect(secondAuth.playerId).toBe(auth.playerId);
    expect(secondState.inventory.find((row) => row.itemId === 'item_weapon_fangtian')?.quantity).toBe(
      profile.inventoryQuantity,
    );
    const userRows = await secondApp.context.db.client.execute({
      sql: 'SELECT COUNT(*) AS count FROM users WHERE username = ?',
      args: [GM_USERNAME],
    });
    expect(Number(userRows.rows[0]?.count)).toBe(1);

    // 8) 权威服务端结算：GM 账号按目录顺序挑战全部关卡均获胜，体力/奖励正常流转
    const catalogResponse = await secondApp.inject({ method: 'GET', url: '/api/v1/campaign/stages' });
    expect(catalogResponse.statusCode).toBe(200);
    const catalog = CampaignStagesResponseSchema.parse(JSON.parse(catalogResponse.body) as unknown);
    expect(catalog.stages.length).toBeGreaterThanOrEqual(12);
    const firstTwelve = catalog.stages.slice(0, 12);
    const starsByStage: Record<string, number> = {};
    for (const stage of firstTwelve) {
      const challenge = await secondApp.inject({
        method: 'POST',
        url: '/api/v1/campaign/challenge',
        headers: { authorization: `Bearer ${secondAuth.token}` },
        payload: { stageId: stage.stageId },
      });
      expect(challenge.statusCode, `${stage.stageId} 应可挑战：${challenge.body}`).toBe(200);
      const result = CampaignResultResponseSchema.parse(JSON.parse(challenge.body) as unknown);
      if (!result.battleReport) throw new Error(`${stage.stageId} 挑战成功但未返回战报`);
      expect(result.battleReport.summary.winnerSide, `${stage.stageId} 应由玩家获胜`).toBe('PLAYER');
      starsByStage[stage.stageId] = result.battleReport.summary.stars;
      const progress = result.playerState.campaign.find((item) => item.stageId === stage.stageId);
      expect(progress?.clearedAt, `${stage.stageId} 应记录通关时间`).not.toBeNull();
    }
    // GM 全满属性应当对前 12 关取得三星，从而开放所有扫荡。
    expect(starsByStage).toEqual(Object.fromEntries(firstTwelve.map((stage) => [stage.stageId, 3])));
    const clearedState = await readState(secondApp, secondAuth.token);
    expect(clearedState.campaign.filter((item) => item.clearedAt !== null)).toHaveLength(12);
    expect(clearedState.player.mainStageId).toBe('stage_2_6');
    expect(clearedState.player.stamina).toBe(profile.stamina - firstTwelve.reduce((sum, stage) => sum + stage.staminaCost, 0));

    // 通关后可扫荡（三星门禁放行），走同一权威扣体力/发奖路径。
    const sweep = await secondApp.inject({
      method: 'POST',
      url: '/api/v1/campaign/sweep',
      headers: { authorization: `Bearer ${secondAuth.token}` },
      payload: { stageId: 'stage_1_1', count: 1 },
    });
    expect(sweep.statusCode, sweep.body).toBe(200);
    const swept = CampaignSweepResponseSchema.parse(JSON.parse(sweep.body) as unknown);
    expect(swept.rewards.length).toBeGreaterThan(0);
    await closeApp(secondApp);

    // 9) GM_RESET_PROGRESS 未开启时重启保留进度；再次开启则清空进度但角色养成保持全满。
    const thirdApp = await openGmApp(databaseFile, false);
    const thirdAuth = await loginGm(thirdApp);
    const keptState = await readState(thirdApp, thirdAuth.token);
    expect(keptState.campaign.filter((item) => item.clearedAt !== null)).toHaveLength(12);
    expect(keptState.player.mainStageId).toBe('stage_2_6');
    expect(keptState.heroes).toHaveLength(tables.heroes.length);
    await closeApp(thirdApp);

    const fourthApp = await openGmApp(databaseFile, true);
    const fourthAuth = await loginGm(fourthApp);
    const resetState = await readState(fourthApp, fourthAuth.token);
    expect(resetState.campaign).toEqual([]);
    expect(resetState.player.mainStageId).toBeNull();
    expect(resetState.heroes).toHaveLength(tables.heroes.length);
    expect(resetState.techSpirit.techLevels).toEqual(
      Object.fromEntries(tables.techTree.map((tech) => [tech.id, tech.maxLevel])),
    );
    await closeApp(fourthApp);
  }, 120_000);
});
