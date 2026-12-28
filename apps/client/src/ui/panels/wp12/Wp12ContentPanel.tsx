import { useEffect, useState } from 'react';
import {
  BookOpen,
  Coins,
  Compass,
  Gift,
  HelpCircle,
  Map,
  RefreshCw,
  ScrollText,
  Sparkles,
  Swords,
  Users,
  X,
} from 'lucide-react';
import { REWARD_TYPE_LABELS } from '@js/shared';
import { formatTriggerType } from '../../../lib/zh-labels';
import type {
  Reward,
  Wp12CodexStateResponse,
  Wp12ContentOverviewResponse,
  Wp12FriendCapitalResponse,
  Wp12GuideTarget,
  Wp12GuidesResponse,
  Wp12PatrolStateResponse,
  Wp12StoryStateResponse,
  Wp12FlipKind,
} from '@js/shared';
import { useAuthStore } from '../../../stores/auth-store';
import { usePlayerStore } from '../../../stores/player-store';
import { useUiStore, type ModalInput, type Wp12Tab } from '../../../stores/ui-store';
import { useWp12CityStore } from '../../../stores/wp12-city-store';
import { wp12Api } from '../../../net/wp12-content-api';
import { campaignApi } from '../../../net/http';
import { formatNumber, formatRewards } from '../../../lib/format';
import { getHeroAvatarUrl } from '../../../assets/hero-visuals';
import { getTreasureIconUrl, rewardsToDisplayItems, translateTreasureKey } from '../../../lib/reward-display';
import { RewardIconRow } from '../../kit';
import { FOCUS_RING } from '../../lib/styles';
import { SelectMenu } from '../../kit';
import { openReportReplay } from '../wp15/Wp15Shared';
import { Wp12PatrolSlotsSection, Wp12TrainingSection } from './Wave6cPatrolSections';

const PUZZLE_QUALITY_LABELS: Record<number, string> = {
  1: '白品',
  2: '绿品',
  3: '蓝品',
  4: '紫品',
  5: '橙品',
  6: '红品',
  7: '紫红品',
};

function getPuzzleTemplateIconUrl(template: {
  iconKind?: 'hero' | 'artifact' | 'token' | 'spirit_skill';
  iconKey?: string;
}): string | null {
  if (!template.iconKey) return null;
  if (template.iconKind === 'hero') return getHeroAvatarUrl(template.iconKey);
  return getTreasureIconUrl(template.iconKey);
}

const TAB_DEFS: readonly { key: Wp12Tab; label: string; icon: typeof BookOpen }[] = [
  { key: 'codex', label: '珍宝图鉴', icon: Gift },
  { key: 'guides', label: '指引 · 名言', icon: HelpCircle },
  { key: 'story', label: '剧情引导', icon: ScrollText },
  { key: 'city', label: '主城经营', icon: Map },
  { key: 'patrol', label: '巡查 · 翻牌', icon: Compass },
];

/** 变强指引 → 前端真实弹窗路由（主城建设回到本面板的主城页签）。 */
export function resolveWp12GuideModal(target: Wp12GuideTarget): ModalInput {
  switch (target) {
    case 'roster':
      return { type: 'hero-stage', initialCollectionOpen: true };
    case 'hero-stage':
      return { type: 'hero-stage' };
    case 'equipment':
      return { type: 'equipment' };
    case 'growth':
      return { type: 'growth' };
    case 'formation':
      return { type: 'campaign', initialMode: 'formation' };
    case 'recruit':
      return { type: 'recruit' };
    case 'campaign':
      return { type: 'campaign' };
    case 'adventure':
      return { type: 'adventure' };
    case 'arena':
      return { type: 'arena' };
    case 'social':
      return { type: 'social' };
    case 'building':
      return { type: 'wp12', initialTab: 'city' };
  }
}

const CARD = 'rounded-lg border border-gold-300/22 bg-[rgba(17,26,42,0.72)] p-2.5';
const BTN =
  'inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-md border border-gold-300/40 bg-[rgba(242,213,143,0.12)] px-3 text-[13px] font-semibold text-gold-100 transition-[background-color,border-color,transform] duration-150 hover:border-gold-200 hover:bg-[rgba(242,213,143,0.2)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none motion-reduce:active:scale-100';
const BTN_GHOST =
  'inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-md border border-mist-300/25 bg-white/5 px-3 text-[13px] font-medium text-mist-100 transition-[background-color,border-color] duration-150 hover:border-gold-300/50 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none';
const CHIP = 'inline-flex items-center gap-1 rounded-full border border-gold-300/25 bg-ink-950/50 px-2.5 py-1 text-[12px] text-mist-200';

function RewardLine({ rewards }: { rewards: readonly Reward[] }) {
  if (rewards.length === 0) return null;
  return (
    <div className="mt-1.5">
      <RewardIconRow items={rewardsToDisplayItems(rewards)} size="xs" tone="stage" />
    </div>
  );
}

export function Wp12ContentPanel({ initialTab = 'codex' }: { initialTab?: Wp12Tab }) {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const closeModal = useUiStore((state) => state.closeModal);
  const openModal = useUiStore((state) => state.openModal);
  const [tab, setTab] = useState<Wp12Tab>(initialTab);
  const [overview, setOverview] = useState<Wp12ContentOverviewResponse | null>(null);
  const [codex, setCodex] = useState<Wp12CodexStateResponse | null>(null);
  const [guides, setGuides] = useState<Wp12GuidesResponse | null>(null);
  const [story, setStory] = useState<Wp12StoryStateResponse | null>(null);
  const city = useWp12CityStore((state) => state.city);
  const [patrol, setPatrol] = useState<Wp12PatrolStateResponse | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // Wave 6C T6C-1：巡查槽位购买的内联二次确认目标（档位 slot；null 表示未确认）
  const [slotConfirm, setSlotConfirm] = useState<number | null>(null);
  const [quoteIndex, setQuoteIndex] = useState(0);
  const [selectedTemplateId, setSelectedTemplateId] = useState<number | null>(null);
  const [selectedBuildingId, setSelectedBuildingId] = useState<number | null>(null);
  const [friendId, setFriendId] = useState('');
  const [friendCapital, setFriendCapital] = useState<Wp12FriendCapitalResponse | null>(null);
  const [storyFilter, setStoryFilter] = useState<string>('all');

  const refreshPlayerState = () => {
    void usePlayerStore.getState().fetchState({ silent: true }).catch(() => undefined);
  };
  const toast = (tone: 'success' | 'error' | 'info' | 'reward', title: string, message?: string) => {
    useUiStore.getState().pushToast(message ? { tone, title, message } : { tone, title });
  };
  const describeBundle = (rewards: readonly Reward[]) =>
    rewards.length > 0 ? formatRewards(rewards) : '';

  const run = async (key: string, fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(key);
    try {
      await fn();
    } catch (error) {
      toast('error', '操作未完成', error instanceof Error ? error.message : '请稍后再试');
    } finally {
      setBusy(null);
    }
  };

  useEffect(() => {
    let cancelled = false;
    void wp12Api
      .overview()
      .then((data) => {
        if (!cancelled) setOverview(data);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!isAuthenticated) return undefined;
    let cancelled = false;
    const load = async () => {
      try {
        if (tab === 'codex') {
          const data = await wp12Api.codex();
          if (!cancelled) setCodex(data);
        } else if (tab === 'guides') {
          const data = await wp12Api.guides();
          if (!cancelled) setGuides(data);
        } else if (tab === 'story') {
          const data = await wp12Api.story();
          if (!cancelled) setStory(data);
        } else if (tab === 'city') {
          await useWp12CityStore.getState().fetchCity({ force: true });
        } else if (tab === 'patrol') {
          const data = await wp12Api.patrol();
          if (!cancelled) setPatrol(data);
        }
      } catch {
        // 网络错误由 http 层静默处理；面板保留占位
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [tab, isAuthenticated]);

  const renderCodexTab = () => {
    if (!codex || !overview) {
      return <p className="py-10 text-center text-[13px] text-mist-300">正在展开珍宝图鉴与拼图…</p>;
    }
    const params = codex.params;
    const selectedTemplate = codex.templates.find((item) => item.id === selectedTemplateId) ?? null;
    const draw = (currency: 'COPPER' | 'GOLD', templateId?: number) =>
      run(`codex:draw:${currency}`, async () => {
        const result = await wp12Api.drawCodex(templateId === undefined ? { currency } : { currency, templateId });
        setCodex(await wp12Api.codex());
        refreshPlayerState();
        toast(
          result.unlockedNow ? 'reward' : result.duplicate ? 'info' : 'success',
          result.duplicate ? '重复拼图碎片' : result.unlockedNow ? '拼图集齐，图鉴点亮！' : `获得拼图碎片 ×1`,
          result.duplicate
            ? `${selectedTemplate && selectedTemplate.id === result.template.id && selectedTemplate.displayName ? selectedTemplate.displayName : `模板 #${result.template.id}`} 已集齐，本次未增加进度`
            : `${selectedTemplate && selectedTemplate.id === result.template.id && selectedTemplate.displayName ? selectedTemplate.displayName : `模板 #${result.template.id}`}：${result.template.pieces}/${result.template.size}（已点亮 ${result.completedCount} 幅）`,
        );
      });
    const claim = (rewardId: number) =>
      run(`codex:claim:${rewardId}`, async () => {
        const result = await wp12Api.claimCodexReward(rewardId);
        setCodex(await wp12Api.codex());
        refreshPlayerState();
        const message = describeBundle(result.rewards);
        toast('reward', `图鉴奖励 #${rewardId} 已领取`, message || '已记入图鉴收集');
      });

    return (
      <div className="mx-auto flex max-w-[860px] flex-col gap-3">
        <div className={`${CARD} flex flex-wrap items-center justify-between gap-2`}>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={CHIP}>铜钱 {formatNumber(codex.wallet.copper)}</span>
            <span className={CHIP}>金币 {formatNumber(codex.wallet.gold)}</span>
            <span className={CHIP}>灵气 {formatNumber(codex.wallet.spirit)}</span>
            <span className={CHIP}>已点亮 {codex.completedCount}/{codex.templates.length} 幅</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={`${BTN} ${FOCUS_RING}`}
              disabled={busy !== null}
              onClick={() => void draw('COPPER', selectedTemplate?.id)}
            >
              <Sparkles size={15} aria-hidden="true" />
              {selectedTemplate ? `定向寻珍 · ${selectedTemplate.displayName ?? `#${selectedTemplate.id}`}` : '铜钱寻珍'} · {formatNumber(params.cost)}
            </button>
            <button
              type="button"
              className={`${BTN_GHOST} ${FOCUS_RING}`}
              disabled={busy !== null}
              onClick={() => void draw('GOLD', selectedTemplate?.id)}
            >
              <Coins size={15} aria-hidden="true" />
              金币寻珍 · {formatNumber(params.goldCost)}
            </button>
            {selectedTemplate ? (
              <button type="button" className={`${BTN_GHOST} ${FOCUS_RING}`} onClick={() => setSelectedTemplateId(null)}>
                取消定向
              </button>
            ) : null}
          </div>
        </div>

        <div className={`${CARD}`}>
          <div className="mb-2 flex items-center justify-between">
            <h3 className="font-display text-[15px] font-semibold text-gold-100">珍宝图鉴 · 七档收集奖励</h3>
            <span className="text-[12px] text-mist-300">完成 {codex.completedCount} 幅拼图</span>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {codex.treasures.map((treasure) => {
              const iconSrc = getTreasureIconUrl(treasure.treasureName);
              const zhName = translateTreasureKey(treasure.treasureName);
              return (
                <div
                  key={treasure.id}
                  data-testid={`wp12-codex-treasure-${treasure.id}`}
                  className="flex items-center justify-between gap-2 rounded-md border border-gold-300/18 bg-ink-950/45 px-2.5 py-2"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    {iconSrc ? (
                      <img
                        src={iconSrc}
                        alt=""
                        className="h-9 w-9 shrink-0 rounded-md border border-gold-300/30 bg-ink-950/70 object-contain p-0.5"
                        loading="lazy"
                      />
                    ) : null}
                    <div className="min-w-0">
                      <div className="truncate text-[13px] font-semibold text-mist-100">
                        #{treasure.id} · {zhName} ×{formatNumber(treasure.param1)}
                      </div>
                      <div className="text-[12px] text-mist-500">需点亮 {treasure.requiredCompleted} 幅拼图</div>
                    </div>
                  </div>
                  {treasure.claimed ? (
                    <span className="shrink-0 text-[12px] font-semibold text-jade-300">已领取</span>
                  ) : (
                    <button
                      type="button"
                      className={`${BTN} shrink-0 px-2.5 ${FOCUS_RING}`}
                      disabled={!treasure.unlocked || busy !== null}
                      onClick={() => void claim(treasure.id)}
                    >
                      {treasure.unlocked ? '领取' : '未解锁'}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div className={`${CARD}`}>
          <div className="mb-2 flex items-center justify-between">
            <h3 className="font-display text-[15px] font-semibold text-gold-100">拼图模板 · 44 幅</h3>
            <span className="text-[12px] text-mist-300">点选模板可定向抽取</span>
          </div>
          <div className="grid max-h-[320px] gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
            {codex.templates.map((template) => {
              const active = template.id === selectedTemplateId;
              const iconSrc = getPuzzleTemplateIconUrl(template);
              const title = template.displayName ?? `拼图 #${template.id}`;
              const qualityLabel = PUZZLE_QUALITY_LABELS[template.quality] ?? `品质 ${template.quality}`;
              const isHero = template.iconKind === 'hero';
              return (
                <button
                  key={template.id}
                  type="button"
                  data-testid={`wp12-puzzle-template-${template.id}`}
                  onClick={() => setSelectedTemplateId(active ? null : template.id)}
                  aria-pressed={active}
                  className={`flex items-center gap-2.5 rounded-md border px-2.5 py-2 text-left transition-[border-color,background-color] duration-150 ${
                    active ? 'border-gold-200 bg-[rgba(242,213,143,0.16)]' : 'border-mist-300/18 bg-ink-950/40 hover:border-gold-300/45'
                  } ${FOCUS_RING}`}
                >
                  {iconSrc ? (
                    <img
                      src={iconSrc}
                      alt={title}
                      className={`h-10 w-10 shrink-0 rounded-md border border-gold-300/30 bg-ink-950/75 ${
                        isHero ? 'object-cover object-top' : 'object-contain p-0.5'
                      }`}
                      loading="lazy"
                    />
                  ) : (
                    <span
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-gold-300/20 bg-ink-950/60 text-gold-200/80"
                      aria-hidden="true"
                    >
                      <Sparkles size={16} />
                    </span>
                  )}
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="flex items-center justify-between gap-2 text-[12px]">
                      <span className="min-w-0 truncate font-semibold text-mist-100">{title}</span>
                      <span className={`shrink-0 tabular-nums ${template.unlocked ? 'text-jade-300' : 'text-mist-500'}`}>
                        {template.unlocked ? '已点亮' : `${template.pieces}/${template.size}`}
                      </span>
                    </span>
                    <span className="h-1.5 w-full overflow-hidden rounded-full bg-ink-950/80" aria-hidden="true">
                      <span
                        className="block h-full rounded-full bg-gradient-to-r from-jade-400 to-gold-200"
                        style={{ width: `${Math.min(100, Math.round((template.pieces / template.size) * 100))}%` }}
                      />
                    </span>
                    <span className="truncate text-[11px] leading-4 text-mist-500">
                      #{template.id} · {qualityLabel} · 售价系数 {template.saleRate}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  };

  const renderGuidesTab = () => {
    if (!guides) {
      return <p className="py-10 text-center text-[13px] text-mist-300">正在读取解锁预告与变强指引…</p>;
    }
    const quote = guides.quotes.length > 0 ? guides.quotes[quoteIndex % guides.quotes.length] : null;
    const markSeen = (tipId: number) =>
      run(`tips:seen:${tipId}`, async () => {
        const result = await wp12Api.markTipSeen(tipId);
        setGuides(await wp12Api.guides());
        toast('info', '已读解锁预告', `已读 ${result.seenTipIds.length} 条`);
      });
    const openGuide = (target: Wp12GuideTarget) => {
      const action = resolveWp12GuideModal(target);
      // 先关闭当前面板避免同 key 叠栈问题；wp12 目标（主城页签）由 openModal 自动替换同 key 项
      openModal(action);
    };

    return (
      <div className="mx-auto flex max-w-[860px] flex-col gap-3">
        <div className={`${CARD} flex flex-wrap items-center justify-between gap-3`}>
          <div className="min-w-0 flex-1">
            <div className="text-[12px] text-gold-300/90">原版名言轮播 · {quote?.textKey ?? 'quote'}</div>
            <p className="mt-1 text-[14px] leading-6 text-mist-100">{quote?.text ?? '暂无名言'}</p>
          </div>
          <button
            type="button"
            className={`${BTN_GHOST} ${FOCUS_RING}`}
            onClick={() => setQuoteIndex((index) => (index + 1) % Math.max(1, guides.quotes.length))}
          >
            <RefreshCw size={14} aria-hidden="true" />
            换一句
          </button>
        </div>

        <div className={`${CARD} flex flex-wrap items-center gap-1.5`}>
          <span className="text-[12px] font-semibold text-gold-200">新内容提示：</span>
          {guides.newhints.map((hint) => (
            <span key={hint.id} className={CHIP}>
              {hint.label}
            </span>
          ))}
        </div>

        <div className={`${CARD}`}>
          <div className="mb-2 flex items-center justify-between">
            <h3 className="font-display text-[15px] font-semibold text-gold-100">解锁预告 · 下一等级开放</h3>
            <span className="text-[12px] text-mist-300">
              当前 Lv.{guides.playerLevel} · 已读 {guides.seenTipIds.length}/24
            </span>
          </div>
          {guides.nextTip ? (
            <div className="mb-2 rounded-md border border-gold-300/35 bg-[rgba(242,213,143,0.1)] px-3 py-2">
              <div className="text-[12px] text-gold-200">Lv.{guides.nextTip.level} 即将开放</div>
              <div className="text-[14px] font-semibold text-mist-100">{guides.nextTip.desc}</div>
            </div>
          ) : (
            <div className="mb-2 text-[13px] text-jade-300">已解锁全部 24 条原版功能预告</div>
          )}
          <div className="grid max-h-[220px] gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2">
            {guides.tips.map((tip) => (
              <div
                key={tip.id}
                className={`flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 ${
                  tip.unlocked ? 'border-jade-400/30 bg-jade-400/5' : 'border-mist-300/15 bg-ink-950/40'
                }`}
              >
                <div className="min-w-0">
                  <div className="truncate text-[13px] text-mist-100">
                    Lv.{tip.level} · {tip.desc}
                  </div>
                  <div className="text-[11px] text-mist-500">
                    {tip.unlocked ? '已开放' : '未开放'}
                    {tip.icon ? ` · 图标 ${tip.icon}` : ''}
                  </div>
                </div>
                {tip.seen ? (
                  <span className="shrink-0 text-[12px] text-mist-500">已读</span>
                ) : (
                  <button
                    type="button"
                    className={`${BTN_GHOST} shrink-0 min-h-[34px] px-2 text-[12px] ${FOCUS_RING}`}
                    disabled={busy !== null}
                    onClick={() => void markSeen(tip.id)}
                  >
                    标为已读
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className={`${CARD}`}>
          <div className="mb-2 flex items-center justify-between">
            <h3 className="font-display text-[15px] font-semibold text-gold-100">变强指引 · 24 条原版建议</h3>
            <span className="text-[12px] text-mist-300">点按直接前往对应玩法</span>
          </div>
          <div className="mb-2 flex flex-wrap gap-1.5">
            {guides.recommendedHelps.map((help) => (
              <button
                key={`rec:${help.id}`}
                type="button"
                className={`${BTN} ${FOCUS_RING}`}
                onClick={() => openGuide(help.targetModal)}
              >
                <Sparkles size={14} aria-hidden="true" />
                {help.name} → {help.targetLabel}
              </button>
            ))}
          </div>
          <div className="grid max-h-[240px] gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2">
            {guides.newbieHelps.map((help) => (
              <button
                key={help.id}
                type="button"
                onClick={() => openGuide(help.targetModal)}
                className={`flex flex-col gap-0.5 rounded-md border border-mist-300/18 bg-ink-950/40 px-2.5 py-2 text-left transition-[border-color,background-color] duration-150 hover:border-gold-300/50 hover:bg-white/5 ${FOCUS_RING}`}
              >
                <span className="flex items-center justify-between gap-2 text-[13px] font-semibold text-mist-100">
                  <span className="truncate">{help.name}</span>
                  <span className="shrink-0 text-[12px] text-gold-200">{help.targetLabel} →</span>
                </span>
                <span className="text-[12px] leading-5 text-mist-300">{help.descSimple}</span>
              </button>
            ))}
          </div>
        </div>

        <div className={`${CARD}`}>
          <h3 className="mb-2 font-display text-[15px] font-semibold text-gold-100">战斗内教学引导（原版教学段落）</h3>
          <div className="grid max-h-[200px] gap-1.5 overflow-y-auto pr-1">
            {guides.battleGuides.map((guide) => (
              <div key={guide.sectionId} className="rounded-md border border-jade-400/22 bg-jade-400/5 px-2.5 py-2 text-[12px] leading-5 text-mist-100">
                <span className="mr-2 text-[11px] text-jade-300">{guide.triggerTypes.join(' / ')}</span>
                {guide.text}
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  };

  const renderStoryTab = () => {
    if (!story) {
      return <p className="py-10 text-center text-[13px] text-mist-300">正在读取 919 段剧情触发器…</p>;
    }
    const unlockedSet = new Set(story.unlockedSections.map((item) => `${item.scenarioId}:${item.sectionId}`));
    const bindings =
      storyFilter === 'all'
        ? story.bindings
        : story.bindings.filter((binding) => binding.triggers.some((token) => token.triggerType === storyFilter));
    const advance = (triggerType: (typeof story.bindings)[number]['triggers'][number]['triggerType'], triggerKey: string) =>
      run(`story:${triggerType}:${triggerKey}`, async () => {
        const result = await wp12Api.advanceStory(triggerType, triggerKey);
        setStory(await wp12Api.story());
        toast(
          'success',
          result.firstTime ? '触发新剧情节点' : '剧情节点已重温',
          `匹配段落 ${result.matchedSectionIds.length} 段 · 解锁剧情 ${result.unlockedScenarioIds.length} 段`,
        );
      });

    return (
      <div className="mx-auto flex max-w-[860px] flex-col gap-3">
        <div className={`${CARD}`}>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-[15px] font-semibold text-gold-100">
              剧情 11 触发器 · 已绑定 {story.bindingCount} 段原版教学/引导
            </h3>
            <span className="text-[12px] text-mist-300">
              已解锁剧情 <span className="text-gold-200">{story.unlockedScenarioIds.length}</span> 段
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setStoryFilter('all')}
              className={`${CHIP} ${storyFilter === 'all' ? 'border-gold-200 text-gold-100' : ''}`}
            >
              全部
            </button>
            {story.triggers.map((trigger) => (
              <button
                key={trigger.id}
                type="button"
                onClick={() => setStoryFilter(trigger.type)}
                className={`${CHIP} ${storyFilter === trigger.type ? 'border-gold-200 text-gold-100' : ''}`}
              >
                {trigger.name} · {formatTriggerType(trigger.type)}
              </button>
            ))}
          </div>
          {story.progress.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {story.progress.map((item) => (
                <span key={`${item.triggerType}:${item.triggerKey}`} className={CHIP}>
                  {formatTriggerType(item.triggerType)}：{item.triggerKey} ×{item.count}
                </span>
              ))}
            </div>
          ) : null}
        </div>

        <div className={`${CARD}`}>
          <h3 className="mb-2 font-display text-[15px] font-semibold text-gold-100">剧情段落 · 研习即触发（服务端幂等）</h3>
          <div className="grid max-h-[420px] gap-1.5 overflow-y-auto pr-1">
            {bindings.map((binding) => {
              const primary = binding.triggers[0];
              if (!primary) return null;
              const unlocked = unlockedSet.has(`${binding.scenarioId}:${binding.sectionId}`) || unlockedSet.has(`${binding.scenarioId}:0`);
              return (
                <div
                  key={binding.sectionId}
                  className={`rounded-md border px-2.5 py-2 ${
                    unlocked ? 'border-jade-400/30 bg-jade-400/5' : 'border-mist-300/18 bg-ink-950/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] text-mist-500">
                      段落 #{binding.sectionId} · 剧情 #{binding.scenarioId} ·{' '}
                      {binding.triggers.map((token) => `${token.triggerType}:${token.triggerKey}`).join(' / ')}
                    </span>
                    <button
                      type="button"
                      className={`${BTN_GHOST} min-h-[32px] shrink-0 px-2 text-[12px] ${FOCUS_RING}`}
                      disabled={busy !== null}
                      onClick={() => void advance(primary.triggerType, primary.triggerKey)}
                    >
                      {unlocked ? '重温' : '研习触发'}
                    </button>
                  </div>
                  <p className="mt-1 text-[13px] leading-5 text-mist-100">{binding.content}</p>
                </div>
              );
            })}
          </div>
        </div>

        <div className={`${CARD}`}>
          <h3 className="mb-2 font-display text-[15px] font-semibold text-gold-100">等级剧情节点</h3>
          <div className="flex flex-wrap gap-1.5">
            {story.levelScenarios
              .filter((item) => item.level < 999)
              .map((item) => (
                <span key={item.scenarioId} className={CHIP}>
                  Lv.{item.level} · {item.name} {unlockedSet.has(`${item.scenarioId}:0`) ? '✓' : ''}
                </span>
              ))}
          </div>
        </div>
      </div>
    );
  };

  const renderCityTab = () => {
    if (!city) {
      return <p className="py-10 text-center text-[13px] text-mist-300">正在读取主城 147 建筑与城市事件…</p>;
    }
    const buildCandidates = (city.buildings.length > 0 ? city.buildings : (overview?.city.buildings ?? [])).filter(
      (building) => building.id > 4,
    );
    const selectedBuilding = buildCandidates.find((building) => building.id === selectedBuildingId) ?? null;
    const selectedCopperCost = selectedBuilding?.buildCost ?? 0;
    const selectedMaterialCost = selectedBuilding?.materialConsume ?? 0;
    const selectedAffordable =
      city.wallet.copper >= selectedCopperCost &&
      city.materials.buildingMaterial >= selectedMaterialCost;
    const reloadCity = async () => {
      await useWp12CityStore.getState().fetchCity({ force: true });
      refreshPlayerState();
    };
    const unlockArea = (areaId: number) =>
      run(`area:${areaId}`, async () => {
        const result = await wp12Api.unlockArea(areaId);
        await reloadCity();
        toast('reward', `已解锁区域「${result.area.name}」`, `消耗金币 ${formatNumber(result.goldSpent)}`);
      });
    const build = (buildingId: number) =>
      run(`build:${buildingId}`, async () => {
        const result = await wp12Api.build({ buildingId });
        await reloadCity();
        toast(
          'success',
          `已建造「${result.placed.name}」`,
          `消耗铜钱 ${formatNumber(result.copperSpent)}${result.materialSpent > 0 ? ` · 建材 ${formatNumber(result.materialSpent)}` : ''}`,
        );
      });
    const upgrade = (instanceId: number) =>
      run(`upgrade:${instanceId}`, async () => {
        const result = await wp12Api.upgradeBuilding(instanceId);
        await reloadCity();
        toast('success', `${result.placed.name} 升至 Lv.${result.placed.level}`, `消耗铜钱 ${formatNumber(result.copperSpent)}`);
      });
    const produce = (instanceId: number) =>
      run(`produce:${instanceId}`, async () => {
        const result = await wp12Api.produceBuilding(instanceId);
        await reloadCity();
        toast('reward', `${result.productName} 生产完成`, describeBundle(result.rewards));
      });
    const harvest = (instanceId: number) =>
      run(`harvest:${instanceId}`, async () => {
        const result = await wp12Api.harvestBuilding(instanceId);
        await reloadCity();
        toast('reward', `收获 ${translateTreasureKey(result.treasureName)}`, describeBundle(result.rewards));
      });
    const startEvent = () =>
      run('event:start', async () => {
        const result = await wp12Api.startCityEvent();
        await reloadCity();
        toast('info', '城市奇遇出现', result.event.desc);
      });
    const chooseEvent = (branchId: number) =>
      run(`event:choose:${branchId}`, async () => {
        const result = await wp12Api.chooseCityEvent(branchId);
        await reloadCity();
        if (result.completed) {
          toast('reward', result.event.result?.desc ?? '城市事件结算', describeBundle(result.rewards));
        } else {
          toast('info', '事件推进', `下一阶段：${result.event.stageDesc}`);
        }
      });
    const loadFriend = () =>
      run('friend:load', async () => {
        const id = friendId.trim();
        if (!id) {
          toast('info', '请输入好友的主公 ID');
          return;
        }
        const data = await wp12Api.friendCapital(id);
        setFriendCapital(data);
      });
    const interactFriend = (buildingId: number) =>
      run(`friend:interact:${buildingId}`, async () => {
        if (!friendCapital) return;
        const result = await wp12Api.interactFriend(friendCapital.playerId, buildingId);
        refreshPlayerState();
        toast('reward', `好友主城互动 · ${translateTreasureKey(result.treasureName)} ×${formatNumber(result.amount)}`, describeBundle(result.rewards));
      });

    return (
      <div className="mx-auto flex max-w-[900px] flex-col gap-3">
        <div className={`${CARD} flex flex-wrap items-center justify-between gap-2`}>
          <div className="flex flex-wrap gap-1.5">
            <span className={CHIP}>主公 Lv.{city.playerLevel}</span>
            <span className={CHIP}>铜钱 {formatNumber(city.wallet.copper)}</span>
            <span className={CHIP}>金币 {formatNumber(city.wallet.gold)}</span>
            <span className={CHIP}>灵气 {formatNumber(city.wallet.spirit)}</span>
            <span className={CHIP}>建材 {formatNumber(city.materials.buildingMaterial)}</span>
            <span className={CHIP}>图纸 {formatNumber(city.materials.buildingDrawing)}</span>
            <span className={CHIP}>已建 {city.placed.length} 座 · 已结算事件 {city.completedEventCount}</span>
          </div>
          <button
            type="button"
            className={`${BTN} ${FOCUS_RING}`}
            disabled={busy !== null || city.activeEvent !== null}
            onClick={() => void startEvent()}
          >
            <Swords size={15} aria-hidden="true" />
            {city.activeEvent ? '城市事件进行中' : '触发城市奇遇'}
          </button>
        </div>

        {city.activeEvent ? (
          <div className={`${CARD} border-gold-300/45 bg-[rgba(242,213,143,0.08)]`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-[12px] text-gold-200">
                  城市事件 #{city.activeEvent.eventId} · 阶段 {city.activeEvent.stageIndex + 1}/{city.activeEvent.stageCount} · 累计分 {city.activeEvent.score}
                </div>
                <div className="text-[14px] font-semibold text-mist-100">{city.activeEvent.desc}</div>
                <p className="mt-1 text-[13px] leading-5 text-mist-200">{city.activeEvent.stageDesc}</p>
              </div>
              <span className="text-[12px] text-mist-500">{city.activeEvent.npcDesc}</span>
            </div>
            {city.activeEvent.options.length > 0 ? (
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {city.activeEvent.options.map((option) => (
                  <button
                    key={option.branchId}
                    type="button"
                    className={`${BTN_GHOST} justify-between text-left ${FOCUS_RING}`}
                    disabled={busy !== null}
                    onClick={() => void chooseEvent(option.branchId)}
                  >
                    <span>{option.desc}</span>
                    <span className="shrink-0 text-[12px] text-gold-200">+{option.score}</span>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        <div className={`${CARD}`}>
          <h3 className="mb-2 font-display text-[15px] font-semibold text-gold-100">主城区域 · 5 大浮空岛群</h3>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {city.areas.map((area) => (
              <div key={area.id} className="flex items-center justify-between gap-2 rounded-md border border-mist-300/18 bg-ink-950/40 px-2.5 py-2">
                <div className="min-w-0">
                  <div className="truncate text-[13px] font-semibold text-mist-100">
                    {area.name} <span className="text-[11px] text-mist-500">#{area.id}</span>
                  </div>
                  <div className="text-[12px] text-mist-500">
                    Lv.{area.openLevel} 解锁 · 金币 {formatNumber(area.openGold)}
                  </div>
                </div>
                {area.unlocked ? (
                  <span className="shrink-0 text-[12px] font-semibold text-jade-300">已解锁</span>
                ) : (
                  <button
                    type="button"
                    className={`${BTN} shrink-0 px-2.5 ${FOCUS_RING}`}
                    disabled={busy !== null}
                    onClick={() => void unlockArea(area.id)}
                  >
                    解锁
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className={`${CARD}`}>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-[15px] font-semibold text-gold-100">主城营建 · 147 建筑目录</h3>
            <div className="flex flex-wrap items-center gap-1.5">
              <SelectMenu
                ariaLabel="选择要建造的建筑"
                value={selectedBuildingId === null ? '' : String(selectedBuildingId)}
                onChange={(val) => setSelectedBuildingId(val ? Number(val) : null)}
                placeholder="选择建筑…"
                className="min-w-[180px] max-w-[240px]"
                options={[
                  { value: '', label: '选择建筑…' },
                  ...buildCandidates.map((building) => ({
                    value: String(building.id),
                    label: `#${building.id} ${building.name}（Lv.${building.openLevel} · 铜钱 ${formatNumber(building.buildCost)}${building.materialConsume ? ` · 建材 ${formatNumber(building.materialConsume)}` : ''}）`,
                  })),
                ]}
              />
              <button
                type="button"
                className={`${BTN} ${FOCUS_RING}`}
                disabled={busy !== null || !selectedBuilding || !selectedAffordable}
                onClick={() => selectedBuilding && void build(selectedBuilding.id)}
              >
                {selectedBuilding && !selectedAffordable ? '资源不足' : '建造'}
              </button>
            </div>
          </div>
          {selectedBuilding ? (
            <div
              className={`mb-2 flex flex-wrap items-center gap-2 rounded-md border px-2.5 py-2 text-[12px] ${
                selectedAffordable
                  ? 'border-jade-400/25 bg-jade-400/5 text-mist-200'
                  : 'border-cinnabar-400/30 bg-cinnabar-500/8 text-cinnabar-100'
              }`}
              data-testid="wp12-build-quote"
            >
              <span>建造 #{selectedBuilding.id} {selectedBuilding.name}</span>
              <span>铜钱 {formatNumber(selectedCopperCost)}</span>
              <span>建材 {formatNumber(selectedMaterialCost)}</span>
              <span>
                持有 建材 {formatNumber(city.materials.buildingMaterial)} / 图纸{' '}
                {formatNumber(city.materials.buildingDrawing)}
              </span>
            </div>
          ) : null}
          {city.placed.length === 0 ? (
            <p className="py-3 text-center text-[13px] text-mist-500">尚未建造任何建筑，选择上方建筑开始营建（建筑 5 可生产钱币、29 可收获经验）</p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {city.placed.map((placed) => (
                <div key={placed.id} className="rounded-md border border-gold-300/20 bg-ink-950/45 px-2.5 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-[13px] font-semibold text-mist-100">
                        {placed.name} <span className="text-gold-200">Lv.{placed.level}</span>
                      </div>
                      <div className="text-[12px] text-mist-500">
                        区域 #{placed.areaId} · {placed.productIds.length > 0 ? `配方 ${placed.productIds.length} 个` : '无生产配方'}
                        {placed.nextUpgradeCost !== null ? ` · 下级 ${formatNumber(placed.nextUpgradeCost)} 铜钱` : ' · 已满级'}
                      </div>
                    </div>
                    <span className="shrink-0 text-[12px] text-mist-500">#{placed.id}</span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      className={`${BTN_GHOST} min-h-[34px] px-2 text-[12px] ${FOCUS_RING}`}
                      disabled={busy !== null || placed.nextLevel === null}
                      onClick={() => void upgrade(placed.id)}
                    >
                      升级
                    </button>
                    <button
                      type="button"
                      className={`${BTN_GHOST} min-h-[34px] px-2 text-[12px] ${FOCUS_RING}`}
                      disabled={busy !== null || placed.productIds.length === 0}
                      onClick={() => void produce(placed.id)}
                    >
                      生产
                    </button>
                    <button
                      type="button"
                      className={`${BTN_GHOST} min-h-[34px] px-2 text-[12px] ${FOCUS_RING}`}
                      disabled={busy !== null}
                      onClick={() => void harvest(placed.id)}
                    >
                      收获
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className={`${CARD}`}>
          <h3 className="mb-2 flex items-center gap-1.5 font-display text-[15px] font-semibold text-gold-100">
            <Users size={15} aria-hidden="true" /> 好友主城互访
          </h3>
          <div className="flex flex-wrap items-center gap-1.5">
            <input
              aria-label="好友主公 ID"
              value={friendId}
              onChange={(event) => setFriendId(event.target.value)}
              placeholder="输入好友主公 ID"
              className="min-h-[40px] w-[220px] rounded-md border border-gold-300/30 bg-ink-950 px-2.5 text-[13px] text-mist-100"
            />
            <button type="button" className={`${BTN} ${FOCUS_RING}`} disabled={busy !== null} onClick={() => void loadFriend()}>
              <Compass size={14} aria-hidden="true" />
              探访好友主城
            </button>
          </div>
          {friendCapital ? (
            <div className="mt-2">
              <div className="text-[12px] text-mist-300">
                {friendCapital.name} · Lv.{friendCapital.level} · 已建 {friendCapital.placed.length} 座建筑
              </div>
              {friendCapital.placed.length === 0 ? (
                <p className="mt-1 text-[12px] text-mist-500">好友主城暂无建筑可互动</p>
              ) : (
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {friendCapital.placed.map((item) => (
                    <button
                      key={`${item.buildingId}:${item.areaId}`}
                      type="button"
                      className={`${BTN_GHOST} min-h-[34px] px-2 text-[12px] ${FOCUS_RING}`}
                      disabled={busy !== null}
                      onClick={() => void interactFriend(item.buildingId)}
                    >
                      互动 {item.name} Lv.{item.level}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : null}
        </div>
      </div>
    );
  };

  const renderPatrolTab = () => {
    if (!patrol) {
      return <p className="py-10 text-center text-[13px] text-mist-300">正在读取城市巡查与灵气翻牌…</p>;
    }
    const reloadPatrol = async () => {
      setPatrol(await wp12Api.patrol());
      refreshPlayerState();
    };
    const startPatrol = () =>
      run('patrol:start', async () => {
        const result = await wp12Api.startPatrol();
        await reloadPatrol();
        toast('info', '城市巡查开始', `${result.session.eventName}：${result.session.desc}`);
      });
    const choosePatrol = (sessionId: number, choice: 1 | 2) =>
      run(`patrol:choose:${sessionId}:${choice}`, async () => {
        const result = await wp12Api.choosePatrol(sessionId, choice);
        await reloadPatrol();
        if (result.battleReport) {
          const won = result.won === true;
          toast(
            won ? 'reward' : 'info',
            won
              ? `巡查战斗胜利 · ${translateTreasureKey(result.rewardKind)} ×${formatNumber(result.rewardAmount)}`
              : '巡查战斗失败',
            won ? describeBundle(result.rewards) : '本次未获得巡查奖励，请强化阵容后再来巡查。',
          );
          openReportReplay(result.battleReport, {
            won,
            title: `城市巡查 · ${result.session.eventName}`,
            opponentName: '巡查敌军',
            source: 'city',
            chapterName: '主城巡查',
            rewards: result.rewards,
          });
          return;
        }
        toast(
          'reward',
          `巡查结算 · ${translateTreasureKey(result.rewardKind)} ×${formatNumber(result.rewardAmount)}`,
          describeBundle(result.rewards),
        );
      });
    const replayPatrol = (replayId: string, eventName: string) =>
      run(`patrol:replay:${replayId}`, async () => {
        const replay = await campaignApi.getReplay(replayId);
        openReportReplay(replay.report, {
          won: replay.won,
          title: `城市巡查 · ${eventName}`,
          opponentName: '巡查敌军',
          source: 'city',
          chapterName: '主城巡查',
          rewards: replay.rewards,
        });
      });
    const flip = (kind: Wp12FlipKind) =>
      run(`flip:${kind}`, async () => {
        const result = await wp12Api.flipDraw({ kind });
        await reloadPatrol();
        toast(
          result.special ? 'reward' : 'success',
          `${result.card.name} ×${formatNumber(result.card.value)}`,
          result.special ? `命中 ${result.tier} 档特殊牌` : `保底进度 ${result.state.drawedSinceSpecial[kind]}`,
        );
      });
    const buy = () =>
      run('flip:buy', async () => {
        const result = await wp12Api.flipBuy();
        await reloadPatrol();
        toast('success', '已购买翻牌次数', `消耗铜钱 ${formatNumber(result.copperSpent)}`);
      });
    const refreshFlip = () =>
      run('flip:refresh', async () => {
        const result = await wp12Api.flipRefresh();
        await reloadPatrol();
        toast('info', '翻牌次数已刷新', `剩余 ${result.state.remainingSlots} 次`);
      });
    // Wave 6C T6C-1：巡查槽位购买（服务端校验档位递增/货币扣减，成功后刷新权威状态）
    const buySlot = (slot: number) =>
      run(`patrol:slot:${slot}`, async () => {
        const result = await wp12Api.buyPatrolSlot(slot);
        setSlotConfirm(null);
        await reloadPatrol();
        toast(
          'success',
          '巡查槽位已扩展',
          `已开启槽位 +${result.slot}，消耗${result.currencyLabel} ${formatNumber(result.cost)}，每日巡查派发上限提升至 ${result.currentSlots} 次`,
        );
      });
    // Wave 6C T6C-1：战魂兑换特训符（按 1 份发起，服务端权威扣减）
    const exchangeTalisman = () =>
      run('training:exchange', async () => {
        const result = await wp12Api.exchangeTalisman(1);
        await reloadPatrol();
        toast(
          'success',
          `${result.training.talismanName}兑换成功`,
          `消耗 ${formatNumber(result.costPaid)} ${result.costCurrencyLabel}，获得 ${result.training.talismanName} ×${result.received}`,
        );
      });
    const flipState = patrol.flip;

    return (
      <div className="mx-auto flex max-w-[860px] flex-col gap-3">
        <div className={`${CARD} flex flex-wrap items-center justify-between gap-2`}>
          <div className="flex flex-wrap gap-1.5">
            <span className={CHIP}>铜钱 {formatNumber(patrol.wallet.copper)}</span>
            <span className={CHIP}>灵气 {formatNumber(patrol.wallet.spirit)}</span>
            <span className={CHIP}>翻牌剩余 {flipState.remainingSlots} 次</span>
            <span className={CHIP}>今日已翻 {flipState.usedSlots}</span>
          </div>
          <button
            type="button"
            className={`${BTN} ${FOCUS_RING}`}
            disabled={busy !== null || patrol.activeSession !== null}
            onClick={() => void startPatrol()}
          >
            <Compass size={15} aria-hidden="true" />
            {patrol.activeSession ? '巡查进行中' : '开始城市巡查'}
          </button>
        </div>

        {patrol.activeSession ? (
          <div className={`${CARD} border-gold-300/45 bg-[rgba(242,213,143,0.08)]`}>
            <div className="text-[12px] text-gold-200">巡查事件 #{patrol.activeSession.eventId}</div>
            <div className="text-[14px] font-semibold text-mist-100">{patrol.activeSession.eventName}</div>
            <p className="mt-1 text-[13px] leading-5 text-mist-200">{patrol.activeSession.desc}</p>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {patrol.activeSession.choices.map((choice) => (
                <button
                  key={choice.choice}
                  type="button"
                  className={`${BTN_GHOST} flex-col items-start text-left ${FOCUS_RING}`}
                  disabled={busy !== null}
                  onClick={() => void choosePatrol(patrol.activeSession!.id, choice.choice)}
                >
                  <span className="text-[13px] text-mist-100">{choice.text}</span>
                  <span className="text-[12px] text-gold-200">
                    {choice.awardKind} · 公式 {choice.formula}
                    {choice.fightDifficulty !== null
                      ? ` · 真实战斗 · 难度 ${choice.fightDifficulty}`
                      : ''}
                  </span>
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {patrol.patrolSlots ? (
          <Wp12PatrolSlotsSection
            slots={patrol.patrolSlots}
            wallet={{ copper: patrol.wallet.copper, spirit: patrol.wallet.spirit }}
            busy={busy !== null}
            confirmSlot={slotConfirm}
            onRequestBuy={(slot) => setSlotConfirm(slot)}
            onConfirmBuy={(slot) => void buySlot(slot)}
            onCancelBuy={() => setSlotConfirm(null)}
          />
        ) : null}

        {patrol.training ? (
          <Wp12TrainingSection
            training={patrol.training}
            busy={busy !== null}
            onExchange={() => void exchangeTalisman()}
          />
        ) : null}

        <div className={`${CARD}`}>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-[15px] font-semibold text-gold-100">灵气采集翻牌 · 三个特殊牌槽位</h3>
            <div className="flex flex-wrap items-center gap-1.5">
              <button type="button" className={`${BTN_GHOST} min-h-[36px] px-2.5 text-[12px] ${FOCUS_RING}`} disabled={busy !== null} onClick={() => void buy()}>
                购买次数 · {formatNumber(flipState.nextBuyCost)} 铜钱（{flipState.boughtSlots}/{flipState.buyLimit}）
              </button>
              <button type="button" className={`${BTN_GHOST} min-h-[36px] px-2.5 text-[12px] ${FOCUS_RING}`} disabled={busy !== null || flipState.refreshes >= 1} onClick={() => void refreshFlip()}>
                <RefreshCw size={13} aria-hidden="true" /> 刷新次数（每日 1 次）
              </button>
            </div>
          </div>
          <div className="grid gap-2 sm:grid-cols-3">
            {(['mana', 'money', 'enchant'] as const).map((kind) => {
              const label = kind === 'mana' ? '灵气牌' : kind === 'money' ? '钱币牌' : '强化石牌';
              const cards = patrol.specialCards.filter((card) => card.awardKind === kind);
              return (
                <div key={kind} className="rounded-md border border-mist-300/18 bg-ink-950/40 px-2.5 py-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[13px] font-semibold text-mist-100">{label}</span>
                    <span className="text-[12px] text-mist-500">
                      已翻 {flipState.drawsByKind[kind]} · 保底 {flipState.drawedSinceSpecial[kind]}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {cards.map((card) => (
                      <span key={card.id} className="rounded bg-white/5 px-1.5 py-0.5 text-[11px] text-mist-300" title={`保底 ${card.drawedCards} 次后可用`}>
                        {card.name}（{card.awardValue}）
                      </span>
                    ))}
                  </div>
                  <button
                    type="button"
                    className={`${BTN} mt-2 w-full ${FOCUS_RING}`}
                    disabled={busy !== null || flipState.remainingSlots <= 0}
                    onClick={() => void flip(kind)}
                  >
                    <Gift size={14} aria-hidden="true" />
                    翻一张{label}
                  </button>
                </div>
              );
            })}
          </div>
          <p className="mt-2 text-[12px] leading-5 text-mist-500">
            每日免费 3 槽，可另购 3 槽并每日刷新 1 次；某花色连续未出特殊牌达 30 / 60 / 90 次后逐档开启特殊牌概率（原版 managather_specialcardss.chance）。
          </p>
        </div>

        <div className={`${CARD}`}>
          <h3 className="mb-2 font-display text-[15px] font-semibold text-gold-100">区域巡查收益档位</h3>
          <div className="flex flex-wrap gap-1.5">
            {patrol.areaBonusValues.map((bonus) => (
              <span key={bonus.id} className={CHIP}>
                区域 #{bonus.id} · 资源类型 {bonus.idTreasureType} · 当前 {formatNumber(bonus.value)}
              </span>
            ))}
          </div>
        </div>

        {patrol.recentSessions.filter((item) => item.status === 'DONE').length > 0 ? (
          <div className={`${CARD}`}>
            <h3 className="mb-2 font-display text-[15px] font-semibold text-gold-100">最近巡查结算</h3>
            <div className="flex flex-col gap-1.5">
              {patrol.recentSessions
                .filter((item) => item.status === 'DONE')
                .slice(0, 5)
                .map((session) => (
                  <div key={session.id} className="flex items-center justify-between gap-2 text-[12px] text-mist-300">
                    <span>
                      #{session.id} {session.eventName}
                      {session.won === true ? ' · 战斗胜利' : session.won === false ? ' · 战斗失败' : ''}
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="text-gold-200">
                        {session.rewardKind ? translateTreasureKey(session.rewardKind) : '已结算'} ×{session.rewardAmount ?? 0}
                      </span>
                      {session.battleReplayId ? (
                        <button
                          type="button"
                          className={`${BTN_GHOST} min-h-[30px] px-2 text-[11px] ${FOCUS_RING}`}
                          disabled={busy !== null}
                          onClick={() =>
                            void replayPatrol(session.battleReplayId!, session.eventName)
                          }
                        >
                          回放
                        </button>
                      ) : null}
                    </div>
                  </div>
                ))}
            </div>
          </div>
        ) : null}
      </div>
    );
  };

  return (
    <section
      aria-label="珍宝图鉴与主城指引"
      className="pointer-events-auto relative flex h-full min-h-0 w-full min-w-0 flex-col overflow-hidden bg-gradient-to-b from-[rgba(12,20,36,0.97)] via-[rgba(10,17,31,0.98)] to-[rgba(8,13,25,0.99)] text-mist-100"
    >
      <header className="flex min-h-[56px] shrink-0 flex-wrap items-center gap-1.5 border-b border-gold-300/20 px-2 py-1 sm:px-3">
        <div className="flex min-w-0 items-center gap-2 pr-1">
          <BookOpen size={20} className="shrink-0 text-gold-200" aria-hidden="true" />
          <div className="min-w-0">
            <h2 className="gold-text truncate font-display text-[18px] font-semibold leading-tight sm:text-[20px]">
              珍宝图鉴 · 仙城指引
            </h2>
            <p className="hidden truncate text-[12px] text-mist-500 xl:block">
              WP12 · 原版 42 表内容与主城经营（{overview?.meta.totalTableRows ?? 6787} 行）
            </p>
          </div>
        </div>
        <nav aria-label="珍宝图鉴与主城指引页签" className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto">
          {TAB_DEFS.map((item) => {
            const active = item.key === tab;
            const Icon = item.icon;
            return (
              <button
                key={item.key}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => setTab(item.key)}
                className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-[13px] font-medium transition-[color,background-color] duration-150 ${
                  active ? 'bg-[rgba(242,213,143,0.14)] text-gold-100' : 'text-mist-300 hover:bg-white/5 hover:text-mist-100'
                } ${FOCUS_RING}`}
              >
                <Icon size={14} aria-hidden="true" />
                {item.label}
              </button>
            );
          })}
        </nav>
        <button
          type="button"
          onClick={() => closeModal()}
          aria-label="关闭珍宝图鉴与仙城指引"
          className={`inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full text-mist-200 hover:bg-white/8 hover:text-gold-100 ${FOCUS_RING}`}
        >
          <X size={19} aria-hidden="true" />
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3 sm:px-4">
        {!isAuthenticated ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
            <BookOpen size={28} className="text-gold-200" aria-hidden="true" />
            <p className="text-[14px] text-mist-200">入籍并登录主公后，即可收集珍宝拼图、查看解锁预告与经营主城。</p>
            <button type="button" className={`${BTN} ${FOCUS_RING}`} onClick={() => openModal({ type: 'auth' })}>
              前往入籍 / 登录
            </button>
          </div>
        ) : tab === 'codex' ? (
          renderCodexTab()
        ) : tab === 'guides' ? (
          renderGuidesTab()
        ) : tab === 'story' ? (
          renderStoryTab()
        ) : tab === 'city' ? (
          renderCityTab()
        ) : (
          renderPatrolTab()
        )}
      </div>
    </section>
  );
}
