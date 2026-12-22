import { useEffect, useState } from 'react';
import { z } from 'zod';
import { BookOpen, ChevronLeft, ChevronRight, Compass, RefreshCw, Shield, Sparkles } from 'lucide-react';
import type { Affix, AmuletInstanceState, CatalogResponse } from '@js/shared';
import { getHeroAvatarUrl } from '../../assets/hero-visuals';
import { resolveHeroVisualId, useHeroGenderStore } from '../../stores/hero-gender-store';
import { usePlayerStore } from '../../stores/player-store';
import { useUiStore } from '../../stores/ui-store';
import { phase5Api } from '../../net/phase5-api';
import { apiRequest } from '../../net/http';
import { formatNumber } from '../../lib/format';
import { SealButton, StageShell, StatLine, type StageTab } from '../kit';
import { FOCUS_RING } from '../lib/styles';

const FOUR_SYMBOLS: ReadonlyArray<{ key: string; label: string; patterns: readonly string[] }> = [
  { key: 'AZURE_DRAGON', label: '东方青龙', patterns: ['青龙', '角', '亢', '氐', '房', '心', '尾', '箕'] },
  { key: 'WHITE_TIGER', label: '西方白虎', patterns: ['白虎', '奎', '娄', '胃', '昴', '毕', '觜', '参'] },
  { key: 'VERMILION_BIRD', label: '南方朱雀', patterns: ['朱雀', '井', '鬼', '柳', '星', '张', '翼', '轸'] },
  { key: 'BLACK_TORTOISE', label: '北方玄武', patterns: ['玄武', '斗', '牛', '女', '虚', '危', '室', '壁'] },
];

function matchFourSymbolKey(constellationName: string): string {
  for (const symbol of FOUR_SYMBOLS) {
    if (symbol.patterns.some((token) => constellationName.includes(token))) {
      return symbol.key;
    }
  }
  return FOUR_SYMBOLS[0]!.key;
}

const TABS: readonly StageTab[] = [
  { key: 'star', label: '星灵星座' },
  { key: 'amulet', label: '护符' },
  { key: 'fairy', label: '灵兽' },
  { key: 'tech', label: '科技树' },
  { key: 'progression', label: '兵书·升阶·星盘' },
];

const ProgressionResponseSchema = z.object({
  summary: z.object({
    books: z.number(),
    shengjieTemplates: z.number(),
    shengjieResonances: z.number(),
    shengjieUpgradeRows: z.number(),
    divineTrees: z.number(),
    divineStars: z.number(),
  }),
  books: z.array(
    z.object({
      id: z.string(),
      origId: z.number(),
      bonusValue: z.number(),
      unlockLevel: z.number(),
      generalLimit: z.number(),
    }),
  ),
  shengjie: z.object({
    resonances: z.array(
      z.object({
        id: z.string(),
        shengjieLevel: z.number(),
        needCount: z.number(),
        statType: z.string(),
        bonusValue: z.number(),
      }),
    ),
  }),
  divineStarBoard: z.object({
    trees: z.array(
      z.object({
        id: z.string(),
        treeId: z.number(),
        startId: z.number(),
        maxId: z.number(),
        icon: z.string(),
      }),
    ),
    stars: z.array(
      z.object({
        id: z.string(),
        spec: z.string(),
        param: z.number(),
        skillPointCost: z.number(),
        powerValue: z.number(),
      }),
    ),
  }),
});
type ProgressionData = z.infer<typeof ProgressionResponseSchema>;

interface SpiritDef {
  id: string;
  name: string;
  constellation: string;
  tier: number;
  maxLevel: number;
  levels: { level: number; spiritCost: number; bonuses: Affix[] }[];
}

interface TechDef {
  id: string;
  name: string;
  category: string;
  maxLevel: number;
  bonusKind: string;
  valuePerLevel: number;
  levels: { level: number; copperCost: number; requiredMainHallLevel: number; researchTimeSec: number }[];
}

const STAT_LABEL: Record<string, string> = {
  HP: '生命',
  ATK: '攻击',
  DEF: '防御',
  SPEED: '速度',
  CRIT_RATE: '暴击',
  CRIT_DAMAGE: '暴伤',
  DODGE_RATE: '闪避',
  BLOCK_RATE: '格挡',
  DAMAGE_BONUS: '增伤',
  DAMAGE_REDUCTION: '减伤',
  HEAL_BONUS: '治疗',
  ALL_ATK_PCT: '全体攻击',
  ALL_HP_PCT: '全体生命',
  ALL_DEF_PCT: '全体防御',
};

function qualityLabel(value: string): string {
  return (
    {
      BLUE: '蓝',
      PURPLE: '紫',
      GOLD: '金',
      RED: '红',
      GOD: '神',
    }[value] ?? value
  );
}

function formatAffix(affix: Affix): string {
  const value = Number.isInteger(affix.value) ? affix.value : affix.value.toFixed(2);
  return `${STAT_LABEL[affix.stat] ?? affix.stat} +${value}`;
}

const FILTER_BUTTON =
  `inline-flex min-h-[44px] shrink-0 items-center rounded-full px-3 text-[12px] font-semibold transition-[background-color,opacity] duration-200 active:opacity-75 motion-reduce:transition-none ${FOCUS_RING}`;

export function GrowthPanel() {
  const closeModal = useUiStore((state) => state.closeModal);
  const snapshot = usePlayerStore((state) => state.snapshot);
  const applySnapshot = usePlayerStore((state) => state.applySnapshot);
  const heroGender = useHeroGenderStore((state) => state.gender);
  const [tab, setTab] = useState('star');
  const [catalog, setCatalog] = useState<CatalogResponse | null>(null);
  const [amulets, setAmulets] = useState<AmuletInstanceState[] | null>(null);
  const [fairy, setFairy] = useState<{ fairyId: string | null; unlockedIds: string[] } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [selectedAmuletHero, setSelectedAmuletHero] = useState<string | null>(snapshot?.heroes[0]?.id ?? null);
  const [techCategory, setTechCategory] = useState('ALL');
  const [selectedConstellation, setSelectedConstellation] = useState('ALL');
  const [selectedSymbolKey, setSelectedSymbolKey] = useState<string>(FOUR_SYMBOLS[0]!.key);
  const [selectedStarId, setSelectedStarId] = useState<string | null>(null);
  const [selectedAmuletIndex, setSelectedAmuletIndex] = useState(0);
  const [selectedFairyIndex, setSelectedFairyIndex] = useState(0);
  const [catalogError, setCatalogError] = useState(false);
  const [amuletsError, setAmuletsError] = useState(false);
  const [fairyError, setFairyError] = useState(false);
  const [progression, setProgression] = useState<ProgressionData | null>(null);
  const [progressionError, setProgressionError] = useState(false);
  const [progressionRetryTick, setProgressionRetryTick] = useState(0);

  const loadBaseData = () => {
    setCatalogError(false);
    setAmuletsError(false);
    setFairyError(false);
    void phase5Api.catalog().then(setCatalog).catch(() => setCatalogError(true));
    void phase5Api.amulets().then((data) => setAmulets(data.owned)).catch(() => setAmuletsError(true));
    void phase5Api.fairies().then(setFairy).catch(() => setFairyError(true));
  };

  useEffect(loadBaseData, []);

  useEffect(() => {
    setProgressionError(false);
    void apiRequest('/p7/progression', { auth: false, schema: ProgressionResponseSchema })
      .then(setProgression)
      .catch(() => setProgressionError(true));
  }, [progressionRetryTick]);

  const run = async (key: string, fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(key);
    try {
      await fn();
    } catch {
      // http 层已提示
    } finally {
      setBusy(null);
    }
  };

  const heroes = snapshot?.heroes ?? [];
  const techSpirit = snapshot?.techSpirit;
  const starDefs = (catalog?.starSpirits ?? []) as unknown as SpiritDef[];
  const techDefs = (catalog?.techTree ?? []) as unknown as TechDef[];
  const constellations = Array.from(new Set(starDefs.map((def) => def.constellation)));
  const amuletDefs = catalog?.gameConfig.amulets.list ?? [];
  const fairyDefs = catalog?.gameConfig.fairies ?? [];
  const activeHero = heroes.find((hero) => hero.id === selectedAmuletHero) ?? heroes[0] ?? null;
  const amuletDefById = new Map(amuletDefs.map((def) => [def.id, def]));

  const activateStar = (def: SpiritDef) =>
    run(`ss:${def.id}`, async () => {
      const response = await phase5Api.activateStarSpirit(def.id);
      applySnapshot(response.playerState);
      useUiStore.getState().pushToast({
        tone: 'reward',
        title: `${def.name} 点亮至 ${response.level} 阶`,
        message: `消耗 ${formatNumber(response.cost.reduce((sum, item) => sum + item.amount, 0))} 资源`,
      });
    });

  const research = (def: TechDef) =>
    run(`tech:${def.id}`, async () => {
      const response = await phase5Api.researchTech(def.id);
      applySnapshot(response.playerState);
      useUiStore.getState().pushToast({
        tone: 'reward',
        title: `${def.name} 研习至 Lv.${response.level}`,
        message: `加成 ${response.bonusKind} +${response.bonusValuePct}%`,
      });
    });

  // 修 #16：装备/转移/卸下后同步刷新 response.owned 并区分反馈文案
  const equipAmulet = (heroId: string, instanceId: string | null) =>
    run(`am:${heroId}`, async () => {
      const targetInstance = instanceId ? amulets?.find((item) => String(item.id) === instanceId) : null;
      const wasOnOtherHero = Boolean(targetInstance?.equippedHeroId && targetInstance.equippedHeroId !== heroId);
      const response = await phase5Api.equipAmulet(heroId, instanceId);
      setAmulets(response.owned);
      applySnapshot(response.playerState);
      useUiStore.getState().pushToast({
        tone: 'success',
        title: instanceId === null ? '已卸下护符' : wasOnOtherHero ? '护符已转移佩戴' : '护符已装备，属性已生效',
      });
    });

  const deployFairy = (fairyId: string | null) =>
    run(`fy:${fairyId ?? 'none'}`, async () => {
      const response = await phase5Api.deployFairy(fairyId);
      setFairy((previous) => ({ fairyId: response.fairyId, unlockedIds: previous?.unlockedIds ?? [] }));
      applySnapshot(response.playerState);
      useUiStore.getState().pushToast({
        tone: 'success',
        title: response.fairyId ? '灵兽已上阵' : '已卸下灵兽',
        message: response.aura.length > 0 ? '助战光环已对全队生效' : undefined,
      });
    });

  const useFourSymbols = constellations.length > 8;
  const visibleConstellations = useFourSymbols
    ? constellations.filter((name) => matchFourSymbolKey(name) === selectedSymbolKey)
    : constellations;
  const effectiveConstellations =
    visibleConstellations.length > 0 ? visibleConstellations : constellations;
  const activeConstellationName =
    selectedConstellation !== 'ALL' && effectiveConstellations.includes(selectedConstellation)
      ? selectedConstellation
      : effectiveConstellations[0] ?? '';
  const activeConstellationNodes = starDefs
    .filter((def) => def.constellation === activeConstellationName)
    .sort((a, b) => a.tier - b.tier);
  const defaultStar =
    activeConstellationNodes.find((def) => {
      const lv = techSpirit?.starSpiritNodes?.[def.id] ?? 0;
      return def.levels.some((item) => item.level === lv + 1);
    }) ??
    activeConstellationNodes[0] ??
    null;
  const selectedStar =
    activeConstellationNodes.find((def) => def.id === selectedStarId) ?? defaultStar;
  const selectedStarLevel = selectedStar
    ? techSpirit?.starSpiritNodes?.[selectedStar.id] ?? 0
    : 0;
  const selectedStarNext = selectedStar
    ? selectedStar.levels.find((item) => item.level === selectedStarLevel + 1)
    : undefined;

  const selectedAmulet = amulets?.[Math.min(selectedAmuletIndex, Math.max(0, amulets.length - 1))] ?? null;
  const selectedAmuletDef = selectedAmulet ? amuletDefById.get(selectedAmulet.amuletId) : null;
  const selectedFairyDef =
    fairyDefs[Math.min(selectedFairyIndex, Math.max(0, fairyDefs.length - 1))] ?? null;

  const moveCarousel = (
    direction: -1 | 1,
    length: number,
    setter: (updater: (index: number) => number) => void,
  ) => {
    if (length <= 1) return;
    setter((index) => (index + direction + length) % length);
  };

  return (
    <div className="h-full w-full bg-[radial-gradient(ellipse_at_50%_8%,rgba(94,196,182,0.1),rgba(9,17,32,0.9)_50%,rgba(5,11,24,0.96))] backdrop-blur-md">
      <StageShell
        title="星灵 · 科技 · 灵兽"
        tabs={TABS}
        activeTab={tab}
        onTabChange={(nextTab) => {
          setSelectedStarId(null);
          setTab(nextTab);
        }}
        onClose={() => closeModal()}
        className="[&_button]:min-h-[44px] [&_button]:min-w-[44px]"
        contentClassName="min-h-0"
      >
        {tab === 'star' ? (
          catalog === null ? (
            catalogError ? (
              <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
                <p className="text-[14px] text-cinnabar-400">星灵配置加载失败</p>
                <SealButton variant="secondary" onClick={loadBaseData} className="px-4">
                  <RefreshCw size={15} aria-hidden="true" />
                  重新加载
                </SealButton>
              </div>
            ) : (
              <div className="flex h-full items-center justify-center text-[14px] text-mist-300">
                正在观星…
              </div>
            )
          ) : (
            <div className="flex h-full min-h-0 flex-col gap-1.5 px-3 pb-2">
              {constellations.length > 0 ? (
                <div className="flex shrink-0 flex-col gap-1">
                  {useFourSymbols ? (
                    <div className="flex items-center gap-1">
                      {FOUR_SYMBOLS.map((symbol) => {
                        const active = selectedSymbolKey === symbol.key;
                        return (
                          <button
                            key={symbol.key}
                            type="button"
                            aria-pressed={active}
                            onClick={() => {
                              setSelectedSymbolKey(symbol.key);
                              setSelectedConstellation('ALL');
                              setSelectedStarId(null);
                            }}
                            className={`inline-flex min-h-[44px] shrink-0 items-center rounded-full px-3 text-[12px] font-semibold transition-[background-color,opacity] duration-180 motion-reduce:transition-none ${
                              active
                                ? 'bg-jade-400/20 text-jade-200 ring-1 ring-jade-300/45'
                                : 'text-mist-300 hover:bg-white/[0.06]'
                            } ${FOCUS_RING}`}
                          >
                            {symbol.label}
                          </button>
                        );
                      })}
                    </div>
                  ) : null}
                  <div className="scrollbar-none flex items-center gap-1 overflow-x-auto">
                    {effectiveConstellations.map((name) => (
                      <button
                        key={name}
                        type="button"
                        aria-pressed={activeConstellationName === name}
                        onClick={() => {
                          setSelectedConstellation(name);
                          setSelectedStarId(null);
                        }}
                        className={`${FILTER_BUTTON} ${
                          activeConstellationName === name
                            ? 'bg-gold-300/20 text-gold-100'
                            : 'text-mist-300 hover:bg-white/[0.06]'
                        }`}
                      >
                        {name}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              {activeConstellationNodes.length === 0 ? (
                <div className="flex flex-1 items-center justify-center text-[14px] text-mist-300">
                  暂无星灵配置
                </div>
              ) : (
                <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1.45fr)_minmax(240px,1fr)] gap-3 overflow-hidden">
                  <div className="relative min-h-0 overflow-hidden rounded-[24px] bg-[radial-gradient(circle_at_50%_48%,rgba(94,196,182,0.12),rgba(6,14,30,0.24)_48%,rgba(4,10,22,0.64)_100%)]">
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute left-1/2 top-1/2 h-[74%] max-h-[260px] aspect-square -translate-x-1/2 -translate-y-1/2 rounded-full border border-dashed border-gold-200/20"
                    />
                    {(() => {
                      const count = activeConstellationNodes.length;
                      const points = activeConstellationNodes.map((_, index) => {
                        const angle = -Math.PI / 2 + (index * Math.PI * 2) / Math.max(count, 1);
                        return {
                          left: 50 + Math.cos(angle) * 32,
                          top: 50 + Math.sin(angle) * 31,
                        };
                      });
                      const path = points
                        .map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.left} ${point.top}`)
                        .join(' ');
                      return (
                        <>
                          <svg
                            aria-hidden="true"
                            viewBox="0 0 100 100"
                            preserveAspectRatio="none"
                            className="pointer-events-none absolute inset-0 h-full w-full"
                          >
                            <path
                              d={path}
                              fill="none"
                              stroke="rgba(232,201,130,0.48)"
                              strokeWidth="0.35"
                              strokeDasharray="1.2 1"
                              vectorEffect="non-scaling-stroke"
                            />
                          </svg>
                          {activeConstellationNodes.map((def, index) => {
                            const level = techSpirit?.starSpiritNodes?.[def.id] ?? 0;
                            const next = def.levels.find((item) => item.level === level + 1);
                            const lit = level > 0;
                            const isSelected = selectedStar?.id === def.id;
                            const point = points[index]!;
                            return (
                              <button
                                key={def.id}
                                type="button"
                                data-testid={`p7-star-node-${def.id}`}
                                aria-pressed={isSelected}
                                onClick={() => setSelectedStarId(def.id)}
                                aria-label={`${def.name}，${level}/${def.maxLevel} 阶`}
                                className={`absolute flex h-[60px] w-[60px] -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center rounded-full ${FOCUS_RING}`}
                                style={{ left: `${point.left}%`, top: `${point.top}%` }}
                              >
                                {next && !lit ? (
                                  <span
                                    aria-hidden="true"
                                    className="absolute h-[44px] w-[44px] animate-ping rounded-full bg-jade-300/15 [animation-duration:2.4s] motion-reduce:animate-none"
                                  />
                                ) : null}
                                <span
                                  className={`relative flex h-[44px] w-[44px] items-center justify-center rounded-full border text-[14px] font-semibold transition-[background-color,opacity,border-color] duration-200 active:opacity-75 motion-reduce:transition-none ${
                                    isSelected ? 'ring-2 ring-gold-100/90' : ''
                                  } ${
                                    lit
                                      ? 'border-gold-200/90 bg-gold-400/48 text-ink-950 shadow-[0_0_24px_rgba(242,213,143,0.55)]'
                                      : next
                                        ? 'border-jade-300/55 bg-ink-900/72 text-jade-200'
                                        : 'border-white/18 bg-ink-950/54 text-mist-400 opacity-65'
                                  }`}
                                >
                                  {lit ? level : next ? <Sparkles size={18} aria-hidden="true" /> : '·'}
                                </span>
                                <span className="mt-1 whitespace-nowrap text-[12px] font-semibold text-mist-100 [text-shadow:0_2px_6px_rgba(4,10,22,0.96)]">
                                  {def.name}
                                </span>
                              </button>
                            );
                          })}
                        </>
                      );
                    })()}
                    <div className="pointer-events-none absolute left-3 top-2">
                      <div className="font-display text-[18px] font-semibold text-gold-100">
                        {activeConstellationName}
                      </div>
                      <div className="text-[12px] text-mist-300">
                        已点亮{' '}
                        {
                          activeConstellationNodes.filter(
                            (def) => (techSpirit?.starSpiritNodes?.[def.id] ?? 0) > 0,
                          ).length
                        }{' '}
                        / {activeConstellationNodes.length}
                      </div>
                    </div>
                  </div>

                  {/* 常驻侧边星位信息与点亮操作区：连续点 N 颗星无需开关遮罩抽屉 */}
                  <aside
                    aria-label="当前星位详情"
                    data-testid="star-spirit-side-panel"
                    className="relative flex min-h-0 flex-col justify-between bg-gradient-to-l from-ink-950/50 to-transparent pl-3 pr-1 py-1 after:pointer-events-none after:absolute after:inset-y-2 after:left-0 after:w-px after:bg-gradient-to-b after:from-transparent after:via-gold-200/45 after:to-transparent"
                  >
                    {selectedStar ? (
                      <>
                        <div className="thin-scroll min-h-0 flex-1 overflow-y-auto pr-1">
                          <div className="flex items-baseline justify-between gap-2">
                            <h3 className="truncate font-display text-[18px] font-semibold text-gold-100">
                              {selectedStar.name}
                            </h3>
                            <span className="shrink-0 text-[12px] text-mist-300">
                              星位 {selectedStar.tier}
                            </span>
                          </div>
                          <StatLine
                            label="当前阶数"
                            value={`${selectedStarLevel} / ${selectedStar.maxLevel}`}
                            className="py-1"
                          />
                          <StatLine
                            label="下一阶消耗"
                            value={
                              selectedStarNext
                                ? `${formatNumber(selectedStarNext.spiritCost)} 灵晶`
                                : '已满阶'
                            }
                            className="py-1"
                          />
                          <div className="mt-1.5 text-[12px] font-semibold text-gold-200">
                            词条加成
                          </div>
                          {(
                            selectedStar.levels[
                              Math.max(0, (selectedStarNext?.level ?? selectedStar.maxLevel) - 1)
                            ]?.bonuses ?? []
                          ).map((bonus, index) => (
                            <StatLine
                              key={`${bonus.stat}-${index}`}
                              label={STAT_LABEL[bonus.stat] ?? bonus.stat}
                              value={formatAffix(bonus).replace(/^[^\s]+\s*/, '')}
                              className="py-1"
                            />
                          ))}
                        </div>
                        <div className="shrink-0 pt-2">
                          <SealButton
                            className="w-full"
                            loading={busy === `ss:${selectedStar.id}`}
                            disabled={busy !== null || !selectedStarNext}
                            onClick={() => void activateStar(selectedStar)}
                          >
                            <Sparkles size={17} aria-hidden="true" />
                            {selectedStarNext
                              ? `点亮 · ${formatNumber(selectedStarNext.spiritCost)} 灵晶`
                              : '已满阶'}
                          </SealButton>
                        </div>
                      </>
                    ) : (
                      <div className="flex flex-1 items-center justify-center text-[13px] text-mist-300">
                        点选左侧星位查看属性与点亮
                      </div>
                    )}
                  </aside>
                </div>
              )}
            </div>
          )
        ) : null}

        {tab === 'amulet' ? (
          amulets === null ? (
            amuletsError ? (
              <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
                <p className="text-[14px] text-cinnabar-400">护符匣加载失败</p>
                <SealButton variant="secondary" onClick={loadBaseData} className="px-4">
                  <RefreshCw size={15} aria-hidden="true" />
                  重新加载
                </SealButton>
              </div>
            ) : (
              <div className="flex h-full items-center justify-center text-[14px] text-mist-300">
                正在打开护符匣…
              </div>
            )
          ) : (
            <div className="flex h-full min-h-0 flex-col px-3 pb-3">
              <div className="scrollbar-none flex shrink-0 items-center gap-2 overflow-x-auto py-1">
                <span className="text-[12px] text-mist-300">选择武将</span>
                {heroes.map((hero) => {
                  const active = activeHero?.id === hero.id;
                  const avatar = getHeroAvatarUrl(resolveHeroVisualId(hero.templateId, heroGender));
                  return (
                    <button
                      key={hero.id}
                      type="button"
                      onClick={() => setSelectedAmuletHero(hero.id)}
                      aria-label={hero.name}
                      aria-pressed={active}
                      title={hero.name}
                      className={`relative h-[48px] w-[48px] shrink-0 overflow-hidden rounded-full ${FOCUS_RING}`}
                      style={{
                        boxShadow: active
                          ? '0 0 0 2px rgba(252,240,207,0.92)'
                          : 'inset 0 0 0 1px rgba(255,255,255,0.16)',
                      }}
                    >
                      {avatar ? (
                        <img src={avatar} alt="" loading="lazy" className="h-full w-full object-cover object-top" />
                      ) : (
                        <span className="flex h-full w-full items-center justify-center text-[12px] text-gold-100">
                          {hero.name.slice(0, 1)}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {selectedAmulet && selectedAmuletDef ? (
                <div className="grid min-h-0 flex-1 grid-cols-[64px_minmax(0,1fr)_220px_64px] items-center gap-2">
                  <button
                    type="button"
                    disabled={amulets.length <= 1}
                    onClick={() => moveCarousel(-1, amulets.length, setSelectedAmuletIndex)}
                    aria-label="上一件护符"
                    className="flex h-[44px] w-[44px] items-center justify-center rounded-full text-gold-100 disabled:opacity-25"
                  >
                    <ChevronLeft size={24} aria-hidden="true" />
                  </button>
                  <div className="relative flex min-h-0 flex-col items-center justify-center text-center">
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute h-[210px] w-[210px] rounded-full border border-dashed border-gold-200/24"
                    />
                    <div className="relative flex h-[112px] w-[112px] items-center justify-center rounded-full border border-gold-200/45 bg-[radial-gradient(circle_at_35%_30%,rgba(242,213,143,0.32),rgba(10,18,36,0.88))] shadow-[0_0_38px_rgba(242,213,143,0.22)]">
                      <Shield size={50} className="text-gold-100" aria-hidden="true" />
                    </div>
                    <div className="mt-2 font-display text-[20px] font-semibold text-gold-100">
                      {selectedAmuletDef.name}
                    </div>
                    <div className="text-[12px] text-mist-300">
                      {qualityLabel(selectedAmuletDef.quality)} ·{' '}
                      {selectedAmulet.equippedHeroId
                        ? `已由 ${heroes.find((hero) => hero.id === selectedAmulet.equippedHeroId)?.name ?? '其他武将'} 佩戴`
                        : '未佩戴'}
                    </div>
                    <p className="mt-1 max-w-[300px] truncate text-[12px] text-mist-400">
                      {selectedAmuletDef.description ?? '点击右侧装备至当前武将'}
                    </p>
                  </div>
                  <div className="flex min-h-0 flex-col justify-center">
                    {selectedAmuletDef.bonuses.slice(0, 3).map((bonus, index) => (
                      <StatLine
                        key={`${bonus.stat}-${index}`}
                        label={STAT_LABEL[bonus.stat] ?? bonus.stat}
                        value={`+${bonus.value}`}
                      />
                    ))}
                    <SealButton
                      className="mt-3 w-full"
                      variant={selectedAmulet.equippedHeroId === activeHero?.id ? 'secondary' : 'primary'}
                      loading={busy === `am:${activeHero?.id}`}
                      disabled={busy !== null || !activeHero}
                      onClick={() => {
                        if (!activeHero) return;
                        if (selectedAmulet.equippedHeroId === activeHero.id) {
                          void equipAmulet(activeHero.id, null);
                        } else {
                          void equipAmulet(activeHero.id, String(selectedAmulet.id));
                        }
                      }}
                    >
                      {selectedAmulet.equippedHeroId === activeHero?.id
                        ? '卸下护符'
                        : selectedAmulet.equippedHeroId
                          ? '转移佩戴'
                          : '装备'}
                    </SealButton>
                  </div>
                  <button
                    type="button"
                    disabled={amulets.length <= 1}
                    onClick={() => moveCarousel(1, amulets.length, setSelectedAmuletIndex)}
                    aria-label="下一件护符"
                    className="flex h-[44px] w-[44px] items-center justify-center rounded-full text-gold-100 disabled:opacity-25"
                  >
                    <ChevronRight size={24} aria-hidden="true" />
                  </button>
                </div>
              ) : (
                <div className="flex flex-1 items-center justify-center text-[14px] text-mist-300">
                  尚未拥有护符
                </div>
              )}
            </div>
          )
        ) : null}

        {tab === 'fairy' ? (
          catalog === null || fairy === null ? (
            catalogError || fairyError ? (
              <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
                <p className="text-[14px] text-cinnabar-400">灵兽数据加载失败</p>
                <SealButton variant="secondary" onClick={loadBaseData} className="px-4">
                  <RefreshCw size={15} aria-hidden="true" />
                  重新加载
                </SealButton>
              </div>
            ) : (
              <div className="flex h-full items-center justify-center text-[14px] text-mist-300">
                正在召唤灵兽…
              </div>
            )
          ) : fairyDefs.length === 0 ? (
            <div className="flex h-full items-center justify-center text-[14px] text-mist-300">
              暂无灵兽配置
            </div>
          ) : selectedFairyDef ? (
            <div className="grid h-full min-h-0 grid-cols-[64px_minmax(0,1fr)_220px_64px] items-center gap-2 px-3 pb-3">
              <button
                type="button"
                disabled={fairyDefs.length <= 1}
                onClick={() => moveCarousel(-1, fairyDefs.length, setSelectedFairyIndex)}
                aria-label="上一只灵兽"
                className="flex h-[44px] w-[44px] items-center justify-center rounded-full text-gold-100 disabled:opacity-25"
              >
                <ChevronLeft size={24} aria-hidden="true" />
              </button>
              <div className="relative flex min-h-0 flex-col items-center justify-center text-center">
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute h-[220px] w-[220px] rounded-full border border-dashed border-jade-300/25"
                />
                <div className="relative flex h-[116px] w-[116px] items-center justify-center rounded-full border border-jade-300/50 bg-[radial-gradient(circle_at_38%_30%,rgba(94,196,182,0.34),rgba(10,18,36,0.88))] shadow-[0_0_38px_rgba(94,196,182,0.22)]">
                  <Compass size={52} className="text-jade-200" aria-hidden="true" />
                </div>
                <div className="mt-2 font-display text-[20px] font-semibold text-gold-100">
                  {selectedFairyDef.name}
                </div>
                <div className="text-[12px] text-mist-300">
                  {qualityLabel(selectedFairyDef.quality)} ·{' '}
                  {fairy.fairyId === selectedFairyDef.id ? '助战中' : '待命'}
                </div>
                <p className="mt-1 max-w-[320px] text-[12px] leading-5 text-mist-300">
                  {selectedFairyDef.description}
                </p>
              </div>
              <div>
                {(selectedFairyDef.aura as Affix[]).slice(0, 3).map((bonus, index) => (
                  <StatLine
                    key={`${bonus.stat}-${index}`}
                    label={STAT_LABEL[bonus.stat] ?? bonus.stat}
                    value={`+${bonus.value}`}
                  />
                ))}
                {fairy.unlockedIds.includes(selectedFairyDef.id) ? (
                  <SealButton
                    className="mt-3 w-full"
                    loading={busy === `fy:${selectedFairyDef.id}`}
                    disabled={busy !== null || fairy.fairyId === selectedFairyDef.id}
                    onClick={() => void deployFairy(selectedFairyDef.id)}
                  >
                    {fairy.fairyId === selectedFairyDef.id ? '助战中' : '派遣助战'}
                  </SealButton>
                ) : (
                  <div className="mt-3 text-center text-[12px] text-gold-200">
                    主公 Lv.{selectedFairyDef.requiredPlayerLevel} 解锁
                  </div>
                )}
              </div>
              <button
                type="button"
                disabled={fairyDefs.length <= 1}
                onClick={() => moveCarousel(1, fairyDefs.length, setSelectedFairyIndex)}
                aria-label="下一只灵兽"
                className="flex h-[44px] w-[44px] items-center justify-center rounded-full text-gold-100 disabled:opacity-25"
              >
                <ChevronRight size={24} aria-hidden="true" />
              </button>
            </div>
          ) : null
        ) : null}

        {tab === 'tech' ? (
          catalog === null ? (
            catalogError ? (
              <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
                <p className="text-[14px] text-cinnabar-400">科技典籍加载失败</p>
                <SealButton variant="secondary" onClick={loadBaseData} className="px-4">
                  <RefreshCw size={15} aria-hidden="true" />
                  重新加载
                </SealButton>
              </div>
            ) : (
              <div className="flex h-full items-center justify-center text-[14px] text-mist-300">
                正在翻阅科技典籍…
              </div>
            )
          ) : (
            <div className="flex h-full min-h-0 flex-col px-3 pb-3">
              <button
                type="button"
                data-testid="open-wp10-equipment-panel"
                onClick={() => useUiStore.getState().openModal({ type: 'wp10-equipment' })}
                className="mb-2 shrink-0 rounded-md border border-gold-300/40 bg-gold-300/15 px-2.5 py-1.5 text-left text-[12px] font-semibold text-gold-100 hover:bg-gold-300/25"
              >
                打开 WP10 装备 · 护符 · 法宝 · 1,200 节点科技树
              </button>
              {(() => {
                const categories = Array.from(new Set(techDefs.map((def) => def.category)));
                const filteredTechs =
                  techCategory === 'ALL'
                    ? techDefs
                    : techDefs.filter((def) => def.category === techCategory);
                return (
                  <>
                    {categories.length > 1 ? (
                      <div className="scrollbar-none flex shrink-0 gap-1 overflow-x-auto py-1">
                        {['ALL', ...categories].map((category) => (
                          <button
                            key={category}
                            type="button"
                            aria-pressed={techCategory === category}
                            onClick={() => setTechCategory(category)}
                            className={`${FILTER_BUTTON} ${
                              techCategory === category
                                ? 'bg-gold-300/20 text-gold-100'
                                : 'text-mist-300 hover:bg-white/[0.06]'
                            }`}
                          >
                            {category === 'ALL' ? `全部 ${techDefs.length}` : category}
                          </button>
                        ))}
                      </div>
                    ) : null}
                    <div className="thin-scroll min-h-0 flex-1 overflow-y-auto pr-1">
                      {filteredTechs.map((def) => {
                        const level = techSpirit?.techLevels?.[def.id] ?? 0;
                        const next = def.levels.find((item) => item.level === level + 1);
                        return (
                          <div
                            key={def.id}
                            className="relative flex min-h-[68px] items-center gap-3 py-2 after:pointer-events-none after:absolute after:inset-x-0 after:bottom-0 after:h-px after:bg-gradient-to-r after:from-transparent after:via-gold-300/20 after:to-transparent"
                          >
                            <div className="relative min-w-0 flex-1">
                              <div className="flex items-baseline justify-between gap-2">
                                <span className="truncate text-[14px] font-semibold text-mist-100">
                                  {def.name}
                                </span>
                                <span className="shrink-0 text-[12px] tabular-nums text-gold-200">
                                  Lv.{level}/{def.maxLevel}
                                </span>
                              </div>
                              <div className="text-[12px] text-mist-300">
                                {def.category} · 每级 {def.bonusKind} +{def.valuePerLevel}%
                              </div>
                              <div className="mt-1 h-1 overflow-hidden rounded-full bg-white/10">
                                <div
                                  className="h-full rounded-full bg-gradient-to-r from-jade-400 to-gold-200"
                                  style={{ width: `${(level / def.maxLevel) * 100}%` }}
                                />
                              </div>
                              {next ? (
                                <div className="mt-1 text-[12px] text-mist-400">
                                  下级：铜钱 {formatNumber(next.copperCost)} · 主城{' '}
                                  {next.requiredMainHallLevel} 级 · {next.researchTimeSec}s
                                </div>
                              ) : (
                                <div className="mt-1 text-[12px] text-jade-300">已研习至满级</div>
                              )}
                            </div>
                            <SealButton
                              variant="secondary"
                              loading={busy === `tech:${def.id}`}
                              disabled={busy !== null || !next}
                              onClick={() => void research(def)}
                              className="min-w-[94px] shrink-0 px-3"
                            >
                              研习
                            </SealButton>
                          </div>
                        );
                      })}
                      {filteredTechs.length === 0 ? (
                        <div className="py-10 text-center text-[14px] text-mist-300">
                          暂无科技配置
                        </div>
                      ) : null}
                    </div>
                  </>
                );
              })()}
            </div>
          )
        ) : null}

        {tab === 'progression' ? (
          progression === null ? (
            progressionError ? (
              <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
                <p className="text-[14px] text-cinnabar-400">兵书、升阶与星盘配置加载失败</p>
                <SealButton
                  variant="secondary"
                  onClick={() => setProgressionRetryTick((tick) => tick + 1)}
                >
                  重新加载
                </SealButton>
              </div>
            ) : (
              <div className="flex h-full items-center justify-center text-[14px] text-mist-300">
                正在加载兵书、武将升阶与神将星盘…
              </div>
            )
          ) : (
            <div className="grid h-full min-h-0 grid-cols-3 gap-4 overflow-hidden px-3 pb-3">
              <section className="thin-scroll min-h-0 overflow-y-auto pr-1">
                <h3 className="mb-1 flex items-center gap-2 font-display text-[16px] font-semibold text-gold-100">
                  <BookOpen size={17} aria-hidden="true" />
                  原版兵书 · {progression.summary.books}
                </h3>
                {progression.books.slice(0, 12).map((book) => (
                  <StatLine
                    key={book.id}
                    label={`兵书 #${book.origId} · Lv.${book.unlockLevel}`}
                    value={`+${book.bonusValue} / ${book.generalLimit}将`}
                  />
                ))}
              </section>
              <section className="thin-scroll min-h-0 overflow-y-auto pr-1">
                <h3 className="mb-1 flex items-center gap-2 font-display text-[16px] font-semibold text-gold-100">
                  <Shield size={17} aria-hidden="true" />
                  武将升阶共鸣 · {progression.summary.shengjieResonances}
                </h3>
                {progression.shengjie.resonances.slice(0, 9).map((resonance) => (
                  <StatLine
                    key={resonance.id}
                    label={`${resonance.shengjieLevel} 阶共鸣 · 需 ${resonance.needCount} 将`}
                    value={`${resonance.statType} +${resonance.bonusValue}`}
                  />
                ))}
              </section>
              <section className="thin-scroll min-h-0 overflow-y-auto pr-1">
                <h3 className="mb-1 flex items-center gap-2 font-display text-[16px] font-semibold text-gold-100">
                  <Sparkles size={17} aria-hidden="true" />
                  神将星盘 · {progression.summary.divineTrees} 脉
                </h3>
                {progression.divineStarBoard.trees.map((tree) => (
                  <StatLine
                    key={tree.id}
                    label={`星脉 #${tree.treeId}`}
                    value={`${tree.startId} – ${tree.maxId}`}
                  />
                ))}
              </section>
            </div>
          )
        ) : null}
      </StageShell>
    </div>
  );
}
