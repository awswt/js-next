import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Wp8ProgressionPanel } from '../ui/panels/p7/Wp8ProgressionPanel';

const panelPath = path.resolve(__dirname, '../ui/panels/p7/Wp8ProgressionPanel.tsx');
const source = fs.readFileSync(panelPath, 'utf8');

describe('Wave R3-C Ch.20–22 神将线面板契约', () => {
  it('神将录守卫配置与真实战斗结算展示：守卫等级/星级/回合与失败提示', () => {
    expect(source).toContain('wp8-book-guard-${item.id}');
    expect(source).toContain('item.guard.enemyTemplateIds.length');
    expect(source).toContain('item.guard.enemyLevel');
    expect(source).toContain('item.guard.enemyStar');
    expect(source).toContain('const acquireBookWithGuard = async');
    expect(source).toContain('resultBoolean(response.result, \'acquired\') === true');
    expect(source).toContain('守卫战失败，神将录未收录');
    expect(source).toContain('acquireBookWithGuard(item)');
    expect(source).not.toContain('已达 Lv.200 的条目可收录');
  });

  it('神将试炼展示等级门槛/敌人/每日次数/发奖并走真实试炼处理器', () => {
    expect(source).toContain('const runDivineTrial = async');
    expect(source).toContain('wp8-divine-trial-${tree.id}');
    expect(source).toContain('wp8-divine-trial-meta-${tree.id}');
    expect(source).toContain('trial.minPlayerLevel');
    expect(source).toContain('trial.enemyLevel');
    expect(source).toContain('trial.enemyStar');
    expect(source).toContain('trial.attemptsUsed');
    expect(source).toContain('trial.dailyLimit');
    expect(source).toContain('trial.soulReward');
    expect(source).toContain('trial.skillPointReward');
    expect(source).toContain('本次试炼次数已扣除且不发放奖励');
    expect(source).toContain('runDivineTrial(questId, tree.name)');
  });

  it('将星录去除 77 号将硬编码：默认名将来自配置分页，经验步进/消耗读服务端配置', () => {
    expect(source).not.toMatch(/['"]77['"]/);
    expect(source).not.toContain('10,000');
    expect(source).not.toContain('每 100 经验');
    expect(source).toContain("useState('')");
    expect(source).toContain('page.rows[0]?.generalId');
    expect(source).toContain('state.generalUpgrades.expConsume');
    expect(source).toContain('generalUpgradeConsume.expPerItem');
    expect(source).toContain('generalUpgradeConsume.copperCost');
    expect(source).toContain('min={upgradeExpStep}');
    expect(source).toContain('step={upgradeExpStep}');
    expect(source).toContain('disabled={globalBusy || injectGeneralId.trim().length === 0}');
  });

  it('去掉星图/图鉴硬编码数字并保留加载态契约', () => {
    expect(source).not.toContain('/450');
    expect(source).not.toContain('每棵树 50');
    expect(source).toContain('state.divineGeneral.nodes.length');
    expect(source).toContain('state.divineGeneral.trees.length');
    const markup = renderToStaticMarkup(createElement(Wp8ProgressionPanel));
    expect(markup).toContain('data-testid="wp8-progression-panel"');
  });

  it('ui-modernization-guard 约束：无原生表单控件、无 CSS 兼容红线、字号不低于 12px', () => {
    expect(source).not.toMatch(/<(?:select|table|thead|tbody|tr|td)\b/);
    expect(source).not.toMatch(/type\s*=\s*["'](?:number|checkbox)["']/);
    expect(source).not.toMatch(/color-mix\(/i);
    expect(source).not.toMatch(/:has\(/i);
    expect(source).not.toMatch(/\b\d+(?:dvh|svh)\b/i);
    expect(source).not.toContain('transition-all');
    expect(source).not.toMatch(/text-\[(?:9|10|11)px\]/);
    expect(source).not.toMatch(/\btext-(?:xs|sm|base|lg|xl)\b/);
  });
});
