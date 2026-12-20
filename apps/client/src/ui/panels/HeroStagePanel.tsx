import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowLeft,
  ArrowUpCircle,
  BookOpen,
  ChevronUp,
  Maximize2,
  Search,
  Shield,
  Sparkles,
  Star,
  Swords,
  X,
} from 'lucide-react';
import { computeHeroCombatPower, type CodexResponse, type HeroState } from '@js/shared';
import {
  ASCENSION_TIERS,
  buildHeroDisplayList,
  getHeroAvatarUrl,
  getHeroClassLabel,
  getHeroPortraitUrlForTier,
  getUnlockedAscensionTier,
  type AscensionTier,
  type FactionKey,
  type MergedHeroDisplayItem,
} from '../../assets/hero-visuals';
import type { HeroPortraitTier } from '../../assets/hero-visual-resolver';
import { formatNumber, formatPercent, formatRewards } from '../../lib/format';
import { phase5Api } from '../../net/phase5-api';
import { HeroBackdropCanvas } from '../../scenes/hero/HeroBackdropCanvas';
import { resolveHeroVisualId, useHeroGenderStore } from '../../stores/hero-gender-store';
import { usePlayerStore } from '../../stores/player-store';
import { getSkillIconUrl } from '../../lib/p7-assets';
import { useUiStore } from '../../stores/ui-store';
import { FOCUS_RING } from '../lib/styles';
import { HeroShowcaseSlot, HeroVisualModeSwitch, useHeroShowcase } from '../visual/HeroVisualShowcase';
import { STAGE_DEFAULT_ORDER, type ShowcaseMode } from '../visual/hero-showcase';

type StageTabKey = 'growth' | 'skills' | 'ascend' | 'bio';
type FilterKey = 'OWNED' | 'ALL' | FactionKey;

const FILTER_OPTIONS: readonly { key: FilterKey; label: string }[] = [
  { key: 'OWNED', label: '已拥有' },
  { key: 'ALL', label: '全图鉴' },
  { key: 'SHEN', label: '神域' },
  { key: 'SHU', label: '蜀汉' },
  { key: 'WEI', label: '曹魏' },
  { key: 'WU', label: '东吴' },
  { key: 'QUN', label: '群雄' },
];

export interface HeroStagePanelProps {
  initialTemplateId?: string;
  /** 初始请求的展示形态（测试/外部直达用）；不可用时按舞台默认优先级回退。 */
  initialMode?: ShowcaseMode | null;
}

/**
 * 全量 395 名武将沉浸式全屏养成与三阶突破舞台（适配 640×360 手机横屏）：
 * - 顶部：返回 + 阵营/已拥有筛选 + 关键词快搜 + 流畅头像列；
 * - 左侧：全屏二次元国潮立绘舞台 + 三阶形态实时演化（初阶 / 升阶华服 / 封神神环）；
 * - 右侧：真实服务端权威升级（+1 / +10）、升星突破、专属绝技查看、全量将谱收录进度与传记。
 */
const EMPTY_HEROES: readonly HeroState[] = [];
const EMPTY_FORMATION: readonly { slot: number; heroId: string }[] = [];

export function HeroStagePanel({ initialTemplateId, initialMode = null }: HeroStagePanelProps) {
  const ownedHeroes = usePlayerStore((state) => state.snapshot?.heroes ?? EMPTY_HEROES);
  const formation = usePlayerStore((state) => state.snapshot?.formation ?? EMPTY_FORMATION);
  const player = usePlayerStore((state) => state.snapshot?.player ?? null);
  const closeModal = useUiStore((state) => state.closeModal);
  const openModal = useUiStore((state) => state.openModal);

  const deployedHeroIds = useMemo(() => new Set(formation.map((item) => item.heroId)), [formation]);
  const deployedSlotMap = useMemo(() => new Map(formation.map((item) => [item.heroId, item.slot])), [formation]);

  const allHeroes = useMemo(() => {
    const base = buildHeroDisplayList(ownedHeroes);
    return [...base].sort((a, b) => {
      const aDeployed = a.ownedState ? deployedHeroIds.has(a.ownedState.id) : false;
      const bDeployed = b.ownedState ? deployedHeroIds.has(b.ownedState.id) : false;
      if (aDeployed !== bDeployed) return Number(bDeployed) - Number(aDeployed);
      if (aDeployed && bDeployed) {
        const aMain = Boolean(a.ownedState?.isMainHero);
        const bMain = Boolean(b.ownedState?.isMainHero);
        if (aMain !== bMain) return Number(bMain) - Number(aMain);
        return (deployedSlotMap.get(a.ownedState!.id) ?? 99) - (deployedSlotMap.get(b.ownedState!.id) ?? 99);
      }
      return 0;
    });
  }, [ownedHeroes, deployedHeroIds, deployedSlotMap]);

  const [filter, setFilter] = useState<FilterKey>('OWNED');
  const [searchText, setSearchText] = useState('');
  const [selectedId, setSelectedId] = useState<string>(() => {
    if (initialTemplateId && allHeroes.some((h) => h.templateId === initialTemplateId)) {
      return initialTemplateId;
    }
    return allHeroes[0]?.templateId ?? 'hero_main';
  });
  const [activeTab, setActiveTab] = useState<StageTabKey>('growth');
  const [previewTier, setPreviewTier] = useState<AscensionTier>(1);
  const [requestedStageMode, setRequestedStageMode] = useState<ShowcaseMode | null>(initialMode);
  const [tierFallback, setTierFallback] = useState<Record<string, boolean>>({});
  const [inspectOpen, setInspectOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [codex, setCodex] = useState<CodexResponse | null>(null);

  useEffect(() => {
    if (!inspectOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setInspectOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [inspectOpen]);

  useEffect(() => {
    void phase5Api
      .codex()
      .then((data) => setCodex(data))
      .catch(() => undefined);
  }, [ownedHeroes.length]);

  const filteredHeroes = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    const list = allHeroes.filter((h) => {
      if (filter === 'OWNED' && !h.owned) return false;
      if (filter !== 'OWNED' && filter !== 'ALL' && h.catalog.faction !== filter) return false;
      if (q && !h.catalog.name.toLowerCase().includes(q) && !h.catalog.title.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
    return list.length > 0 ? list : allHeroes.slice(0, 20);
  }, [allHeroes, filter, searchText]);

  const current: MergedHeroDisplayItem = useMemo(() => {
    return (
      allHeroes.find((item) => item.templateId === selectedId) ??
      filteredHeroes[0] ??
      allHeroes[0]!
    );
  }, [allHeroes, filteredHeroes, selectedId]);

  const unlockedTier = getUnlockedAscensionTier(current.star);
  useEffect(() => {
    setPreviewTier(unlockedTier);
  }, [current.templateId, unlockedTier]);

  const heroGender = useHeroGenderStore((state) => state.gender);
  const genderSaving = useHeroGenderStore((state) => state.saving);
  const setHeroGender = useHeroGenderStore((state) => state.setGender);
  const visualHeroId = resolveHeroVisualId(current.templateId, heroGender);

  const stageTier = `tier${previewTier}` as HeroPortraitTier;
  const stageShowcase = useHeroShowcase(visualHeroId, stageTier, requestedStageMode, STAGE_DEFAULT_ORDER);

  const codexEntry = useMemo(
    () => codex?.entries.find((e) => e.templateId === current.templateId) ?? null,
    [codex, current.templateId],
  );

  const handleLevelUp = async (steps: number) => {
    if (!current.ownedState || busy) return;
    setBusy(`lv:${steps}`);
    try {
      const response = await phase5Api.heroLevelUp(current.ownedState.id, steps);
      usePlayerStore.getState().applySnapshot(response.playerState);
      useUiStore.getState().pushToast({
        tone: 'success',
        title: `${response.hero.name} 升至 Lv.${response.hero.level}`,
        message: `提升 ${response.levelsGained} 级 · 消耗 ${formatRewards(response.cost)}`,
      });
    } catch {
      // http 层已提示
    } finally {
      setBusy(null);
    }
  };

  const handleAscend = async () => {
    if (!current.ownedState || busy) return;
    setBusy('ascend');
    try {
      const response = await phase5Api.heroAscend(current.ownedState.id);
      usePlayerStore.getState().applySnapshot(response.playerState);
      useUiStore.getState().pushToast({
        tone: 'reward',
        title: `${response.hero.name} 突破至 ${response.toStar} 星`,
        message: `形态进阶 · 消耗 ${formatRewards(response.cost)}`,
      });
      void phase5Api.codex().then((data) => setCodex(data)).catch(() => undefined);
    } catch {
      // http 层已提示
    } finally {
      setBusy(null);
    }
  };

  const tierMeta = ASCENSION_TIERS[previewTier - 1] ?? ASCENSION_TIERS[0]!;
  const tierKey = `${visualHeroId}:t${previewTier}`;
  const activePortraitUrl =
    previewTier === 1 || tierFallback[tierKey]
      ? (getHeroPortraitUrlForTier(visualHeroId, 1) ?? current.portraitUrl)
      : (getHeroPortraitUrlForTier(visualHeroId, previewTier) ?? getHeroPortraitUrlForTier(visualHeroId, 1) ?? current.portraitUrl);
  const portraitFilter = tierMeta.filterCss !== 'none' ? tierMeta.filterCss : '';
  const hasStageVisual = stageShowcase.selection.mode !== null;
  const activeStageMode =
    stageShowcase.resolvedKind && stageShowcase.resolvedKind !== 'none'
      ? stageShowcase.resolvedKind
      : stageShowcase.selection.mode;
  const heroPower = computeHeroCombatPower(
    current.ownedState?.stats ?? { ...current.stats, dmgBonus: 0, dmgReduction: 0, initRage: 0 },
  );
  // 控制顶部横滚列表渲染上限以保持 60fps 丝滑（搜索或筛选后直接展示前 60 位）
  const visibleAvatarStrip = filteredHeroes.slice(0, 60);

  const qualityFrameStyle =
    current.catalog.quality === 'GOD'
      ? {
          borderColor: 'rgba(253, 224, 71, 0.82)',
          boxShadow: 'inset 0 0 28px rgba(250, 204, 21, 0.22), 0 0 24px rgba(250, 204, 21, 0.2)',
        }
      : current.catalog.quality === 'RED'
        ? {
            borderColor: 'rgba(251, 113, 133, 0.72)',
            boxShadow: 'inset 0 0 22px rgba(244, 63, 94, 0.18)',
          }
        : current.catalog.quality === 'GOLD'
          ? {
              borderColor: 'rgba(244, 211, 130, 0.52)',
              boxShadow: 'inset 0 0 14px rgba(244, 211, 130, 0.12)',
            }
          : current.catalog.quality === 'PURPLE'
            ? { borderColor: 'rgba(192, 132, 252, 0.48)' }
            : { borderColor: 'rgba(125, 211, 252, 0.35)' };

  return (
    <div
      data-testid="hero-stage-panel"
      className="relative flex h-full w-full flex-col overflow-hidden bg-[#0a1224] text-mist-100 select-none hud-safe"
    >
      {/* 随阵营过渡的全屏底幕 */}
      <motion.div
        key={`bg-${current.theme.key}`}
        aria-hidden="true"
        initial={{ opacity: 0.7 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.25 }}
        className="pointer-events-none absolute inset-0"
        style={{ backgroundImage: current.theme.stageGradient }}
      />
      <HeroBackdropCanvas
        accentHex={current.theme.accentHex}
        secondaryHex={current.theme.secondaryHex}
        particleHex={current.theme.particleHex}
      />

      {/* 顶部紧凑导航与筛选条（单行 38px） */}
      <header className="relative z-20 flex h-10 shrink-0 items-center gap-1.5 border-b border-gold-300/20 bg-ink-950/65 px-2.5 sm:h-11 sm:gap-2 sm:px-4">
        <button
          type="button"
          onClick={() => closeModal()}
          aria-label="返回主城"
          className={`inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-gold-300/35 bg-ink-900/75 px-2 text-xs font-bold text-mist-100 hover:border-gold-200/70 active:scale-95 ${FOCUS_RING}`}
        >
          <ArrowLeft size={14} className="text-gold-300" aria-hidden="true" />
          <span className="hidden sm:inline">主城</span>
        </button>

        {/* 阵营/拥有筛选 */}
        <div className="scrollbar-none flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
          {FILTER_OPTIONS.map((opt) => {
            const active = filter === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                onClick={() => setFilter(opt.key)}
                className={`h-6 shrink-0 rounded px-2 text-[10px] font-bold transition-colors ${
                  active
                    ? 'bg-gold-300/25 text-gold-200 ring-1 ring-gold-300/50'
                    : 'bg-ink-900/55 text-mist-300 hover:text-mist-100'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {/* 快速搜索（395 位名将秒找） */}
        <label className="relative flex h-7 w-24 shrink-0 items-center sm:w-36">
          <Search size={11} className="pointer-events-none absolute left-2 text-mist-400" aria-hidden="true" />
          <input
            type="text"
            value={searchText}
            onChange={(e) => {
              setSearchText(e.target.value);
              if (e.target.value.trim() && filter === 'OWNED') setFilter('ALL');
            }}
            placeholder={`搜${allHeroes.length}名将`}
            className="h-full w-full rounded-md border border-white/15 bg-ink-950/80 pl-6 pr-2 text-[10px] text-mist-100 placeholder:text-mist-500 focus:border-gold-300/60 focus:outline-none"
          />
        </label>

        {player ? (
          <div className="tabular hidden shrink-0 items-center gap-2 text-[10px] text-gold-200 md:flex">
            <span>铜 {formatNumber(player.copper)}</span>
            <span>灵 {formatNumber(player.spirit)}</span>
          </div>
        ) : null}
      </header>

      {/* 主体：左 46% 全身立绘陈列舞台（完整展示头冠至鞋靴与兵器，零裁切） + 右 54% 养成与名将切换 */}
      <div className="relative z-10 flex min-h-0 flex-1 flex-row gap-2 overflow-hidden p-2 sm:gap-3 sm:p-3">
        {/* 左：全高全身立绘陈列台 */}
        <div
          className="relative flex w-[46%] min-w-[240px] flex-col overflow-hidden rounded-xl border bg-[#0d1629]/85"
          style={qualityFrameStyle}
        >
          {/* 悬浮左上角名号卡（紧凑半透明，不遮挡人物主体） */}
          <div className="pointer-events-none absolute left-2 top-2 z-20 max-w-[62%] rounded-lg border border-white/12 bg-ink-950/72 px-2.5 py-1.5 backdrop-blur-md">
            <div className="flex items-center gap-1.5 text-[10px] font-bold">
              <span style={{ color: current.theme.badgeText }}>
                {current.theme.label} · {current.qualityMeta.label}
              </span>
              {current.ownedState && deployedHeroIds.has(current.ownedState.id) ? (
                <span className="rounded bg-jade-400/25 px-1.5 py-px text-[9px] font-black text-jade-200 ring-1 ring-jade-300/50">
                  上阵中
                </span>
              ) : null}
              {!current.owned ? <span className="text-mist-400">未收录</span> : null}
            </div>
            <h1 className="gold-text mt-0.5 truncate font-display text-base font-black tracking-tight sm:text-xl">
              {current.catalog.name}
            </h1>
            <div className="flex items-center gap-1.5 text-[10px] text-mist-300">
              <span className="truncate">{current.catalog.title}</span>
              <span className="text-gold-300">{'★'.repeat(Math.min(current.star, 6))}</span>
            </div>
          </div>

          {/* 悬浮右上角：三阶分段切换 + 全屏全身鉴赏按钮 */}
          <div className="absolute right-2 top-2 z-20 flex flex-col items-end gap-1.5">
            {current.templateId === 'hero_main' ? (
              <div className="inline-flex overflow-hidden rounded-lg border border-gold-300/45 bg-ink-950/85 backdrop-blur-md">
                {(['MALE', 'FEMALE'] as const).map((g) => {
                  const active = heroGender === g;
                  return (
                    <button
                      key={g}
                      type="button"
                      disabled={genderSaving}
                      onClick={() => {
                        void setHeroGender(g);
                        useUiStore.getState().pushToast({
                          tone: 'info',
                          title: g === 'FEMALE' ? '已切换为女主形象（云策）' : '已切换为男主形象（云策）',
                        });
                      }}
                      className={`px-2 py-1 text-[10px] font-bold transition-colors ${
                        active ? 'bg-gold-300 text-ink-950' : 'text-mist-200 hover:bg-white/10'
                      }`}
                    >
                      {g === 'MALE' ? '男主' : '女主'}
                    </button>
                  );
                })}
              </div>
            ) : null}
            <div className="inline-flex flex-col overflow-hidden rounded-lg border border-white/15 bg-ink-950/78 backdrop-blur-md">
              {ASCENSION_TIERS.map((tier) => {
                const active = previewTier === tier.tier;
                const locked = current.owned && tier.tier > unlockedTier;
                return (
                  <button
                    key={tier.tier}
                    type="button"
                    onClick={() => setPreviewTier(tier.tier)}
                    className={`px-2 py-1 text-[10px] font-bold transition-colors ${
                      active
                        ? 'bg-gold-300 text-ink-950'
                        : 'text-mist-200 hover:bg-white/10'
                    }`}
                  >
                    {tier.label}
                    {locked ? '·锁' : ''}
                  </button>
                );
              })}
            </div>
            {activePortraitUrl ? (
              <button
                type="button"
                onClick={() => {
                  if (activePortraitUrl) setInspectOpen(true);
                }}
                aria-label="全屏查看全身立绘"
                title="全屏查看全身立绘"
                className={`inline-flex h-7 items-center gap-1 rounded-lg border border-white/20 bg-ink-950/78 px-2 text-[10px] font-bold text-mist-100 backdrop-blur-md transition-colors hover:border-gold-300/60 hover:text-gold-200 ${FOCUS_RING}`}
              >
                <Maximize2 size={11} aria-hidden="true" />
                <span className="hidden sm:inline">全身</span>
              </button>
            ) : null}
          </div>

          {/* 全高全身立绘展示区（object-contain 完整呈现头顶至脚底，零遮罩截断） */}
          <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-1.5 sm:p-2">
            {previewTier >= 2 ? (
              <div
                aria-hidden="true"
                className="animate-spin-slow pointer-events-none absolute h-52 w-52 rounded-full border-2 border-dashed opacity-45 sm:h-64 sm:w-64"
                style={{
                  borderColor: tierMeta.frameAccent,
                  boxShadow: `0 0 36px ${tierMeta.rimTint}`,
                }}
              />
            ) : null}
            {hasStageVisual ? (
              stageShowcase.selection.mode === 'portrait2d' ? (
                <button
                  type="button"
                  onClick={() => {
                    if (activePortraitUrl) setInspectOpen(true);
                  }}
                  aria-label={`点击放大查看${current.catalog.name}完整形象`}
                  className={`relative z-10 flex h-full w-full items-center justify-center focus:outline-none ${
                    activePortraitUrl ? 'cursor-zoom-in' : 'cursor-default'
                  }`}
                >
                  <HeroShowcaseSlot
                    heroId={visualHeroId}
                    tier={stageTier}
                    selection={stageShowcase.selection}
                    alt={current.catalog.name}
                    className="flex h-full w-full items-center justify-center"
                    portraitClassName="animate-hero-breathe h-full w-full rounded-lg object-contain shadow-[0_8px_28px_rgba(0,0,0,0.45)]"
                    portraitStyle={{ filter: portraitFilter || undefined }}
                    onResolved={stageShowcase.handleResolved}
                  />
                </button>
              ) : (
                <div className="relative z-10 flex h-full w-full items-center justify-center">
                  <HeroShowcaseSlot
                    heroId={visualHeroId}
                    tier={stageTier}
                    selection={stageShowcase.selection}
                    alt={current.catalog.name}
                    className="flex h-full w-full items-center justify-center"
                    onResolved={stageShowcase.handleResolved}
                  />
                </div>
              )
            ) : (
              <div
                key={`${current.templateId}-placeholder`}
                data-testid="hero-portrait-placeholder"
                className="relative z-10 flex h-full w-full flex-col items-center justify-center gap-2 px-4 text-center"
              >
                <div
                  className="flex h-20 w-20 items-center justify-center rounded-full border-2 font-display text-3xl font-black shadow-lg sm:h-24 sm:w-24 sm:text-4xl"
                  style={{
                    borderColor: `${current.theme.accentHex}b3`,
                    background: `radial-gradient(circle at 35% 30%, ${current.theme.accentHex}38, rgba(10,18,36,0.92))`,
                    color: current.theme.badgeText,
                    boxShadow: `0 0 28px ${current.theme.accentHex}33`,
                  }}
                >
                  {current.catalog.name.slice(0, 1)}
                </div>
                <div className="space-y-0.5">
                  <div className="font-display text-base font-black tracking-wider text-mist-100 sm:text-lg">
                    {current.catalog.name}
                  </div>
                  <div className="text-[11px] font-medium" style={{ color: current.theme.accentHex }}>
                    {current.catalog.title}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 底部：展示形态手动切换（Live2D / 3D / 2D，缺失模式置灰）+ 实际渲染形态提示 */}
          <div className="pointer-events-none absolute inset-x-2 bottom-2 z-30 flex flex-col items-center gap-1">
            <div className="pointer-events-auto max-w-full">
              <HeroVisualModeSwitch
                plan={stageShowcase.plan}
                value={activeStageMode}
                onChange={(mode) => setRequestedStageMode(mode)}
                size="sm"
              />
            </div>
            <div
              data-testid="stage-visual-status"
              data-fell-back={stageShowcase.status.fellBack ? 'true' : 'false'}
              className="max-w-full truncate rounded-full border border-white/10 bg-ink-950/72 px-2 py-0.5 text-[9px] font-medium text-gold-100 backdrop-blur-md"
            >
              {stageShowcase.status.text}
            </div>
          </div>
        </div>

        {/* 右：紧凑养成/绝技/突破/传记面板 + 底部武将头像快捷栏 */}
        <div className="game-panel flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-xl">
          {/* 页签条 */}
          <div className="flex shrink-0 items-center justify-between gap-1 border-b border-gold-300/20 bg-ink-950/60 px-2.5 py-1.5">
            <div className="flex items-center gap-1">
              {[
                { key: 'growth' as const, label: '养成', icon: Shield },
                { key: 'skills' as const, label: '绝技', icon: Swords },
                { key: 'ascend' as const, label: '突破', icon: Sparkles },
                { key: 'bio' as const, label: '图鉴', icon: BookOpen },
              ].map((t) => {
                const Icon = t.icon;
                const active = activeTab === t.key;
                return (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setActiveTab(t.key)}
                    className={`inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-bold transition-colors ${
                      active
                        ? 'bg-gold-300/22 text-gold-200 ring-1 ring-gold-300/45'
                        : 'text-mist-300 hover:bg-white/8'
                    }`}
                  >
                    <Icon size={12} aria-hidden="true" />
                    {t.label}
                  </button>
                );
              })}
            </div>
            <div className="tabular text-[11px] font-bold text-gold-200">
              战力 {formatNumber(heroPower)}
            </div>
          </div>

          {/* 内容滚动区 */}
          <div className="thin-scroll min-h-0 flex-1 overflow-y-auto p-2.5 sm:p-3">
            {activeTab === 'growth' ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between rounded-lg border border-white/10 bg-ink-900/55 px-2.5 py-1.5 text-xs">
                  <span className="text-mist-300">
                    {getHeroClassLabel(current.catalog.heroClass)} · {current.catalog.weaponLabel}
                  </span>
                  <span className="tabular font-bold text-gold-200">
                    Lv.{current.level} · {current.star}★（{tierMeta.label}）
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    { label: '生命', val: formatNumber(current.stats.hp) },
                    { label: '攻击', val: formatNumber(current.stats.atk) },
                    { label: '防御', val: formatNumber(current.stats.def) },
                    { label: '速度', val: formatNumber(current.stats.speed) },
                    { label: '暴击', val: formatPercent(current.stats.critRate) },
                    { label: '暴伤', val: formatPercent(current.stats.critDamage) },
                  ].map((s) => (
                    <div key={s.label} className="rounded-lg border border-white/8 bg-white/[0.04] px-2 py-1.5">
                      <div className="text-[10px] text-mist-400">{s.label}</div>
                      <div className="tabular text-xs font-bold text-mist-100 sm:text-sm">{s.val}</div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {activeTab === 'skills' ? (
              <div className="space-y-1.5">
                {current.catalog.skills.map((sk) => (
                  <div
                    key={sk.id}
                    className="rounded-lg border border-gold-300/20 bg-ink-900/60 p-2"
                  >
                    <div className="flex items-center gap-2">
                      <img
                        src={getSkillIconUrl(sk.id)}
                        alt={sk.name}
                        className="h-7 w-7 shrink-0 rounded-md border border-gold-300/30 bg-black/35 object-cover"
                        loading="lazy"
                      />
                      <span
                        className={`rounded px-1.5 py-px text-[9px] font-black ${
                          sk.kind === '绝技'
                            ? 'bg-amber-400 text-slate-950'
                            : 'bg-white/12 text-gold-200'
                        }`}
                      >
                        {sk.kind}
                      </span>
                      <span className="text-xs font-bold text-mist-100">{sk.name}</span>
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-mist-300">{sk.summary}</p>
                  </div>
                ))}
              </div>
            ) : null}

            {activeTab === 'ascend' ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between rounded-lg border border-gold-300/25 bg-gold-400/[0.08] px-2.5 py-2 text-xs">
                  <div>
                    <div className="font-bold text-gold-200">
                      当前形态：{ASCENSION_TIERS[unlockedTier - 1]?.label} · {ASCENSION_TIERS[unlockedTier - 1]?.subtitle}
                    </div>
                    <div className="mt-0.5 text-[10px] text-mist-300">
                      持有同名将魂碎片：<b className="tabular text-gold-100">{codexEntry?.fragments ?? 0}</b>
                    </div>
                  </div>
                  <div className="flex items-center gap-0.5 text-gold-300">
                    {Array.from({ length: 6 }, (_, i) => (
                      <Star
                        key={i}
                        size={12}
                        className={i < current.star ? 'fill-gold-300 text-gold-300' : 'text-mist-500/40'}
                      />
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {ASCENSION_TIERS.map((tier) => {
                    const reached = current.owned && unlockedTier >= tier.tier;
                    return (
                      <button
                        key={tier.tier}
                        type="button"
                        onClick={() => setPreviewTier(tier.tier)}
                        className={`rounded-lg border p-2 text-left transition-colors ${
                          previewTier === tier.tier
                            ? 'border-gold-300 bg-gold-300/15'
                            : 'border-white/10 bg-ink-900/55'
                        }`}
                      >
                        <div className="flex items-center justify-between text-[11px] font-bold">
                          <span style={{ color: tier.frameAccent }}>{tier.label}</span>
                          <span className="text-[9px] text-mist-400">{reached ? '已觉醒' : '预览'}</span>
                        </div>
                        <div className="mt-0.5 text-[10px] text-mist-200">{tier.subtitle}</div>
                        <div className="mt-0.5 text-[9px] text-mist-400">{tier.unlockRequirement}</div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {activeTab === 'bio' ? (
              <div className="space-y-2 text-xs">
                <div className="rounded-lg border border-gold-300/20 bg-ink-900/55 p-2.5">
                  <div className="text-[11px] italic text-gold-200">「{current.catalog.quote}」</div>
                  <p className="mt-1.5 leading-relaxed text-mist-300">{current.catalog.bio}</p>
                </div>
                <div className="flex items-center justify-between rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-2 text-[11px]">
                  <span className="text-mist-300">全服将谱收录进度</span>
                  <span className="tabular font-bold text-gold-200">
                    {codex?.ownedCount ?? ownedHeroes.length} / {codex?.totalCount ?? allHeroes.length}
                  </span>
                </div>
              </div>
            ) : null}
          </div>

          {/* 右栏底部：紧凑武将头像快捷切换条（释放左侧 100% 纵高给全身立绘） */}
          <div className="scrollbar-none flex shrink-0 items-center gap-1.5 overflow-x-auto border-t border-white/10 bg-ink-950/65 px-2.5 py-1.5">
            {visibleAvatarStrip.map((hero) => {
              const selected = hero.templateId === current.templateId;
              const isDeployed = Boolean(hero.ownedState && deployedHeroIds.has(hero.ownedState.id));
              return (
                <button
                  key={hero.templateId}
                  type="button"
                  onClick={() => setSelectedId(hero.templateId)}
                  title={`${hero.catalog.name} · ${hero.catalog.title}${isDeployed ? '（已上阵）' : ''}`}
                  className={`relative h-9 w-9 shrink-0 overflow-hidden rounded-lg border-2 transition-transform active:scale-95 ${
                    selected
                      ? 'border-gold-200 shadow-[0_0_12px_rgba(244,211,130,0.65)]'
                      : isDeployed
                        ? 'border-jade-300/80 opacity-100 hover:border-gold-300/70'
                        : hero.owned
                          ? 'border-white/25 opacity-90 hover:border-gold-300/60'
                          : 'border-white/10 opacity-45 hover:opacity-80'
                  }`}
                >
                  {isDeployed ? (
                    <span className="pointer-events-none absolute right-0 top-0 z-10 rounded-bl bg-jade-500/90 px-1 text-[7px] font-black leading-tight text-slate-950">
                      阵
                    </span>
                  ) : null}
                  {(() => {
                    const thumbAvatarUrl =
                      getHeroAvatarUrl(resolveHeroVisualId(hero.templateId, heroGender)) ?? hero.avatarUrl;
                    return thumbAvatarUrl ? (
                      <img
                        src={thumbAvatarUrl}
                        alt={hero.catalog.name}
                        draggable={false}
                        className="h-full w-full object-cover object-top"
                      />
                    ) : (
                      <div
                        className="flex h-full w-full items-center justify-center pb-2 font-display text-xs font-black"
                        style={{
                          background: `radial-gradient(circle at 50% 30%, ${hero.theme.accentHex}38, rgba(10,18,36,0.95))`,
                          color: hero.theme.badgeText,
                        }}
                      >
                        {hero.catalog.name.slice(0, 1)}
                      </div>
                    );
                  })()}
                  <span className="absolute inset-x-0 bottom-0 truncate bg-ink-950/80 text-center text-[8px] font-bold leading-tight text-mist-100">
                    {hero.catalog.name}
                  </span>
                </button>
              );
            })}
          </div>

          {/* 底部真实养成操作条（按钮自带透明消耗预期，单行绝不折行） */}
          <div className="flex shrink-0 items-center justify-end gap-1.5 border-t border-gold-300/20 bg-ink-950/88 px-2.5 py-1.5 sm:gap-2 sm:px-3">
            {current.owned ? (
              <>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => void handleLevelUp(1)}
                  className={`inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-sky-300/40 bg-sky-500/20 px-2 text-[10px] font-bold text-sky-100 hover:bg-sky-500/30 active:scale-95 disabled:opacity-45 sm:px-2.5 sm:text-[11px] ${FOCUS_RING}`}
                >
                  <ChevronUp size={12} aria-hidden="true" />
                  升1级({formatNumber(120 + 80 * Math.max(0, current.level - 1))}铜)
                </button>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => void handleLevelUp(10)}
                  className={`inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-jade-300/40 bg-jade-500/20 px-2 text-[10px] font-bold text-jade-200 hover:bg-jade-500/30 active:scale-95 disabled:opacity-45 sm:px-2.5 sm:text-[11px] ${FOCUS_RING}`}
                >
                  <ArrowUpCircle size={12} aria-hidden="true" />
                  +10级
                </button>
                <button
                  type="button"
                  disabled={busy !== null || current.star >= 6}
                  onClick={() => void handleAscend()}
                  className={`gold-cta inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-3 text-[10px] font-black active:scale-95 disabled:opacity-45 sm:text-[11px] ${FOCUS_RING}`}
                >
                  <Sparkles size={12} aria-hidden="true" />
                  {current.star >= 6 ? '已封神' : `突破(${codexEntry?.fragments ?? 0}片)`}
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => openModal({ type: 'recruit' })}
                className={`gold-cta inline-flex h-8 items-center gap-1.5 rounded-lg px-4 text-xs font-black active:scale-95 ${FOCUS_RING}`}
              >
                <Sparkles size={13} aria-hidden="true" />
                前往聚贤馆结缘招募
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 全屏全身立绘鉴赏灯箱（点击立绘或“全身”按钮开启，ESC/点击空白关闭） */}
      {inspectOpen && activePortraitUrl ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`${current.catalog.name}全身立绘鉴赏`}
          onClick={() => setInspectOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#060b16]/92 p-3 backdrop-blur-md sm:p-6"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative flex h-full max-h-full w-full max-w-4xl flex-col items-center justify-center"
          >
            <div className="absolute left-2 top-2 z-20 rounded-lg border border-white/15 bg-ink-950/80 px-3 py-1.5 backdrop-blur-md">
              <div className="font-display text-base font-black text-gold-200">
                {current.catalog.name} · {tierMeta.label}
              </div>
              <div className="text-[11px] text-mist-300">
                {current.catalog.title} · {current.catalog.weaponLabel}
              </div>
            </div>
            <div className="absolute right-2 top-2 z-20 flex items-center gap-1.5">
              <div className="inline-flex overflow-hidden rounded-lg border border-white/15 bg-ink-950/80 backdrop-blur-md">
                {ASCENSION_TIERS.map((tier) => (
                  <button
                    key={tier.tier}
                    type="button"
                    onClick={() => setPreviewTier(tier.tier)}
                    className={`px-2.5 py-1 text-xs font-bold transition-colors ${
                      previewTier === tier.tier
                        ? 'bg-gold-300 text-ink-950'
                        : 'text-mist-200 hover:bg-white/10'
                    }`}
                  >
                    {tier.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setInspectOpen(false)}
                aria-label="关闭全屏鉴赏"
                className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/20 bg-ink-950/85 text-mist-100 hover:border-gold-300/60 hover:text-gold-200 ${FOCUS_RING}`}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
            <img
              src={activePortraitUrl}
              alt={current.catalog.name}
              draggable={false}
              className="max-h-full max-w-full rounded-xl object-contain shadow-[0_16px_48px_rgba(0,0,0,0.65)]"
              style={{ filter: portraitFilter || undefined }}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}
