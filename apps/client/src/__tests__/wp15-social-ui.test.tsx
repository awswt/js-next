import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Wp15ParityPanel } from '../ui/panels/wp15/Wp15ParityPanel';

const CLIENT_SRC = path.resolve(__dirname, '..');
const PANELS_ROOT = path.join(CLIENT_SRC, 'ui/panels');
const WP15_DIR = path.join(PANELS_ROOT, 'wp15');

function renderPanel(tab: 'duel' | 'preset' | 'statues' | 'power' | 'reports' | 'settings') {
  return renderToStaticMarkup(createElement(Wp15ParityPanel, { initialTab: tab }));
}

describe('Phase 9.5 WP15 多元社交 UI（SSR 与 Android WebView 静态红线）', () => {
  it('统一面板六个页签均可渲染，覆盖切磋/预设/雕像/战力/战报/权限头像', () => {
    const allTabs = ['duel', 'preset', 'statues', 'power', 'reports', 'settings'] as const;
    const expectations: Record<(typeof allTabs)[number], string[]> = {
      duel: ['好友实时切磋', '切磋权限', '邀请与战绩列表', '社交关系管理', '发起切磋'],
      preset: ['81 预设池', '快速匹配报名', '邀请码加入', '双方选将', '骰子定先手', '阵位'],
      statues: ['英雄雕像膜拜', '全服膜拜', '本服荣耀', '独孤求败', '每日 05:00', '30 次'],
      power: ['八维战力罗盘', '总战力', '演武榜切磋'],
      reports: ['战报收藏', '公开分享', '脱敏 URL', '过期或版本不兼容'],
      settings: ['切磋权限设置', '仅好友', '好友与同盟', '所有人', '头像切换'],
    };
    for (const tab of allTabs) {
      const html = renderPanel(tab);
      expect(html).toContain('data-testid="wp15-social-panel"');
      expect(html).toContain('多元社交');
      for (const text of expectations[tab]) {
        expect(html, `${tab} 应包含「${text}」`).toContain(text);
      }
      if (tab === 'settings' || tab === 'duel') {
        expect(html, `${tab} 不应泄露内部术语 OptionUI`).not.toContain('OptionUI');
        expect(html, `${tab} 不应泄露内部术语 IconUI`).not.toContain('IconUI');
        expect(html, `${tab} 不应泄露字段名 simple_duel_permission`).not.toContain('simple_duel_permission');
        expect(html, `${tab} 不应泄露内部表名 icon_templates`).not.toContain('icon_templates');
      }
    }
  });

  it('ModalHost 注册 WP15 面板，社交/竞技/角色/主公府邸入口均可打开', () => {
    const modalHost = fs.readFileSync(
      path.join(CLIENT_SRC, 'ui/overlays/ModalHost.tsx'),
      'utf8',
    );
    expect(modalHost).toContain('Wp15ParityPanel');
    expect(modalHost).toContain("case 'wp15-social'");
    expect(modalHost).toContain("initialTab={entry.initialTab}");

    const entryFiles: Array<[string, string]> = [
      [path.join(PANELS_ROOT, 'WelfarePanel.tsx'), 'social → duel/statues/reports'],
      [path.join(PANELS_ROOT, 'ArenaPanel.tsx'), 'arena → duel/preset'],
      [path.join(PANELS_ROOT, 'HeroStagePanel.tsx'), 'hero → power'],
      [path.join(PANELS_ROOT, 'PlayerHubPanel.tsx'), 'hub → settings'],
    ];
    for (const [file, label] of entryFiles) {
      const source = fs.readFileSync(file, 'utf8');
      expect(source, `${label} 入口应打开 wp15-social`).toContain("type: 'wp15-social'");
    }
    const welfare = fs.readFileSync(path.join(PANELS_ROOT, 'WelfarePanel.tsx'), 'utf8');
    expect(welfare).toContain("initialTab: 'statues'");
    expect(welfare).toContain("initialTab: 'reports'");
    const hub = fs.readFileSync(path.join(PANELS_ROOT, 'PlayerHubPanel.tsx'), 'utf8');
    expect(hub).toContain('player-hub-wp15-social');
  });

  it('WP15 客户端 API 封装覆盖全部权威接口契约', () => {
    const apiSource = fs.readFileSync(
      path.join(CLIENT_SRC, 'net/wp15-social-api.ts'),
      'utf8',
    );
    const required = [
      '/player/duel-permission',
      '/player/icon',
      '/icons',
      '/duels',
      '/duels/invite',
      '/accept',
      '/reply',
      '/repost',
      '/cancel',
      '/preset-duels',
      '/register',
      '/select',
      '/formation',
      '/hero-statues',
      '/worship',
      '/player/combat-power-breakdown',
      '/player/combat-power-compare',
      '/reports',
      '/favorite',
      '/share',
      '/view',
    ];
    for (const endpoint of required) {
      expect(apiSource, `缺少接口 ${endpoint}`).toContain(endpoint);
    }
    for (const method of [
      'duelPermission',
      'setDuelPermission',
      'icons',
      'setIcon',
      'inviteDuel',
      'acceptDuel',
      'cancelDuel',
      'replyDuel',
      'repostDuel',
      'presetDuels',
      'registerPreset',
      'selectPreset',
      'placePresetFormation',
      'heroStatues',
      'worshipStatue',
      'combatPowerBreakdown',
      'compareCombatPower',
      'reports',
      'favoriteReport',
      'unfavoriteReport',
      'shareReport',
      'viewReport',
    ]) {
      expect(apiSource).toContain(method);
    }
  });

  it('Android WebView Chrome/110 红线：WP15 新文件无 color-mix() / :has() / dvh / svh', () => {
    const files = [
      path.join(WP15_DIR, 'Wp15ParityPanel.tsx'),
      path.join(WP15_DIR, 'Wp15Shared.tsx'),
      path.join(WP15_DIR, 'DuelTab.tsx'),
      path.join(WP15_DIR, 'PresetTab.tsx'),
      path.join(WP15_DIR, 'StatuesTab.tsx'),
      path.join(WP15_DIR, 'PowerTab.tsx'),
      path.join(WP15_DIR, 'ReportsTab.tsx'),
      path.join(WP15_DIR, 'SettingsTab.tsx'),
      path.join(CLIENT_SRC, 'net/wp15-social-api.ts'),
    ];
    for (const file of files) {
      const source = fs.readFileSync(file, 'utf8');
      expect(source, `${path.basename(file)} 不得使用 color-mix()`).not.toMatch(/color-mix\s*\(/i);
      expect(source, `${path.basename(file)} 不得使用 :has()`).not.toContain(':has(');
      expect(source, `${path.basename(file)} 不得使用 dvh/svh`).not.toMatch(/\d(?:dvh|svh)\b/i);
      expect(source, `${path.basename(file)} 不得使用 transition-all`).not.toContain('transition-all');
      expect(source, `${path.basename(file)} 不得出现 9/10px 蚂蚁字`).not.toMatch(/text-\[(?:9|10)px\]/);
    }
    const power = fs.readFileSync(path.join(WP15_DIR, 'PowerTab.tsx'), 'utf8');
    expect(power).toContain('RankBadge');
    expect(power).not.toMatch(/classifyCombatPowerRank\(/);
    const reports = fs.readFileSync(path.join(WP15_DIR, 'ReportsTab.tsx'), 'utf8');
    expect(reports).toContain('BattleReportView');
    expect(reports).toContain('sanitized');
  });
});
