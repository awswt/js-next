/**
 * 62 校场夺帅（公平 Draft PvP）面板。
 * ref: PHASE-7-TASK-LIST.md §六 T7-D1 §8（行 6034-6120）
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BattleReportSchema, type DraftPlacementItem, type DraftSessionView } from '@js/shared';
import { errorMessage, makeRequestId, openReportReplay } from '../panels/wp15/Wp15Shared';
import { wp15SocialApi } from '../../net/wp15-social-api';
import { draftDuelApi } from '../../net/wave7-draft-duel-api';
import { FOCUS_RING } from '../lib/styles';

type DraftFormationId = '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8';
const DRAFT_FORMATIONS: ReadonlyArray<{ id: DraftFormationId; name: string }> = [
  { id: '1', name: '天覆阵' },
  { id: '2', name: '鸟翔阵' },
  { id: '3', name: '地载阵' },
  { id: '4', name: '蛇蟠阵' },
  { id: '5', name: '风扬阵' },
  { id: '6', name: '龙飞阵' },
  { id: '7', name: '虎翼阵' },
  { id: '8', name: '云垂阵' },
];

const SLOT_LABELS: Record<number, string> = { 0: '前位', 1: '中位', 3: '后位' };

export function DraftDuelSection({ initialView = null }: { initialView?: DraftSessionView | null } = {}) {
  const [view, setView] = useState<DraftSessionView | null>(initialView);
  const [nickname, setNickname] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [placementOrder, setPlacementOrder] = useState<string[]>([]);
  const [selectedSlotIdx, setSelectedSlotIdx] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const placementSyncedFor = useRef<string>('');

  const applyView = useCallback((next: DraftSessionView | null) => {
    setView(next);
    setError(null);
  }, []);

  const refreshCurrent = useCallback(async () => {
    try {
      const current = await draftDuelApi.current();
      if (current.active) applyView(current.active);
    } catch {
      /* 轮询失败静默，避免打扰操作 */
    }
  }, [applyView]);

  useEffect(() => {
    if (!initialView) void refreshCurrent();
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
      void refreshCurrent();
    }, 2500);
    return () => window.clearInterval(timer);
  }, [refreshCurrent, initialView]);

  useEffect(() => {
    if (!view) return;
    setNowMs(Date.now());
  }, [view]);

  useEffect(() => {
    if (!view || view.status !== 'SET_FORMATION') return;
    if (placementSyncedFor.current === view.id + ':' + view.myPlacement.map((p) => p.presetGeneralId).join(',')) return;
    placementSyncedFor.current = view.id + ':' + view.myPlacement.map((p) => p.presetGeneralId).join(',');
    const sorted = [...view.myPlacement].sort((a, b) => a.slot - b.slot);
    if (sorted.length > 0) setPlacementOrder(sorted.map((p) => String(p.presetGeneralId)));
  }, [view]);

  const poolById = useMemo(() => {
    const map = new Map<number, { name: string; pickedBy: string }>();
    for (const item of view?.pool ?? []) map.set(item.id, { name: item.name, pickedBy: item.pickedBy });
    return map;
  }, [view]);

  const countdown = view ? Math.max(0, view.remainingSec - Math.max(0, Math.floor((nowMs - view.now) / 1000))) : 0;

  const run = async (fn: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const handleInvite = () => {
    const name = nickname.trim();
    if (!name) {
      setError('请输入对方昵称');
      return;
    }
    void run(async () => {
      const res = await draftDuelApi.invite({ name, requestId: makeRequestId('draft') });
      setMessage(res.message);
      if (res.session) applyView(res.session);
    });
  };

  const handleOrder = (order: 1 | 2) => {
    if (!view) return;
    void run(async () => {
      const res = await draftDuelApi.order(view.id, {
        requestId: makeRequestId('draft'),
        order,
        expectedVersion: view.version,
      });
      applyView(res.session);
      setMessage('已提交先后手意愿，等待对方选择');
    });
  };

  const handlePick = (presetId: number) => {
    if (!view) return;
    const item = poolById.get(presetId);
    if (item && item.pickedBy !== 'NONE') {
      setMessage('该武将已被选用，请选择其他武将');
      return;
    }
    if (!view.isMyTurn) {
      setMessage('当前为对方选将回合，请等待对方选择');
      return;
    }
    void run(async () => {
      const res = await draftDuelApi.pickHero(view.id, {
        requestId: makeRequestId('draft'),
        pickIndex: presetId,
        expectedVersion: view.version,
      });
      applyView(res.session);
    });
  };

  const handlePickFormation = (formationId: DraftFormationId) => {
    if (!view) return;
    void run(async () => {
      const res = await draftDuelApi.pickFormation(view.id, {
        requestId: makeRequestId('draft'),
        formationId,
        expectedVersion: view.version,
      });
      applyView(res.session);
    });
  };

  const handleSlotClick = (idx: number) => {
    if (selectedSlotIdx === null) {
      setSelectedSlotIdx(idx);
      return;
    }
    if (selectedSlotIdx === idx) {
      setSelectedSlotIdx(null);
      return;
    }
    setPlacementOrder((prev) => {
      const next = [...prev];
      const tmp = next[idx]!;
      next[idx] = next[selectedSlotIdx]!;
      next[selectedSlotIdx] = tmp;
      return next;
    });
    setSelectedSlotIdx(null);
  };

  const handlePlace = () => {
    if (!view) return;
    void run(async () => {
      const items: DraftPlacementItem[] = view.myPlacement.length > 0
        ? view.myPlacement
        : [...placementOrder].map((id, i) => ({ presetGeneralId: Number(id), slot: [0, 1, 3][i] ?? i }));
      const baseSorted = [...items].sort((a, b) => a.slot - b.slot);
      const slots = baseSorted.map((x) => x.slot);
      const order = placementOrder.length > 0 ? placementOrder : displayOrder;
      const assignments: DraftPlacementItem[] = order.map((id, i) => ({
        presetGeneralId: Number(id),
        slot: slots[i] ?? i,
      }));
      const res = await draftDuelApi.place(view.id, {
        requestId: makeRequestId('draft'),
        assignments,
        expectedVersion: view.version,
      });
      applyView(res.session);
    });
  };

  const handleReplay = () => {
    if (!view || !view.myReplayId) return;
    void (async () => {
      try {
        const res = await wp15SocialApi.viewReport(view.myReplayId);
        if (res.report) {
          const parsed = BattleReportSchema.parse(res.report);
          openReportReplay(parsed, {
            won: view.iWon,
            title: '校场夺帅 · 战斗回放',
            opponentName: view.opponentName,
            source: 'pvp',
          });
        }
      } catch (caught) {
        setError(errorMessage(caught));
      }
    })();
  };

  const handleCancel = () => {
    if (!view) return;
    void run(async () => {
      const next = await draftDuelApi.cancel(view.id, {
        requestId: makeRequestId('draft'),
        expectedVersion: view.version,
      });
      applyView(next);
      setMessage('切磋已取消');
    });
  };

  const handleAccept = () => {
    if (!view) return;
    void run(async () => {
      const next = await draftDuelApi.accept(view.id, {
        requestId: makeRequestId('draft'),
        expectedVersion: view.version,
      });
      applyView(next);
    });
  };

  const cardCls = 'rounded-2xl border border-gold-300/20 bg-ink-900/70 p-4';
  const btnCls = `inline-flex min-h-[44px] items-center justify-center rounded-xl border border-gold-300/40 bg-gold-500/15 px-4 text-[13px] font-semibold text-gold-100 disabled:opacity-40 ${FOCUS_RING}`;
  const displayOrder =
    placementOrder.length > 0
      ? placementOrder
      : [...(view?.myPlacement ?? [])].sort((a, b) => a.slot - b.slot).map((p) => String(p.presetGeneralId));

  return (
    <section data-testid="draft-duel-section" className="space-y-3 text-mist-100">
      <div className={cardCls}>
        <h3 className="mb-1 font-display text-[16px] font-semibold text-gold-200">校场夺帅 · 公平夺将</h3>
        <p className="text-[12px] text-mist-400">
          双方从 81 名预设武将池中按 1-2-2-1 顺序轮流选将，各取 3 将后选阵型、布阵并自动开战。
        </p>
      </div>

      {message ? (
        <div data-testid="draft-message" className="rounded-xl border border-sky-300/25 bg-sky-500/10 px-3 py-2 text-[12px] text-sky-100">
          {message}
        </div>
      ) : null}
      {error ? (
        <div data-testid="draft-error" role="alert" className="rounded-xl border border-rose-300/30 bg-rose-500/10 px-3 py-2 text-[12px] text-rose-100">
          {error}
        </div>
      ) : null}

      {!view ? (
        <div className={cardCls}>
          <label className="mb-1 block text-[12px] text-mist-300" htmlFor="draft-nickname">
            对方昵称
          </label>
          <input
            id="draft-nickname"
            data-testid="draft-nickname-input"
            value={nickname}
            onChange={(e) => setNickname(e.target.value)}
            placeholder="输入对方昵称或玩家ID"
            className="mb-3 min-h-[44px] w-full rounded-xl border border-gold-300/25 bg-ink-950/70 px-3 text-[13px] text-mist-100"
          />
          <button type="button" data-testid="draft-invite-submit" disabled={busy} onClick={handleInvite} className={btnCls}>
            发起夺帅邀请
          </button>
        </div>
      ) : null}

      {view?.status === 'INVITED' ? (
        <div className={cardCls} data-testid="draft-status-invited">
          <p className="text-[13px] text-gold-100">等待对方接受（剩余 {countdown} 秒）</p>
          {view.mySide === 'GUEST' ? (
            <div className="mt-3 flex gap-2">
              <button type="button" data-testid="draft-accept-btn" disabled={busy} onClick={handleAccept} className={btnCls}>
                接受应战
              </button>
              <button type="button" data-testid="draft-cancel-btn" disabled={busy} onClick={handleCancel} className={btnCls}>
                婉拒
              </button>
            </div>
          ) : (
            <button type="button" data-testid="draft-cancel-btn" disabled={busy} onClick={handleCancel} className={`${btnCls} mt-3`}>
              取消邀请
            </button>
          )}
        </div>
      ) : null}

      {view?.status === 'SELECT_ORDER' ? (
        <div className={cardCls} data-testid="draft-status-order">
          <p className="mb-2 text-[13px] text-gold-100">选择先后手（剩余 {countdown} 秒）</p>
          {view.myOrderWish > 0 ? (
            <p className="text-[12px] text-mist-300">已提交意愿，等待对方选择先后手…</p>
          ) : (
            <div className="flex gap-2">
              <button type="button" data-testid="draft-order-first" disabled={busy} onClick={() => handleOrder(1)} className={btnCls}>
                抢先手
              </button>
              <button type="button" data-testid="draft-order-second" disabled={busy} onClick={() => handleOrder(2)} className={btnCls}>
                选后手
              </button>
            </div>
          )}
        </div>
      ) : null}

      {view?.status === 'PICK_HERO' ? (
        <div className={cardCls} data-testid="draft-status-pick-hero">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[13px] text-gold-100">
              {view.isMyTurn ? '轮到你选将' : '等待对方选将'}（剩余 {countdown} 秒）
            </span>
            <span className="text-[12px] text-mist-400">
              我方已选 {view.myPicks.length}/3 · 对方已选 {view.opponentPicks.length}/3
            </span>
          </div>
          <div className="grid max-h-[300px] grid-cols-4 gap-2 overflow-y-auto pr-1 sm:grid-cols-6">
            {view.pool.map((item) => {
              const taken = item.pickedBy !== 'NONE';
              return (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`draft-pool-card-${item.id}`}
                  onClick={() => handlePick(item.id)}
                  className={`min-h-[44px] rounded-lg border px-1 py-2 text-[12px] ${
                    taken
                      ? 'border-mist-600/30 bg-ink-950/60 text-mist-500'
                      : 'border-gold-300/25 bg-ink-950/70 text-mist-100 hover:border-gold-300/60'
                  }`}
                >
                  {item.name}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      {view?.status === 'PICK_FORMATION' ? (
        <div className={cardCls} data-testid="draft-status-pick-formation">
          <p className="mb-2 text-[13px] text-gold-100">
            选择阵型（剩余 {countdown} 秒）{view.myFormationId ? ' · 已选' : ''}
          </p>
          <div className="grid grid-cols-4 gap-2">
            {DRAFT_FORMATIONS.map((f) => (
              <button
                key={f.id}
                type="button"
                data-testid={`draft-formation-${f.id}`}
                disabled={busy}
                onClick={() => handlePickFormation(f.id)}
                className={`${btnCls} ${view.myFormationId === f.id ? 'border-gold-300 bg-gold-500/30' : ''}`}
              >
                {f.name}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {view?.status === 'SET_FORMATION' ? (
        <div className={cardCls} data-testid="draft-status-set-formation">
          <p className="mb-2 text-[13px] text-gold-100">调整站位并确认布阵（剩余 {countdown} 秒）</p>
          <div className="mb-3 grid grid-cols-3 gap-2">
            {displayOrder.map((id, idx) => (
              <button
                key={`${id}-${idx}`}
                type="button"
                data-testid={`draft-slot-${idx}`}
                onClick={() => handleSlotClick(idx)}
                className={`min-h-[64px] rounded-xl border px-2 py-2 text-[13px] ${
                  selectedSlotIdx === idx
                    ? 'border-gold-300 bg-gold-500/25 text-gold-100'
                    : 'border-gold-300/20 bg-ink-950/70 text-mist-100'
                }`}
              >
                <span className="block text-[11px] text-mist-400">{SLOT_LABELS[[0, 1, 3][idx] ?? idx] ?? `位置${idx + 1}`}</span>
                <span className="font-semibold">{poolById.get(Number(id))?.name ?? `武将${id}`}</span>
              </button>
            ))}
          </div>
          {view.opponentPlacementSubmitted || view.myPlacement.length > 0 ? (
            <p className="mb-2 text-[12px] text-mist-400">
              {view.myPlacement.length > 0 ? '我方已确认布阵，' : ''}
              {view.opponentPlacementSubmitted ? '对方已布阵' : '等待对方布阵'}
            </p>
          ) : null}
          <button type="button" data-testid="draft-place-confirm" disabled={busy} onClick={handlePlace} className={btnCls}>
            确认布阵
          </button>
        </div>
      ) : null}

      {view?.status === 'FIGHT' ? (
        <div className={cardCls} data-testid="draft-status-fight">
          <p data-testid="draft-result-banner" className="mb-3 font-display text-[15px] font-semibold text-gold-200">
            {view.resultBanner}
          </p>
          <button type="button" data-testid="draft-replay-btn" onClick={handleReplay} className={btnCls}>
            观看完整战斗回放
          </button>
        </div>
      ) : null}

      {view?.status === 'CANCELED' ? (
        <div className={cardCls} data-testid="draft-status-canceled">
          <p className="mb-2 text-[13px] text-mist-300">{view.cancelReason || '切磋已取消'}</p>
          <button type="button" data-testid="draft-back-btn" onClick={() => applyView(null)} className={btnCls}>
            返回重新邀请
          </button>
        </div>
      ) : null}
    </section>
  );
}
