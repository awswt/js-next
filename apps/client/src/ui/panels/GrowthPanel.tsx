import { useEffect, useState } from 'react';
import { z } from 'zod';
import { RefreshCw, Sparkles } from 'lucide-react';
import type { Affix, CatalogResponse } from '@js/shared';
import { usePlayerStore } from '../../stores/player-store';
import { useUiStore, type GrowthTabKey } from '../../stores/ui-store';
import { phase5Api } from '../../net/phase5-api';
import { formatNumber } from '../../lib/format';
import { formatTechBonusKind, formatTechBonusUnit, formatTechCategory } from '../../lib/zh-labels';
import { FeatureGate, SealButton, StageShell, StatLine, useGameplayFeatureGate, type StageTab } from '../kit';
import { FOCUS_RING } from '../lib/styles';
import { SpiritPanel } from './spirit/SpiritPanel';
import { Wp8ProgressionPanel } from './p7/Wp8ProgressionPanel';
import { TechTreeCanvas } from './growth/TechTreeCanvas';
import { TechScrollBoard } from './growth/TechScrollBoard';
import { PracticeExchangeSection } from './practice/PracticeExchangeSection';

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
  { key: 'fairy', label: '灵兽' },
  { key: 'tech', label: '科技树' },
  { key: 'progression', label: '兵书·升阶·星盘' },
  { key: 'practice-exchange', label: '修为兑换' },
];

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

function formatAffix(affix: Affix): string {
  const value = Number.isInteger(affix.value) ? affix.value : affix.value.toFixed(2);
  return `${STAT_LABEL[affix.stat] ?? affix.stat} +${value}`;
}

const FILTER_BUTTON =
  `inline-flex min-h-[44px] shrink-0 items-center rounded-full px-3 text-[12px] font-semibold transition-[background-color,opacity] duration-200 active:opacity-75 motion-reduce:transition-none ${FOCUS_RING}`;

export function GrowthPanel({
  initialTab,
  playerLevel,
}: {
  initialTab?: GrowthTabKey | 'practice-exchange';
  /** 可选：显式指定主公等级（未传时读取 player-store 当前快照） */
  playerLevel?: number | null;
} = {}) {
  const closeModal = useUiStore((state) => state.closeModal);
  const snapshot = usePlayerStore((state) => state.snapshot);
  const applySnapshot = usePlayerStore((state) => state.applySnapshot);
  // 审计 P1-4：深度养成页签/入口按 GAMEPLAY_UNLOCK_RULES 门控（兵书·升阶·星盘 Lv.30、炼器阁 Lv.25），
  // 未达门槛不展示页签、禁点入口，且不挂载子树（不会向被闸门保护的路由发请求撞 403）。
  const wp8Gate = useGameplayFeatureGate('wp8-progression', playerLevel);
  const wp10Gate = useGameplayFeatureGate('wp10-equipment-tech', playerLevel);
  const [tab, setTab] = useState<string>(initialTab ?? 'star');

  useEffect(() => {
    if (initialTab) setTab(initialTab);
  }, [initialTab]);
  const [catalog, setCatalog] = useState<CatalogResponse | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [techCategory, setTechCategory] = useState('MILITARY');
  const [techView, setTechView] = useState<'canvas' | 'scrolls'>('canvas');
  const [selectedTechId, setSelectedTechId] = useState<string | null>(null);
  const [selectedConstellation, setSelectedConstellation] = useState('ALL');
  const [selectedSymbolKey, setSelectedSymbolKey] = useState<string>(FOUR_SYMBOLS[0]!.key);
  const [selectedStarId, setSelectedStarId] = useState<string | null>(null);
  const [catalogError, setCatalogError] = useState(false);

  const loadBaseData = () => {
    setCatalogError(false);
    void phase5Api.catalog().then(setCatalog).catch(() => setCatalogError(true));
  };

  useEffect(loadBaseData, []);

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

  const techSpirit = snapshot?.techSpirit;
  const starDefs = (catalog?.starSpirits ?? []) as unknown as SpiritDef[];
  const techDefs = (catalog?.techTree ?? []) as unknown as TechDef[];
  const constellations = Array.from(new Set(starDefs.map((def) => def.constellation)));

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
        message: `加成 ${formatTechBonusKind(response.bonusKind)} +${response.bonusValuePct}${formatTechBonusUnit(response.bonusKind)}`,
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

  const visibleTabs = wp8Gate.unlocked ? TABS : TABS.filter((item) => item.key !== 'progression');

  return (
    <div className="h-full w-full bg-[radial-gradient(ellipse_at_50%_8%,rgba(94,196,182,0.1),rgba(9,17,32,0.9)_50%,rgba(5,11,24,0.96))] backdrop-blur-md">
      <StageShell
        title="星灵 · 科技 · 灵兽"
        tabs={visibleTabs}
        activeTab={tab}
        onTabChange={(nextTab) => {
          if (nextTab === 'progression' && !wp8Gate.unlocked) return;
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

        {tab === 'fairy' ? (
          <div className="h-full min-h-0 px-1 pb-2" data-testid="growth-spirit-tab">
            <SpiritPanel />
          </div>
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
            <div className="flex h-full min-h-0 flex-col gap-1.5 px-3 pb-2.5">
              {(() => {
                const categories = Array.from(new Set(techDefs.map((def) => def.category)));
                const activeCategory =
                  techCategory === 'ALL' || categories.includes(techCategory)
                    ? techCategory
                    : (categories[0] ?? 'ALL');
                const filteredTechs =
                  activeCategory === 'ALL'
                    ? techDefs
                    : techDefs.filter((def) => def.category === activeCategory);
                return (
                  <>
                    <div className="flex shrink-0 flex-wrap items-center justify-between gap-1.5 py-0.5">
                      <div className="scrollbar-none flex min-w-0 items-center gap-1 overflow-x-auto">
                        {[...categories, 'ALL'].map((category) => (
                          <button
                            key={category}
                            type="button"
                            aria-pressed={activeCategory === category}
                            onClick={() => {
                              setTechCategory(category);
                              setSelectedTechId(null);
                            }}
                            className={`${FILTER_BUTTON} min-h-[36px] ${
                              activeCategory === category
                                ? 'bg-gold-300/20 text-gold-100'
                                : 'text-mist-300 hover:bg-white/[0.06]'
                            }`}
                          >
                            {category === 'ALL'
                              ? `全部 ${techDefs.length}`
                              : `${formatTechCategory(category)} ${techDefs.filter((d) => d.category === category).length}`}
                          </button>
                        ))}
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          data-testid="tech-view-canvas"
                          aria-pressed={techView === 'canvas'}
                          onClick={() => setTechView('canvas')}
                          className={`min-h-[36px] rounded-full border px-3 text-[11px] font-semibold ${
                            techView === 'canvas'
                              ? 'border-gold-300/40 bg-gold-300/20 text-gold-100'
                              : 'border-white/10 text-mist-300 hover:bg-white/[0.06]'
                          } ${FOCUS_RING}`}
                        >
                          科技星图
                        </button>
                        <button
                          type="button"
                          data-testid="tech-view-scrolls"
                          aria-pressed={techView === 'scrolls'}
                          onClick={() => setTechView('scrolls')}
                          className={`min-h-[36px] rounded-full border px-3 text-[11px] font-semibold ${
                            techView === 'scrolls'
                              ? 'border-gold-300/40 bg-gold-300/20 text-gold-100'
                              : 'border-white/10 text-mist-300 hover:bg-white/[0.06]'
                          } ${FOCUS_RING}`}
                        >
                          残卷研习
                        </button>
                        <button
                          type="button"
                          data-testid="open-wp10-equipment-panel"
                          disabled={!wp10Gate.unlocked}
                          onClick={() => useUiStore.getState().openModal({ type: 'wp10-equipment' })}
                          className="shrink-0 rounded-full border border-gold-300/40 bg-gold-300/15 px-3 py-1.5 text-[11px] font-semibold text-gold-100 hover:bg-gold-300/25 disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-gold-300/15"
                        >
                          {wp10Gate.unlocked
                            ? '炼器阁 · 深度科技树'
                            : `炼器阁 · 深度科技树（Lv.${wp10Gate.requiredLevel} 解锁）`}
                        </button>
                      </div>
                    </div>
                    {techView === 'scrolls' ? (
                      <TechScrollBoard />
                    ) : (
                      <TechTreeCanvas
                        techDefs={filteredTechs}
                        allTechDefs={techDefs}
                        techLevels={techSpirit?.techLevels ?? {}}
                        selectedTechId={selectedTechId}
                        onSelectTech={setSelectedTechId}
                        busy={busy}
                        onResearch={(def) => void research(def)}
                      />
                    )}
                  </>
                );
              })()}
            </div>
          )
        ) : null}

        {tab === 'progression' ? (
          <FeatureGate feature="wp8-progression" playerLevel={playerLevel}>
            <Wp8ProgressionPanel />
          </FeatureGate>
        ) : null}

        {tab === 'practice-exchange' ? <PracticeExchangeSection /> : null}
      </StageShell>
    </div>
  );
}
