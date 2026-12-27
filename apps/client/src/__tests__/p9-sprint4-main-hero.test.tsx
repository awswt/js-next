import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  DEFAULT_MAIN_HERO_ACTIVE_SKILL_ID,
  DEFAULT_MAIN_HERO_FORM_ID,
  MAIN_HERO_FORM_DEFS,
  MAIN_HERO_SKILL_DEFS,
  evaluateMainHeroProgressionUnlocks,
  isMainHeroSkillBattleReady,
  isMainHeroSkillCompatible,
  isMainHeroSkillDomainCompatible,
} from '@js/shared';
import { MainHeroFormSection } from '../ui/panels/hero/MainHeroFormSection';

describe('Phase 9 Sprint 4 (WP7 P0): 原版流派池与星域门槛展示', () => {
  it('renders only the verified default as preview, with starter pool and star-tech thresholds shown honestly', () => {
    const html = renderToStaticMarkup(<MainHeroFormSection />);

    expect(html).toContain('data-testid="main-hero-form-section"');
    expect(html).toContain('乱世英雄');
    expect(html).toContain('横扫千军');
    expect(html).toContain('原版创角池（GM 调试可体验）');
    expect(html).toContain('本地预览（未同步，只读）');
    expect(html).toContain('默认预览可用战技');
    expect(html).not.toContain('当前使用');
    expect(html).not.toContain('aria-pressed="true"');
    expect(html).not.toContain('随主公等级开放');
    expect(html).not.toContain('主公 Lv.5');
    expect(html).not.toContain('主公 Lv.30');
    expect(html).toContain('星灵科技 Lv.70');
    expect(html).toContain('星灵科技 Lv.84');
    expect(html).toContain('星灵科技 Lv.98');
    expect(html).not.toContain('待接入');
    expect(html).not.toContain('P1 接入前');
    expect(html).not.toContain('transition-all');
    expect(html).not.toContain('text-[9px]');
    expect(html).not.toContain('text-[10px]');
  });

  it('does not invent level or star-tech unlocks and keeps shared skills cross-form', () => {
    expect(DEFAULT_MAIN_HERO_FORM_ID).toBe('1001');
    expect(DEFAULT_MAIN_HERO_ACTIVE_SKILL_ID).toBe('2189');
    expect(MAIN_HERO_FORM_DEFS).toHaveLength(10);

    const initial = evaluateMainHeroProgressionUnlocks();
    expect(initial.unlockedForms.map((f) => f.formId)).toEqual(['1001']);
    expect(initial.unlockedSkills.map((s) => s.skillId)).toEqual(['2189']);
    expect(MAIN_HERO_FORM_DEFS.filter((f) => f.category === 'starter')).toHaveLength(6);
    for (const starter of MAIN_HERO_FORM_DEFS.filter((f) => f.category === 'starter')) {
      expect(starter.unlock.kind).toBe('initial');
      expect(starter.starDomainId).toBe(0);
    }

    // R3-C：2005/2006 + 四形态默认绝技（2189/2190/2192/2193）+ 12 个星灵节点绝技已接入战斗白名单。
    const readyIds = [
      '2005', '2006',
      '2189', '2190', '2192', '2193',
      '2188', '2147', '2148', '2194', '2197', '2175',
      '2195', '2198', '2176', '2196', '2199', '2200',
    ];
    expect(isMainHeroSkillCompatible('2189', '1001')).toBe(true);
    expect(isMainHeroSkillCompatible('2190', '1001')).toBe(false);
    expect(isMainHeroSkillDomainCompatible('2190', '1002')).toBe(true);
    expect(isMainHeroSkillCompatible('2190', '1002')).toBe(true);
    for (const readyId of ['2005', '2006']) {
      expect(isMainHeroSkillBattleReady(readyId), readyId).toBe(true);
      expect(isMainHeroSkillCompatible(readyId, '1001'), readyId).toBe(true);
      expect(isMainHeroSkillCompatible(readyId, '1701'), readyId).toBe(true);
    }
    for (const skill of MAIN_HERO_SKILL_DEFS.filter((s) => s.kind === 'active')) {
      expect(isMainHeroSkillBattleReady(skill.id), skill.id).toBe(readyIds.includes(skill.id));
    }
    for (const pendingId of ['2025', '2004', '2027', '2008', '2010', '2033', '2041', '2054', '2055']) {
      expect(isMainHeroSkillBattleReady(pendingId), pendingId).toBe(false);
      expect(isMainHeroSkillCompatible(pendingId, '1001'), pendingId).toBe(false);
    }
  });
});
