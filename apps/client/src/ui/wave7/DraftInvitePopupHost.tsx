/**
 * 62 校场夺帅 · 全局邀请弹窗宿主（即使受邀方不在预设面板也会弹出）。
 * ref: PHASE-7-TASK-LIST.md §六 T7-D1 §8.3（行 6068-6095）
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { DraftSessionView } from '@js/shared';

/** 纯判定：只有受邀方（GUEST）且状态为 INVITED 且未被婉拒关闭的同一会话才弹窗。 */
export function shouldShowDraftInvitePopup(active: DraftSessionView | null, dismissedId: string): boolean {
  return Boolean(active && active.status === 'INVITED' && active.mySide === 'GUEST' && active.id !== dismissedId);
}
import { draftDuelApi } from '../../net/wave7-draft-duel-api';
import { errorMessage, makeRequestId } from '../panels/wp15/Wp15Shared';
import { FOCUS_RING } from '../lib/styles';

export function DraftInvitePopupHost() {
  const [session, setSession] = useState<DraftSessionView | null>(null);
  const [busy, setBusy] = useState(false);
  const dismissedRef = useRef<string>('');

  const poll = useCallback(async () => {
    try {
      const res = await draftDuelApi.current();
      const active = res.active;
      if (active && shouldShowDraftInvitePopup(active, dismissedRef.current)) {
        setSession(active);
      } else if (active && (active.status !== 'INVITED' || active.mySide !== 'GUEST')) {
        setSession((prev) => (prev && prev.id === active.id ? null : prev));
      } else if (!active) {
        setSession((prev) => (prev && prev.id === dismissedRef.current ? null : prev));
      }
    } catch {
      /* 轮询容错 */
    }
  }, []);

  useEffect(() => {
    void poll();
    const timer = window.setInterval(() => void poll(), 3000);
    return () => window.clearInterval(timer);
  }, [poll]);

  if (!session) return null;

  const close = () => {
    dismissedRef.current = session.id;
    setSession(null);
  };

  const handleAccept = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await draftDuelApi.accept(session.id, { requestId: makeRequestId('draft'), expectedVersion: session.version });
      close();
    } catch (caught) {
      // 接受失败保留弹窗并提示
      window.alert(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const handleReject = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await draftDuelApi.cancel(session.id, { requestId: makeRequestId('draft'), expectedVersion: session.version });
      close();
    } catch {
      close();
    } finally {
      setBusy(false);
    }
  };

  const btnCls = `inline-flex min-h-[44px] items-center justify-center rounded-xl px-4 text-[13px] font-semibold ${FOCUS_RING}`;

  return (
    <div
      data-testid="draft-invite-popup"
      role="dialog"
      aria-modal="true"
      aria-label="校场夺帅邀请"
      className="pointer-events-auto fixed inset-0 z-[130] flex items-center justify-center bg-black/70 p-4"
    >
      <div className="w-full max-w-[360px] rounded-2xl border border-gold-300/40 bg-ink-900 p-5 text-mist-100 shadow-2xl">
        <h3 className="mb-2 font-display text-[16px] font-semibold text-gold-200">校场夺帅邀请</h3>
        <p className="mb-4 text-[13px] text-mist-300">
          {session.opponentName || '对方'} 邀请你进行校场夺帅切磋，是否接受应战？
        </p>
        <div className="flex gap-2">
          <button
            type="button"
            data-testid="draft-popup-accept"
            disabled={busy}
            onClick={() => void handleAccept()}
            className={`${btnCls} flex-1 border border-gold-300/50 bg-gold-500/20 text-gold-100`}
          >
            接受应战
          </button>
          <button
            type="button"
            data-testid="draft-popup-reject"
            disabled={busy}
            onClick={() => void handleReject()}
            className={`${btnCls} flex-1 border border-mist-500/30 bg-ink-800 text-mist-300`}
          >
            婉拒
          </button>
        </div>
      </div>
    </div>
  );
}

