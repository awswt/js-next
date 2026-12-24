import { createElement } from 'react';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { HeroState } from '@js/shared';
import { CampaignPanel } from '../ui/panels/CampaignPanel';
import { FormationPanel } from '../ui/panels/FormationPanel';
import { buildInitialDraft, slotLabel } from '../ui/panels/formation/formation-utils';
import { FormationGrid } from '../ui/panels/formation/FormationGrid';
import { FormationRoster } from '../ui/panels/formation/FormationRoster';

const SAMPLE_HERO: HeroState = {
  id: 'h-main',
  templateId: 'hero_main',
  name: '云策',
  title: '天命掌门',
  faction: 'SHEN',
  quality: 'GOLD',
  heroClass: 'WARRIOR',
  level: 12,
  exp: 0,
  star: 2,
  isMainHero: true,
  equipment: {},
  amuletId: null,
  skillIds: [],
  stats: {
    hp: 1500,
    atk: 260,
    def: 120,
    speed: 110,
    critRate: 0.1,
    critDamage: 1.5,
    dodgeRate: 0.05,
    blockRate: 0.05,
    dmgBonus: 0,
    dmgReduction: 0,
    initRage: 0,
  },
};

describe('拆分后大面板组件导出、子模块与工具函数回归', () => {
  it('FormationPanel 与 formation 子模块九宫格及列表正常', () => {
    const rootHtml = renderToStaticMarkup(
      createElement(FormationPanel, { onClose: () => undefined }),
    );
    expect(rootHtml).toContain('data-testid="formation-panel"');
    expect(rootHtml).toContain('data-testid="formation-grid"');
    expect(rootHtml).toContain('data-testid="formation-slot-4"');
    expect(rootHtml).toContain('data-testid="roster-list"');

    const draft = buildInitialDraft([{ slot: 4, heroId: 'h-main' }]);
    expect(draft).toEqual({ 4: 'h-main' });
    expect(slotLabel(0)).toBe('前排 · 左');
    expect(slotLabel(4)).toBe('中排 · 中');

    const heroById = new Map([[SAMPLE_HERO.id, SAMPLE_HERO]]);
    const deployedSlotByHero = new Map([[SAMPLE_HERO.id, 4]]);
    const noop = () => undefined;

    const gridHtml = renderToStaticMarkup(
      createElement(FormationGrid, {
        draft,
        heroById,
        deployedCount: 1,
        totalHeroes: 1,
        selectedHeroId: SAMPLE_HERO.id,
        selectedHero: SAMPLE_HERO,
        deployedSlotByHero,
        dragVisual: null,
        dragOver: null,
        onSlotClick: noop,
        onRemoveSelected: noop,
        onDragPointerDown: noop,
        onDragPointerMove: noop,
        onDragPointerUp: noop,
        onDragPointerCancel: noop,
      }),
    );
    expect(gridHtml).toContain('data-testid="formation-slot-4"');
    expect(gridHtml).toContain('云策');

    const rosterHtml = renderToStaticMarkup(
      createElement(FormationRoster, {
        heroes: [SAMPLE_HERO],
        selectedHeroId: SAMPLE_HERO.id,
        deployedSlotByHero,
        dragVisual: null,
        dragOver: null,
        onRosterClick: noop,
        onDragPointerDown: noop,
        onDragPointerMove: noop,
        onDragPointerUp: noop,
        onDragPointerCancel: noop,
      }),
    );
    expect(rosterHtml).toContain('data-testid="roster-hero-hero_main"');
    expect(rosterHtml).toContain('已上阵');
  });

  it('CampaignPanel 仍提供全屏沙盘、资源槽、布阵入口与关卡节点容器', () => {
    const rootHtml = renderToStaticMarkup(createElement(CampaignPanel));
    expect(rootHtml).toContain('data-testid="campaign-panel"');
    expect(rootHtml).toContain('data-testid="campaign-stamina"');
    expect(rootHtml).toContain('data-testid="open-formation-btn"');
    expect(rootHtml).toContain('data-testid="stage-list"');
  });
});
