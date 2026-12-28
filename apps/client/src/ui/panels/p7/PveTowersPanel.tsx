import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Flame, Gift, Lock, RefreshCw, Sparkles, X } from 'lucide-react';
import { PVE_TOWERS_TAB_UNLOCKS, type BattleReport } from '@js/shared';
import type {
  P7PveTowersStateResponse,
  SealDevilBossView,
  TowerChestItem,
  TowerFloorView,
  TrialStageView,
} from '@js/shared';
import { getHeroAvatarUrl } from '../../../assets/hero-visuals';
import { p7PveTowersApi } from '../../../net/p7-pve-towers-api';
import { formatNumber, formatReward } from '../../../lib/format';
import { buildSpectateTemplateMap } from '../../../scenes/battle/spectate';
import { usePlayerStore } from '../../../stores/player-store';
import { useSpectateStore } from '../../../stores/spectate-store';
import { useUiStore } from '../../../stores/ui-store';
import { SealButton } from '../../kit';
import { FOCUS_RING } from '../../lib/styles';
import {
  D9_GLASS_SURFACE,
  D9_TRANSITION,
  BossStage,
  EnemyFormationStrip,
  PowerMetric,
  PrimaryChallengeButton,
  RewardLine,
  SecondaryActionButton,
} from './pve-towers-parts';
import { Wp11PvePanel } from './Wp11PvePanel';
import { AnecdotePanel } from './AnecdotePanel';
import { TrialMazePanel } from './TrialMazePanel';
import { HeavenExpeditionPanel } from './HeavenExpeditionPanel';
import { SealDevilGroupPanel, type SealDevilGroupBattlePayload } from './seal-devil-group-panel';

export type PveTowersTab = 'tower' | 'sealDevil' | 'trials' | 'dungeons';

export interface PveTowersPanelProps {
  onLaunchBattle?: (report: BattleReport) => void;
  onClose?: () => void;
  initialTab?: PveTowersTab;
}

const TABS: ReadonlyArray<{ key: PveTowersTab; label: string }> = [
  { key: 'tower', label: '通天塔' },
  { key: 'sealDevil', label: '封魔降魔' },
  { key: 'trials', label: '精英试炼' },
  { key: 'dungeons', label: '高阶副本' },
];

type DungeonPane = 'wp11' | 'anecdote' | 'maze' | 'heaven';

const DUNGEON_PANES: ReadonlyArray<{ key: DungeonPane; label: string }> = [
  { key: 'wp11', label: '高阶副本' },
  { key: 'anecdote', label: '外传战役' },
  { key: 'maze', label: '试炼迷宫' },
  { key: 'heaven', label: '天界征战' },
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
  const playerLevel = snapshot?.player.level ?? 1;

  const [tab, setTab] = useState<PveTowersTab>(() =>
    playerLevel >= PVE_TOWERS_TAB_UNLOCKS[initialTab] ? initialTab : 'trials',
  );
  const [dungeonPane, setDungeonPane] = useState<DungeonPane>('wp11');
  const [state, setState] = useState<P7PveTowersStateResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  // 通天塔选择状态
  const [selectedTowerIdx, setSelectedTowerIdx] = useState(1);
  const [selectedFloorNum, setSelectedFloorNum] = useState(1);

  // 封魔波次难度（1=普通 / 2=精英 / 3=英雄）
  const [selectedWave, setSelectedWave] = useState<1 | 2 | 3>(1);

  // 封魔玩法模式：组队开房（R3-B 多人协作副本） / 单人速战（等价原单人玩法）
  const [sealMode, setSealMode] = useState<'team' | 'solo'>('team');

  // 试炼筛选状态
  const [trialFilter, setTrialFilter] = useState<'ALL' | 'ELITE' | 'HERO'>('ALL');

  const handleClose = useCallback(() => {
    if (onClose) onClose();
    else useUiStore.getState().closeModal();
  }, [onClose]);

  const loadState = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const data = await p7PveTowersApi.getState();
      setState(data);
      const curFloor = data.tower.currentFloor;
      const curFloorMeta = data.tower.floors.find((f) => f.floor === curFloor);
      setSelectedFloorNum(curFloor);
      if (curFloorMeta) setSelectedTowerIdx(curFloorMeta.towerIndex);
    } catch {
      setLoadError(true);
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
  const sealDailyRemain = sealState ? Math.max(0, sealState.challengesLimit - sealState.challengesUsed) : 0;

  /* ------------------------------ 试炼计算 ------------------------------ */
  const trialsState = state?.trials ?? null;
  const filteredTrials = useMemo(() => {
    const all = trialsState?.stages ?? [];
    if (trialFilter === 'ALL') return all;
    return all.filter((s) => s.category === trialFilter);
  }, [trialsState, trialFilter]);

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

  const handleSealTargetChallenge = (
    boss: SealDevilBossView,
    wave: SealDevilBossView['waves'][number],
  ) => {
    void runAction('seal:challenge', async () => {
      const res = await p7PveTowersApi.challengeSealDevil(boss.id, wave.waveIndex);
      applySnapshot(res.playerState);
      setState((prev) => (prev ? { ...prev, sealDevil: res.sealDevil } : prev));
      launchBattle(
        res.battleReport,
        `封魔降魔 · ${boss.name}`,
        boss.title,
        wave.name,
        wave.difficulty,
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

  /** 组队讨伐/领奖后静默刷新封魔状态（每日次数、累计伤害），不触发整屏加载态。 */
  const refreshSealStateSilently = () => {
    void p7PveTowersApi
      .getState()
      .then((data) => setState(data))
      .catch(() => {
        // 静默刷新失败不打断当前操作
      });
  };

  /** 组队房间讨伐完成：把权威 BattleReport 接入 3D 战场演出。 */
  const handleSealGroupBattle = (payload: SealDevilGroupBattlePayload) => {
    launchBattle(
      payload.battleReport,
      `封魔组队 · ${payload.bossName}`,
      payload.bossTitle,
      payload.waveName,
      payload.difficulty,
      payload.rewards,
    );
  };

  const handleTrialTargetChallenge = (trial: TrialStageView) => {
    void runAction('trial:challenge', async () => {
      const res = await p7PveTowersApi.challengeTrial(trial.id);
      applySnapshot(res.playerState);
      setState((prev) => (prev ? { ...prev, trials: res.trials } : prev));
      launchBattle(
        res.battleReport,
        `精英试炼 · ${trial.name}`,
        trial.category === 'ELITE' ? '精英外传' : '英雄试炼',
        trial.name,
        trial.difficulty,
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
        : tab === 'dungeons'
          ? '木人巷 · 镇妖塔 · 试炼塔 · 八卦塔'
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

        {/* 页签切换：纯文字亮金下划线（含 Phase 9.6 WP1 子页签级解锁锁定：试炼 Lv.23 / 封魔 Lv.27 / 通天塔 Lv.34） */}
        <nav aria-label="玩法分页" className="flex shrink-0 items-stretch gap-1 sm:gap-4">
          {TABS.map((item) => {
            const active = tab === item.key;
            const requiredLevel = PVE_TOWERS_TAB_UNLOCKS[item.key];
            const locked = playerLevel < requiredLevel;
            return (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={active}
                aria-disabled={locked || undefined}
                data-testid={`p7-tab-${item.key}`}
                onClick={() => {
                  if (locked) {
                    pushToast({
                      tone: 'info',
                      title: `${item.label}尚未解锁`,
                      message: `需要主公达到 Lv.${requiredLevel}（当前 Lv.${playerLevel}）`,
                    });
                    return;
                  }
                  setTab(item.key);
                }}
                className={`relative inline-flex min-h-[48px] items-center gap-1 px-2.5 text-[13px] font-bold tracking-wide sm:px-3 sm:text-[14px] ${D9_TRANSITION} ${FOCUS_RING} ${
                  locked
                    ? 'cursor-not-allowed text-[#96a4bd]/60'
                    : active
                      ? 'text-[#e8c982]'
                      : 'text-[#d5dceb]/75 hover:text-[#f8f5ec]'
                }`}
              >
                {locked ? <Lock size={12} aria-hidden="true" /> : null}
                <span>{item.label}</span>
                {locked ? <span className="text-[11px] tabular-nums">Lv.{requiredLevel}</span> : null}
                {active && !locked ? (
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
        loadError && !loading ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
            <p className="text-[14px] text-[#e05a47]">天塔降魔卷宗加载失败，请重试</p>
            <SealButton variant="secondary" onClick={() => void loadState()} className="px-4">
              <RefreshCw size={15} aria-hidden="true" />
              重新加载
            </SealButton>
          </div>
        ) : (
          <div className="flex flex-1 items-center justify-center text-[14px] text-[#d5dceb]">
            正在调取天塔降魔卷宗…
          </div>
        )
      ) : (
        <div
          className={
            tab === 'tower'
              ? 'grid min-h-0 flex-1 grid-cols-[minmax(190px,31%)_1fr] overflow-hidden'
              : 'relative flex min-h-0 flex-1 overflow-hidden'
          }
        >
          {tab === 'dungeons' ? (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              <nav
                aria-label="高阶副本分区"
                className="flex shrink-0 items-stretch gap-1 border-b border-[rgba(236,217,173,0.16)] px-3 sm:gap-3 sm:px-5"
              >
                {DUNGEON_PANES.map((pane) => {
                  const active = dungeonPane === pane.key;
                  return (
                    <button
                      key={pane.key}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      data-testid={`p7-dungeon-pane-${pane.key}`}
                      onClick={() => setDungeonPane(pane.key)}
                      className={`relative inline-flex min-h-[40px] items-center px-2 text-[12px] font-bold tracking-wide ${D9_TRANSITION} ${FOCUS_RING} ${
                        active ? 'text-[#e8c982]' : 'text-[#d5dceb]/70 hover:text-[#f8f5ec]'
                      }`}
                    >
                      <span>{pane.label}</span>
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
              <div className="relative flex min-h-0 flex-1 overflow-hidden">
                {dungeonPane === 'wp11' ? <Wp11PvePanel onLaunchBattle={onLaunchBattle} /> : null}
                {dungeonPane === 'anecdote' ? <AnecdotePanel onLaunchBattle={onLaunchBattle} /> : null}
                {dungeonPane === 'maze' ? <TrialMazePanel onLaunchBattle={onLaunchBattle} /> : null}
                {dungeonPane === 'heaven' ? <HeavenExpeditionPanel onLaunchBattle={onLaunchBattle} /> : null}
              </div>
            </div>
          ) : null}
          {/* ============================================================== */}
          {/* 页签 1：通天塔                                                   */}
          {/* ============================================================== */}
          {tab === 'tower' && towerState ? (
            <>
              <aside className="flex min-h-0 flex-col bg-gradient-to-r from-ink-950/32 to-transparent">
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
                  {towerFloorsInGroup.map((floor, index) => {
                    const selected = floor.floor === selectedFloor?.floor;
                    const bossStep = floor.floor % 5 === 0;
                    return (
                      <button
                        key={floor.floor}
                        type="button"
                        onClick={() => setSelectedFloorNum(floor.floor)}
                        data-testid={`p7-tower-floor-${floor.floor}`}
                        className={`relative flex min-h-[48px] w-full items-center justify-between gap-2 border-l-2 py-1 pl-4 pr-2 text-left ${D9_TRANSITION} ${FOCUS_RING} ${
                          selected
                            ? 'border-[#f2d58f] bg-[#e8c982]/14 text-[#f8f5ec]'
                            : 'border-[rgba(236,217,173,0.28)] bg-transparent text-[#d5dceb] hover:bg-white/[0.05]'
                        } ${bossStep ? 'text-[#f08b7a]' : ''}`}
                        style={{ marginLeft: `${Math.min(index, 5) * 5}px`, width: `calc(100% - ${Math.min(index, 5) * 5}px)` }}
                      >
                        <span
                          aria-hidden="true"
                          className={`absolute -left-[7px] top-1/2 h-[12px] w-[12px] -translate-y-1/2 rotate-45 border ${
                            bossStep
                              ? 'border-[#f08b7a] bg-[#d65541] shadow-[0_0_10px_rgba(214,85,65,0.7)]'
                              : selected
                                ? 'border-[#fcf0cf] bg-[#e8c982] shadow-[0_0_10px_rgba(232,201,130,0.65)]'
                                : 'border-[#b9c4d8]/45 bg-ink-950'
                          }`}
                        />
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
                      <BossStage
                        enemies={selectedFloor.enemies}
                        name={selectedFloor.name}
                        subtitle={selectedFloor.towerName}
                        recommendedPower={selectedFloor.recommendedPower}
                        playerPower={playerCombatPower}
                      />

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
            <div className="flex min-h-0 w-full flex-col gap-2 overflow-hidden px-3 py-2">
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 flex-wrap items-center gap-2.5 text-[12px] text-[#d5dceb]">
                  <div
                    role="group"
                    aria-label="封魔玩法模式"
                    className="inline-flex items-center rounded-full bg-ink-950/55 p-0.5 ring-1 ring-[#ecd9ad]/24"
                  >
                    {(
                      [
                        { mode: 'team' as const, label: '组队开房', testId: 'p7-seal-mode-team' },
                        { mode: 'solo' as const, label: '单人速战', testId: 'p7-seal-mode-solo' },
                      ] as const
                    ).map((opt) => {
                      const active = sealMode === opt.mode;
                      return (
                        <button
                          key={opt.mode}
                          type="button"
                          aria-pressed={active}
                          data-testid={opt.testId}
                          onClick={() => setSealMode(opt.mode)}
                          className={`min-h-[44px] rounded-full px-3 text-[12px] font-semibold ${D9_TRANSITION} ${FOCUS_RING} ${
                            active
                              ? 'bg-[#e8c982]/24 text-[#fcf0cf]'
                              : 'text-[#d5dceb]/75 hover:text-[#f8f5ec]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                  <span className="font-semibold text-[#e8c982]">封魔悬赏</span>
                  <span className="tabular">伤害 {formatNumber(sealState.dailyDamageTotal)}</span>
                  <span className="tabular">余 {sealDailyRemain}/{sealState.challengesLimit}</span>
                </div>

                <div className="flex items-center gap-2">
                  {/* 1/2/3 难度波次分段切换器（恢复精英与英雄难度，仅单人模式） */}
                  {sealMode === 'solo' ? (
                  <div
                    role="group"
                    aria-label="封魔波次难度"
                    className="inline-flex items-center rounded-full bg-ink-950/55 p-0.5 ring-1 ring-[#ecd9ad]/24"
                  >
                    {(
                      [
                        { wave: 1 as const, label: '普通' },
                        { wave: 2 as const, label: '精英' },
                        { wave: 3 as const, label: '英雄' },
                      ] as const
                    ).map((opt) => {
                      const active = selectedWave === opt.wave;
                      return (
                        <button
                          key={opt.wave}
                          type="button"
                          aria-pressed={active}
                          data-testid={`p7-seal-wave-${opt.wave}`}
                          onClick={() => setSelectedWave(opt.wave)}
                          className={`min-h-[44px] rounded-full px-3 text-[12px] font-semibold ${D9_TRANSITION} ${FOCUS_RING} ${
                            active
                              ? 'bg-[#e8c982]/24 text-[#fcf0cf]'
                              : 'text-[#d5dceb]/75 hover:text-[#f8f5ec]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                  ) : null}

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
                    助威 {sealState.inspireStacks}/{sealState.inspireMaxStacks}
                  </SecondaryActionButton>
                </div>
              </div>

              {sealMode === 'team' ? (
                <SealDevilGroupPanel
                  bosses={sealState.bosses}
                  onPlayerState={applySnapshot}
                  onBattle={handleSealGroupBattle}
                  onStateRefresh={refreshSealStateSilently}
                />
              ) : (
              <>
              <div className="grid min-h-0 flex-1 grid-cols-3 gap-3">
                {sealState.bosses.slice(0, 3).map((boss) => {
                  const wave =
                    boss.waves.find((item) => item.waveIndex === selectedWave) ?? boss.waves[0];
                  if (!wave) return null;
                  const avatar = getHeroAvatarUrl(boss.bossHeroId);
                  return (
                    <article
                      key={boss.id}
                      data-testid={`p7-seal-boss-${boss.id}`}
                      className="relative flex min-h-0 flex-col overflow-hidden rounded-[24px] bg-[radial-gradient(circle_at_50%_8%,rgba(214,85,65,0.28),rgba(13,23,40,0.58)_52%,rgba(5,11,24,0.82)_100%)]"
                    >
                      <div className="relative min-h-0 flex-1 overflow-hidden">
                        {avatar ? (
                          <img
                            src={avatar}
                            alt={boss.bossName}
                            loading="lazy"
                            draggable={false}
                            className="absolute inset-x-0 bottom-0 mx-auto h-[112%] max-h-[200px] w-auto object-contain object-bottom drop-shadow-[0_12px_22px_rgba(3,8,18,0.6)]"
                          />
                        ) : (
                          <div className="absolute inset-0 flex items-center justify-center font-display text-[56px] font-semibold text-[#e8c982]/70">
                            {boss.bossName.slice(0, 1)}
                          </div>
                        )}
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-0 bg-gradient-to-b from-ink-950/50 via-transparent to-ink-950/86"
                        />
                        <div className="pointer-events-none absolute left-3 top-2">
                          <div className="font-display text-[18px] font-semibold text-[#fcf0cf]">
                            {boss.name}
                          </div>
                          <div className="text-[12px] text-[#e8c982]">
                            {boss.bossName} · {DIFFICULTY_TEXT[wave.difficulty]}
                          </div>
                        </div>
                        <span className="absolute right-2 top-2 rounded-full bg-ink-950/62 px-2 py-1 text-[12px] tabular-nums text-[#d5dceb]">
                          余 {sealDailyRemain}/{sealState.challengesLimit}
                        </span>
                      </div>
                      <div className="shrink-0 px-3 pb-2.5">
                        <div className="truncate text-[12px] text-[#d5dceb]/80">
                          奖励 {wave.clearRewards.slice(0, 2).map(formatReward).join(' · ')}
                        </div>
                        <div className="mt-1 flex items-center justify-between gap-2">
                          <span className="text-[12px] tabular-nums text-[#5ec4b6]">
                            战力 {formatNumber(wave.recommendedPower)}
                          </span>
                          <SealButton
                            variant="secondary"
                            loading={busyKey === 'seal:challenge'}
                            disabled={!boss.unlocked || sealDailyRemain <= 0 || busyKey !== null}
                            onClick={() => handleSealTargetChallenge(boss, wave)}
                            className="min-w-[94px] px-3"
                          >
                            直接讨伐
                          </SealButton>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>

              <div className="scrollbar-none flex shrink-0 gap-1 overflow-x-auto">
                {sealState.damageTiers.map((tier) => {
                  const canClaim = tier.reached && !tier.claimed;
                  return (
                    <button
                      key={tier.id}
                      type="button"
                      disabled={!canClaim || busyKey !== null}
                      onClick={() => handleSealClaim(tier.id)}
                      data-testid={`p7-seal-tier-${tier.id}`}
                      className={`min-h-[44px] shrink-0 rounded-full px-3 text-[12px] tabular-nums ${
                        tier.claimed
                          ? 'text-[#93ebd5]/65'
                          : canClaim
                            ? 'bg-[#e8c982]/18 text-[#e8c982]'
                            : 'text-[#d5dceb]/65'
                      } ${FOCUS_RING}`}
                    >
                      {formatNumber(tier.minDamage)} · {tier.claimed ? '已领' : canClaim ? '可领' : tier.label}
                    </button>
                  );
                })}
              </div>
              </>
              )}
            </div>
          ) : null}

          {/* ============================================================== */}
          {/* 页签 3：精英试炼（全量关卡横向卡片带，不硬截前 3 关）               */}
          {/* ============================================================== */}
          {tab === 'trials' && trialsState ? (
            <div className="flex min-h-0 w-full flex-col gap-2 overflow-hidden px-3 py-2">
              <div className="flex shrink-0 items-center gap-1">
                {(
                  [
                    { key: 'ALL', label: '全部悬赏' },
                    { key: 'ELITE', label: '精英' },
                    { key: 'HERO', label: '英雄' },
                  ] as const
                ).map((category) => {
                  const active = trialFilter === category.key;
                  return (
                    <button
                      key={category.key}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setTrialFilter(category.key)}
                      className={`min-h-[44px] rounded-full px-3 text-[12px] font-semibold ${
                        active
                          ? 'bg-[#e8c982]/18 text-[#e8c982]'
                          : 'text-[#d5dceb]/70 hover:bg-white/[0.06]'
                      } ${FOCUS_RING}`}
                    >
                      {category.label}
                    </button>
                  );
                })}
                <span className="ml-auto text-[12px] text-[#d5dceb]/70">
                  共 {filteredTrials.length} 关 · 每日 0 点重置
                </span>
              </div>

              <div className="thin-scroll flex min-h-0 flex-1 gap-3 overflow-x-auto pb-1">
                {filteredTrials.map((trial) => {
                  const remain = Math.max(0, trial.dailyLimit - trial.dailyUsed);
                  const avatar = getHeroAvatarUrl(trial.bossHeroId);
                  return (
                    <article
                      key={trial.id}
                      data-testid={`p7-trial-${trial.id}`}
                      className="relative flex min-h-0 w-[calc((100%_-_24px)/3)] min-w-[248px] shrink-0 flex-col overflow-hidden rounded-[24px] bg-[radial-gradient(circle_at_50%_8%,rgba(94,196,182,0.28),rgba(13,23,40,0.58)_52%,rgba(5,11,24,0.82)_100%)]"
                    >
                      <div className="relative min-h-0 flex-1 overflow-hidden">
                        {avatar ? (
                          <img
                            src={avatar}
                            alt={trial.bossName}
                            loading="lazy"
                            draggable={false}
                            className="absolute inset-x-0 bottom-0 mx-auto h-[112%] max-h-[200px] w-auto object-contain object-bottom drop-shadow-[0_12px_22px_rgba(3,8,18,0.6)]"
                          />
                        ) : (
                          <div className="absolute inset-0 flex items-center justify-center font-display text-[56px] font-semibold text-[#e8c982]/70">
                            {trial.bossName.slice(0, 1)}
                          </div>
                        )}
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-0 bg-gradient-to-b from-ink-950/46 via-transparent to-ink-950/88"
                        />
                        <div className="pointer-events-none absolute left-3 top-2">
                          <div className="font-display text-[18px] font-semibold text-[#fcf0cf]">
                            {trial.name}
                          </div>
                          <div className="text-[12px] text-[#e8c982]">
                            {trial.bossName} · {DIFFICULTY_TEXT[trial.difficulty]}
                          </div>
                        </div>
                        <span
                          className={`absolute right-2 top-2 rounded-full bg-ink-950/64 px-2 py-1 text-[12px] tabular-nums ${
                            remain > 0 ? 'text-[#5ec4b6]' : 'text-[#e05a47]'
                          }`}
                        >
                          余 {remain}/{trial.dailyLimit}
                        </span>
                      </div>
                      <div className="shrink-0 px-3 pb-2.5">
                        <div className="truncate text-[12px] text-[#d5dceb]/80">
                          奖励 {trial.clearRewards.slice(0, 2).map(formatReward).join(' · ')}
                        </div>
                        <div className="mt-1 flex items-center justify-between gap-2">
                          <span className="truncate text-[12px] tabular-nums text-[#5ec4b6]">
                            Lv.{trial.recommendedLevel} · 战力 {formatNumber(trial.recommendedPower)}
                          </span>
                          <SealButton
                            variant="secondary"
                            loading={busyKey === 'trial:challenge'}
                            disabled={remain <= 0 || playerStamina < trial.staminaCost || busyKey !== null}
                            onClick={() => handleTrialTargetChallenge(trial)}
                            className="min-w-[94px] shrink-0 px-3"
                          >
                            直接开战
                          </SealButton>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}
