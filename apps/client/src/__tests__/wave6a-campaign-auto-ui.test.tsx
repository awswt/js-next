import fs from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  CAMPAIGN_AUTO_FINISH_GOLD_PER_ROUND,
  CAMPAIGN_AUTO_INTERVAL_SEC,
  type CampaignAutoTask,
  type CampaignStage,
} from '@js/shared';
import { campaignAutoApi } from '../net/campaign-auto-api';
import { CampaignAutoSection } from '../ui/panels/campaign/CampaignAutoSection';
import { StageAutoConfig } from '../ui/panels/campaign/StageAutoConfig';
import { StageBriefingDrawer } from '../ui/panels/campaign/StageBriefingDrawer';
import { CampaignPanel } from '../ui/panels/CampaignPanel';

const ROOT = path.resolve(__dirname, '../..');
const SERVER_TIME = 1_800_000_000_000;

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
      heroId: 'hero_gen_67',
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

function makeTask(overrides: Partial<CampaignAutoTask> = {}): CampaignAutoTask {
  return {
    stageId: 'stage_1_1',
    stageName: '初入浮空岛',
    stageOrder: 1001,
    targetCount: 5,
    completedCount: 2,
    remainingCount: 3,
    materialTimes: 0,
    startedAt: SERVER_TIME - 42_000,
    intervalSec: CAMPAIGN_AUTO_INTERVAL_SEC,
    status: 'RUNNING',
    nextTickAt: SERVER_TIME + 18_000,
    pendingRewards: [{ type: 'COPPER', amount: 300 }],
    ...overrides,
  };
}

function buttonTag(html: string, testId: string): string {
  const match = html.match(new RegExp(`<button[^>]*data-testid="${testId}"[^>]*>`));
  if (!match) throw new Error(`未找到按钮 data-testid="${testId}"`);
  return match[0];
}

function isDisabledButton(html: string, testId: string): boolean {
  return /\sdisabled(?:=""|\s|>)/.test(buttonTag(html, testId));
}

describe('Wave 6A T6A-1 主线自动征战托管前端', () => {
  it('RUNNING 任务渲染进度、平滑倒计时、累计奖励与可点操作按钮', () => {
    const html = renderToStaticMarkup(
      <CampaignAutoSection
        tasks={[makeTask()]}
        stamina={100}
        maxStamina={120}
        gold={1000}
        serverTime={SERVER_TIME}
        clockMs={SERVER_TIME}
        staminaCostByStage={{ stage_1_1: 5 }}
      />,
    );
    expect(html).toContain('data-testid="campaign-auto-task-stage_1_1"');
    expect(html).toContain('data-status="RUNNING"');
    expect(html).toContain('托管中');
    expect(html).toContain('进度 2/5（40%） · 剩余 3 轮');
    expect(html).toContain('data-testid="campaign-auto-countdown-stage_1_1"');
    expect(html).toContain('下次结算 00:18');
    expect(html).toContain('累计奖励预览：铜钱 +300');
    expect(html).toContain('元宝立即完成需 30 元宝 · 15 体力');
    expect(isDisabledButton(html, 'campaign-auto-refresh-stage_1_1')).toBe(false);
    expect(isDisabledButton(html, 'campaign-auto-stop-stage_1_1')).toBe(false);
    expect(isDisabledButton(html, 'campaign-auto-finish-stage_1_1')).toBe(false);
    expect(html).toContain('不扣剩余体力');
  });

  it('元宝或体力不足时「元宝立即完成」禁用并给出原因提示', () => {
    const goldCost = 3 * CAMPAIGN_AUTO_FINISH_GOLD_PER_ROUND;
    expect(goldCost).toBe(30);

    const lowGold = renderToStaticMarkup(
      <CampaignAutoSection
        tasks={[makeTask()]}
        stamina={100}
        maxStamina={120}
        gold={goldCost - 1}
        serverTime={SERVER_TIME}
        staminaCostByStage={{ stage_1_1: 5 }}
      />,
    );
    expect(isDisabledButton(lowGold, 'campaign-auto-finish-stage_1_1')).toBe(true);
    expect(lowGold).toContain('元宝不足');

    const lowStamina = renderToStaticMarkup(
      <CampaignAutoSection
        tasks={[makeTask()]}
        stamina={14}
        maxStamina={120}
        gold={1000}
        serverTime={SERVER_TIME}
        staminaCostByStage={{ stage_1_1: 5 }}
      />,
    );
    expect(isDisabledButton(lowStamina, 'campaign-auto-finish-stage_1_1')).toBe(true);
    expect(lowStamina).toContain('体力不足');

    const bothLow = renderToStaticMarkup(
      <CampaignAutoSection
        tasks={[makeTask()]}
        stamina={1}
        maxStamina={120}
        gold={1}
        serverTime={SERVER_TIME}
        staminaCostByStage={{ stage_1_1: 5 }}
      />,
    );
    expect(bothLow).toContain('元宝不足、体力不足');
  });

  it('IDLE（已停止）与 FINISHED（已完成）文案与按钮禁用态正确', () => {
    const idle = renderToStaticMarkup(
      <CampaignAutoSection
        tasks={[makeTask({ status: 'IDLE', nextTickAt: null })]}
        stamina={100}
        maxStamina={120}
        gold={1000}
        serverTime={SERVER_TIME}
        staminaCostByStage={{ stage_1_1: 5 }}
      />,
    );
    expect(idle).toContain('data-status="IDLE"');
    expect(idle).toContain('已停止');
    expect(idle).toContain('已停止托管，剩余次数已取消且不扣剩余体力');
    for (const testId of [
      'campaign-auto-refresh-stage_1_1',
      'campaign-auto-stop-stage_1_1',
      'campaign-auto-finish-stage_1_1',
    ]) {
      expect(isDisabledButton(idle, testId)).toBe(true);
    }

    const finished = renderToStaticMarkup(
      <CampaignAutoSection
        tasks={[
          makeTask({
            status: 'FINISHED',
            completedCount: 5,
            remainingCount: 0,
            nextTickAt: null,
          }),
        ]}
        stamina={100}
        maxStamina={120}
        gold={1000}
        serverTime={SERVER_TIME}
        staminaCostByStage={{ stage_1_1: 5 }}
      />,
    );
    expect(finished).toContain('data-status="FINISHED"');
    expect(finished).toContain('已完成');
    expect(finished).toContain('全部轮次已由元宝立即完成');
    for (const testId of [
      'campaign-auto-refresh-stage_1_1',
      'campaign-auto-stop-stage_1_1',
      'campaign-auto-finish-stage_1_1',
    ]) {
      expect(isDisabledButton(finished, testId)).toBe(true);
    }
  });

  it('API 客户端覆盖 5 条路径并从 @js/shared 导入 Zod Schema', () => {
    const source = fs.readFileSync(path.join(ROOT, 'src/net/campaign-auto-api.ts'), 'utf8');
    for (const endpoint of [
      '/campaign/auto/state',
      '/campaign/auto/start',
      '/campaign/auto/stop',
      '/campaign/auto/finish',
      '/campaign/auto/refresh',
    ]) {
      expect(source).toContain(endpoint);
    }
    expect(source).toContain('CampaignAutoStateResponseSchema');
    expect(source).toContain('CampaignAutoActionResponseSchema');
    expect(source).toContain("from '@js/shared'");
    expect(typeof campaignAutoApi.getState).toBe('function');
    expect(typeof campaignAutoApi.start).toBe('function');
    expect(typeof campaignAutoApi.stop).toBe('function');
    expect(typeof campaignAutoApi.finish).toBe('function');
    expect(typeof campaignAutoApi.refresh).toBe('function');
  });

  it('WebView 110 样式红线检查（新增与修改的 UI 文件）', () => {
    const files = [
      'src/ui/panels/CampaignPanel.tsx',
      'src/ui/panels/campaign/StageBriefingDrawer.tsx',
      'src/ui/panels/campaign/CampaignAutoSection.tsx',
      'src/ui/panels/campaign/StageAutoConfig.tsx',
    ];
    const forbidden =
      /color-mix\(|:has\(|\b(?:dvh|svh)\b|transition-all|text-\[(?:9|10)px\]|P5(?:Card|Shell)|<table\b/;
    for (const file of files) {
      expect(fs.readFileSync(path.join(ROOT, file), 'utf8'), file).not.toMatch(forbidden);
    }
  });

  it('StageBriefingDrawer 与 CampaignPanel 正确挂载托管入口与任务区块', () => {
    const unlockedBriefing = renderToStaticMarkup(
      <StageBriefingDrawer
        open
        stage={STAGE}
        combatPower={1200}
        stageLocked={false}
        stageCleared
        staminaEnough
        challenging={false}
        sweeping={false}
        anyPending={false}
        selectedStars={3}
        selectedReplayId={undefined}
        autoCount={5}
        autoStamina={100}
        onClose={() => {}}
        onFormation={() => {}}
        onReplay={() => {}}
        onSweep={() => {}}
        onChallenge={() => {}}
      />,
    );
    expect(unlockedBriefing).toContain('data-testid="stage-auto-config"');
    expect(unlockedBriefing).toContain('自动征战托管');
    expect(unlockedBriefing).toContain('每轮消耗 5 体力 · 预计总消耗 25 体力');
    expect(unlockedBriefing).toContain('30 秒/轮');
    expect(unlockedBriefing).toContain('开启托管');

    const lockedBriefing = renderToStaticMarkup(
      <StageBriefingDrawer
        open
        stage={STAGE}
        combatPower={1200}
        stageLocked={false}
        stageCleared
        staminaEnough
        challenging={false}
        sweeping={false}
        anyPending={false}
        selectedStars={2}
        selectedReplayId={undefined}
        autoStamina={100}
        onClose={() => {}}
        onFormation={() => {}}
        onReplay={() => {}}
        onSweep={() => {}}
        onChallenge={() => {}}
      />,
    );
    expect(lockedBriefing).toContain('三星通关后可开启自动征战托管（当前 2/3 星）');
    expect(isDisabledButton(lockedBriefing, 'stage-auto-start')).toBe(true);

    const panelHtml = renderToStaticMarkup(<CampaignPanel />);
    expect(panelHtml).toContain('data-testid="campaign-auto-toggle"');
    expect(panelHtml).toContain('data-testid="campaign-auto-section"');
    expect(panelHtml).toContain('托管任务');

    const panelSource = fs.readFileSync(path.join(ROOT, 'src/ui/panels/CampaignPanel.tsx'), 'utf8');
    expect(panelSource).toContain('<CampaignAutoSection');
    expect(panelSource).toMatch(/campaignAutoApi\s*\.getState\(\)/);
    expect(panelSource).toMatch(/campaignAutoApi\s*\.refresh\(\)/);
    expect(panelSource).toMatch(/campaignAutoApi\s*\.start\(/);
    expect(panelSource).toMatch(/campaignAutoApi\s*\.stop\(/);
    expect(panelSource).toMatch(/campaignAutoApi\s*\.finish\(/);
    expect(panelSource).toContain('setInterval(');

    const drawerSource = fs.readFileSync(
      path.join(ROOT, 'src/ui/panels/campaign/StageBriefingDrawer.tsx'),
      'utf8',
    );
    expect(drawerSource).toContain('<StageAutoConfig');
  });

  it('StageAutoConfig 轮次上限与同关已托管提示', () => {
    const html = renderToStaticMarkup(
      <StageAutoConfig
        stageId="stage_1_1"
        staminaCost={5}
        stamina={100}
        count={100}
        stageCleared
        selectedStars={3}
        runningTask={makeTask()}
      />,
    );
    expect(html).toContain('预计总消耗 500 体力');
    expect(html).toContain('该关卡托管中（已完成 2/5 轮）');
    expect(isDisabledButton(html, 'stage-auto-start')).toBe(true);
  });
});
