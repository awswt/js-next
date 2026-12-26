import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { HeroTableFileSchema, ItemTableFileSchema } from '../index.js';
import {
  P7PveTowersConfigSchema,
  P7SealDevilChallengeRequestSchema,
  P7SealDevilGroupClaimRequestSchema,
  P7SealDevilGroupCreateRequestSchema,
  P7SealDevilGroupFightRequestSchema,
  P7SealDevilGroupInviteRequestSchema,
  P7SealDevilGroupJoinRequestSchema,
  P7SealDevilGroupLeaveRequestSchema,
  P7SealDevilGroupReadyRequestSchema,
  P7SealDevilGroupSetGenRequestSchema,
  P7SealDevilGroupSettleRequestSchema,
  SEAL_DEVIL_GROUP_STATUSES,
  P7TowerChallengeRequestSchema,
  P7TowerLotteryDrawRequestSchema,
  P7TowerLotteryRemoveRequestSchema,
  P7TowerSweepRequestSchema,
  P7TrialChallengeRequestSchema,
} from './p7-pve-towers.schema.js';

const here = dirname(fileURLToPath(import.meta.url));
const SEED_DIR = resolve(here, '../../../../data/tables/seed');

const heroes = HeroTableFileSchema.parse(
  JSON.parse(readFileSync(resolve(SEED_DIR, 'heroes.json'), 'utf8')),
);
const items = ItemTableFileSchema.parse(
  JSON.parse(readFileSync(resolve(SEED_DIR, 'items.json'), 'utf8')),
);
const rawConfig: unknown = JSON.parse(
  readFileSync(resolve(SEED_DIR, 'p7-pve-towers.json'), 'utf8'),
);

const heroIds = new Set(heroes.map((hero) => hero.id));
const itemIds = new Set(items.map((item) => item.id));

describe('Phase 7 WT-3 p7-pve-towers.json 契约与外键闭合校验', () => {
  it('完整通过 P7PveTowersConfigSchema 校验且包含三玩法数据', () => {
    const parsed = P7PveTowersConfigSchema.parse(rawConfig);
    expect(parsed.tower.towers).toHaveLength(5);
    expect(parsed.tower.floors).toHaveLength(50);
    expect(parsed.sealDevil.bosses).toHaveLength(8);
    expect(parsed.sealDevil.damageTiers.length).toBeGreaterThanOrEqual(4);
    expect(parsed.trials.stages.length).toBeGreaterThanOrEqual(20);
  });

  it('通天塔所有敌方 heroId、道具奖励与宝箱抽奖池 100% 闭合', () => {
    const cfg = P7PveTowersConfigSchema.parse(rawConfig);
    const floorsWithChest = cfg.tower.floors.filter((f) => f.chestPool.length > 0);
    expect(floorsWithChest.length).toBeGreaterThanOrEqual(35);

    for (const floor of cfg.tower.floors) {
      const slots = new Set<number>();
      for (const enemy of floor.enemies) {
        expect(heroIds.has(enemy.heroId), `通天塔第 ${floor.floor} 层无效武将 ${enemy.heroId}`).toBe(true);
        expect(slots.has(enemy.slot)).toBe(false);
        slots.add(enemy.slot);
      }
      for (const r of [...floor.firstClearRewards, ...floor.sweepRewards]) {
        if (r.type === 'ITEM') {
          expect(itemIds.has(r.itemId!), `通天塔第 ${floor.floor} 层无效道具 ${r.itemId}`).toBe(true);
        }
      }
      for (const chest of floor.chestPool) {
        expect(chest.weight).toBeGreaterThan(0);
        if (chest.reward.type === 'ITEM') {
          expect(itemIds.has(chest.reward.itemId!), `通天塔宝箱无效道具 ${chest.reward.itemId}`).toBe(true);
        }
      }
    }
  });

  it('封魔 Boss 波次与累计伤害档位奖励外键 100% 闭合', () => {
    const cfg = P7PveTowersConfigSchema.parse(rawConfig);
    for (const boss of cfg.sealDevil.bosses) {
      expect(heroIds.has(boss.bossHeroId), `封魔 Boss 无效武将 ${boss.bossHeroId}`).toBe(true);
      expect(boss.waves).toHaveLength(3);
      for (const wave of boss.waves) {
        for (const enemy of wave.enemies) {
          expect(heroIds.has(enemy.heroId), `封魔波次无效武将 ${enemy.heroId}`).toBe(true);
        }
        for (const r of wave.clearRewards) {
          if (r.type === 'ITEM') {
            expect(itemIds.has(r.itemId!), `封魔波次无效道具 ${r.itemId}`).toBe(true);
          }
        }
      }
    }
    for (const tier of cfg.sealDevil.damageTiers) {
      for (const r of tier.rewards) {
        if (r.type === 'ITEM') {
          expect(itemIds.has(r.itemId!), `封魔档位无效道具 ${r.itemId}`).toBe(true);
        }
      }
    }
  });

  it('精英试炼关卡敌方 heroId 与奖励外键 100% 闭合', () => {
    const cfg = P7PveTowersConfigSchema.parse(rawConfig);
    for (const stage of cfg.trials.stages) {
      expect(heroIds.has(stage.bossHeroId), `试炼 Boss 无效武将 ${stage.bossHeroId}`).toBe(true);
      for (const enemy of stage.enemies) {
        expect(heroIds.has(enemy.heroId), `试炼无效武将 ${enemy.heroId}`).toBe(true);
      }
      for (const r of [...stage.firstClearRewards, ...stage.clearRewards]) {
        if (r.type === 'ITEM') {
          expect(itemIds.has(r.itemId!), `试炼无效道具 ${r.itemId}`).toBe(true);
        }
      }
    }
  });

  it('REST 请求入参 Schema 严格校验边界并拒绝非法字段', () => {
    expect(P7TowerChallengeRequestSchema.safeParse({ floor: 1 }).success).toBe(true);
    expect(P7TowerChallengeRequestSchema.safeParse({ floor: 0 }).success).toBe(false);
    expect(P7TowerChallengeRequestSchema.safeParse({ floor: 1, extra: true }).success).toBe(false);

    expect(P7TowerSweepRequestSchema.safeParse({}).success).toBe(true);
    expect(P7TowerSweepRequestSchema.safeParse({ toFloor: 3 }).success).toBe(true);
    expect(P7TowerLotteryRemoveRequestSchema.safeParse({ floor: 3, itemId: 'chest_1_3_6' }).success).toBe(true);
    expect(P7TowerLotteryDrawRequestSchema.safeParse({ floor: 3 }).success).toBe(true);

    expect(P7SealDevilChallengeRequestSchema.safeParse({ bossId: 'seal_boss_1', waveIndex: 2 }).success).toBe(true);
    expect(P7SealDevilChallengeRequestSchema.safeParse({ bossId: 'seal_boss_1', waveIndex: 4 }).success).toBe(false);

    expect(P7TrialChallengeRequestSchema.safeParse({ trialId: 'trial_62' }).success).toBe(true);
    expect(P7TrialChallengeRequestSchema.safeParse({ trialId: '' }).success).toBe(false);
  });

  it('R3-B 封魔组队配置：共享 Boss 血量、人数上限、贡献系数与名次/通关奖励闭合', () => {
    const cfg = P7PveTowersConfigSchema.parse(rawConfig);
    const group = cfg.sealDevil.group;
    expect(group.maxMembers).toBe(4);
    expect(group.listLimit).toBeGreaterThan(0);
    expect(group.contributionWeightPct).toBeGreaterThan(0);

    // 名次奖励：覆盖 1..maxMembers 连续名次
    const ranks = group.rankRewards.map((r) => r.rank).sort((a, b) => a - b);
    expect(ranks).toEqual(Array.from({ length: group.maxMembers }, (_, i) => i + 1));

    // 每个 Boss 都配置了共享血量（正整数）
    for (const boss of cfg.sealDevil.bosses) {
      expect(Number.isInteger(boss.assistHp)).toBe(true);
      expect(boss.assistHp).toBeGreaterThan(0);
    }

    // 名次奖励与通关额外奖励中的道具 100% 闭合
    for (const tier of [...group.rankRewards.flatMap((r) => r.rewards), ...group.bossClearBonus]) {
      if (tier.type === 'ITEM') {
        expect(itemIds.has(tier.itemId!), `封魔组队奖励无效道具 ${tier.itemId}`).toBe(true);
      }
    }
    // 玄铁材料必须出现在名次奖励与通关奖励中
    const rankItemIds = new Set(
      group.rankRewards.flatMap((r) => r.rewards.filter((x) => x.type === 'ITEM').map((x) => x.itemId)),
    );
    expect(rankItemIds.has('item_mat_xuantie')).toBe(true);
    expect(group.bossClearBonus.some((x) => x.type === 'ITEM' && x.itemId === 'item_mat_xuantie')).toBe(true);

    // 重复名次 / 名次越界 / 缺少第 1 名会被 superRefine 拒绝
    const base = JSON.parse(JSON.stringify(rawConfig)) as { sealDevil: { group: { rankRewards: { rank: number }[] } } };
    base.sealDevil.group.rankRewards[1]!.rank = 1;
    expect(P7PveTowersConfigSchema.safeParse(base).success).toBe(false);
    const base2 = JSON.parse(JSON.stringify(rawConfig)) as { sealDevil: { group: { rankRewards: { rank: number }[] } } };
    base2.sealDevil.group.rankRewards[0]!.rank = 9;
    expect(P7PveTowersConfigSchema.safeParse(base2).success).toBe(false);
  });

  it('R3-B 封魔组队 REST 请求 Schema 边界：严格拒绝未知字段与非法值', () => {
    expect(SEAL_DEVIL_GROUP_STATUSES).toEqual(['waiting', 'ready', 'fighting', 'settled']);

    // 建房：空对象使用默认 Boss/波次；可选 isPublic/bossId/waveIndex
    expect(P7SealDevilGroupCreateRequestSchema.safeParse({}).success).toBe(true);
    expect(P7SealDevilGroupCreateRequestSchema.safeParse({ bossId: 'seal_boss_1', waveIndex: 3, isPublic: false }).success).toBe(true);
    expect(P7SealDevilGroupCreateRequestSchema.safeParse({ waveIndex: 4 }).success).toBe(false);
    expect(P7SealDevilGroupCreateRequestSchema.safeParse({ waveIndex: 0 }).success).toBe(false);
    expect(P7SealDevilGroupCreateRequestSchema.safeParse({ bossId: '' }).success).toBe(false);
    expect(P7SealDevilGroupCreateRequestSchema.safeParse({ extra: true }).success).toBe(false);

    // 加入：groupId 或 inviteCode 至少其一；空对象/未知字段拒绝
    expect(P7SealDevilGroupJoinRequestSchema.safeParse({}).success).toBe(false);
    expect(P7SealDevilGroupJoinRequestSchema.safeParse({ groupId: 'sdg_1' }).success).toBe(true);
    expect(P7SealDevilGroupJoinRequestSchema.safeParse({ inviteCode: 'ABC123' }).success).toBe(true);
    expect(P7SealDevilGroupJoinRequestSchema.safeParse({ groupId: 'sdg_1', inviteCode: 'ABC123' }).success).toBe(true);
    expect(P7SealDevilGroupJoinRequestSchema.safeParse({ groupId: 'sdg_1', extra: 1 }).success).toBe(false);
    expect(P7SealDevilGroupJoinRequestSchema.safeParse({ inviteCode: 'A' }).success).toBe(false);

    // 准备 / 邀请 / 设定目标
    expect(P7SealDevilGroupReadyRequestSchema.safeParse({ ready: true }).success).toBe(true);
    expect(P7SealDevilGroupReadyRequestSchema.safeParse({ ready: 'yes' }).success).toBe(false);
    expect(P7SealDevilGroupReadyRequestSchema.safeParse({}).success).toBe(false);
    expect(P7SealDevilGroupInviteRequestSchema.safeParse({}).success).toBe(true);
    expect(P7SealDevilGroupInviteRequestSchema.safeParse({ invitePlayerId: 'p1' }).success).toBe(true);
    expect(P7SealDevilGroupInviteRequestSchema.safeParse({ invitePlayerId: '' }).success).toBe(false);
    expect(P7SealDevilGroupSetGenRequestSchema.safeParse({ bossId: 'seal_boss_1', waveIndex: 2 }).success).toBe(true);
    expect(P7SealDevilGroupSetGenRequestSchema.safeParse({ bossId: 'seal_boss_1', waveIndex: 4 }).success).toBe(false);
    expect(P7SealDevilGroupSetGenRequestSchema.safeParse({ bossId: 'seal_boss_1' }).success).toBe(false);

    // 空体动作：离开 / 开战 / 结算 / 领奖
    for (const schema of [
      P7SealDevilGroupLeaveRequestSchema,
      P7SealDevilGroupFightRequestSchema,
      P7SealDevilGroupSettleRequestSchema,
      P7SealDevilGroupClaimRequestSchema,
    ]) {
      expect(schema.safeParse({}).success).toBe(true);
      expect(schema.safeParse({ extra: true }).success).toBe(false);
    }
  });
});
