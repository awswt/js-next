import fs from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { EquipmentPanel } from '../ui/panels/EquipmentPanel';
import { GrowthPanel } from '../ui/panels/GrowthPanel';
import { ArtifactGemRunePanel } from '../ui/panels/p7/ArtifactGemRunePanel';
import { PveTowersPanel } from '../ui/panels/p7/PveTowersPanel';

const PANELS_DIR = path.resolve(__dirname, '../ui/panels');

describe('Batch 3 深度养成去表格化', () => {
  it('神兵行囊使用全屏 StageShell、ItemSlot 与 ToggleSwitch，不泄露原生 checkbox', () => {
    const html = renderToStaticMarkup(<EquipmentPanel />);
    expect(html).toContain('data-testid="equipment-panel"');
    expect(html).toContain('神兵行囊');
    expect(html).toContain('装备强化');
    expect(html).not.toContain('type="checkbox"');

    const source = fs.readFileSync(
      path.join(PANELS_DIR, 'EquipmentPanel.tsx'),
      'utf8',
    );
    expect(source).toContain('ToggleSwitch');
    expect(source).toContain('ItemSlot');
    expect(source).toContain('StatLine');
    expect(source).not.toContain('P5Card');
    expect(source).not.toContain('P5Shell');
    expect(source).not.toContain('type="checkbox"');
  });

  it('神器宝石面板包含环形孔位阵盘与纯图标宝石格，保留武将选择器', () => {
    const html = renderToStaticMarkup(
      <ArtifactGemRunePanel onClose={() => undefined} />,
    );
    expect(html).toContain('data-testid="p7-artifact-gem-rune-panel"');
    expect(html).toContain('data-testid="p7-hero-selector"');

    const source = fs.readFileSync(
      path.join(PANELS_DIR, 'p7/ArtifactGemRunePanel.tsx'),
      'utf8',
    );
    expect(source).toContain('data-testid="p7-gem-disc"');
    expect(source).toContain('socketGem(activeHero.id, selectedSocket, gem.id)');
    expect(source).toContain('socketGem(activeHero.id, selectedSocket, null)');
    expect(source).toContain('getArtifactIconUrl');
    expect(source).toContain('computeArtifactAttribSummary');
    expect(source).toContain('点击右侧神器卡片可查看完整属性');
  });

  it('星灵科技使用星轨节点抽屉与轮播检视，不残留 P5Shell 厚框', () => {
    const html = renderToStaticMarkup(<GrowthPanel />);
    expect(html).toContain('星灵 · 科技 · 灵兽');
    expect(html).toContain('星灵星座');
    expect(html).toContain('灵兽');
    // Wave R3：旧护符页签已下线（护符统一归口 WP10 炼器阁·护符神铸），成长面板不再暴露旧护符入口
    expect(html).not.toContain('护符');

    const source = fs.readFileSync(path.join(PANELS_DIR, 'GrowthPanel.tsx'), 'utf8');
    expect(source).toContain('p7-star-node-');
    expect(source).toContain('star-spirit-side-panel');
    expect(source).not.toContain('P5Card');
    expect(source).not.toContain('P5Shell');
  });

  it('通天塔使用 BossStage 与阶梯轴，封魔/试炼使用三张悬赏令并保留原操作锚点', () => {
    const html = renderToStaticMarkup(<PveTowersPanel />);
    expect(html).toContain('data-testid="p7-pve-towers-panel"');
    expect(html).toContain('通天降魔录');
    expect(html).toContain('data-testid="p7-close-btn"');

    const source = fs.readFileSync(
      path.join(PANELS_DIR, 'p7/PveTowersPanel.tsx'),
      'utf8',
    );
    expect(source).toContain('<BossStage');
    expect(source).toContain('p7-tower-floor-');
    expect(source).toContain('p7-seal-boss-');
    expect(source).toContain('p7-trial-');
    expect(source).toContain('grid min-h-0 flex-1 grid-cols-3');
    expect(source).toContain('handleSealTargetChallenge(boss, wave)');
    expect(source).toContain('handleTrialTargetChallenge(trial)');
  });

  it('Batch 3 新组件遵守显式过渡、12px 字号下限与无嵌套 P5 卡片红线', () => {
    const files = [
      'EquipmentPanel.tsx',
      'GrowthPanel.tsx',
      'p7/ArtifactGemRunePanel.tsx',
      'p7/PveTowersPanel.tsx',
      'p7/pve-towers-parts.tsx',
    ];
    for (const file of files) {
      const source = fs.readFileSync(path.join(PANELS_DIR, file), 'utf8');
      expect(source, `${file} 禁止 transition-all`).not.toContain('transition-all');
      expect(source, `${file} 禁止 9/10px 蚂蚁字`).not.toMatch(/text-\[(?:9|10)px\]/);
      expect(source, `${file} 禁止随根字号缩小的文字类`).not.toMatch(
        /\btext-(?:xs|sm|base|lg|xl)\b/,
      );
      expect(source, `${file} 禁止新建 P5Card`).not.toContain('P5Card');
    }
  });
});
