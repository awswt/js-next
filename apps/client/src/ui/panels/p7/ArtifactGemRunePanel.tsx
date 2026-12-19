import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, Gem, Shield, Sparkles, Swords } from 'lucide-react';
import type { HeroState, Quality, StatKey } from '@js/shared';
import {
  doesHeroSatisfyGemSuit,
  gemSuitColorPoints,
  type P7ArtifactInstance,
  type P7CatalogResponse,
  type P7GemInstance,
  type P7GemSuit,
  type P7PlayerState,
  type P7RuneInstance,
} from '../../../../../../packages/shared/src/schemas/p7-artifact-gem.schema.js';
import { getHeroAvatarUrl, getHeroCatalogEntry, getFactionTheme } from '../../../assets/hero-visuals';
import { formatNumber } from '../../../lib/format';
import { p7ArtifactGemApi } from '../../../net/p7-artifact-gem-api';
import { usePlayerStore } from '../../../stores/player-store';
import { useUiStore } from '../../../stores/ui-store';
import { FOCUS_RING } from '../../lib/styles';

type P7TabKey = 'artifact' | 'gem' | 'rune';
type ArtifactViewMode = 'owned' | 'forge';
type GemViewMode = 'socket' | 'synth' | 'suit';
type RuneViewMode = 'equip' | 'synth' | 'craft';

const TABS: ReadonlyArray<{ key: P7TabKey; label: string }> = [
  { key: 'artifact', label: '神器' },
  { key: 'gem', label: '宝石' },
  { key: 'rune', label: '符文' },
];

const QUALITY_FILTER: ReadonlyArray<{ key: 'ALL' | Quality; label: string }> = [
  { key: 'ALL', label: '全部' },
  { key: 'BLUE', label: '蓝' },
  { key: 'PURPLE', label: '紫' },
  { key: 'GOLD', label: '金' },
  { key: 'RED', label: '红' },
];

const QUALITY_ACCENT: Record<Quality, { label: string; text: string; dot: string }> = {
  BLUE: { label: '蓝', text: 'text-[#8fd3ff]', dot: 'bg-[#7ac2f5]' },
  PURPLE: { label: '紫', text: 'text-[#cbb6ff]', dot: 'bg-[#9c82f2]' },
  GOLD: { label: '金', text: 'text-[#e8c982]', dot: 'bg-[#e8c982]' },
  RED: { label: '红', text: 'text-[#f08b7a]', dot: 'bg-[#e05a47]' },
  GOD: { label: '神', text: 'text-[#fcf0cf]', dot: 'bg-[#f5d98e]' },
};

const GEM_COLOR_STYLE: Record<number, { label: string; dot: string; text: string }> = {
  0: { label: '蓝', dot: 'bg-[#7ac2f5]', text: 'text-[#8fd3ff]' },
  1: { label: '黄', dot: 'bg-[#e8c982]', text: 'text-[#e8c982]' },
  2: { label: '红', dot: 'bg-[#e05a47]', text: 'text-[#f08b7a]' },
  3: { label: '彩', dot: 'bg-[#5ec4b6]', text: 'text-[#93ebd5]' },
};

const STAT_NAMES: Record<StatKey, string> = {
  HP: '生命',
  ATK: '攻击',
  DEF: '防御',
  SPEED: '速度',
  CRIT_RATE: '暴击率',
  CRIT_DAMAGE: '暴伤',
  DODGE_RATE: '闪避率',
  BLOCK_RATE: '格挡率',
};

const PAGE_SIZE = 6;
const EMPTY_HEROES: readonly HeroState[] = [];
const EMPTY_FORMATION: readonly { slot: number; heroId: string }[] = [];

/**
 * 武将排序硬规范：上阵武将优先置顶（主角 → 阵位升序 → 未上阵）。
 */
export function sortP7Heroes(
  heroes: readonly HeroState[],
  formation: readonly { slot: number; heroId: string }[],
): HeroState[] {
  const deployedIds = new Set(formation.map((f) => f.heroId));
  const slotMap = new Map(formation.map((f) => [f.heroId, f.slot]));
  return [...heroes].sort((a, b) => {
    const aDep = deployedIds.has(a.id);
    const bDep = deployedIds.has(b.id);
    if (aDep !== bDep) return Number(bDep) - Number(aDep);
    if (aDep && bDep) {
      if (a.isMainHero !== b.isMainHero) return Number(b.isMainHero) - Number(a.isMainHero);
      return (slotMap.get(a.id) ?? 99) - (slotMap.get(b.id) ?? 99);
    }
    return Number(b.isMainHero) - Number(a.isMainHero) || b.star - a.star || b.level - a.level;
  });
}

function formatStatVal(stat: StatKey, val: number): string {
  if (stat === 'CRIT_RATE' || stat === 'CRIT_DAMAGE' || stat === 'DODGE_RATE' || stat === 'BLOCK_RATE') {
    return `+${(val * 100).toFixed(1)}%`;
  }
  return `+${formatNumber(val)}`;
}

function HeroChipAvatar({ hero }: { hero: HeroState }) {
  const [failed, setFailed] = useState(false);
  const url = failed ? null : getHeroAvatarUrl(hero.templateId);
  const cat = getHeroCatalogEntry(hero.templateId);
  const theme = getFactionTheme(cat.faction);
  if (!url) {
    return (
      <span
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[13px] font-bold"
        style={{ background: `${theme.accentHex}29`, color: theme.badgeText }}
      >
        {hero.name.slice(0, 1)}
      </span>
    );
  }
  return (
    <img
      src={url}
      alt={hero.name}
      draggable={false}
      onError={() => setFailed(true)}
      className="h-7 w-7 shrink-0 rounded-full object-cover object-top"
    />
  );
}

export interface ArtifactGemRunePanelProps {
  onClose?: () => void;
}

export function ArtifactGemRunePanel({ onClose }: ArtifactGemRunePanelProps) {
  const closeHandler = onClose ?? useUiStore.getState().closeModal;
  const snapshot = usePlayerStore((s) => s.snapshot);
  const applySnapshot = usePlayerStore((s) => s.applySnapshot);

  const rawHeroes = snapshot?.heroes ?? EMPTY_HEROES;
  const formation = snapshot?.formation ?? EMPTY_FORMATION;
  const deployedIds = useMemo(() => new Set(formation.map((f) => f.heroId)), [formation]);
  const heroes = useMemo(() => sortP7Heroes(rawHeroes, formation), [rawHeroes, formation]);

  const [tab, setTab] = useState<P7TabKey>('artifact');
  const [selectedHeroId, setSelectedHeroId] = useState<string | null>(null);
  const [catalog, setCatalog] = useState<P7CatalogResponse | null>(null);
  const [p7State, setP7State] = useState<P7PlayerState | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  // 神器子状态
  const [artMode, setArtMode] = useState<ArtifactViewMode>('owned');
  const [artQuality, setArtQuality] = useState<'ALL' | Quality>('ALL');
  const [artPage, setArtPage] = useState(0);

  // 宝石子状态
  const [gemMode, setGemMode] = useState<GemViewMode>('socket');
  const [selectedSocket, setSelectedSocket] = useState(0);
  const [gemColorFilter, setGemColorFilter] = useState<'ALL' | number>('ALL');
  const [gemPage, setGemPage] = useState(0);
  const [synthMode, setSynthMode] = useState<'UPGRADE' | 'PROMOTE'>('UPGRADE');
  const [synthPrimaryGemId, setSynthPrimaryGemId] = useState<string | null>(null);
  const [synthMatGemIds, setSynthMatGemIds] = useState<string[]>([]);

  // 符文子状态
  const [runeMode, setRuneMode] = useState<RuneViewMode>('equip');
  const [selectedRuneSlot, setSelectedRuneSlot] = useState(0);
  const [runeTypeFilter, setRuneTypeFilter] = useState<number | 'ALL'>('ALL');
  const [runePage, setRunePage] = useState(0);
  const [synthPrimaryRuneId, setSynthPrimaryRuneId] = useState<string | null>(null);
  const [synthMatRuneId, setSynthMatRuneId] = useState<string | null>(null);

  useEffect(() => {
    void p7ArtifactGemApi.catalog().then(setCatalog).catch(() => undefined);
    void p7ArtifactGemApi.state().then((res) => setP7State(res.state)).catch(() => undefined);
  }, []);

  const activeHero = heroes.find((h) => h.id === selectedHeroId) ?? heroes[0] ?? null;

  const artTmplById = useMemo(
    () => new Map((catalog?.artifacts.templates ?? []).map((t) => [t.id, t])),
    [catalog],
  );
  const gemTmplById = useMemo(
    () => new Map((catalog?.gems.templates ?? []).map((t) => [t.id, t])),
    [catalog],
  );
  const runeTmplById = useMemo(
    () => new Map((catalog?.runes.templates ?? []).map((t) => [t.id, t])),
    [catalog],
  );

  const heroBonus = useMemo(
    () => p7State?.heroBonuses.find((b) => b.heroId === activeHero?.id)?.summary ?? null,
    [p7State, activeHero],
  );

  const heroArtifact: P7ArtifactInstance | null = useMemo(
    () => p7State?.artifacts.find((a) => a.equippedHeroId === activeHero?.id) ?? null,
    [p7State, activeHero],
  );

  const heroGemsBySocket = useMemo(() => {
    const map = new Map<number, P7GemInstance>();
    for (const g of p7State?.gems ?? []) {
      if (g.equippedHeroId === activeHero?.id && g.socketIndex !== null) {
        map.set(g.socketIndex, g);
      }
    }
    return map;
  }, [p7State, activeHero]);

  const heroRunesBySlot = useMemo(() => {
    const map = new Map<number, P7RuneInstance>();
    for (const r of p7State?.runes ?? []) {
      if (r.equippedHeroId === activeHero?.id && r.slotIndex !== null) {
        map.set(r.slotIndex, r);
      }
    }
    return map;
  }, [p7State, activeHero]);

  const heroGemColorCounts = useMemo(() => {
    const counts = { 0: 0, 1: 0, 2: 0, 3: 0 };
    for (const g of heroGemsBySocket.values()) {
      const tmpl = gemTmplById.get(g.templateId);
      if (tmpl && tmpl.colorId >= 0 && tmpl.colorId <= 3) {
        counts[tmpl.colorId as 0 | 1 | 2 | 3] += gemSuitColorPoints(g.level);
      }
    }
    return counts;
  }, [heroGemsBySocket, gemTmplById]);

  const runAction = async (key: string, fn: () => Promise<{ state: P7PlayerState; playerState: NonNullable<typeof snapshot>; message: string }>) => {
    if (busy) return;
    setBusy(key);
    try {
      const res = await fn();
      setP7State(res.state);
      applySnapshot(res.playerState);
      useUiStore.getState().pushToast({ tone: 'success', title: res.message });
    } catch {
      // http 层已统一提示
    } finally {
      setBusy(null);
    }
  };

  /* ------------------------------ 神器分页数据 ------------------------------ */
  const filteredArtifacts = useMemo(() => {
    if (artMode === 'owned') {
      const list = p7State?.artifacts ?? [];
      return list.filter((a) => {
        if (artQuality === 'ALL') return true;
        return artTmplById.get(a.templateId)?.quality === artQuality;
      });
    }
    const templates = catalog?.artifacts.templates ?? [];
    return templates.filter((t) => artQuality === 'ALL' || t.quality === artQuality);
  }, [artMode, artQuality, p7State, catalog, artTmplById]);

  const artTotalPages = Math.max(1, Math.ceil(filteredArtifacts.length / PAGE_SIZE));
  const artSlice = filteredArtifacts.slice(artPage * PAGE_SIZE, (artPage + 1) * PAGE_SIZE);

  /* ------------------------------ 宝石分页数据 ------------------------------ */
  const unequippedGems = useMemo(
    () => (p7State?.gems ?? []).filter((g) => g.equippedHeroId === null),
    [p7State],
  );

  const filteredGems = useMemo(() => {
    if (gemMode === 'socket') {
      return (p7State?.gems ?? []).filter((g) => {
        if (gemColorFilter === 'ALL') return true;
        return gemTmplById.get(g.templateId)?.colorId === gemColorFilter;
      });
    }
    if (gemMode === 'synth') {
      return unequippedGems.filter((g) => {
        if (gemColorFilter === 'ALL') return true;
        return gemTmplById.get(g.templateId)?.colorId === gemColorFilter;
      });
    }
    return [];
  }, [gemMode, gemColorFilter, p7State, unequippedGems, gemTmplById]);

  const sortedSuits: Array<{ suit: P7GemSuit; satisfied: boolean }> = useMemo(() => {
    const socketedList = Array.from(heroGemsBySocket.values())
      .map((g) => ({ template: gemTmplById.get(g.templateId), level: g.level }))
      .filter((x): x is { template: NonNullable<typeof x.template>; level: number } => Boolean(x.template));
    const list = (catalog?.gems.suits ?? []).map((suit) => ({
      suit,
      satisfied: doesHeroSatisfyGemSuit(socketedList, suit),
    }));
    return list.sort((a, b) => Number(b.satisfied) - Number(a.satisfied) || a.suit.rank - b.suit.rank);
  }, [catalog, heroGemsBySocket, gemTmplById]);

  const gemItemsForPage = gemMode === 'suit' ? sortedSuits : filteredGems;
  const gemTotalPages = Math.max(1, Math.ceil(gemItemsForPage.length / PAGE_SIZE));
  const gemSlice = gemItemsForPage.slice(gemPage * PAGE_SIZE, (gemPage + 1) * PAGE_SIZE);

  /* ------------------------------ 符文分页数据 ------------------------------ */
  const filteredRunes = useMemo(() => {
    const list =
      runeMode === 'synth'
        ? (p7State?.runes ?? []).filter((r) => r.equippedHeroId === null && r.rank < 10)
        : (p7State?.runes ?? []);
    return list.filter((r) => runeTypeFilter === 'ALL' || r.runeType === runeTypeFilter);
  }, [runeMode, runeTypeFilter, p7State]);

  const runeItemsForPage =
    runeMode === 'craft' ? (catalog?.runes.types ?? []) : filteredRunes;
  const runeTotalPages = Math.max(1, Math.ceil(runeItemsForPage.length / PAGE_SIZE));
  const runeSlice = runeItemsForPage.slice(runePage * PAGE_SIZE, (runePage + 1) * PAGE_SIZE);

  const activeArtifactTmpl = heroArtifact ? artTmplById.get(heroArtifact.templateId) ?? null : null;
  const activeArtifactTier =
    heroArtifact && activeArtifactTmpl
      ? heroArtifact.forgeTier >= 1 && activeArtifactTmpl.forgedTier
        ? activeArtifactTmpl.forgedTier
        : activeArtifactTmpl.baseTier
      : null;

  const canAscendActiveArtifact = Boolean(
    heroArtifact &&
      activeArtifactTmpl &&
      activeArtifactTmpl.canForge &&
      heroArtifact.forgeTier === 0 &&
      heroArtifact.level >= activeArtifactTmpl.forgeRequiredLevel,
  );

  const selectedSocketGem = heroGemsBySocket.get(selectedSocket) ?? null;
  const selectedRuneInSlot = heroRunesBySlot.get(selectedRuneSlot) ?? null;

  const primaryGemObj = unequippedGems.find((g) => g.id === synthPrimaryGemId) ?? null;
  const needMatCount = synthMode === 'UPGRADE' ? 1 : 2;
  const canExecuteGemSynth = Boolean(primaryGemObj && synthMatGemIds.length === needMatCount);

  const primaryRuneObj = (p7State?.runes ?? []).find((r) => r.id === synthPrimaryRuneId) ?? null;
  const canExecuteRuneSynth = Boolean(primaryRuneObj && synthMatRuneId);

  return (
    <div
      data-testid="p7-artifact-gem-rune-panel"
      className="fixed inset-0 z-40 flex flex-col overflow-hidden bg-[radial-gradient(ellipse_85%_52%_at_50%_0%,rgba(232,201,130,0.14),transparent_65%),linear-gradient(160deg,rgba(20,29,44,0.72)_0%,rgba(25,36,54,0.82)_100%)] text-[#f8f5ec] backdrop-blur-xl select-none hud-safe"
    >
      {/* 顶部栏：返回 · 标题 · 三页签下划线 · 资源余额 */}
      <header className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-[#ecd9ad]/25 px-3">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => closeHandler()}
            aria-label="返回主城"
            className={`inline-flex h-7 items-center gap-1 rounded-md border border-[#ecd9ad]/35 bg-white/[0.06] px-2 text-[13px] font-medium text-[#f8f5ec] transition-[border-color,opacity] duration-150 hover:border-[#e8c982]/70 ${FOCUS_RING}`}
          >
            <ArrowLeft size={14} className="text-[#e8c982]" aria-hidden="true" />
            <span className="hidden sm:inline">返回</span>
          </button>
          <h2 className="gold-text font-display text-[15px] font-semibold tracking-wide">
            神兵宝鉴
          </h2>
        </div>

        {/* 纯文字亮金下划线页签 */}
        <nav className="flex h-full items-stretch gap-5" aria-label="神兵宝鉴分类">
          {TABS.map((item) => {
            const active = tab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                className={`relative flex items-center border-b-2 px-1 text-[13px] font-semibold transition-[border-color,opacity] duration-150 ${
                  active
                    ? 'border-[#e8c982] text-[#fcf0cf]'
                    : 'border-transparent text-[#d5dceb]/70 hover:text-[#f8f5ec]'
                } ${FOCUS_RING}`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* 资源读数（tabular-nums） */}
        <div className="tabular flex items-center gap-3 text-[13px]">
          <span className="text-[#e8c982]">
            铜 {formatNumber(snapshot?.player.copper ?? 0)}
          </span>
          <span className="text-[#5ec4b6]">
            灵 {formatNumber(snapshot?.player.spirit ?? 0)}
          </span>
        </div>
      </header>

      {/* 武将选择器：上阵优先置顶（主角 → 阵位升序 → 未上阵），显示绿框 / 阵标识 */}
      <div
        data-testid="p7-hero-selector"
        className="flex h-11 shrink-0 items-center gap-1.5 overflow-x-auto overflow-y-hidden border-b border-[#ecd9ad]/18 bg-white/[0.03] px-3"
      >
        {heroes.map((hero) => {
          const isDeployed = deployedIds.has(hero.id);
          const isSelected = activeHero?.id === hero.id;
          return (
            <button
              key={hero.id}
              type="button"
              data-hero-id={hero.id}
              data-deployed={isDeployed ? 'true' : 'false'}
              onClick={() => {
                setSelectedHeroId(hero.id);
                setGemPage(0);
              }}
              className={`relative flex h-9 shrink-0 items-center gap-1.5 rounded-lg border px-2 text-[13px] transition-[border-color,transform] duration-150 active:scale-[0.98] ${
                isDeployed
                  ? isSelected
                    ? 'border-[#5ec4b6] bg-[#5ec4b6]/15 ring-1 ring-[#e8c982]'
                    : 'border-[#5ec4b6]/80 bg-[#5ec4b6]/10 hover:border-[#5ec4b6]'
                  : isSelected
                    ? 'border-[#e8c982] bg-[#e8c982]/14'
                    : 'border-[#ecd9ad]/20 bg-white/[0.03] hover:border-[#ecd9ad]/45'
              } ${FOCUS_RING}`}
            >
              <HeroChipAvatar hero={hero} />
              <span className="max-w-[72px] truncate font-medium text-[#f8f5ec]">{hero.name}</span>
              {isDeployed ? (
                <span className="rounded bg-[#5ec4b6] px-1 text-[11px] font-bold leading-tight text-[#0d1c24]">
                  阵
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {/* 主工作区：横屏紧凑双栏，零纵向滚动条 */}
      <main className="grid min-h-0 flex-1 grid-cols-[minmax(225px,38%)_minmax(0,1fr)] gap-3 overflow-hidden px-3 py-2">
        {/* 左栏：当前选中武将装备状态与聚合战力 */}
        <section className="flex min-h-0 flex-col justify-between overflow-hidden rounded-xl border border-[#ecd9ad]/28 bg-[rgba(22,33,54,0.46)] px-3 py-2.5">
          {/* 武将增益总览行 */}
          <div className="flex items-center justify-between gap-2 border-b border-[#ecd9ad]/18 pb-1.5">
            <div className="min-w-0">
              <div className="truncate font-display text-[14px] font-semibold text-[#fcf0cf]">
                {activeHero ? activeHero.name : '暂无武将'}
              </div>
              <div className="tabular text-[13px] text-[#5ec4b6]">
                加成战力 +{formatNumber(heroBonus?.powerDelta ?? 0)}
              </div>
            </div>
            {heroBonus && heroBonus.flatBonuses.length > 0 ? (
              <div className="tabular flex flex-wrap justify-end gap-x-2 text-[13px] text-[#d5dceb]">
                {heroBonus.flatBonuses.slice(0, 2).map((b) => (
                  <span key={b.stat}>
                    {STAT_NAMES[b.stat]} {formatStatVal(b.stat, b.value)}
                  </span>
                ))}
              </div>
            ) : null}
          </div>

          {/* 左侧专属内容区 */}
          {tab === 'artifact' ? (
            <div className="flex min-h-0 flex-1 flex-col justify-between py-2">
              {heroArtifact && activeArtifactTmpl && activeArtifactTier ? (
                <>
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className={`font-display text-[15px] font-semibold ${QUALITY_ACCENT[activeArtifactTier.quality].text}`}>
                        {activeArtifactTier.name}
                      </span>
                      <span className="tabular text-[13px] font-semibold text-[#e8c982]">
                        Lv.{heroArtifact.level}/{activeArtifactTier.maxLevel}
                      </span>
                    </div>
                    <p className="line-clamp-2 text-[13px] text-[#d5dceb]/80">
                      {activeArtifactTier.description}
                    </p>
                    <div className="border-t border-[#ecd9ad]/15 pt-1.5">
                      <div className="tabular flex flex-wrap gap-x-3 gap-y-0.5 text-[13px] text-[#f8f5ec]">
                        {(heroBonus?.flatBonuses ?? []).slice(0, 4).map((b) => (
                          <span key={b.stat}>
                            {STAT_NAMES[b.stat]} {formatStatVal(b.stat, b.value)}
                          </span>
                        ))}
                        {heroBonus && heroBonus.percentageBonuses.dmgBonus > 0 ? (
                          <span className="text-[#e8c982]">
                            增伤 +{(heroBonus.percentageBonuses.dmgBonus * 100).toFixed(1)}%
                          </span>
                        ) : null}
                        {heroBonus && heroBonus.percentageBonuses.dmgReduction > 0 ? (
                          <span className="text-[#5ec4b6]">
                            免伤 +{(heroBonus.percentageBonuses.dmgReduction * 100).toFixed(1)}%
                          </span>
                        ) : null}
                      </div>
                      {heroBonus && heroBonus.specialTags.length > 0 ? (
                        <div className="mt-1 truncate text-[13px] text-[#e8c982]">
                          秘纹：{heroBonus.specialTags.slice(0, 2).join(' · ')}
                        </div>
                      ) : null}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 border-t border-[#ecd9ad]/15 pt-2">
                    <button
                      type="button"
                      disabled={busy !== null || heroArtifact.level >= activeArtifactTier.maxLevel}
                      onClick={() =>
                        void runAction('art-up', () =>
                          p7ArtifactGemApi.upgradeArtifact(heroArtifact.id, 'LEVEL'),
                        )
                      }
                      className={`gold-cta h-8 flex-1 rounded-lg px-3 text-[13px] font-bold transition-[transform,opacity] duration-150 active:scale-[0.98] disabled:opacity-45 ${FOCUS_RING}`}
                    >
                      {heroArtifact.level >= activeArtifactTier.maxLevel ? '已满级' : '强化升阶'}
                    </button>
                    {canAscendActiveArtifact ? (
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={() =>
                          void runAction('art-asc', () =>
                            p7ArtifactGemApi.upgradeArtifact(heroArtifact.id, 'ASCEND'),
                          )
                        }
                        className={`h-8 rounded-lg border border-[#5ec4b6]/65 bg-[#5ec4b6]/15 px-2.5 text-[13px] font-semibold text-[#93ebd5] transition-[border-color,opacity] duration-150 ${FOCUS_RING}`}
                      >
                        重铸·极
                      </button>
                    ) : null}
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() =>
                        activeHero &&
                        void runAction('art-un', () =>
                          p7ArtifactGemApi.equipArtifact(activeHero.id, null),
                        )
                      }
                      className={`h-8 rounded-lg border border-[#e05a47]/45 px-2.5 text-[13px] text-[#f08b7a] transition-[border-color,opacity] duration-150 hover:border-[#e05a47] ${FOCUS_RING}`}
                    >
                      卸下
                    </button>
                  </div>
                </>
              ) : (
                <div className="flex flex-1 flex-col items-center justify-center gap-1 text-center text-[13px] text-[#d5dceb]/75">
                  <Sparkles size={20} className="text-[#e8c982]/75" aria-hidden="true" />
                  <span>当前武将尚未佩戴神器</span>
                  <span className="text-[#e8c982]">请在右侧铸造或选择已有神器佩戴</span>
                </div>
              )}
            </div>
          ) : null}

          {tab === 'gem' ? (
            <div className="flex min-h-0 flex-1 flex-col justify-between py-1.5">
              {/* 4x2 宝石孔位 */}
              <div className="grid grid-cols-4 gap-1.5">
                {(catalog?.gems.sockets ?? Array.from({ length: 8 }, (_, i) => ({ socket: i, name: `孔${i + 1}` }))).map(
                  (sk) => {
                    const g = heroGemsBySocket.get(sk.socket);
                    const tmpl = g ? gemTmplById.get(g.templateId) : null;
                    const colorMeta = tmpl ? GEM_COLOR_STYLE[tmpl.colorId] : null;
                    const isSel = selectedSocket === sk.socket;
                    return (
                      <button
                        key={sk.socket}
                        type="button"
                        onClick={() => setSelectedSocket(sk.socket)}
                        className={`flex h-11 flex-col items-center justify-center rounded-lg border px-1 transition-[border-color] duration-150 ${
                          isSel
                            ? 'border-[#e8c982] bg-[#e8c982]/14'
                            : g
                              ? 'border-[#5ec4b6]/50 bg-white/[0.05]'
                              : 'border-[#ecd9ad]/20 bg-white/[0.02]'
                        } ${FOCUS_RING}`}
                      >
                        <span className="text-[11px] text-[#d5dceb]/80">{sk.name}</span>
                        {g && tmpl ? (
                          <span className={`tabular flex items-center gap-1 text-[13px] font-semibold ${colorMeta?.text ?? 'text-[#f8f5ec]'}`}>
                            <span className={`h-1.5 w-1.5 rounded-full ${colorMeta?.dot ?? 'bg-white'}`} />
                            Lv.{g.level}
                          </span>
                        ) : (
                          <span className="text-[11px] text-[#96a4bd]">空槽</span>
                        )}
                      </button>
                    );
                  },
                )}
              </div>

              {/* 颜色点数统计与套装共鸣状态 */}
              <div className="border-t border-[#ecd9ad]/18 pt-1.5 text-[13px]">
                <div className="tabular flex items-center justify-between text-[#d5dceb]">
                  <span>
                    蓝{heroGemColorCounts[0]} · 黄{heroGemColorCounts[1]} · 红{heroGemColorCounts[2]}
                    {heroGemColorCounts[3] > 0 ? ` · 彩${heroGemColorCounts[3]}` : ''}
                  </span>
                  {selectedSocketGem && activeHero ? (
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() =>
                        void runAction('gem-un', () =>
                          p7ArtifactGemApi.socketGem(activeHero.id, selectedSocket, null),
                        )
                      }
                      className="text-[13px] text-[#f08b7a] underline"
                    >
                      卸下选中孔位
                    </button>
                  ) : null}
                </div>
                <div className="mt-1 flex items-center justify-between gap-2">
                  <span className="truncate text-[#5ec4b6]">
                    {heroBonus?.activeGemSuit?.satisfied
                      ? `套装：${heroBonus.activeGemSuit.name}`
                      : '未激活宝石套装'}
                  </span>
                  {heroBonus?.activeGemSuit && activeHero ? (
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() =>
                        void runAction('suit-off', () =>
                          p7ArtifactGemApi.activateGemSuit(activeHero.id, null),
                        )
                      }
                      className="shrink-0 text-[13px] text-[#f08b7a]"
                    >
                      取消
                    </button>
                  ) : null}
                </div>
              </div>
            </div>
          ) : null}

          {tab === 'rune' ? (
            <div className="flex min-h-0 flex-1 flex-col justify-between py-1.5">
              {/* 4x2 符文装配位 */}
              <div className="grid grid-cols-4 gap-1.5">
                {Array.from({ length: 8 }, (_, slot) => {
                  const r = heroRunesBySlot.get(slot);
                  const tmpl = r ? runeTmplById.get(r.templateId) : null;
                  const isSel = selectedRuneSlot === slot;
                  return (
                    <button
                      key={slot}
                      type="button"
                      onClick={() => setSelectedRuneSlot(slot)}
                      className={`flex h-11 flex-col items-center justify-center rounded-lg border px-1 transition-[border-color] duration-150 ${
                        isSel
                          ? 'border-[#e8c982] bg-[#e8c982]/14'
                          : r
                            ? 'border-[#5ec4b6]/50 bg-white/[0.05]'
                            : 'border-[#ecd9ad]/20 bg-white/[0.02]'
                      } ${FOCUS_RING}`}
                    >
                      <span className="text-[11px] text-[#d5dceb]/80">符位{slot + 1}</span>
                      {r && tmpl ? (
                        <span className={`tabular text-[13px] font-semibold ${QUALITY_ACCENT[tmpl.quality].text}`}>
                          {r.rank}阶
                        </span>
                      ) : (
                        <span className="text-[11px] text-[#96a4bd]">空槽</span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="border-t border-[#ecd9ad]/18 pt-1.5 text-[13px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-[#5ec4b6]">
                    {heroBonus?.activeRuneSet
                      ? `共鸣：${heroBonus.activeRuneSet.requiredCount}枚${heroBonus.activeRuneSet.minRank}阶 (伤/免+${(heroBonus.activeRuneSet.dmgBonus * 100).toFixed(0)}%)`
                      : '符文共鸣：需 ≥3 枚 5 阶激活'}
                  </span>
                  {selectedRuneInSlot && activeHero ? (
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() =>
                        void runAction('rune-un', () =>
                          p7ArtifactGemApi.equipRune(activeHero.id, selectedRuneSlot, null),
                        )
                      }
                      className="shrink-0 text-[13px] text-[#f08b7a] underline"
                    >
                      卸下
                    </button>
                  ) : null}
                </div>
                <div className="tabular mt-0.5 text-[#d5dceb]/80">
                  已装配 {heroRunesBySlot.size}/8 · 增伤 +
                  {((heroBonus?.percentageBonuses.dmgBonus ?? 0) * 100).toFixed(1)}% · 免伤 +
                  {((heroBonus?.percentageBonuses.dmgReduction ?? 0) * 100).toFixed(1)}%
                </div>
              </div>
            </div>
          ) : null}
        </section>

        {/* 右栏：操作列表 / 合成 / 套装 / 铸造（分页零滚动条） */}
        <section className="flex min-h-0 flex-col justify-between overflow-hidden rounded-xl border border-[#ecd9ad]/28 bg-[rgba(22,33,54,0.46)] px-3 py-2">
          {/* 子模式与筛选条 */}
          <div className="flex h-8 shrink-0 items-center justify-between gap-2 border-b border-[#ecd9ad]/18 pb-1">
            {tab === 'artifact' ? (
              <>
                <div className="flex items-center gap-3">
                  {(
                    [
                      ['owned', `已有(${p7State?.artifacts.length ?? 0})`],
                      ['forge', `铸造(${catalog?.artifacts.templates.length ?? 0})`],
                    ] as const
                  ).map(([k, label]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => {
                        setArtMode(k);
                        setArtPage(0);
                      }}
                      className={`border-b-2 pb-0.5 text-[13px] font-semibold transition-[border-color] duration-150 ${
                        artMode === k ? 'border-[#e8c982] text-[#fcf0cf]' : 'border-transparent text-[#d5dceb]/70'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-1">
                  {QUALITY_FILTER.map((qf) => (
                    <button
                      key={qf.key}
                      type="button"
                      onClick={() => {
                        setArtQuality(qf.key);
                        setArtPage(0);
                      }}
                      className={`rounded px-1.5 py-0.5 text-[12px] ${
                        artQuality === qf.key ? 'bg-[#e8c982]/22 text-[#fcf0cf]' : 'text-[#d5dceb]/70'
                      }`}
                    >
                      {qf.label}
                    </button>
                  ))}
                </div>
              </>
            ) : null}

            {tab === 'gem' ? (
              <>
                <div className="flex items-center gap-3">
                  {(
                    [
                      ['socket', '镶嵌'],
                      ['synth', '合成'],
                      ['suit', `套装(${catalog?.gems.suits.length ?? 0})`],
                    ] as const
                  ).map(([k, label]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => {
                        setGemMode(k);
                        setGemPage(0);
                      }}
                      className={`border-b-2 pb-0.5 text-[13px] font-semibold transition-[border-color] duration-150 ${
                        gemMode === k ? 'border-[#e8c982] text-[#fcf0cf]' : 'border-transparent text-[#d5dceb]/70'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {gemMode !== 'suit' ? (
                  <div className="flex items-center gap-1">
                    {(['ALL', 0, 1, 2, 3] as const).map((cid) => (
                      <button
                        key={String(cid)}
                        type="button"
                        onClick={() => {
                          setGemColorFilter(cid);
                          setGemPage(0);
                        }}
                        className={`rounded px-1.5 py-0.5 text-[12px] ${
                          gemColorFilter === cid ? 'bg-[#e8c982]/22 text-[#fcf0cf]' : 'text-[#d5dceb]/70'
                        }`}
                      >
                        {cid === 'ALL' ? '全部' : GEM_COLOR_STYLE[cid]?.label}
                      </button>
                    ))}
                  </div>
                ) : (
                  <span className="text-[12px] text-[#5ec4b6]">已达标套装优先置顶</span>
                )}
              </>
            ) : null}

            {tab === 'rune' ? (
              <>
                <div className="flex items-center gap-3">
                  {(
                    [
                      ['equip', '装配'],
                      ['synth', '合成'],
                      ['craft', '铭刻'],
                    ] as const
                  ).map(([k, label]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => {
                        setRuneMode(k);
                        setRunePage(0);
                      }}
                      className={`border-b-2 pb-0.5 text-[13px] font-semibold transition-[border-color] duration-150 ${
                        runeMode === k ? 'border-[#e8c982] text-[#fcf0cf]' : 'border-transparent text-[#d5dceb]/70'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {runeMode !== 'craft' ? (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setRuneTypeFilter('ALL');
                        setRunePage(0);
                      }}
                      className={`rounded px-1.5 py-0.5 text-[12px] ${
                        runeTypeFilter === 'ALL' ? 'bg-[#e8c982]/22 text-[#fcf0cf]' : 'text-[#d5dceb]/70'
                      }`}
                    >
                      全部
                    </button>
                    {(catalog?.runes.types ?? []).slice(0, 4).map((rt) => (
                      <button
                        key={rt.runeType}
                        type="button"
                        onClick={() => {
                          setRuneTypeFilter(rt.runeType);
                          setRunePage(0);
                        }}
                        className={`hidden rounded px-1.5 py-0.5 text-[12px] sm:inline-block ${
                          runeTypeFilter === rt.runeType ? 'bg-[#e8c982]/22 text-[#fcf0cf]' : 'text-[#d5dceb]/70'
                        }`}
                      >
                        {rt.name.slice(0, 2)}
                      </button>
                    ))}
                  </div>
                ) : (
                  <span className="text-[12px] text-[#e8c982]">点击铭刻 1 阶符石</span>
                )}
              </>
            ) : null}
          </div>

          {/* 3x2 紧凑网格内容区 */}
          <div className="grid min-h-0 flex-1 grid-cols-2 grid-rows-3 gap-2 py-2 sm:grid-cols-3 sm:grid-rows-2">
            {tab === 'artifact' &&
              artSlice.map((entry) => {
                if (artMode === 'owned') {
                  const inst = entry as P7ArtifactInstance;
                  const tmpl = artTmplById.get(inst.templateId);
                  if (!tmpl) return null;
                  const tier = inst.forgeTier >= 1 && tmpl.forgedTier ? tmpl.forgedTier : tmpl.baseTier;
                  const isEquippedHere = inst.equippedHeroId === activeHero?.id;
                  return (
                    <div
                      key={inst.id}
                      className={`flex flex-col justify-between rounded-lg bg-white/[0.04] p-2 ${
                        isEquippedHere ? 'ring-1 ring-[#5ec4b6]' : ''
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center justify-between gap-1">
                          <span className={`truncate text-[13px] font-semibold ${QUALITY_ACCENT[tier.quality].text}`}>
                            {tier.name}
                          </span>
                          <span className="tabular shrink-0 text-[12px] text-[#e8c982]">Lv.{inst.level}</span>
                        </div>
                        <div className="truncate text-[12px] text-[#d5dceb]/75">
                          {inst.equippedHeroId
                            ? heroes.find((h) => h.id === inst.equippedHeroId)?.name ?? '已佩戴'
                            : '闲置'}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={busy !== null || !activeHero || isEquippedHere}
                        onClick={() =>
                          activeHero &&
                          void runAction(`eq-art:${inst.id}`, () =>
                            p7ArtifactGemApi.equipArtifact(activeHero.id, inst.id),
                          )
                        }
                        className={`h-7 rounded border border-[#ecd9ad]/35 text-[12px] font-semibold transition-[border-color,opacity] duration-150 ${
                          isEquippedHere
                            ? 'border-[#5ec4b6]/60 text-[#5ec4b6]'
                            : 'text-[#fcf0cf] hover:border-[#e8c982]'
                        } disabled:opacity-50`}
                      >
                        {isEquippedHere ? '佩戴中' : '佩戴'}
                      </button>
                    </div>
                  );
                }

                const tmpl = entry as P7CatalogResponse['artifacts']['templates'][number];
                return (
                  <div key={tmpl.id} className="flex flex-col justify-between rounded-lg bg-white/[0.04] p-2">
                    <div className="min-w-0">
                      <div className={`truncate text-[13px] font-semibold ${QUALITY_ACCENT[tmpl.quality].text}`}>
                        {tmpl.name}
                      </div>
                      <div className="tabular truncate text-[12px] text-[#d5dceb]/80">
                        铜 {formatNumber(tmpl.unlockCost.copper)} · 灵 {formatNumber(tmpl.unlockCost.spirit)}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() =>
                        void runAction(`forge:${tmpl.id}`, () => p7ArtifactGemApi.forgeArtifact(tmpl.id))
                      }
                      className="gold-cta h-7 rounded text-[12px] font-bold transition-[transform,opacity] duration-150 active:scale-[0.98] disabled:opacity-45"
                    >
                      铸造
                    </button>
                  </div>
                );
              })}

            {tab === 'gem' &&
              gemSlice.map((entry) => {
                if (gemMode === 'suit') {
                  const { suit, satisfied } = entry as { suit: P7GemSuit; satisfied: boolean };
                  const isActive = heroBonus?.activeGemSuit?.id === suit.id;
                  return (
                    <div
                      key={suit.id}
                      className={`flex flex-col justify-between rounded-lg bg-white/[0.04] p-2 ${
                        isActive ? 'ring-1 ring-[#5ec4b6]' : ''
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center justify-between gap-1">
                          <span className="truncate text-[13px] font-semibold text-[#fcf0cf]">{suit.name}</span>
                          <span className="tabular shrink-0 text-[12px] text-[#e8c982]">{suit.rank}阶</span>
                        </div>
                        <div className="tabular truncate text-[12px] text-[#d5dceb]/80">
                          蓝{suit.blueCount} 黄{suit.yellowCount} 红{suit.redCount}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={busy !== null || !activeHero || !satisfied || isActive}
                        onClick={() =>
                          activeHero &&
                          void runAction(`suit:${suit.id}`, () =>
                            p7ArtifactGemApi.activateGemSuit(activeHero.id, suit.id),
                          )
                        }
                        className={`h-7 rounded border text-[12px] font-semibold ${
                          isActive
                            ? 'border-[#5ec4b6] text-[#5ec4b6]'
                            : satisfied
                              ? 'gold-cta border-transparent'
                              : 'border-[#ecd9ad]/20 text-[#96a4bd]'
                        } disabled:opacity-50`}
                      >
                        {isActive ? '已激活' : satisfied ? '激活套装' : '未达标'}
                      </button>
                    </div>
                  );
                }

                const g = entry as P7GemInstance;
                const tmpl = gemTmplById.get(g.templateId);
                if (!tmpl) return null;
                const colorMeta = GEM_COLOR_STYLE[tmpl.colorId];
                const isPrimary = synthPrimaryGemId === g.id;
                const isMat = synthMatGemIds.includes(g.id);
                const compatible = ((tmpl.socketMask >> selectedSocket) & 1) === 1;
                return (
                  <div
                    key={g.id}
                    className={`flex flex-col justify-between rounded-lg bg-white/[0.04] p-2 ${
                      isPrimary
                        ? 'ring-1 ring-[#e8c982]'
                        : isMat
                          ? 'ring-1 ring-[#5ec4b6]'
                          : ''
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center justify-between gap-1">
                        <span className={`truncate text-[13px] font-semibold ${colorMeta?.text ?? 'text-[#f8f5ec]'}`}>
                          {tmpl.name}
                        </span>
                        <span className="tabular shrink-0 text-[12px] text-[#e8c982]">Lv.{g.level}</span>
                      </div>
                      <div className="truncate text-[12px] text-[#d5dceb]/75">
                        {QUALITY_ACCENT[tmpl.quality].label}品 · {g.equippedHeroId ? '已镶嵌' : '闲置'}
                      </div>
                    </div>
                    {gemMode === 'socket' ? (
                      <button
                        type="button"
                        disabled={busy !== null || !activeHero || !compatible}
                        onClick={() =>
                          activeHero &&
                          void runAction(`sock:${g.id}`, () =>
                            p7ArtifactGemApi.socketGem(activeHero.id, selectedSocket, g.id),
                          )
                        }
                        className="h-7 rounded border border-[#ecd9ad]/35 text-[12px] font-semibold text-[#fcf0cf] hover:border-[#e8c982] disabled:opacity-45"
                      >
                        {compatible ? '镶嵌此孔' : '孔位不符'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          if (!synthPrimaryGemId || synthPrimaryGemId === g.id) {
                            setSynthPrimaryGemId(isPrimary ? null : g.id);
                            setSynthMatGemIds([]);
                          } else if (isMat) {
                            setSynthMatGemIds((prev) => prev.filter((id) => id !== g.id));
                          } else if (synthMatGemIds.length < needMatCount) {
                            setSynthMatGemIds((prev) => [...prev, g.id]);
                          }
                        }}
                        className="h-7 rounded border border-[#ecd9ad]/35 text-[12px] font-semibold text-[#fcf0cf]"
                      >
                        {isPrimary ? '主石(点击取消)' : isMat ? '耗材(已选)' : !synthPrimaryGemId ? '设为主石' : '选为耗材'}
                      </button>
                    )}
                  </div>
                );
              })}

            {tab === 'rune' &&
              runeSlice.map((entry) => {
                if (runeMode === 'craft') {
                  const rt = entry as P7CatalogResponse['runes']['types'][number];
                  const tmpl = catalog?.runes.templates.find((r) => r.runeType === rt.runeType && r.rank === 1);
                  if (!tmpl) return null;
                  return (
                    <div key={rt.runeType} className="flex flex-col justify-between rounded-lg bg-white/[0.04] p-2">
                      <div className="min-w-0">
                        <div className="truncate text-[13px] font-semibold text-[#fcf0cf]">{rt.name}</div>
                        <div className="tabular truncate text-[12px] text-[#d5dceb]/80">
                          铜 {formatNumber(tmpl.craftCost.copper)} · 灵 {formatNumber(tmpl.craftCost.spirit)}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={() =>
                          void runAction(`craft-rune:${rt.runeType}`, () => p7ArtifactGemApi.craftRune(rt.runeType))
                        }
                        className="gold-cta h-7 rounded text-[12px] font-bold disabled:opacity-45"
                      >
                        铭刻1阶
                      </button>
                    </div>
                  );
                }

                const r = entry as P7RuneInstance;
                const tmpl = runeTmplById.get(r.templateId);
                if (!tmpl) return null;
                const isPrimary = synthPrimaryRuneId === r.id;
                const isMat = synthMatRuneId === r.id;
                return (
                  <div
                    key={r.id}
                    className={`flex flex-col justify-between rounded-lg bg-white/[0.04] p-2 ${
                      isPrimary
                        ? 'ring-1 ring-[#e8c982]'
                        : isMat
                          ? 'ring-1 ring-[#5ec4b6]'
                          : ''
                    }`}
                  >
                    <div className="min-w-0">
                      <div className={`truncate text-[13px] font-semibold ${QUALITY_ACCENT[tmpl.quality].text}`}>
                        {tmpl.name}
                      </div>
                      <div className="truncate text-[12px] text-[#d5dceb]/75">
                        {r.equippedHeroId ? '已装配' : '闲置'}
                      </div>
                    </div>
                    {runeMode === 'equip' ? (
                      <button
                        type="button"
                        disabled={busy !== null || !activeHero}
                        onClick={() =>
                          activeHero &&
                          void runAction(`eq-rune:${r.id}`, () =>
                            p7ArtifactGemApi.equipRune(activeHero.id, selectedRuneSlot, r.id),
                          )
                        }
                        className="h-7 rounded border border-[#ecd9ad]/35 text-[12px] font-semibold text-[#fcf0cf] hover:border-[#e8c982] disabled:opacity-45"
                      >
                        装配至槽{selectedRuneSlot + 1}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          if (!synthPrimaryRuneId || synthPrimaryRuneId === r.id) {
                            setSynthPrimaryRuneId(isPrimary ? null : r.id);
                            setSynthMatRuneId(null);
                          } else {
                            setSynthMatRuneId(isMat ? null : r.id);
                          }
                        }}
                        className="h-7 rounded border border-[#ecd9ad]/35 text-[12px] font-semibold text-[#fcf0cf]"
                      >
                        {isPrimary ? '主符(取消)' : isMat ? '耗材(取消)' : !synthPrimaryRuneId ? '设为主符' : '选为耗材'}
                      </button>
                    )}
                  </div>
                );
              })}
          </div>

          {/* 底部操作与分页条 */}
          <footer className="flex h-8 shrink-0 items-center justify-between gap-2 border-t border-[#ecd9ad]/18 pt-1">
            {tab === 'artifact' ? (
              <>
                <span className="text-[12px] text-[#d5dceb]/80">
                  {artMode === 'owned' ? '点击佩戴至当前选中武将' : '消耗铜钱与灵玉铸造神兵'}
                </span>
                <div className="tabular flex items-center gap-1.5 text-[13px]">
                  <button
                    type="button"
                    disabled={artPage <= 0}
                    onClick={() => setArtPage((p) => Math.max(0, p - 1))}
                    aria-label="上一页"
                    className="inline-flex h-6 w-6 items-center justify-center rounded border border-[#ecd9ad]/30 disabled:opacity-35"
                  >
                    <ChevronLeft size={13} />
                  </button>
                  <span>
                    {artPage + 1}/{artTotalPages}
                  </span>
                  <button
                    type="button"
                    disabled={artPage + 1 >= artTotalPages}
                    onClick={() => setArtPage((p) => Math.min(artTotalPages - 1, p + 1))}
                    aria-label="下一页"
                    className="inline-flex h-6 w-6 items-center justify-center rounded border border-[#ecd9ad]/30 disabled:opacity-35"
                  >
                    <ChevronRight size={13} />
                  </button>
                </div>
              </>
            ) : null}

            {tab === 'gem' ? (
              <>
                {gemMode === 'synth' ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSynthMode((m) => (m === 'UPGRADE' ? 'PROMOTE' : 'UPGRADE'));
                        setSynthMatGemIds([]);
                      }}
                      className="rounded border border-[#ecd9ad]/35 px-2 py-0.5 text-[12px] text-[#fcf0cf]"
                    >
                      {synthMode === 'UPGRADE' ? '同阶2合1' : '升品3合1'}
                    </button>
                    <button
                      type="button"
                      disabled={busy !== null || !canExecuteGemSynth}
                      onClick={() =>
                        primaryGemObj &&
                        void runAction('gem-synth', () =>
                          p7ArtifactGemApi.synthesizeGem({
                            mode: synthMode,
                            primaryGemId: primaryGemObj.id,
                            materialGemIds: synthMatGemIds,
                          }),
                        ).then(() => {
                          setSynthPrimaryGemId(null);
                          setSynthMatGemIds([]);
                        })
                      }
                      className="gold-cta h-7 rounded px-3 text-[12px] font-bold disabled:opacity-45"
                    >
                      合成 ({synthMatGemIds.length}/{needMatCount})
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={busy !== null || !catalog?.gems.templates[0]}
                    onClick={() => {
                      const pick =
                        catalog?.gems.templates.find(
                          (g) => gemColorFilter === 'ALL' || g.colorId === gemColorFilter,
                        ) ?? catalog?.gems.templates[0];
                      if (pick) void runAction('gem-craft', () => p7ArtifactGemApi.craftGem(pick.id));
                    }}
                    className="gold-cta inline-flex h-7 items-center gap-1 rounded px-2.5 text-[12px] font-bold disabled:opacity-45"
                  >
                    <Gem size={12} aria-hidden="true" />
                    雕琢灵石
                  </button>
                )}

                <div className="tabular flex items-center gap-1.5 text-[13px]">
                  <button
                    type="button"
                    disabled={gemPage <= 0}
                    onClick={() => setGemPage((p) => Math.max(0, p - 1))}
                    aria-label="上一页"
                    className="inline-flex h-6 w-6 items-center justify-center rounded border border-[#ecd9ad]/30 disabled:opacity-35"
                  >
                    <ChevronLeft size={13} />
                  </button>
                  <span>
                    {gemPage + 1}/{gemTotalPages}
                  </span>
                  <button
                    type="button"
                    disabled={gemPage + 1 >= gemTotalPages}
                    onClick={() => setGemPage((p) => Math.min(gemTotalPages - 1, p + 1))}
                    aria-label="下一页"
                    className="inline-flex h-6 w-6 items-center justify-center rounded border border-[#ecd9ad]/30 disabled:opacity-35"
                  >
                    <ChevronRight size={13} />
                  </button>
                </div>
              </>
            ) : null}

            {tab === 'rune' ? (
              <>
                {runeMode === 'synth' ? (
                  <button
                    type="button"
                    disabled={busy !== null || !canExecuteRuneSynth}
                    onClick={() =>
                      primaryRuneObj &&
                      synthMatRuneId &&
                      void runAction('rune-synth', () =>
                        p7ArtifactGemApi.synthesizeRune(primaryRuneObj.id, [synthMatRuneId]),
                      ).then(() => {
                        setSynthPrimaryRuneId(null);
                        setSynthMatRuneId(null);
                      })
                    }
                    className="gold-cta inline-flex h-7 items-center gap-1 rounded px-3 text-[12px] font-bold disabled:opacity-45"
                  >
                    <Swords size={12} aria-hidden="true" />
                    二合一晋阶
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[12px] text-[#5ec4b6]">
                    <Shield size={12} aria-hidden="true" />
                    3/4/5/6/7/8 枚同阶激活共鸣
                  </span>
                )}

                <div className="tabular flex items-center gap-1.5 text-[13px]">
                  <button
                    type="button"
                    disabled={runePage <= 0}
                    onClick={() => setRunePage((p) => Math.max(0, p - 1))}
                    aria-label="上一页"
                    className="inline-flex h-6 w-6 items-center justify-center rounded border border-[#ecd9ad]/30 disabled:opacity-35"
                  >
                    <ChevronLeft size={13} />
                  </button>
                  <span>
                    {runePage + 1}/{runeTotalPages}
                  </span>
                  <button
                    type="button"
                    disabled={runePage + 1 >= runeTotalPages}
                    onClick={() => setRunePage((p) => Math.min(runeTotalPages - 1, p + 1))}
                    aria-label="下一页"
                    className="inline-flex h-6 w-6 items-center justify-center rounded border border-[#ecd9ad]/30 disabled:opacity-35"
                  >
                    <ChevronRight size={13} />
                  </button>
                </div>
              </>
            ) : null}
          </footer>
        </section>
      </main>
    </div>
  );
}
