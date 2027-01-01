/**
 * Wave M0-01：封堵主城建筑 accelerate:true 免费秒完工漏洞（TD-SRV-054）。
 * 原版真源：js-origin source/Assembly-CSharp-firstpass/Database/Building.cs:122-141
 *   public int goldConsume(int ts) -> 非 automatic 建筑 result = (int)Math.Ceiling((float)ts / 1800f);
 */
import { mkdtemp, readdir, readFile, link, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  AuthResponseSchema,
  BuildingUpgradeResponseSchema,
  PlayerStateResponseSchema,
} from '@js/shared';
import { buildApp } from '../app.js';
import { createRepositories } from '../db/repositories.js';

const JWT_SECRET = 'wave-m0-capital-accelerate-secret-0123456789';
const NOW = Date.UTC(2026, 0, 1, 8, 0, 0);
const apps: FastifyInstance[] = [];

afterEach(async () => {
  while (apps.length > 0) {
    await apps.pop()?.close();
  }
});

async function setup(username: string, options: { tablesDir?: string } = {}) {
  const app = await buildApp({
    logger: false,
    databaseUrl: ':memory:',
    ...(options.tablesDir ? { tablesDir: options.tablesDir } : {}),
    jwtSecret: JWT_SECRET,
    now: () => NOW,
    authRateLimit: false,
    gmAccount: false,
    gmEnabled: false,
    redisUrl: null,
  });
  apps.push(app);
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/register',
    payload: { username, password: 'wave-m0-capital-pass' },
  });
  expect(response.statusCode, response.body).toBe(201);
  const auth = AuthResponseSchema.parse(response.json());
  return { app, auth, headers: { authorization: `Bearer ${auth.token}` } };
}

async function setPlayer(
  app: FastifyInstance,
  playerId: string,
  patch: { copper?: number; gold?: number },
): Promise<void> {
  await app.context.db.withTransaction(async (tx) => {
    await createRepositories(tx).players.update(playerId, { ...patch, updatedAt: NOW });
  });
}

async function readState(app: FastifyInstance, headers: Record<string, string>) {
  const response = await app.inject({ method: 'GET', url: '/api/v1/player/state', headers });
  expect(response.statusCode, response.body).toBe(200);
  return PlayerStateResponseSchema.parse(response.json());
}

describe('M0-01 主城建筑加速：按原版 ceil(timeSec/1800) 扣元宝', () => {
  it('正向：accelerate:true 立即完工并精确扣 copper 800 + gold 1（MAIN_HALL L1→L2）', async () => {
    const { app, auth, headers } = await setup('m0_capital_accel_ok');
    await setPlayer(app, auth.playerId, { copper: 2000, gold: 10 });
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/capital/buildings/MAIN_HALL/upgrade',
      headers,
      payload: { accelerate: true },
    });
    expect(response.statusCode, response.body).toBe(200);
    const parsed = BuildingUpgradeResponseSchema.parse(response.json());
    // ref: data/tables/seed/buildings.json bld_main_hall level=2 upgradeCostCopper=800 upgradeTimeSec=120
    // ref: js-origin source/Assembly-CSharp-firstpass/Database/Building.cs:139 ceil(120 / 1800) = 1 元宝
    expect(parsed.cost).toEqual({ copper: 800, timeSec: 120, finishAt: NOW });
    expect(parsed.building).toMatchObject({
      buildingType: 'MAIN_HALL',
      level: 2,
      isUpgrading: false,
      upgradeFinishAt: null,
    });
    expect(parsed.playerState.player.copper).toBe(1200);
    expect(parsed.playerState.player.gold).toBe(9);
  });

  it('负向：金币不足（差 1 元宝）accelerate:true 拒绝且铜钱/金币/等级/upgradeFinishAt 全不变', async () => {
    const { app, auth, headers } = await setup('m0_capital_accel_broke');
    await setPlayer(app, auth.playerId, { copper: 2000, gold: 0 });
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/capital/buildings/MAIN_HALL/upgrade',
      headers,
      payload: { accelerate: true },
    });
    expect(response.statusCode, response.body).toBe(400);
    // ref: 任务单 M0-01 实现要求 2 + Database/Building.cs:139 ceil(120/1800)=1
    expect(response.json()).toMatchObject({
      code: 'INSUFFICIENT_RESOURCES',
      details: { resource: 'gold', required: 1, current: 0 },
    });
    const state = await readState(app, headers);
    expect(state.player.copper).toBe(2000);
    expect(state.player.gold).toBe(0);
    const mainHall = state.buildings.find((item) => item.buildingType === 'MAIN_HALL');
    expect(mainHall).toMatchObject({ level: 1, upgradeFinishAt: null, isUpgrading: false });
  });

  it('边界：升级耗时 timeSec=0 时 accelerate:true 不扣元宝', async () => {
    const seedDir = path.resolve(__dirname, '../../../../data/tables/seed');
    const tablesDir = await mkdtemp(path.join(tmpdir(), 'wave-m0-zero-time-tables-'));
    try {
      for (const name of await readdir(seedDir)) {
        const target = path.join(tablesDir, name);
        if (name === 'buildings.json') continue;
        try {
          await link(path.join(seedDir, name), target);
        } catch {
          await writeFile(target, await readFile(path.join(seedDir, name)));
        }
      }
      const buildings = JSON.parse(await readFile(path.join(seedDir, 'buildings.json'), 'utf8')) as Array<{
        id: string;
        levels: Array<{ level: number; upgradeTimeSec: number }>;
      }>;
      const mainHall = buildings.find((item) => item.id === 'bld_main_hall');
      if (!mainHall) throw new Error('missing bld_main_hall seed');
      const l2 = mainHall.levels.find((item) => item.level === 2);
      if (!l2) throw new Error('missing bld_main_hall level 2');
      l2.upgradeTimeSec = 0;
      await writeFile(path.join(tablesDir, 'buildings.json'), JSON.stringify(buildings));
      const { app, auth, headers } = await setup('m0_capital_accel_zero', { tablesDir });
      await setPlayer(app, auth.playerId, { copper: 2000, gold: 0 });
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/capital/buildings/MAIN_HALL/upgrade',
      headers,
      payload: { accelerate: true },
    });
    expect(response.statusCode, response.body).toBe(200);
    const parsed = BuildingUpgradeResponseSchema.parse(response.json());
    // ref: js-origin Database/Building.cs:139 goldConsume(0) = ceil(0/1800) = 0；任务单 M0-01 实现要求 1
    expect(parsed.cost).toEqual({ copper: 800, timeSec: 0, finishAt: NOW });
    expect(parsed.building).toMatchObject({ buildingType: 'MAIN_HALL', level: 2, isUpgrading: false });
    expect(parsed.playerState.player.copper).toBe(1200);
    expect(parsed.playerState.player.gold).toBe(0);
    } finally {
      await rm(tablesDir, { recursive: true, force: true, maxRetries: 3 });
    }
  });

  it('普通升级（不传 accelerate）不扣元宝且按 timeSec 排期完工', async () => {
    const { app, auth, headers } = await setup('m0_capital_normal');
    await setPlayer(app, auth.playerId, { copper: 2000, gold: 10 });
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/capital/buildings/MAIN_HALL/upgrade',
      headers,
      payload: {},
    });
    expect(response.statusCode, response.body).toBe(200);
    const parsed = BuildingUpgradeResponseSchema.parse(response.json());
    // ref: data/tables/seed/buildings.json bld_main_hall L2 upgradeTimeSec=120（秒）
    expect(parsed.cost).toEqual({ copper: 800, timeSec: 120, finishAt: NOW + 120_000 });
    expect(parsed.playerState.player.copper).toBe(1200);
    expect(parsed.playerState.player.gold).toBe(10);
  });
});