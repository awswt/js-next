/**
 * R3-C Ch.25/27 客户端面板契约测试：
 * - TechScrollBoard（科技树 · 兵书残卷秘术研习）走 /r3c/tech-tree/* 权威接口，成本/前置/阻塞原因全部来自服务端
 * - GodListPanel 展示神格槽升级的元素材料持有/需求，且不再存在自造「神格凝练」入口
 * - ui-modernization-guard：无原生表单控件、无硬编码成本数值
 */
import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { r3cProgressionApi } from '../net/r3c-progression-api';
import { TechScrollBoard } from '../ui/panels/growth/TechScrollBoard';
import { GodListPanel } from '../ui/panels/wp14a/GodListPanel';

const read = (rel: string): string => fs.readFileSync(path.resolve(__dirname, rel), 'utf8');
const techSrc = read('../ui/panels/growth/TechScrollBoard.tsx');
const godSrc = read('../ui/panels/wp14a/GodListPanel.tsx');
const apiSrc = read('../net/r3c-progression-api.ts');
const growthSrc = read('../ui/panels/GrowthPanel.tsx');

describe('R3-C Ch.25/27 客户端面板契约', () => {
  it('科技树 · 兵书残卷面板走真实权威接口并展示残卷余额/下一级消耗/前置/不可研习原因', () => {
    expect(apiSrc).toContain("'/r3c/tech-tree/state'");
    expect(apiSrc).toContain("'/r3c/tech-tree/research'");
    expect(techSrc).toContain('r3cProgressionApi.techState()');
    expect(techSrc).toContain('r3cProgressionApi.researchTech(node.id, queue)');
    expect(techSrc).toContain('data-testid="r3c-tech-scroll-balance"');
    expect(techSrc).toContain('r3c-tech-node-${node.id}');
    expect(techSrc).toContain('cost.scrolls');
    expect(techSrc).toContain('missingPrerequisiteIds');
    expect(techSrc).toContain('node.blockedMessage');
    expect(techSrc).toContain('!node.canResearch');
    // 效果类型直接用原版键（node.type），不再有自造译名
    expect(techSrc).not.toContain('typeLabel');
    // 两套接口均已暴露
    expect(typeof r3cProgressionApi.techState).toBe('function');
    expect(typeof r3cProgressionApi.researchTech).toBe('function');
  });

  it('科技树面板已挂载到 GrowthPanel', () => {
    expect(growthSrc).toContain("import { TechScrollBoard } from './growth/TechScrollBoard'");
    expect(growthSrc).toContain('<TechScrollBoard />');
  });

  it('封神榜面板展示神格槽升级的元素材料持有/需求，且不再有自造凝练入口', () => {
    expect(godSrc).toContain('god-slot-materials-${slot.id}');
    expect(godSrc).toContain('slot.nextUpgrade.materials.map');
    expect(godSrc).toContain('data.materials.find');
    expect(godSrc).toContain('res.materials.length');
    expect(godSrc).not.toContain('GodMaterialPanel');
    expect(godSrc).not.toContain('凝练');
    expect(godSrc).not.toContain('/r3c/god-list/materials');
    expect(apiSrc).not.toContain('god-list/materials');
    expect(apiSrc).not.toContain('godMaterial');
  });

  it('ui-modernization-guard：新面板无原生表单控件、无 CSS 兼容红线、字号不低于 12px', () => {
    for (const src of [techSrc, godSrc, apiSrc]) {
      expect(src).not.toMatch(/<(?:select|table|thead|tbody|tr|td)\b/);
      expect(src).not.toMatch(/type\s*=\s*["'](?:number|checkbox)["']/);
      expect(src).not.toMatch(/color-mix\(/i);
      expect(src).not.toMatch(/:has\(/i);
      expect(src).not.toMatch(/\b\d+(?:dvh|svh)\b/i);
      expect(src).not.toContain('transition-all');
      expect(src).not.toMatch(/text-\[(?:9|10|11)px\]/);
      expect(src).not.toMatch(/\btext-(?:xs|sm|base|lg|xl)\b/);
    }
  });

  it('科技面板不硬编码成本数值：铜钱/灵气/残卷全部读接口 nextCost', () => {
    expect(techSrc).not.toMatch(/\b138\b/);
    expect(techSrc).not.toMatch(/scrolls\s*[:=]\s*\d/);
    expect(techSrc).not.toMatch(/copper\s*[:=]\s*\d/);
    expect(techSrc).not.toMatch(/spirit\s*[:=]\s*\d/);
    expect(techSrc).toContain('cost.copper');
    expect(techSrc).toContain('cost.spirit');
    expect(techSrc).toContain('cost.scrolls');
    // 分页常数仅用于展示分页，不参与数值结算
    expect(techSrc).toMatch(/const BOARD_PAGE_SIZE = \d+;/);
  });

  it('SSR 首屏渲染不抛错', () => {
    expect(renderToStaticMarkup(createElement(TechScrollBoard))).toContain('data-testid="r3c-tech-scroll-board"');
    expect(renderToStaticMarkup(createElement(GodListPanel))).toContain('data-testid="wp14a-god-list-panel"');
  });
});
