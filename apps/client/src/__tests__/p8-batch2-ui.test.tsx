import fs from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { CampaignStage, CampaignStageEnemy } from '@js/shared';
import {
  CampaignMapStage,
  getCampaignNodePosition,
} from '../ui/panels/campaign/CampaignMapStage';
import { StageBriefingDrawer } from '../ui/panels/campaign/StageBriefingDrawer';
import { HeroStagePanel } from '../ui/panels/HeroStagePanel';

const ENEMY: CampaignStageEnemy = {
  heroId: 'hero_gen_67',
  name: '关羽',
  title: '武圣',
  faction: 'SHU',
  heroClass: 'WARRIOR',
  quality: 'GOLD',
  level: 18,
  star: 4,
  slot: 4,
};

function makeStages(chapter: number): CampaignStage[] {
  return Array.from({ length: 6 }, (_, index) => ({
    stageId: `stage_${chapter}_${index + 1}`,
    chapter,
    chapterName: '黄巾起义',
    index: index + 1,
    name: `关卡 ${index + 1}`,
    difficulty: index === 5 ? ('BOSS' as const) : ('NORMAL' as const),
    recommendedPower: 1200 + index * 100,
    staminaCost: 6,
    description: '地图关卡说明',
    unlockAfter: index === 0 ? null : `stage_${chapter}_${index}`,
    enemies: [ENEMY],
    firstClearRewards: [{ type: 'COPPER', amount: 100 }],
    normalRewards: [{ type: 'COPPER', amount: 20 }],
  }));
}

const STAGES = makeStages(1);
const ROOT = path.resolve(__dirname, '..');

describe('Batch 2A 征战沙盘与战前简报', () => {
  it('六节点沿 S 型路线铺排，并区分已通、当前、Boss 与锁定态', () => {
    const html = renderToStaticMarkup(
      <CampaignMapStage
        stages={STAGES}
        selectedStageId="stage_1_3"
        currentStageId="stage_1_3"
        isCleared={(stageId) => stageId === 'stage_1_1' || stageId === 'stage_1_2'}
        isLocked={(stage) => stage.index > 3}
        onSelect={vi.fn()}
      />,
    );

    expect(html).toContain('data-testid="campaign-map"');
    expect(html).toContain('data-testid="stage-list"');
    expect(html).toContain('data-testid="campaign-stage-node-stage_1_3"');
    expect(html).toContain('data-current="true"');
    expect(html).toContain('data-cleared="true"');
    expect(html).toContain('data-locked="true"');
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('stroke-dasharray="1.6 1.4"');

    const positions = STAGES.map((_, index) => getCampaignNodePosition(index));
    expect(new Set(positions.map((item) => `${item.left}:${item.top}`)).size).toBe(6);
  });

  it('战前简报保留敌将、奖励、布阵、回放、扫荡与出征操作', () => {
    const html = renderToStaticMarkup(
      <StageBriefingDrawer
        open
        stage={STAGES[2]}
        combatPower={1900}
        stageLocked={false}
        stageCleared
        staminaEnough
        challenging={false}
        sweeping={false}
        anyPending={false}
        selectedStars={2}
        selectedReplayId="replay-1"
        onClose={vi.fn()}
        onFormation={vi.fn()}
        onReplay={vi.fn()}
        onSweep={vi.fn()}
        onChallenge={vi.fn()}
      />,
    );

    expect(html).toContain('role="dialog"');
    expect(html).toContain('data-testid="stage-detail"');
    expect(html).toContain('关羽');
    expect(html).toContain('再战');
    expect(html).toContain('data-testid="replay-btn"');
    expect(html).toContain('data-testid="sweep-btn"');
    expect(html).toContain('data-testid="challenge-btn"');
    expect(html).toContain('布阵');
    expect(html).toContain('铜钱');
  });
});

describe('Batch 2B 武将殿与旧图鉴路由合一', () => {
  it('沉浸舞台包含头像胶片带、五页签、数值列、唯一主行动键与图鉴抽屉', () => {
    const html = renderToStaticMarkup(
      <HeroStagePanel initialTemplateId="hero_gen_1208" initialCollectionOpen />,
    );

    expect(html).toContain('data-testid="hero-stage-panel"');
    expect(html).toContain('data-testid="hero-stage-header"');
    expect(html).toContain('data-testid="hero-stage-art"');
    expect(html).toContain('data-testid="hero-stage-footer"');
    expect(html).toContain('hero-stage-art');
    expect(html).toContain('data-testid="hero-collection-toggle"');
    expect(html).toContain('data-testid="hero-stage-primary-action"');
    expect(html).toContain('data-testid="stage-visual-status"');
    expect(html).toContain('data-testid="codex-entry"');
    expect(html).toContain('全量图鉴');
    expect(html).toContain('已拥有');
    expect(html).toContain('未拥有');
    expect(html).toContain('全阵营');
    expect(html).toContain('全品质');
    // Wave R3 S1-4：旧 Phase 5 四槽装备双轨已下线，武将殿不再有「装备」页签（装备统一落 WP10 炼器阁 / 预设编辑器）。
    for (const tab of ['总览', '绝技', '突破', '传记']) {
      expect(html).toContain(tab);
    }
    expect(html).not.toContain('data-testid="hero-stage-tab-equipment"');
    expect(html).toContain('总战力');
    expect(html).not.toContain('game-panel');
    expect(html).not.toContain('grid-cols-3 gap-1.5');
  });

  it('ModalHost 不再挂载旧 RosterPanel，roster 输入由 store 转为 hero-stage 图鉴', () => {
    const modalHostSource = fs.readFileSync(
      path.join(ROOT, 'ui/overlays/ModalHost.tsx'),
      'utf8',
    );
    expect(modalHostSource).not.toContain('RosterPanel');
  });

  it('新旧核心文件遵守无重框、无蚂蚁字与显式过渡红线', () => {
    const files = [
      'ui/panels/CampaignPanel.tsx',
      'ui/panels/campaign/CampaignMapStage.tsx',
      'ui/panels/campaign/StageBriefingDrawer.tsx',
      'ui/panels/HeroStagePanel.tsx',
      'ui/panels/hero/HeroCollectionDrawer.tsx',
    ];
    for (const file of files) {
      const source = fs.readFileSync(path.join(ROOT, file), 'utf8');
      expect(source, `${file} 禁止 transition-all`).not.toContain('transition-all');
      expect(source, `${file} 禁止 9/10px 蚂蚁字`).not.toMatch(/text-\[(?:9|10)px\]/);
      expect(source, `${file} 禁止随根字号缩小的文字类`).not.toMatch(
        /\btext-(?:xs|sm|base|lg|xl)\b/,
      );
      expect(source, `${file} 禁止新建 P5Card`).not.toContain('P5Card');
    }
  });
});
