import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, Gem, Lock, Shield, Sparkles, Swords, X } from 'lucide-react';
import type { HeroState, Quality, StatKey } from '@js/shared';
import {
  ARTIFACT_GEM_TAB_UNLOCKS,
  computeArtifactAttribSummary,
  doesHeroSatisfyGemSuit,
  gemSuitColorPoints,
  type P7ArtifactInstance,
  type P7ArtifactAttribSummary,
  type P7ArtifactTemplate,
  type P7CatalogResponse,
  type P7GemInstance,
  type P7GemSuit,
  type P7PlayerState,
  type P7RuneInstance,
} from '@js/shared';
import { getHeroAvatarUrl, getHeroCatalogEntry, getFactionTheme } from '../../../assets/hero-visuals';
import { formatNumber } from '../../../lib/format';
import { getArtifactIconUrl } from '../../../lib/p7-assets';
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

function ArtifactAttribBlock({
  title,
  summary,
}: {
  title: string;
  summary: P7ArtifactAttribSummary;
}) {
  const hasValue =
    summary.flatBonuses.length > 0 || summary.dmgBonus > 0 || summary.dmgReduction > 0;
  return (
    <div className="rounded-lg border border-[#ecd9ad]/15 bg-white/[0.035] p-2">
      <div className="text-[12px] font-semibold text-[#e8c982]">{title}</div>
      <div className="tabular mt-1 flex flex-wrap gap-x-2.5 gap-y-0.5 text-[12px] text-[#f8f5ec]">
        {summary.flatBonuses.map((bonus) => (
          <span key={bonus.stat}>
            {STAT_NAMES[bonus.stat]} {formatStatVal(bonus.stat, bonus.value)}
          </span>
        ))}
        {summary.dmgBonus > 0 ? (
          <span className="text-[#e8c982]">增伤 +{(summary.dmgBonus * 100).toFixed(1)}%</span>
        ) : null}
        {summary.dmgReduction > 0 ? (
          <span className="text-[#5ec4b6]">免伤 +{(summary.dmgReduction * 100).toFixed(1)}%</span>
        ) : null}
        {!hasValue ? <span className="text-[#96a4bd]">暂无属性</span> : null}
      </div>
      {summary.specialTags.length > 0 ? (
        <div className="mt-1 text-[12px] text-[#5ec4b6]">
          秘纹：{summary.specialTags.join(' · ')}
        </div>
      ) : null}
    </div>
  );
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
  const [artifactDetailTemplateId, setArtifactDetailTemplateId] = useState<string | null>(null);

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
  const [synthMatRuneIds, setSynthMatRuneIds] = useState<string[]>([]);

  useEffect(() => {
    void p7ArtifactGemApi.catalog().then(setCatalog).catch(() => undefined);
    void p7ArtifactGemApi
      .state()
      .then((res) => {
        setP7State(res.state);
        if (res.state.artifacts.length === 0) {
          setArtMode('forge');
        }
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!artifactDetailTemplateId) return undefined;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      setArtifactDetailTemplateId(null);
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [artifactDetailTemplateId]);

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

  // 修 #19：返回成功布尔值，仅服务端确认成功时才清空主石/耗材选择
  const runAction = async (
    key: string,
    fn: () => Promise<{ state: P7PlayerState; playerState: NonNullable<typeof snapshot>; message: string }>,
  ): Promise<boolean> => {
    if (busy) return false;
    setBusy(key);
    try {
      const res = await fn();
      setP7State(res.state);
      applySnapshot(res.playerState);
      useUiStore.getState().pushToast({ tone: 'success', title: res.message });
      return true;
    } catch {
      // http 层已统一提示
      return false;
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

  const artifactDetailTemplate = artifactDetailTemplateId
    ? artTmplById.get(artifactDetailTemplateId) ?? null
    : null;
  const artifactDetailOwned =
    artifactDetailTemplate
      ? (p7State?.artifacts.find(
          (artifact) =>
            artifact.templateId === artifactDetailTemplate.id &&
            artifact.equippedHeroId === activeHero?.id,
        ) ??
        p7State?.artifacts.find((artifact) => artifact.templateId === artifactDetailTemplate.id) ??
        null)
      : null;
  const artifactDetailOwnedTier =
    artifactDetailTemplate && artifactDetailOwned
      ? artifactDetailOwned.forgeTier >= 1 && artifactDetailTemplate.forgedTier
        ? artifactDetailTemplate.forgedTier
        : artifactDetailTemplate.baseTier
      : null;
  const artifactDetailSummaries =
    artifactDetailTemplate && artifactDetailOwnedTier && artifactDetailOwned
      ? {
          current: computeArtifactAttribSummary(
            artifactDetailTemplate,
            artifactDetailOwnedTier,
            artifactDetailOwned.level,
          ),
          baseFirst: computeArtifactAttribSummary(
            artifactDetailTemplate,
            artifactDetailTemplate.baseTier,
            1,
          ),
          baseMax: computeArtifactAttribSummary(
            artifactDetailTemplate,
            artifactDetailTemplate.baseTier,
            artifactDetailTemplate.baseTier.maxLevel,
          ),
          forgedMax: artifactDetailTemplate.forgedTier
            ? computeArtifactAttribSummary(
                artifactDetailTemplate,
                artifactDetailTemplate.forgedTier,
                artifactDetailTemplate.forgedTier.maxLevel,
              )
            : null,
        }
      : artifactDetailTemplate
        ? {
            current: null,
            baseFirst: computeArtifactAttribSummary(
              artifactDetailTemplate,
              artifactDetailTemplate.baseTier,
              1,
            ),
            baseMax: computeArtifactAttribSummary(
              artifactDetailTemplate,
              artifactDetailTemplate.baseTier,
              artifactDetailTemplate.baseTier.maxLevel,
            ),
            forgedMax: artifactDetailTemplate.forgedTier
              ? computeArtifactAttribSummary(
                  artifactDetailTemplate,
                  artifactDetailTemplate.forgedTier,
                  artifactDetailTemplate.forgedTier.maxLevel,
                )
              : null,
          }
        : null;

  const selectedSocketGem = heroGemsBySocket.get(selectedSocket) ?? null;
  const selectedRuneInSlot = heroRunesBySlot.get(selectedRuneSlot) ?? null;

  // 修 #17 & #18：耗材数量从配置读取并校验主材与耗材兼容性
  const primaryGemObj = unequippedGems.find((g) => g.id === synthPrimaryGemId) ?? null;
  const primaryGemTmpl = primaryGemObj ? gemTmplById.get(primaryGemObj.templateId) ?? null : null;
  const primaryGemGrowRule = useMemo(() => {
    const grows = catalog?.gems.grows ?? [];
    if (primaryGemTmpl) {
      return grows.find((g) => g.quality === primaryGemTmpl.quality) ?? grows[0] ?? null;
    }
    return grows[0] ?? null;
  }, [catalog?.gems.grows, primaryGemTmpl]);

  const needMatCount =
    synthMode === 'UPGRADE'
      ? 1
      : Math.max(1, (primaryGemGrowRule?.promoteCount ?? 3) - 1);

  const isGemPrimaryValid = (g: P7GemInstance): boolean => {
    const tmpl = gemTmplById.get(g.templateId);
    if (!tmpl) return false;
    const rule = (catalog?.gems.grows ?? []).find((r) => r.quality === tmpl.quality);
    if (synthMode === 'UPGRADE') {
      return g.level < (rule?.maxLevel ?? 10);
    }
    return g.equippedHeroId === null && tmpl.qualityNum < 5;
  };

  const isGemMaterialCompatible = (g: P7GemInstance): boolean => {
    if (!primaryGemObj || !primaryGemTmpl || g.id === primaryGemObj.id || g.equippedHeroId !== null) {
      return false;
    }
    const tmpl = gemTmplById.get(g.templateId);
    if (!tmpl) return false;
    return synthMode === 'UPGRADE'
      ? g.templateId === primaryGemObj.templateId
      : tmpl.qualityNum === primaryGemTmpl.qualityNum;
  };

  const validGemMats = synthMatGemIds
    .map((id) => unequippedGems.find((g) => g.id === id))
    .filter((g): g is P7GemInstance => Boolean(g && isGemMaterialCompatible(g)));

  const canExecuteGemSynth = Boolean(
    primaryGemObj && isGemPrimaryValid(primaryGemObj) && validGemMats.length === needMatCount,
  );

  const needRuneMatCount = Math.max(1, (catalog?.runes.synthCount ?? 2) - 1);
  const primaryRuneObj = (p7State?.runes ?? []).find((r) => r.id === synthPrimaryRuneId) ?? null;
  const isRunePrimaryValid = (r: P7RuneInstance): boolean => r.rank < 10;
  const isRuneMaterialCompatible = (r: P7RuneInstance): boolean => {
    if (!primaryRuneObj || r.id === primaryRuneObj.id || r.equippedHeroId !== null) return false;
    return r.runeType === primaryRuneObj.runeType && r.rank === primaryRuneObj.rank;
  };
  const validRuneMats = synthMatRuneIds
    .map((id) => (p7State?.runes ?? []).find((r) => r.id === id))
    .filter((r): r is P7RuneInstance => Boolean(r && isRuneMaterialCompatible(r)));
  const canExecuteRuneSynth = Boolean(
    primaryRuneObj && isRunePrimaryValid(primaryRuneObj) && validRuneMats.length === needRuneMatCount,
  );

  return (
    <div
      data-testid="p7-artifact-gem-rune-panel"
      className="fixed inset-0 z-40 flex flex-col overflow-hidden bg-[radial-gradient(ellipse_85%_52%_at_50%_0%,rgba(232,201,130,0.14),transparent_65%),linear-gradient(160deg,rgba(20,29,44,0.72)_0%,rgba(25,36,54,0.82)_100%)] text-[#f8f5ec] backdrop-blur-xl select-none hud-safe [&_button]:min-h-[44px] [&_button]:min-w-[44px]"
    >
      {/* 顶部栏：返回 · 标题 · 三页签下划线 · 资源余额 */}
      <header className="flex h-[56px] shrink-0 items-center justify-between gap-2 border-b border-[#ecd9ad]/25 px-3">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => closeHandler()}
            aria-label="返回主城"
            className={`inline-flex h-[44px] items-center gap-1 rounded-full bg-white/[0.06] px-3 text-[14px] font-medium text-[#f8f5ec] transition-[background-color,opacity] duration-200 hover:bg-white/10 motion-reduce:transition-none ${FOCUS_RING}`}
          >
            <ArrowLeft size={14} className="text-[#e8c982]" aria-hidden="true" />
            <span className="hidden sm:inline">返回</span>
          </button>
          <h2 className="gold-text font-display text-[20px] font-semibold tracking-wide">
            神兵宝鉴
          </h2>
        </div>

        {/* 纯文字亮金下划线页签（含 Phase 9.6 WP1 子页签级解锁锁定：法宝 Lv.15 / 宝石符文 Lv.40） */}
        <nav className="flex h-full items-stretch gap-5" aria-label="神兵宝鉴分类">
          {TABS.map((item) => {
            const active = tab === item.key;
            const playerLevel = snapshot?.player.level ?? 1;
            const requiredLevel = ARTIFACT_GEM_TAB_UNLOCKS[item.key];
            const locked = playerLevel < requiredLevel;
            return (
              <button
                key={item.key}
                type="button"
                aria-disabled={locked || undefined}
                data-testid={`p7-artifact-tab-${item.key}`}
                onClick={() => {
                  if (locked) {
                    useUiStore.getState().pushToast({
                      tone: 'info',
                      title: `${item.label}尚未解锁`,
                      message: `需要主公达到 Lv.${requiredLevel}（当前 Lv.${playerLevel}）`,
                    });
                    return;
                  }
                  setTab(item.key);
                }}
                className={`relative flex min-h-[44px] items-center gap-1 border-b-2 px-2 text-[14px] font-semibold transition-[border-color,opacity] duration-200 motion-reduce:transition-none ${
                  locked
                    ? 'cursor-not-allowed border-transparent text-[#96a4bd]/60'
                    : active
                      ? 'border-[#e8c982] text-[#fcf0cf]'
                      : 'border-transparent text-[#d5dceb]/70 hover:text-[#f8f5ec]'
                } ${FOCUS_RING}`}
              >
                {locked ? <Lock size={12} aria-hidden="true" /> : null}
                <span>{item.label}</span>
                {locked ? <span className="text-[11px] tabular-nums">Lv.{requiredLevel}</span> : null}
              </button>
            );
          })}
        </nav>

        {/* 资源读数（tabular-nums） */}
        <div className="tabular flex items-center gap-3 text-[12px]">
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
        className="flex h-[56px] shrink-0 items-center gap-1.5 overflow-x-auto overflow-y-hidden border-b border-[#ecd9ad]/18 bg-white/[0.03] px-3"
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
              className={`relative flex h-[48px] shrink-0 items-center gap-1.5 rounded-xl px-2.5 text-[14px] transition-[background-color,opacity] duration-200 active:opacity-75 motion-reduce:transition-none ${
                isDeployed
                  ? isSelected
                    ? 'bg-[#5ec4b6]/18 ring-1 ring-[#e8c982]'
                    : 'bg-[#5ec4b6]/10 hover:bg-[#5ec4b6]/16'
                  : isSelected
                    ? 'bg-[#e8c982]/16'
                    : 'hover:bg-white/[0.06]'
              } ${FOCUS_RING}`}
            >
              <HeroChipAvatar hero={hero} />
              <span className="max-w-[72px] truncate font-medium text-[#f8f5ec]">{hero.name}</span>
              {isDeployed ? (
                <span className="rounded bg-[#5ec4b6] px-1 text-[12px] font-bold leading-tight text-[#0d1c24]">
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
        <section className="flex min-h-0 flex-col justify-between overflow-hidden bg-gradient-to-b from-white/[0.04] to-transparent px-3 py-2">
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
                  <span className="text-[#5ec4b6]">点击右侧神器卡片可查看完整属性</span>
                </div>
              )}
            </div>
          ) : null}

          {tab === 'gem' ? (
            <div className="flex min-h-0 flex-1 flex-col justify-between py-1.5">
              {/* 可视化宝石孔位圆盘：八孔沿星轨排布，点击孔位切换右侧镶嵌目标 */}
              <div className="flex min-h-0 flex-1 items-center justify-center py-1">
                {(() => {
                  const sockets =
                    catalog?.gems.sockets ??
                    Array.from({ length: 8 }, (_, index) => ({
                      socket: index,
                      name: `孔${index + 1}`,
                    }));
                  const selectedSocketMeta =
                    sockets.find((socket) => socket.socket === selectedSocket) ?? sockets[0];
                  const selectedGemTemplate = selectedSocketGem
                    ? gemTmplById.get(selectedSocketGem.templateId) ?? null
                    : null;
                  return (
                    <div
                      data-testid="p7-gem-disc"
                      className="relative h-[178px] w-[178px] shrink-0 rounded-full border border-[#e8c982]/30 bg-[radial-gradient(circle_at_50%_45%,rgba(94,196,182,0.14),rgba(9,18,34,0.46)_58%,rgba(5,11,24,0.7)_100%)] shadow-[0_0_36px_rgba(94,196,182,0.16),inset_0_0_34px_rgba(232,201,130,0.08)]"
                    >
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-[24px] rounded-full border border-dashed border-[#e8c982]/24"
                      />
                      <div className="pointer-events-none absolute inset-[48px] flex flex-col items-center justify-center rounded-full bg-ink-950/36 text-center">
                        <span className="text-[12px] text-[#d5dceb]/75">
                          {selectedSocketMeta?.name ?? `孔位${selectedSocket + 1}`}
                        </span>
                        <span className="mt-0.5 text-[14px] font-semibold text-[#fcf0cf]">
                          {selectedSocketGem && selectedGemTemplate
                            ? `${GEM_COLOR_STYLE[selectedGemTemplate.colorId]?.label ?? ''} · Lv.${selectedSocketGem.level}`
                            : '空孔待嵌'}
                        </span>
                      </div>
                      {sockets.map((socket, index) => {
                        const gem = heroGemsBySocket.get(socket.socket);
                        const template = gem ? gemTmplById.get(gem.templateId) : null;
                        const colorMeta = template ? GEM_COLOR_STYLE[template.colorId] : null;
                        const selected = selectedSocket === socket.socket;
                        const angle = -Math.PI / 2 + (index * Math.PI * 2) / sockets.length;
                        const left = 50 + Math.cos(angle) * 36;
                        const top = 50 + Math.sin(angle) * 36;
                        return (
                          <button
                            key={socket.socket}
                            type="button"
                            onClick={() => setSelectedSocket(socket.socket)}
                            aria-label={`${socket.name}${gem && template ? `，${template.name} ${gem.level} 级` : '，空孔'}`}
                            aria-pressed={selected}
                            title={gem && template ? `${template.name} Lv.${gem.level}` : socket.name}
                            className={`absolute flex h-[44px] w-[44px] -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full transition-[background-color,border-color,opacity] duration-200 active:opacity-75 motion-reduce:transition-none ${
                              selected
                                ? 'bg-[#e8c982]/16 ring-2 ring-[#fcf0cf]'
                                : 'bg-ink-950/44 ring-1 ring-[#ecd9ad]/24 hover:bg-white/[0.08]'
                            } ${FOCUS_RING}`}
                            style={{ left: `${left}%`, top: `${top}%` }}
                          >
                            {gem && template ? (
                              <span
                                className={`flex h-[24px] w-[24px] rotate-45 items-center justify-center rounded-[5px] shadow-[0_0_14px_currentColor] ${colorMeta?.dot ?? 'bg-white'}`}
                              >
                                <span className="h-[10px] w-[10px] -rotate-45 text-center text-[12px] font-bold leading-none text-ink-950">
                                  {gem.level}
                                </span>
                              </span>
                            ) : (
                              <span className="h-[18px] w-[18px] rotate-45 rounded-[4px] border border-dashed border-[#d5dceb]/35" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  );
                })()}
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
                      <span className="text-[12px] text-[#d5dceb]/80">符位{slot + 1}</span>
                      {r && tmpl ? (
                        <span className={`tabular text-[13px] font-semibold ${QUALITY_ACCENT[tmpl.quality].text}`}>
                          {r.rank}阶
                        </span>
                      ) : (
                        <span className="text-[12px] text-[#96a4bd]">空槽</span>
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
        <section className="flex min-h-0 flex-col justify-between overflow-hidden bg-gradient-to-b from-white/[0.035] to-transparent px-3 py-2">
          {/* 子模式与筛选条 */}
          <div className="flex min-h-[44px] shrink-0 items-center justify-between gap-2 border-b border-[#ecd9ad]/18 pb-1">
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
                <div className="scrollbar-none flex min-w-0 flex-1 items-center overflow-x-auto">
                  <div className="ml-auto flex shrink-0 items-center gap-1">
                    {QUALITY_FILTER.map((qf) => (
                      <button
                        key={qf.key}
                        type="button"
                        onClick={() => {
                          setArtQuality(qf.key);
                          setArtPage(0);
                        }}
                        className={`shrink-0 rounded px-2 py-0.5 text-[12px] ${
                          artQuality === qf.key ? 'bg-[#e8c982]/22 text-[#fcf0cf]' : 'text-[#d5dceb]/70'
                        }`}
                      >
                        {qf.label}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            ) : null}

            {tab === 'gem' ? (
              <>
                <div className="flex shrink-0 items-center gap-2 sm:gap-3">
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
                      className={`shrink-0 border-b-2 px-1 pb-0.5 text-[13px] font-semibold transition-[border-color] duration-150 ${
                        gemMode === k ? 'border-[#e8c982] text-[#fcf0cf]' : 'border-transparent text-[#d5dceb]/70'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {gemMode !== 'suit' ? (
                  <div className="scrollbar-none flex min-w-0 flex-1 items-center overflow-x-auto">
                    <div className="ml-auto flex shrink-0 items-center gap-1">
                      {(['ALL', 0, 1, 2, 3] as const).map((cid) => (
                        <button
                          key={String(cid)}
                          type="button"
                          onClick={() => {
                            setGemColorFilter(cid);
                            setGemPage(0);
                          }}
                          className={`shrink-0 rounded px-2 py-0.5 text-[12px] ${
                            gemColorFilter === cid ? 'bg-[#e8c982]/22 text-[#fcf0cf]' : 'text-[#d5dceb]/70'
                          }`}
                        >
                          {cid === 'ALL' ? '全部' : GEM_COLOR_STYLE[cid]?.label}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <span className="text-[12px] text-[#5ec4b6]">已达标套装优先置顶</span>
                )}
              </>
            ) : null}

            {tab === 'rune' ? (
              <>
                <div className="flex shrink-0 items-center gap-2 sm:gap-3">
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
                      className={`shrink-0 border-b-2 px-1 pb-0.5 text-[13px] font-semibold transition-[border-color] duration-150 ${
                        runeMode === k ? 'border-[#e8c982] text-[#fcf0cf]' : 'border-transparent text-[#d5dceb]/70'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {runeMode !== 'craft' ? (
                  <div className="scrollbar-none flex min-w-0 flex-1 items-center overflow-x-auto">
                    <div className="ml-auto flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setRuneTypeFilter('ALL');
                          setRunePage(0);
                        }}
                        className={`shrink-0 rounded px-2 py-0.5 text-[12px] ${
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
                          className={`hidden shrink-0 rounded px-2 py-0.5 text-[12px] sm:inline-block ${
                            runeTypeFilter === rt.runeType ? 'bg-[#e8c982]/22 text-[#fcf0cf]' : 'text-[#d5dceb]/70'
                          }`}
                        >
                          {rt.name.slice(0, 2)}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <span className="text-[12px] text-[#e8c982]">点击铭刻 1 阶符石</span>
                )}
              </>
            ) : null}
          </div>

          {/* 3x2 紧凑网格内容区（窄/矮横屏允许自然滚动，杜绝按钮被 44px 撑爆裁切） */}
          <div className="thin-scroll grid min-h-0 flex-1 grid-cols-2 content-start gap-2 overflow-y-auto py-1.5 sm:grid-cols-3">
            {tab === 'gem' && gemMode === 'socket' ? (
              <div className="thin-scroll col-span-full row-span-full grid grid-cols-4 content-start gap-2 overflow-y-auto px-1 py-1 sm:grid-cols-5">
                {gemSlice.map((entry) => {
                  const gem = entry as P7GemInstance;
                  const template = gemTmplById.get(gem.templateId);
                  if (!template) return null;
                  const colorMeta = GEM_COLOR_STYLE[template.colorId];
                  const compatible = ((template.socketMask >> selectedSocket) & 1) === 1;
                  const equippedElsewhere = gem.equippedHeroId !== null;
                  return (
                    <button
                      key={gem.id}
                      type="button"
                      disabled={busy !== null || !activeHero || !compatible || equippedElsewhere}
                      onClick={() =>
                        activeHero &&
                        void runAction(`sock:${gem.id}`, () =>
                          p7ArtifactGemApi.socketGem(activeHero.id, selectedSocket, gem.id),
                        )
                      }
                      aria-label={`${template.name} ${gem.level} 级，${QUALITY_ACCENT[template.quality].label}品${equippedElsewhere ? '，已镶嵌' : compatible ? '，可镶嵌' : '，孔位不符'}`}
                      title={`${template.name} Lv.${gem.level} · ${equippedElsewhere ? '已镶嵌' : compatible ? '点击镶嵌' : '孔位不符'}`}
                      className={`relative flex h-[68px] w-[68px] items-center justify-center rounded-[18px] transition-[background-color,opacity] duration-200 hover:bg-white/[0.07] active:opacity-75 disabled:cursor-not-allowed disabled:opacity-35 motion-reduce:transition-none ${FOCUS_RING}`}
                    >
                      <span
                        className={`flex h-[34px] w-[34px] rotate-45 items-center justify-center rounded-[8px] shadow-[0_0_18px_currentColor] ${colorMeta?.dot ?? 'bg-white'}`}
                      >
                        <span
                          className={`h-[17px] w-[17px] -rotate-45 rounded-[3px] border border-white/30 ${QUALITY_ACCENT[template.quality].dot}`}
                        />
                      </span>
                      <span className="absolute bottom-0.5 right-1 rounded-full bg-ink-950/78 px-1.5 text-[12px] font-semibold leading-[18px] tabular-nums text-[#fcf0cf]">
                        Lv.{gem.level}
                      </span>
                    </button>
                  );
                })}
                {selectedSocketGem ? (
                  <button
                    type="button"
                    disabled={busy !== null || !activeHero}
                    onClick={() =>
                      activeHero &&
                      void runAction('gem-un', () =>
                        p7ArtifactGemApi.socketGem(activeHero.id, selectedSocket, null),
                      )
                    }
                    aria-label="卸下当前孔位宝石"
                    className={`flex h-[68px] w-[68px] flex-col items-center justify-center gap-0.5 rounded-[18px] bg-cinnabar-600/14 text-cinnabar-400 hover:bg-cinnabar-600/22 disabled:opacity-40 ${FOCUS_RING}`}
                  >
                    <X size={20} aria-hidden="true" />
                    <span className="text-[12px] font-semibold">卸下</span>
                  </button>
                ) : null}
              </div>
            ) : null}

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
                      <button
                        type="button"
                        onClick={() => setArtifactDetailTemplateId(tmpl.id)}
                        aria-label={`查看${tier.name}属性`}
                        className={`flex min-h-[44px] w-full min-w-0 items-center gap-1.5 rounded-md p-0 text-left ${FOCUS_RING}`}
                      >
                        <img
                          src={getArtifactIconUrl(tier.icon || tmpl.icon)}
                          alt=""
                          draggable={false}
                          className="h-10 w-10 shrink-0 rounded-lg border border-[#ecd9ad]/20 bg-ink-950/45 object-contain"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center justify-between gap-1">
                            <span className={`truncate text-[13px] font-semibold ${QUALITY_ACCENT[tier.quality].text}`}>
                              {tier.name}
                            </span>
                            <span className="tabular shrink-0 text-[12px] text-[#e8c982]">Lv.{inst.level}</span>
                          </span>
                          <span className="block truncate text-[12px] text-[#d5dceb]/75">
                            {inst.equippedHeroId
                              ? heroes.find((h) => h.id === inst.equippedHeroId)?.name ?? '已佩戴'
                              : '闲置'}
                          </span>
                        </span>
                      </button>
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
                    <button
                      type="button"
                      onClick={() => setArtifactDetailTemplateId(tmpl.id)}
                      aria-label={`查看${tmpl.name}属性`}
                      className={`flex min-h-[44px] w-full min-w-0 items-center gap-1.5 rounded-md p-0 text-left ${FOCUS_RING}`}
                    >
                      <img
                        src={getArtifactIconUrl(tmpl.baseTier.icon || tmpl.icon)}
                        alt=""
                        draggable={false}
                        className="h-10 w-10 shrink-0 rounded-lg border border-[#ecd9ad]/20 bg-ink-950/45 object-contain"
                      />
                      <span className="min-w-0 flex-1">
                        <span className={`block truncate text-[13px] font-semibold ${QUALITY_ACCENT[tmpl.quality].text}`}>
                          {tmpl.name}
                        </span>
                        <span className="tabular block truncate text-[12px] text-[#d5dceb]/80">
                          铜 {formatNumber(tmpl.unlockCost.copper)} · 灵 {formatNumber(tmpl.unlockCost.spirit)}
                        </span>
                      </span>
                    </button>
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
              gemMode !== 'socket' &&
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
                    {(() => {
                      const canPickAsPrimary = !synthPrimaryGemId && isGemPrimaryValid(g);
                      const canPickAsMat =
                        Boolean(synthPrimaryGemId) &&
                        !isPrimary &&
                        (isMat || (isGemMaterialCompatible(g) && synthMatGemIds.length < needMatCount));
                      const disabledPick = !isPrimary && !canPickAsPrimary && !canPickAsMat;
                      return (
                        <button
                          type="button"
                          disabled={disabledPick}
                          onClick={() => {
                            if (!synthPrimaryGemId || synthPrimaryGemId === g.id) {
                              setSynthPrimaryGemId(isPrimary ? null : g.id);
                              setSynthMatGemIds([]);
                            } else if (isMat) {
                              setSynthMatGemIds((prev) => prev.filter((id) => id !== g.id));
                            } else if (isGemMaterialCompatible(g) && synthMatGemIds.length < needMatCount) {
                              setSynthMatGemIds((prev) => [...prev, g.id]);
                            }
                          }}
                          className="h-7 rounded border border-[#ecd9ad]/35 text-[12px] font-semibold text-[#fcf0cf] disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          {isPrimary
                            ? '主石(取消)'
                            : isMat
                              ? '耗材(已选)'
                              : !synthPrimaryGemId
                                ? canPickAsPrimary
                                  ? '设为主石'
                                  : '不可作主石'
                                : isGemMaterialCompatible(g)
                                  ? '选为耗材'
                                  : '不兼容'}
                        </button>
                      );
                    })()}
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
                const isMat = synthMatRuneIds.includes(r.id);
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
                      (() => {
                        const canPickAsPrimary = !synthPrimaryRuneId && isRunePrimaryValid(r);
                        const canPickAsMat =
                          Boolean(synthPrimaryRuneId) &&
                          !isPrimary &&
                          (isMat || (isRuneMaterialCompatible(r) && synthMatRuneIds.length < needRuneMatCount));
                        const disabledPick = !isPrimary && !canPickAsPrimary && !canPickAsMat;
                        return (
                          <button
                            type="button"
                            disabled={disabledPick}
                            onClick={() => {
                              if (!synthPrimaryRuneId || synthPrimaryRuneId === r.id) {
                                setSynthPrimaryRuneId(isPrimary ? null : r.id);
                                setSynthMatRuneIds([]);
                              } else if (isMat) {
                                setSynthMatRuneIds((prev) => prev.filter((id) => id !== r.id));
                              } else if (isRuneMaterialCompatible(r) && synthMatRuneIds.length < needRuneMatCount) {
                                setSynthMatRuneIds((prev) => [...prev, r.id]);
                              }
                            }}
                            className="h-7 rounded border border-[#ecd9ad]/35 text-[12px] font-semibold text-[#fcf0cf] disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            {isPrimary
                              ? '主符(取消)'
                              : isMat
                                ? '耗材(已选)'
                                : !synthPrimaryRuneId
                                  ? canPickAsPrimary
                                    ? '设为主符'
                                    : '已满阶'
                                  : isRuneMaterialCompatible(r)
                                    ? '选为耗材'
                                    : '不兼容'}
                          </button>
                        );
                      })()
                    )}
                  </div>
                );
              })}
          </div>

          {/* 底部操作与分页条 */}
          <footer className="flex min-h-[44px] shrink-0 items-center justify-between gap-2 border-t border-[#ecd9ad]/18 pt-1">
            {tab === 'artifact' ? (
              <>
                <span className="text-[12px] text-[#d5dceb]/80">
                  {artMode === 'owned' ? '点卡片看属性 · 佩戴至当前武将' : '点卡片看属性 · 铸造消耗铜钱与灵玉'}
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
                      {synthMode === 'UPGRADE' ? `同阶${needMatCount + 1}合1` : `升品${needMatCount + 1}合1`}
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
                            materialGemIds: validGemMats.map((g) => g.id),
                          }),
                        ).then((ok) => {
                          if (ok) {
                            setSynthPrimaryGemId(null);
                            setSynthMatGemIds([]);
                          }
                        })
                      }
                      className="gold-cta h-7 rounded px-3 text-[12px] font-bold disabled:opacity-45"
                    >
                      合成 ({validGemMats.length}/{needMatCount})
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
                      canExecuteRuneSynth &&
                      void runAction('rune-synth', () =>
                        p7ArtifactGemApi.synthesizeRune(
                          primaryRuneObj.id,
                          validRuneMats.map((r) => r.id),
                        ),
                      ).then((ok) => {
                        if (ok) {
                          setSynthPrimaryRuneId(null);
                          setSynthMatRuneIds([]);
                        }
                      })
                    }
                    className="gold-cta inline-flex h-7 items-center gap-1 rounded px-3 text-[12px] font-bold disabled:opacity-45"
                  >
                    <Swords size={12} aria-hidden="true" />
                    {needRuneMatCount + 1}合1晋阶 ({validRuneMats.length}/{needRuneMatCount})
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

      {artifactDetailTemplate && artifactDetailSummaries ? (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-ink-950/72 p-3 backdrop-blur-sm"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setArtifactDetailTemplateId(null);
            }
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-label={`${artifactDetailTemplate.name}属性`}
            className="game-panel relative flex max-h-[calc(100dvh-24px)] min-h-0 w-full max-w-[720px] flex-col overflow-hidden rounded-2xl"
          >
            <header className="flex shrink-0 items-start gap-3 border-b border-[#ecd9ad]/18 px-3 py-2.5">
              <img
                src={getArtifactIconUrl(artifactDetailTemplate.baseTier.icon || artifactDetailTemplate.icon)}
                alt=""
                draggable={false}
                className="h-16 w-16 shrink-0 rounded-xl border border-[#ecd9ad]/30 bg-ink-950/50 object-contain"
              />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className={`font-display text-[18px] font-semibold ${QUALITY_ACCENT[artifactDetailTemplate.quality].text}`}>
                    {artifactDetailTemplate.name}
                  </h3>
                  <span className="rounded-full border border-[#ecd9ad]/25 bg-white/[0.05] px-2 py-0.5 text-[12px] text-[#d5dceb]">
                    {QUALITY_ACCENT[artifactDetailTemplate.quality].label}品
                  </span>
                  <span className="text-[12px] text-[#5ec4b6]">
                    {artifactDetailOwned
                      ? `${artifactDetailOwned.equippedHeroId ? '装备中' : '已持有'} · Lv.${artifactDetailOwned.level}`
                      : '图鉴预览'}
                  </span>
                </div>
                <p className="mt-1 line-clamp-2 text-[13px] leading-snug text-[#d5dceb]/80">
                  {artifactDetailTemplate.description}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setArtifactDetailTemplateId(null)}
                aria-label="关闭神器属性"
                title="关闭神器属性"
                className={`inline-flex h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-md border border-[#ecd9ad]/35 bg-white/[0.04] text-[#fcf0cf] hover:bg-white/[0.1] ${FOCUS_RING}`}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </header>
            <div className="thin-scroll min-h-0 flex-1 overflow-y-auto p-3">
              {artifactDetailSummaries.current ? (
                <div className="mb-2">
                  <ArtifactAttribBlock
                    title={`当前 ${artifactDetailOwnedTier?.name ?? artifactDetailTemplate.name} · Lv.${artifactDetailOwned?.level ?? 1}`}
                    summary={artifactDetailSummaries.current}
                  />
                </div>
              ) : null}
              <div className="grid gap-2 sm:grid-cols-2">
                <ArtifactAttribBlock
                  title="普通形态 · Lv.1"
                  summary={artifactDetailSummaries.baseFirst}
                />
                <ArtifactAttribBlock
                  title={`普通形态 · 满级 Lv.${artifactDetailTemplate.baseTier.maxLevel}`}
                  summary={artifactDetailSummaries.baseMax}
                />
                {artifactDetailTemplate.forgedTier && artifactDetailSummaries.forgedMax ? (
                  <div className="sm:col-span-2">
                    <ArtifactAttribBlock
                      title={`极阶 · ${artifactDetailTemplate.forgedTier.name} · 满级 Lv.${artifactDetailTemplate.forgedTier.maxLevel}`}
                      summary={artifactDetailSummaries.forgedMax}
                    />
                  </div>
                ) : null}
              </div>
            </div>
            <footer className="flex min-h-[40px] shrink-0 items-center justify-between gap-2 border-t border-[#ecd9ad]/18 px-3 py-1.5 text-[12px] text-[#96a4bd]">
              <span>属性按等级逐级解锁，极阶继承普通满级属性</span>
              <span>Esc 关闭</span>
            </footer>
          </section>
        </div>
      ) : null}
    </div>
  );
}
