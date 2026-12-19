import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { HeroTableFileSchema, ItemTableFileSchema } from '../index.js';
import {
  P7PveTowersConfigSchema,
  P7SealDevilChallengeRequestSchema,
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
});
