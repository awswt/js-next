import fs from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type {
  TrialMazeExchangeOffer,
  TrialMazeListItem,
  TrialMazeListResponse,
  TrialMazePendingEvent,
  TrialMazeRunView,
} from '@js/shared';
import { TrialMazeBoard, type TrialMazeBoardProps } from '../ui/panels/p7/TrialMazePanel';

const noop = () => {};

function mazeItem(trialId: number, patch: Partial<TrialMazeListItem> = {}): TrialMazeListItem {
  return {
    trialId,
    name: `试炼迷宫${trialId}`,
    type: 2,
    typeLabel: '寻游迷宫',
    level: 25,
    enterLevel: 25,
    templateId: 1,
    unlocked: true,
    unlockHint: '',
    windowOpen: true,
    schedule: null,
    status: 'AVAILABLE',
    ...patch,
  };
}

const list: TrialMazeListResponse = {
  stamina: {
    stamina: 3,
    limit: 5,
    nextRefreshAt: 1700001800,
    refreshSec: 1800,
    buyTimes: 1,
    buyLimit: 5,
    buyGold: 20,
  },
  mazes: [
    mazeItem(1, { name: '寻游迷宫1', status: 'IN_PROGRESS' }),
    mazeItem(2, { name: '寻游迷宫2', unlocked: false, status: 'LOCKED', unlockHint: '需先通关寻游迷宫1' }),
    mazeItem(16, { name: '隐藏迷宫1', type: 4, typeLabel: '隐藏迷宫' }),
    mazeItem(31, { name: '资源迷宫1', type: 8, typeLabel: '资源迷宫' }),
    mazeItem(46, {
      name: '清明节日关卡',
      type: 6,
      typeLabel: '限时试炼',
      windowOpen: false,
      status: 'WINDOW_CLOSED',
      schedule: { start: 1787616000, end: 1788642800 },
      unlockHint: '限时活动未开启',
    }),
  ],
};

const SAMPLE_OFFERS: TrialMazeExchangeOffer[] = [
  {
    offerId: 1,
    cost: { treasure: 9, amount: 20, label: '神魄' },
    gain: { treasure: 60, amount: 40, param0: null, label: '元宝' },
  },
  {
    offerId: 2,
    cost: { treasure: 8, amount: 10000, label: '铜钱' },
    gain: { treasure: 4, amount: 5, param0: null, label: '灵气' },
  },
];

function makeRun(patch: Partial<TrialMazeRunView> = {}): TrialMazeRunView {
  return {
    trialId: 1,
    seed: 12345,
    status: 'ACTIVE',
    startedAt: 1700000000,
    finishedAt: null,
    templateId: 1,
    background: 'maze/bg1',
    board: {
      width: 3,
      height: 3,
      cells: [
        { id: 1, x: 0, y: 2, connect: 3, type: 1, resourceId: null, param0: null },
        { id: 2, x: 2, y: 0, connect: 3, type: 2, resourceId: null, param0: null },
        { id: 3, x: 1, y: 1, connect: 15, type: 3, resourceId: 701, param0: 6 },
        { id: 4, x: 2, y: 1, connect: 12, type: 9, resourceId: 1001, param0: null },
        { id: 5, x: 1, y: 2, connect: 3, type: 10, resourceId: null, param0: null },
        { id: 6, x: 0, y: 0, connect: 3, type: 5, resourceId: 1, param0: null },
      ],
    },
    player: { x: 1, y: 1, cellId: 3, dir: 0, hp: 4, maxHp: 5, turn: 2, godId: 0, godTurns: 0, remoteDice: 2 },
    phase: 'IDLE',
    pending: null,
    selectDirMask: 0,
    stamina: list.stamina,
    ...patch,
  };
}

function renderBoard(overrides: Partial<TrialMazeBoardProps> = {}): string {
  return renderToStaticMarkup(
    <TrialMazeBoard
      list={list}
      activeTrialId={1}
      run={makeRun()}
      remoteValue={6}
      busyKey={null}
      onSelectTrial={noop}
      onEnter={noop}
      onDice={noop}
      onRemoteValueChange={noop}
      onRemoteDice={noop}
      onSelectDir={noop}
      onFight={noop}
      onChance={noop}
      onSelectExchange={noop}
      onSettle={noop}
      onSummonGod={noop}
      onBanishGod={noop}
      onBuyStamina={noop}
      onBuyRemoteDice={noop}
      {...overrides}
    />,
  );
}

function openTag(html: string, testId: string): string {
  const index = html.indexOf(`data-testid="${testId}"`);
  if (index < 0) return '';
  const start = html.lastIndexOf('<', index);
  const end = html.indexOf('>', index);
  return html.slice(start, end + 1);
}

describe('T6B-7 大富翁迷宫面板', () => {
  it('渲染 2D 网格棋盘、格子类型、玩家高亮与骰子操作', () => {
    const html = renderBoard();
    for (const coordinate of ['0-2', '2-0', '1-1', '2-1', '1-2', '0-0']) {
      expect(html).toContain(`data-testid="maze-tile-${coordinate}"`);
    }
    expect(html).toContain('入口格');
    expect(html).toContain('出口格');
    expect(html).toContain('小怪格');
    expect(html).toContain('机会格');
    expect(html).toContain('兑换格');
    // 玩家标记只出现一次，且位于当前所在格 (1,1) 内
    expect(html.split('data-testid="maze-tile-player"').length - 1).toBe(1);
    const playerAt = html.indexOf('data-testid="maze-tile-player"');
    const tileAt = html.indexOf('data-testid="maze-tile-1-1"');
    expect(playerAt).toBeGreaterThan(tileAt);
    expect(playerAt).toBeLessThan(html.indexOf('data-testid="maze-tile-', playerAt + 30));
    expect(html).toContain('data-testid="maze-dice-btn"');
    expect(html).toContain('data-testid="maze-remote-select"');
    expect(html).toContain('data-testid="maze-remote-dice-btn"');
    expect(html).toContain('data-testid="maze-hp"');
    expect(html).toContain('data-testid="maze-stamina"');
    expect(html).toContain('data-testid="maze-buy-stamina-btn"');
    expect(html).toContain('data-testid="maze-summon-god-btn"');
    expect(html).toContain('data-testid="maze-settle-btn"');
  });

  it('岔路事件按 selectDirs 掩码渲染方向按钮，并高亮可达邻格', () => {
    const pending: TrialMazePendingEvent = {
      kind: 'dir',
      fromCellId: 3,
      stepsLeft: 2,
      selectDirs: (1 << 0) | (1 << 3),
    };
    const html = renderBoard({ run: makeRun({ phase: 'DIRECTION', pending }) });
    expect(html).toContain('data-testid="maze-dir-panel"');
    expect(html).toContain('data-testid="maze-dir-btn-0"');
    expect(html).toContain('data-testid="maze-dir-btn-3"');
    expect(html).not.toContain('data-testid="maze-dir-btn-1"');
    expect(html).not.toContain('data-testid="maze-dir-btn-2"');
    expect(html).toContain('岔路选择前进方向');
    expect(html).toContain('ring-2 ring-[#5ec4b6]/80');
    // 岔路待选期间隐藏骰子面板
    expect(html).not.toContain('data-testid="maze-dice-btn"');
  });

  it('遇怪事件展示怪物信息与迎战按钮，等待真实战斗回调', () => {
    const pending: TrialMazePendingEvent = {
      kind: 'battle',
      cellId: 3,
      poolId: 701,
      monsterLevel: 6,
      monsterName: '山贼头目',
    };
    const html = renderBoard({ run: makeRun({ phase: 'BATTLE', pending }) });
    expect(html).toContain('data-testid="maze-battle-panel"');
    expect(html).toContain('data-testid="maze-fight-btn"');
    expect(html).toContain('山贼头目');
    expect(html).toContain('迎战');
    expect(html).not.toContain('data-testid="maze-dice-btn"');
  });

  it('机会事件展示开箱按钮，兑换事件以弹窗展示报价并支持放弃', () => {
    const chancePending: TrialMazePendingEvent = { kind: 'chance', cellId: 4, poolId: 1001 };
    const chanceHtml = renderBoard({ run: makeRun({ phase: 'CHANCE', pending: chancePending }) });
    expect(chanceHtml).toContain('data-testid="maze-chance-panel"');
    expect(chanceHtml).toContain('data-testid="maze-chance-btn"');
    expect(chanceHtml).toContain('奇遇宝箱');

    const exchangePending: TrialMazePendingEvent = { kind: 'exchange', cellId: 5, offers: SAMPLE_OFFERS };
    const exchangeHtml = renderBoard({ run: makeRun({ phase: 'EXCHANGE', pending: exchangePending }) });
    expect(exchangeHtml).toContain('data-testid="maze-exchange-modal"');
    expect(exchangeHtml).toContain('role="dialog"');
    expect(exchangeHtml).toContain('data-testid="maze-exchange-offer-1"');
    expect(exchangeHtml).toContain('data-testid="maze-exchange-offer-2"');
    expect(exchangeHtml).toContain('神魄');
    expect(exchangeHtml).toContain('元宝');
    expect(exchangeHtml).toContain('data-testid="maze-exchange-skip-btn"');
    expect(exchangeHtml).toContain('放弃兑换');
    expect(exchangeHtml).not.toContain('data-testid="maze-dice-btn"');
  });

  it('结算与体力耗尽状态展示结果条与再次进入入口，隐藏骰子操作', () => {
    const finishedHtml = renderBoard({
      run: makeRun({ status: 'FINISHED', phase: 'IDLE', pending: null, finishedAt: 1700000500 }),
    });
    expect(finishedHtml).toContain('data-testid="maze-result"');
    expect(finishedHtml).toContain('data-testid="maze-reenter-btn"');
    expect(finishedHtml).toContain('迷宫探索已结算');
    expect(finishedHtml).not.toContain('data-testid="maze-dice-btn"');
    expect(finishedHtml).not.toContain('data-testid="maze-settle-btn"');

    const deadHtml = renderBoard({ run: makeRun({ status: 'HP_0', player: { ...makeRun().player, hp: 0 } }) });
    expect(deadHtml).toContain('体力耗尽');
    expect(deadHtml).toContain('data-testid="maze-reenter-btn"');
  });

  it('图鉴列表禁用未解锁与限时关闭的迷宫，选中项展示进入入口', () => {
    const html = renderBoard({ run: null });
    expect(openTag(html, 'maze-list-item-2')).toContain('disabled=""');
    expect(openTag(html, 'maze-list-item-46')).toContain('disabled=""');
    expect(openTag(html, 'maze-list-item-16')).not.toContain('disabled=""');
    expect(openTag(html, 'maze-list-item-1')).not.toContain('disabled=""');
    expect(html).toContain('data-testid="maze-enter-btn"');
    expect(html).toContain('进入迷宫');
    expect(html).not.toContain('data-testid="maze-dice-btn"');
  });

  it('客户端 API 走 /maze 契约路径且共享求值器不使用动态代码执行', () => {
    const apiSource = fs.readFileSync(path.resolve(__dirname, '../net/trial-maze-api.ts'), 'utf8');
    expect(apiSource).toContain("'/maze/list'");
    expect(apiSource).toContain('`/maze/${trialId}`');
    expect(apiSource).toContain('`/maze/${trialId}/action`');
    expect(apiSource).toContain("method: 'POST'");

    const panelSource = fs.readFileSync(path.resolve(__dirname, '../ui/panels/p7/TrialMazePanel.tsx'), 'utf8');
    expect(panelSource).toContain('maze-tile-player');
    expect(panelSource).toContain('maze-exchange-offer-');
    expect(panelSource).toContain('maze-dir-btn-');
    expect(panelSource).toContain('onLaunchBattle');
    expect(panelSource).toContain('TRIAL_MAZE_ACTION.CHANCE_LOTTERY');
    expect(panelSource).toContain('TRIAL_MAZE_ACTION.FIGHT');
    expect(panelSource).toContain('TRIAL_MAZE_ACTION.SELECT_EXCHANGE');

    const schemaSource = fs.readFileSync(
      path.resolve(__dirname, '../../../../packages/shared/src/schemas/wave6b-maze.schema.ts'),
      'utf8',
    );
    expect(schemaSource).not.toMatch(/\beval\s*\(/);
    expect(schemaSource).not.toMatch(/\bnew\s+Function\s*\(/);
    expect(schemaSource).toContain('evaluateMazeExpression');
  });
});
