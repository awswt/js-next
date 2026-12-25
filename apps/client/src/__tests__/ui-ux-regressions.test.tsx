import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { TECH_BONUS_KINDS, TECH_CATEGORIES } from '@js/shared';
import {
  formatReportKind,
  formatSkillKind,
  formatSpiritSpecType,
  formatStatLabel,
  formatTechBonusKind,
  formatTechBonusUnit,
  formatTechCategory,
  formatTriggerType,
} from '../lib/zh-labels';
import { ParallaxStage } from '../ui/kit/ParallaxStage';

const UI_ROOT = resolve(__dirname, '../ui');

describe('UI/UX 回归守卫：英文枚举中文映射、视差舞台与布阵触控', () => {
  it('科技树分类与加成枚举全部映射为中文，无英文直出', () => {
    for (const cat of TECH_CATEGORIES) {
      const label = formatTechCategory(cat);
      expect(label).not.toBe(cat);
      expect(/[A-Z_]{3,}/.test(label)).toBe(false);
    }
    for (const kind of TECH_BONUS_KINDS) {
      const label = formatTechBonusKind(kind);
      expect(label).not.toBe(kind);
      expect(/[A-Z_]{3,}/.test(label)).toBe(false);
    }
    expect(formatTechBonusUnit('ARMY_ATK_PCT')).toBe('%');
    expect(formatTechBonusUnit('RAGE_START')).toBe('');
  });

  it('通用属性/技能/战报/触发器/灵兽特技枚举均映射为中文', () => {
    expect(formatStatLabel('ARMY_ATK_PCT')).toBe('全军攻击');
    expect(formatStatLabel('COPPER')).toBe('铜钱');
    expect(formatSkillKind('ACTIVE')).toBe('主动');
    expect(formatSkillKind('PASSIVE')).toBe('被动');
    expect(formatReportKind('CONVOY_ROB')).toBe('劫镖战报');
    expect(formatTriggerType('tutorial')).toBe('新手引导');
    expect(formatSpiritSpecType('ATK')).toBe('攻击专精');
  });

  it('ParallaxStage 的 betweenContent 采用绝对定位，不挤出前景 children', () => {
    const html = renderToStaticMarkup(
      <ParallaxStage betweenContent={<div>立绘层</div>}>
        <button type="button">十连招募</button>
      </ParallaxStage>,
    );
    expect(html).toContain('absolute inset-0 z-[3]');
    expect(html).toContain('十连招募');
  });

  it('聚贤馆不再在 StageShell 中重复渲染两套聚贤招募页签', () => {
    const source = readFileSync(resolve(UI_ROOT, 'panels/RecruitHallPanel.tsx'), 'utf8');
    const occurrences = source.match(/聚贤招募/g) ?? [];
    expect(occurrences.length).toBe(1);
  });

  it('科技树使用带 SVG 树枝连线的 TechTreeCanvas，而非纯列表', () => {
    const growthSource = readFileSync(resolve(UI_ROOT, 'panels/GrowthPanel.tsx'), 'utf8');
    expect(growthSource).toContain('<TechTreeCanvas');
    expect(growthSource).not.toContain('{def.category} · 每级 {def.bonusKind}');
    expect(growthSource).not.toContain('`${response.bonusKind}');
    const canvasSource = readFileSync(resolve(UI_ROOT, 'panels/growth/TechTreeCanvas.tsx'), 'utf8');
    expect(canvasSource).toContain('<svg');
    expect(canvasSource).toContain('tech-tree-graph');
    expect(canvasSource).toContain('tech-tree-side-panel');
  });

  it('排兵布阵武将列表支持 touch-pan-y 触控拖滑滚动，不锁死纵向滑动', () => {
    const rosterSource = readFileSync(resolve(UI_ROOT, 'panels/formation/FormationRoster.tsx'), 'utf8');
    expect(rosterSource).toContain('touch-pan-y');
    expect(rosterSource).not.toContain('touch-none');
  });
});
