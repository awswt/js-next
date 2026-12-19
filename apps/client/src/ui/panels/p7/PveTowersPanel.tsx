import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Flame, Gift, Lock, Sparkles, X } from 'lucide-react';
import type { BattleReport } from '@js/shared';
import type {
  P7PveTowersStateResponse,
  SealDevilBossView,
  TowerChestItem,
  TowerFloorView,
  TrialStageView,
} from '../../../../../../packages/shared/src/schemas/p7-pve-towers.schema.js';
import { p7PveTowersApi } from '../../../net/p7-pve-towers-api';
import { formatNumber, formatReward } from '../../../lib/format';
import { buildSpectateTemplateMap } from '../../../scenes/battle/spectate';
import { usePlayerStore } from '../../../stores/player-store';
import { useSpectateStore } from '../../../stores/spectate-store';
import { useUiStore } from '../../../stores/ui-store';
import { FOCUS_RING } from '../../lib/styles';
import {
  D9_GLASS_SURFACE,
  D9_TRANSITION,
  EnemyFormationStrip,
  PowerMetric,
  PrimaryChallengeButton,
  RewardLine,
  SecondaryActionButton,
} from './pve-towers-parts';

export type PveTowersTab = 'tower' | 'sealDevil' | 'trials';

export interface PveTowersPanelProps {
  onLaunchBattle?: (report: BattleReport) => void;
  onClose?: () => void;
  initialTab?: PveTowersTab;
}

const TABS: ReadonlyArray<{ key: PveTowersTab; label: string }> = [
  { key: 'tower', label: '通天塔' },
  { key: 'sealDevil', label: '封魔降魔' },
  { key: 'trials', label: '精英试炼' },
];

const DIFFICULTY_TEXT: Record<'NORMAL' | 'ELITE' | 'BOSS', string> = {
  NORMAL: '普通',
  ELITE: '精英',
  BOSS: '英雄',
};

function chestQualityTint(quality: TowerChestItem['quality']): string {
  switch (quality) {
    case 'GOD':
    case 'RED':
      return 'border-[#e05a47]/55 text-[#f7b1a6]';
    case 'GOLD':
      return 'border-[#e8c982]/60 text-[#e8c982]';
    case 'PURPLE':
      return 'border-[#b395ff]/45 text-[#d4c4ff]';
    default:
      return 'border-[rgba(236,217,173,0.28)] text-[#f8f5ec]';
  }
}

export function PveTowersPanel({
  onLaunchBattle,
  onClose,
  initialTab = 'tower',
}: PveTowersPanelProps) {
  const snapshot = usePlayerStore((s) => s.snapshot);
  const applySnapshot = usePlayerStore((s) => s.applySnapshot);
  const pushToast = useUiStore((s) => s.pushToast);

  const [tab, setTab] = useState<PveTowersTab>(initialTab);
  const [state, setState] = useState<P7PveTowersStateResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  // 通天塔选择状态
  const [selectedTowerIdx, setSelectedTowerIdx] = useState(1);
  const [selectedFloorNum, setSelectedFloorNum] = useState(1);

  // 封魔选择状态
  const [selectedBossId, setSelectedBossId] = useState('seal_boss_1');
  const [selectedWave, setSelectedWave] = useState<1 | 2 | 3>(1);

  // 试炼选择状态
  const [trialFilter, setTrialFilter] = useState<'ALL' | 'ELITE' | 'HERO'>('ALL');
  const [selectedTrialId, setSelectedTrialId] = useState<string>('');

  const handleClose = useCallback(() => {
    if (onClose) onClose();
    else useUiStore.getState().closeModal();
  }, [onClose]);

  const loadState = useCallback(async () => {
    setLoading(true);
    try {
      const data = await p7PveTowersApi.getState();
      setState(data);
      const curFloor = data.tower.currentFloor;
      const curFloorMeta = data.tower.floors.find((f) => f.floor === curFloor);
      setSelectedFloorNum(curFloor);
      if (curFloorMeta) setSelectedTowerIdx(curFloorMeta.towerIndex);
      if (data.sealDevil.bosses.length > 0) setSelectedBossId(data.sealDevil.bosses[0]!.id);
      if (data.trials.stages.length > 0) setSelectedTrialId(data.trials.stages[0]!.id);
    } catch {
      // apiRequest 已统一弹出 Toast
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadState();
  }, [loadState]);

  /** 统一把权威 BattleReport 接入 3D 战场（优先调用外部传入的 onLaunchBattle）。 */
  const launchBattle = useCallback(
    (report: BattleReport, title: string, chapterName: string, stageName: string, difficulty: 'NORMAL' | 'ELITE' | 'BOSS', rewards: P7PveTowersStateResponse['tower']['floors'][number]['sweepRewards']) => {
      if (onLaunchBattle) {
        onLaunchBattle(report);
        return;
      }
      const heroes = usePlayerStore.getState().snapshot?.heroes ?? [];
      useSpectateStore.getState().open({
        source: 'arena',
        title,
        chapterName,
        stageName,
        difficulty,
        won: report.summary.winnerSide === 'PLAYER',
        rewards: [...rewards],
        opponentName: stageName,
        report,
        authoritativeReport: report,
        templateByUnitId: buildSpectateTemplateMap(report, heroes),
      });
    },
    [onLaunchBattle],
  );

  const runAction = useCallback(
    async (key: string, fn: () => Promise<void>) => {
      if (busyKey) return;
      setBusyKey(key);
      try {
        await fn();
      } catch {
        // apiRequest 已统一提示错误
      } finally {
        setBusyKey(null);
      }
    },
    [busyKey],
  );

  const playerCombatPower = snapshot?.player.combatPower ?? 0;
  const playerStamina = snapshot?.player.stamina ?? 0;
  const playerGold = snapshot?.player.gold ?? 0;

  /* ------------------------------ 通天塔计算 ------------------------------ */
  const towerState = state?.tower ?? null;
  const towerFloorsInGroup = useMemo(
    () => (towerState?.floors ?? []).filter((f) => f.towerIndex === selectedTowerIdx),
    [towerState, selectedTowerIdx],
  );
  const selectedFloor: TowerFloorView | null = useMemo(
    () => towerState?.floors.find((f) => f.floor === selectedFloorNum) ?? towerFloorsInGroup[0] ?? null,
    [towerState, selectedFloorNum, towerFloorsInGroup],
  );

  const towerDailyRemain = towerState ? Math.max(0, towerState.dailyChallengesLimit - towerState.dailyChallengesUsed) : 0;

  /* ------------------------------ 封魔计算 ------------------------------ */
  const sealState = state?.sealDevil ?? null;
  const selectedBoss: SealDevilBossView | null = useMemo(
    () => sealState?.bosses.find((b) => b.id === selectedBossId) ?? sealState?.bosses[0] ?? null,
    [sealState, selectedBossId],
  );
  const selectedBossWave = useMemo(
    () => selectedBoss?.waves.find((w) => w.waveIndex === selectedWave) ?? selectedBoss?.waves[0] ?? null,
    [selectedBoss, selectedWave],
  );
  const sealDailyRemain = sealState ? Math.max(0, sealState.challengesLimit - sealState.challengesUsed) : 0;

  /* ------------------------------ 试炼计算 ------------------------------ */
  const trialsState = state?.trials ?? null;
  const filteredTrials = useMemo(() => {
    const all = trialsState?.stages ?? [];
    if (trialFilter === 'ALL') return all;
    return all.filter((s) => s.category === trialFilter);
  }, [trialsState, trialFilter]);
  const selectedTrial: TrialStageView | null = useMemo(
    () => filteredTrials.find((t) => t.id === selectedTrialId) ?? filteredTrials[0] ?? null,
    [filteredTrials, selectedTrialId],
  );

  /* ------------------------------ 行动处理器 ------------------------------ */
  const handleTowerChallenge = () => {
    if (!selectedFloor) return;
    void runAction('tower:challenge', async () => {
      const res = await p7PveTowersApi.challengeTower(selectedFloor.floor);
      applySnapshot(res.playerState);
      setState((prev) => (prev ? { ...prev, tower: res.tower } : prev));
      if (res.won && res.tower.currentFloor !== selectedFloor.floor) {
        const nextFloor = res.tower.floors.find((f) => f.floor === res.tower.currentFloor);
        if (nextFloor) {
          setSelectedFloorNum(nextFloor.floor);
          setSelectedTowerIdx(nextFloor.towerIndex);
        }
      }
      launchBattle(
        res.battleReport,
        `通天塔 · 第 ${res.floor} 层`,
        selectedFloor.towerName,
        selectedFloor.name,
        res.floor % 10 === 0 ? 'BOSS' : 'NORMAL',
        res.rewards,
      );
    });
  };

  const handleTowerSweep = () => {
    if (!towerState || towerState.maxClearedFloor <= 0) return;
    void runAction('tower:sweep', async () => {
      const res = await p7PveTowersApi.sweepTower();
      applySnapshot(res.playerState);
      setState((prev) => (prev ? { ...prev, tower: res.tower } : prev));
      pushToast({
        tone: 'reward',
        title: `扫荡第 1–${res.sweptFloors[res.sweptFloors.length - 1]} 层完成`,
        message: res.rewards.map(formatReward).join(' · '),
      });
    });
  };

  const handleRemoveChestItem = (floor: number, itemId: string) => {
    void runAction(`tower:remove:${itemId}`, async () => {
      const res = await p7PveTowersApi.removeTowerChestItem(floor, itemId);
      applySnapshot(res.playerState);
      setState((prev) => (prev ? { ...prev, tower: res.tower } : prev));
      pushToast({
        tone: 'info',
        title: '已剔除奖池项',
        message: res.goldCost > 0 ? `消耗 ${res.goldCost} 元宝` : '本次免费剔除',
      });
    });
  };

  const handleDrawChest = (floor: number) => {
    void runAction(`tower:draw:${floor}`, async () => {
      const res = await p7PveTowersApi.drawTowerChest(floor);
      applySnapshot(res.playerState);
      setState((prev) => (prev ? { ...prev, tower: res.tower } : prev));
      pushToast({
        tone: 'reward',
        title: `开启第 ${floor} 层玄天宝匣`,
        message: `获得 ${formatReward(res.drawnItem.reward)}`,
      });
    });
  };

  const handleSealInspire = () => {
    void runAction('seal:inspire', async () => {
      const res = await p7PveTowersApi.inspireSealDevil();
      applySnapshot(res.playerState);
      setState((prev) => (prev ? { ...prev, sealDevil: res.sealDevil } : prev));
      pushToast({
        tone: 'success',
        title: `玄鼓助威 · 第 ${res.inspireStacks} 层`,
        message: `全军攻击 +${res.inspireStacks * (sealState?.inspireAtkPctPerStack ?? 10)}%`,
      });
    });
  };

  const handleSealChallenge = () => {
    if (!selectedBoss || !selectedBossWave) return;
    void runAction('seal:challenge', async () => {
      const res = await p7PveTowersApi.challengeSealDevil(selectedBoss.id, selectedBossWave.waveIndex);
      applySnapshot(res.playerState);
      setState((prev) => (prev ? { ...prev, sealDevil: res.sealDevil } : prev));
      launchBattle(
        res.battleReport,
        `封魔降魔 · ${selectedBoss.name}`,
        selectedBoss.title,
        selectedBossWave.name,
        selectedBossWave.difficulty,
        res.rewards,
      );
    });
  };

  const handleSealClaim = (tierId: string) => {
    void runAction(`seal:claim:${tierId}`, async () => {
      const res = await p7PveTowersApi.claimSealDevilTier(tierId);
      applySnapshot(res.playerState);
      setState((prev) => (prev ? { ...prev, sealDevil: res.sealDevil } : prev));
      pushToast({
        tone: 'reward',
        title: '封魔功勋奖励已领取',
        message: res.rewards.map(formatReward).join(' · '),
      });
    });
  };

  const handleTrialChallenge = () => {
    if (!selectedTrial) return;
    void runAction('trial:challenge', async () => {
      const res = await p7PveTowersApi.challengeTrial(selectedTrial.id);
      applySnapshot(res.playerState);
      setState((prev) => (prev ? { ...prev, trials: res.trials } : prev));
      launchBattle(
        res.battleReport,
        `精英试炼 · ${selectedTrial.name}`,
        selectedTrial.category === 'ELITE' ? '精英外传' : '英雄试炼',
        selectedTrial.name,
        selectedTrial.difficulty,
        res.rewards,
      );
    });
  };

  /* ------------------------------ 顶栏计数展示 ------------------------------ */
  const headerCounterText =
    tab === 'tower' && towerState
      ? `今日次数 ${towerDailyRemain}/${towerState.dailyChallengesLimit}`
      : tab === 'sealDevil' && sealState
        ? `今日次数 ${sealDailyRemain}/${sealState.challengesLimit}`
        : `粮草 ${formatNumber(playerStamina)} · 元宝 ${formatNumber(playerGold)}`;

  return (
    <section
      aria-label="通天降魔与试炼"
      data-testid="p7-pve-towers-panel"
      className={`hud-safe relative flex h-full w-full flex-col overflow-hidden text-[#f8f5ec] select-none ${D9_GLASS_SURFACE}`}
    >
      {/* 顶栏：标题 + 纯文字亮金下划线页签 + 数值摘要 + 48px 安全关闭键 */}
      <header className="flex min-h-[48px] shrink-0 items-center justify-between gap-3 border-b border-[rgba(236,217,173,0.24)] bg-[rgba(25,36,54,0.48)] px-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="liyue-diamond shrink-0" aria-hidden="true" />
          <h2 className="gold-text truncate font-display text-[15px] font-bold tracking-wider sm:text-[17px]">
            通天降魔录
          </h2>
        </div>

        {/* 3 页签切换：纯文字亮金下划线，不堆按钮墙 */}
        <nav aria-label="玩法分页" className="flex shrink-0 items-stretch gap-1 sm:gap-4">
          {TABS.map((item) => {
            const active = tab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`p7-tab-${item.key}`}
                onClick={() => setTab(item.key)}
                className={`relative inline-flex min-h-[48px] items-center px-2.5 text-[13px] font-bold tracking-wide sm:px-3 sm:text-[14px] ${D9_TRANSITION} ${FOCUS_RING} ${
                  active ? 'text-[#e8c982]' : 'text-[#d5dceb]/75 hover:text-[#f8f5ec]'
                }`}
              >
                <span>{item.label}</span>
                {active ? (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-1.5 bottom-0 h-[2px] rounded-full bg-[#e8c982]"
                  />
                ) : null}
              </button>
            );
          })}
        </nav>

        <div className="flex shrink-0 items-center gap-2">
          <span className="tabular hidden text-[13px] font-medium text-[#d5dceb] md:inline">
            {headerCounterText}
          </span>
          <button
            type="button"
            onClick={handleClose}
            aria-label="关闭通天降魔面板"
            data-testid="p7-close-btn"
            className={`inline-flex min-h-[48px] min-w-[48px] items-center justify-center rounded-lg text-[#d5dceb] hover:bg-white/[0.08] hover:text-[#e8c982] ${D9_TRANSITION} ${FOCUS_RING}`}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* 主体：左右紧凑分栏，横屏零全局溢出 */}
      {loading || !state ? (
        <div className="flex flex-1 items-center justify-center text-[14px] text-[#d5dceb]">
          正在调取天塔降魔卷宗…
        </div>
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-[minmax(190px,31%)_1fr] overflow-hidden">
          {/* ============================================================== */}
          {/* 页签 1：通天塔                                                   */}
          {/* ============================================================== */}
          {tab === 'tower' && towerState ? (
            <>
              <aside className="flex min-h-0 flex-col border-r border-[rgba(236,217,173,0.22)] bg-[rgba(20,29,44,0.34)]">
                {/* 5 重天分段切换 */}
                <div className="grid shrink-0 grid-cols-5 border-b border-[rgba(236,217,173,0.2)]">
                  {towerState.towers.map((tg) => {
                    const active = tg.towerIndex === selectedTowerIdx;
                    return (
                      <button
                        key={tg.towerIndex}
                        type="button"
                        onClick={() => {
                          setSelectedTowerIdx(tg.towerIndex);
                          const firstInGroup = towerState.floors.find((f) => f.towerIndex === tg.towerIndex);
                          if (firstInGroup) setSelectedFloorNum(firstInGroup.floor);
                        }}
                        className={`min-h-[48px] text-[13px] font-semibold ${D9_TRANSITION} ${FOCUS_RING} ${
                          active
                            ? 'bg-[#e8c982]/16 text-[#e8c982] border-b-2 border-[#e8c982]'
                            : 'text-[#d5dceb]/75 hover:text-[#f8f5ec]'
                        }`}
                      >
                        {tg.towerIndex}重
                      </button>
                    );
                  })}
                </div>

                <div className="thin-scroll min-h-0 flex-1 overflow-y-auto px-2 py-1.5 space-y-1">
                  {towerFloorsInGroup.map((floor) => {
                    const selected = floor.floor === selectedFloor?.floor;
                    return (
                      <button
                        key={floor.floor}
                        type="button"
                        onClick={() => setSelectedFloorNum(floor.floor)}
                        data-testid={`p7-tower-floor-${floor.floor}`}
                        className={`flex min-h-[48px] w-full items-center justify-between gap-2 rounded-lg border px-3 text-left ${D9_TRANSITION} ${FOCUS_RING} ${
                          selected
                            ? 'border-[#e8c982]/65 bg-[#e8c982]/14 text-[#f8f5ec]'
                            : 'border-transparent bg-white/[0.03] text-[#d5dceb] hover:bg-white/[0.07]'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="truncate text-[13px] font-semibold">{floor.name}</div>
                          <div className="tabular text-[13px] text-[#d5dceb]/70">
                            战力 {formatNumber(floor.recommendedPower)}
                          </div>
                        </div>
                        <span className="shrink-0">
                          {floor.cleared ? (
                            <Check size={16} className="text-[#5ec4b6]" aria-label="已通关" />
                          ) : floor.unlocked ? (
                            <Sparkles size={15} className="text-[#e8c982]" aria-label="可挑战" />
                          ) : (
                            <Lock size={14} className="text-[#d5dceb]/45" aria-label="未解锁" />
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </aside>

              <main className="flex min-h-0 flex-col justify-between overflow-hidden px-4 py-2 sm:px-5 sm:py-3">
                {selectedFloor ? (
                  <>
                    <div className="thin-scroll min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
                      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[rgba(236,217,173,0.2)] pb-2">
                        <div className="flex items-baseline gap-2.5">
                          <h3 className="font-display text-[16px] font-bold text-[#e8c982]">
                            {selectedFloor.name}
                          </h3>
                          <span className="text-[13px] text-[#d5dceb]/75">{selectedFloor.towerName}</span>
                        </div>
                        <PowerMetric recommended={selectedFloor.recommendedPower} mine={playerCombatPower} />
                      </div>

                      <EnemyFormationStrip enemies={selectedFloor.enemies} />

                      <div className="space-y-1 pt-0.5">
                        <RewardLine
                          label={selectedFloor.cleared ? '通关复刷' : '首通奖励'}
                          rewards={selectedFloor.cleared ? selectedFloor.sweepRewards : selectedFloor.firstClearRewards}
                          highlight={!selectedFloor.cleared}
                        />
                        {!selectedFloor.cleared ? (
                          <RewardLine label="扫荡收益" rewards={selectedFloor.sweepRewards} />
                        ) : null}
                      </div>

                      {/* 塔层玄天宝匣抽奖池（有宝箱时简洁呈现） */}
                      {selectedFloor.hasChest ? (
                        <div className="border-t border-[rgba(236,217,173,0.2)] pt-2">
                          <div className="mb-1.5 flex items-center justify-between gap-2">
                            <span className="flex items-center gap-1.5 text-[13px] font-semibold text-[#e8c982]">
                              <Gift size={14} aria-hidden="true" />
                              第 {selectedFloor.floor} 层玄天宝匣
                            </span>
                            <span className="text-[13px] text-[#d5dceb]/80">
                              {selectedFloor.chestClaimed
                                ? '本层宝箱已开启'
                                : selectedFloor.cleared
                                  ? '可剔除多余选项后开启'
                                  : '通关本层即可开启'}
                            </span>
                          </div>
                          <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
                            {selectedFloor.chestPool.map((item) => {
                              const removed =
                                towerState.pendingChestFloor === selectedFloor.floor &&
                                towerState.removedChestItemIds.includes(item.id);
                              const canRemove =
                                selectedFloor.cleared &&
                                !selectedFloor.chestClaimed &&
                                !removed &&
                                selectedFloor.chestPool.filter(
                                  (c) =>
                                    !(
                                      towerState.pendingChestFloor === selectedFloor.floor &&
                                      towerState.removedChestItemIds.includes(c.id)
                                    ),
                                ).length > 1;
                              return (
                                <button
                                  key={item.id}
                                  type="button"
                                  disabled={!canRemove || busyKey !== null}
                                  onClick={() => handleRemoveChestItem(selectedFloor.floor, item.id)}
                                  title={canRemove ? '点击消耗元宝剔除此项' : formatReward(item.reward)}
                                  className={`min-h-[48px] rounded-md border px-2 py-1 text-center text-[13px] leading-tight ${D9_TRANSITION} ${FOCUS_RING} ${
                                    removed
                                      ? 'border-white/10 bg-white/[0.02] text-[#d5dceb]/35 line-through'
                                      : `${chestQualityTint(item.quality)} bg-[rgba(25,36,54,0.52)] hover:bg-white/[0.08]`
                                  }`}
                                >
                                  <div className="truncate font-semibold">{formatReward(item.reward)}</div>
                                  {canRemove ? (
                                    <div className="mt-0.5 text-[13px] text-[#d5dceb]/70">点击剔除</div>
                                  ) : null}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ) : null}
                    </div>

                    {/* 底部单一高饱和主按钮 + 辅助次级按钮 */}
                    <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-[rgba(236,217,173,0.22)] pt-2.5">
                      <div className="flex items-center gap-2">
                        <SecondaryActionButton
                          onClick={handleTowerSweep}
                          busy={busyKey === 'tower:sweep'}
                          disabled={towerState.maxClearedFloor <= 0 || towerDailyRemain <= 0 || busyKey !== null}
                          testId="p7-tower-sweep-btn"
                        >
                          一键扫荡（已通 {towerState.maxClearedFloor} 层）
                        </SecondaryActionButton>
                        {selectedFloor.hasChest && selectedFloor.cleared && !selectedFloor.chestClaimed ? (
                          <SecondaryActionButton
                            tone="jade"
                            onClick={() => handleDrawChest(selectedFloor.floor)}
                            busy={busyKey === `tower:draw:${selectedFloor.floor}`}
                            disabled={busyKey !== null}
                            testId="p7-tower-draw-btn"
                          >
                            开启宝箱
                          </SecondaryActionButton>
                        ) : null}
                      </div>

                      <PrimaryChallengeButton
                        onClick={handleTowerChallenge}
                        busy={busyKey === 'tower:challenge'}
                        disabled={!selectedFloor.unlocked || towerDailyRemain <= 0 || busyKey !== null}
                      />
                    </footer>
                  </>
                ) : null}
              </main>
            </>
          ) : null}

          {/* ============================================================== */}
          {/* 页签 2：封魔降魔                                                 */}
          {/* ============================================================== */}
          {tab === 'sealDevil' && sealState ? (
            <>
              <aside className="thin-scroll min-h-0 overflow-y-auto border-r border-[rgba(236,217,173,0.22)] bg-[rgba(20,29,44,0.34)] px-2 py-2 space-y-1">
                {sealState.bosses.map((boss) => {
                  const selected = boss.id === selectedBoss?.id;
                  return (
                    <button
                      key={boss.id}
                      type="button"
                      onClick={() => setSelectedBossId(boss.id)}
                      data-testid={`p7-seal-boss-${boss.id}`}
                      className={`flex min-h-[48px] w-full items-center justify-between gap-2 rounded-lg border px-3 text-left ${D9_TRANSITION} ${FOCUS_RING} ${
                        selected
                          ? 'border-[#e8c982]/65 bg-[#e8c982]/14 text-[#f8f5ec]'
                          : 'border-transparent bg-white/[0.03] text-[#d5dceb] hover:bg-white/[0.07]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="truncate text-[13px] font-semibold">{boss.name}</div>
                        <div className="truncate text-[13px] text-[#d5dceb]/70">{boss.title}</div>
                      </div>
                      <span className="tabular shrink-0 text-[13px]">
                        {boss.unlocked ? `Lv.${boss.unlockLevel}` : `需Lv.${boss.unlockLevel}`}
                      </span>
                    </button>
                  );
                })}
              </aside>

              <main className="flex min-h-0 flex-col justify-between overflow-hidden px-4 py-2 sm:px-5 sm:py-3">
                {selectedBoss && selectedBossWave ? (
                  <>
                    <div className="thin-scroll min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[rgba(236,217,173,0.2)] pb-2">
                        <div className="flex items-baseline gap-2.5">
                          <h3 className="font-display text-[16px] font-bold text-[#e8c982]">
                            {selectedBoss.name}
                          </h3>
                          <span className="text-[13px] text-[#d5dceb]/75">{selectedBoss.title}</span>
                        </div>

                        {/* 波次难度分段滑块（非按钮墙） */}
                        <div
                          role="group"
                          aria-label="封魔波次难度"
                          className="inline-flex rounded-lg border border-[rgba(236,217,173,0.28)] bg-[rgba(20,29,44,0.65)] p-0.5"
                        >
                          {selectedBoss.waves.map((wave) => {
                            const active = wave.waveIndex === selectedBossWave.waveIndex;
                            return (
                              <button
                                key={wave.waveIndex}
                                type="button"
                                onClick={() => setSelectedWave(wave.waveIndex as 1 | 2 | 3)}
                                className={`min-h-[48px] rounded-md px-3 text-[13px] font-semibold ${D9_TRANSITION} ${FOCUS_RING} ${
                                  active ? 'bg-[#e8c982]/25 text-[#e8c982]' : 'text-[#d5dceb]/75 hover:text-[#f8f5ec]'
                                }`}
                              >
                                {DIFFICULTY_TEXT[wave.difficulty]}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
                        <PowerMetric recommended={selectedBossWave.recommendedPower} mine={playerCombatPower} />
                        <span className="tabular text-[#5ec4b6]">
                          今日累计伤害：{formatNumber(sealState.dailyDamageTotal)}
                        </span>
                      </div>

                      <EnemyFormationStrip enemies={selectedBossWave.enemies} />

                      <RewardLine label="击破奖励" rewards={selectedBossWave.clearRewards} />

                      {/* 每日伤害档位领奖条 */}
                      <div className="border-t border-[rgba(236,217,173,0.2)] pt-2">
                        <div className="mb-1.5 text-[13px] font-semibold text-[#e8c982]">
                          每日封魔功勋档位
                        </div>
                        <div className="grid grid-cols-5 gap-1.5">
                          {sealState.damageTiers.map((tier) => {
                            const canClaim = tier.reached && !tier.claimed;
                            return (
                              <button
                                key={tier.id}
                                type="button"
                                disabled={!canClaim || busyKey !== null}
                                onClick={() => handleSealClaim(tier.id)}
                                data-testid={`p7-seal-tier-${tier.id}`}
                                className={`min-h-[48px] rounded-md border px-1.5 py-1 text-center text-[13px] ${D9_TRANSITION} ${FOCUS_RING} ${
                                  tier.claimed
                                    ? 'border-[#5ec4b6]/35 bg-[#5ec4b6]/10 text-[#93ebd5]/70'
                                    : canClaim
                                      ? 'border-[#e8c982]/75 bg-[#e8c982]/18 text-[#e8c982] hover:bg-[#e8c982]/28'
                                      : 'border-[rgba(236,217,173,0.2)] bg-[rgba(25,36,54,0.45)] text-[#d5dceb]/75'
                                }`}
                              >
                                <div className="tabular font-semibold">{formatNumber(tier.minDamage)}</div>
                                <div className="truncate text-[13px]">
                                  {tier.claimed ? '已领' : canClaim ? '点击领取' : tier.label}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-[rgba(236,217,173,0.22)] pt-2.5">
                      <SecondaryActionButton
                        onClick={handleSealInspire}
                        busy={busyKey === 'seal:inspire'}
                        disabled={
                          sealState.inspireStacks >= sealState.inspireMaxStacks ||
                          playerGold < sealState.inspireCostGold ||
                          busyKey !== null
                        }
                        testId="p7-seal-inspire-btn"
                      >
                        <Flame size={14} className="text-[#e8c982]" aria-hidden="true" />
                        <span className="tabular">
                          玄鼓助威 {sealState.inspireStacks}/{sealState.inspireMaxStacks}（{sealState.inspireCostGold}元宝）
                        </span>
                      </SecondaryActionButton>

                      <PrimaryChallengeButton
                        onClick={handleSealChallenge}
                        busy={busyKey === 'seal:challenge'}
                        disabled={!selectedBoss.unlocked || sealDailyRemain <= 0 || busyKey !== null}
                      />
                    </footer>
                  </>
                ) : null}
              </main>
            </>
          ) : null}

          {/* ============================================================== */}
          {/* 页签 3：精英试炼                                                 */}
          {/* ============================================================== */}
          {tab === 'trials' && trialsState ? (
            <>
              <aside className="flex min-h-0 flex-col border-r border-[rgba(236,217,173,0.22)] bg-[rgba(20,29,44,0.34)]">
                {/* 分类分段筛选 */}
                <div className="grid shrink-0 grid-cols-3 border-b border-[rgba(236,217,173,0.2)]">
                  {(
                    [
                      { key: 'ALL', label: '全部' },
                      { key: 'ELITE', label: '精英' },
                      { key: 'HERO', label: '英雄' },
                    ] as const
                  ).map((cat) => {
                    const active = trialFilter === cat.key;
                    return (
                      <button
                        key={cat.key}
                        type="button"
                        onClick={() => setTrialFilter(cat.key)}
                        className={`min-h-[48px] text-[13px] font-semibold ${D9_TRANSITION} ${FOCUS_RING} ${
                          active
                            ? 'bg-[#e8c982]/16 text-[#e8c982] border-b-2 border-[#e8c982]'
                            : 'text-[#d5dceb]/75 hover:text-[#f8f5ec]'
                        }`}
                      >
                        {cat.label}
                      </button>
                    );
                  })}
                </div>

                <div className="thin-scroll min-h-0 flex-1 overflow-y-auto px-2 py-1.5 space-y-1">
                  {filteredTrials.map((trial) => {
                    const selected = trial.id === selectedTrial?.id;
                    const remain = Math.max(0, trial.dailyLimit - trial.dailyUsed);
                    return (
                      <button
                        key={trial.id}
                        type="button"
                        onClick={() => setSelectedTrialId(trial.id)}
                        data-testid={`p7-trial-${trial.id}`}
                        className={`flex min-h-[48px] w-full items-center justify-between gap-2 rounded-lg border px-3 text-left ${D9_TRANSITION} ${FOCUS_RING} ${
                          selected
                            ? 'border-[#e8c982]/65 bg-[#e8c982]/14 text-[#f8f5ec]'
                            : 'border-transparent bg-white/[0.03] text-[#d5dceb] hover:bg-white/[0.07]'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="truncate text-[13px] font-semibold">{trial.name}</div>
                          <div className="tabular text-[13px] text-[#d5dceb]/70">
                            推荐 Lv.{trial.recommendedLevel}
                          </div>
                        </div>
                        <span className={`tabular shrink-0 text-[13px] ${remain > 0 ? 'text-[#5ec4b6]' : 'text-[#e05a47]'}`}>
                          {remain}/{trial.dailyLimit}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </aside>

              <main className="flex min-h-0 flex-col justify-between overflow-hidden px-4 py-2 sm:px-5 sm:py-3">
                {selectedTrial ? (
                  <>
                    <div className="thin-scroll min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
                      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[rgba(236,217,173,0.2)] pb-2">
                        <div className="flex items-baseline gap-2.5">
                          <h3 className="font-display text-[16px] font-bold text-[#e8c982]">
                            {selectedTrial.name}
                          </h3>
                          <span className="text-[13px] text-[#d5dceb]/75">
                            {DIFFICULTY_TEXT[selectedTrial.difficulty]} · 守将 {selectedTrial.bossName}
                          </span>
                        </div>
                        <PowerMetric recommended={selectedTrial.recommendedPower} mine={playerCombatPower} />
                      </div>

                      <p className="text-[13px] leading-relaxed text-[#d5dceb]/90">
                        {selectedTrial.description}
                      </p>

                      <EnemyFormationStrip enemies={selectedTrial.enemies} />

                      <div className="space-y-1 pt-0.5">
                        <RewardLine
                          label={selectedTrial.cleared ? '首通已领' : '首通奖励'}
                          rewards={selectedTrial.firstClearRewards}
                          highlight={!selectedTrial.cleared}
                        />
                        <RewardLine label="试炼掉落" rewards={selectedTrial.clearRewards} />
                      </div>
                    </div>

                    <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-[rgba(236,217,173,0.22)] pt-2.5">
                      <div className="tabular flex items-center gap-4 text-[13px] text-[#d5dceb]">
                        <span>
                          今日次数 {Math.max(0, selectedTrial.dailyLimit - selectedTrial.dailyUsed)}/{selectedTrial.dailyLimit}
                        </span>
                        <span className={playerStamina >= selectedTrial.staminaCost ? 'text-[#5ec4b6]' : 'text-[#e05a47]'}>
                          消耗粮草 {selectedTrial.staminaCost}
                        </span>
                      </div>

                      <PrimaryChallengeButton
                        onClick={handleTrialChallenge}
                        busy={busyKey === 'trial:challenge'}
                        disabled={
                          selectedTrial.dailyUsed >= selectedTrial.dailyLimit ||
                          playerStamina < selectedTrial.staminaCost ||
                          busyKey !== null
                        }
                      />
                    </footer>
                  </>
                ) : null}
              </main>
            </>
          ) : null}
        </div>
      )}
    </section>
  );
}
