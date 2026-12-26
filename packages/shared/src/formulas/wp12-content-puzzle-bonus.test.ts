import { describe, expect, it } from 'vitest';
import type { Wp12PuzzleTemplate } from '../schemas/wp12-content.schema.js';
import { resolveWp12PuzzleBonusContribution } from './wp12-content.js';

const templates: Wp12PuzzleTemplate[] = [
  { id: 8, size: 2, quality: 5, saleRate: 6, param0: 4, param1: 2 },
  { id: 2, size: 1, quality: 7, saleRate: 6, treasureType: 36, param0: 478, param1: 2 },
  { id: 14, size: 3, quality: 6, saleRate: 5 },
];

describe('WP12 拼图贡献对象', () => {
  it('仅输出已完成模板，并按模板 ID 稳定排序', () => {
    const contribution = resolveWp12PuzzleBonusContribution(templates, { '2': 1, '8': 2, '14': 2 });
    expect(contribution).toEqual({
      source: 'cityPuzzle',
      completedCount: 2,
      completedTemplateIds: [2, 8],
      entries: [
        {
          templateId: 2,
          quality: 7,
          size: 1,
          saleRate: 6,
          treasureType: 36,
          param0: 478,
          param1: 2,
        },
        { templateId: 8, quality: 5, size: 2, saleRate: 6, param0: 4, param1: 2 },
      ],
    });
  });

  it('没有完成模板时返回空贡献，不修改输入', () => {
    const owned = { '2': 0, '8': 1, '14': 2 } as const;
    expect(resolveWp12PuzzleBonusContribution(templates, owned)).toEqual({
      source: 'cityPuzzle',
      completedCount: 0,
      completedTemplateIds: [],
      entries: [],
    });
    expect(owned).toEqual({ '2': 0, '8': 1, '14': 2 });
  });
});
