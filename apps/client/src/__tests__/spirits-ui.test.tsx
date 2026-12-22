import fs from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { SpiritActionFrame } from '@js/shared';
import { SpiritCastBanner } from '../ui/overlays/SpiritCastBanner';
import { SpiritPanel } from '../ui/panels/spirit/SpiritPanel';

const SRC_DIR = path.resolve(__dirname, '..');

function readSource(relativePath: string): string {
  return fs.readFileSync(path.join(SRC_DIR, relativePath), 'utf8');
}

const sampleAction: SpiritActionFrame = {
  spiritId: 'spirit:PLAYER:1',
  side: 'PLAYER',
  beastId: 1,
  beastName: '虬龙',
  slotIndex: 0,
  skillId: 2,
  originalSkillId: 3002,
  skillName: '毁灭波动',
  skillType: 1,
  targetIds: ['enemy_0', 'enemy_3'],
  events: [],
};

describe('Phase 9.5 WP3 — 客户端灵兽养成与战斗回放', () => {
  it('SpiritPanel 初始渲染加载态且源文件包含 5 个子页签与全部权威接口调用', () => {
    const html = renderToStaticMarkup(<SpiritPanel />);
    expect(html).toContain('data-testid="spirit-panel"');
    expect(html).toContain('正在召唤灵兽');

    const source = readSource('ui/panels/spirit/SpiritPanel.tsx');
    for (const tab of ['grow', 'skills', 'fruit', 'specs', 'ascend']) {
      expect(source).toContain(`key: '${tab}'`);
    }
    expect(source).toContain('data-testid={`spirit-subtab-${item.key}`}');
    expect(source).toContain('灵兽培养');
    expect(source).toContain('技能装配');
    expect(source).toContain('龙珠上供');
    expect(source).toContain('灵兽特技');
    expect(source).toContain('龙仙界飞升');
    // 5 槽 + 每回合开场释放顺序
    expect(source).toContain('第 {slot + 1} 槽 · 第 {slot + 1} 回合开场');
    expect(source).toContain('data-testid={`spirit-energy-upgrade-${slot + 1}`}');
    expect(source).toContain('spirit-owned-skill-');
    expect(source).toContain('spiritsApi.equipSkills(slots)');
    expect(source).toContain('spiritsApi.offerFruit(fruit.id, 1)');
    expect(source).toContain('spiritsApi.ascendChallenge(stage.stage)');
  });

  it('SpiritCastBanner 展示阵营配色、灵兽名、槽位与技能名播报', () => {
    const html = renderToStaticMarkup(<SpiritCastBanner actions={[sampleAction]} speed={1} />);
    expect(html).toContain('data-testid="spirit-cast-banner"');
    expect(html).toContain('data-side="PLAYER"');
    expect(html).toContain('data-skill-id="2"');
    expect(html).toContain('灵兽降临');
    expect(html).toContain('虬龙');
    expect(html).toContain('毁灭波动');
    expect(html).toContain('第 1 槽');
    expect(html).toContain('目标 2');

    const enemyHtml = renderToStaticMarkup(
      <SpiritCastBanner actions={[{ ...sampleAction, side: 'ENEMY', beastName: '黑龙', skillName: '再生神术', targetIds: [] }]} speed={2} />,
    );
    expect(enemyHtml).toContain('data-side="ENEMY"');
    expect(enemyHtml).toContain('黑龙');
    expect(enemyHtml).toContain('再生神术');
    expect(enemyHtml).toContain('辅助施法');
  });

  it('灵兽 API 客户端覆盖全部 11 个路由且使用共享 Zod 响应校验', () => {
    const source = readSource('net/spirits-api.ts');
    for (const endpoint of [
      "'/spirits/state'",
      "'/spirits/deploy'",
      "'/spirits/train'",
      "'/spirits/skills/equip'",
      "'/spirits/energy/upgrade'",
      "'/spirits/fruit/offer'",
      "'/spirits/fruit/transform'",
      "'/spirits/skills/buy'",
      "'/spirits/skills/upgrade'",
      "'/spirits/ascend/challenge'",
      "'/spirits/ascend/salary'",
    ]) {
      expect(source).toContain(endpoint);
    }
    expect(source).toContain('SpiritStateResponseSchema');
    expect(source).toContain('SpiritTrainResponseSchema');
    expect(source).toContain('SpiritAscendChallengeResponseSchema');
  });

  it('GrowthPanel 灵兽页签接入 SpiritPanel，BattleOverlay 每回合播报 spiritActions', () => {
    const growth = readSource('ui/panels/GrowthPanel.tsx');
    expect(growth).toContain("import { SpiritPanel } from './spirit/SpiritPanel'");
    expect(growth).toContain('<SpiritPanel />');
    expect(growth).toContain('growth-spirit-tab');
    expect(growth).not.toContain('phase5Api.fairies()');

    const overlay = readSource('ui/overlays/BattleOverlay.tsx');
    expect(overlay).toContain('SpiritCastBanner');
    expect(overlay).toContain('spiritActions');
    expect(overlay).toContain('report.rounds');
  });

  it('新增灵兽 UI 不含 Chrome 111+ 专有 CSS（Android WebView Chrome/110 红线）', () => {
    const sources = [
      readSource('ui/panels/spirit/SpiritPanel.tsx'),
      readSource('ui/overlays/SpiritCastBanner.tsx'),
      readSource('ui/overlays/BattleOverlay.tsx'),
    ].join('\n');
    expect(sources).not.toMatch(/color-mix\(/);
    expect(sources).not.toMatch(/:has\(/);
    expect(sources).not.toMatch(/\b[ds]vh\b/);
  });
});
