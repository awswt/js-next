import { describe, expect, it } from 'vitest';
import { simulateBattle } from '../battle/engine.js';
import type { BattleUnitSnapshot } from '../battle/types.js';
import {
  allocateCombatPower,
  buildCombatPowerBreakdown,
  buildCombatPowerCompare,
  buildStatueWorshipRewards,
  classifyCombatPowerRank,
  evaluateDuelInvitePermission,
  isBattleReportCompatible,
  nextWorshipResetAt,
  resolveFriendDuelFirstMover,
  resolvePresetDuelDice,
  resolveWorshipAvailability,
  sanitizeBattleReportForShare,
  transitionFriendDuelStatus,
  transitionPresetDuelStatus,
  validateOwnedFormation,
  worshipCycleKey,
} from './wp15-social.js';
import type { Wp15ValueCategory } from '../schemas/wp15-social.schema.js';

const CATEGORY: Wp15ValueCategory = {
  id: 2,
  key: 'startech',
  label: '星灵科技',
  unlock: '测试',
  valueColumn: 'startechValue',
  rankKey: 'star_tech',
  thresholds: { b: 0.4, a: 0.7, s: 1 },
};

function unit(id: string, side: 'PLAYER' | 'ENEMY', slot: number, name: string): BattleUnitSnapshot {
  return {
    id,
    side,
    slot,
    name,
    maxHp: 500,
    atk: side === 'PLAYER' ? 150 : 90,
    def: 20,
    speed: side === 'PLAYER' ? 110 : 80,
    critRate: 0,
    critDamage: 1.5,
    blockRate: 0,
    dodgeRate: 0,
    dmgBonus: 0,
    dmgReduction: 0,
    initRage: 0,
    normalSkill: {
      id: `${id}_normal`,
      name: `${name}普攻`,
      type: 'NORMAL',
      range: 'SINGLE_FRONT',
      damageType: 'PHYSICAL',
      multiplier: 1,
    },
  };
}

describe('WP15 共享纯函数', () => {
  it('雕像周期在 05:00 UTC 切换，04:59 仍属前一日并指向当日 05:00 重置', () => {
    expect(worshipCycleKey(Date.UTC(2026, 11, 22, 4, 59, 59))).toBe('2026-12-21');
    expect(worshipCycleKey(Date.UTC(2026, 11, 22, 5, 0, 0))).toBe('2026-12-22');
    expect(nextWorshipResetAt(Date.UTC(2026, 11, 22, 4, 59, 59))).toBe(
      Date.UTC(2026, 11, 22, 5, 0, 0),
    );
    expect(nextWorshipResetAt(Date.UTC(2026, 11, 22, 5, 0, 0))).toBe(
      Date.UTC(2026, 11, 23, 5, 0, 0),
    );
  });

  it('切磋权限矩阵覆盖关闭/好友/好友与同盟/所有人及屏蔽', () => {
    const friendOnly = { friend: true, guild: false, blocked: false };
    const guildOnly = { friend: false, guild: true, blocked: false };
    const stranger = { friend: false, guild: false, blocked: false };
    expect(evaluateDuelInvitePermission('EVERYONE', 'CLOSED', stranger)).toEqual({
      allowed: false,
      reason: 'TARGET_CLOSED',
    });
    expect(evaluateDuelInvitePermission('CLOSED', 'EVERYONE', stranger)).toEqual({
      allowed: false,
      reason: 'INVITER_CLOSED',
    });
    expect(evaluateDuelInvitePermission('EVERYONE', 'FRIENDS_ONLY', friendOnly).allowed).toBe(true);
    expect(evaluateDuelInvitePermission('EVERYONE', 'FRIENDS_ONLY', guildOnly)).toEqual({
      allowed: false,
      reason: 'TARGET_FRIENDS_ONLY',
    });
    expect(evaluateDuelInvitePermission('EVERYONE', 'FRIENDS_AND_GUILD', guildOnly).allowed).toBe(true);
    expect(evaluateDuelInvitePermission('EVERYONE', 'FRIENDS_AND_GUILD', stranger)).toEqual({
      allowed: false,
      reason: 'TARGET_FRIENDS_AND_GUILD',
    });
    expect(
      evaluateDuelInvitePermission('EVERYONE', 'EVERYONE', { ...stranger, blocked: true }),
    ).toEqual({ allowed: false, reason: 'BLOCKED' });
  });

  it('阵容校验拒绝空阵、重复阵位/武将、越界与未拥有武将', () => {
    expect(validateOwnedFormation([], ['h1']).ok).toBe(false);
    expect(validateOwnedFormation([{ slot: 0, heroId: 'h1' }], ['h1'])).toEqual({
      ok: true,
      formation: [{ slot: 0, heroId: 'h1' }],
    });
    expect(
      validateOwnedFormation(
        [
          { slot: 0, heroId: 'h1' },
          { slot: 0, heroId: 'h2' },
        ],
        ['h1', 'h2'],
      ).ok,
    ).toBe(false);
    expect(validateOwnedFormation([{ slot: 0, heroId: 'x' }], ['h1']).ok).toBe(false);
    expect(validateOwnedFormation([{ slot: 9, heroId: 'h1' }], ['h1']).ok).toBe(false);
  });

  it('好友切磋状态机仅允许合法迁移，且先手解析确定', () => {
    expect(transitionFriendDuelStatus('PENDING', 'accept')).toBe('ACCEPTED');
    expect(transitionFriendDuelStatus('PENDING', 'decline')).toBe('DECLINED');
    expect(transitionFriendDuelStatus('PENDING', 'cancel')).toBe('CANCELLED');
    expect(transitionFriendDuelStatus('PENDING', 'expire')).toBe('EXPIRED');
    expect(transitionFriendDuelStatus('PENDING', 'repost')).toBe('PENDING');
    expect(transitionFriendDuelStatus('ACCEPTED', 'confirm')).toBe('FINISHED');
    expect(transitionFriendDuelStatus('ACCEPTED', 'decline')).toBeNull();
    expect(transitionFriendDuelStatus('FINISHED', 'cancel')).toBeNull();
    expect(resolveFriendDuelFirstMover('INVITER', 2)).toBe('PLAYER');
    expect(resolveFriendDuelFirstMover('INVITEE', 2)).toBe('ENEMY');
    expect(resolveFriendDuelFirstMover('RANDOM', 2)).toBe('PLAYER');
    expect(resolveFriendDuelFirstMover('RANDOM', 3)).toBe('ENEMY');
  });

  it('预设对决状态机与骰子结果确定且范围 1..6', () => {
    expect(transitionPresetDuelStatus('OPEN', 'join')).toBe('SELECTING');
    expect(transitionPresetDuelStatus('OPEN', 'select')).toBeNull();
    expect(transitionPresetDuelStatus('SELECTING', 'roll')).toBe('POSITIONING');
    expect(transitionPresetDuelStatus('POSITIONING', 'finish')).toBe('FINISHED');
    expect(transitionPresetDuelStatus('FINISHED', 'cancel')).toBeNull();
    const diceA = resolvePresetDuelDice(123456);
    const diceB = resolvePresetDuelDice(123456);
    expect(diceA).toEqual(diceB);
    expect(diceA.hostDice).toBeGreaterThanOrEqual(1);
    expect(diceA.hostDice).toBeLessThanOrEqual(6);
    expect(diceA.guestDice).toBeGreaterThanOrEqual(1);
    expect(diceA.guestDice).toBeLessThanOrEqual(6);
    expect(diceA.firstMover).toBe(diceA.hostDice >= diceA.guestDice ? 'PLAYER' : 'ENEMY');
  });

  it('雕像膜拜奖励读取 4 档表，30 次后收回且每日次数刷新', () => {
    expect(buildStatueWorshipRewards({ id: 2, buildingId: 137, treasureType: 61, param1: 15 })).toEqual([
      { type: 'GOLD', amount: 15 },
    ]);
    expect(resolveWorshipAvailability({ playerUsed: 0, statueUsed: 29 })).toEqual({
      remainingToday: 30,
      remainingGlobal: 1,
      archived: false,
      available: true,
    });
    expect(resolveWorshipAvailability({ playerUsed: 29, statueUsed: 30 })).toEqual({
      remainingToday: 1,
      remainingGlobal: 0,
      archived: true,
      available: false,
    });
  });

  it('战力档位严格按 S/A/B/C 阈值，分项最大余数分配之和恒等于总战力', () => {
    const thresholds = { b: 0.3, a: 0.6, s: 0.9 };
    expect(classifyCombatPowerRank(0.9, thresholds)).toBe('S');
    expect(classifyCombatPowerRank(0.6, thresholds)).toBe('A');
    expect(classifyCombatPowerRank(0.3, thresholds)).toBe('B');
    expect(classifyCombatPowerRank(0.2999, thresholds)).toBe('C');

    const allocation = allocateCombatPower(1001, [
      { key: 'a', metric: 1 },
      { key: 'b', metric: 1 },
      { key: 'c', metric: 1 },
    ]);
    expect(Object.values(allocation).reduce((sum, value) => sum + value, 0)).toBe(1001);
    expect(allocation).toEqual({ a: 334, b: 334, c: 333 });
  });

  it('8 类战力拆解与对比由权威总战力统一生成，结果确定且 delta 为 0', () => {
    const category = (id: number, key: string): Wp15ValueCategory => ({
      ...CATEGORY,
      id,
      key,
      label: key,
      valueColumn: 'startechValue',
    });
    const entries = Array.from({ length: 8 }, (_, index) => ({
      category: category(index * 2 + 2, `cat_${index}`),
      metric: (index + 1) * 10,
      benchmark: 100,
    }));
    const mine = buildCombatPowerBreakdown({
      playerId: 'p1',
      totalCombatPower: 10000,
      benchmarkRowId: 2,
      benchmarkBattleValue: 6000,
      items: entries,
    });
    expect(mine.entries).toHaveLength(8);
    expect(mine.reconciliation).toEqual({ categorySum: 10000, delta: 0 });
    expect(buildCombatPowerBreakdown({
      playerId: 'p1',
      totalCombatPower: 10000,
      benchmarkRowId: 2,
      benchmarkBattleValue: 6000,
      items: entries,
    })).toEqual(mine);

    const target = buildCombatPowerBreakdown({
      playerId: 'p2',
      totalCombatPower: 6000,
      benchmarkRowId: 2,
      benchmarkBattleValue: 6000,
      items: entries.map((item) => ({ ...item, metric: item.metric / 2 })),
    });
    const compare = buildCombatPowerCompare(mine, target, 1234);
    expect(compare.deltas).toHaveLength(8);
    expect(compare.deltas.every((item) => item.advantage === 'MINE' || item.advantage === 'EVEN')).toBe(true);
  });

  it('公开分享脱敏重映射单位 ID 与名称、不修改原战报且同输入同输出', () => {
    const report = simulateBattle({
      mode: 'PVP',
      seed: 42,
      units: [
        unit('secret_player_uuid', 'PLAYER', 0, '云策真名'),
        unit('secret_enemy_uuid', 'ENEMY', 0, '对手真名'),
      ],
    });
    const original = JSON.stringify(report);
    const sanitized = sanitizeBattleReportForShare(report);
    expect(JSON.stringify(report)).toBe(original);
    expect(sanitized).toEqual(sanitizeBattleReportForShare(report));
    const serialized = JSON.stringify(sanitized);
    expect(serialized).not.toContain('secret_player_uuid');
    expect(serialized).not.toContain('secret_enemy_uuid');
    expect(serialized).not.toContain('云策真名');
    expect(serialized).not.toContain('对手真名');
    expect(sanitized.finalUnits.map((item) => item.id)).toEqual(['ally_0', 'foe_0']);
    expect(sanitized.finalUnits.map((item) => item.name)).toEqual(['云***', '对***']);
    expect(sanitized.seed).toBe(42);
    expect(isBattleReportCompatible(sanitized.engineVersion, '1.0.0')).toBe(true);
    expect(isBattleReportCompatible(sanitized.engineVersion, '2.0.0')).toBe(false);
  });
});
