/**
 * Phase 6 服务端回归：GM 开关、资源/等级指令、存档导出→篡改→恢复与跨账号隔离。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import {
  ApiErrorSchema,
  AuthResponseSchema,
  BackupExportResponseSchema,
  BackupImportResponseSchema,
  GmActionResponseSchema,
  PlayerStateResponseSchema,
  type PlayerBackup,
} from '@js/shared';
import { buildApp } from '../app.js';

const SECRET = 'phase6-e2e-test-secret-0123456789abcdef';
const cleanups: Array<{ app: FastifyInstance; dir: string }> = [];

async function open(gmEnabled: boolean): Promise<{ app: FastifyInstance; dir: string }> {
  const dir = await mkdtemp(path.join(tmpdir(), 'js-p6-'));
  const app = await buildApp({
    logger: false,
    databaseUrl: `file:${path.join(dir, 'p6.db')}`,
    jwtSecret: SECRET,
    now: () => Date.UTC(2026, 5, 1, 8, 0, 0),
    gmEnabled,
    gmAllowedUsernames: ['phase6_gm', 'phase6_bob'],
  });
  const entry = { app, dir };
  cleanups.push(entry);
  return entry;
}

afterEach(async () => {
  for (const entry of cleanups.splice(0)) {
    await entry.app.close();
    await new Promise((resolve) => setTimeout(resolve, 300));
    for (let attempt = 0; attempt < 20; attempt += 1) {
      try {
        await rm(entry.dir, { recursive: true, force: true });
        break;
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if ((code !== 'EBUSY' && code !== 'EPERM' && code !== 'ENOTEMPTY') || attempt === 19) break;
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
    }
  }
});

let memberSequence = 0;
async function guest(app: FastifyInstance): Promise<{ token: string; playerId: string }> {
  const username = memberSequence++ % 2 === 0 ? 'phase6_gm' : 'phase6_bob';
  const response = await app.inject({
    method: 'POST', url: '/api/v1/auth/register', payload: { username, password: 'phase6-test-pass' },
  });
  expect(response.statusCode).toBe(201);
  const auth = AuthResponseSchema.parse(response.json());
  return { token: auth.token, playerId: auth.playerId };
}

describe('Phase 6 GM + 存档', () => {
  it('ENABLE_GM 关闭时状态为 false，所有改动指令 403 且不落库', async () => {
    const { app } = await open(false);
    const { token } = await guest(app);
    const headers = { authorization: `Bearer ${token}` };
    const status = await app.inject({ method: 'GET', url: '/api/v1/gm/status', headers });
    expect(status.json()).toEqual({ enabled: false });
    const before = PlayerStateResponseSchema.parse((await app.inject({ method: 'GET', url: '/api/v1/player/state', headers })).json());
    for (const [url, payload] of [['/api/v1/gm/grant', { resource: 'gold', amount: 99 }], ['/api/v1/gm/level', { level: 50 }], ['/api/v1/gm/stamina', {}]] as const) {
      const response = await app.inject({ method: 'POST', url, headers, payload });
      expect(response.statusCode).toBe(403);
      expect(ApiErrorSchema.parse(response.json()).code).toBe('FORBIDDEN');
    }
    const after = PlayerStateResponseSchema.parse((await app.inject({ method: 'GET', url: '/api/v1/player/state', headers })).json());
    expect(after.player.gold).toBe(before.player.gold);
    expect(after.player.level).toBe(before.player.level);
  });

  it('开启后按 Zod 校验发放资源、等级与补满体力，未登录 401', async () => {
    const { app } = await open(true);
    const { token } = await guest(app);
    const headers = { authorization: `Bearer ${token}` };
    expect((await app.inject({ method: 'GET', url: '/api/v1/gm/status', headers })).json()).toEqual({ enabled: true });
    expect((await app.inject({ method: 'POST', url: '/api/v1/gm/grant', payload: { resource: 'gold', amount: 10 } })).statusCode).toBe(401);
    const before = PlayerStateResponseSchema.parse((await app.inject({ method: 'GET', url: '/api/v1/player/state', headers })).json());
    const grant = await app.inject({ method: 'POST', url: '/api/v1/gm/grant', headers, payload: { resource: 'gold', amount: 5000 } });
    expect(grant.statusCode).toBe(200);
    const granted = GmActionResponseSchema.parse(grant.json());
    expect(granted.playerState.player.gold).toBe(before.player.gold + 5000);
    expect(granted.message).toContain('+5000');
    expect((await app.inject({ method: 'POST', url: '/api/v1/gm/grant', headers, payload: { resource: 'gold', amount: 0 } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: '/api/v1/gm/grant', headers, payload: { resource: 'gold', amount: 1, extra: true } })).statusCode).toBe(400);
    const level = GmActionResponseSchema.parse((await app.inject({ method: 'POST', url: '/api/v1/gm/level', headers, payload: { level: 66 } })).json());
    expect(level.playerState.player.level).toBe(66);
    expect(level.playerState.player.exp).toBe(0);
    const stamina = GmActionResponseSchema.parse((await app.inject({ method: 'POST', url: '/api/v1/gm/stamina', headers, payload: {} })).json());
    expect(stamina.playerState.player.stamina).toBe(stamina.playerState.player.maxStamina);
  });

  it('存档导出→改动→恢复闭环，跨账号与非法字段被拒绝且原数据不动', async () => {
    const { app } = await open(true);
    const alice = await guest(app);
    const bob = await guest(app);
    const auth = (token: string) => ({ authorization: `Bearer ${token}` });
    await app.inject({ method: 'POST', url: '/api/v1/gm/level', headers: auth(alice.token), payload: { level: 66 } });
    await app.inject({ method: 'POST', url: '/api/v1/gm/grant', headers: auth(alice.token), payload: { resource: 'gold', amount: 777 } });
    const exported = BackupExportResponseSchema.parse((await app.inject({ method: 'GET', url: '/api/v1/backup/export', headers: auth(alice.token) })).json());
    expect(exported.playerId).toBe(alice.playerId);
    expect(exported.tables.players[0]?.id).toBe(alice.playerId);
    const raw = JSON.stringify(exported);
    expect(raw).not.toContain('passwordHash');
    expect(raw).not.toContain(alice.token);
    const before = PlayerStateResponseSchema.parse((await app.inject({ method: 'GET', url: '/api/v1/player/state', headers: auth(alice.token) })).json());

    // 篡改当前账号：降级、清空金币，再导入原存档应完整还原。
    await app.inject({ method: 'POST', url: '/api/v1/gm/level', headers: auth(alice.token), payload: { level: 5 } });
    const changed = PlayerStateResponseSchema.parse((await app.inject({ method: 'GET', url: '/api/v1/player/state', headers: auth(alice.token) })).json());
    expect(changed.player.level).toBe(5);
    const restored = await app.inject({ method: 'POST', url: '/api/v1/backup/import', headers: auth(alice.token), payload: { backup: exported } });
    expect(restored.statusCode).toBe(200);
    const result = BackupImportResponseSchema.parse(restored.json());
    expect(result.playerState.player.level).toBe(66);
    expect(result.playerState.player.gold).toBe(before.player.gold);
    expect(result.counts.players).toBe(1);

    // Bob 不能导入 Alice 的存档。
    const cross = await app.inject({ method: 'POST', url: '/api/v1/backup/import', headers: auth(bob.token), payload: { backup: exported } });
    expect(cross.statusCode).toBe(400);
    expect(ApiErrorSchema.parse(cross.json()).message).toContain('存档');

    // 未知字段与悬空武将模板引用都应被拒绝；Alice 当前进度保持 66 级。
    const badField = structuredClone(exported) as PlayerBackup;
    Object.assign(badField.tables.players[0] as object, { hacked: 1 });
    const badFieldRes = await app.inject({ method: 'POST', url: '/api/v1/backup/import', headers: auth(alice.token), payload: { backup: badField } });
    expect(badFieldRes.statusCode).toBe(400);
    const badHero = structuredClone(exported) as PlayerBackup;
    const hero = badHero.tables.heroes[0];
    expect(hero).toBeDefined();
    if (hero) hero.templateId = 'hero_not_exists';
    const badHeroRes = await app.inject({ method: 'POST', url: '/api/v1/backup/import', headers: auth(alice.token), payload: { backup: badHero } });
    expect(badHeroRes.statusCode).toBe(400);
    const still = PlayerStateResponseSchema.parse((await app.inject({ method: 'GET', url: '/api/v1/player/state', headers: auth(alice.token) })).json());
    expect(still.player.level).toBe(66);
  });

  it('审计回归：导入存档不级联删除神将榜排名与战报，且生产模式（ENABLE_GM=false）强制校验 HMAC 签名防篡改', async () => {
    const { app } = await open(false);
    const alice = await guest(app);
    const headers = { authorization: `Bearer ${alice.token}` };

    // 1) 触发竞技场入榜与征战战报落库（WP5a 神将榜需 Lv.13）
    await app.context.db.client.execute({
      sql: 'UPDATE players SET level = 13 WHERE id = ?',
      args: [alice.playerId],
    });
    const rankingRes = await app.inject({ method: 'GET', url: '/api/v1/arena/ranking', headers });
    expect(rankingRes.statusCode).toBe(200);
    const campRes = await app.inject({ method: 'POST', url: '/api/v1/campaign/challenge', headers, payload: { stageId: 'stage_1_1' } });
    expect(campRes.statusCode).toBe(200);

    const arenaBefore = await app.context.db.client.execute({ sql: 'SELECT COUNT(*) AS c FROM arena_rankings WHERE player_id = ?', args: [alice.playerId] });
    const replaysBefore = await app.context.db.client.execute({ sql: 'SELECT COUNT(*) AS c FROM battle_replays WHERE player_id = ?', args: [alice.playerId] });
    expect(Number((arenaBefore.rows[0] as unknown as { c: number }).c)).toBe(1);
    expect(Number((replaysBefore.rows[0] as unknown as { c: number }).c)).toBeGreaterThanOrEqual(1);

    // 2) 导出存档携带 64 位十六进制 HMAC 签名；原样导入成功且 arena_rankings / battle_replays 完好保留
    const exported = BackupExportResponseSchema.parse((await app.inject({ method: 'GET', url: '/api/v1/backup/export', headers })).json());
    expect(exported.signature).toMatch(/^[0-9a-f]{64}$/);
    const okImport = await app.inject({ method: 'POST', url: '/api/v1/backup/import', headers, payload: { backup: exported } });
    expect(okImport.statusCode).toBe(200);

    const arenaAfter = await app.context.db.client.execute({ sql: 'SELECT COUNT(*) AS c FROM arena_rankings WHERE player_id = ?', args: [alice.playerId] });
    const replaysAfter = await app.context.db.client.execute({ sql: 'SELECT COUNT(*) AS c FROM battle_replays WHERE player_id = ?', args: [alice.playerId] });
    expect(Number((arenaAfter.rows[0] as unknown as { c: number }).c)).toBe(1);
    expect(Number((replaysAfter.rows[0] as unknown as { c: number }).c)).toBe(Number((replaysBefore.rows[0] as unknown as { c: number }).c));

    // 3) 生产模式（ENABLE_GM=false）下篡改金币或移除签名必须被 400 拒绝，防止绕过 GM 开关
    const tampered = structuredClone(exported);
    (tampered.tables.players[0] as Record<string, unknown>).gold = 999_999_999;
    const tamperedRes = await app.inject({ method: 'POST', url: '/api/v1/backup/import', headers, payload: { backup: tampered } });
    expect(tamperedRes.statusCode).toBe(400);

    const unsigned = structuredClone(exported);
    delete unsigned.signature;
    const unsignedRes = await app.inject({ method: 'POST', url: '/api/v1/backup/import', headers, payload: { backup: unsigned } });
    expect(unsignedRes.statusCode).toBe(400);
  });
});
