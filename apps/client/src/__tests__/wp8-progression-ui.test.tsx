import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { GrowthPanel } from '../ui/panels/GrowthPanel';
import { Wp8ProgressionPanel } from '../ui/panels/p7/Wp8ProgressionPanel';

const panelPath = path.resolve(__dirname, '../ui/panels/p7/Wp8ProgressionPanel.tsx');
const growthPath = path.resolve(__dirname, '../ui/panels/GrowthPanel.tsx');
const apiPath = path.resolve(__dirname, '../net/wp8-progression-api.ts');

describe('P9.5 WP8 深度养成客户端面板', () => {
  it('GrowthPanel 将星页签接入真实 WP8 子面板，不再停留在旧只读三列投影', () => {
    const growth = renderToStaticMarkup(createElement(GrowthPanel));
    expect(growth).toContain('兵书·升阶·星盘');
    const growthSource = fs.readFileSync(growthPath, 'utf8');
    expect(growthSource).toContain('<Wp8ProgressionPanel />');
    expect(growthSource).not.toContain("apiRequest('/p7/progression'");

    const panel = renderToStaticMarkup(createElement(Wp8ProgressionPanel));
    expect(panel).toContain('data-testid="wp8-progression-panel"');
  });

  it('六块玩法均有交互锚点并接入真实 API 与 8800 行分页加载', () => {
    const source = fs.readFileSync(panelPath, 'utf8');
    for (const tab of [
      'general-book',
      'general-star',
      'shengjie',
      'divine',
      'book-copy',
      'general-upgrades',
    ]) {
      expect(source).toContain(`key: '${tab}'`);
      expect(source).toContain('data-testid={`wp8-tab-');
    }
    for (const token of [
      'wp8ProgressionApi.getState()',
      'wp8ProgressionApi.getGeneralBook()',
      '.getGeneralUpgradePage(upgradePageNo, 20',
      'wp8ProgressionApi.acquireBook',
      'wp8ProgressionApi.deployBook',
      'wp8ProgressionApi.refreshGeneralStar',
      'wp8ProgressionApi.challengeGeneralStar',
      'wp8ProgressionApi.reviveGeneralStar',
      'wp8ProgressionApi.drawShengjie',
      'wp8ProgressionApi.upgradeShengjie',
      'wp8ProgressionApi.resolveShengjie',
      'wp8ProgressionApi.exchangeShengjie',
      'wp8ProgressionApi.trainDivine',
      'wp8ProgressionApi.starDivine',
      'wp8ProgressionApi.exchangeDivine',
      'wp8ProgressionApi.finishDivineQuest',
      'wp8ProgressionApi.freeBookCopy',
      'wp8ProgressionApi.goldBookCopy',
      'wp8ProgressionApi.claimBookCopy',
      'wp8ProgressionApi.injectGeneralUpgrade',
      'wp8ProgressionApi.upgradeGeneralRecord',
    ]) {
      expect(source).toContain(token);
    }
    expect(source).toContain('state.generalStar.pool.map');
    expect(source).toContain('state.shengjie.cards.slice(');
    expect(source).toContain('state.bookCopy.queue.map');
    expect(source).toContain('upgradePage?.rows');

    const apiSource = fs.readFileSync(apiPath, 'utf8');
    expect(apiSource).toContain("apiRequest('/p7/progression/state'");
    expect(apiSource).toContain("apiRequest('/p7/general-star/challenge'");
    expect(apiSource).toContain("apiRequest('/p7/book-copy/claim'");
    expect(apiSource).toContain("apiRequest('/p7/general-star-record/inject'");
  });

  it('遵守 Android WebView Chrome/110 红线并保持 12px 字号下限', () => {
    const source = fs.readFileSync(panelPath, 'utf8');
    expect(source).not.toMatch(/color-mix\(/i);
    expect(source).not.toMatch(/:has\(/i);
    expect(source).not.toMatch(/\b\d+(?:dvh|svh)\b/i);
    expect(source).not.toContain('transition-all');
    expect(source).not.toMatch(/text-\[(?:9|10)px\]/);
    expect(source).not.toMatch(/\btext-(?:xs|sm|base|lg|xl)\b/);
    expect(source).not.toContain('P5Card');
  });
});
