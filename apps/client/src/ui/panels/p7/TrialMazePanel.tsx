import { useCallback, useEffect, useRef, useState } from 'react';
import { Clock, Dices, Gift, Heart, Lock, RefreshCw, Sparkles, Swords } from 'lucide-react';
import {
  TRIAL_MAZE_ACTION,
  TRIAL_MAZE_BLOCK_LABELS,
  TRIAL_MAZE_DIRECTIONS,
  TRIAL_MAZE_RESULT,
  type BattleReport,
  type TrialMazeActionRequest,
  type TrialMazeBoardCell,
  type TrialMazeListResponse,
  type TrialMazeRunView,
} from '@js/shared';
import { trialMazeApi } from '../../../net/trial-maze-api';
import { formatRewards } from '../../../lib/format';
import { buildSpectateTemplateMap } from '../../../scenes/battle/spectate';
import { usePlayerStore } from '../../../stores/player-store';
import { useSpectateStore } from '../../../stores/spectate-store';
import { useUiStore } from '../../../stores/ui-store';
import { SealButton } from '../../kit';
import { FOCUS_RING } from '../../lib/styles';

const TILE_ICON: Record<number, string> = {
  1: '🚪',
  2: '🏁',
  3: '👹',
  4: '❤️',
  5: '💰',
  6: '⛏️',
  7: '🪙',
  8: '🎲',
  9: '🎁',
  10: '🔄',
  11: '🔩',
};

const DIR_LABELS: Record<number, string> = { 0: '左', 1: '右', 2: '上', 3: '下' };
const GOD_NAMES: Record<number, string> = { 2: '财神', 3: '福神', 4: '战神', 5: '穷神', 6: '衰神' };
const TYPE_ORDER = [1, 2, 4, 3];
const TYPE_FALLBACK: Record<number, string> = { 1: '寻游迷宫', 2: '隐藏迷宫', 4: '资源迷宫', 3: '限时活动' };
const LIST_STATUS_LABEL: Record<string, string> = {
  WINDOW_CLOSED: '未开启',
  LOCKED: '未解锁',
  IN_PROGRESS: '探索中',
  FINISHED: '已通关',
  ABANDONED: '已放弃',
  HP_0: '生命耗尽',
  TURN_0: '回合用尽',
};

function listStatusLabel(item: TrialMazeListResponse['mazes'][number]): string {
  return LIST_STATUS_LABEL[item.status] ?? `Lv.${item.level}`;
}

type ListItemStatus = TrialMazeListResponse['mazes'][number]['status'];

/** 本地列表状态与服务端 `GET /maze/list` 保持一致：ACTIVE→IN_PROGRESS，其余终态原样映射。 */
function toListStatus(status: TrialMazeRunView['status']): ListItemStatus {
  return status === 'ACTIVE' ? 'IN_PROGRESS' : status;
}

const RESULT_COPY: Record<Exclude<TrialMazeRunView['status'], 'ACTIVE'>, { title: string; desc: (run: TrialMazeRunView) => string }> = {
  FINISHED: {
    title: '迷宫已通关/结算',
    desc: (run) => `共经历 ${run.player.turn} 回合，奖励已由服务端发放。`,
  },
  HP_0: {
    title: '生命耗尽，探索中止',
    desc: () => '生命值归零，本局结束；可再次进入重新生成一轮棋盘。',
  },
  ABANDONED: {
    title: '已退出迷宫（未通关）',
    desc: () => '主动退出不会解锁下一座迷宫；可再次进入重新挑战。',
  },
  TURN_0: {
    title: '回合用尽，探索中止',
    desc: (run) => `本局 ${run.turnLimit} 回合已用尽且未抵达出口；可再次进入重新生成一轮棋盘。`,
  },
};

const CHIP_BTN = `inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-[rgba(236,217,173,0.32)] px-2.5 text-[11px] text-[#e8c982] disabled:opacity-45 ${FOCUS_RING}`;
const GOLD_BTN = `inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg border border-[#e8c982]/55 bg-[#e8c982]/12 px-3 text-[12px] font-semibold text-[#e8c982] disabled:opacity-45 ${FOCUS_RING}`;

/** 购买类动作：服务端会扣元宝并写 player_consume_ledger 幂等流水。 */
const MAZE_PURCHASE_ACTIONS: ReadonlySet<number> = new Set([
  TRIAL_MAZE_ACTION.BUY_STAMINA,
  TRIAL_MAZE_ACTION.BUY_REMOTE_DICE,
  TRIAL_MAZE_ACTION.BUY_STAMINA_MOVE,
  TRIAL_MAZE_ACTION.BUY_STAMINA_REMOTE_DICE,
  TRIAL_MAZE_ACTION.SUMMON_GOD,
  TRIAL_MAZE_ACTION.BANISH_GOD,
  TRIAL_MAZE_ACTION.SELECT_EXCHANGE,
]);

export function isMazePurchaseAction(action: number): boolean {
  return MAZE_PURCHASE_ACTIONS.has(action);
}

let mazePurchaseKeySequence = 0;

/** 生成一次购买意图的幂等键（1..128 字符，全局唯一）。 */
export function createMazePurchaseIntentKey(trialId: number, action: number): string {
  mazePurchaseKeySequence += 1;
  const randomPart =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}-${mazePurchaseKeySequence}`;
  return `maze:${trialId}:${action}:${randomPart}`;
}

export interface MazePurchaseIntentTracker {
  /**
   * 同一 (trialId, action) 的失败重试复用同一 key；切换迷宫/动作或上次已拿到服务端响应后生成新 key。
   * 服务端对「同 key 不同用途/不同迷宫」会返回 CONFLICT，因此复用前必须同时匹配 trialId 与 action。
   */
  keyFor(trialId: number, action: number): string;
  /** 服务端已返回明确响应（含业务失败）：结束本次意图；HTTP/网络异常时不要调用，以便重试复用同一 key。 */
  complete(): void;
}

export function createMazePurchaseIntentTracker(
  createKey: (trialId: number, action: number) => string = createMazePurchaseIntentKey,
): MazePurchaseIntentTracker {
  let pending: { trialId: number; action: number; key: string } | null = null;
  return {
    keyFor(trialId, action) {
      if (pending && pending.trialId === trialId && pending.action === action) return pending.key;
      pending = { trialId, action, key: createKey(trialId, action) };
      return pending.key;
    },
    complete() {
      pending = null;
    },
  };
}

function tileClass(cell: TrialMazeBoardCell): string {
  switch (cell.type) {
    case 1:
      return 'border-[rgba(94,196,182,0.36)] bg-[rgba(20,44,46,0.4)]';
    case 2:
      return 'border-[#e8c982]/60 bg-[#e8c982]/14';
    case 3:
      return 'border-[rgba(224,90,71,0.45)] bg-[rgba(60,24,20,0.4)]';
    case 4:
      return 'border-[rgba(94,196,182,0.32)] bg-[rgba(20,44,46,0.28)]';
    case 10:
      return 'border-[rgba(160,130,220,0.45)] bg-[rgba(40,28,66,0.4)]';
    default:
      return 'border-[rgba(236,217,173,0.24)] bg-ink-950/40';
  }
}

export interface TrialMazeBoardProps {
  list: TrialMazeListResponse;
  activeTrialId: number | null;
  run: TrialMazeRunView | null;
  remoteValue: number;
  busyKey: string | null;
  onSelectTrial: (trialId: number) => void;
  onEnter: () => void;
  onDice: () => void;
  onRemoteValueChange: (value: number) => void;
  onRemoteDice: () => void;
  onSelectDir: (dir: number) => void;
  onFight: () => void;
  onChance: () => void;
  onSelectExchange: (offerId?: number) => void;
  onSettle: () => void;
  onSummonGod: () => void;
  onBanishGod: () => void;
  onBuyStamina: () => void;
  onBuyRemoteDice: () => void;
  onBuyStaminaMove?: () => void;
  onBuyStaminaRemoteDice?: () => void;
}

/** 纯展示棋盘（SSR 可测）：数值全部来自服务端状态投影，不在此计算任何发奖/移动。 */
export function TrialMazeBoard({
  list,
  activeTrialId,
  run,
  remoteValue,
  busyKey,
  onSelectTrial,
  onEnter,
  onDice,
  onRemoteValueChange,
  onRemoteDice,
  onSelectDir,
  onFight,
  onChance,
  onSelectExchange,
  onSettle,
  onSummonGod,
  onBanishGod,
  onBuyStamina,
  onBuyRemoteDice,
  onBuyStaminaMove = () => {},
  onBuyStaminaRemoteDice = () => {},
}: TrialMazeBoardProps) {
  const activeItem = list.mazes.find((item) => item.trialId === activeTrialId) ?? null;
  const currentRun = run && run.trialId === activeTrialId ? run : null;
  const stamina = currentRun?.stamina ?? list.stamina;
  const busy = busyKey !== null;
  const pending = currentRun?.pending ?? null;
  const isActive = currentRun?.status === 'ACTIVE';
  const dirTargets = new Set<number>();
  if (currentRun && pending?.kind === 'dir') {
    const from = currentRun.board.cells.find((cell) => cell.id === pending.fromCellId);
    if (from) {
      TRIAL_MAZE_DIRECTIONS.forEach((offset, dir) => {
        if ((pending.selectDirs & (1 << dir)) === 0) return;
        const target = currentRun.board.cells.find((cell) => cell.x === from.x + offset.dx && cell.y === from.y + offset.dy);
        if (target) dirTargets.add(target.id);
      });
    }
  }
  const cells = currentRun ? [...currentRun.board.cells].sort((a, b) => a.y - b.y || a.x - b.x) : [];
  // 服务端下发坐标已归一化到 0 起，这里再按实际最小坐标做一次偏移，避免任何负坐标/稀疏坐标直接当网格索引。
  const minCellX = cells.length > 0 ? Math.min(...cells.map((cell) => cell.x)) : 0;
  const minCellY = cells.length > 0 ? Math.min(...cells.map((cell) => cell.y)) : 0;
  const gridStyle = currentRun
    ? {
        display: 'grid',
        gridTemplateColumns: `repeat(${currentRun.board.width}, minmax(38px, 1fr))`,
        gap: '4px',
        minWidth: `${currentRun.board.width * 46}px`,
      }
    : undefined;

  return (
    <div
      data-testid="trial-maze-panel"
      className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden p-3 text-[#d5dceb] md:flex-row"
    >
      <aside className="flex w-full shrink-0 flex-col gap-2 overflow-y-auto rounded-xl border border-[rgba(236,217,173,0.2)] bg-ink-950/32 p-2.5 md:w-64">
        <div className="flex items-center justify-between">
          <span className="text-[13px] font-semibold text-[#e8c982]">迷宫图鉴</span>
          <span data-testid="maze-stamina" className="text-[11px] tabular text-[#d5dceb]/80">
            体力 {stamina.stamina}/{stamina.limit}
          </span>
        </div>
        <div className="flex items-center gap-1 text-[10px] text-[#d5dceb]/60">
          <Clock size={11} aria-hidden="true" />
          <span>
            每 {Math.round(stamina.refreshSec / 60)} 分钟恢复 1 点 · 购买 {stamina.buyTimes}/{stamina.buyLimit}
          </span>
        </div>
        {TYPE_ORDER.map((type) => {
          const items = list.mazes.filter((item) => item.type === type);
          if (items.length === 0) return null;
          const label = items[0]?.typeLabel || TYPE_FALLBACK[type] || '迷宫';
          return (
            <div key={type} className="space-y-1">
              <div className="pt-1 text-[11px] font-semibold text-[#e8c982]/85">{label}</div>
              {items.map((item) => {
                const locked = !item.unlocked || !item.windowOpen;
                const selected = item.trialId === activeTrialId;
                return (
                  <button
                    key={item.trialId}
                    type="button"
                    data-testid={`maze-list-item-${item.trialId}`}
                    disabled={locked || busy}
                    title={item.unlockHint}
                    onClick={() => onSelectTrial(item.trialId)}
                    className={`flex min-h-[34px] w-full items-center justify-between gap-2 rounded-lg border px-2 text-left text-[11px] transition-colors disabled:opacity-50 ${FOCUS_RING} ${
                      selected
                        ? 'border-[#e8c982]/65 bg-[#e8c982]/12 text-[#f8f5ec]'
                        : 'border-[rgba(236,217,173,0.16)] text-[#d5dceb]/85 hover:border-[rgba(236,217,173,0.34)]'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-1">
                      {locked ? <Lock size={11} aria-hidden="true" className="shrink-0" /> : null}
                      <span className="truncate">{item.name}</span>
                    </span>
                    <span
                      data-testid={`maze-list-status-${item.trialId}`}
                      className="shrink-0 text-[10px] tabular text-[#d5dceb]/55"
                    >
                      {listStatusLabel(item)}
                    </span>
                  </button>
                );
              })}
            </div>
          );
        })}
      </aside>

      <section className="flex min-h-0 min-w-0 flex-1 flex-col gap-2.5 overflow-y-auto">
        {activeItem === null ? (
          <div className="flex flex-1 items-center justify-center text-[13px] text-[#d5dceb]/75">请选择一座迷宫</div>
        ) : (
          <>
            <header className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-[rgba(236,217,173,0.2)] bg-ink-950/32 px-3 py-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-[14px] font-semibold text-[#f8f5ec]">{activeItem.name}</span>
                  <span className="rounded-full border border-[rgba(236,217,173,0.24)] px-1.5 text-[10px] text-[#e8c982]">
                    {activeItem.typeLabel || TYPE_FALLBACK[activeItem.type] || '迷宫'}
                  </span>
                </div>
                <div className="text-[11px] text-[#d5dceb]/70">
                  <span>
                    推荐等级 Lv.{activeItem.level} · 进入等级 Lv.{activeItem.enterLevel}
                  </span>
                  {currentRun ? (
                    <>
                      {' · '}
                      <span data-testid="maze-turn-info" className="tabular text-[#e8c982]">
                        {currentRun.turnLimit > 0
                          ? `回合 ${currentRun.player.turn} / ${currentRun.turnLimit}（剩余 ${currentRun.turnRemaining ?? 0}）`
                          : `回合 ${currentRun.player.turn} · 不限回合`}
                      </span>
                      {` · 种子 ${currentRun.seed}`}
                    </>
                  ) : null}
                </div>
              </div>
              <div className="ml-auto flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1 rounded-lg bg-[#e8c982]/10 px-2 py-1 text-[11px]">
                  体力 <span className="tabular text-[#e8c982]">{stamina.stamina}/{stamina.limit}</span>
                </span>
                {/* 迷宫体力是全局资源：任何已有本局的终态（含 ABANDONED / HP_0 / TURN_0 / FINISHED）下仍可购买。 */}
                <button
                  type="button"
                  data-testid="maze-buy-stamina-btn"
                  disabled={
                    busy ||
                    !currentRun ||
                    stamina.stamina >= stamina.limit ||
                    stamina.buyTimes >= stamina.buyLimit
                  }
                  onClick={onBuyStamina}
                  className={CHIP_BTN}
                >
                  购买体力（{stamina.nextBuyGold} 元宝）
                </button>
                <button
                  type="button"
                  data-testid="maze-buy-remote-btn"
                  disabled={
                    busy ||
                    !isActive ||
                    stamina.stamina <= 0 ||
                    currentRun.player.remoteDice > 0 ||
                    pending !== null ||
                    (currentRun.turnLimit > 0 && (currentRun.turnRemaining ?? 0) <= 0) ||
                    (currentRun.player.godId === 6 && remoteValue > 3)
                  }
                  onClick={onBuyRemoteDice}
                  className={CHIP_BTN}
                >
                  购买并使用遥控骰子（{list.prices.remoteDiceGold} 元宝）
                </button>
                {currentRun && currentRun.status === 'ACTIVE' ? (
                  <button
                    type="button"
                    data-testid="maze-settle-btn"
                    disabled={busy}
                    onClick={onSettle}
                    className={CHIP_BTN}
                  >
                  退出并放弃本局
                  </button>
                ) : null}
              </div>
            </header>

            {currentRun === null ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-3 rounded-xl border border-[rgba(236,217,173,0.2)] bg-ink-950/28 p-6 text-center">
                <p className="text-[13px] text-[#f8f5ec]">{activeItem.name}</p>
                <p className="max-w-md text-[12px] text-[#d5dceb]/70">
                  {activeItem.unlocked && activeItem.windowOpen
                    ? `消耗迷宫体力探索棋盘：掷骰前进、触发奇遇与怪物战斗，抵达出口即可通关（等级 ${activeItem.level} 奖励更丰厚）。`
                    : activeItem.unlockHint}
                </p>
                <SealButton
                  variant="primary"
                  data-testid="maze-enter-btn"
                  disabled={busy || !activeItem.unlocked || !activeItem.windowOpen}
                  onClick={onEnter}
                  className="px-5"
                >
                  <Sparkles size={14} aria-hidden="true" />
                  {busyKey === `enter:${activeItem.trialId}` ? '进入中…' : '进入迷宫'}
                </SealButton>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl border border-[rgba(236,217,173,0.2)] bg-ink-950/32 px-3 py-2 text-[12px]">
                  <span data-testid="maze-hp" className="inline-flex items-center gap-1">
                    <Heart size={13} aria-hidden="true" className="text-[#e05a47]" />
                    生命{' '}
                    <span className="tabular text-[#f8f5ec]">
                      {currentRun.player.hp}/{currentRun.player.maxHp}
                    </span>
                  </span>
                  <span data-testid="maze-remote-dice-count" className="tabular">
                    遥控骰子 ×{currentRun.player.remoteDice}
                  </span>
                  <span data-testid="maze-god-status" className="text-[#e8c982]">
                    {currentRun.player.godId > 0
                      ? `${GOD_NAMES[currentRun.player.godId] ?? `神仙#${currentRun.player.godId}`}附体（剩余 ${currentRun.player.godTurns} 次有效移动）`
                      : '尚未召唤神仙'}
                  </span>
                  <div className="ml-auto flex items-center gap-1.5">
                    <button
                      type="button"
                      data-testid="maze-summon-god-btn"
                      disabled={busy || !isActive || currentRun.player.godId > 0}
                      onClick={onSummonGod}
                      className={CHIP_BTN}
                    >
                      请神（{list.prices.summonGodGold} 元宝）
                    </button>
                    <button
                      type="button"
                      data-testid="maze-banish-god-btn"
                      disabled={busy || !isActive || currentRun.player.godId === 0}
                      onClick={onBanishGod}
                      className={CHIP_BTN}
                    >
                      送神（{list.prices.banishGodGold} 元宝）
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto rounded-xl border border-[rgba(236,217,173,0.2)] bg-ink-950/32 p-3">
                  <div data-testid="maze-grid" style={gridStyle} role="grid" aria-label={`${activeItem.name} 棋盘`}>
                    {cells.map((cell) => {
                      const isPlayer = cell.id === currentRun.player.cellId;
                      const isDirTarget = dirTargets.has(cell.id);
                      return (
                        <div
                          key={cell.id}
                          role="gridcell"
                          data-testid={`maze-tile-${cell.x}-${cell.y}`}
                          data-block-type={cell.type}
                          title={`${TRIAL_MAZE_BLOCK_LABELS[cell.type] ?? '未知格'} (${cell.x},${cell.y})`}
                          style={{ gridColumn: cell.x - minCellX + 1, gridRow: cell.y - minCellY + 1 }}
                          className={`relative flex min-h-[46px] flex-col items-center justify-center rounded-lg border text-[10px] leading-tight ${tileClass(
                            cell,
                          )} ${isDirTarget ? 'ring-2 ring-[#5ec4b6]/80' : ''}`}
                        >
                          <span aria-hidden="true" className="text-[15px]">
                            {TILE_ICON[cell.type] ?? '·'}
                          </span>
                          <span className="text-[#d5dceb]/80">{TRIAL_MAZE_BLOCK_LABELS[cell.type] ?? '迷宫'}</span>
                          {isPlayer ? (
                            <span
                              data-testid="maze-tile-player"
                              className="absolute -top-1.5 -right-1.5 inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#e8c982] px-1 text-[10px] font-bold text-[#1a1408] shadow"
                            >
                              我
                            </span>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {currentRun.status !== 'ACTIVE' ? (
                  <div
                    data-testid="maze-result"
                    data-status={currentRun.status}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#e8c982]/45 bg-[#e8c982]/10 px-3 py-2.5"
                  >
                    <div>
                      <div data-testid="maze-result-title" className="text-[13px] font-semibold text-[#f8f5ec]">
                        {RESULT_COPY[currentRun.status].title}
                      </div>
                      <div className="text-[11px] text-[#d5dceb]/70">
                        {RESULT_COPY[currentRun.status].desc(currentRun)}
                      </div>
                    </div>
                    <SealButton variant="primary" data-testid="maze-reenter-btn" disabled={busy} onClick={onEnter} className="px-4">
                      <RefreshCw size={14} aria-hidden="true" />
                      再次进入
                    </SealButton>
                  </div>
                ) : null}

                {isActive && pending === null ? (
                  <div
                    data-testid="maze-dice-panel"
                    className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-[rgba(236,217,173,0.2)] bg-ink-950/32 px-3 py-2.5"
                  >
                    <button
                      type="button"
                      data-testid="maze-dice-btn"
                      disabled={
                        busy ||
                        stamina.stamina <= 0 ||
                        (currentRun.turnLimit > 0 && (currentRun.turnRemaining ?? 0) <= 0)
                      }
                      onClick={onDice}
                      className={GOLD_BTN}
                    >
                      <Dices size={15} aria-hidden="true" />
                      掷骰子（消耗 1 体力）
                    </button>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] text-[#d5dceb]/75">遥控点数</span>
                      <div
                        role="group"
                        aria-label="遥控点数"
                        data-testid="maze-remote-select"
                        className="flex items-center gap-1"
                      >
                        {[1, 2, 3, 4, 5, 6].map((value) => {
                          const selected = remoteValue === value;
                          return (
                            <button
                              key={value}
                              type="button"
                              disabled={currentRun.player.godId === 6 && value > 3}
                              aria-pressed={selected}
                              data-testid={`maze-remote-value-${value}`}
                              onClick={() => onRemoteValueChange(value)}
                              className={`inline-flex h-8 w-8 items-center justify-center rounded-md border text-[12px] tabular transition-colors ${FOCUS_RING} ${
                                selected
                                  ? 'border-[#e8c982]/70 bg-[#e8c982]/16 text-[#e8c982]'
                                  : 'border-[rgba(236,217,173,0.24)] text-[#d5dceb] hover:text-[#f8f5ec]'
                              }`}
                            >
                              {value}
                            </button>
                          );
                        })}
                      </div>
                      <button
                        type="button"
                        data-testid="maze-remote-dice-btn"
                        disabled={
                          busy ||
                          stamina.stamina <= 0 ||
                          currentRun.player.remoteDice <= 0 ||
                          (currentRun.player.godId === 6 && remoteValue > 3)
                        }
                        onClick={onRemoteDice}
                        className={CHIP_BTN}
                      >
                        使用遥控骰子
                      </button>
                    </div>
                    {stamina.stamina <= 0 ? (
                      <>
                        <span className="text-[11px] text-[#e05a47]">体力不足，等待自然恢复或购买并立即移动</span>
                        <button
                          type="button"
                          data-testid="maze-buy-stamina-move-btn"
                          disabled={busy || stamina.buyTimes >= stamina.buyLimit}
                          onClick={onBuyStaminaMove}
                          className={CHIP_BTN}
                        >
                          买体力并随机掷骰（{stamina.nextBuyGold} 元宝）
                        </button>
                        <button
                          type="button"
                          data-testid="maze-buy-stamina-remote-btn"
                          disabled={
                            busy ||
                            stamina.buyTimes >= stamina.buyLimit ||
                            (currentRun.player.godId === 6 && remoteValue > 3)
                          }
                          onClick={onBuyStaminaRemoteDice}
                          className={CHIP_BTN}
                        >
                          买体力并遥控 {remoteValue} 点（{stamina.nextBuyGold} 元宝）
                        </button>
                      </>
                    ) : null}
                  </div>
                ) : null}

                {isActive && pending?.kind === 'dir' ? (
                  <div
                    data-testid="maze-dir-panel"
                    className="flex flex-wrap items-center gap-2 rounded-xl border border-[rgba(94,196,182,0.36)] bg-[rgba(20,44,46,0.3)] px-3 py-2.5"
                  >
                    <span className="text-[12px] text-[#f8f5ec]">
                      岔路选择前进方向（剩余 {pending.stepsLeft} 步）
                    </span>
                    {TRIAL_MAZE_DIRECTIONS.map((_, dir) =>
                      (pending.selectDirs & (1 << dir)) !== 0 ? (
                        <button
                          key={dir}
                          type="button"
                          data-testid={`maze-dir-btn-${dir}`}
                          disabled={busy}
                          onClick={() => onSelectDir(dir)}
                          className={GOLD_BTN}
                        >
                          {DIR_LABELS[dir]}（{dir}）
                        </button>
                      ) : null,
                    )}
                  </div>
                ) : null}

                {isActive && pending?.kind === 'battle' ? (
                  <div
                    data-testid="maze-battle-panel"
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[rgba(224,90,71,0.45)] bg-[rgba(60,24,20,0.34)] px-3 py-2.5"
                  >
                    <div className="flex items-center gap-2">
                      <Swords size={16} aria-hidden="true" className="text-[#f0a08f]" />
                      <div>
                        <div className="text-[13px] font-semibold text-[#f8f5ec]">
                          遭遇 {pending.monsterName}（Lv.{pending.monsterLevel}）
                        </div>
                        <div className="text-[11px] text-[#d5dceb]/70">击败可掠夺迷宫财宝，落败将损失 1 点生命</div>
                      </div>
                    </div>
                    <button
                      type="button"
                      data-testid="maze-fight-btn"
                      disabled={busy}
                      onClick={onFight}
                      className={`${GOLD_BTN} border-[rgba(224,90,71,0.55)] text-[#f0a08f]`}
                    >
                      <Swords size={14} aria-hidden="true" />
                      迎战
                    </button>
                  </div>
                ) : null}

                {isActive && pending?.kind === 'chance' ? (
                  <div
                    data-testid="maze-chance-panel"
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[rgba(236,217,173,0.32)] bg-ink-950/36 px-3 py-2.5"
                  >
                    <div className="flex items-center gap-2">
                      <Gift size={16} aria-hidden="true" className="text-[#e8c982]" />
                      <div>
                        <div className="text-[13px] font-semibold text-[#f8f5ec]">机会大转盘</div>
                        <div className="text-[11px] text-[#d5dceb]/70">抽取一次机会事件</div>
                      </div>
                    </div>
                    <button type="button" data-testid="maze-chance-btn" disabled={busy} onClick={onChance} className={GOLD_BTN}>
                      <Gift size={14} aria-hidden="true" />
                      转动转盘
                    </button>
                  </div>
                ) : null}

                {isActive && pending?.kind === 'exchange' ? (
                  <div
                    data-testid="maze-exchange-modal"
                    role="dialog"
                    aria-modal="true"
                    aria-label="奇遇兑换"
                    className="rounded-xl border border-[rgba(160,130,220,0.5)] bg-[#171226] p-3 shadow-xl"
                  >
                    <div className="mb-2 text-[13px] font-semibold text-[#f8f5ec]">奇遇兑换 · 任选一项</div>
                    <div className="grid gap-2 sm:grid-cols-3">
                      {pending.offers.map((offer) => (
                        <button
                          key={offer.offerId}
                          type="button"
                          data-testid={`maze-exchange-offer-${offer.offerId}`}
                          disabled={busy}
                          onClick={() => onSelectExchange(offer.offerId)}
                          className={`flex min-h-[76px] flex-col items-start justify-between gap-1.5 rounded-lg border border-[rgba(236,217,173,0.28)] bg-ink-950/40 p-2.5 text-left text-[11px] disabled:opacity-45 ${FOCUS_RING}`}
                        >
                          <span className="text-[#d5dceb]/80">
                            支付 <span className="text-[#e05a47]">{offer.cost.amount} × {offer.cost.label}</span>
                          </span>
                          <span className="text-[#d5dceb]/80">
                            获得{' '}
                            <span className="text-[#e8c982]">
                              {offer.gain.amount} × {offer.gain.label}
                            </span>
                          </span>
                        </button>
                      ))}
                    </div>
                    <div className="mt-2 flex justify-end">
                      <button
                        type="button"
                        data-testid="maze-exchange-skip-btn"
                        disabled={busy}
                        onClick={() => onSelectExchange()}
                        className={CHIP_BTN}
                      >
                        放弃兑换
                      </button>
                    </div>
                  </div>
                ) : null}
              </>
            )}
          </>
        )}
      </section>
    </div>
  );
}

export interface TrialMazePanelProps {
  initialTrialId?: number;
  onLaunchBattle?: (report: BattleReport) => void;
}

function rewardText(rewards: readonly { type: string; amount: number; currencyId?: string }[]): string {
  return rewards.length > 0 ? formatRewards(rewards as Parameters<typeof formatRewards>[0]) : '无奖励';
}

/**
 * Wave 6B · T6B-7 大富翁迷宫 / 限时试炼迷宫面板。
 * 2D 网格棋盘 + 骰子/遥控骰子 + 岔路选向 + 奇遇/兑换 + 真实战斗回放回调。
 */
export function TrialMazePanel({ initialTrialId, onLaunchBattle }: TrialMazePanelProps) {
  const applySnapshot = usePlayerStore((s) => s.applySnapshot);
  const pushToast = useUiStore((s) => s.pushToast);

  const [list, setList] = useState<TrialMazeListResponse | null>(null);
  const [activeTrialId, setActiveTrialId] = useState<number | null>(null);
  const [run, setRun] = useState<TrialMazeRunView | null>(null);
  const [remoteValue, setRemoteValue] = useState(6);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const busyRef = useRef(false);
  const purchaseTrackerRef = useRef<MazePurchaseIntentTracker | null>(null);
  if (purchaseTrackerRef.current === null) {
    purchaseTrackerRef.current = createMazePurchaseIntentTracker();
  }

  const launchBattle = useCallback(
    (report: BattleReport, title: string, stageName: string) => {
      if (onLaunchBattle) {
        onLaunchBattle(report);
        return;
      }
      const heroes = usePlayerStore.getState().snapshot?.heroes ?? [];
      useSpectateStore.getState().open({
        source: 'arena',
        title,
        chapterName: '迷宫探索',
        stageName,
        difficulty: 'ELITE',
        won: report.summary.winnerSide === 'PLAYER',
        rewards: [],
        opponentName: stageName,
        report,
        authoritativeReport: report,
        templateByUnitId: buildSpectateTemplateMap(report, heroes),
      });
    },
    [onLaunchBattle],
  );

  const runAction = useCallback(async (key: string, fn: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusyKey(key);
    try {
      await fn();
    } catch {
      // apiRequest 已统一提示错误
    } finally {
      busyRef.current = false;
      setBusyKey(null);
    }
  }, []);

  const enterTrial = useCallback(
    (trialId: number) => {
      void runAction(`enter:${trialId}`, async () => {
        const res = await trialMazeApi.enter(trialId);
        applySnapshot(res.playerState);
        setActiveTrialId(trialId);
        setRun(res.run);
        setList((prev) =>
          prev
            ? {
                ...prev,
                stamina: res.run.stamina,
                mazes: prev.mazes.map((item) =>
                  item.trialId === trialId
                    ? { ...item, status: toListStatus(res.run.status) }
                    : item,
                ),
              }
            : prev,
        );
      });
    },
    [applySnapshot, runAction],
  );

  const loadList = useCallback(
    async (autoEnterTrialId?: number) => {
      setLoading(true);
      setLoadError(false);
      try {
        const next = await trialMazeApi.getList();
        setList(next);
        const autoItem =
          autoEnterTrialId !== undefined ? next.mazes.find((item) => item.trialId === autoEnterTrialId) : undefined;
        if (autoItem && autoItem.unlocked && autoItem.windowOpen) {
          enterTrial(autoItem.trialId);
        } else {
          const firstAvailable = next.mazes.find((item) => item.unlocked && item.windowOpen);
          setActiveTrialId((prev) => prev ?? autoEnterTrialId ?? firstAvailable?.trialId ?? null);
        }
      } catch {
        setLoadError(true);
      } finally {
        setLoading(false);
      }
    },
    [enterTrial],
  );

  useEffect(() => {
    void loadList(initialTrialId);
  }, [loadList, initialTrialId]);

  const submitAction = useCallback(
    (key: string, request: TrialMazeActionRequest, battleStageName?: string) => {
      if (activeTrialId === null) return;
      const trialId = activeTrialId;
      void runAction(key, async () => {
        const isPurchase = isMazePurchaseAction(request.action);
        const tracker = purchaseTrackerRef.current;
        // 购买意图携带稳定幂等键：网络/HTTP 失败后同一 (trialId, action) 的重试复用同一 key，
        // 服务端据此去重不重复扣费；拿到明确响应后 complete()，下一次新购买生成新 key。
        const payload: TrialMazeActionRequest =
          isPurchase && tracker ? { ...request, idempotencyKey: tracker.keyFor(trialId, request.action) } : request;
        const res = await trialMazeApi.action(trialId, payload);
        if (isPurchase) tracker?.complete();
        applySnapshot(res.playerState);
        setRun(res.run);
        setList((prev) =>
          prev
            ? {
                ...prev,
                stamina: res.run.stamina,
                mazes: prev.mazes.map((item) =>
                  item.trialId === trialId
                    ? { ...item, status: toListStatus(res.run.status) }
                    : item,
                ),
              }
            : prev,
        );
        const ok = res.result === TRIAL_MAZE_RESULT.OK;
        const rewardsBrief = res.rewards.length > 0 ? rewardText(res.rewards) : '';
        const details =
          ok && rewardsBrief
            ? `${res.message ? `${res.message} · ` : ''}${rewardsBrief}`
            : res.message || (ok ? '操作成功' : '操作未生效');
        pushToast({
          tone: ok ? (res.rewards.length > 0 ? 'reward' : 'success') : 'info',
          title: ok ? '探索进展' : '未能执行',
          message: details,
        });
        if (res.battleReport) {
          const name = battleStageName ?? `迷宫 #${trialId}`;
          launchBattle(res.battleReport, `迷宫探索 · ${name}`, name);
        }
      });
    },
    [activeTrialId, applySnapshot, launchBattle, pushToast, runAction],
  );

  if (loading && list === null) {
    return (
      <div data-testid="trial-maze-panel" className="flex h-full flex-1 items-center justify-center text-[13px] text-[#d5dceb]">
        正在展开迷宫卷轴…
      </div>
    );
  }
  if (loadError || list === null) {
    return (
      <div className="flex h-full flex-1 flex-col items-center justify-center gap-3 text-center">
        <p className="text-[13px] text-[#e05a47]">迷宫卷宗加载失败，请重试</p>
        <SealButton variant="secondary" onClick={() => void loadList(initialTrialId)} className="px-4">
          <RefreshCw size={15} aria-hidden="true" />
          重新加载
        </SealButton>
      </div>
    );
  }

  const battleName = run?.pending?.kind === 'battle' ? run.pending.monsterName : undefined;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <TrialMazeBoard
        list={list}
        activeTrialId={activeTrialId}
        run={run}
        remoteValue={remoteValue}
        busyKey={busyKey}
        onSelectTrial={(trialId) => {
          if (busyRef.current) return;
          setActiveTrialId(trialId);
          setRun((prev) => (prev && prev.trialId === trialId ? prev : null));
        }}
        onEnter={() => {
          if (activeTrialId !== null) enterTrial(activeTrialId);
        }}
        onDice={() => submitAction('dice', { action: TRIAL_MAZE_ACTION.DICE })}
        onRemoteValueChange={setRemoteValue}
        onRemoteDice={() => submitAction('remoteDice', { action: TRIAL_MAZE_ACTION.REMOTE_DICE, diceNum: remoteValue })}
        onSelectDir={(dir) => submitAction(`dir:${dir}`, { action: TRIAL_MAZE_ACTION.SELECT_DIR, selectDir: dir })}
        onFight={() => submitAction('fight', { action: TRIAL_MAZE_ACTION.FIGHT }, battleName)}
        onChance={() => submitAction('chance', { action: TRIAL_MAZE_ACTION.CHANCE_LOTTERY })}
        onSelectExchange={(offerId) =>
          submitAction(
            offerId !== undefined ? `exchange:${offerId}` : 'exchange:skip',
            offerId !== undefined
              ? { action: TRIAL_MAZE_ACTION.SELECT_EXCHANGE, offerId }
              : { action: TRIAL_MAZE_ACTION.SELECT_EXCHANGE },
          )
        }
        onSettle={() => submitAction('settle', { action: TRIAL_MAZE_ACTION.SETTLE })}
        onSummonGod={() => submitAction('god', { action: TRIAL_MAZE_ACTION.SUMMON_GOD })}
        onBanishGod={() => submitAction('banish', { action: TRIAL_MAZE_ACTION.BANISH_GOD })}
        onBuyStamina={() => submitAction('buyStamina', { action: TRIAL_MAZE_ACTION.BUY_STAMINA })}
        onBuyRemoteDice={() =>
          submitAction('buyRemoteDice', { action: TRIAL_MAZE_ACTION.BUY_REMOTE_DICE, diceNum: remoteValue })
        }
        onBuyStaminaMove={() => submitAction('buyStaminaMove', { action: TRIAL_MAZE_ACTION.BUY_STAMINA_MOVE })}
        onBuyStaminaRemoteDice={() =>
          submitAction('buyStaminaRemoteDice', {
            action: TRIAL_MAZE_ACTION.BUY_STAMINA_REMOTE_DICE,
            diceNum: remoteValue,
          })
        }
      />
    </div>
  );
}
