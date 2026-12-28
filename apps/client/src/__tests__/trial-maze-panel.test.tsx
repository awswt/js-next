import fs from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { TRIAL_MAZE_ACTION } from '@js/shared';
import type {
  TrialMazeExchangeOffer,
  TrialMazeListItem,
  TrialMazeListResponse,
  TrialMazePendingEvent,
  TrialMazeRunView,
} from '@js/shared';
import {
  TrialMazeBoard,
  createMazePurchaseIntentKey,
  createMazePurchaseIntentTracker,
  isMazePurchaseAction,
  type TrialMazeBoardProps,
} from '../ui/panels/p7/TrialMazePanel';

const noop = () => {};

function mazeItem(trialId: number, patch: Partial<TrialMazeListItem> = {}): TrialMazeListItem {
  return {
    trialId,
    name: `试炼迷宫${trialId}`,
    type: 1,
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
    buyLimit: 20,
    buyGold: 5,
    nextBuyGold: 5,
  },
  prices: {
    remoteDiceGold: 10,
    summonGodGold: 20,
    banishGodGold: 20,
  },
  mazes: [
    mazeItem(1, { name: '寻游迷宫1', status: 'IN_PROGRESS' }),
    mazeItem(2, { name: '寻游迷宫2', unlocked: false, status: 'LOCKED', unlockHint: '需先通关寻游迷宫1' }),
    mazeItem(16, { name: '隐藏迷宫1', type: 2, typeLabel: '隐藏迷宫' }),
    mazeItem(31, { name: '资源迷宫1', type: 4, typeLabel: '资源迷宫' }),
    mazeItem(46, {
      name: '清明节日关卡',
      type: 3,
      typeLabel: '限时活动',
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
    turnLimit: -1,
    turnRemaining: null,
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
    expect(chanceHtml).toContain('机会大转盘');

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

  it('FINISHED / ABANDONED / HP_0 / TURN_0 终态各自展示不同结果文案，隐藏骰子与结算按钮', () => {
    const finishedHtml = renderBoard({
      run: makeRun({ status: 'FINISHED', phase: 'IDLE', pending: null, finishedAt: 1700000500 }),
    });
    expect(finishedHtml).toContain('data-testid="maze-result"');
    expect(finishedHtml).toContain('data-testid="maze-reenter-btn"');
    expect(finishedHtml).toContain('data-status="FINISHED"');
    expect(finishedHtml).toContain('迷宫已通关/结算');
    expect(finishedHtml).not.toContain('data-testid="maze-dice-btn"');
    expect(finishedHtml).not.toContain('data-testid="maze-settle-btn"');
    expect(finishedHtml).not.toContain('生命耗尽');
    expect(finishedHtml).not.toContain('回合用尽');

    const deadHtml = renderBoard({ run: makeRun({ status: 'HP_0', player: { ...makeRun().player, hp: 0 } }) });
    expect(deadHtml).toContain('data-status="HP_0"');
    expect(deadHtml).toContain('生命耗尽，探索中止');
    expect(deadHtml).toContain('data-testid="maze-reenter-btn"');
    expect(deadHtml).not.toContain('迷宫已通关/结算');
    expect(deadHtml).not.toContain('回合用尽');
    expect(deadHtml).not.toContain('data-testid="maze-dice-btn"');
    expect(deadHtml).not.toContain('data-testid="maze-settle-btn"');
    // 体力为全局资源：终态仍可购买体力（不依赖 ACTIVE）
    expect(openTag(deadHtml, 'maze-buy-stamina-btn')).not.toContain('disabled=""');

    const abandonedHtml = renderBoard({
      run: makeRun({ status: 'ABANDONED', phase: 'IDLE', pending: null, finishedAt: 1700000600 }),
    });
    expect(abandonedHtml).toContain('data-status="ABANDONED"');
    expect(abandonedHtml).toContain('已退出迷宫（未通关）');
    expect(abandonedHtml).toContain('主动退出不会解锁下一座迷宫');
    expect(abandonedHtml).not.toContain('迷宫已通关/结算');
    expect(abandonedHtml).not.toContain('生命耗尽');
    expect(abandonedHtml).not.toContain('回合用尽');
    expect(abandonedHtml).toContain('data-testid="maze-reenter-btn"');
    expect(abandonedHtml).not.toContain('data-testid="maze-dice-btn"');
    expect(abandonedHtml).not.toContain('data-testid="maze-settle-btn"');
    expect(openTag(finishedHtml, 'maze-buy-stamina-btn')).not.toContain('disabled=""');
    expect(openTag(abandonedHtml, 'maze-buy-stamina-btn')).not.toContain('disabled=""');

    const outOfTurnsHtml = renderBoard({
      run: makeRun({ status: 'TURN_0', turnLimit: 5, turnRemaining: 0, player: { ...makeRun().player, turn: 5 } }),
    });
    expect(outOfTurnsHtml).toContain('data-status="TURN_0"');
    expect(outOfTurnsHtml).toContain('回合用尽，探索中止');
    expect(outOfTurnsHtml).toContain('本局 5 回合已用尽');
    expect(outOfTurnsHtml).not.toContain('生命耗尽');
    expect(outOfTurnsHtml).not.toContain('迷宫已通关/结算');
    expect(outOfTurnsHtml).not.toContain('data-testid="maze-dice-btn"');
    expect(outOfTurnsHtml).not.toContain('data-testid="maze-settle-btn"');
  });

  it('图鉴列表对 FINISHED / ABANDONED / HP_0 / TURN_0 展示各自独立的状态标签', () => {
    const statusList: TrialMazeListResponse = {
      ...list,
      mazes: [
        mazeItem(1, { name: '已通关迷宫', status: 'FINISHED' }),
        mazeItem(2, { name: '阵亡迷宫', status: 'HP_0' }),
        mazeItem(3, { name: '超时迷宫', status: 'TURN_0' }),
        mazeItem(4, { name: '已放弃迷宫', status: 'ABANDONED' }),
        mazeItem(5, { name: '未解锁迷宫', unlocked: false, status: 'LOCKED' }),
      ],
    };
    const html = renderBoard({ list: statusList, run: null });
    const statusText = (trialId: number): string => {
      const match = new RegExp(`data-testid="maze-list-status-${trialId}"[^>]*>([^<]*)<`).exec(html);
      return match?.[1] ?? '';
    };
    expect(statusText(1)).toBe('已通关');
    expect(statusText(2)).toBe('生命耗尽');
    expect(statusText(3)).toBe('回合用尽');
    expect(statusText(4)).toBe('已放弃');
    expect(statusText(5)).toBe('未解锁');
    expect(new Set([statusText(1), statusText(2), statusText(3), statusText(4)]).size).toBe(4);
  });

  it('购买体力按钮：无 run 或体力已满/次数用尽时禁用，任何终态下仍可用', () => {
    const noRunHtml = renderBoard({ run: null });
    expect(openTag(noRunHtml, 'maze-buy-stamina-btn')).toContain('disabled=""');

    const fullStamina: TrialMazeListResponse = {
      ...list,
      stamina: { ...list.stamina, stamina: 5 },
    };
    expect(
      openTag(renderBoard({ run: makeRun({ stamina: fullStamina.stamina }), list: fullStamina }), 'maze-buy-stamina-btn'),
    ).toContain('disabled=""');

    const noBuyTimes: TrialMazeListResponse = {
      ...list,
      stamina: { ...list.stamina, buyTimes: 20 },
    };
    expect(
      openTag(renderBoard({ run: makeRun({ stamina: noBuyTimes.stamina }), list: noBuyTimes }), 'maze-buy-stamina-btn'),
    ).toContain('disabled=""');

    for (const status of ['FINISHED', 'ABANDONED', 'HP_0', 'TURN_0'] as const) {
      const html = renderBoard({ run: makeRun({ status }) });
      expect(openTag(html, 'maze-buy-stamina-btn'), status).not.toContain('disabled=""');
      expect(openTag(html, 'maze-buy-remote-btn'), status).toContain('disabled=""');
    }
  });

  it('买后立即移动：0 体力展示 11/12 按钮与阶梯价，动作 10 不入包且受衰神 1~3 限制', () => {
    const emptyStamina = {
      ...list.stamina,
      stamina: 0,
      buyTimes: 2,
      buyGold: 5,
      nextBuyGold: 5,
    };
    const emptyList: TrialMazeListResponse = { ...list, stamina: emptyStamina };
    const basePlayer = { ...makeRun().player, remoteDice: 0, godId: 6, godTurns: 3 };
    const unluckyZero = renderBoard({
      list: emptyList,
      run: makeRun({ stamina: emptyStamina, player: basePlayer }),
      remoteValue: 4,
    });
    expect(unluckyZero).toContain('买体力并随机掷骰（5 元宝）');
    expect(unluckyZero).toContain('买体力并遥控 4 点（5 元宝）');
    expect(openTag(unluckyZero, 'maze-buy-stamina-move-btn')).not.toContain('disabled=""');
    expect(openTag(unluckyZero, 'maze-buy-stamina-remote-btn')).toContain('disabled=""');
    expect(openTag(unluckyZero, 'maze-remote-value-4')).toContain('disabled=""');
    expect(openTag(unluckyZero, 'maze-remote-value-3')).not.toContain('disabled=""');

    const readyStamina = { ...list.stamina, stamina: 2, nextBuyGold: 5 };
    const readyList: TrialMazeListResponse = {
      ...list,
      stamina: readyStamina,
      prices: { ...list.prices, remoteDiceGold: 7 },
    };
    const normalPlayer = { ...makeRun().player, remoteDice: 0, godId: 0, godTurns: 0 };
    const normal = renderBoard({
      list: readyList,
      run: makeRun({ stamina: readyStamina, player: normalPlayer }),
      remoteValue: 4,
    });
    expect(openTag(normal, 'maze-buy-remote-btn')).not.toContain('disabled=""');
    expect(normal).toContain('购买并使用遥控骰子（7 元宝）');
    expect(openTag(normal, 'maze-remote-value-4')).not.toContain('disabled=""');

    const unluckyReady = renderBoard({
      list: readyList,
      run: makeRun({
        stamina: readyStamina,
        player: { ...normalPlayer, godId: 6, godTurns: 3 },
      }),
      remoteValue: 4,
    });
    expect(openTag(unluckyReady, 'maze-buy-remote-btn')).toContain('disabled=""');
    expect(openTag(unluckyReady, 'maze-remote-value-4')).toContain('disabled=""');
  });

  it('回合上限展示：有限回合显示 当前/上限 与剩余，不限回合显示 不限回合', () => {
    const limited = renderBoard({
      run: makeRun({
        turnLimit: 5,
        turnRemaining: 3,
        player: { ...makeRun().player, turn: 2 },
      }),
    });
    expect(limited).toContain('data-testid="maze-turn-info"');
    expect(limited).toContain('回合 2 / 5（剩余 3）');
    expect(limited).not.toContain('不限回合');

    const unlimited = renderBoard({ run: makeRun() });
    expect(unlimited).toContain('data-testid="maze-turn-info"');
    expect(unlimited).toContain('回合 2 · 不限回合');
  });

  it('负坐标/偏移坐标按归一化偏移渲染，不把原始 x 直接当网格列索引', () => {
    const base = makeRun();
    const shifted = makeRun({
      board: {
        width: 4,
        height: 3,
        cells: [
          { id: 1, x: -2, y: -1, connect: 3, type: 1, resourceId: null, param0: null },
          { id: 2, x: 1, y: -1, connect: 3, type: 2, resourceId: null, param0: null },
          { id: 3, x: -1, y: 1, connect: 15, type: 3, resourceId: 701, param0: 6 },
          { id: 4, x: 1, y: 1, connect: 12, type: 9, resourceId: 1001, param0: null },
        ],
      },
      player: { ...base.player, x: -1, y: 1, cellId: 3 },
    });
    const html = renderBoard({ run: shifted });
    const minTile = openTag(html, 'maze-tile--2--1');
    expect(minTile).toContain('grid-column:1');
    expect(minTile).toContain('grid-row:1');
    const topRight = openTag(html, 'maze-tile-1--1');
    expect(topRight).toContain('grid-column:4');
    expect(topRight).toContain('grid-row:1');
    const middle = openTag(html, 'maze-tile--1-1');
    expect(middle).toContain('grid-column:2');
    expect(middle).toContain('grid-row:3');
    // 网格模板列数仍按 board.width 渲染
    expect(html).toContain('repeat(4, minmax(38px, 1fr))');
    // 玩家标记落在偏移后的 (2,3) 格内
    const playerAt = html.indexOf('data-testid="maze-tile-player"');
    expect(playerAt).toBeGreaterThan(html.indexOf('data-testid="maze-tile--1-1"'));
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
    // 本地列表状态必须保留服务端终态（FINISHED / HP_0 / TURN_0），不能一律折叠成 FINISHED
    expect(panelSource).toContain('status: toListStatus(res.run.status)');
    expect(panelSource).not.toContain("res.run.status === 'ACTIVE' ? 'IN_PROGRESS' : 'FINISHED'");
    // ABANDONED 独立文案/徽标，购买体力不再依赖 ACTIVE
    expect(panelSource).toContain("ABANDONED: '已放弃'");
    expect(panelSource).toContain('已退出迷宫（未通关）');
    const buyStaminaStart = panelSource.indexOf('data-testid="maze-buy-stamina-btn"');
    const buyStaminaBlock = panelSource.slice(buyStaminaStart, panelSource.indexOf('onClick={onBuyStamina}', buyStaminaStart));
    expect(buyStaminaBlock).toContain('!currentRun');
    expect(buyStaminaBlock).not.toContain('!isActive');

    const schemaSource = fs.readFileSync(
      path.resolve(__dirname, '../../../../packages/shared/src/schemas/wave6b-maze.schema.ts'),
      'utf8',
    );
    expect(schemaSource).not.toMatch(/\beval\s*\(/);
    expect(schemaSource).not.toMatch(/\bnew\s+Function\s*\(/);
    expect(schemaSource).toContain('evaluateMazeExpression');
  });

  it('购买意图幂等键：同一 (trialId, action) 的失败重试复用同一 key，完成后下一次购买生成新 key', () => {
    expect(isMazePurchaseAction(TRIAL_MAZE_ACTION.BUY_STAMINA)).toBe(true);
    expect(isMazePurchaseAction(TRIAL_MAZE_ACTION.BUY_REMOTE_DICE)).toBe(true);
    expect(isMazePurchaseAction(TRIAL_MAZE_ACTION.BUY_STAMINA_MOVE)).toBe(true);
    expect(isMazePurchaseAction(TRIAL_MAZE_ACTION.BUY_STAMINA_REMOTE_DICE)).toBe(true);
    expect(isMazePurchaseAction(TRIAL_MAZE_ACTION.DICE)).toBe(false);
    expect(isMazePurchaseAction(TRIAL_MAZE_ACTION.SETTLE)).toBe(false);

    let sequence = 0;
    const tracker = createMazePurchaseIntentTracker((trialId, action) => `k-${trialId}-${action}-${(sequence += 1)}`);
    const first = tracker.keyFor(1, TRIAL_MAZE_ACTION.BUY_REMOTE_DICE);
    // 模拟网络/HTTP 失败：未调用 complete()，重试复用同一个 key
    expect(tracker.keyFor(1, TRIAL_MAZE_ACTION.BUY_REMOTE_DICE)).toBe(first);
    // 不同动作 / 不同迷宫不复用同一 key（服务端会对跨用途/跨迷宫复用返回 CONFLICT）
    const otherAction = tracker.keyFor(1, TRIAL_MAZE_ACTION.BUY_STAMINA);
    expect(otherAction).not.toBe(first);
    const otherTrial = tracker.keyFor(16, TRIAL_MAZE_ACTION.BUY_STAMINA);
    expect(otherTrial).not.toBe(otherAction);
    // 上一次购买已得到明确响应（complete）→ 下一次同动作购买是新意图，必须换新 key
    tracker.complete();
    expect(tracker.keyFor(16, TRIAL_MAZE_ACTION.BUY_STAMINA)).not.toBe(otherTrial);
    // 一次购买成功后再次购买（即使动作/迷宫相同）也换新 key
    const second = tracker.keyFor(16, TRIAL_MAZE_ACTION.BUY_STAMINA);
    tracker.complete();
    expect(tracker.keyFor(16, TRIAL_MAZE_ACTION.BUY_STAMINA)).not.toBe(second);
  });

  it('购买请求随请求体发送 idempotencyKey；真实生成的 key 满足 1..128 字符且每次新意图唯一', () => {
    const keyA = createMazePurchaseIntentKey(1, TRIAL_MAZE_ACTION.BUY_STAMINA);
    const keyB = createMazePurchaseIntentKey(1, TRIAL_MAZE_ACTION.BUY_STAMINA);
    expect(keyA.length).toBeGreaterThan(0);
    expect(keyA.length).toBeLessThanOrEqual(128);
    expect(keyA).toContain(`:1:${TRIAL_MAZE_ACTION.BUY_STAMINA}:`);
    expect(keyB).not.toBe(keyA);

    const panelSource = fs.readFileSync(path.resolve(__dirname, '../ui/panels/p7/TrialMazePanel.tsx'), 'utf8');
    expect(panelSource).toContain('idempotencyKey: tracker.keyFor(trialId, request.action)');
    expect(panelSource).toContain('const isPurchase = isMazePurchaseAction(request.action);');
    expect(panelSource).toContain('if (isPurchase) tracker?.complete();');
    expect(panelSource).toContain('trialMazeApi.action(trialId, payload)');
    // 幂等键只能出现在购买类动作上；非购买动作不携带（服务端会把购买 key 用于其他动作判为 CONFLICT）
    expect(panelSource).toContain('isPurchase && tracker ? { ...request, idempotencyKey: tracker.keyFor(trialId, request.action) } : request');

    const apiSource = fs.readFileSync(path.resolve(__dirname, '../net/trial-maze-api.ts'), 'utf8');
    expect(apiSource).toContain('TrialMazeActionRequestSchema.parse(request)');
  });
});
