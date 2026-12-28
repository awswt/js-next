import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Wp14aGodAchievementGroupView } from '@js/shared';
import {
  GodAchievementGroupsSection,
  filterGodAchievementGroups,
} from '../ui/panels/wp14a/GodAchievementGroupsSection';

const GROUPS: Wp14aGodAchievementGroupView[] = [
  {
    group: 1,
    level: 1,
    maxLevel: 2,
    minSlotLevel: 10,
    nextNeedLevel: 10,
    canActivate: true,
    tiers: [
      { index: 1, needLevel: 5, achievementIds: [101, 102], state: 'ACTIVATED' },
      { index: 2, needLevel: 10, achievementIds: [103, 104], state: 'READY' },
    ],
  },
  {
    group: 2,
    level: 0,
    maxLevel: 2,
    minSlotLevel: 0,
    nextNeedLevel: 20,
    canActivate: false,
    tiers: [
      { index: 1, needLevel: 20, achievementIds: [201, 202], state: 'LOCKED_LEVEL' },
      { index: 2, needLevel: 30, achievementIds: [203], state: 'LOCKED_PREV' },
    ],
  },
  {
    group: 3,
    level: 2,
    maxLevel: 2,
    minSlotLevel: 40,
    nextNeedLevel: null,
    canActivate: false,
    tiers: [
      { index: 1, needLevel: 30, achievementIds: [301], state: 'ACTIVATED' },
      { index: 2, needLevel: 40, achievementIds: [302], state: 'ACTIVATED' },
    ],
  },
];

const DIR = path.resolve(__dirname, '../ui/panels/wp14a');

describe('T6A-8 封神榜成就分组视图与神格石互通入口', () => {
  it('纯展示分组视图：READY 红点+一键激活按钮、LOCKED 四态文案、满阶禁用态与筛选', () => {
    const readyFiltered = filterGodAchievementGroups(GROUPS, 'ready');
    expect(readyFiltered.map((g) => g.group)).toEqual([1]);
    expect(filterGodAchievementGroups(GROUPS, 'all')).toHaveLength(3);

    const html = renderToStaticMarkup(
      createElement(GodAchievementGroupsSection, {
        groups: GROUPS,
        readyCount: 1,
        groupFilter: 'all',
        busyKey: null,
        onGroupFilterChange: () => {},
        onActivate: () => {},
      }),
    );
    expect(html).toContain('第 1 组');
    expect(html).toContain('已激活 1/2 阶');
    expect(html).toContain('组内槽位最低 Lv.10');
    expect(html).toContain('下一阶需 Lv.10');
    expect(html).toContain('激活第 2 阶');
    expect(html).toContain('可激活红点');
    expect(html).toContain('1阶·Lv.5·已激活');
    expect(html).toContain('1阶·Lv.20·等级未达标');
    expect(html).toContain('2阶·Lv.30·前阶未激活');
    expect(html).toContain('已全部激活');
    expect(html).toContain('可激活（1）');
    // 第 1 组按钮可点击（无 disabled），第 2、3 组按钮 disabled
    expect((html.match(/disabled=""/g) ?? []).length).toBe(2);

    const readyOnlyHtml = renderToStaticMarkup(
      createElement(GodAchievementGroupsSection, {
        groups: GROUPS,
        readyCount: 1,
        groupFilter: 'ready',
        busyKey: null,
        onGroupFilterChange: () => {},
        onActivate: () => {},
      }),
    );
    expect(readyOnlyHtml).toContain('第 1 组');
    expect(readyOnlyHtml).not.toContain('第 2 组');

    const emptyHtml = renderToStaticMarkup(
      createElement(GodAchievementGroupsSection, {
        groups: [],
        readyCount: 0,
        groupFilter: 'ready',
        busyKey: null,
        onGroupFilterChange: () => {},
        onActivate: () => {},
      }),
    );
    expect(emptyHtml).toContain('当前没有满足激活条件的分组');
  });

  it('集成与 WebView 110 红线：GodListPanel 挂载分组组件与 useStone 入口，禁用非法 CSS 和蚂蚁字', () => {
    for (const file of ['GodListPanel.tsx', 'GodAchievementGroupsSection.tsx']) {
      const source = fs.readFileSync(path.join(DIR, file), 'utf8');
      expect(source).not.toContain('color-mix(');
      expect(source).not.toContain(':has(');
      expect(source).not.toContain('transition-all');
      expect(source).not.toMatch(/text-\[(9|10)px\]/);
      expect(source).not.toMatch(/[dsv]vh/);
    }
    const panelSource = fs.readFileSync(path.join(DIR, 'GodListPanel.tsx'), 'utf8');
    expect(panelSource).toContain('<GodAchievementGroupsSection');
    expect(panelSource).toContain('god-achievement-ready-badge');
    expect(panelSource).toContain('god-slot-stone-upgrade-');
    expect(panelSource).toContain('wp14aApi.godListActivateAchievementGroup(group.group)');
    expect(panelSource).toContain('wp14aApi.godListUpgrade(slot.id, useStone)');
    expect(panelSource).toContain('组内槽位最低 Lv.{item.needLevel}');
    expect(panelSource).not.toContain('累计神格等级');
  });
});
