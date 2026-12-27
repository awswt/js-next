import { describe, expect, it } from 'vitest';
import {
  buildTeamAttributeBonuses,
  resolveCityPuzzleAttributeBonuses,
  resolveLegionTechAttributeBonuses,
  resolveTitleAttributeBonuses,
} from '../services/team-attribute-bonuses.js';

describe('R3 -> R4 全队属性来源接线', () => {
  it('军团科技 6/7 按模板参数与已加入同盟的等级提供攻防百分比', () => {
    const bonuses = resolveLegionTechAttributeBonuses(
      [
        { id: 6, param1: 0.3 },
        { id: 7, param1: 0.4 },
      ],
      [
        { techId: 6, level: 10 },
        { techId: 7, level: 5 },
        { techId: 5, level: 99 },
      ],
    );
    expect(bonuses.flatBonuses).toEqual([]);
    expect(bonuses.percentageBonuses).toMatchObject({ atkPct: 0.03, defPct: 0.02 });
  });

  it('主城拼图来源不重复叠加藏品属性，称号在原始无属性表下保持零加成', () => {
    const puzzle = resolveCityPuzzleAttributeBonuses({
      source: 'cityPuzzle',
      completedCount: 1,
      completedTemplateIds: [1],
      entries: [{ templateId: 1, quality: 4, size: 16, saleRate: 100 }],
    });
    expect(puzzle.flatBonuses).toEqual([]);
    expect(Object.values(puzzle.percentageBonuses).filter(Boolean)).toEqual([]);
    expect(resolveTitleAttributeBonuses(7).flatBonuses).toEqual([]);
    const all = buildTeamAttributeBonuses({
      guildTechTemplates: [{ id: 6, param1: 0.3 }],
      guildTechLevels: [{ techId: 6, level: 10 }],
      equippedTitleId: 7,
    });
    expect(all?.percentageBonuses.atkPct).toBeCloseTo(0.03);
  });
});
