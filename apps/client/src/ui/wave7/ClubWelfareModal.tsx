/**
 * Wave 7E-1 · T7-E71 俱乐部团购福利会面板。
 * 7 类福利页签（VIP / 明月仙子 / 紫护符 / 紫宝石 / 灵兽 / 灵气树 / 商铺），
 * 每类分「个人进阶福利」与「全服共享福利」两组档位；奖励数值与进度完全由服务端下发。
 * ref: 任务单 T7-E71 §3；packages/shared/src/formulas/wave7-club-groupon.ts
 */
import { useCallback, useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, RefreshCw } from 'lucide-react';
import {
  ClubGrouponClaimResponseSchema,
  ClubGrouponStateResponseSchema,
  clubSelfFailMessage,
  type ClubGrouponClaimResponse,
  type ClubGrouponItemView,
  type ClubGrouponStateResponse,
  type ClubGrouponTabView,
} from '@js/shared';
import { apiRequest } from '../../net/http';
import { usePlayerStore } from '../../stores/player-store';
import { FOCUS_RING } from '../lib/styles';
import { Wave7Dialog } from './Wave7Dialog';

/** 原版 71 团购福利会开启等级（与 wave7-club-groupon.json rules.minPlayerLevel 一致）。 */
export const CLUB_WELFARE_UNLOCK_LEVEL = 20;

/** 全服共享分组标题（ref: 任务单 T7-E71 §3 分组小标题）。 */
export const CLUB_SHARE_GROUP_TITLE = '全服共享福利（无个人门槛，全服进度达成即可领）';
/** 个人进阶分组标题。 */
export const CLUB_PERSONAL_GROUP_TITLE = '个人进阶福利（需全服达标且个人条件达成）';

export type ClubClaimVerdict = { readonly ok: true } | { readonly ok: false; readonly tip: string };

/**
 * 前端本地领取判定（与共享公式同源，但保留可点击反馈文案）：
 * 已领取 / 处理中不提示；窗口关闭提示时间；全服未达成提示进度；个人未达成按类别给出原版引导文案。
 */
export function evaluateClubClaim(
  item: ClubGrouponItemView,
  grouponType: number,
  alreadyBusy: boolean,
): ClubClaimVerdict {
  if (item.claimed) return { ok: false, tip: '该档奖励已领取过，每位主公限领一次' };
  if (alreadyBusy) return { ok: false, tip: '' };
  if (item.canClaim) return { ok: true };
  if (!item.windowOpen) return { ok: false, tip: '当前不在该福利活动开放时间，请稍后再来。' };
  if (!item.serverDone) {
    const current = Math.min(item.serverCurrent, item.needNum);
    return {
      ok: false,
      tip: `全服进度尚未达成（当前 ${current}/${item.needNum}），大家一起加油！`,
    };
  }
  if (!item.spectator && !item.selfDone) {
    return { ok: false, tip: clubSelfFailMessage(grouponType) };
  }
  return { ok: false, tip: item.buttonLabel };
}

/** 生成 8-64 字符请求 id（供服务端幂等留痕）。 */
export function createClubRequestId(): string {
  return `club-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** 是否应发起 /club-groupon/state 请求：仅弹窗打开且已达到 Lv.20 门槛时。 */
export function shouldLoadClubState(open: boolean, playerLevel: number): boolean {
  return open && playerLevel >= CLUB_WELFARE_UNLOCK_LEVEL;
}

/** 未达 Lv.20 门槛的只读锁定态（不触发任何网络请求）。 */
export function ClubWelfareLocked({
  playerLevel,
  onClose,
}: {
  readonly playerLevel: number;
  readonly onClose: () => void;
}) {
  return (
    <div
      data-testid="club-welfare-locked"
      className="flex flex-col items-center gap-4 py-6 text-center"
    >
      <div className="text-[13px] text-mist-200">
        {`主公达到 Lv.${CLUB_WELFARE_UNLOCK_LEVEL} 解锁俱乐部福利会（当前 Lv.${playerLevel}）`}
      </div>
      <button
        type="button"
        data-testid="club-welfare-locked-close"
        onClick={onClose}
        className={`inline-flex min-h-[44px] items-center rounded-lg border border-white/15 bg-white/5 px-4 text-[13px] text-mist-100 hover:bg-white/10 ${FOCUS_RING}`}
      >
        知道了
      </button>
    </div>
  );
}

export interface ClubClaimDeps {
  readonly onTip: (text: string) => void;
  readonly onBanner: (text: string) => void;
  readonly onBusy: (templateId: number | null) => void;
  readonly onRefresh: () => Promise<unknown>;
  readonly request?: typeof apiRequest;
}

/**
 * 领取编排（纯函数，便于无 DOM 单测）：
 * 1) 依据 evaluateClubClaim 给可点性判定与中文提示；
 * 2) 可领时 POST /club-groupon/claim（带 8-64 位 requestId）；
 * 3) 成功后展示服务端 message 并重新拉取 state 刷新进度与已领态。
 */
export async function runClubClaim(
  tab: ClubGrouponTabView,
  item: ClubGrouponItemView,
  busyTemplateId: number | null,
  deps: ClubClaimDeps,
): Promise<ClubClaimVerdict> {
  const verdict = evaluateClubClaim(item, tab.grouponType, busyTemplateId !== null);
  if (!verdict.ok) {
    if (verdict.tip) deps.onTip(verdict.tip);
    return verdict;
  }
  const request = deps.request ?? apiRequest;
  deps.onBusy(item.templateId);
  deps.onTip('');
  deps.onBanner('');
  try {
    const result: ClubGrouponClaimResponse = await request('/club-groupon/claim', {
      method: 'POST',
      body: { templateId: item.templateId, requestId: createClubRequestId() },
      schema: ClubGrouponClaimResponseSchema,
    });
    deps.onBanner(result.message);
    void usePlayerStore.getState().fetchState({ silent: true });
    await deps.onRefresh();
    return { ok: true };
  } catch (err: unknown) {
    const tip = err instanceof Error ? err.message : '领取失败，请稍后重试';
    deps.onTip(tip);
    return { ok: false, tip };
  } finally {
    deps.onBusy(null);
  }
}

export interface ClubWelfareContentProps {
  readonly state: ClubGrouponStateResponse;
  readonly activeType: number;
  readonly rulesOpen: boolean;
  readonly tipText: string;
  readonly bannerText: string;
  readonly busyTemplateId: number | null;
  readonly onSelectTab: (grouponType: number) => void;
  readonly onToggleRules: () => void;
  readonly onClaim: (tab: ClubGrouponTabView, item: ClubGrouponItemView) => void;
}

/** 纯展示内容（无 DOM 下可静态渲染；交互通过回调注入）。 */
export function ClubWelfareContent({
  state,
  activeType,
  rulesOpen,
  tipText,
  bannerText,
  busyTemplateId,
  onSelectTab,
  onToggleRules,
  onClaim,
}: ClubWelfareContentProps) {
  const activeTab = state.tabs.find((tab) => tab.grouponType === activeType) ?? state.tabs[0];
  if (!activeTab) {
    return <div className="py-6 text-center text-[13px] text-mist-300">暂无可参与的福利档位</div>;
  }
  const personalItems = activeTab.items.filter((item) => !item.spectator);
  const shareItems = activeTab.items.filter((item) => item.spectator);

  const renderItems = (items: readonly ClubGrouponItemView[]) => (
    <div className="flex flex-col gap-3">
      {items.map((item, index) => {
        const isBusy = busyTemplateId === item.templateId;
        const disabled = item.claimed || isBusy;
        const badgeChar = Array.from(item.rewardLabel)[0] ?? '奖';
        return (
          <div
            key={item.templateId}
            data-testid={`club-item-${item.templateId}`}
            className={`flex flex-col gap-2 rounded-xl border border-white/10 bg-ink-900/60 p-3 ${
              item.claimed ? 'opacity-70' : ''
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gold-500/20 text-[13px] font-bold text-gold-100"
                >
                  {badgeChar}
                </span>
                <span className="text-[14px] font-semibold text-gold-100" data-testid={`club-reward-${item.templateId}`}>
                  {item.rewardLabel}
                </span>
              </div>
              <span className="text-[11px] text-mist-400">第 {item.rank} 档</span>
            </div>

            <div
              data-testid={`club-server-progress-${item.templateId}`}
              className={`text-[12px] ${item.serverDone ? 'text-emerald-300' : 'text-mist-200'}`}
            >
              全服进度 {Math.min(item.serverCurrent, item.needNum)}/{item.needNum}
              {' · '}
              {item.serverDone ? '已达成' : '未达成'}
            </div>

            <div data-testid={`club-self-progress-${item.templateId}`} className="text-[12px] text-mist-200">
              {item.spectator
                ? `全服共享：${item.selfCurrentText}`
                : `${item.selfLabel}：${item.selfCurrentText}`}
            </div>

            <button
              type="button"
              data-testid={`club-claim-btn-${item.templateId}`}
              disabled={disabled}
              onClick={() => onClaim(activeTab, item)}
              className={`inline-flex min-h-[44px] items-center justify-center rounded-lg border px-3 text-[13px] font-semibold ${FOCUS_RING} ${
                item.canClaim
                  ? 'border-gold-300/50 bg-gold-500/20 text-gold-100 hover:bg-gold-500/30'
                  : 'border-white/15 bg-white/5 text-mist-200 hover:bg-white/10'
              } disabled:cursor-not-allowed disabled:opacity-50`}
            >
              {isBusy ? '领取中…' : item.buttonLabel}
            </button>
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="flex flex-col gap-4">
      <div
        data-testid="club-schedule-banner"
        className="rounded-lg border border-gold-300/25 bg-gold-500/10 px-3 py-2 text-[12px] text-gold-100"
      >
        {state.scheduleBannerText}
      </div>

      <div>
        <button
          type="button"
          data-testid="club-rules-toggle"
          onClick={onToggleRules}
          aria-expanded={rulesOpen}
          className={`inline-flex min-h-[44px] items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-3 text-[12px] text-mist-100 hover:bg-white/10 ${FOCUS_RING}`}
        >
          玩法规则
          {rulesOpen ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
        </button>
        {rulesOpen ? (
          <div
            data-testid="club-rules-text"
            className="mt-2 whitespace-pre-line rounded-lg border border-white/10 bg-ink-900/60 p-3 text-[12px] leading-5 text-mist-200"
          >
            {state.rulesText}
          </div>
        ) : null}
      </div>

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="福利类别">
        {state.tabs.map((tab) => {
          const active = tab.grouponType === activeTab.grouponType;
          return (
            <button
              key={tab.grouponType}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`club-tab-${tab.grouponType}`}
              onClick={() => onSelectTab(tab.grouponType)}
              className={`inline-flex min-h-[44px] items-center rounded-lg border px-3 text-[12px] font-semibold ${FOCUS_RING} ${
                active
                  ? 'border-gold-300/60 bg-gold-500/25 text-gold-100'
                  : 'border-white/10 bg-white/5 text-mist-200 hover:bg-white/10'
              }`}
            >
              {tab.title}
            </button>
          );
        })}
      </div>

      <div data-testid="club-tab-description" className="text-[12px] leading-5 text-mist-300">
        {activeTab.description}
      </div>

      {bannerText ? (
        <div
          data-testid="club-banner"
          role="status"
          className="rounded-lg border border-emerald-300/30 bg-emerald-500/10 px-3 py-2 text-[12px] text-emerald-100"
        >
          {bannerText}
        </div>
      ) : null}
      {tipText ? (
        <div
          data-testid="club-tip"
          role="status"
          className="rounded-lg border border-amber-300/30 bg-amber-500/10 px-3 py-2 text-[12px] text-amber-100"
        >
          {tipText}
        </div>
      ) : null}

      {personalItems.length > 0 ? (
        <section data-testid="club-group-personal">
          <h4 className="mb-2 text-[13px] font-semibold text-gold-200">{CLUB_PERSONAL_GROUP_TITLE}</h4>
          {renderItems(personalItems)}
        </section>
      ) : null}
      {shareItems.length > 0 ? (
        <section data-testid="club-group-share">
          <h4 className="mb-2 text-[13px] font-semibold text-emerald-200">{CLUB_SHARE_GROUP_TITLE}</h4>
          {renderItems(shareItems)}
        </section>
      ) : null}
    </div>
  );
}

export interface ClubWelfareModalProps {
  readonly open: boolean;
  readonly onClose: () => void;
}

export function ClubWelfareModal({ open, onClose }: ClubWelfareModalProps) {
  const playerLevel = usePlayerStore((s) => s.snapshot?.player?.level ?? 1);
  const [state, setState] = useState<ClubGrouponStateResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeType, setActiveType] = useState(1);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [tipText, setTipText] = useState('');
  const [bannerText, setBannerText] = useState('');
  const [busyTemplateId, setBusyTemplateId] = useState<number | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const unlocked = playerLevel >= CLUB_WELFARE_UNLOCK_LEVEL;

  const reloadState = useCallback(async () => {
    const data = await apiRequest('/club-groupon/state', {
      schema: ClubGrouponStateResponseSchema,
    });
    setState(data);
    return data;
  }, []);

  useEffect(() => {
    if (!open) return;
    setTipText('');
    setBannerText('');
    void usePlayerStore.getState().fetchState({ silent: true });
  }, [open]);

  useEffect(() => {
    if (!open || !unlocked) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    apiRequest('/club-groupon/state', { schema: ClubGrouponStateResponseSchema })
      .then((data) => {
        if (cancelled) return;
        setState(data);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : '俱乐部福利会数据加载失败');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, unlocked, reloadTick]);

  if (!open) return null;

  const handleClaim = async (tab: ClubGrouponTabView, item: ClubGrouponItemView) => {
    await runClubClaim(tab, item, busyTemplateId, {
      onTip: (text) => {
        if (text) setBannerText('');
        setTipText(text);
      },
      onBanner: setBannerText,
      onBusy: setBusyTemplateId,
      onRefresh: reloadState,
    });
  };

  return (
    <Wave7Dialog
      title="俱乐部福利会"
      subtitle="全服齐心达成目标 · 七类团购福利免费领"
      testId="club-welfare-modal"
      onClose={onClose}
      wide
    >
      {!unlocked ? (
        <ClubWelfareLocked playerLevel={playerLevel} onClose={onClose} />
      ) : loading && !state ? (
        <div className="py-6 text-center text-[13px] text-mist-300">正在加载俱乐部福利会…</div>
      ) : error && !state ? (
        <div className="flex flex-col items-center gap-3 py-4" data-testid="club-error">
          <div className="text-[13px] text-rose-300">{error}</div>
          <button
            type="button"
            data-testid="club-retry"
            onClick={() => setReloadTick((n) => n + 1)}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-4 text-[13px] text-mist-100 hover:bg-white/10 ${FOCUS_RING}`}
          >
            <RefreshCw size={16} aria-hidden="true" />
            刷新等级重试
          </button>
        </div>
      ) : state ? (
        <ClubWelfareContent
          state={state}
          activeType={activeType}
          rulesOpen={rulesOpen}
          tipText={tipText}
          bannerText={bannerText}
          busyTemplateId={busyTemplateId}
          onSelectTab={(type) => {
            setActiveType(type);
            setTipText('');
          }}
          onToggleRules={() => setRulesOpen((v) => !v)}
          onClaim={(tab, item) => {
            void handleClaim(tab, item);
          }}
        />
      ) : null}
    </Wave7Dialog>
  );
}
