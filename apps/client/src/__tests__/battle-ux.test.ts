import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BattleReport } from '@js/shared';
import { audioManager } from '../audio/AudioManager';
import {
  BATTLE_SPEED_STORAGE_KEY,
  loadPreferredBattleSpeed,
  useBattleStore,
} from '../stores/battle-store';
import { selectBattleMvp } from '../ui/overlays/BattleResultModal';

const MOCK_REPORT = {
  seed: 42,
  setupEvents: [],
  rounds: [],
  finalUnits: [
    {
      id: 'p1',
      side: 'PLAYER',
      slot: 0,
      name: '关羽',
      hp: 1000,
      maxHp: 1000,
      rage: 50,
      alive: true,
      buffs: [],
    },
    {
      id: 'e1',
      side: 'ENEMY',
      slot: 0,
      name: '典韦',
      hp: 0,
      maxHp: 900,
      rage: 0,
      alive: false,
      buffs: [],
    },
  ],
} as unknown as BattleReport;

const ACTION_REPORT = {
  ...MOCK_REPORT,
  rounds: [
    {
      round: 1,
      actions: [
        {
          actorId: 'p1',
          actorSide: 'PLAYER',
          actorSlot: 0,
          actionType: 'NORMAL_ATTACK',
          skillId: null,
          skillName: null,
          targetIds: ['e1'],
          events: [],
          actorHpAfter: 1000,
          actorRageAfter: 50,
        },
      ],
    },
  ],
} as unknown as BattleReport;

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key: string) => map.get(key) ?? null,
    key: (index: number) => [...map.keys()][index] ?? null,
    removeItem: (key: string) => {
      map.delete(key);
    },
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

describe('战斗倍速记忆与 MVP 结算评选', () => {
  beforeEach(() => {
    const storage = createMemoryStorage();
    Object.defineProperty(globalThis, 'window', {
      value: {
        localStorage: storage,
        setTimeout: () => 0,
        clearTimeout: () => undefined,
      },
      configurable: true,
      writable: true,
    });
    useBattleStore.setState({ report: null, director: null, preferredSpeed: 1 });
  });

  it('切换倍速后会持久化到 localStorage，且下一场战斗自动沿用', () => {
    useBattleStore.getState().start(MOCK_REPORT);
    expect(useBattleStore.getState().director?.speed).toBe(1);

    useBattleStore.getState().setSpeed(3);
    expect(useBattleStore.getState().director?.speed).toBe(3);
    expect(useBattleStore.getState().preferredSpeed).toBe(3);
    expect(window.localStorage.getItem(BATTLE_SPEED_STORAGE_KEY)).toBe('3');
    expect(loadPreferredBattleSpeed()).toBe(3);

    useBattleStore.getState().clear();
    useBattleStore.getState().start(MOCK_REPORT);
    expect(useBattleStore.getState().director?.speed).toBe(3);
  });

  it('selectBattleMvp 按综合贡献选出我方 MVP 并计算输出占比', () => {
    const mvp = selectBattleMvp([
      { id: 'p1', name: '云策', side: 'PLAYER', slot: 0, alive: true, damageDealt: 1800, healingDone: 0, damageTaken: 200 },
      { id: 'p2', name: '关羽', side: 'PLAYER', slot: 1, alive: true, damageDealt: 600, healingDone: 0, damageTaken: 500 },
      { id: 'p3', name: '华佗', side: 'PLAYER', slot: 2, alive: true, damageDealt: 0, healingDone: 900, damageTaken: 100 },
    ]);
    expect(mvp).not.toBeNull();
    expect(mvp?.unit.id).toBe('p1');
    expect(mvp?.damageSharePct).toBe(75);
  });

  it('战斗帧独立触发 VO 计划，即使无 SFX 命中也不走 SFX 早退分支', () => {
    const spy = vi.spyOn(audioManager, 'playVoicePlan');
    useBattleStore.setState({ report: null, director: null, preferredSpeed: 1 });
    useBattleStore.getState().start(ACTION_REPORT);
    useBattleStore.getState().tick();
    useBattleStore.getState().tick();
    // ref: CC-02 契约变更（原断言：生产语音注册表空表 → []；现权威：voice-channel.test.ts 同步改为 48 cues/48 bindings）。
    // battle-store.ts tick 在单位无模板映射时回退 hero_main；ACTION_REPORT 单帧为 NORMAL_ATTACK，
    // 命中生产绑定 vo_hero_main_normal（voice-cues.json 普攻 binding volumeScale 0.95）。
    expect(spy).toHaveBeenCalledWith([{ cueId: 'vo_hero_main_normal', volumeScale: 0.95 }], 1);
    spy.mockRestore();
    useBattleStore.getState().clear();
  });
});
