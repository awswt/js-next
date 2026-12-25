import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowLeft,
  ArrowUpCircle,
  BookOpen,
  ChevronUp,
  Grid3X3,
  Maximize2,
  Sparkles,
  Star,
  Swords,
  X,
} from 'lucide-react';
import { computeHeroCombatPower, type CodexResponse, type HeroState } from '@js/shared';
import { formatSkillKind } from '../../lib/zh-labels';
import {
  ASCENSION_TIERS,
  buildHeroDisplayList,
  getHeroAvatarUrl,
  getHeroClassLabel,
  getHeroPortraitUrlForTier,
  getUnlockedAscensionTier,
  type AscensionTier,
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
import { SealButton, StatLine } from '../kit';
import { FOCUS_RING } from '../lib/styles';
import { HeroShowcaseSlot, HeroVisualModeSwitch, useHeroShowcase } from '../visual/HeroVisualShowcase';
import { STAGE_DEFAULT_ORDER, type ShowcaseMode } from '../visual/hero-showcase';
import {
  HeroCollectionDrawer,
  type HeroFactionFilter,
  type HeroOwnershipFilter,
  type HeroQualityFilter,
} from './hero/HeroCollectionDrawer';
import { MainHeroFormSection } from './hero/MainHeroFormSection';
import {
  Wp9BondSection,
  Wp9OrangeQuestSection,
  Wp9TalentSection,
} from './wp9/Wp9HeroGrowthSections';

type StageTabKey =
  | 'overview'
  | 'forms'
  | 'equipment'
  | 'skills'
  | 'bond'
  | 'talent'
  | 'quest'
  | 'ascend'
  | 'bio';

const STAGE_TABS: readonly { key: StageTabKey; label: string; mainHeroOnly?: boolean }[] = [
  { key: 'overview', label: '总览' },
  { key: 'forms', label: '流派', mainHeroOnly: true },
  { key: 'equipment', label: '装备' },
  { key: 'skills', label: '绝技' },
  { key: 'bond', label: '羁绊' },
  { key: 'talent', label: '天赋' },
  { key: 'quest', label: '橙将任务' },
  { key: 'ascend', label: '突破' },
  { key: 'bio', label: '传记' },
];

const EQUIPMENT_SLOTS = [
  { key: 'WEAPON', label: '武器' },
  { key: 'ARMOR', label: '护甲' },
  { key: 'ACCESSORY', label: '饰品' },
  { key: 'MOUNT', label: '坐骑' },
] as const;

const TOP_ICON_BUTTON =
  `inline-flex h-[48px] w-[48px] shrink-0 items-center justify-center rounded-full bg-ink-950/28 text-mist-100 backdrop-blur-md hover:bg-ink-900/55 hover:text-gold-100 ${FOCUS_RING}`;

export interface HeroStagePanelProps {
  initialTemplateId?: string;
  initialMode?: ShowcaseMode | null;
  initialCollectionOpen?: boolean;
}

const EMPTY_HEROES: readonly HeroState[] = [];
const EMPTY_FORMATION: readonly { slot: number; heroId: string }[] = [];

export function HeroStagePanel({
  initialTemplateId,
  initialMode = null,
  initialCollectionOpen = false,
}: HeroStagePanelProps) {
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
      return Number(b.owned) - Number(a.owned) || b.star - a.star;
    });
  }, [ownedHeroes, deployedHeroIds, deployedSlotMap]);

  const [ownership, setOwnership] = useState<HeroOwnershipFilter>('ALL');
  const [factionFilter, setFactionFilter] = useState<HeroFactionFilter>('ALL');
  const [qualityFilter, setQualityFilter] = useState<HeroQualityFilter>('ALL');
  const [searchText, setSearchText] = useState('');
  const [selectedId, setSelectedId] = useState<string>(() => {
    if (initialTemplateId && allHeroes.some((hero) => hero.templateId === initialTemplateId)) {
      return initialTemplateId;
    }
    return allHeroes[0]?.templateId ?? 'hero_main';
  });
  const [activeTab, setActiveTab] = useState<StageTabKey>('overview');
  const [previewTier, setPreviewTier] = useState<AscensionTier>(1);
  const [requestedStageMode, setRequestedStageMode] = useState<ShowcaseMode | null>(initialMode);
  const [tierFallback, setTierFallback] = useState<Record<string, boolean>>({});
  const [collectionOpen, setCollectionOpen] = useState(initialCollectionOpen);
  const [inspectOpen, setInspectOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [codex, setCodex] = useState<CodexResponse | null>(null);
  const [codexStatus, setCodexStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const inspectTriggerRef = useRef<HTMLButtonElement | null>(null);
  const inspectDialogRef = useRef<HTMLDivElement | null>(null);

  // 修 #11 & #26：灯箱 Esc 在 capture 阶段阻断冒泡、打开聚焦 dialog、关闭归还焦点
  useEffect(() => {
    if (!inspectOpen) return;
    const frame = window.requestAnimationFrame(() => {
      inspectDialogRef.current?.focus({ preventScroll: true });
    });
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented) return;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      setInspectOpen(false);
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('keydown', onKey, true);
      inspectTriggerRef.current?.focus();
    };
  }, [inspectOpen]);

  const loadCodex = () => {
    setCodexStatus('loading');
    void phase5Api
      .codex()
      .then((data) => {
        setCodex(data);
        setCodexStatus('ready');
      })
      .catch(() => {
        setCodexStatus('error');
      });
  };

  useEffect(loadCodex, [ownedHeroes.length]);

  const filteredHeroes = useMemo(() => {
    const query = searchText.trim().toLowerCase();
    return allHeroes.filter((hero) => {
      if (ownership === 'OWNED' && !hero.owned) return false;
      if (ownership === 'UNOWNED' && hero.owned) return false;
      const actualQuality = hero.ownedState?.quality ?? hero.catalog.quality;
      if (factionFilter !== 'ALL' && hero.theme.key !== factionFilter) return false;
      if (qualityFilter !== 'ALL' && actualQuality !== qualityFilter) return false;
      if (
        query &&
        !hero.catalog.name.toLowerCase().includes(query) &&
        !hero.catalog.title.toLowerCase().includes(query)
      ) {
        return false;
      }
      return true;
    });
  }, [allHeroes, factionFilter, ownership, qualityFilter, searchText]);

  const current: MergedHeroDisplayItem = useMemo(() => {
    return (
      allHeroes.find((hero) => hero.templateId === selectedId) ??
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
    () => codex?.entries.find((entry) => entry.templateId === current.templateId) ?? null,
    [codex, current.templateId],
  );

  const selectRelativeHero = (direction: -1 | 1) => {
    const source = filteredHeroes.length > 1 ? filteredHeroes : allHeroes;
    const currentIndex = source.findIndex((hero) => hero.templateId === current.templateId);
    const next = source[(currentIndex + direction + source.length) % source.length];
    if (next) setSelectedId(next.templateId);
  };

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

  const primaryAction = () => {
    if (!current.ownedState) {
      openModal({ type: 'recruit' });
      return;
    }
    if (activeTab === 'equipment') {
      openModal({ type: 'equipment' });
      return;
    }
    if (activeTab === 'ascend') {
      void handleAscend();
      return;
    }
    void handleLevelUp(1);
  };

  const tierMeta = ASCENSION_TIERS[previewTier - 1] ?? ASCENSION_TIERS[0]!;
  const tierKey = `${visualHeroId}:t${previewTier}`;
  const activePortraitUrl =
    previewTier === 1 || tierFallback[tierKey]
      ? (getHeroPortraitUrlForTier(visualHeroId, 1) ?? current.portraitUrl)
      : (getHeroPortraitUrlForTier(visualHeroId, previewTier) ??
        getHeroPortraitUrlForTier(visualHeroId, 1) ??
        current.portraitUrl);
  const portraitFilter = tierMeta.filterCss !== 'none' ? tierMeta.filterCss : '';
  const hasStageVisual = stageShowcase.selection.mode !== null;
  const activeStageMode =
    stageShowcase.resolvedKind && stageShowcase.resolvedKind !== 'none'
      ? stageShowcase.resolvedKind
      : stageShowcase.selection.mode;
  const heroPower = computeHeroCombatPower(
    current.ownedState?.stats ?? { ...current.stats, dmgBonus: 0, dmgReduction: 0, initRage: 0 },
  );
  const visibleAvatarStrip = filteredHeroes.slice(0, 60);
  const primaryLabel = !current.ownedState
    ? '聚贤结缘'
    : activeTab === 'equipment'
      ? '神兵行囊'
      : activeTab === 'ascend'
        ? current.star >= 6
          ? '已封神'
          : '升星突破'
        : '升级';
  const primaryDisabled = current.ownedState
    ? busy !== null || (activeTab === 'ascend' && current.star >= 6)
    : busy !== null;
  const primaryLoading =
    activeTab === 'ascend'
      ? busy === 'ascend'
      : activeTab !== 'equipment' && Boolean(busy?.startsWith('lv:'));
  const showQuickTenLevels =
    Boolean(current.ownedState) &&
    (activeTab === 'overview' || activeTab === 'skills' || activeTab === 'bio');
  const showPrimaryAction = activeTab !== 'bond' && activeTab !== 'talent' && activeTab !== 'quest';
  const equippedSlots = current.ownedState?.equipment ?? {};

  return (
    <div
      data-testid="hero-stage-panel"
      className="relative flex h-full w-full flex-col overflow-hidden bg-[#081122] text-mist-100 select-none hud-safe"
    >
      <motion.div
        key={`bg-${current.theme.key}`}
        aria-hidden="true"
        initial={{ opacity: 0.72 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.24 }}
        className="pointer-events-none absolute inset-0"
        style={{ backgroundImage: current.theme.stageGradient }}
      />
      <HeroBackdropCanvas
        accentHex={current.theme.accentHex}
        secondaryHex={current.theme.secondaryHex}
        particleHex={current.theme.particleHex}
      />

      <header className="relative z-30 flex h-[60px] shrink-0 items-center gap-2 bg-gradient-to-b from-ink-950/46 to-transparent px-2 sm:px-3">
        <button
          type="button"
          onClick={() => closeModal()}
          aria-label="返回主城"
          title="返回主城"
          className={TOP_ICON_BUTTON}
        >
          <ArrowLeft size={20} aria-hidden="true" />
        </button>

        <div className="hidden min-w-[74px] shrink-0 lg:block">
          <div className="gold-text font-display text-[18px] font-semibold leading-tight">
            武将殿
          </div>
          {player ? (
            <div className="text-[12px] tabular-nums text-mist-300">
              铜 {formatNumber(player.copper)}
            </div>
          ) : null}
        </div>

        <div
          aria-label="武将快速切换"
          className="scrollbar-none flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto py-1"
        >
          {visibleAvatarStrip.map((hero) => {
            const selected = hero.templateId === current.templateId;
            const deployed = Boolean(hero.ownedState && deployedHeroIds.has(hero.ownedState.id));
            const avatarUrl =
              getHeroAvatarUrl(resolveHeroVisualId(hero.templateId, heroGender)) ?? hero.avatarUrl;
            return (
              <button
                key={hero.templateId}
                type="button"
                onClick={() => setSelectedId(hero.templateId)}
                aria-label={`${hero.catalog.name}${deployed ? '，已上阵' : ''}`}
                aria-pressed={selected}
                title={`${hero.catalog.name} · ${hero.catalog.title}`}
                className={`relative h-[48px] w-[48px] shrink-0 overflow-hidden rounded-[12px] active:opacity-75 motion-reduce:active:opacity-100 ${FOCUS_RING}`}
                style={{
                  background: `linear-gradient(160deg, ${hero.theme.accentHex}44, rgba(8,17,34,0.86))`,
                  boxShadow: selected
                    ? '0 0 0 2px rgba(252,240,207,0.92), 0 0 16px rgba(242,213,143,0.4)'
                    : `inset 0 -3px 0 ${hero.theme.accentHex}aa`,
                }}
              >
                {avatarUrl ? (
                  <img
                    src={avatarUrl}
                    alt=""
                    loading="lazy"
                    draggable={false}
                    className={`h-full w-full object-cover object-top ${hero.owned ? '' : 'opacity-55 saturate-50'}`}
                  />
                ) : (
                  <span className="flex h-full w-full items-center justify-center font-display text-[14px] font-bold">
                    {hero.catalog.name.slice(0, 1)}
                  </span>
                )}
                {deployed ? (
                  <span
                    aria-hidden="true"
                    className="absolute right-0 top-0 inline-flex h-[16px] min-w-[16px] items-center justify-center rounded-bl bg-jade-500/95 px-0.5 text-[12px] font-bold leading-none text-ink-950"
                  >
                    阵
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        <SealButton
          variant="secondary"
          data-testid="hero-stage-wp15-social"
          onClick={() => openModal({ type: 'wp15-social', initialTab: 'power' })}
          aria-label="打开战力构成与社交对抗"
          title="战力构成与社交对抗"
          className="min-w-[84px] shrink-0 px-3"
        >
          <Sparkles size={16} aria-hidden="true" />
          战力
        </SealButton>

        <SealButton
          variant="secondary"
          data-testid="hero-collection-toggle"
          onClick={() => setCollectionOpen(true)}
          aria-label="打开全量图鉴与筛选"
          className="min-w-[92px] shrink-0 px-3"
        >
          <BookOpen size={16} aria-hidden="true" />
          图鉴
        </SealButton>
      </header>

      <div className="relative z-10 flex min-h-0 flex-1 overflow-hidden">
        <nav
          aria-label="武将功能页签"
          className="scrollbar-none absolute left-2 top-1/2 z-30 flex max-h-[calc(100%-12px)] -translate-y-1/2 flex-col items-start gap-0.5 overflow-y-auto"
        >
          {STAGE_TABS.filter((tab) => !tab.mainHeroOnly || current.templateId === 'hero_main').map((tab) => {
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                data-testid={`hero-stage-tab-${tab.key}`}
                title={
                  tab.key === 'quest'
                    ? '关羽 / 杨戬 / 赵子龙 / 斗姆元君橙将任务链'
                    : undefined
                }
                onClick={() => setActiveTab(tab.key)}
                aria-current={active ? 'page' : undefined}
                className={`relative inline-flex min-h-[44px] min-w-[56px] items-center justify-center px-2 font-display text-[14px] font-semibold tracking-wide ${
                  active ? 'text-gold-100' : 'text-mist-300 hover:text-mist-100'
                } ${FOCUS_RING}`}
              >
                {active ? (
                  <span
                    aria-hidden="true"
                    className="absolute left-0 h-1.5 w-1.5 rotate-45 bg-gold-200 shadow-[0_0_8px_rgba(242,213,143,0.8)]"
                  />
                ) : null}
                {tab.label}
              </button>
            );
          })}
        </nav>

        <section
          aria-label={`${current.catalog.name}展示舞台`}
          data-testid="hero-stage-canvas"
          className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden pl-[68px] pr-2 py-2"
          onTouchStart={(event) => {
            // 修 #25：多指缩放、点击按钮或 3D Canvas 旋转时不触发左右切人
            if (event.touches.length !== 1) {
              touchStartRef.current = null;
              return;
            }
            const target = event.target instanceof Element ? event.target : null;
            if (target?.closest('button, canvas, [role="slider"], input')) {
              touchStartRef.current = null;
              return;
            }
            const touch = event.touches[0];
            if (touch) touchStartRef.current = { x: touch.clientX, y: touch.clientY };
          }}
          onTouchEnd={(event) => {
            const start = touchStartRef.current;
            const touch = event.changedTouches[0];
            touchStartRef.current = null;
            if (!start || !touch || event.touches.length > 0) return;
            const deltaX = touch.clientX - start.x;
            const deltaY = touch.clientY - start.y;
            if (Math.abs(deltaX) > 56 && Math.abs(deltaX) > Math.abs(deltaY) * 1.5) {
              selectRelativeHero(deltaX < 0 ? 1 : -1);
            }
          }}
        >
          {/* 顶部标题区：轻悬浮叠层，释放中区全高空间给立绘大气展示 */}
          <div
            data-testid="hero-stage-header"
            className="pointer-events-none relative z-20 flex shrink-0 items-start justify-between gap-2 pb-1"
          >
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2 text-[12px] font-semibold">
                <span style={{ color: current.theme.badgeText }}>
                  {current.theme.label} · {current.qualityMeta.label}
                </span>
                {current.ownedState && deployedHeroIds.has(current.ownedState.id) ? (
                  <span className="text-jade-300">已上阵</span>
                ) : null}
                {!current.owned ? <span className="text-mist-400">未收录</span> : null}
              </div>
              <h1 className="gold-text mt-0.5 truncate font-display text-[20px] font-semibold leading-tight tracking-wide">
                {current.catalog.name}
              </h1>
              <div className="mt-0.5 flex items-center gap-2 text-[12px] text-mist-200">
                <span className="truncate">{current.catalog.title}</span>
                <span className="shrink-0 text-gold-300">
                  {'★'.repeat(Math.min(current.star, 6))}
                </span>
              </div>
            </div>

            <div className="pointer-events-auto flex shrink-0 items-center gap-1.5">
              {current.templateId === 'hero_main' ? (
                <div className="inline-flex rounded-lg border border-gold-300/30 bg-ink-950/55 p-0.5">
                  {(['MALE', 'FEMALE'] as const).map((gender) => {
                    const active = heroGender === gender;
                    return (
                      <button
                        key={gender}
                        type="button"
                        disabled={genderSaving}
                        onClick={() => {
                          void setHeroGender(gender);
                          useUiStore.getState().pushToast({
                            tone: 'info',
                            title: gender === 'FEMALE' ? '已切换为女主形象（云策）' : '已切换为男主形象（云策）',
                          });
                        }}
                        className={`min-h-[44px] min-w-[48px] rounded-md px-2 text-[12px] font-semibold transition-colors ${
                          active ? 'bg-gold-300/20 text-gold-100' : 'text-mist-300 hover:text-mist-100'
                        } ${FOCUS_RING}`}
                      >
                        {gender === 'MALE' ? '男主' : '女主'}
                      </button>
                    );
                  })}
                </div>
              ) : null}
              {activePortraitUrl ? (
                <button
                  ref={inspectTriggerRef}
                  type="button"
                  onClick={() => setInspectOpen(true)}
                  aria-label="全屏查看全身立绘"
                  title="全屏查看全身立绘"
                  className={`inline-flex h-[44px] w-[44px] items-center justify-center rounded-full bg-ink-950/35 text-mist-100 backdrop-blur-md hover:bg-ink-900/55 hover:text-gold-100 ${FOCUS_RING}`}
                >
                  <Maximize2 size={18} aria-hidden="true" />
                </button>
              ) : null}
            </div>
          </div>

          {/* 中部立绘区：绝对定位铺满中区舞台，w-auto 贴图四边平滑羽化融入星环背景 */}
          <div className="pointer-events-none absolute inset-y-0 left-[56px] right-0 z-10 flex items-end justify-center pb-10 pt-2">
            {previewTier >= 2 ? (
              <div
                aria-hidden="true"
                className="animate-spin-slow pointer-events-none absolute h-52 w-52 rounded-full border-2 border-dashed opacity-35 sm:h-64 sm:w-64"
                style={{
                  borderColor: tierMeta.frameAccent,
                  boxShadow: `0 0 36px ${tierMeta.rimTint}`,
                }}
              />
            ) : null}

            <div
              data-testid="hero-stage-art"
              className="hero-stage-art pointer-events-auto relative z-10 flex items-end justify-center"
            >
              {hasStageVisual ? (
                stageShowcase.selection.mode === 'portrait2d' ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (activePortraitUrl) setInspectOpen(true);
                    }}
                    aria-label={`点击放大查看${current.catalog.name}完整形象`}
                    className={`relative flex h-full w-auto max-w-full items-end justify-center ${FOCUS_RING}`}
                  >
                    <HeroShowcaseSlot
                      heroId={visualHeroId}
                      tier={stageTier}
                      selection={stageShowcase.selection}
                      alt={current.catalog.name}
                      className="inline-flex h-full w-auto max-w-full items-end justify-center"
                      portraitClassName="animate-hero-breathe h-full w-auto max-w-full select-none object-contain object-bottom"
                      portraitStyle={{
                        filter: portraitFilter || undefined,
                        WebkitMaskImage:
                          'linear-gradient(to right, transparent 0%, black 14%, black 86%, transparent 100%), linear-gradient(to bottom, black 0%, black 84%, transparent 100%)',
                        WebkitMaskComposite: 'source-in',
                        maskImage:
                          'linear-gradient(to right, transparent 0%, black 14%, black 86%, transparent 100%), linear-gradient(to bottom, black 0%, black 84%, transparent 100%)',
                        maskComposite: 'intersect',
                      }}
                      onResolved={stageShowcase.handleResolved}
                    />
                  </button>
                ) : (
                  <div className="relative flex h-full w-full items-center justify-center">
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
                  className="hero-stage-art-frame relative flex h-full w-full flex-col items-center justify-center gap-2 text-center"
                >
                  <div
                    className="flex h-[80px] w-[80px] items-center justify-center rounded-full border-2 font-display text-[28px] font-bold"
                    style={{
                      borderColor: `${current.theme.accentHex}b3`,
                      background: `radial-gradient(circle at 35% 30%, ${current.theme.accentHex}38, rgba(10,18,36,0.92))`,
                      color: current.theme.badgeText,
                    }}
                  >
                    {current.catalog.name.slice(0, 1)}
                  </div>
                  <div className="font-display text-[20px] font-semibold text-mist-100">
                    {current.catalog.name}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* 底部形态切换区：悬浮贴底，不挤压立绘主舞台 */}
          <div
            data-testid="hero-stage-footer"
            className="relative z-20 mt-auto flex shrink-0 flex-col items-center gap-0.5 pt-1"
          >
            <div className="max-w-full">
              <HeroVisualModeSwitch
                plan={stageShowcase.plan}
                value={activeStageMode}
                onChange={setRequestedStageMode}
                size="sm"
              />
            </div>
            <div
              data-testid="stage-visual-status"
              data-fell-back={stageShowcase.status.fellBack ? 'true' : 'false'}
              className="max-w-full truncate text-[12px] font-medium text-gold-100 [text-shadow:0_2px_6px_rgba(5,10,22,0.96)]"
            >
              {stageShowcase.status.text}
            </div>
          </div>
        </section>

        <aside
          aria-label={`${current.catalog.name}数值与养成`}
          className="relative flex w-[248px] shrink-0 flex-col bg-gradient-to-l from-ink-950/56 via-ink-950/28 to-transparent px-3 py-2 after:pointer-events-none after:absolute after:inset-y-3 after:left-0 after:w-px after:bg-gradient-to-b after:from-transparent after:via-gold-200/55 after:to-transparent xl:w-[280px]"
        >
          <div className="flex shrink-0 items-center justify-between gap-2 pb-1.5">
            <div>
              <div className="flex items-center gap-1.5 text-[12px] text-mist-300">
                <span>总战力</span>
                {current.ownedState ? (
                  <span className="rounded bg-gold-300/18 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-gold-200">
                    Lv.{current.ownedState.level}
                  </span>
                ) : null}
              </div>
              <div className="tabular-nums font-display text-[20px] font-semibold leading-tight text-gold-100">
                {formatNumber(heroPower)}
              </div>
            </div>
            <button
              type="button"
              data-testid="hero-stage-formation-btn"
              onClick={() => openModal({ type: 'campaign', initialMode: 'formation' })}
              aria-label="前往布阵"
              className={`inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-full bg-white/[0.06] px-3 text-[12px] font-semibold text-gold-100 hover:bg-white/[0.12] ${FOCUS_RING}`}
            >
              <Grid3X3 size={14} aria-hidden="true" />
              {current.ownedState && deployedHeroIds.has(current.ownedState.id) ? '调阵' : '布阵'}
            </button>
          </div>

          <div className="thin-scroll min-h-0 flex-1 overflow-y-auto pr-1">
            {activeTab === 'overview' ? (
              <div>
                <StatLine label="生命" value={formatNumber(current.stats.hp)} />
                <StatLine label="攻击" value={formatNumber(current.stats.atk)} />
                <StatLine label="防御" value={formatNumber(current.stats.def)} />
                <StatLine label="速度" value={formatNumber(current.stats.speed)} />
                <StatLine label="暴击" value={formatPercent(current.stats.critRate)} />
                <StatLine label="暴伤" value={formatPercent(current.stats.critDamage)} />
                <p className="mt-2 text-[12px] leading-5 text-mist-300">
                  {getHeroClassLabel(current.catalog.heroClass)} · {current.catalog.weaponLabel} ·
                  Lv.{current.level} · {current.star}★
                </p>
              </div>
            ) : null}

            {activeTab === 'forms' && current.templateId === 'hero_main' ? (
              <MainHeroFormSection />
            ) : null}

            {activeTab === 'equipment' ? (
              <div>
                <p className="mb-2 text-[12px] leading-5 text-mist-300">
                  当前武将的装备强化、洗练与替换统一在神兵行囊完成。
                </p>
                {EQUIPMENT_SLOTS.map((slot) => (
                  <StatLine
                    key={slot.key}
                    label={slot.label}
                    value={equippedSlots[slot.key] ? '已装备' : '未装备'}
                  />
                ))}
                <div className="mt-3 inline-flex items-center gap-2 text-[12px] text-gold-200/90">
                  <Grid3X3 size={15} aria-hidden="true" />
                  <span>点击下方主按钮打开中心检视台</span>
                </div>
              </div>
            ) : null}

            {activeTab === 'skills' ? (
              <div>
                {current.catalog.skills.length === 0 ? (
                  <p className="py-4 text-[14px] text-mist-300">暂无已配置绝技</p>
                ) : (
                  current.catalog.skills.map((skill) => (
                    <article
                      key={skill.id}
                      className="relative flex items-start gap-2.5 py-2.5 after:pointer-events-none after:absolute after:inset-x-0 after:bottom-0 after:h-px after:bg-gradient-to-r after:from-transparent after:via-gold-300/24 after:to-transparent"
                    >
                      <img
                        src={getSkillIconUrl(skill.id)}
                        alt=""
                        loading="lazy"
                        className="h-[40px] w-[40px] shrink-0 rounded-full bg-ink-950/45 object-cover"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-[14px] font-semibold text-mist-100">
                            {skill.name}
                          </span>
                          <span className="shrink-0 text-[12px] text-gold-200">
                            {formatSkillKind(skill.kind)}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[12px] leading-4 text-mist-300">
                          {skill.summary}
                        </p>
                      </div>
                    </article>
                  ))
                )}
              </div>
            ) : null}

            {activeTab === 'ascend' ? (
              <div>
                <div className="flex items-center justify-between gap-2 py-1 text-[12px] text-mist-300">
                  <span>同名将魂碎片</span>
                  {codexStatus === 'error' ? (
                    <button
                      type="button"
                      onClick={loadCodex}
                      className={`min-h-[44px] text-[12px] font-semibold text-cinnabar-400 underline ${FOCUS_RING}`}
                    >
                      图鉴读取失败 · 重试
                    </button>
                  ) : (
                    <b className="text-[14px] tabular-nums text-gold-100">
                      {codexStatus === 'ready' ? (codexEntry?.fragments ?? 0) : '—'}
                    </b>
                  )}
                </div>
                <div className="flex items-center gap-0.5 py-1 text-gold-300">
                  {Array.from({ length: 6 }, (_, index) => (
                    <Star
                      key={index}
                      size={15}
                      className={index < current.star ? 'fill-gold-300 text-gold-300' : 'text-mist-500/45'}
                      aria-hidden="true"
                    />
                  ))}
                </div>
                <div className="mt-2 space-y-1">
                  {ASCENSION_TIERS.map((tier) => {
                    const reached = Boolean(current.owned && unlockedTier >= tier.tier);
                    return (
                      <button
                        key={tier.tier}
                        type="button"
                        onClick={() => setPreviewTier(tier.tier)}
                        aria-pressed={previewTier === tier.tier}
                        className={`flex min-h-[48px] w-full items-center justify-between gap-2 rounded-xl px-2 py-1.5 text-left active:opacity-75 motion-reduce:active:opacity-100 ${
                          previewTier === tier.tier ? 'bg-gold-300/16' : 'hover:bg-white/[0.05]'
                        } ${FOCUS_RING}`}
                      >
                        <span className="min-w-0">
                          <span className="block text-[14px] font-semibold" style={{ color: tier.frameAccent }}>
                            {tier.label} · {tier.subtitle}
                          </span>
                          <span className="mt-0.5 block truncate text-[12px] text-mist-300">
                            {tier.unlockRequirement}
                          </span>
                        </span>
                        <span className="shrink-0 text-[12px] text-mist-300">
                          {reached ? '已觉醒' : '预览'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {activeTab === 'bio' ? (
              <div className="space-y-3">
                <p className="font-display text-[14px] italic leading-6 text-gold-200">
                  「{current.catalog.quote}」
                </p>
                <p className="text-[14px] leading-6 text-mist-200">{current.catalog.bio}</p>
                <StatLine
                  label="将谱收录"
                  value={`${codex?.ownedCount ?? ownedHeroes.length} / ${codex?.totalCount ?? allHeroes.length}`}
                />
              </div>
            ) : null}

            {activeTab === 'bond' ? (
              current.ownedState ? (
                <Wp9BondSection heroId={current.ownedState.id} />
              ) : (
                <p className="text-[12px] leading-5 text-mist-300">
                  尚未拥有该武将。招募或解锁同组武将后，羁绊会自动生效。
                </p>
              )
            ) : null}

            {activeTab === 'talent' ? (
              current.ownedState ? (
                <Wp9TalentSection heroId={current.ownedState.id} />
              ) : (
                <p className="text-[12px] leading-5 text-mist-300">
                  拥有该武将后可在此进行原版天赋突破挑战。
                </p>
              )
            ) : null}

            {activeTab === 'quest' ? <Wp9OrangeQuestSection /> : null}
          </div>

          {showPrimaryAction ? (
          <div className="flex shrink-0 items-center gap-2 pt-2">
            {showQuickTenLevels ? (
              <SealButton
                variant="secondary"
                loading={busy === 'lv:10'}
                loadingLabel="提升中"
                disabled={busy !== null}
                onClick={() => void handleLevelUp(10)}
                aria-label="连续提升十级"
                className="min-w-[68px] px-2"
              >
                <ChevronUp size={16} aria-hidden="true" />
                +10
              </SealButton>
            ) : null}
            <SealButton
              data-testid="hero-stage-primary-action"
              loading={primaryLoading}
              disabled={primaryDisabled}
              onClick={primaryAction}
              className="min-w-0 flex-1"
            >
              {!current.ownedState ? (
                <Sparkles size={17} aria-hidden="true" />
              ) : activeTab === 'ascend' ? (
                <ArrowUpCircle size={17} aria-hidden="true" />
              ) : activeTab === 'equipment' ? (
                <Swords size={17} aria-hidden="true" />
              ) : (
                <ChevronUp size={17} aria-hidden="true" />
              )}
              {primaryLabel}
            </SealButton>
          </div>
          ) : null}
        </aside>
      </div>

      <HeroCollectionDrawer
        open={collectionOpen}
        onClose={() => setCollectionOpen(false)}
        heroes={filteredHeroes}
        currentTemplateId={current.templateId}
        onSelect={(templateId) => {
          setSelectedId(templateId);
          setCollectionOpen(false);
        }}
        ownership={ownership}
        onOwnershipChange={setOwnership}
        faction={factionFilter}
        onFactionChange={setFactionFilter}
        quality={qualityFilter}
        onQualityChange={setQualityFilter}
        searchText={searchText}
        onSearchTextChange={setSearchText}
        codex={codex}
        ownedCount={ownedHeroes.length}
        onInspectModel={() => {
          setRequestedStageMode('model3d');
          setCollectionOpen(false);
        }}
      />

      {inspectOpen && activePortraitUrl ? (
        <div
          ref={inspectDialogRef}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-label={`${current.catalog.name}全身立绘鉴赏`}
          onClick={() => setInspectOpen(false)}
          className="fixed inset-0 z-[90] flex items-center justify-center bg-[#050a15]/94 p-3 outline-none backdrop-blur-md sm:p-6"
        >
          <div
            onClick={(event) => event.stopPropagation()}
            className="relative flex h-full w-full max-w-5xl items-center justify-center"
          >
            <img
              src={activePortraitUrl}
              alt={`${current.catalog.name}全身立绘`}
              className="h-full w-full object-contain"
              style={{ filter: portraitFilter || undefined }}
            />
            <div className="pointer-events-none absolute left-3 top-3 text-mist-100">
              <div className="font-display text-[20px] font-semibold text-gold-100">
                {current.catalog.name} · {tierMeta.label}
              </div>
              <div className="text-[12px] text-mist-300">
                {current.catalog.title} · {current.catalog.weaponLabel}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setInspectOpen(false)}
              aria-label="关闭全身立绘"
              className={`absolute right-2 top-2 inline-flex h-[48px] w-[48px] items-center justify-center rounded-full bg-ink-950/55 text-gold-100 ${FOCUS_RING}`}
            >
              <X size={22} aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
