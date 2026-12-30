/**
 * Q-04 幻境选择面板（FairySelectUI）。
 *
 * 4 个页签对应 campaigns.idcampaign_type（device/campaign_types.json）：
 * - 12 外传幻境：本批暂未开放（占位，不是死链）
 * - 13 橙将幻境：本批可用，展示 3 条神将链（关圣帝君 / 二郎真君 / 斗姆元君，general_templates 212/247/1220）与 9 部幻境
 * - 14 节日幻境：暂未开放
 * - 22 活动幻境：暂未开放
 *
 * 服务端权威：战斗与宝箱发奖均调用 /orange-fairy/*，本组件只渲染状态与发送意图。
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  CheckCircle2,
  Circle,
  Gift,
  Lock,
  RefreshCw,
  Sparkles,
  Swords,
} from 'lucide-react';
import type {
  OrangeFairyCampaignState,
  OrangeFairyChainState,
  OrangeFairyNodeState,
  OrangeFairyStateResponse,
} from '@js/shared';
import { formatRewards } from '../../../lib/format';
import { orangeFairyApi, type OrangeFairyApi } from '../../../net/orange-fairy-api';
import { usePlayerStore } from '../../../stores/player-store';
import { useUiStore } from '../../../stores/ui-store';
import { SealButton, StageShell, type StageTab } from '../../kit';

export interface FairySelectUIProps {
  /** 可注入 API（单测/Storybook 用）；默认走真实 REST 客户端。 */
  api?: OrangeFairyApi;
  /** 预置状态：传入即跳过首屏加载（且不触发网络）。 */
  initialState?: OrangeFairyStateResponse;
  /** 初始错误提示（单测/Storybook 展示错误态用）。 */
  initialError?: string | null;
  /** 审计 P2-4：任务面板深链进入时的目标战役 ID（高亮并滚动定位到对应卡片）。 */
  initialCampaignId?: number;
  /** 关闭钩子；默认调用全局 closeModal。 */
  onClose?: () => void;
}

type FairyTabKey = '12' | '13' | '14' | '22';
type BusyAction = { kind: 'challenge'; campaignId: number; troopId: number } | { kind: 'claim'; campaignId: number; chestIndex: number } | null;

const FAIRY_TABS: readonly { key: FairyTabKey; label: string; available: boolean }[] = [
  { key: '12', label: '外传幻境', available: false },
  { key: '13', label: '橙将幻境', available: true },
  { key: '14', label: '节日幻境', available: false },
  { key: '22', label: '活动幻境', available: false },
];

const CARD = 'rounded-2xl border border-gold-300/22 bg-ink-950/48 p-3';
const SUB_CARD = 'rounded-xl border border-gold-300/15 bg-ink-950/40 p-2.5';

const CHAIN_STATUS_TEXT: Record<OrangeFairyChainState['status'], string> = {
  locked: '未开放',
  open: '已开放',
  completed: '已完成',
};

const NODE_STAR_LABELS: readonly { bit: 1 | 2 | 4; label: string; tierIndex: 0 | 1 | 2 }[] = [
  { bit: 1, label: '通关', tierIndex: 0 },
  { bit: 2, label: '挑战', tierIndex: 1 },
  { bit: 4, label: '完美', tierIndex: 2 },
];

function messageOf(error: unknown): string {
  return error instanceof Error && error.message.trim().length > 0
    ? error.message.trim()
    : '操作失败，请稍后重试';
}

function NodeBadge({ achieved, label }: { achieved: boolean; label: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-lg border px-1.5 py-0.5 text-[11px] font-semibold ${
        achieved
          ? 'border-jade-300/50 bg-jade-400/15 text-jade-100'
          : 'border-white/12 bg-ink-900/40 text-mist-300'
      }`}
    >
      {achieved ? (
        <CheckCircle2 size={12} aria-hidden="true" />
      ) : (
        <Circle size={12} aria-hidden="true" />
      )}
      {label}
      <span className="sr-only">{achieved ? '已达成' : '未达成'}</span>
    </span>
  );
}

function FairyNodeCard({
  campaign,
  node,
  locked,
  unlocked,
  busyAction,
  onChallenge,
}: {
  campaign: OrangeFairyCampaignState;
  node: OrangeFairyNodeState;
  locked: boolean;
  unlocked: boolean;
  busyAction: BusyAction;
  onChallenge: (campaignId: number, troopId: number) => void;
}) {
  const busy =
    busyAction !== null &&
    busyAction.kind === 'challenge' &&
    busyAction.campaignId === campaign.id &&
    busyAction.troopId === node.troopId;
  const challengeDisabled = locked || !unlocked || (busyAction !== null && !busy);
  return (
    <li className={SUB_CARD} data-testid={`fairy-node-${campaign.id}-${node.troopId}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-[13px] font-semibold text-mist-100">
            第{node.troopId}关 · {node.name}
            <span className="ml-1.5 text-[11px] font-normal text-mist-300">Lv.{node.level}</span>
            {node.boss ? (
              <span className="ml-1.5 text-[11px] font-bold text-rose-200">BOSS</span>
            ) : null}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            {NODE_STAR_LABELS.map((item) => (
              <NodeBadge key={item.bit} achieved={(node.starLevel & item.bit) !== 0} label={item.label} />
            ))}
          </div>
        </div>
        <SealButton
          variant="secondary"
          className="shrink-0 px-3 text-[12px]"
          loading={busy}
          loadingLabel="挑战中…"
          disabled={challengeDisabled}
          onClick={() => onChallenge(campaign.id, node.troopId)}
          data-testid={`fairy-challenge-${campaign.id}-${node.troopId}`}
          aria-label={`挑战 ${campaign.name} 第${node.troopId}关 ${node.name}`}
        >
          <Swords size={14} aria-hidden="true" />
          {locked ? '链未开放' : !unlocked ? '需先通前置' : node.cleared ? '再次挑战' : '挑战'}
        </SealButton>
      </div>
      {node.conditions.length > 0 ? (
        <p className="mt-1.5 text-[11px] leading-snug text-mist-300">
          挑战条件：{node.conditions.map((condition) => condition.description).join('；')}
        </p>
      ) : null}
      <ul className="mt-1.5 space-y-0.5">
        {node.rewardTiers
          .slice()
          .sort((a, b) => a.starLevel - b.starLevel)
          .map((tier) => (
            <li key={tier.starLevel} className="text-[11px] leading-snug text-mist-300">
              <span className={tier.achieved ? 'text-jade-100' : 'text-mist-300'}>
                {NODE_STAR_LABELS[tier.starLevel]?.label ?? `档位${tier.starLevel}`}奖励（
                {tier.achieved ? '已发放' : '未达成'}）：
              </span>
              {formatRewards(tier.rewards)}
            </li>
          ))}
      </ul>
    </li>
  );
}

function FairyCampaignCard({
  campaign,
  locked = false,
  highlighted = false,
  busyAction,
  onChallenge,
  onClaimChest,
}: {
  campaign: OrangeFairyCampaignState;
  locked?: boolean;
  highlighted?: boolean;
  busyAction: BusyAction;
  onChallenge: (campaignId: number, troopId: number) => void;
  onClaimChest: (campaignId: number, chestIndex: number) => void;
}) {
  const isNodeUnlocked = (node: OrangeFairyNodeState): boolean =>
    node.start ||
    campaign.nodes.some((prev) => prev.cleared && prev.nextTroops.includes(node.troopId));
  return (
    <section
      className={`${CARD} space-y-2 ${
        highlighted ? 'ring-2 ring-gold-300/80 shadow-[0_0_0_1px_rgba(242,213,143,0.35)]' : ''
      }`}
      data-testid={`fairy-campaign-${campaign.id}`}
      data-highlighted={highlighted ? 'true' : undefined}
      aria-current={highlighted ? 'true' : undefined}
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h4 className="truncate text-[14px] font-bold text-gold-100">{campaign.name}</h4>
          <p className="text-[11px] text-mist-300">
            战役 #{campaign.id} · 进度 {campaign.clearedCount}/{campaign.totalTroops} 通关 ·{' '}
            {campaign.challengeCount}/{campaign.totalTroops} 挑战 · {campaign.perfectCount}/{campaign.totalTroops} 完美
          </p>
        </div>
        <Gift size={16} className="shrink-0 text-gold-200" aria-hidden="true" />
      </header>

      <ul className="grid gap-1.5 sm:grid-cols-3" aria-label={`${campaign.name} 宝箱`}>
        {campaign.chests
          .slice()
          .sort((a, b) => a.index - b.index)
          .map((chest) => {
            const busy =
              busyAction !== null &&
              busyAction.kind === 'claim' &&
              busyAction.campaignId === campaign.id &&
              busyAction.chestIndex === chest.index;
            const stateText = chest.claimed ? '已领取' : chest.achieved ? '可领取' : '未达成';
            return (
              <li key={chest.index} className={SUB_CARD}>
                <p className="text-[12px] font-semibold text-mist-100">
                  宝箱 {chest.index + 1} · {stateText}
                </p>
                <p className="mt-0.5 break-words text-[11px] leading-snug text-mist-300">
                  {formatRewards(chest.rewards)}
                </p>
                <SealButton
                  variant={chest.achieved && !chest.claimed && !locked ? 'primary' : 'secondary'}
                  className="mt-1.5 w-full px-2 text-[12px]"
                  disabled={locked || chest.claimed || !chest.achieved || busyAction !== null}
                  loading={busy}
                  loadingLabel="领取中…"
                  onClick={() => onClaimChest(campaign.id, chest.index)}
                  data-testid={`fairy-chest-${campaign.id}-${chest.index}`}
                  aria-label={`领取 ${campaign.name} 宝箱 ${chest.index + 1}（${stateText}）`}
                >
                  {locked ? '链未开放' : chest.claimed ? '已领取' : chest.achieved ? '领取宝箱' : '未达成领取条件'}
                </SealButton>
              </li>
            );
          })}
      </ul>

      <ul className="space-y-1.5" aria-label={`${campaign.name} 节点`}>
        {campaign.nodes.map((node) => (
          <FairyNodeCard
            key={node.troopId}
            campaign={campaign}
            node={node}
            locked={locked}
            unlocked={isNodeUnlocked(node)}
            busyAction={busyAction}
            onChallenge={onChallenge}
          />
        ))}
      </ul>
    </section>
  );
}

export function FairySelectUI({
  api = orangeFairyApi,
  initialState,
  initialError = null,
  initialCampaignId,
  onClose,
}: FairySelectUIProps) {
  const closeModal = useUiStore((state) => state.closeModal);
  const [activeTab, setActiveTab] = useState<FairyTabKey>('13');
  const [state, setState] = useState<OrangeFairyStateResponse | null>(initialState ?? null);
  const [error, setError] = useState<string | null>(initialError);
  const [loading, setLoading] = useState(initialState === undefined);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<BusyAction>(null);
  const aliveRef = useRef(true);
  const skipInitialLoad = initialState !== undefined;

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  // 审计 P2-4：从任务面板深链进入时，滚动定位到目标战役卡片（卡片高亮由 highlighted 决定）。
  useEffect(() => {
    if (initialCampaignId === undefined || state === null) return;
    if (typeof document === 'undefined') return;
    const target = document.querySelector(
      `[data-testid="fairy-campaign-${initialCampaignId}"]`,
    ) as HTMLElement | null;
    if (target && typeof target.scrollIntoView === 'function') {
      target.scrollIntoView({ block: 'nearest' });
    }
  }, [initialCampaignId, state]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const fresh = await api.getState();
      if (aliveRef.current) setState(fresh);
    } catch (err) {
      if (aliveRef.current) setError(messageOf(err));
    } finally {
      if (aliveRef.current) setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    if (skipInitialLoad) return;
    void load();
  }, [load, skipInitialLoad]);

  const handleClose = () => {
    if (onClose) onClose();
    else closeModal();
  };

  const handleChallenge = async (campaignId: number, troopId: number) => {
    if (busyAction !== null) return;
    setBusyAction({ kind: 'challenge', campaignId, troopId });
    setActionError(null);
    setNotice(null);
    try {
      const response = await api.challengeNode({ campaignId, troopId });
      if (!aliveRef.current) return;
      setState(response.state);
      if (response.won) {
        void usePlayerStore.getState().fetchState({ silent: true });
      }
      setNotice(
        response.won
          ? `挑战成功（节点 ${troopId}，星位 ${response.starLevel}）`
          : `挑战失败（节点 ${troopId}），请提升战力后重试`,
      );
    } catch (err) {
      if (aliveRef.current) setActionError(messageOf(err));
    } finally {
      if (aliveRef.current) setBusyAction(null);
    }
  };

  const handleClaimChest = async (campaignId: number, chestIndex: number) => {
    if (busyAction !== null) return;
    setBusyAction({ kind: 'claim', campaignId, chestIndex });
    setActionError(null);
    setNotice(null);
    try {
      const response = await api.claimChest({ campaignId, chestIndex });
      if (!aliveRef.current) return;
      setState(response.state);
      void usePlayerStore.getState().fetchState({ silent: true });
      setNotice(`宝箱 ${chestIndex + 1} 领取成功：${formatRewards(response.rewards)}`);
    } catch (err) {
      if (aliveRef.current) setActionError(messageOf(err));
    } finally {
      if (aliveRef.current) setBusyAction(null);
    }
  };

  const tabs: StageTab[] = FAIRY_TABS.map((tab) => ({
    key: tab.key,
    label: tab.label,
    testId: `fairy-tab-${tab.key}`,
  }));

  const activeTabConfig = FAIRY_TABS.find((tab) => tab.key === activeTab) ?? FAIRY_TABS[1]!;

  let body: ReactNode;
  if (activeTabConfig.key !== '13') {
    body = (
      <div className="thin-scroll h-full min-h-0 overflow-y-auto px-3 pb-4 pt-2">
        <div
          className={`${CARD} flex min-h-[160px] flex-col items-center justify-center gap-2 text-center`}
          role="status"
          data-testid={`fairy-placeholder-${activeTabConfig.key}`}
        >
          <Lock size={22} className="text-gold-200/80" aria-hidden="true" />
          <p className="text-[13px] text-mist-200">
            {activeTabConfig.label}暂未开放，敬请期待。
          </p>
          <p className="text-[11px] text-mist-300">当前版本已开放「橙将幻境」页签。</p>
        </div>
      </div>
    );
  } else if (loading && !state) {
    body = (
      <div className="thin-scroll h-full min-h-0 overflow-y-auto px-3 pb-4 pt-2" data-testid="fairy-select-panel">
        <div
          className="flex min-h-[120px] items-center justify-center gap-2 text-[13px] text-mist-200"
          role="status"
          data-testid="fairy-loading"
        >
          <RefreshCw size={15} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
          正在读取幻境进度…
        </div>
      </div>
    );
  } else if (!state) {
    body = (
      <div className="thin-scroll h-full min-h-0 overflow-y-auto px-3 pb-4 pt-2" data-testid="fairy-select-panel">
        <div
          className={`${CARD} flex min-h-[140px] flex-col items-center justify-center gap-2 text-center`}
          data-testid="fairy-empty"
        >
          <Sparkles size={22} className="text-gold-200/80" aria-hidden="true" />
          <p className="text-[13px] text-mist-200">暂未读取到橙将幻境数据。</p>
          {error ? (
            <p
              className="max-w-full break-words text-[12px] text-rose-200"
              role="alert"
              data-testid="fairy-error"
            >
              {error}
            </p>
          ) : null}
          <SealButton
            variant="secondary"
            onClick={() => void load()}
            loading={loading}
            loadingLabel="加载中…"
            data-testid="fairy-retry"
          >
            重新加载
          </SealButton>
        </div>
      </div>
    );
  } else {
    const chains = state.chains
      .slice()
      .sort((a, b) => a.order - b.order);
    body = (
      <div className="thin-scroll h-full min-h-0 space-y-3 overflow-y-auto px-3 pb-4 pt-2" data-testid="fairy-select-panel">
        {error ? (
          <p
            className="rounded-xl border border-rose-300/40 bg-rose-500/10 p-2 text-[12px] text-rose-200"
            role="alert"
            data-testid="fairy-error"
          >
            {error}
          </p>
        ) : null}
        {actionError ? (
          <p
            className="rounded-xl border border-rose-300/40 bg-rose-500/10 p-2 text-[12px] text-rose-200"
            role="alert"
            data-testid="fairy-action-error"
          >
            {actionError}
          </p>
        ) : null}
        {notice ? (
          <p
            className="rounded-xl border border-jade-300/40 bg-jade-400/10 p-2 text-[12px] text-jade-100"
            role="status"
            data-testid="fairy-notice"
          >
            {notice}
          </p>
        ) : null}

        <p className="text-[11px] leading-snug text-mist-300">
          橙将幻境共 9 部，按神将任务链分组：关圣帝君（212）→二郎真君（247）→斗姆元君（1220）。
          每节点三档星位：通关（获胜）、挑战（满足全部挑战条件）、完美（我方无阵亡）；每部战役三档宝箱需该战役全部节点对应星位达成后领取。
        </p>

        {chains.map((chain) => {
          const campaigns = chain.campaignIds
            .map((campaignId) => state.campaigns.find((campaign) => campaign.id === campaignId))
            .filter((campaign): campaign is OrangeFairyCampaignState => campaign !== undefined);
          const owned = state.ownedGenerals.includes(chain.generalTemplateId);
          return (
            <section
              key={chain.id}
              className="space-y-2"
              data-testid={`fairy-chain-${chain.id}`}
              aria-label={`${chain.name}神将链（${CHAIN_STATUS_TEXT[chain.status]}）`}
            >
              <div className={`${CARD} flex flex-wrap items-center justify-between gap-2`}>
                <div className="min-w-0">
                  <h3 className="text-[15px] font-bold text-gold-100">
                    {chain.name}
                    <span className="ml-2 text-[12px] font-semibold text-mist-200">
                      {CHAIN_STATUS_TEXT[chain.status]}
                    </span>
                  </h3>
                  <p className="mt-0.5 text-[11px] text-mist-300">
                    任务进度 {chain.claimedCount}/{chain.totalQuests} · 神将模板 #{chain.generalTemplateId} ·{' '}
                    {owned ? '神将已拥有' : '神将未拥有'}
                  </p>
                </div>
                <span
                  className={`shrink-0 rounded-lg border px-2 py-1 text-[11px] font-bold ${
                    chain.status === 'completed'
                      ? 'border-jade-300/50 bg-jade-400/15 text-jade-100'
                      : chain.status === 'open'
                        ? 'border-gold-300/50 bg-gold-400/15 text-gold-100'
                        : 'border-white/12 bg-ink-900/40 text-mist-300'
                  }`}
                >
                  {chain.status === 'locked' ? '完成前置神将链后开放' : chain.status === 'open' ? '可推进任务' : '任务链已完成'}
                </span>
              </div>
              {chain.status === 'locked' ? (
                <p className="px-1 text-[11px] text-mist-300" data-testid={`fairy-chain-locked-${chain.id}`}>
                  该神将任务链尚未开放；先完成前置神将任务链的终步领取后自动解锁。
                </p>
              ) : null}
              <div className="grid gap-2 xl:grid-cols-3">
                {campaigns.map((campaign) => (
                  <FairyCampaignCard
                    key={campaign.id}
                    campaign={campaign}
                    locked={chain.status === 'locked'}
                    highlighted={campaign.id === initialCampaignId}
                    busyAction={busyAction}
                    onChallenge={(campaignId, troopId) => void handleChallenge(campaignId, troopId)}
                    onClaimChest={(campaignId, chestIndex) => void handleClaimChest(campaignId, chestIndex)}
                  />
                ))}
              </div>
            </section>
          );
        })}
      </div>
    );
  }

  return (
    <div className="h-full w-full bg-[radial-gradient(ellipse_at_50%_5%,rgba(242,213,143,0.14),rgba(8,16,31,0.94)_52%,rgba(4,9,20,0.98))] backdrop-blur-md">
      <StageShell
        title="幻境"
        subtitle="外传 / 橙将 / 节日 / 活动四大幻境；当前开放橙将幻境（关圣帝君 · 二郎真君 · 斗姆元君）"
        tabs={tabs}
        activeTab={activeTab}
        onTabChange={(key) => setActiveTab(key as FairyTabKey)}
        onClose={handleClose}
        className="[&_button]:min-h-[44px]"
        ariaLabel="幻境选择面板"
      >
        {body}
      </StageShell>
    </div>
  );
}

export default FairySelectUI;
