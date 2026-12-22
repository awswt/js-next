import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { HeroStagePanel } from '../ui/panels/HeroStagePanel';
import { RecruitHallPanel } from '../ui/panels/RecruitHallPanel';
import { PlayerHubPanel } from '../ui/panels/PlayerHubPanel';
import { Wp9HubPanel } from '../ui/panels/wp9/Wp9HubPanel';
import { formatWp9Bonus } from '../ui/panels/wp9/Wp9HeroGrowthSections';

describe('WP9 客户端入口与 Android WebView 兼容红线', () => {
  it('武将殿提供羁绊/天赋/橙将页签', () => {
    const html = renderToStaticMarkup(
      <HeroStagePanel initialTemplateId="hero_main" initialMode={null} />,
    );
    expect(html).toContain('data-testid="hero-stage-tab-bond"');
    expect(html).toContain('data-testid="hero-stage-tab-talent"');
    expect(html).toContain('data-testid="hero-stage-tab-quest"');
    expect(html).toContain('羁绊');
    expect(html).toContain('天赋');
    expect(html).toContain('橙将');
  });

  it('聚贤馆提供聚贤招募/聚魂炼魂切换', () => {
    const html = renderToStaticMarkup(<RecruitHallPanel />);
    expect(html).toContain('data-testid="recruit-mode-recruit"');
    expect(html).toContain('data-testid="recruit-mode-soul"');
    expect(html).toContain('聚魂炼魂');
  });

  it('主公府邸提供养成入口，府邸面板覆盖俸禄/门派/冥想/练功/橙将', () => {
    const hubHtml = renderToStaticMarkup(<PlayerHubPanel initialTab="account" />);
    expect(hubHtml).toContain('data-testid="wp9-hub-entry"');
    expect(hubHtml).toContain('府邸养成');

    const panelHtml = renderToStaticMarkup(<Wp9HubPanel />);
    expect(panelHtml).toContain('data-testid="wp9-hub-panel"');
    for (const label of ['官职俸禄', '门派宝库', '冥想巡查', '练功房', '橙将任务']) {
      expect(panelHtml).toContain(label);
    }
  });

  it('纯格式化函数输出真实加成文本，不伪造 0 值', () => {
    expect(
      formatWp9Bonus({
        flat: [{ stat: 'HP', value: 480 }],
        percentage: {
          hpPct: 0,
          atkPct: 0.04,
          defPct: 0,
          speedPct: 0,
          critRateBonus: 0,
          critDamageBonus: 0,
          blockRateBonus: 0,
          dodgeRateBonus: 0,
          dmgBonus: 0.12,
          dmgReduction: 0,
          initRage: 0,
        },
      }),
    ).toBe('HP +480 · 攻击% +4.0% · 增伤 +12.0%');
  });

  it('WP9 新组件不使用 color-mix()/:has()/dvh/svh 等 WebView 110 红线语法', () => {
    for (const rel of [
      '../ui/panels/wp9/Wp9HeroGrowthSections.tsx',
      '../ui/panels/wp9/Wp9SoulPanel.tsx',
      '../ui/panels/wp9/Wp9HubPanel.tsx',
      '../net/wp9-api.ts',
    ]) {
      const source = readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
      expect(source, rel).not.toMatch(/color-mix\s*\(/i);
      expect(source, rel).not.toMatch(/:has\s*\(/i);
      expect(source, rel).not.toMatch(/\b[ds]vh\b/i);
    }
  });
});
