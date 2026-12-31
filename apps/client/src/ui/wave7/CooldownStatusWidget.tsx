/**
 * 阶段 7 · T7-A1 01 战斗冷却 UI：右上角倒计时胶囊 + 冷却详情/元宝清除弹窗。
 * 状态一律由服务端 /cooldowns 返回；前端只负责展示、轮询与发起清除意图。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Clock } from 'lucide-react';
import type {
  Wave7CooldownClearResponse,
  Wave7CooldownItem,
  Wave7CooldownListResponse,
} from '@js/shared';
import { wave7CooldownsApi } from '../../net/wave7-cooldowns-api';
import { useAuthStore } from '../../stores/auth-store';
import { usePlayerStore } from '../../stores/player-store';
import { useUiStore } from '../../stores/ui-store';
import { FOCUS_RING } from '../lib/styles';
import { Wave7Dialog } from './Wave7Dialog';
import { useWave7aUiStore } from './wave7a-ui-store';

export function formatCooldownClock(totalSeconds: number): string {
  const sec = Math.max(0, Math.floor(totalSeconds));
  const mm = Math.floor(sec / 60);
  const ss = sec % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

export function generateCooldownRequestId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `cd-${Date.now().toString(36)}-${rand}`;
}

/** 纯展示：指定项当前剩余秒数（按拉取时刻的 remainingSec 做本地每秒递减）。 */
export function remainingAt(item: Wave7CooldownItem, elapsedMs: number): number {
  if (!item.inCd) return 0;
  return Math.max(0, Math.ceil(item.remainingSec - elapsedMs / 1000));
}

interface ClearDeps {
  clear: typeof wave7CooldownsApi.clear;
  requestId: string;
  pushToast: (toast: { tone: 'success' | 'error'; title: string; message: string }) => unknown;
  refreshPlayer: () => unknown;
}

/**
 * 清除冷却的控制器（组件按钮点击与服务端交互的唯一入口，便于无 DOM 环境下验收真实接线逻辑）。
 */
export async function performCooldownClear(
  cooldownId: Wave7CooldownClearResponse['cooldownId'],
  deps: Partial<ClearDeps> = {},
): Promise<Wave7CooldownClearResponse> {
  const resolved: ClearDeps = {
    clear: deps.clear ?? wave7CooldownsApi.clear,
    requestId: deps.requestId ?? generateCooldownRequestId(),
    pushToast: deps.pushToast ?? useUiStore.getState().pushToast,
    refreshPlayer:
      deps.refreshPlayer ?? (() => usePlayerStore.getState().fetchState({ silent: true })),
  };
  const resp = await resolved.clear({ cooldownId, requestId: resolved.requestId });
  if (resp.cleared) {
    resolved.pushToast({
      tone: 'success',
      title: '冷却已清除',
      message: `消耗 ${resp.goldConsume} 元宝`,
    });
    void resolved.refreshPlayer();
  }
  return resp;
}

interface CooldownListProps {
  readonly list: Wave7CooldownListResponse;
  readonly elapsedMs?: number;
  readonly busyId?: number | null;
  readonly onClear?: (cooldownId: Wave7CooldownItem['cooldownId']) => void;
}

/** 冷却详情列表（胶囊弹窗与菜单兜底弹窗共用）。 */
export function CooldownPanelContent({ list, elapsedMs = 0, busyId = null, onClear }: CooldownListProps) {
  return (
    <div className="flex flex-col gap-2.5">
      <p className="text-[12px] text-mist-300">
        冷却与连败累计由服务端权威记录；元宝清除只清除冷却时间，不清除累计计数。
      </p>
      {list.items.map((item) => {
        const remain = remainingAt(item, elapsedMs);
        const inCd = item.inCd && remain > 0;
        const canClear = inCd && item.clearable;
        return (
          <div
            key={item.cooldownId}
            data-testid={`cooldown-item-${item.cooldownId}`}
            className="rounded-xl border border-gold-300/20 bg-ink-900/70 px-3 py-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="font-display text-[14px] font-semibold text-gold-100">{item.desc}</span>
                <span
                  data-testid={`cooldown-state-${item.cooldownId}`}
                  className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                    inCd ? 'bg-cinnabar-500/20 text-cinnabar-200' : 'bg-emerald-500/15 text-emerald-200'
                  }`}
                >
                  {inCd ? `冷却中 剩余 ${formatCooldownClock(remain)}` : '状态正常'}
                </span>
              </div>
              <span className="text-[11px] text-mist-400">累计计数 {item.failCount}</span>
            </div>
            {item.failThreshold > 0 ? (
              <p className="mt-1 text-[11px] text-mist-400">
                连续失败达 {item.failThreshold} 次将触发冷却，每日 5:00 重置累计次数
              </p>
            ) : null}
            <div className="mt-2 flex min-h-[44px] items-center justify-end">
              {canClear ? (
                <button
                  type="button"
                  data-testid={`cooldown-clear-btn-${item.cooldownId}`}
                  disabled={busyId === item.cooldownId}
                  onClick={() => onClear?.(item.cooldownId)}
                  className={`inline-flex min-h-[44px] items-center justify-center rounded-xl border border-gold-300/50 bg-gold-500/20 px-3 py-2 text-[12px] font-semibold text-gold-100 active:opacity-80 disabled:opacity-50 ${FOCUS_RING}`}
                >
                  {busyId === item.cooldownId
                    ? '清除中…'
                    : `花 ${item.clearGoldCost} 元宝立即清除`}
                </button>
              ) : inCd && !item.clearable ? (
                <span
                  data-testid={`cooldown-unclearable-${item.cooldownId}`}
                  className="text-[11px] text-mist-400"
                >
                  该冷却不可元宝清除，请稍候自然恢复
                </span>
              ) : (
                <span
                  data-testid={`cooldown-ready-${item.cooldownId}`}
                  className="text-[11px] text-mist-400"
                >
                  可正常挑战
                </span>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** 纯展示胶囊：只渲染有冷却的项的最小倒计时。 */
export function CooldownStatusPillView({
  items,
  elapsedMs = 0,
  onOpen,
}: {
  readonly items: readonly Wave7CooldownItem[];
  readonly elapsedMs?: number;
  readonly onOpen: () => void;
}) {
  const active = items.filter((item) => item.inCd && remainingAt(item, elapsedMs) > 0);
  if (active.length === 0) return null;
  const minRemain = Math.min(...active.map((item) => remainingAt(item, elapsedMs)));
  return (
    <button
      type="button"
      data-testid="cooldown-status-pill"
      onClick={onOpen}
      aria-label={`冷却中 ${active.length} 项，最近剩余 ${formatCooldownClock(minRemain)}`}
      className={`pointer-events-auto fixed right-3 top-24 z-[60] inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-cinnabar-400/50 bg-ink-950/85 px-3 py-2 text-[12px] font-semibold text-cinnabar-100 shadow-lg backdrop-blur-sm ${FOCUS_RING}`}
    >
      <Clock size={14} aria-hidden="true" />
      <span>冷却 {active.length} 项</span>
      <span className="tabular-nums">{formatCooldownClock(minRemain)}</span>
    </button>
  );
}

/**
 * 常驻冷却胶囊：每 15 秒轮询 /cooldowns（仅页面可见时），存在冷却时每秒本地递减显示。
 */
export function CooldownStatusPill() {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const openCooldownPanel = useWave7aUiStore((state) => state.openCooldownPanel);
  const [list, setList] = useState<Wave7CooldownListResponse | null>(null);
  const [fetchedAt, setFetchedAt] = useState(() => Date.now());
  const [nowMs, setNowMs] = useState(() => Date.now());

  const fetchList = useCallback(async () => {
    if (!useAuthStore.getState().isAuthenticated) return;
    try {
      const resp = await wave7CooldownsApi.list();
      setList(resp);
      setFetchedAt(Date.now());
      setNowMs(Date.now());
    } catch {
      // 网络失败保留上次展示，不打断主城体验
    }
  }, []);

  useEffect(() => {
    if (!isAuthenticated) {
      setList(null);
      return;
    }
    void fetchList();
    const id = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      void fetchList();
    }, 15_000);
    return () => clearInterval(id);
  }, [isAuthenticated, fetchList]);

  const hasActive = useMemo(
    () => Boolean(list?.items.some((item) => item.inCd && item.remainingSec > 0)),
    [list],
  );

  useEffect(() => {
    if (!hasActive) return;
    const id = setInterval(() => {
      setNowMs(Date.now());
      const ticked = Date.now();
      setList((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          items: prev.items.map((item) => {
            if (!item.inCd) return item;
            const remain = remainingAt(item, ticked - fetchedAt);
            if (remain > 0) return item;
            return { ...item, inCd: false, remainingSec: 0 };
          }),
        };
      });
    }, 1000);
    return () => clearInterval(id);
  }, [hasActive, fetchedAt]);

  if (!list) return null;
  return (
    <CooldownStatusPillView
      items={list.items}
      elapsedMs={nowMs - fetchedAt}
      onOpen={openCooldownPanel}
    />
  );
}

/** 冷却详情弹窗（胶囊与菜单兜底入口共用，打开时拉取最新列表）。 */
export function CooldownStatusDialog() {
  const closeCooldownPanel = useWave7aUiStore((state) => state.closeCooldownPanel);
  const pushToast = useUiStore((state) => state.pushToast);
  const [list, setList] = useState<Wave7CooldownListResponse | null>(null);
  const [fetchedAt, setFetchedAt] = useState(() => Date.now());
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [busyId, setBusyId] = useState<number | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      const resp = await wave7CooldownsApi.list();
      setList(resp);
      setFetchedAt(Date.now());
      setNowMs(Date.now());
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : '冷却信息读取失败');
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    if (!list?.items.some((item) => item.inCd && item.remainingSec > 0)) return;
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [list]);

  const handleClear = useCallback(
    async (cooldownId: Wave7CooldownItem['cooldownId']) => {
      setBusyId(cooldownId);
      setErrorText(null);
      try {
        await performCooldownClear(cooldownId, { pushToast });
        await reload();
      } catch (err) {
        const message = err instanceof Error ? err.message : '清除冷却失败';
        setErrorText(message);
        pushToast({ tone: 'error', title: '清除失败', message });
      } finally {
        setBusyId(null);
      }
    },
    [pushToast, reload],
  );

  return (
    <Wave7Dialog title="战斗与玩法冷却" testId="cooldown-panel-dialog" onClose={closeCooldownPanel}>
      {errorText ? (
        <p className="mb-2 rounded-lg border border-cinnabar-500/40 bg-cinnabar-500/10 px-3 py-2 text-[12px] text-cinnabar-200">
          {errorText}
        </p>
      ) : null}
      {list ? (
        <CooldownPanelContent
          list={list}
          elapsedMs={nowMs - fetchedAt}
          busyId={busyId}
          onClear={(id) => void handleClear(id)}
        />
      ) : (
        <p className="py-6 text-center text-[12px] text-mist-400">正在读取冷却信息…</p>
      )}
    </Wave7Dialog>
  );
}
