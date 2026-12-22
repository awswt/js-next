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

    // 原版归属 all-domain 与 P0 可装备白名单是两个独立维度；只有 2005/2006 已接入完整结算。
    expect(isMainHeroSkillCompatible('2189', '1001')).toBe(false);
    expect(isMainHeroSkillCompatible('2190', '1001')).toBe(false);
    expect(isMainHeroSkillDomainCompatible('2190', '1002')).toBe(true);
    expect(isMainHeroSkillCompatible('2190', '1002')).toBe(false);
    for (const readyId of ['2005', '2006']) {
      expect(isMainHeroSkillBattleReady(readyId), readyId).toBe(true);
      expect(isMainHeroSkillCompatible(readyId, '1001'), readyId).toBe(true);
      expect(isMainHeroSkillCompatible(readyId, '1701'), readyId).toBe(true);
    }
    // 只有两个纯物理直线/横排战技进入正向白名单；其余连同原版默认 2189 均只保留归属数据。
    for (const skill of MAIN_HERO_SKILL_DEFS.filter((s) => s.kind === 'active')) {
      expect(isMainHeroSkillBattleReady(skill.id), skill.id).toBe(['2005', '2006'].includes(skill.id));
    }
    for (const pendingId of ['2189', '2190', '2192', '2193', '2025', '2004', '2027', '2008', '2010', '2033', '2041', '2054', '2055']) {
      expect(isMainHeroSkillBattleReady(pendingId), pendingId).toBe(false);
      expect(isMainHeroSkillCompatible(pendingId, '1001'), pendingId).toBe(false);
    }
  });
});
