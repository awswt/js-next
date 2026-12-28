/**
 * Wave 6A · T6A-4 神格采矿面板。
 * embedded=true 时仅渲染内部内容（供封神榜页签内嵌），否则用 StageShell 包裹为独立弹窗。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  DivinityBattleResponse,
  DivinityHarvestResponse,
  DivinityStateResponse,
} from '@js/shared';
import { divinityApi } from '../../../net/divinity-api';
import { ApiClientError } from '../../../net/http';
import { usePlayerStore } from '../../../stores/player-store';
import { useUiStore } from '../../../stores/ui-store';
import { SealButton, StageShell } from '../../kit';
import { openReportReplay } from '../wp15/Wp15Shared';
import { DivinityMineView } from './DivinityMineView';

export { DivinityMineView } from './DivinityMineView';
export type { DivinityMineViewProps } from './DivinityMineView';

export interface DivinityMinePanelProps {
  onClose?: () => void;
  embedded?: boolean;
}

export function DivinityMinePanel({ onClose, embedded = false }: DivinityMinePanelProps) {
  const closeModal = useUiStore((state) => state.closeModal);
  const pushToast = useUiStore((state) => state.pushToast);
  const snapshot = usePlayerStore((state) => state.snapshot);
  const fetchState = usePlayerStore((state) => state.fetchState);

  const [state, setState] = useState<DivinityStateResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [lastBattle, setLastBattle] = useState<DivinityBattleResponse | null>(null);
  const [lastHarvest, setLastHarvest] = useState<DivinityHarvestResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [localCooldownMs, setLocalCooldownMs] = useState(0);
  const cooldownDeadlineRef = useRef(0);
  const previousCooldownRef = useRef(0);

  const syncCooldownFromServer = useCallback((remainingMs: number) => {
    const clamped = Math.max(0, remainingMs);
    cooldownDeadlineRef.current = clamped > 0 ? Date.now() + clamped : 0;
    setLocalCooldownMs(clamped);
  }, []);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const next = await divinityApi.state();
      setState(next);
      syncCooldownFromServer(next.cooldownRemainingMs);
      return next;
    } catch {
      setFailed(true);
      return null;
    }
  }, [syncCooldownFromServer]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (localCooldownMs <= 0) return;
    const syncRemaining = () => {
      const nextRemaining =
        cooldownDeadlineRef.current > 0
          ? Math.max(0, cooldownDeadlineRef.current - Date.now())
          : 0;
      setLocalCooldownMs(nextRemaining);
    };
    const timer = window.setInterval(syncRemaining, 1000);
    document.addEventListener('visibilitychange', syncRemaining);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', syncRemaining);
    };
  }, [localCooldownMs > 0]);

  useEffect(() => {
    if (previousCooldownRef.current > 0 && localCooldownMs === 0) {
      void load();
    }
    previousCooldownRef.current = localCooldownMs;
  }, [localCooldownMs, load]);

  const run = useCallback(
    async (key: string, fn: () => Promise<void>) => {
      if (busyKey) return;
      setBusyKey(key);
      setError(null);
      try {
        await fn();
      } catch (caught) {
        const message =
          caught instanceof ApiClientError
            ? caught.message
            : caught instanceof Error
              ? caught.message
              : '操作未完成，请稍后重试';
        setError(message);
        await load();
      } finally {
        setBusyKey(null);
      }
    },
    [busyKey, load],
  );

  const handleHarvest = (harvestTimes: 1 | 2 | 3) =>
    void run(`harvest:${harvestTimes}`, async () => {
      const res = await divinityApi.harvest(harvestTimes);
      setLastHarvest(res);
      setLastBattle(null);
      setState(res.state);
      syncCooldownFromServer(res.state.cooldownRemainingMs);
      void fetchState({ silent: true });
      pushToast({
        tone: 'reward',
        title: `收获铭石 +${res.stoneOutput}`,
        message:
          res.goldConsume > 0
            ? `消耗元宝 ${res.goldConsume}，今日剩余 ${res.state.harvestRemaining} 次`
            : `免费档位，今日剩余 ${res.state.harvestRemaining} 次`,
      });
    });

  const handleBattle = (guardSlot: number) =>
    void run(`battle:${guardSlot}`, async () => {
      const res = await divinityApi.battle(guardSlot);
      setLastBattle(res);
      setLastHarvest(null);
      setState(res.state);
      syncCooldownFromServer(res.state.cooldownRemainingMs);
      void fetchState({ silent: true });
      pushToast(
        res.won
          ? {
              tone: 'reward',
              title: `守军已击败 · 铭石 +${res.stoneGained}`,
              message: res.killall
                ? '已全清守军，矿脉等级 +5 生效'
                : `共 ${res.battleReport.summary.roundsPlayed} 回合取胜`,
            }
          : {
              tone: 'error',
              title: '挑战失利',
              message: `休整 ${Math.round(res.cooldownMs / 1000)} 秒后可再次挑战`,
            },
      );
    });

  const handleReplay = useCallback((battle: DivinityBattleResponse) => {
    openReportReplay(battle.battleReport, {
      won: battle.won,
      source: 'world',
      title: '神格秘境守军挑战',
      opponentName: `矿脉守军 #${battle.slotIndex + 1}`,
      chapterName: '神格秘境 · 采矿',
      chapter: null,
      rewards: battle.rewards,
    });
  }, []);

  const content = state ? (
    <DivinityMineView
      state={state}
      onHarvest={handleHarvest}
      onBattle={handleBattle}
      onReplay={handleReplay}
      lastBattle={lastBattle}
      lastHarvest={lastHarvest}
      busyKey={busyKey}
      cooldownRemainingMs={localCooldownMs}
      gold={snapshot?.player.gold}
      embedded={embedded}
      error={error}
      onRetry={() => void load()}
    />
  ) : (
    <div className="flex h-full flex-col items-center justify-center gap-3">
      <p className={`text-[14px] ${failed ? 'text-cinnabar-400' : 'text-mist-300'}`}>
        {failed ? '神格秘境数据读取失败' : '正在探查神格矿脉…'}
      </p>
      {failed ? (
        <SealButton variant="secondary" onClick={() => void load()}>
          重新读取
        </SealButton>
      ) : null}
    </div>
  );

  if (embedded) {
    return <div data-testid="divinity-mine-panel" className="h-full w-full">{content}</div>;
  }

  return (
    <div data-testid="divinity-mine-panel" className="h-full w-full">
      <StageShell
        title="神格秘境 · 采矿"
        subtitle="挑战守军赢取铭石，收获铭石补给神格槽升级"
        onClose={() => (onClose ? onClose() : closeModal())}
      >
        {content}
      </StageShell>
    </div>
  );
}
