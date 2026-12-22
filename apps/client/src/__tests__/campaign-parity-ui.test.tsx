import fs from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type {
  CampaignBountyView,
  CampaignChestView,
  CampaignConditionStateView,
  CampaignStage,
  CampaignStarAwardsResponse,
} from '@js/shared';
import { CampaignMapStage } from '../ui/panels/campaign/CampaignMapStage';
import { CampaignStarAwardsModal } from '../ui/panels/campaign/CampaignStarAwardsModal';
import { StageBriefingDrawer } from '../ui/panels/campaign/StageBriefingDrawer';

const STAGE: CampaignStage = {
  stageId: 'stage_1_1',
  chapter: 1,
  chapterName: '封印之地',
  index: 1,
  name: '初入浮空岛',
  difficulty: 'NORMAL',
  recommendedPower: 800,
  staminaCost: 5,
  description: '测试关卡',
  unlockAfter: null,
  enemies: [
    {
      heroId: 'hero_guanyu',
      name: '关羽',
      title: '武圣',
      faction: 'SHU',
      heroClass: 'WARRIOR',
      quality: 'GOLD',
      level: 18,
      star: 4,
      slot: 4,
    },
  ],
  firstClearRewards: [{ type: 'COPPER', amount: 200 }],
  normalRewards: [{ type: 'COPPER', amount: 100 }],
};

const CHEST: CampaignChestView = {
  id: 'chest_79',
  sourceId: 79,
  chapter: 1,
  chestIndex: 1,
  name: '银宝箱',
  kind: 'SILVER',
  rewards: [{ type: 'COPPER', amount: 20000 }],
  claimed: false,
  claimable: true,
};

const CONDITION: CampaignConditionStateView = {
  conditionId: 'condition_24',
  kind: 'REQUIRE_MAIN_FORM',
  description: '主角必须使用法师统帅出战。',
  param0: 2004,
  met: false,
  attempts: 1,
  lastEvaluatedAt: Date.UTC(2026, 11, 22, 10, 0, 0),
};

const BOUNTY: CampaignBountyView = {
  id: 'bounty_1',
  sourceId: 1,
  chapter: 1,
  stageId: 'stage_1_1',
  description: '击败妖王',
  reward: { type: 'COPPER', amount: 40000 },
  claimed: false,
  claimable: true,
};

const STAR_AWARDS: CampaignStarAwardsResponse = {
  totalStars: 66,
  maxStars: 1350,
  tableMaxStars: 2100,
  claimableCount: 1,
  chapters: [
    {
      chapter: 1,
      chapterName: '封印之地',
      earned: 18,
      max: 18,
      clearedStages: 6,
      totalStages: 6,
    },
  ],
  awards: [
    {
      id: '1',
      sourceId: 1,
      needStars: 60,
      reward: { type: 'ITEM', itemId: 'item_mat_enhance_stone', amount: 20 },
      label: '强化石 ×20',
      claimed: false,
      claimable: true,
      reachableInMainline: true,
    },
    {
      id: '2',
      sourceId: 2,
      needStars: 120,
      reward: { type: 'ITEM', itemId: 'item_orig_main_6', amount: 8 },
      label: '落雷钩 ×8',
      claimed: false,
      claimable: false,
      reachableInMainline: true,
    },
    {
      id: '36',
      sourceId: 36,
      needStars: 2100,
      reward: { type: 'ITEM', itemId: 'item_mat_enhance_stone', amount: 100 },
      label: '强化石 ×100',
      claimed: false,
      claimable: false,
      reachableInMainline: false,
    },
  ],
};

describe('WP1/WP2 客户端征战 UI', () => {
  it('已通关节点渲染 1~3 星徽章与金/银宝箱交互节点', () => {
    const html = renderToStaticMarkup(
      <CampaignMapStage
        stages={[STAGE]}
        selectedStageId="stage_1_1"
        currentStageId="stage_1_1"
        isCleared={() => true}
        isLocked={() => false}
        getStars={() => 2}
        chests={[CHEST]}
        onClaimChest={vi.fn()}
        onSelect={vi.fn()}
      />,
    );
    expect(html).toContain('data-testid="campaign-stage-stars-stage_1_1"');
    expect(html).toContain('aria-label="2 星通关"');
    expect(html).toContain('data-testid="campaign-chest-node-chest_79"');
    expect(html).toContain('data-kind="SILVER"');
    expect(html).toContain('data-claimable="true"');
    expect(html).toContain('aria-label="银宝箱，可开启"');
  });

  it('战前简报展示特殊条件徽章与首杀悬赏领取按钮', () => {
    const html = renderToStaticMarkup(
      <StageBriefingDrawer
        open
        stage={STAGE}
        combatPower={1900}
        stageLocked={false}
        stageCleared
        staminaEnough
        challenging={false}
        sweeping={false}
        anyPending={false}
        selectedStars={2}
        selectedReplayId={undefined}
        bounties={[BOUNTY]}
        conditions={[CONDITION]}
        onClose={vi.fn()}
        onFormation={vi.fn()}
        onReplay={vi.fn()}
        onSweep={vi.fn()}
        onChallenge={vi.fn()}
        onClaimBounty={vi.fn()}
      />,
    );
    expect(html).toContain('data-testid="stage-condition-condition_24"');
    expect(html).toContain('data-met="false"');
    expect(html).toContain('主角必须使用法师统帅出战。');
    expect(html).toContain('data-testid="stage-bounty-bounty_1"');
    expect(html).toContain('data-testid="claim-bounty-bounty_1"');
    expect(html).toContain('普通');
    expect(html).toContain('首杀悬赏');
  });

  it('星级奖励弹窗展示进度、35 档风格列表、一键领取与待外传档位提示', () => {
    const html = renderToStaticMarkup(
      <CampaignStarAwardsModal
        open
        data={STAR_AWARDS}
        loading={false}
        claimingAwardId={null}
        claimAllBusy={false}
        onClose={vi.fn()}
        onClaim={vi.fn()}
        onClaimAll={vi.fn()}
        onRetry={vi.fn()}
      />,
    );
    expect(html).toContain('data-testid="campaign-star-awards-modal"');
    expect(html).toContain('data-testid="campaign-star-claim-all"');
    expect(html).toContain('data-testid="campaign-star-award-1"');
    expect(html).toContain('data-claimable="true"');
    expect(html).toContain('data-testid="campaign-star-claim-1"');
    expect(html).toContain('强化石 ×20');
    expect(html).toContain('外传/后续章节开放后可累计');
    expect(html).toContain('待外传开放');
    expect(html).toContain('66/1350 ★');
  });

  it('新增/改动 UI 不引入 Chrome 110 不支持的 dvh/svh/color-mix/:has 特性', () => {
    const root = path.resolve(__dirname, '..');
    const files = [
      'ui/panels/CampaignPanel.tsx',
      'ui/panels/campaign/CampaignMapStage.tsx',
      'ui/panels/campaign/StageBriefingDrawer.tsx',
      'ui/panels/campaign/CampaignStarAwardsModal.tsx',
    ];
    for (const file of files) {
      const source = fs.readFileSync(path.join(root, file), 'utf8');
      expect(source, file).not.toMatch(/\b(?:dvh|svh)\b|color-mix\(|:has\(/);
    }
  });
});
