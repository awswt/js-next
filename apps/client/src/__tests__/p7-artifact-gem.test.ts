import { describe, expect, it } from 'vitest';
import type { HeroState } from '@js/shared';
import { sortP7Heroes } from '../ui/panels/p7/ArtifactGemRunePanel';

function makeHero(partial: Partial<HeroState> & { id: string; name: string }): HeroState {
  return {
    templateId: 'hero_main',
    title: '名将',
    faction: 'SHEN',
    heroClass: 'WARRIOR',
    quality: 'GOLD',
    isMainHero: false,
    level: 10,
    star: 2,
    exp: 0,
    equipment: {},
    amuletId: null,
    skillIds: ['skill_1'],
    stats: {
      hp: 1000,
      atk: 120,
      def: 60,
      speed: 100,
      critRate: 0.1,
      critDamage: 1.5,
      blockRate: 0.05,
      dodgeRate: 0.05,
      dmgBonus: 0,
      dmgReduction: 0,
      initRage: 0,
    },
    ...partial,
  };
}

describe('P7 ArtifactGemRunePanel 武将选择器排序', () => {
  it('严格按上阵优先置顶（主角 → 阵位升序 → 未上阵）排序', () => {
    const idleHigh = makeHero({ id: 'h_idle_high', name: '吕布', isMainHero: false, star: 6, level: 50 });
    const idleLow = makeHero({ id: 'h_idle_low', name: '典韦', isMainHero: false, star: 1, level: 5 });
    const depSlot5 = makeHero({ id: 'h_slot5', name: '张飞', isMainHero: false, star: 3, level: 20 });
    const depSlot1 = makeHero({ id: 'h_slot1', name: '关羽', isMainHero: false, star: 2, level: 15 });
    const depMainSlot4 = makeHero({ id: 'h_main', name: '主角', isMainHero: true, star: 1, level: 10 });

    const sorted = sortP7Heroes(
      [idleHigh, depSlot5, idleLow, depSlot1, depMainSlot4],
      [
        { slot: 5, heroId: 'h_slot5' },
        { slot: 4, heroId: 'h_main' },
        { slot: 1, heroId: 'h_slot1' },
      ],
    );

    expect(sorted.map((h) => h.id)).toEqual([
      'h_main',
      'h_slot1',
      'h_slot5',
      'h_idle_high',
      'h_idle_low',
    ]);
  });
});
