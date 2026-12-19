import fs from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { ScenarioEntry } from '../../../../packages/shared/src/schemas/p7-scenarios.schema';
import {
  ScenarioOverlay,
  advancePlaybackCursor,
  collectHistoryUpTo,
  createInitialCursor,
  resolveDualPortraits,
} from '../ui/panels/p7/ScenarioOverlay';

const SAMPLE_SCENARIOS: ScenarioEntry[] = [
  {
    id: 'scen_1130',
    rawId: 1130,
    chapter: 1,
    stageId: 'stage_1_1',
    trigger: 'PRE_BATTLE',
    rawTrigger: 'prologue',
    category: 'PROLOGUE',
    title: '新序章 · 七星祈禳',
    order: 0,
    lines: [
      {
        index: 0,
        speakerKind: 'PLAYER',
        speakerName: '{player}',
        heroId: 'hero_main',
        faction: 'SHEN',
        side: 'LEFT',
        text: '老师，本命灯已经全部点亮！',
      },
      {
        index: 1,
        speakerKind: 'HERO',
        speakerName: '诸葛亮',
        heroId: 'hero_zhugeliang',
        faction: 'SHU',
        side: 'RIGHT',
        text: '这禳命之术乃上古秘法，{player}且去加强守卫。',
      },
    ],
  },
  {
    id: 'scen_466',
    rawId: 466,
    chapter: 1,
    stageId: 'stage_1_1',
    trigger: 'PRE_BATTLE',
    rawTrigger: 'prologue',
    category: 'PROLOGUE',
    title: '新序章 · 妖邪夜袭',
    order: 1,
    lines: [
      {
        index: 0,
        speakerKind: 'HERO',
        speakerName: '曹操',
        heroId: 'hero_caocao',
        faction: 'WEI',
        side: 'RIGHT',
        text: '紫微星动，且看谁能定鼎天下。',
      },
    ],
  },
];

describe('p7 ScenarioOverlay 清透 AVG 剧情演绎组件', () => {
  it('状态机按幕与句顺序推进，并正确维护双侧立绘与历史记录', () => {
    const c0 = createInitialCursor();
    expect(c0).toEqual({ scenarioIndex: 0, lineIndex: 0 });

    const p0 = resolveDualPortraits(SAMPLE_SCENARIOS, c0, '云策');
    expect(p0.left?.heroId).toBe('hero_main');
    expect(p0.right).toBeNull();
    expect(p0.activeSide).toBe('LEFT');

    const step1 = advancePlaybackCursor(SAMPLE_SCENARIOS, c0);
    expect(step1.done).toBe(false);
    if (!step1.done) {
      expect(step1.nextCursor).toEqual({ scenarioIndex: 0, lineIndex: 1 });
      expect(step1.finishedScenario).toBeNull();

      const p1 = resolveDualPortraits(SAMPLE_SCENARIOS, step1.nextCursor, '云策');
      expect(p1.left?.heroId).toBe('hero_main');
      expect(p1.right?.heroId).toBe('hero_zhugeliang');
      expect(p1.activeSide).toBe('RIGHT');

      const hist1 = collectHistoryUpTo(SAMPLE_SCENARIOS, step1.nextCursor, '天命云策');
      expect(hist1).toHaveLength(2);
      expect(hist1[0]?.speakerName).toBe('天命云策');
      expect(hist1[1]?.text).toContain('天命云策且去加强守卫');

      const step2 = advancePlaybackCursor(SAMPLE_SCENARIOS, step1.nextCursor);
      expect(step2.done).toBe(false);
      if (!step2.done) {
        expect(step2.finishedScenario?.id).toBe('scen_1130');
        expect(step2.nextCursor).toEqual({ scenarioIndex: 1, lineIndex: 0 });

        const step3 = advancePlaybackCursor(SAMPLE_SCENARIOS, step2.nextCursor);
        expect(step3.done).toBe(true);
        if (step3.done) {
          expect(step3.finishedScenario?.id).toBe('scen_466');
          expect(step3.completedIds).toEqual(['scen_1130', 'scen_466']);
        }
      }
    }
  });

  it('空队列返回空 HTML；非空队列渲染清透对话条、角色立绘、名牌与控制按钮', () => {
    const emptyHtml = renderToStaticMarkup(
      <ScenarioOverlay scenarios={[]} onComplete={vi.fn()} />,
    );
    expect(emptyHtml).toBe('');

    const html = renderToStaticMarkup(
      <ScenarioOverlay
        scenarios={SAMPLE_SCENARIOS}
        playerName="星穹剑主"
        initialRevealFull
        initialAutoPlay
        initialShowHistory
        onComplete={vi.fn()}
      />,
    );

    expect(html).toContain('data-testid="p7-scenario-overlay"');
    expect(html).toContain('data-testid="scenario-dialog-box"');
    expect(html).toContain('data-testid="scenario-nameplate"');
    expect(html).toContain('data-testid="scenario-portrait-left"');
    expect(html).toContain('/anime-heroes/portraits/hero_main_t1.webp');
    expect(html).toContain('星穹剑主');
    expect(html).toContain('老师，本命灯已经全部点亮！');
    expect(html).toContain('第 1/2 幕 · 1/2');
    expect(html).toContain('自动中');
    expect(html).toContain('data-testid="scenario-history-modal"');
    expect(html).toContain('data-testid="scenario-history-close-btn"');
  });

  it('严格遵守 D9 红线：零 transition-all、控制按钮触控热区 >= 48px', () => {
    const overlayPath = path.resolve(__dirname, '../ui/panels/p7/ScenarioOverlay.tsx');
    const source = fs.readFileSync(overlayPath, 'utf8');

    expect(source).not.toContain('transition-all');
    expect(source).not.toMatch(/transition:\s*all/);
    expect(source).toContain('min-h-[48px]');
    expect(source).toContain('min-w-[48px]');
    expect(source).toContain('hud-safe');
  });
});
