import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Wp8ProgressionState, Wp8ShengjieCardView } from '@js/shared';
import {
  DivineSoulTierSection,
  GeneralStarLineupSection,
  GeneralStarReviveSection,
  ShengjieBagProgressSection,
  ShengjieBuySection,
  ShengjieDisassembleSection,
} from '../ui/panels/p7/Wp8Wave6aSections';

const panelPath = path.resolve(__dirname, '../ui/panels/p7/Wp8ProgressionPanel.tsx');
const sectionsPath = path.resolve(__dirname, '../ui/panels/p7/Wp8Wave6aSections.tsx');
const apiPath = path.resolve(__dirname, '../net/wp8-progression-api.ts');

type GeneralStarSlice = Wp8ProgressionState['generalStar'];
type ShengjieSlice = Wp8ProgressionState['shengjie'];

function makeCard(id: string, templateId: string, cardRank: number): Wp8ShengjieCardView {
  return {
    id,
    templateId,
    originId: null,
    cardRank,
    upgradeId: 1,
    maxUpgradeId: 5,
    source: 'free',
    acquiredDateKey: '2026-12-28',
    bonuses: [],
  };
}

function makeShengjie(patch: Partial<ShengjieSlice> = {}): ShengjieSlice {
  return {
    cards: [],
    totalCards: 0,
    freeDrawsRemaining: 1,
    moneyDrawsRemaining: 1,
    goldDrawsRemaining: 1,
    moneyCost: 100,
    goldCost: 200,
    resonances: [],
    ...patch,
  };
}

function makePoolEntry(id: string, name: string) {
  return {
    id,
    classId: 1,
    sourceTemplateId: 67,
    templateId: `hero_${id}`,
    name,
    heroClass: 'INFANTRY',
  };
}

function makeGeneralStar(patch: Partial<GeneralStarSlice> = {}): GeneralStarSlice {
  return {
    level: 1,
    exp: 0,
    dailyUsed: 0,
    dailyLimit: 5,
    freeChallengeLimit: 3,
    maxRound: 10,
    selectedPoolId: null,
    pool: [],
    activeChallenge: null,
    reviveFreeUsed: 0,
    reviveFreeLimit: 4,
    reviveGoldCost: 40,
    breakthroughChancePct: 50,
    ...patch,
  };
}

function extractTag(markup: string, marker: string): string {
  const index = markup.indexOf(marker);
  expect(index, `marker ${marker} should exist`).toBeGreaterThanOrEqual(0);
  const start = markup.lastIndexOf('<', index);
  const end = markup.indexOf('>', index);
  return markup.slice(start, end + 1);
}

function extractArticle(markup: string, testId: string): string {
  const marker = `data-testid="${testId}"`;
  const index = markup.indexOf(marker);
  expect(index).toBeGreaterThanOrEqual(0);
  const start = markup.lastIndexOf('<article', index);
  const end = markup.indexOf('</article>', index);
  return markup.slice(start, end);
}

describe('Wave 6A WP8 前端补齐（T6A-5/6/7）', () => {
  it('T6A-5 橙魂档位渲染概率/消耗/必得与橙魂不足禁用，optional 缺失兜底', () => {
    const markup = renderToStaticMarkup(
      createElement(DivineSoulTierSection, {
        tiers: [
          { tierId: 1, orangeCost: 30, skillPoint: 60, chance: 50 },
          { tierId: 2, orangeCost: 120, skillPoint: 240, chance: 100 },
        ],
        soul: 100,
        skillPoints: 20,
        onExchange: () => undefined,
      }),
    );
    expect(markup).toContain('消耗 30 橙魂 / 份');
    expect(markup).toContain('50% 概率得');
    expect(markup).toContain('60 技能点');
    expect(markup).toContain('必得');
    expect(markup).toContain('240 技能点');
    expect(markup).toContain('兑换1次');
    expect(markup).toContain('兑换5次');

    const poorTier = extractArticle(markup, 'wp8-soul-tier-2');
    expect(poorTier).toContain('橙魂不足（还差 20）');
    expect(extractTag(poorTier, 'data-testid="wp8-soul-tier-exchange-2"')).toContain('disabled=""');

    const richMarkup = renderToStaticMarkup(
      createElement(DivineSoulTierSection, {
        tiers: [{ tierId: 2, orangeCost: 120, skillPoint: 240, chance: 100 }],
        soul: 120,
        skillPoints: 0,
        onExchange: () => undefined,
      }),
    );
    const richButton = extractArticle(richMarkup, 'wp8-soul-tier-2');
    expect(extractTag(richButton, 'data-testid="wp8-soul-tier-exchange-2"')).not.toContain('disabled=""');

    const emptyMarkup = renderToStaticMarkup(
      createElement(DivineSoulTierSection, {
        tiers: undefined,
        soul: 0,
        skillPoints: 0,
        onExchange: () => undefined,
      }),
    );
    expect(emptyMarkup).toContain('暂无可用的橙魂兑换档位');
  });

  it('T6A-6 圣阶保底进度 x/50、卡包选择与必得提示，optional 字段兜底', () => {
    const markup = renderToStaticMarkup(
      createElement(ShengjieBagProgressSection, {
        shengjie: makeShengjie({
          bagId: 2,
          bags: [1, 2, 3],
          baodiTimes: 23,
          baodiThreshold: 50,
        }),
        selectedBagId: 2,
        lastDraw: { isBaodi: true, rank: 4 },
        onSelectBag: () => undefined,
      }),
    );
    expect(markup).toContain('23 / 50');
    expect(markup).toContain('再抽 27 次必出高阶');
    expect(markup).toContain('跨日累计不清零');
    expect(markup).toContain('触发必得奖励！获得高阶卡');
    const bag2 = extractTag(markup, 'data-testid="wp8-bag-btn-2"');
    expect(bag2).toContain('aria-pressed="true"');
    const bag1 = extractTag(markup, 'data-testid="wp8-bag-btn-1"');
    expect(bag1).toContain('aria-pressed="false"');

    const legacyMarkup = renderToStaticMarkup(
      createElement(ShengjieBagProgressSection, {
        shengjie: makeShengjie(),
        selectedBagId: 1,
        onSelectBag: () => undefined,
      }),
    );
    expect(legacyMarkup).toContain('0 / 50');
    expect(legacyMarkup).not.toContain('触发必得奖励');
  });

  it('T6A-6 分解同名卡聚合、将印余额与分解/购买按钮禁用态', () => {
    const cards = [
      makeCard('c1', 'sj_tpl_100', 1),
      makeCard('c2', 'sj_tpl_100', 1),
      makeCard('c3', 'sj_tpl_400', 4),
    ];
    const disassemble = renderToStaticMarkup(
      createElement(ShengjieDisassembleSection, {
        cards,
        generalSeal: 80,
        lastResult: { sealGained: 80, disassembledCount: 1 },
        onDisassemble: () => undefined,
      }),
    );
    expect(disassemble).toContain('持有 2 张');
    expect(disassemble).toContain('单张 +80 将印');
    expect(disassemble).toContain('单张 +100 将印');
    expect(disassemble).toContain('分解为将印');
    expect(disassemble).toContain('将印 +80');
    expect(disassemble).toContain('同名不足');
    expect(disassemble).toContain('data-testid="wp8-seal-balance">80</span>');
    expect(extractTag(disassemble, 'data-testid="wp8-disassemble-submit"')).toContain('disabled=""');

    const legacyDisassemble = renderToStaticMarkup(
      createElement(ShengjieDisassembleSection, {
        cards: [],
        generalSeal: undefined,
        onDisassemble: () => undefined,
      }),
    );
    expect(legacyDisassemble).toContain('当前暂无可分解的圣阶卡');

    const buyPoor = renderToStaticMarkup(
      createElement(ShengjieBuySection, {
        cards,
        generalSeal: 50,
        onBuy: () => undefined,
      }),
    );
    for (const price of ['400', '200', '100', '3000']) {
      expect(buyPoor).toContain(`${price} 将印`);
    }
    expect(buyPoor).toContain('将印不足，还差 350 将印');
    expect(extractTag(buyPoor, 'data-testid="wp8-buy-submit"')).toContain('disabled=""');

    const buyRich = renderToStaticMarkup(
      createElement(ShengjieBuySection, {
        cards,
        generalSeal: 500,
        lastBought: { templateId: 'sj_tpl_100', sealCost: 400 },
        onBuy: () => undefined,
      }),
    );
    expect(buyRich).toContain('已获得新卡 sj_tpl_100');
    expect(buyRich).toContain('可前往上方卡牌列表');
  });

  it('T6A-7 将星多选上限提示、阵亡列表映射与定向复活第 5 次 40 元宝', () => {
    const pool = [
      makePoolEntry('p1', '赵云'),
      makePoolEntry('p2', '关羽'),
      makePoolEntry('p3', '张飞'),
      makePoolEntry('p4', '马超'),
      makePoolEntry('p5', '黄忠'),
      makePoolEntry('p6', '吕布'),
    ];
    const fullLineup = renderToStaticMarkup(
      createElement(GeneralStarLineupSection, {
        generalStar: makeGeneralStar({
          pool,
          lineupPoolIds: ['p1', 'p2', 'p3', 'p4', 'p5'],
        }),
        onConfirm: () => undefined,
      }),
    );
    expect(fullLineup).toContain('最多选择 5 名武将');
    expect(extractTag(fullLineup, 'data-testid="wp8-lineup-candidate-p6"')).toContain('disabled=""');
    expect(extractTag(fullLineup, 'data-testid="wp8-lineup-candidate-p1"')).toContain('aria-pressed="true"');
    expect(extractTag(fullLineup, 'data-testid="wp8-lineup-confirm"')).not.toContain('disabled=""');

    const emptyLineup = renderToStaticMarkup(
      createElement(GeneralStarLineupSection, {
        generalStar: makeGeneralStar({ pool }),
        onConfirm: () => undefined,
      }),
    );
    expect(extractTag(emptyLineup, 'data-testid="wp8-lineup-confirm"')).toContain('disabled=""');

    const paidRevive = renderToStaticMarkup(
      createElement(GeneralStarReviveSection, {
        generalStar: makeGeneralStar({
          pool,
          currentRound: 3,
          deadPoolIds: ['p1', 'p_missing'],
          reviveFreeLimit: 4,
          reviveGoldCost: 40,
          activeChallenge: {
            id: 'ch-1',
            enemyTemplateIds: [],
            seed: 1,
            round: 3,
            usedRevives: 4,
            won: false,
            rounds: 10,
            createdAt: 1,
            deadPoolIds: ['p1', 'p_missing'],
          },
        }),
        gold: 10,
        onReviveTarget: () => undefined,
      }),
    );
    expect(paidRevive).toContain('当前第 3 / 10 轮');
    expect(paidRevive).toContain('前 4 次免费（本次挑战已用 4 次），之后每次 40 元宝');
    expect(paidRevive).toContain('复活后最多再战 10 回合');
    expect(paidRevive).toContain('赵云');
    expect(paidRevive).toContain('阵中武将');
    expect(paidRevive).not.toContain('>p_missing<');
    expect(paidRevive).toContain('元宝不足，还差 30 元宝');
    expect(extractTag(paidRevive, 'data-testid="wp8-revive-target-p1"')).toContain('disabled=""');

    const freeRevive = renderToStaticMarkup(
      createElement(GeneralStarReviveSection, {
        generalStar: makeGeneralStar({
          pool,
          deadPoolIds: ['p2'],
          reviveFreeLimit: 4,
          reviveGoldCost: 40,
          activeChallenge: {
            id: 'ch-2',
            enemyTemplateIds: [],
            seed: 2,
            round: 1,
            usedRevives: 0,
            won: false,
            rounds: 10,
            createdAt: 1,
            deadPoolIds: ['p2'],
          },
        }),
        gold: 0,
        onReviveTarget: () => undefined,
      }),
    );
    expect(freeRevive).toContain('本次复活免费');
    expect(extractTag(freeRevive, 'data-testid="wp8-revive-target-p2"')).not.toContain('disabled=""');

    const legacyEmpty = renderToStaticMarkup(
      createElement(GeneralStarReviveSection, {
        generalStar: makeGeneralStar(),
        gold: 0,
        onReviveTarget: () => undefined,
      }),
    );
    expect(legacyEmpty).toContain('当前第 1 / 10 轮');
    expect(legacyEmpty).toContain('当前没有阵亡武将');
  });

  it('面板与 API 客户端接入全部新增接口路径，并遵守 WebView 110 红线', () => {
    const panelSource = fs.readFileSync(panelPath, 'utf8');
    for (const token of [
      'DivineSoulTierSection',
      'ShengjieBagProgressSection',
      'ShengjieDisassembleSection',
      'ShengjieBuySection',
      'GeneralStarLineupSection',
      'GeneralStarReviveSection',
      'wp8ProgressionApi.disassembleShengjie',
      'wp8ProgressionApi.buyShengjie',
      'wp8ProgressionApi.drawShengjie(mode, bagId)',
    ]) {
      expect(panelSource).toContain(token);
    }

    const apiSource = fs.readFileSync(apiPath, 'utf8');
    for (const token of [
      "apiRequest('/p7/shengjie/draw'",
      "apiRequest('/p7/shengjie/disassemble'",
      "apiRequest('/p7/shengjie/buy'",
      "apiRequest('/p7/general-star/select'",
      '{ poolIds: poolIdOrIds }',
      "apiRequest('/p7/general-star/revive'",
      'poolId',
      "apiRequest('/p7/divine-general/exchange'",
      '{ kind, amount, tierId }',
    ]) {
      expect(apiSource).toContain(token);
    }

    for (const source of [
      panelSource,
      fs.readFileSync(sectionsPath, 'utf8'),
      apiSource,
    ]) {
      expect(source).not.toMatch(/color-mix\(/i);
      expect(source).not.toMatch(/:has\(/i);
      expect(source).not.toMatch(/\b\d+(?:dvh|svh)\b/i);
      expect(source).not.toContain('transition-all');
      expect(source).not.toMatch(/text-\[(?:9|10)px\]/);
      expect(source).not.toMatch(/\btext-(?:xs|sm|base|lg|xl)\b/);
      expect(source).not.toContain('P5Card');
      expect(source).not.toContain('P5Shell');
      expect(source).not.toContain('<table');
    }
  });
});
