import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { HeroTableFileSchema, ItemTableFileSchema } from '../index.js';
import {
  P7PveTowersConfigSchema,
  P7SealDevilChallengeRequestSchema,
  P7SealDevilGroupCreateRequestSchema,
  P7SealDevilGroupFightRequestSchema,
  P7SealDevilGroupInviteRequestSchema,
  P7SealDevilGroupJoinRequestSchema,
  P7SealDevilGroupKickRequestSchema,
  P7SealDevilGroupLeaveRequestSchema,
  P7SealDevilGroupReadyRequestSchema,
  P7SealDevilGroupRewardRequestSchema,
  P7SealDevilGroupSetGenRequestSchema,
  SEAL_DEVIL_GROUP_ADVISORIES,
  SEAL_DEVIL_GROUP_INVITE_SCOPES,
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

  it('R3-B 封魔组队配置（原版）：4 人队、24 个 sealdevil_campaigns 阶段映射、起始等级与奖励闭合', () => {
    const cfg = P7PveTowersConfigSchema.parse(rawConfig);
    const group = cfg.sealDevil.group;
    expect(group.maxMembers).toBe(4);
    expect(group.listLimit).toBeGreaterThan(0);
    expect(group.messageLimit).toBeGreaterThan(0);
    expect('rankRewards' in group).toBe(false);
    expect('bossClearBonus' in group).toBe(false);
    expect('assistHp' in cfg.sealDevil.bosses[0]!).toBe(false);

    // 4 象 × 6 阶 = 24 个原版战役映射；每象 3 步（idstage=i, idstep=1..3），campaignId 全表唯一
    const campaignIds = new Set<number>();
    for (const boss of cfg.sealDevil.bosses) {
      expect(boss.stageOrder).toBeGreaterThanOrEqual(1);
      expect(boss.stageOrder).toBeLessThanOrEqual(8);
      const tabs = new Set<'NORMAL' | 'ELITE' | 'BOSS'>();
      for (const wave of boss.waves) {
        expect(wave.sourceCampaignId).toBeGreaterThan(0);
        expect(campaignIds.has(wave.sourceCampaignId)).toBe(false);
        campaignIds.add(wave.sourceCampaignId);
        expect(wave.startLevel).toBeGreaterThan(0);
        tabs.add(wave.difficulty);
        for (const r of wave.clearRewards) {
          if (r.type === 'ITEM') {
            expect(itemIds.has(r.itemId!), `封魔组队波次无效道具 ${r.itemId}`).toBe(true);
          }
        }
      }
      expect(tabs.size).toBe(3);
    }
    expect(campaignIds.size).toBe(24);

    // 玄铁材料沿用原单人波次掉落表（clearRewards）
    const allItemIds = new Set(
      cfg.sealDevil.bosses.flatMap((b) =>
        b.waves.flatMap((w) => w.clearRewards.filter((x) => x.type === 'ITEM').map((x) => x.itemId)),
      ),
    );
    expect(allItemIds.has('item_mat_xuantie')).toBe(true);

    // 重复 campaignId / 重复 (boss, waveIndex) / 超过 4 人会被拒绝
    const base = JSON.parse(JSON.stringify(rawConfig)) as {
      sealDevil: { bosses: { waves: { sourceCampaignId: number; waveIndex: number }[] }[]; group: { maxMembers: number } };
    };
    base.sealDevil.bosses[0]!.waves[1]!.sourceCampaignId = base.sealDevil.bosses[0]!.waves[0]!.sourceCampaignId;
    expect(P7PveTowersConfigSchema.safeParse(base).success).toBe(false);
    const base2 = JSON.parse(JSON.stringify(rawConfig)) as {
      sealDevil: { bosses: { waves: { waveIndex: number }[] }[] };
    };
    base2.sealDevil.bosses[0]!.waves[1]!.waveIndex = base2.sealDevil.bosses[0]!.waves[0]!.waveIndex;
    expect(P7PveTowersConfigSchema.safeParse(base2).success).toBe(false);
    const base3 = JSON.parse(JSON.stringify(rawConfig)) as { sealDevil: { group: { maxMembers: number } } };
    base3.sealDevil.group.maxMembers = 5;
    expect(P7PveTowersConfigSchema.safeParse(base3).success).toBe(false);
  });

  it('R3-B 封魔组队 REST 请求 Schema 边界（原版协议语义）：严格拒绝未知字段与非法值', () => {
    expect(SEAL_DEVIL_GROUP_STATUSES).toEqual(['waiting', 'ended']);
    expect(SEAL_DEVIL_GROUP_INVITE_SCOPES).toEqual(['nearby', 'global']);
    expect(SEAL_DEVIL_GROUP_ADVISORIES).toEqual(['NOT_ALL_READY', 'MEMBER_COUNT_LT_4']);

    // CSSealDevilCreateGroup_0x16c{stage, step}：bossId + waveIndex 必填
    expect(P7SealDevilGroupCreateRequestSchema.safeParse({}).success).toBe(false);
    expect(P7SealDevilGroupCreateRequestSchema.safeParse({ bossId: 'seal_boss_1', waveIndex: 3 }).success).toBe(true);
    expect(P7SealDevilGroupCreateRequestSchema.safeParse({ waveIndex: 4 }).success).toBe(false);
    expect(P7SealDevilGroupCreateRequestSchema.safeParse({ bossId: 'seal_boss_1', waveIndex: 4 }).success).toBe(false);
    expect(P7SealDevilGroupCreateRequestSchema.safeParse({ waveIndex: 0 }).success).toBe(false);
    expect(P7SealDevilGroupCreateRequestSchema.safeParse({ bossId: '' }).success).toBe(false);
    expect(P7SealDevilGroupCreateRequestSchema.safeParse({ bossId: 'seal_boss_1', waveIndex: 1, extra: true }).success).toBe(false);
    // 旧自造字段（isPublic）已移除
    expect(P7SealDevilGroupCreateRequestSchema.safeParse({ bossId: 'seal_boss_1', waveIndex: 1, isPublic: true }).success).toBe(false);

    // CSSealDevilJoin_0x16e{idleader}：leaderId 或 groupId 至少其一
    expect(P7SealDevilGroupJoinRequestSchema.safeParse({}).success).toBe(false);
    expect(P7SealDevilGroupJoinRequestSchema.safeParse({ leaderId: 'p1' }).success).toBe(true);
    expect(P7SealDevilGroupJoinRequestSchema.safeParse({ groupId: 'sdg_1' }).success).toBe(true);
    expect(P7SealDevilGroupJoinRequestSchema.safeParse({ leaderId: 'p1', groupId: 'sdg_1' }).success).toBe(true);
    expect(P7SealDevilGroupJoinRequestSchema.safeParse({ groupId: 'sdg_1', extra: 1 }).success).toBe(false);
    expect(P7SealDevilGroupJoinRequestSchema.safeParse({ leaderId: '' }).success).toBe(false);
    // 旧自造字段（inviteCode）已移除
    expect(P7SealDevilGroupJoinRequestSchema.safeParse({ inviteCode: 'ABC123' }).success).toBe(false);

    // CSSealDevilSetReady_0x17c{is_ready}
    expect(P7SealDevilGroupReadyRequestSchema.safeParse({ ready: true }).success).toBe(true);
    expect(P7SealDevilGroupReadyRequestSchema.safeParse({ ready: 'yes' }).success).toBe(false);
    expect(P7SealDevilGroupReadyRequestSchema.safeParse({}).success).toBe(false);

    // 队长踢人
    expect(P7SealDevilGroupKickRequestSchema.safeParse({ playerId: 'p1' }).success).toBe(true);
    expect(P7SealDevilGroupKickRequestSchema.safeParse({}).success).toBe(false);
    expect(P7SealDevilGroupKickRequestSchema.safeParse({ playerId: '' }).success).toBe(false);
    expect(P7SealDevilGroupKickRequestSchema.safeParse({ playerId: 'p1', extra: true }).success).toBe(false);

    // CSSealDevilInvite_0x175{global_invite}
    expect(P7SealDevilGroupInviteRequestSchema.safeParse({ globalInvite: true }).success).toBe(true);
    expect(P7SealDevilGroupInviteRequestSchema.safeParse({ globalInvite: false }).success).toBe(true);
    expect(P7SealDevilGroupInviteRequestSchema.safeParse({}).success).toBe(false);
    expect(P7SealDevilGroupInviteRequestSchema.safeParse({ globalInvite: 'yes' }).success).toBe(false);
    expect(P7SealDevilGroupInviteRequestSchema.safeParse({ invitePlayerId: 'p1' }).success).toBe(false);

    // CSSealDevilSetGen_0x171{genid, pos}：布阵（非改目标）
    expect(P7SealDevilGroupSetGenRequestSchema.safeParse({ genId: '0', pos: 0 }).success).toBe(true);
    expect(P7SealDevilGroupSetGenRequestSchema.safeParse({ genId: 'hero_template_1', pos: 3 }).success).toBe(true);
    expect(P7SealDevilGroupSetGenRequestSchema.safeParse({ genId: 'hero_template_1', pos: 4 }).success).toBe(false);
    expect(P7SealDevilGroupSetGenRequestSchema.safeParse({ genId: 'hero_template_1', pos: -1 }).success).toBe(false);
    expect(P7SealDevilGroupSetGenRequestSchema.safeParse({ genId: '', pos: 0 }).success).toBe(false);
    expect(P7SealDevilGroupSetGenRequestSchema.safeParse({ genId: '0', pos: 1, extra: true }).success).toBe(false);
    // 旧自造字段（bossId/waveIndex）不再是 SetGen 的入参
    expect(P7SealDevilGroupSetGenRequestSchema.safeParse({ bossId: 'seal_boss_1', waveIndex: 2 }).success).toBe(false);

    // 空体动作：离开 / 开战 / ShowReward 领奖
    for (const schema of [
      P7SealDevilGroupLeaveRequestSchema,
      P7SealDevilGroupFightRequestSchema,
      P7SealDevilGroupRewardRequestSchema,
    ]) {
      expect(schema.safeParse({}).success).toBe(true);
      expect(schema.safeParse({ extra: true }).success).toBe(false);
    }
  });
});
