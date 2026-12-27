import fs from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { GrowthPanel } from '../ui/panels/GrowthPanel';
import { PveTowersPanel } from '../ui/panels/p7/PveTowersPanel';

const PANELS_DIR = path.resolve(__dirname, '../ui/panels');

describe('Batch 3 深度养成去表格化', () => {
  it('旧 4 槽神兵行囊已随 Wave R3 下线：面板文件移除，equipment 模态改落 WP10 炼器阁', () => {
    expect(fs.existsSync(path.join(PANELS_DIR, 'EquipmentPanel.tsx'))).toBe(false);
    const modalHost = fs.readFileSync(
      path.resolve(__dirname, '../ui/overlays/ModalHost.tsx'),
      'utf8',
    );
    expect(modalHost).not.toContain('panels/EquipmentPanel');
    expect(modalHost).toContain('return <Wp10EquipmentPanel />;');
  });

  it('旧 P7 神器/宝石/符文面板已随 Wave R3 下线：面板与 API 文件移除，artifact-gem 模态改落 WP10 炼器阁', () => {
    expect(fs.existsSync(path.join(PANELS_DIR, 'p7/ArtifactGemRunePanel.tsx'))).toBe(false);
    expect(fs.existsSync(path.resolve(__dirname, '../net/p7-artifact-gem-api.ts'))).toBe(false);
    const modalHost = fs.readFileSync(
      path.resolve(__dirname, '../ui/overlays/ModalHost.tsx'),
      'utf8',
    );
    expect(modalHost).not.toContain('ArtifactGemRunePanel');
    const renderStart = modalHost.indexOf('function renderModalContent');
    const legacyCase = modalHost.slice(modalHost.indexOf("case 'artifact-gem':", renderStart));
    expect(legacyCase).toContain('return <Wp10EquipmentPanel />;');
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
      'GrowthPanel.tsx',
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
