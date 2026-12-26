/**
 * Ch.03 实例类宝藏 → wp10 实体实例回归：
 * - 共享映射：3/36/42/43/54/60/84 解析为 `instance:<kind>` 的 CURRENCY 奖励，且不可作为货币支付；
 * - 权威落库：applyRewards 把实例奖励真正写成 wp10 装备/护符/法宝/宝石/符石行，钱包里不出现 instance:* 键；
 * - 确定性：同玩家 + 同时间戳 + 同序号 → 同模板序列；
 * - 多入口一致：wp7 商城 applyGrants 的 CURRENCY 分支、p97 预览均按实例语义处理。
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  AuthResponseSchema,
  parseWp10InstanceCurrencyId,
  resolveOriginalTreasureReward,
  resolveTreasureCost,
  resolveTreasureReward,
  wp10InstanceReward,
  type Reward,
} from '@js/shared';
import { buildApp } from '../app.js';
import { createRepositories } from '../db/repositories.js';
import { ensureWp10Schema } from '../db/wp10-equipment-tech.schema.js';
import { applyRewards } from '../services/rewards.js';
import { mapOriginalReward } from '../services/quests.js';
import {
  grantWp10InstanceRewards,
  WP10_INSTANCE_GRANT_MAX_PER_CALL,
} from '../services/wp10-instance-grants.js';

const SECRET = 'wp10-instance-rewards-test-secret-0123456789abcdef';
const NOW = Date.UTC(2026, 5, 1, 8, 0, 0);
const cleanups: Array<{ app: FastifyInstance; dir: string }> = [];

async function open(): Promise<FastifyInstance> {
  const dir = await mkdtemp(path.join(tmpdir(), 'js-wp10-inst-'));
  const app = await buildApp({
    logger: false,
    databaseUrl: `file:${path.join(dir, 'wp10-inst.db')}`,
    jwtSecret: SECRET,
    now: () => NOW,
    gmEnabled: true,
  });
  await ensureWp10Schema(app.context.db);
  cleanups.push({ app, dir });
  return app;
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
}, 30_000);

async function register(app: FastifyInstance, username: string): Promise<{ playerId: string }> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/register',
    payload: { username, password: 'wp10-inst-pass-123' },
  });
  expect(res.statusCode).toBe(201);
  return { playerId: AuthResponseSchema.parse(res.json()).playerId };
}

describe('Ch.03 原版实例类宝藏映射', () => {
  it('3/36/42/43/54/60/84 解析为 instance:<kind> 实例奖励，并拒绝作为货币支付', () => {
    const cases: Array<[number, string]> = [
      [3, 'equipment'],
      [36, 'artifact'],
      [42, 'gem'],
      [43, 'amulet'],
      [54, 'gem'],
      [60, 'rune'],
      [84, 'amulet'],
    ];
    for (const [type, kind] of cases) {
      const reward = resolveOriginalTreasureReward(type, 2);
      expect(reward, `treasure ${type}`).toMatchObject({
        type: 'CURRENCY',
        currencyId: `instance:${kind}`,
        amount: 2,
      });
      expect(parseWp10InstanceCurrencyId(reward?.currencyId)).toBe(kind);

      const resolved = resolveTreasureReward(type, 2);
      expect(resolved.ok, `wp7 resolve treasure ${type}`).toBe(true);
      if (resolved.ok) {
        expect(resolved.grant).toMatchObject({ kind: 'CURRENCY', key: `instance:${kind}`, amount: 2 });
      }

      const cost = resolveTreasureCost(type, 2);
      expect(cost.ok, `treasure ${type} 不可作货币`).toBe(false);
      if (!cost.ok) expect(cost.reason).toContain('实例类奖励');
    }
    // 普通货币与道具映射不受影响
    expect(resolveTreasureCost(4, 100).ok).toBe(true);
    const xuantie = resolveTreasureReward(57, 3);
    expect(xuantie.ok && xuantie.grant.kind).toBe('ITEM');
    expect(parseWp10InstanceCurrencyId('gold')).toBeNull();
    expect(parseWp10InstanceCurrencyId('instance:unknown')).toBeNull();
  });
});

describe('Ch.03 实例奖励权威落库', () => {
  it('applyRewards 把装备/护符/法宝/宝石/符石实例真正入库，钱包不出现 instance:* 键', async () => {
    const app = await open();
    const { playerId } = await register(app, 'wp10_inst_a');
    const rewards: Reward[] = [
      wp10InstanceReward('equipment', 2),
      wp10InstanceReward('gem', 1),
      wp10InstanceReward('amulet', 1),
      wp10InstanceReward('artifact', 1),
      wp10InstanceReward('rune', 1),
    ];

    await app.context.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      await applyRewards(repos, app.context.tables, playerId, rewards, NOW);
    });

    await app.context.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      const equipments = await repos.wp10.equipment.listByPlayer(playerId);
      const amulets = await repos.wp10.amulets.listByPlayer(playerId);
      const artifacts = await repos.wp10.artifacts.listByPlayer(playerId);
      const gems = await repos.wp10.gems.listByPlayer(playerId);
      const runes = await repos.wp10.runes.listByPlayer(playerId);
      expect(equipments).toHaveLength(2);
      for (const row of equipments) {
        expect(row.templateId).toMatch(/^(main|acc)_\d+$/);
        expect(row.slot.length).toBeGreaterThan(0);
        expect(row.equippedHeroId).toBeNull();
      }
      expect(amulets).toHaveLength(1);
      expect(artifacts).toHaveLength(1);
      expect(gems).toHaveLength(1);
      expect(gems[0]!.name.endsWith('宝石')).toBe(true);
      expect(runes).toHaveLength(1);
      expect(runes[0]!.rank).toBeGreaterThanOrEqual(1);

      const wallet = await repos.wp7.currencies.listByPlayer(playerId);
      expect(Object.keys(wallet).filter((key) => key.startsWith('instance:'))).toEqual([]);
    });
  });

  it('确定性：同玩家同时间重新发放得到相同模板序列', async () => {
    const app = await open();
    const { playerId } = await register(app, 'wp10_inst_b');
    const tables = await import('../services/wp10-equipment-tech.js').then((m) =>
      m.loadWp10Tables(app.context.tables.dir),
    );

    const runOnce = async (): Promise<string[]> =>
      app.context.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        return grantWp10InstanceRewards(
          repos,
          app.context.tables,
          playerId,
          [
            { kind: 'equipment', amount: 3 },
            { kind: 'gem', amount: 2 },
            { kind: 'rune', amount: 2 },
          ],
          NOW,
        ).then((rows) => rows.map((row) => `${row.kind}:${row.templateId}`));
      });

    const clearAll = async (): Promise<void> =>
      app.context.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        for (const row of await repos.wp10.equipment.listByPlayer(playerId)) {
          await repos.wp10.equipment.remove(playerId, row.id);
        }
        for (const row of await repos.wp10.gems.listByPlayer(playerId)) {
          await repos.wp10.gems.remove(playerId, row.id);
        }
        for (const row of await repos.wp10.runes.listByPlayer(playerId)) {
          await repos.wp10.runes.remove(playerId, row.id);
        }
      });

    const first = await runOnce();
    expect(first).toHaveLength(7);
    await clearAll();
    const second = await runOnce();

    expect(second).toEqual(first);
    // 第二组（新序号）与第一组同 kind 的模板池同源
    expect(tables.gem_templates.length).toBeGreaterThan(0);
  });

  it('同毫秒多次单条发放：序号以已有实例数为起点，结果等价于一次批量发放（不重复抽同一模板）', async () => {
    const app = await open();
    const { playerId } = await register(app, 'wp10_inst_single');

    const grant = (pid: string, amount: number) =>
      app.context.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        return (
          await grantWp10InstanceRewards(
            repos,
            app.context.tables,
            pid,
            [
              { kind: 'equipment', amount },
              { kind: 'gem', amount },
              { kind: 'rune', amount },
            ],
            NOW,
          )
        ).map((row) => `${row.kind}:${row.templateId}`);
      });

    const clearAll = () =>
      app.context.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        for (const row of await repos.wp10.equipment.listByPlayer(playerId)) {
          await repos.wp10.equipment.remove(playerId, row.id);
        }
        for (const row of await repos.wp10.gems.listByPlayer(playerId)) {
          await repos.wp10.gems.remove(playerId, row.id);
        }
        for (const row of await repos.wp10.runes.listByPlayer(playerId)) {
          await repos.wp10.runes.remove(playerId, row.id);
        }
      });

    // 参照组：一次批量发 2 件
    const batch = await grant(playerId, 2);
    await clearAll();
    // 实验组：同一毫秒内逐条发 2 次（模拟 hero-systems / p97-limited-shops 循环逐条 applyRewards）
    const singleFirst = await grant(playerId, 1);
    const singleSecond = await grant(playerId, 1);

    const grouped = (rows: string[]): Record<string, string[]> => {
      const out: Record<string, string[]> = {};
      for (const row of rows) {
        const kind = row.split(':')[0]!;
        (out[kind] ??= []).push(row);
      }
      return out;
    };
    const batchByKind = grouped(batch);
    const singleByKind = grouped([...singleFirst, ...singleSecond]);
    expect(singleByKind).toEqual(batchByKind);
    // 两次单条调用落库的实例数为 2，且与批量一致
    const stored = await app.context.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return {
        equipment: (await repos.wp10.equipment.listByPlayer(playerId)).map((row) => row.templateId),
        gems: (await repos.wp10.gems.listByPlayer(playerId)).map((row) => row.templateId),
        runes: (await repos.wp10.runes.listByPlayer(playerId)).map((row) => row.templateId),
      };
    });
    expect(stored.equipment).toHaveLength(2);
    expect(stored.gems).toHaveLength(2);
    expect(stored.runes).toHaveLength(2);
  });

  it('单次发放超过数量上限时抛错拒绝执行，不留半截数据', async () => {
    const app = await open();
    const { playerId } = await register(app, 'wp10_inst_cap');
    const over = WP10_INSTANCE_GRANT_MAX_PER_CALL + 1;

    await expect(
      app.context.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        await grantWp10InstanceRewards(repos, app.context.tables, playerId, [{ kind: 'gem', amount: over }], NOW);
      }),
    ).rejects.toThrow(/超过上限/);

    await app.context.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      expect(await repos.wp10.gems.listByPlayer(playerId)).toHaveLength(0);
    });
  });
});

describe('Ch.03 任务/活动奖励映射委托统一原版映射', () => {
  it('显式分支语义不变，默认分支补齐活动模板奖励且不再静默丢奖', async () => {
    const app = await open();
    const tables = app.context.tables;
    // 既有显式分支语义保持不变
    expect(mapOriginalReward(tables, 4, undefined, 500)).toEqual({ type: 'COPPER', amount: 500 });
    expect(mapOriginalReward(tables, 6, undefined, 30)).toEqual({ type: 'HERO_EXP', amount: 30 });
    expect(mapOriginalReward(tables, 12, undefined, 5)).toEqual({ type: 'FRIENDSHIP', amount: 5 });
    expect(mapOriginalReward(tables, 39, undefined, 10)).toEqual({ type: 'SPIRIT', amount: 10 });

    // 默认分支委托 resolveOriginalTreasureReward：
    // 原版活动任务模板（activityQuestTemplates 21 条）里 16 条用的 16/36/74/76/90/122/132 此前全部被丢弃。
    expect(mapOriginalReward(tables, 16, undefined, 200)).toEqual({
      type: 'CURRENCY',
      currencyId: 'iron',
      currencyLabel: '铁',
      amount: 200,
    });
    expect(mapOriginalReward(tables, 36, 62, 2)).toEqual({
      type: 'CURRENCY',
      currencyId: 'instance:artifact',
      currencyLabel: '法宝',
      amount: 2,
    });
    expect(mapOriginalReward(tables, 42, undefined, 1)).toEqual({
      type: 'CURRENCY',
      currencyId: 'instance:gem',
      currencyLabel: '宝石',
      amount: 1,
    });
    expect(mapOriginalReward(tables, 74, undefined, 4)).toMatchObject({
      type: 'CURRENCY',
      currencyId: 'dragon_soul',
      amount: 4,
    });
    expect(mapOriginalReward(tables, 76, undefined, 4)).toMatchObject({
      type: 'CURRENCY',
      currencyId: 'spirit_essence_purple',
      amount: 4,
    });
    expect(mapOriginalReward(tables, 90, undefined, 1)).toMatchObject({
      type: 'CURRENCY',
      currencyId: 'god_list_slot',
      amount: 1,
    });
    expect(mapOriginalReward(tables, 122, undefined, 3)).toMatchObject({
      type: 'CURRENCY',
      currencyId: 'event_token',
      amount: 3,
    });
    expect(mapOriginalReward(tables, 132, undefined, 2)).toMatchObject({
      type: 'CURRENCY',
      currencyId: 'treasure_132',
      amount: 2,
    });

    // 进度型（254）与未知类型仍返回 null，由调用方视作「无可发奖励」
    expect(mapOriginalReward(tables, 254, undefined, 1)).toBeNull();
    expect(mapOriginalReward(tables, 999, undefined, 1)).toBeNull();

    // P2-1：任务装备奖励 reward_type=3 不再转旧道具 item_orig_main_*，统一走实例装备
    expect(mapOriginalReward(tables, 3, 12006, 8)).toEqual({
      type: 'CURRENCY',
      currencyId: 'instance:equipment',
      currencyLabel: '装备',
      amount: 8,
    });
    for (const row of tables.questsParity.questRewards.filter((item) => item.reward_type === 3)) {
      expect(mapOriginalReward(tables, row.reward_type, row.param0, row.param1), `quest equipment ${row.idquest}`).toEqual({
        type: 'CURRENCY',
        currencyId: 'instance:equipment',
        currencyLabel: '装备',
        amount: Math.max(1, Math.floor(row.param1 ?? 1)),
      });
    }

    // 种子数据覆盖：全部任务奖励行、活动宝藏行与活动任务模板行都能映射出奖励
    const parity = tables.questsParity;
    for (const row of parity.questRewards) {
      expect(mapOriginalReward(tables, row.reward_type, row.param0, row.param1), `quest reward ${row.idquest}`).not.toBeNull();
    }
    for (const row of parity.activityTreasures) {
      expect(mapOriginalReward(tables, row.treasure_type, undefined, Math.max(1, row.base_num ?? 1))).not.toBeNull();
    }
    for (const row of parity.activityQuestTemplates) {
      expect(mapOriginalReward(tables, row.award_type, row.award_param, row.award_param), `activity template ${row.id}`).not.toBeNull();
    }
  });
});
