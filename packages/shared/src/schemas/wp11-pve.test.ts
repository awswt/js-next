import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { BattleReport } from '../battle/types.js';
import { HeroTableFileSchema, ItemTableFileSchema } from '../schemas/tables.schema.js';
import {
  WP11_PVE_MODES,
  Wp11ChallengeRequestSchema,
  Wp11PveSeedSchema,
  Wp11SweepRequestSchema,
} from './wp11-pve.schema.js';
import {
  wp11BaguaBuyQuote,
  wp11BestScore,
  wp11CheckChallenge,
  wp11CheckSweep,
  wp11ClaimKey,
  wp11EvaluateDummyReport,
  wp11EvaluateLakeTempleCondition,
  wp11IsStageUnlocked,
  wp11MergeRewards,
  wp11NextStageIndex,
  wp11PendingMilestones,
  wp11ReachedMilestones,
  wp11ResolveStage,
  wp11SealMonsterExp,
  wp11SweepRange,
  wp11SweepRewards,
  wp11WaveEnemies,
  wp11WaveMultiplier,
  wp11WeightedPick,
} from '../formulas/wp11-pve.js';

const here = dirname(fileURLToPath(import.meta.url));
const SEED_DIR = resolve(here, '../../../../data/tables/seed');

const heroes = HeroTableFileSchema.parse(JSON.parse(readFileSync(resolve(SEED_DIR, 'heroes.json'), 'utf8')));
const items = ItemTableFileSchema.parse(JSON.parse(readFileSync(resolve(SEED_DIR, 'items.json'), 'utf8')));
const rawSeed: unknown = JSON.parse(readFileSync(resolve(SEED_DIR, 'wp11-pve.json'), 'utf8'));
const seed = Wp11PveSeedSchema.parse(rawSeed);

const heroIds = new Set(heroes.map((hero) => hero.id));
const itemIds = new Set(items.map((item) => item.id));

function fakeReport(overrides: {
  won?: boolean;
  rounds?: number;
  playerSurvivors?: number;
  enemySurvivors?: number;
  playerTotalDamage?: number;
  enemyHpPct?: number;
  playerUnits?: number;
  enemyUnits?: number;
}): Pick<BattleReport, 'summary' | 'finalUnits'> {
  const playerUnits = overrides.playerUnits ?? 6;
  const enemyUnits = overrides.enemyUnits ?? 3;
  return {
    summary: {
      winnerSide: overrides.won === false ? 'ENEMY' : 'PLAYER',
      loserSide: overrides.won === false ? 'PLAYER' : 'ENEMY',
      outcomeReason: 'ANNIHILATION',
      roundsPlayed: overrides.rounds ?? 4,
      stars: 3,
      firstMover: 'PLAYER',
      playerSurvivors: overrides.playerSurvivors ?? 5,
      enemySurvivors: overrides.enemySurvivors ?? 0,
      playerHpPct: 60,
      enemyHpPct: overrides.enemyHpPct ?? 0,
      playerTotalDamage: overrides.playerTotalDamage ?? 12345,
      enemyTotalDamage: 3000,
    },
    finalUnits: [
      ...Array.from({ length: playerUnits }, (_, i) => ({
        id: `p${i}`,
        side: 'PLAYER' as const,
        slot: i,
        name: `p${i}`,
        hp: 100,
        maxHp: 100,
        rage: 0,
        alive: i < (overrides.playerSurvivors ?? 5),
        buffs: [],
      })),
      ...Array.from({ length: enemyUnits }, (_, i) => ({
        id: `e${i}`,
        side: 'ENEMY' as const,
        slot: i,
        name: `e${i}`,
        hp: 0,
        maxHp: 100,
        rage: 0,
        alive: i < (overrides.enemySurvivors ?? 0),
        buffs: [],
      })),
    ],
  };
}

describe('WP11 wp11-pve.json 配置表契约与外键闭合', () => {
  it('通过 Wp11PveSeedSchema 校验并满足各玩法关卡数量', () => {
    expect(seed.version).toBe(1);
    expect(seed.meta.wp).toBe('WP11');
    expect(seed.meta.missing).toEqual([]);
    expect(seed.meta.tableCounts.campaigns).toBe(858);
    expect(seed.meta.tableCounts.campaign_types).toBe(23);
    expect(seed.meta.tableCounts.dummy_challenge_templates).toBe(32);
    expect(seed.meta.tableCounts.zhenyaota_templates).toBe(201);
    expect(seed.meta.tableCounts.zhenyaota_bounss).toBe(200);
    expect(seed.meta.tableCounts.trial_maze_infos).toBe(46);
    expect(seed.meta.tableCounts.skytower_templates).toBe(5);
    expect(seed.meta.tableCounts.graves).toBe(23);
    expect(seed.meta.tableCounts.dongtians).toBe(14);
    expect(seed.meta.tableCounts.sealdevil_campaigns).toBe(24);
    expect(seed.meta.sourceTableCount).toBe(58);
    expect(Object.keys(seed.tables)).toHaveLength(58);
    expect(seed.tables).not.toHaveProperty('bagua_activitys');
    expect(seed.tables).not.toHaveProperty('campaign_festivals');
    expect(seed.config).not.toHaveProperty('baguaActivities');
    expect(seed.meta.totalRows).toBe(
      Object.values(seed.tables).reduce((sum, rows) => sum + rows.length, 0),
    );

    expect(seed.config.dummy.stages).toHaveLength(32);
    expect(seed.config.zhenyaota.floors).toHaveLength(200);
    expect(seed.config.trials.stages).toHaveLength(46);
    expect(seed.config.bagua.stages).toHaveLength(50);
    expect(seed.config.bagua.templates).toHaveLength(5);
    expect(seed.config.earthPavilion.stages).toHaveLength(63);
    expect(seed.config.sealMonster.stages).toHaveLength(60);
    expect(seed.config.lakeTemple.stages).toHaveLength(78);
    expect(seed.config.campaignTypes).toHaveLength(23);
    expect(seed.config.graves).toHaveLength(23);
    expect(seed.config.dongtians).toHaveLength(14);
    expect(seed.config.sealDevilCampaigns).toHaveLength(24);
  });

  it('全部 529 关敌方 heroId、ITEM 奖励 itemId、槽位唯一且序号连续', () => {
    const sections = [
      seed.config.dummy.stages,
      seed.config.zhenyaota.floors,
      seed.config.trials.stages,
      seed.config.bagua.stages,
      seed.config.earthPavilion.stages,
      seed.config.sealMonster.stages,
      seed.config.lakeTemple.stages,
    ];
    let total = 0;
    for (const stages of sections) {
      stages.forEach((stage, idx) => {
        total += 1;
        expect(stage.index).toBe(idx + 1);
        const slots = new Set(stage.enemies.map((e) => e.slot));
        expect(slots.size).toBe(stage.enemies.length);
        for (const enemy of stage.enemies) {
          expect(heroIds.has(enemy.heroId), `${stage.id} 无效武将 ${enemy.heroId}`).toBe(true);
          expect(enemy.slot).toBeGreaterThanOrEqual(0);
          expect(enemy.slot).toBeLessThanOrEqual(8);
        }
        for (const reward of [...stage.firstClearRewards, ...stage.repeatRewards]) {
          if (reward.type === 'ITEM') {
            expect(itemIds.has(reward.itemId!), `${stage.id} 无效道具 ${reward.itemId}`).toBe(true);
          }
        }
        for (const chest of stage.chestPool ?? []) {
          if (chest.reward.type === 'ITEM') {
            expect(itemIds.has(chest.reward.itemId!), `${stage.id} 宝箱无效道具 ${chest.reward.itemId}`).toBe(true);
          }
        }
      });
    }
    expect(total).toBe(529);
  });

  it('API 请求 Schema 拒绝空目标与多余字段', () => {
    expect(Wp11ChallengeRequestSchema.safeParse({}).success).toBe(false);
    expect(Wp11ChallengeRequestSchema.parse({ targetIndex: 3 })).toEqual({ targetIndex: 3 });
    expect(Wp11ChallengeRequestSchema.parse({ targetId: 'zhenyaota_5' })).toEqual({ targetId: 'zhenyaota_5' });
    expect(Wp11ChallengeRequestSchema.safeParse({ targetIndex: 1, extra: true }).success).toBe(false);
    expect(Wp11SweepRequestSchema.parse({})).toEqual({});
    expect(Wp11SweepRequestSchema.safeParse({ toIndex: 0 }).success).toBe(false);
    expect(WP11_PVE_MODES).toHaveLength(7);
  });
});

describe('WP11 纯函数：解锁 / 次数 / 扫荡 / 奖励', () => {
  it('层塔逐层解锁与下一层计算', () => {
    expect(wp11IsStageUnlocked({ tower: true, maxCleared: 0, stageIndex: 1 })).toBe(true);
    expect(wp11IsStageUnlocked({ tower: true, maxCleared: 0, stageIndex: 2 })).toBe(false);
    expect(wp11IsStageUnlocked({ tower: true, maxCleared: 4, stageIndex: 5 })).toBe(true);
    expect(wp11IsStageUnlocked({ tower: false, maxCleared: 0, stageIndex: 30 })).toBe(true);
    expect(wp11NextStageIndex(0, 200)).toBe(1);
    expect(wp11NextStageIndex(4, 200)).toBe(5);
    expect(wp11NextStageIndex(200, 200)).toBe(200);
  });

  it('挑战/扫荡次数与范围校验', () => {
    expect(wp11CheckChallenge({ tower: true, maxCleared: 2, stageIndex: 4, dailyUsed: 0, dailyLimit: 6 })).toEqual({
      ok: false,
      reason: 'LOCKED',
    });
    expect(wp11CheckChallenge({ tower: true, maxCleared: 2, stageIndex: 3, dailyUsed: 6, dailyLimit: 6 })).toEqual({
      ok: false,
      reason: 'DAILY_LIMIT',
    });
    expect(wp11CheckChallenge({ tower: true, maxCleared: 2, stageIndex: 3, dailyUsed: 5, dailyLimit: 6 })).toEqual({
      ok: true,
    });

    expect(wp11CheckSweep({ tower: true, maxCleared: 0, sweepUsed: 0, sweepLimit: 1 })).toEqual({
      ok: false,
      reason: 'NO_CLEAR',
    });
    expect(wp11CheckSweep({ tower: true, maxCleared: 3, sweepUsed: 1, sweepLimit: 1 })).toEqual({
      ok: false,
      reason: 'SWEEP_LIMIT',
    });
    expect(wp11CheckSweep({ tower: true, maxCleared: 3, sweepUsed: 0, sweepLimit: 1, toIndex: 4 })).toEqual({
      ok: false,
      reason: 'LOCKED',
    });
    expect(wp11CheckSweep({ tower: true, maxCleared: 3, sweepUsed: 0, sweepLimit: 1, toIndex: 2 })).toEqual({
      ok: true,
      targetIndex: 2,
    });
    expect(wp11SweepRange(3, 200)).toEqual([1, 2, 3]);
    expect(wp11SweepRange(0, 200)).toEqual([]);
  });

  it('奖励合并与扫荡奖励累加', () => {
    const merged = wp11MergeRewards([
      { type: 'COPPER', amount: 100 },
      { type: 'COPPER', amount: 50 },
      { type: 'ITEM', itemId: 'item_mat_xuantie', amount: 1 },
      { type: 'ITEM', itemId: 'item_mat_xuantie', amount: 2 },
      { type: 'ITEM', itemId: 'item_mat_xingchen', amount: 1 },
    ]);
    expect(merged).toEqual([
      { type: 'COPPER', amount: 150 },
      { type: 'ITEM', itemId: 'item_mat_xuantie', amount: 3 },
      { type: 'ITEM', itemId: 'item_mat_xingchen', amount: 1 },
    ]);

    const firstTwo = seed.config.zhenyaota.floors.slice(0, 2);
    const sweep = wp11SweepRewards(firstTwo);
    expect(sweep.find((r) => r.type === 'COPPER')!.amount).toBeGreaterThan(
      firstTwo[0]!.repeatRewards.find((r) => r.type === 'COPPER')!.amount,
    );
  });

  it('目标定位：targetId 优先于 targetIndex', () => {
    const stages = seed.config.bagua.stages;
    expect(wp11ResolveStage(stages, { targetIndex: 3 })?.id).toBe('bagua_3');
    expect(wp11ResolveStage(stages, { targetId: 'bagua_7' })?.index).toBe(7);
    expect(wp11ResolveStage(stages, { targetId: 'nope' })).toBeUndefined();
  });
});

describe('WP11 纯函数：木人巷 / 兑泽寺 / 斩妖训练 / 八卦塔 / 波次', () => {
  it('木人巷按回合限制结算伤害并计算里程碑', () => {
    const ok = wp11EvaluateDummyReport(fakeReport({ won: true, rounds: 8, playerTotalDamage: 25000 }), 10);
    expect(ok).toMatchObject({ won: true, turns: 8, withinTurnLimit: true, completed: true, damageDealt: 25000 });
    const slow = wp11EvaluateDummyReport(fakeReport({ won: true, rounds: 11, playerTotalDamage: 25000 }), 10);
    expect(slow.completed).toBe(false);
    const lost = wp11EvaluateDummyReport(fakeReport({ won: false, rounds: 10, playerTotalDamage: 4000 }), 10);
    expect(lost.completed).toBe(false);
    expect(lost.damageDealt).toBe(4000);

    const milestones = seed.config.dummy.damageMilestones;
    expect(wp11ReachedMilestones(3500, milestones)).toEqual(['dummy_milestone_1', 'dummy_milestone_2']);
    expect(wp11ReachedMilestones(0, milestones)).toEqual([]);
    expect(wp11BestScore(25000, 9000)).toBe(25000);
    expect(wp11BestScore(25000, 30000)).toBe(30000);
  });

  it('兑泽寺 6 类条件逐条判定（不只看胜负）', () => {
    // n 回合内胜利
    expect(wp11EvaluateLakeTempleCondition({ type: 1, param: 5 }, fakeReport({ won: true, rounds: 4 }))).toBe(true);
    expect(wp11EvaluateLakeTempleCondition({ type: 1, param: 3 }, fakeReport({ won: true, rounds: 4 }))).toBe(false);
    // 大胜 / 存活人数
    expect(wp11EvaluateLakeTempleCondition({ type: 2, param: 5 }, fakeReport({ won: true, playerSurvivors: 5 }))).toBe(true);
    expect(wp11EvaluateLakeTempleCondition({ type: 2, param: 6 }, fakeReport({ won: true, playerSurvivors: 5 }))).toBe(false);
    // 完胜（回合内全歼）
    expect(
      wp11EvaluateLakeTempleCondition({ type: 3, param: 6 }, fakeReport({ won: true, rounds: 5, enemySurvivors: 0 })),
    ).toBe(true);
    expect(
      wp11EvaluateLakeTempleCondition({ type: 3, param: 3 }, fakeReport({ won: true, rounds: 5, enemySurvivors: 0 })),
    ).toBe(false);
    // 最多死 n 将
    expect(
      wp11EvaluateLakeTempleCondition({ type: 4, param: 1 }, fakeReport({ won: true, playerUnits: 6, playerSurvivors: 5 })),
    ).toBe(true);
    expect(
      wp11EvaluateLakeTempleCondition({ type: 4, param: 0 }, fakeReport({ won: true, playerUnits: 6, playerSurvivors: 5 })),
    ).toBe(false);
    // 击杀敌方至少 n 个
    expect(
      wp11EvaluateLakeTempleCondition({ type: 5, param: 3 }, fakeReport({ won: true, enemyUnits: 3, enemySurvivors: 0 })),
    ).toBe(true);
    expect(
      wp11EvaluateLakeTempleCondition({ type: 5, param: 4 }, fakeReport({ won: true, enemyUnits: 3, enemySurvivors: 0 })),
    ).toBe(false);
    // 我方至少 n 名存活
    expect(wp11EvaluateLakeTempleCondition({ type: 6, param: 4 }, fakeReport({ won: true, playerSurvivors: 5 }))).toBe(true);
    expect(wp11EvaluateLakeTempleCondition({ type: 6, param: 6 }, fakeReport({ won: true, playerSurvivors: 5 }))).toBe(false);
    // 失败一律不满足
    expect(wp11EvaluateLakeTempleCondition({ type: 2, param: 1 }, fakeReport({ won: false, playerSurvivors: 5 }))).toBe(false);
  });

  it('斩妖训练鼓舞查表加经验', () => {
    const buffs = seed.config.sealMonster.buffs;
    const base = wp11SealMonsterExp(60, 0, buffs);
    expect(base).toEqual({ baseExp: 60, bonusExp: 0, totalExp: 60, buffStacks: 0 });
    const boosted = wp11SealMonsterExp(60, 2, buffs);
    expect(boosted.bonusExp).toBe(buffs[1]!.exp);
    expect(boosted.totalExp).toBe(60 + buffs[1]!.exp);
    expect(wp11SealMonsterExp(60, 999, buffs).bonusExp).toBe(buffs[buffs.length - 1]!.exp);
  });

  it('八卦塔购买次数报价与权重抽奖', () => {
    const buys = seed.config.bagua.challengeTimeBuys;
    expect(buys.length).toBeGreaterThan(0);
    const quote = wp11BaguaBuyQuote(buys, 0);
    expect(quote?.costGold).toBe(buys[0]!.param);
    expect(wp11BaguaBuyQuote(buys, buys.length)).toBeNull();
    const pool = [
      { id: 'a', weight: 1, reward: { type: 'COPPER' as const, amount: 1 } },
      { id: 'b', weight: 3, reward: { type: 'COPPER' as const, amount: 2 } },
    ];
    expect(wp11WeightedPick(pool, 0)?.id).toBe('a');
    expect(wp11WeightedPick(pool, 0.24)?.id).toBe('a');
    expect(wp11WeightedPick(pool, 0.26)?.id).toBe('b');
    expect(wp11WeightedPick([], 0.5)).toBeUndefined();
  });

  it('外传/无尽幻境波次倍率与成就里程碑', () => {
    expect(wp11WaveMultiplier(1, 5)).toBe(1);
    expect(wp11WaveMultiplier(3, 5)).toBe(1.3);
    expect(wp11WaveMultiplier(99, 5)).toBe(1.6);
    const scaled = wp11WaveEnemies([{ heroId: 'hero_gen_2', level: 100, slot: 4, star: 1 }], 5, 5);
    expect(scaled[0]!.level).toBe(160);
    expect(scaled[0]!.star).toBe(2);

    const milestones = [
      { id: 'm1', threshold: 100, rewards: [{ type: 'COPPER' as const, amount: 10 }] },
      { id: 'm2', threshold: 500, rewards: [{ type: 'COPPER' as const, amount: 50 }] },
    ];
    expect(wp11PendingMilestones(600, milestones, ['m1']).map((m) => m.id)).toEqual(['m2']);
    expect(wp11PendingMilestones(50, milestones, [])).toEqual([]);
    expect(wp11ClaimKey('milestone', 'dummy_milestone_1')).toBe('milestone:dummy_milestone_1');
  });
});
