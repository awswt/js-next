import { useEffect, useMemo, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { AnimatePresence, motion, useMotionValue, useSpring } from 'framer-motion';
import {
  ArrowLeft,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Compass,
  Shield,
  Sparkles,
  Star,
  Sword,
  Swords,
  X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import {
  ASCENSION_TIERS,
  buildHeroDisplayList,
  getHeroClassLabel,
  getHeroPortraitUrlForTier,
  getUnlockedAscensionTier,
  type AscensionTier,
  type MergedHeroDisplayItem,
} from '../../assets/hero-visuals';
import { formatNumber, formatPercent } from '../../lib/format';
import { HeroBackdropCanvas } from '../../scenes/hero/HeroBackdropCanvas';
import { usePlayerStore } from '../../stores/player-store';
import { useUiStore } from '../../stores/ui-store';
import { FOCUS_RING, TOUCH_TARGET } from '../lib/styles';

type StageTabKey = 'stats' | 'skills' | 'weapon' | 'spirit' | 'bio';

interface StageTabDef {
  key: StageTabKey;
  label: string;
  icon: LucideIcon;
}

const STAGE_TABS: readonly StageTabDef[] = [
  { key: 'stats', label: '属性', icon: Shield },
  { key: 'skills', label: '技能', icon: Swords },
  { key: 'weapon', label: '武器', icon: Sword },
  { key: 'spirit', label: '星灵', icon: Sparkles },
  { key: 'bio', label: '传记', icon: BookOpen },
];

export interface HeroStagePanelProps {
  initialTemplateId?: string;
}

function StatRow({ label, value, highlight = false }: { label: string; value: string; highlight?: boolean }) {
  return (
    <div className="flex items-center justify-between border-b border-gold-300/12 py-2 last:border-b-0">
      <span className="text-[13px] text-mist-300">{label}</span>
      <span
        className={`tabular text-sm font-semibold ${
          highlight ? 'text-gold-200' : 'text-mist-100'
        }`}
      >
        {value}
      </span>
    </div>
  );
}

/**
 * 原神 / 璃月式全屏角色展示与养成预览舞台：
 * - 顶部：返回主城 + 横向二次元武将头像队列（支持任意数量武将动态接入）
 * - 左侧：极简无框纵向功能页签（Framer Motion 共享元素菱形高亮跟随）
 * - 中央：高清二次元立绘 + 2.5D 呼吸与鼠标视差微动 + 60fps 阵营星轨粒子画布
 * - 右侧：通透克制属性/技能/武器/星灵/传记面板 + 单一暖金主行动按钮
 */
export function HeroStagePanel({ initialTemplateId }: HeroStagePanelProps) {
  const ownedHeroes = usePlayerStore((state) => state.snapshot?.heroes ?? []);
  const closeModal = useUiStore((state) => state.closeModal);
  const pushToast = useUiStore((state) => state.pushToast);

  const heroList = useMemo(() => buildHeroDisplayList(ownedHeroes), [ownedHeroes]);

  const [selectedId, setSelectedId] = useState<string>(() => {
    if (initialTemplateId && heroList.some((h) => h.templateId === initialTemplateId)) {
      return initialTemplateId;
    }
    return heroList[0]?.templateId ?? 'hero_main';
  });
  const [activeTab, setActiveTab] = useState<StageTabKey>('stats');
  const [selectedTier, setSelectedTier] = useState<AscensionTier>(1);
  const [slideDir, setSlideDir] = useState<1 | -1>(1);
  const [tierFallback, setTierFallback] = useState<Record<string, boolean>>({});
  const [imgFailed, setImgFailed] = useState<Record<string, boolean>>({});

  // 2.5D 轻视差跟随（纯 MotionValue，不触发 React 重渲染）
  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);
  const parallaxX = useSpring(rawX, { stiffness: 120, damping: 22, mass: 0.6 });
  const parallaxY = useSpring(rawY, { stiffness: 120, damping: 22, mass: 0.6 });

  const currentIndex = Math.max(
    0,
    heroList.findIndex((item) => item.templateId === selectedId),
  );
  const current: MergedHeroDisplayItem = heroList[currentIndex] ?? heroList[0]!;

  const selectHeroByIndex = (nextIndex: number) => {
    if (heroList.length === 0) return;
    const wrapped = (nextIndex + heroList.length) % heroList.length;
    const nextHero = heroList[wrapped];
    if (!nextHero || nextHero.templateId === current.templateId) return;
    setSlideDir(nextIndex >= currentIndex ? 1 : -1);
    setSelectedId(nextHero.templateId);
    setSelectedTier(getUnlockedAscensionTier(nextHero.star));
  };

  // 支持左右方向键切换武将
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        selectHeroByIndex(currentIndex - 1);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        selectHeroByIndex(currentIndex + 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const handleStagePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'touch') return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = (event.clientX - rect.left) / rect.width - 0.5;
    const ny = (event.clientY - rect.top) / rect.height - 0.5;
    rawX.set(-nx * 18);
    rawY.set(-ny * 10);
  };

  const handleStagePointerLeave = () => {
    rawX.set(0);
    rawY.set(0);
  };

  const handlePrimaryAction = () => {
    pushToast({
      tone: 'info',
      title: current.owned ? `${current.catalog.name} · 养成强化` : `${current.catalog.name} · 聚贤结缘`,
      message: current.owned
        ? 'Phase 5 将开放武将升级、升星突破与神兵强化实操。'
        : 'Phase 5 将开放聚贤馆招募演播，届时可与该名将结缘同行。',
    });
  };

  const portraitFailed = Boolean(imgFailed[current.templateId]);
  const tierMeta = ASCENSION_TIERS[selectedTier - 1] ?? ASCENSION_TIERS[0]!;
  const tierKey = `${current.templateId}:t${selectedTier}`;
  const tierCandidateUrl = getHeroPortraitUrlForTier(current.templateId, selectedTier);
  const activePortraitUrl =
    selectedTier === 1 || tierFallback[tierKey] ? current.portraitUrl : tierCandidateUrl;
  const unlockedTier = getUnlockedAscensionTier(current.star);

  return (
    <div
      className="relative flex h-full w-full flex-col overflow-hidden bg-[#0c1428] text-mist-100 select-none hud-safe"
      onPointerMove={handleStagePointerMove}
      onPointerLeave={handleStagePointerLeave}
    >
      {/* 随阵营丝滑过渡的全屏不透明星穹底幕（彻底隔绝底层主城） */}
      <motion.div
        key={`bg-${current.theme.key}`}
        aria-hidden="true"
        initial={{ opacity: 0.65 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundColor: '#0c1428',
          backgroundImage: current.theme.stageGradient,
        }}
      />

      {/* 60fps 动态阵营星轨法阵与元素光尘粒子层 */}
      <HeroBackdropCanvas
        accentHex={current.theme.accentHex}
        secondaryHex={current.theme.secondaryHex}
        particleHex={current.theme.particleHex}
      />

      {/* 顶部柔和渐隐晕层，增强头像列可读性 */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-[#0b1224]/70 to-transparent"
      />

      {/* 顶部导航 + 横向二次元武将头像队列 */}
      <header className="relative z-20 flex shrink-0 items-center gap-2 px-3 pb-2 pt-2.5 sm:gap-4 sm:px-6 sm:pt-3.5">
        <button
          type="button"
          onClick={() => closeModal()}
          aria-label="返回浮空主城"
          className={`inline-flex shrink-0 items-center gap-2 rounded-full border border-gold-300/35 bg-ink-900/55 px-3.5 text-sm font-medium text-mist-100 backdrop-blur-md transition-[background-color,border-color,transform] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:border-gold-300/70 hover:bg-ink-800/70 active:scale-95 ${TOUCH_TARGET} ${FOCUS_RING}`}
        >
          <ArrowLeft size={17} strokeWidth={2} aria-hidden="true" className="text-gold-300" />
          <span className="hidden sm:inline">返回主城</span>
        </button>

        <div className="hidden shrink-0 items-center gap-2 lg:flex">
          <span className="liyue-diamond" aria-hidden="true" />
          <h2 className="font-display text-base font-semibold tracking-wider text-gold-200">
            武将总览
          </h2>
          <span className="text-xs text-mist-300/80">
            {current.theme.elementLabel}
          </span>
        </div>

        {/* 横向头像队列：禁止在窄横屏用 justify-center 导致左侧头像被挤出可滚区 */}
        <div
          role="listbox"
          aria-label="切换武将"
          className="scrollbar-none flex min-w-0 flex-1 items-center justify-start gap-2 overflow-x-auto px-2 py-1.5 xl:justify-center xl:gap-2.5"
        >
          {heroList.map((hero, idx) => {
            const isSelected = hero.templateId === current.templateId;
            return (
              <button
                key={hero.templateId}
                type="button"
                role="option"
                aria-selected={isSelected}
                aria-label={`${hero.catalog.name} · ${hero.catalog.title}${hero.owned ? '（已拥有）' : '（图鉴）'}`}
                onClick={() => selectHeroByIndex(idx)}
                className={`group relative flex h-12 w-12 shrink-0 items-center justify-center rounded-full border-2 transition-[transform,border-color,box-shadow] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-95 ${FOCUS_RING} ${
                  isSelected
                    ? 'scale-108 border-gold-200 shadow-[0_0_18px_rgba(244,214,140,0.62)]'
                    : 'border-white/25 opacity-80 hover:border-gold-300/65 hover:opacity-100'
                }`}
                style={{
                  backgroundColor: isSelected ? `${hero.theme.accentHex}33` : 'rgba(17,25,43,0.65)',
                }}
              >
                {isSelected ? (
                  <motion.span
                    layoutId="hero-roster-diamond"
                    aria-hidden="true"
                    className="liyue-diamond absolute -top-2 left-1/2 -translate-x-1/2"
                  />
                ) : null}
                <img
                  src={hero.avatarUrl}
                  alt=""
                  draggable={false}
                  className="h-full w-full rounded-full object-cover object-top"
                  onError={(event) => {
                    event.currentTarget.style.display = 'none';
                  }}
                />
                {hero.owned ? (
                  <span
                    aria-hidden="true"
                    className="absolute -bottom-0.5 right-0 h-2.5 w-2.5 rounded-full border border-ink-950 bg-jade-300 shadow-[0_0_6px_rgba(147,235,213,0.9)]"
                  />
                ) : null}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => closeModal()}
          aria-label="关闭武将总览"
          className={`inline-flex shrink-0 items-center justify-center rounded-full border border-gold-300/35 bg-ink-900/55 text-gold-200 backdrop-blur-md transition-[background-color,border-color,transform] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:border-gold-300/75 hover:bg-ink-800/75 active:scale-95 ${TOUCH_TARGET} ${FOCUS_RING}`}
        >
          <X size={19} strokeWidth={2.2} aria-hidden="true" />
        </button>
      </header>

      {/* 主体三栏全屏角色舞台 */}
      <div className="relative z-10 flex min-h-0 flex-1 items-stretch px-2 pb-2 sm:px-6 sm:pb-5">
        {/* 左侧：原神风极简无框纵向页签 */}
        <nav
          aria-label="武将信息分类"
          className="z-20 flex shrink-0 flex-col justify-center gap-0.5 pr-2 sm:w-32 sm:gap-1.5 sm:pr-3 lg:w-36"
        >
          {STAGE_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                aria-current={active ? 'page' : undefined}
                className={`relative flex min-h-[44px] items-center gap-2 rounded-xl px-2.5 text-left transition-[color,transform,background-color] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] sm:min-h-[48px] sm:gap-2.5 sm:px-3.5 ${FOCUS_RING} ${
                  active
                    ? 'translate-x-1 bg-white/12 text-gold-200'
                    : 'text-mist-300/80 hover:bg-white/6 hover:text-mist-100'
                }`}
              >
                {active ? (
                  <motion.span
                    layoutId="hero-stage-tab-indicator"
                    aria-hidden="true"
                    className="liyue-diamond shrink-0"
                  />
                ) : (
                  <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-white/25" />
                )}
                <Icon size={16} strokeWidth={1.9} aria-hidden="true" className="shrink-0" />
                <span className="hidden text-sm font-medium tracking-wider sm:inline">
                  {tab.label}
                </span>
              </button>
            );
          })}
        </nav>

        {/* 中央：全屏二次元角色展示舞台 */}
        <div className="relative flex min-w-0 flex-1 items-center justify-center overflow-hidden">
          {/* 切将左箭头 */}
          <button
            type="button"
            onClick={() => selectHeroByIndex(currentIndex - 1)}
            aria-label="上一位武将"
            className={`absolute left-1 top-1/2 z-20 inline-flex -translate-y-1/2 items-center justify-center rounded-full border border-white/20 bg-ink-950/35 text-mist-100 backdrop-blur-sm transition-[background-color,border-color,transform] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:border-gold-300/65 hover:bg-ink-900/60 active:scale-95 sm:left-3 ${TOUCH_TARGET} ${FOCUS_RING}`}
          >
            <ChevronLeft size={22} strokeWidth={2} aria-hidden="true" />
          </button>

          {/* 角色全身立绘 + 三阶形态突破光效 + 2.5D 视差呼吸容器 */}
          <AnimatePresence mode="wait" custom={slideDir}>
            <motion.div
              key={`${current.templateId}-t${selectedTier}`}
              custom={slideDir}
              initial={{ opacity: 0, x: slideDir * 32, scale: 0.96 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: -slideDir * 24, scale: 0.98 }}
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              style={{ x: parallaxX, y: parallaxY }}
              className="relative flex h-full w-full items-center justify-center pb-12 sm:pb-14"
            >
              {/* 角色背后阵营主题 + 阶位强化光晕（升阶/封神时辉光明显扩张） */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute h-[78%] aspect-square rounded-full blur-3xl transition-opacity duration-300"
                style={{
                  opacity: tierMeta.auraBoost,
                  background: `radial-gradient(circle, ${current.theme.accentHex} 0%, ${tierMeta.rimTint} 44%, transparent 72%)`,
                }}
              />

              {!portraitFailed ? (
                <img
                  src={activePortraitUrl}
                  alt={`${current.catalog.name} · ${current.catalog.title} · ${tierMeta.label}形态`}
                  draggable={false}
                  onError={() => {
                    if (selectedTier > 1 && !tierFallback[tierKey]) {
                      setTierFallback((prev) => ({ ...prev, [tierKey]: true }));
                    } else {
                      setImgFailed((prev) => ({ ...prev, [current.templateId]: true }));
                    }
                  }}
                  className="hero-portrait-full animate-hero-breathe relative z-10 max-h-[96%] w-auto max-w-[92%] object-contain object-bottom drop-shadow-[0_18px_42px_rgba(8,14,32,0.58)]"
                />
              ) : (
                <div className="relative z-10 flex h-64 w-48 flex-col items-center justify-center rounded-3xl border border-gold-300/30 bg-ink-900/50 text-center">
                  <Compass size={32} className="text-gold-300" aria-hidden="true" />
                  <p className="mt-3 font-display text-2xl text-gold-200">{current.catalog.name}</p>
                  <p className="mt-1 text-xs text-mist-300">{current.catalog.title}</p>
                </div>
              )}
            </motion.div>
          </AnimatePresence>

          {/* 切将右箭头 */}
          <button
            type="button"
            onClick={() => selectHeroByIndex(currentIndex + 1)}
            aria-label="下一位武将"
            className={`absolute right-1 top-1/2 z-20 inline-flex -translate-y-1/2 items-center justify-center rounded-full border border-white/20 bg-ink-950/35 text-mist-100 backdrop-blur-sm transition-[background-color,border-color,transform] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:border-gold-300/65 hover:bg-ink-900/60 active:scale-95 sm:right-3 ${TOUCH_TARGET} ${FOCUS_RING}`}
          >
            <ChevronRight size={22} strokeWidth={2} aria-hidden="true" />
          </button>

          {/* 舞台底部：三阶突破立绘形态切换器（初阶 / 升阶 / 封神） */}
          <div className="absolute bottom-1.5 left-1/2 z-20 flex -translate-x-1/2 flex-col items-center gap-1">
            <div
              role="tablist"
              aria-label="切换武将突破形态"
              className="flex items-center gap-1 rounded-full border border-gold-300/30 bg-ink-950/65 p-1 backdrop-blur-md"
            >
              {ASCENSION_TIERS.map((tier) => {
                const active = selectedTier === tier.tier;
                const unlocked = tier.tier <= unlockedTier;
                return (
                  <button
                    key={tier.tier}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setSelectedTier(tier.tier)}
                    title={`${tier.label} · ${tier.subtitle}（${tier.unlockRequirement}）`}
                    className={`relative min-h-[36px] rounded-full px-3.5 text-xs font-medium tracking-wider transition-[color,background-color] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${FOCUS_RING} ${
                      active
                        ? 'bg-gold-300/24 text-gold-200'
                        : unlocked
                          ? 'text-mist-100/85 hover:bg-white/8'
                          : 'text-mist-500 hover:text-mist-300'
                    }`}
                  >
                    {tier.label}
                  </button>
                );
              })}
            </div>
            <p className="pointer-events-none hidden whitespace-nowrap font-display text-xs tracking-[0.16em] text-gold-200/85 ink-text-shadow md:block">
              「{current.catalog.quote}」
            </p>
          </div>
        </div>

        {/* 右侧：原神风通透无套娃信息与属性栏 */}
        <aside className="z-20 flex w-[250px] shrink-0 flex-col justify-between py-0.5 pl-2 sm:w-[292px] sm:py-1 sm:pl-4 lg:w-[336px]">
          <div className="thin-scroll min-h-0 flex-1 overflow-y-auto pr-1">
            {/* 武将姓名、星级与阵营定位 */}
            <div className="border-b border-gold-300/24 pb-2 sm:pb-3">
              <div className="flex items-baseline justify-between gap-2">
                <h1 className="gold-text font-display text-xl font-semibold tracking-wide sm:text-3xl">
                  {current.catalog.name}
                </h1>
                <span className="tabular text-xs font-medium text-gold-200 sm:text-sm">
                  {current.owned ? `Lv.${current.level}` : '图鉴预览'}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-mist-300 sm:mt-1 sm:text-sm">
                {current.catalog.title} · {current.theme.label}
              </p>

              <div className="mt-1.5 flex items-center justify-between gap-2 sm:mt-2">
                <div className="flex items-center gap-1" aria-label={`${current.star} 星`}>
                  {Array.from({ length: Math.min(5, Math.max(3, current.star)) }).map((_, i) => (
                    <Star
                      key={i}
                      size={14}
                      strokeWidth={1.8}
                      aria-hidden="true"
                      className="text-gold-300"
                      fill="currentColor"
                    />
                  ))}
                </div>
                <span className="text-xs text-mist-300">
                  {getHeroClassLabel(current.catalog.heroClass)}
                </span>
              </div>
            </div>

            {/* 随左侧页签切换的内容区 */}
            <AnimatePresence mode="wait">
              <motion.div
                key={`${current.templateId}-${activeTab}`}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                className="pt-3"
              >
                {activeTab === 'stats' ? (
                  <div>
                    <StatRow label="生命上限" value={formatNumber(current.stats.hp)} highlight />
                    <StatRow label="基础攻击" value={formatNumber(current.stats.atk)} highlight />
                    <StatRow label="基础防御" value={formatNumber(current.stats.def)} />
                    <StatRow label="出手速度" value={formatNumber(current.stats.speed)} />
                    <StatRow label="暴击率" value={formatPercent(current.stats.critRate)} />
                    <StatRow label="暴击伤害" value={formatPercent(current.stats.critDamage)} />
                    <StatRow label="格挡率" value={formatPercent(current.stats.blockRate)} />
                    <StatRow label="闪避率" value={formatPercent(current.stats.dodgeRate)} />
                  </div>
                ) : null}

                {activeTab === 'skills' ? (
                  <div className="space-y-3">
                    {current.catalog.skills.map((skill) => (
                      <div key={skill.id} className="border-b border-gold-300/14 pb-3 last:border-b-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-display text-sm font-semibold text-gold-200">
                            {skill.name}
                          </span>
                          <span className="text-xs text-mist-300">{skill.kind}</span>
                        </div>
                        <p className="mt-1 text-[13px] leading-relaxed text-mist-300">
                          {skill.summary}
                        </p>
                      </div>
                    ))}
                  </div>
                ) : null}

                {activeTab === 'weapon' ? (
                  <div className="space-y-3">
                    <div className="border-b border-gold-300/16 pb-3">
                      <p className="text-xs text-mist-300">专属神兵</p>
                      <p className="mt-1 font-display text-lg font-semibold text-gold-200">
                        {current.catalog.weaponLabel}
                      </p>
                    </div>
                    <p className="text-[13px] leading-relaxed text-mist-300">
                      Phase 5 将打通铁匠铺强化、进阶洗练与一键穿戴，神兵属性将实时联动全队战力与 3D 战场演算。
                    </p>
                  </div>
                ) : null}

                {activeTab === 'spirit' ? (
                  <div className="space-y-3">
                    <div className="border-b border-gold-300/16 pb-3">
                      <p className="text-xs text-mist-300">星轨共鸣</p>
                      <p className="mt-1 font-display text-lg font-semibold text-gold-200">
                        {current.theme.elementLabel}
                      </p>
                    </div>
                    <p className="text-[13px] leading-relaxed text-mist-300">
                      点亮对应阵营星灵命座与佩戴护符，可赋予初始怒气、暴击增伤与全队灵脉光环加成。
                    </p>
                  </div>
                ) : null}

                {activeTab === 'bio' ? (
                  <div className="space-y-3">
                    <p className="font-display text-sm leading-relaxed text-gold-200">
                      「{current.catalog.quote}」
                    </p>
                    <p className="text-[13px] leading-relaxed text-mist-300">
                      {current.catalog.bio}
                    </p>
                    <p className="border-t border-gold-300/14 pt-3 text-xs text-mist-500">
                      当前图鉴已收录首批 13 位核心名将高清二次元立绘，架构已兼容全量 448 条原版角色模板动态扩展。
                    </p>
                  </div>
                ) : null}
              </motion.div>
            </AnimatePresence>
          </div>

          {/* 底部单一暖金主行动按钮 */}
          <div className="shrink-0 pt-3">
            <button
              type="button"
              onClick={handlePrimaryAction}
              className={`gold-cta inline-flex w-full items-center justify-center gap-2 rounded-full px-5 text-sm font-semibold tracking-wider transition-[transform,filter] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.97] ${TOUCH_TARGET} ${FOCUS_RING}`}
            >
              <Sparkles size={16} strokeWidth={2} aria-hidden="true" />
              {current.owned ? '强化培养' : '前往聚贤馆结缘'}
            </button>
          </div>
        </aside>
      </div>
    </div>
  );
}
