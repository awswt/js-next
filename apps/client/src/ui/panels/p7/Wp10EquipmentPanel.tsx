import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Check, ChevronDown, RefreshCw, Shield, Swords, X } from 'lucide-react';
import type {
  Wp10AmuletView,
  Wp10ArtifactView,
  Wp10CatalogResponse,
  Wp10ComputedBonusSummary,
  Wp10EquipmentSetsResponse,
  Wp10EquipmentView,
  Wp10GemView,
  Wp10MutationResponse,
  Wp10PlayerState,
  Wp10RuneView,
  Wp10TechBranchNode,
  Wp10TechBranchesResponse,
} from '@js/shared';
import {
  WP10_ORANGE_GEM_COLOR,
  getArtifactDowngradeQuote,
  getOrangeGemRemoveQuote,
} from '@js/shared';
import {
  getWp10AmuletIconUrl,
  getWp10ArtifactIconUrl,
  getWp10EquipIconUrl,
  getWp10GemIconUrl,
  getWp10RuneIconUrl,
  getTreasureIconUrl,
} from '../../../lib/reward-display';
import { wp10EquipmentApi } from '../../../net/wp10-equipment-api';
import { usePlayerStore } from '../../../stores/player-store';
import { useUiStore } from '../../../stores/ui-store';
import { FeatureGate, SelectMenu } from '../../kit';

type Wp10TabKey = 'forge' | 'sets' | 'amulet' | 'artifact' | 'gem' | 'rune' | 'tech';

const TABS: ReadonlyArray<{ key: Wp10TabKey; label: string }> = [
  { key: 'forge', label: '玄铁炼化' },
  { key: 'sets', label: '套装特技' },
  { key: 'amulet', label: '护符神铸' },
  { key: 'artifact', label: '法宝' },
  { key: 'gem', label: '宝石' },
  { key: 'rune', label: '符石' },
  { key: 'tech', label: '科技树' },
];

const SLOT_LABELS: Readonly<Record<string, string>> = {
  WEAPON: '武器',
  ARMOR: '盔甲',
  SOUL: '兵魂',
  SOLDIER_STONE: '兵戎石',
  GUARD_SOUL: '守魂',
  GUARD_STONE: '守戎石',
};

const BTN =
  'rounded-md border border-[#d9b96f]/30 bg-white/[0.05] px-2 py-1 text-[11px] font-semibold text-[#f2e7ce] hover:bg-[#d9b96f]/15 disabled:cursor-not-allowed disabled:opacity-40';
const BTN_PRIMARY =
  'rounded-md border border-[#d9b96f]/60 bg-[#d9b96f]/20 px-2.5 py-1 text-[11px] font-bold text-[#ffe9b8] hover:bg-[#d9b96f]/30 disabled:cursor-not-allowed disabled:opacity-40';
const CARD = 'rounded-lg border border-white/10 bg-white/[0.035] p-2';
const INPUT =
  'h-7 rounded-md border border-white/15 bg-[#0d1930] px-1.5 text-[11px] text-[#eef2f8] outline-none focus:border-[#d9b96f]/60';
const NUM = 'tabular-nums';

const PERCENT_LABELS: ReadonlyArray<[keyof Wp10ComputedBonusSummary['percentageBonuses'], string]> = [
  ['hpPct', '兵力'],
  ['atkPct', '攻击'],
  ['defPct', '防御'],
  ['speedPct', '速度'],
  ['critRateBonus', '暴击'],
  ['critDamageBonus', '暴伤'],
  ['dodgeRateBonus', '闪避'],
  ['blockRateBonus', '格挡'],
  ['dmgBonus', '增伤'],
  ['dmgReduction', '减伤'],
  ['initRage', '初始怒气'],
];

const PERCENT_LABEL_MAP: Readonly<Record<string, string>> = Object.fromEntries(PERCENT_LABELS);

const STAT_LABEL_MAP: Readonly<Record<string, string>> = {
  HP: '兵力',
  ATK: '攻击',
  DEF: '防御',
  SPEED: '速度',
  CRIT_RATE: '暴击',
  CRIT_DAMAGE: '暴伤',
  DODGE_RATE: '闪避',
  BLOCK_RATE: '格挡',
  DAMAGE_BONUS: '增伤',
  DAMAGE_REDUCTION: '减伤',
  INIT_RAGE: '初始怒气',
};

function formatWp10StatLabel(raw: string): string {
  return PERCENT_LABEL_MAP[raw] ?? STAT_LABEL_MAP[raw] ?? STAT_LABEL_MAP[raw.toUpperCase()] ?? raw;
}

export function formatWp10Percent(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

export function summarizeWp10Bonuses(bonus: Wp10ComputedBonusSummary | undefined): string[] {
  if (!bonus) return [];
  const out: string[] = [];
  for (const [key, label] of PERCENT_LABELS) {
    const value = bonus.percentageBonuses[key] ?? 0;
    if (Math.abs(value) > 0.00001) out.push(`${label} +${formatWp10Percent(value)}`);
  }
  for (const flat of bonus.flatBonuses) {
    if (flat.value !== 0) out.push(`${formatWp10StatLabel(flat.stat)} +${flat.value}`);
  }
  if (bonus.heroicWill) out.push('英雄意志 · 致命保底1兵');
  return out;
}

export interface Wp10SetCardProps {
  set: Wp10EquipmentSetsResponse['sets'][number];
  equippedCount: number;
  activeHeroIds: readonly string[];
}

export function Wp10SetCard({ set, equippedCount, activeHeroIds }: Wp10SetCardProps) {
  const active = activeHeroIds.length > 0;
  return (
    <div
      className={`${CARD} ${active ? 'border-[#d9b96f]/50 bg-[#d9b96f]/10' : ''}`}
      data-testid={`wp10-set-card-${set.setId}`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="text-[12px] font-semibold text-[#f4e1b0]">
          {set.setId}. {set.name}
        </div>
        <span className={`text-[11px] ${NUM} ${active ? 'text-[#8fe0c0]' : 'text-[#93a4bd]'}`}>
          已穿戴 {equippedCount}/{set.requiredPieces}
        </span>
      </div>
      <p className="mt-1 text-[12px] leading-relaxed text-[#b9c6da]">{set.description || '穿戴对应件数即可激活专属套装加成'}</p>
      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
        {set.heroicWill ? (
          <span className="rounded bg-[#8fe0c0]/15 px-1.5 py-0.5 font-semibold text-[#9fe9cd]">
            致命伤害保底 1 兵力（每场一次）
          </span>
        ) : null}
        {set.flatBonuses.map((bonus) => (
          <span key={bonus.stat} className="rounded bg-white/[0.06] px-1.5 py-0.5 text-[#e9d9ae]">
            {formatWp10StatLabel(bonus.stat)} +{bonus.value}
          </span>
        ))}
        {Object.entries(set.percentageBonuses)
          .filter(([, value]) => typeof value === 'number' && Math.abs(value) > 0.00001)
          .slice(0, 4)
          .map(([key, value]) => (
            <span key={key} className="rounded bg-white/[0.06] px-1.5 py-0.5 text-[#e9d9ae]">
              {formatWp10StatLabel(key)} +{formatWp10Percent(Number(value))}
            </span>
          ))}
      </div>
      {active ? (
        <div className="mt-1 text-[11px] text-[#8fe0c0]">生效武将：{activeHeroIds.join('、')}</div>
      ) : null}
    </div>
  );
}

export interface Wp10TechNodeCardProps {
  node: Wp10TechBranchNode;
  busy: boolean;
  locked: boolean;
  onUp: (node: Wp10TechBranchNode, queue: boolean) => void;
}

export function Wp10TechNodeCard({ node, busy, locked, onUp }: Wp10TechNodeCardProps) {
  const maxed = node.currentLevel >= node.maxLevel;
  return (
    <div className={CARD} data-testid={`wp10-tech-node-${node.id}`}>
      <div className="flex items-center justify-between gap-2">
        <div className="text-[12px] font-semibold text-[#f4e1b0]">
          星脉 {node.id}
          <span className="ml-1.5 text-[12px] font-normal text-[#92a4be]">
            · 第 {node.branch} 支
          </span>
        </div>
        <span className={`text-[12px] ${NUM} text-[#cfe0f6]`}>
          Lv.{node.currentLevel}/{node.maxLevel}
        </span>
      </div>
      <div className="mt-1 flex flex-wrap gap-1.5 text-[12px] text-[#b9c6da]">
        <span className="rounded bg-white/[0.06] px-1.5 py-0.5">
          {formatTechBonusLabel(node.primaryType)} +{node.primaryParam ?? 0}
        </span>
        <span className="rounded bg-white/[0.06] px-1.5 py-0.5">
          前置：{node.prerequisiteIds.length > 0 ? node.prerequisiteIds.join('、') : '无'}
        </span>
        {node.reqLevel !== undefined ? (
          <span className="rounded bg-white/[0.06] px-1.5 py-0.5">需主公 Lv.{node.reqLevel}</span>
        ) : null}
        <span className="rounded bg-white/[0.06] px-1.5 py-0.5">冷却 {node.cdTimeSec} 秒</span>
      </div>
      <div className="mt-1.5 flex gap-1.5">
        <button
          type="button"
          className={BTN_PRIMARY}
          disabled={busy || locked || maxed}
          onClick={() => onUp(node, false)}
        >
          {maxed ? '已满级' : '研究 +1'}
        </button>
        <button
          type="button"
          className={BTN}
          disabled={busy || locked || maxed}
          onClick={() => onUp(node, true)}
        >
          排队研究
        </button>
      </div>
    </div>
  );
}

function formatTechBonusLabel(rawType?: string | null): string {
  if (!rawType) return '属性加成';
  const normalized = rawType.toLowerCase();
  const dict: Record<string, string> = {
    atk: '攻击',
    attack: '攻击',
    def: '防御',
    defense: '防御',
    hp: '气血',
    speed: '速度',
    crit: '暴击',
    dodge: '闪避',
    block: '格挡',
    dmg: '增伤',
    hit: '命中',
    copper: '铜钱产出',
    exp: '经验加成',
    spirit: '灵气产出',
  };
  for (const [k, label] of Object.entries(dict)) {
    if (normalized.includes(k)) return label;
  }
  return /[a-z]/i.test(rawType) ? '专属增益' : rawType;
}

function HeroIdSelect({
  heroes,
  value,
  onChange,
  allowEmpty,
}: {
  heroes: ReadonlyArray<{ id: string; name: string }>;
  value: string;
  onChange: (value: string) => void;
  allowEmpty?: boolean;
}) {
  return (
    <SelectMenu
      ariaLabel="选择武将"
      value={value}
      onChange={onChange}
      className="min-w-[132px]"
      options={[
        ...(allowEmpty ? [{ value: '', label: '不穿戴' }] : []),
        ...heroes.map((hero) => ({ value: hero.id, label: hero.name })),
      ]}
    />
  );
}

function Wp10EquipmentPanelBody() {
  const closeModal = useUiStore((state) => state.closeModal);
  const snapshot = usePlayerStore((state) => state.snapshot);
  const [tab, setTab] = useState<Wp10TabKey>('forge');
  const [catalog, setCatalog] = useState<Wp10CatalogResponse | null>(null);
  const [state, setState] = useState<Wp10PlayerState | null>(null);
  const [setsInfo, setSetsInfo] = useState<Wp10EquipmentSetsResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const [selectedEquipmentIds, setSelectedEquipmentIds] = useState<string[]>([]);
  const [heroId, setHeroId] = useState('');
  const [amuletTemplateId, setAmuletTemplateId] = useState('1');
  const [artifactTemplateId, setArtifactTemplateId] = useState('1');
  const [gemAmuletId, setGemAmuletId] = useState('');
  const [gemSocketIndex, setGemSocketIndex] = useState(0);
  const [gemSuitId, setGemSuitId] = useState('1');
  const [runeSlotIndex, setRuneSlotIndex] = useState(0);
  const [runeTargetRank, setRuneTargetRank] = useState(2);
  const [runeMaterialByPrimary, setRuneMaterialByPrimary] = useState<Record<string, string>>({});
  const [inheritSourceByTarget, setInheritSourceByTarget] = useState<Record<string, string>>({});
  const [gemSynthQuality, setGemSynthQuality] = useState(2);
  const [runeExchangeType, setRuneExchangeType] = useState(1);
  const [artifactDownTargetId, setArtifactDownTargetId] = useState<string | null>(null);
  const [orangeGemTargetId, setOrangeGemTargetId] = useState<string | null>(null);

  const [branches, setBranches] = useState<Wp10TechBranchesResponse | null>(null);
  const [techBranch, setTechBranch] = useState<number | null>(null);
  const [techNodes, setTechNodes] = useState<Wp10TechBranchNode[]>([]);
  const [techOffset, setTechOffset] = useState(0);
  const [techTotal, setTechTotal] = useState(0);
  const [techLoading, setTechLoading] = useState(false);

  const heroes = snapshot?.heroes ?? [];

  const refresh = useCallback(async () => {
    const stateRes = await wp10EquipmentApi.state();
    const setsRes = await wp10EquipmentApi.equipmentSets();
    setState(stateRes.state);
    setSetsInfo(setsRes);
    setLoadError(null);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const cat = await wp10EquipmentApi.catalog();
        if (cancelled) return;
        setCatalog(cat);
        setAmuletTemplateId(String(cat.amulet.templates[0]?.id ?? 1));
        setArtifactTemplateId(String(cat.artifact.templates[0]?.idartifact_template ?? 1));
        await refresh();
      } catch (error) {
        if (!cancelled) setLoadError(error instanceof Error ? error.message : '炼器阁配置加载失败');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [refresh]);

  useEffect(() => {
    if (!state) return;
    const mainOrFirst = heroes.find((hero) => hero.isMainHero)?.id ?? heroes[0]?.id ?? '';
    if (mainOrFirst && !heroId) setHeroId(mainOrFirst);
    if (!gemAmuletId && state.amulets[0]) setGemAmuletId(state.amulets[0].id);
  }, [state, heroes, heroId, gemAmuletId]);

  const loadTechPage = useCallback(
    async (branch: number, offset: number) => {
      setTechLoading(true);
      try {
        const page = await wp10EquipmentApi.techBranch(branch, offset, 60);
        setTechTotal(page.total);
        setTechOffset(offset + page.nodes.length);
        setTechNodes((prev) => (offset === 0 ? page.nodes : [...prev, ...page.nodes]));
      } catch {
        // apiRequest 已提示错误
      } finally {
        setTechLoading(false);
      }
    },
    [],
  );

  const openTechBranch = useCallback(
    async (branch: number) => {
      setTechBranch(branch);
      setTechNodes([]);
      setTechOffset(0);
      setTechTotal(0);
      await loadTechPage(branch, 0);
    },
    [loadTechPage],
  );

  useEffect(() => {
    if (tab !== 'tech' || branches) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await wp10EquipmentApi.techBranches();
        if (cancelled) return;
        setBranches(res);
        const firstBranch = res.branches[0]?.branch;
        if (firstBranch !== undefined) await openTechBranch(firstBranch);
      } catch {
        // apiRequest 已提示错误
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [tab, branches, openTechBranch]);

  const run = useCallback(
    async (key: string, fn: () => Promise<Wp10MutationResponse>) => {
      if (busy) return;
      setBusy(key);
      try {
        const res = await fn();
        setState(res.state);
        setTechNodes((prev) =>
          prev.map((node) => ({ ...node, currentLevel: res.state.techNodes[String(node.id)] ?? 0 })),
        );
        useUiStore.getState().pushToast({ tone: 'success', title: '养成完成', message: res.message });
        void usePlayerStore.getState().fetchState({ silent: true });
        void wp10EquipmentApi
          .equipmentSets()
          .then(setSetsInfo)
          .catch(() => undefined);
      } catch {
        // apiRequest 已推送统一错误 Toast
      } finally {
        setBusy(null);
      }
    },
    [busy],
  );

  const activeHeroCounts = useMemo(() => {
    const map: Record<number, string[]> = {};
    if (!state) return map;
    for (const [hero, setIds] of Object.entries(state.activeSetsByHeroId)) {
      for (const setId of setIds) {
        const list = map[setId] ?? [];
        list.push(hero);
        map[setId] = list;
      }
    }
    return map;
  }, [state]);

  const heroLabel = useCallback((id: string | null): string => {
    if (!id) return '未穿戴';
    return heroes.find((hero) => hero.id === id)?.name ?? id.slice(0, 8);
  }, [heroes]);

  const amuletSocketByTemplate = useMemo(() => {
    const map = new Map<number, number>();
    for (const tpl of catalog?.amulet.templates ?? []) {
      map.set(tpl.id, tpl.socket);
    }
    return map;
  }, [catalog]);

  const artifactIconByTemplate = useMemo(() => {
    const map = new Map<number, number>();
    for (const info of catalog?.artifact.forgeInfos ?? []) {
      if (!map.has(info.idartifact_template) && info.icon) {
        map.set(info.idartifact_template, info.icon);
      }
    }
    return map;
  }, [catalog]);

  const renderMatBadge = (stem: string, label: string, count: number) => {
    const src = getTreasureIconUrl(stem);
    return (
      <span className={`inline-flex items-center gap-1 rounded bg-white/[0.06] px-1.5 py-0.5 ${NUM}`}>
        {src ? (
          <img src={src} alt="" className="h-4 w-4 shrink-0 rounded-sm object-contain" loading="lazy" />
        ) : null}
        <span>{label}</span>
        <span className="text-[#f4e1b0]">{count}</span>
      </span>
    );
  };

  if (loadError) {
    return (
      <div
        data-testid="wp10-equipment-panel"
        className="flex h-full w-full flex-col items-center justify-center gap-3 bg-[#0a1424] text-center text-[#e8eef8]"
      >
        <p className="text-[13px] text-[#f3b7a8]">{loadError}</p>
        <button type="button" className={BTN_PRIMARY} onClick={() => void refresh().catch(() => undefined)}>
          <RefreshCw size={13} className="mr-1 inline" aria-hidden="true" />
          重新加载
        </button>
        <button type="button" className={BTN} onClick={() => closeModal()}>
          关闭
        </button>
      </div>
    );
  }

  const player = snapshot?.player;
  const artifactDownTarget = artifactDownTargetId
    ? state?.artifacts.find((artifact) => artifact.id === artifactDownTargetId) ?? null
    : null;
  const artifactDownQuote =
    artifactDownTarget && catalog
      ? getArtifactDowngradeQuote(
          catalog.artifact.upgrades,
          catalog.artifact.downgrade,
          artifactDownTarget.level,
        )
      : null;
  // D1b 文案百分比由配置推导（默认 0.9 / 1.0 → 90% / 100%），不在前端写死
  const artifactFreePercent = catalog ? Math.round(catalog.artifact.downgrade.freeReturnRate * 100) : 90;
  const artifactPaidPercent = catalog ? Math.round(catalog.artifact.downgrade.paidReturnRate * 100) : 100;
  const orangeGemTarget = orangeGemTargetId
    ? state?.gems.find((gem) => gem.id === orangeGemTargetId) ?? null
    : null;
  const orangeGemOwnedCount = state
    ? state.gems.filter((gem) => !gem.equippedAmuletId && gem.color === WP10_ORANGE_GEM_COLOR).length
    : 0;
  const orangeGemFreeQuote =
    orangeGemTarget && catalog
      ? getOrangeGemRemoveQuote(catalog.gem.grows, catalog.gem.orangeRemove, orangeGemTarget, false)
      : null;
  const orangeGemPaidQuote =
    orangeGemTarget && catalog
      ? getOrangeGemRemoveQuote(catalog.gem.grows, catalog.gem.orangeRemove, orangeGemTarget, true)
      : null;
  const orangeGemBlockedReason =
    orangeGemTarget && catalog
      ? orangeGemTarget.equippedAmuletId
        ? '请先卸下已镶嵌的宝石再摘除'
        : orangeGemOwnedCount < catalog.gem.orangeRemove.minOwnedCount
          ? `背包内未镶嵌的煌彩宝石不足（需 ≥ ${catalog.gem.orangeRemove.minOwnedCount} 颗，当前 ${orangeGemOwnedCount} 颗）`
          : null
      : null;

  return (
    <div
      data-testid="wp10-equipment-panel"
      className="relative flex h-full w-full flex-col overflow-hidden bg-[#0a1424] text-[#f4efe3]"
    >
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-[#d9b96f]/25 bg-[#0d1930] px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <button type="button" className={BTN} aria-label="关闭 WP10 面板" onClick={() => closeModal()}>
            <ArrowLeft size={13} aria-hidden="true" />
          </button>
          <div className="min-w-0">
            <h2 className="truncate text-[14px] font-semibold text-[#f2d58f]">神兵 · 护符 · 法宝 · 科技树</h2>
            <p className="truncate text-[11px] text-[#93a4bd]">
              玄铁炼化 · 4 套装 160 特技 · 护符神铸 · 宝石符石 · 1,200 节点科技
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2 text-[11px] text-[#c9d4e5]">
          {player ? (
            <span className={`hidden sm:inline ${NUM}`}>
              铜 {player.copper} · 金 {player.gold} · 灵 {player.spirit}
            </span>
          ) : null}
          <button type="button" className={BTN} onClick={() => closeModal()} aria-label="关闭">
            <X size={13} aria-hidden="true" />
          </button>
        </div>
      </header>

      <nav className="flex shrink-0 gap-1 overflow-x-auto border-b border-white/10 px-2 py-1.5" aria-label="WP10 玩法页签">
        {TABS.map((entry) => (
          <button
            key={entry.key}
            type="button"
            aria-pressed={tab === entry.key}
            onClick={() => setTab(entry.key)}
            className={`shrink-0 rounded-md px-2.5 py-1 text-[11px] font-semibold ${
              tab === entry.key
                ? 'bg-[#d9b96f]/25 text-[#ffe9b8]'
                : 'text-[#a9b8cf] hover:bg-white/[0.06]'
            }`}
          >
            {entry.label}
          </button>
        ))}
      </nav>

      <main className="min-h-0 flex-1 overflow-y-auto p-2.5">
        {!catalog || !state ? (
          <div className="flex h-full items-center justify-center gap-2 text-[12px] text-[#a9b8cf]">
            <RefreshCw size={14} className="animate-spin" aria-hidden="true" />
            正在加载 WP10 配置与养成数据…
          </div>
        ) : null}

        {catalog && state && tab === 'forge' ? (
          <div className="flex flex-col gap-2" data-testid="wp10-tab-forge">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#b9c6da]" data-testid="wp10-forge-materials">
              {renderMatBadge('dark_iron', '玄铁', state.materials.item_mat_xuantie ?? 0)}
              {renderMatBadge('enchant_stone', '强化石', state.materials.item_mat_enhance_stone ?? 0)}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] text-[#a9b8cf]">
                玄铁炼化消耗铜钱（基础价 {catalog.equipment.forge.prices[0]?.price ?? 0} + 锁定成本），成功提升炼化等级并概率觉醒特技。
              </p>
              <button
                type="button"
                className={BTN_PRIMARY}
                disabled={busy !== null || selectedEquipmentIds.length === 0}
                onClick={() =>
                  void run('batch-forge', () => wp10EquipmentApi.batchForge(selectedEquipmentIds))
                }
              >
                批量炼化已选（{selectedEquipmentIds.length}）
              </button>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {state.equipment.map((item: Wp10EquipmentView) => {
                const checked = selectedEquipmentIds.includes(item.id);
                return (
                  <div key={item.id} className={CARD}>
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        aria-pressed={checked}
                        onClick={() =>
                          setSelectedEquipmentIds((prev) =>
                            prev.includes(item.id)
                              ? prev.filter((id) => id !== item.id)
                              : [...prev, item.id],
                          )
                        }
                        className="flex min-h-[44px] min-w-0 items-center gap-2 text-left text-[12px] font-semibold text-[#f4e1b0]"
                      >
                        <span
                          aria-hidden="true"
                          className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded border ${
                            checked
                              ? 'border-gold-200 bg-gold-300 text-ink-950'
                              : 'border-gold-300/35 bg-ink-950/60'
                          }`}
                        >
                          {checked ? <Check size={13} strokeWidth={2.8} /> : null}
                        </span>
                        <img
                          src={getWp10EquipIconUrl(item.templateId)}
                          alt=""
                          className="h-9 w-9 shrink-0 rounded-md border border-[#d9b96f]/30 bg-ink-950/60 object-contain p-0.5"
                          loading="lazy"
                        />
                        <span className="truncate">{item.name}</span>
                      </button>
                      <span className={`shrink-0 text-[11px] ${NUM} text-[#cfe0f6]`}>
                        Lv.{item.forgeLevel} · 阶 {item.rank}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-1.5 text-[11px] text-[#b9c6da]">
                      <span className="rounded bg-white/[0.06] px-1.5 py-0.5">
                        {SLOT_LABELS[item.slot] ?? item.slot}
                      </span>
                      <span className="rounded bg-white/[0.06] px-1.5 py-0.5">套装 {item.setId || '—'}</span>
                      <span className="rounded bg-white/[0.06] px-1.5 py-0.5">
                        特技 {item.specialityId ?? '未觉醒'}
                      </span>
                      <span className="rounded bg-white/[0.06] px-1.5 py-0.5">
                        {heroLabel(item.equippedHeroId)}
                      </span>
                      <span className={`rounded bg-white/[0.06] px-1.5 py-0.5 ${NUM}`}>
                        炼化经验 {item.forgeExp}
                      </span>
                      <span className={`rounded bg-white/[0.06] px-1.5 py-0.5 ${NUM}`}>
                        附魔 +{item.enhanceLevel}
                      </span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        className={BTN_PRIMARY}
                        disabled={busy !== null}
                        onClick={() => void run(`forge-${item.id}`, () => wp10EquipmentApi.forge(item.id, 0))}
                      >
                        炼化
                      </button>
                      <button
                        type="button"
                        className={BTN}
                        disabled={busy !== null}
                        onClick={() => void run(`forge1-${item.id}`, () => wp10EquipmentApi.forge(item.id, 1))}
                      >
                        锁定1件炼化
                      </button>
                      <button
                        type="button"
                        className={BTN}
                        disabled={busy !== null}
                        onClick={() =>
                          void run(`enchant-${item.id}`, () => wp10EquipmentApi.enchantEquipment(item.id))
                        }
                      >
                        附魔 +{item.enhanceLevel + 1}
                      </button>
                      <button
                        type="button"
                        className={BTN}
                        disabled={busy !== null || !heroId}
                        onClick={() =>
                          void run(`equip-${item.id}`, () =>
                            wp10EquipmentApi.equipEquipment(item.id, item.equippedHeroId ? null : heroId),
                          )
                        }
                      >
                        {item.equippedHeroId ? '卸下' : '穿戴'}
                      </button>
                      {!item.equippedHeroId ? (
                        <button
                          type="button"
                          className={BTN}
                          disabled={busy !== null}
                          onClick={() =>
                            void run(`exchange-${item.id}`, () => wp10EquipmentApi.forgeExchange(item.id))
                          }
                        >
                          玄铁兑换
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
            <div className={`${CARD} flex flex-wrap items-center gap-2`} data-testid="wp10-enchant-dig-harvest">
              <span className="text-[11px] text-[#a9b8cf]">
                挖矿：灵石镐扣铜钱 / 金龙镐扣元宝，累计次数命中里程碑发强化石。
              </span>
              <span className={`text-[11px] ${NUM} text-[#cfe0f6]`}>
                灵石镐 {state.enchant.sliverPick} 次 · 金龙镐 {state.enchant.goldPickTimes} 次 · 采灵{' '}
                {state.enchant.digCount} 次
              </span>
              <button
                type="button"
                className={BTN_PRIMARY}
                disabled={busy !== null || state.enchant.dragonProtectPending}
                onClick={() => void run('enchant-dig-sliver', () => wp10EquipmentApi.enchantDig('sliver'))}
              >
                灵石镐挖矿
              </button>
              <button
                type="button"
                className={BTN}
                disabled={busy !== null || state.enchant.dragonProtectPending}
                onClick={() => void run('enchant-dig-gold', () => wp10EquipmentApi.enchantDig('gold'))}
              >
                金龙镐挖矿
              </button>
              <button
                type="button"
                className={BTN}
                disabled={busy !== null || state.enchant.buySilverPick >= state.enchant.buySilverLimit}
                onClick={() => void run('enchant-buy-silver', () => wp10EquipmentApi.enchantBuySilverPick())}
              >
                购买灵石镐（{state.enchant.buySilverPick}/{state.enchant.buySilverLimit}）
              </button>
              {state.enchant.dragonProtectPending ? (
                <div
                  className="mt-1 flex w-full flex-wrap items-center gap-2 rounded border border-[#c9a252]/60 bg-[#2a1f10]/80 px-2.5 py-1.5"
                  data-testid="wp10-enchant-dragon-protect"
                >
                  <span className="text-[11px] text-[#f4d88a]">
                    命中龙脉（当前翻倍层数 {state.enchant.enchantDouble}），请先选择保护龙脉或放弃翻倍后再继续挖矿：
                  </span>
                  <button
                    type="button"
                    className={BTN_PRIMARY}
                    disabled={busy !== null}
                    onClick={() => void run('enchant-dragon-protect-yes', () => wp10EquipmentApi.enchantDragonProtect(true))}
                  >
                    保护龙脉
                  </button>
                  <button
                    type="button"
                    className={BTN}
                    disabled={busy !== null}
                    onClick={() => void run('enchant-dragon-protect-no', () => wp10EquipmentApi.enchantDragonProtect(false))}
                  >
                    放弃保护
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        ) : null}

        {catalog && state && tab === 'sets' ? (
          <div className="flex flex-col gap-2" data-testid="wp10-tab-sets">
            <p className="text-[11px] text-[#a9b8cf]">
              同一武将穿戴同一套装 4 件后激活；「英雄意志」在战斗中首次受到致命伤害时保留 1 HP（每场限 1 次）。
            </p>
            {(setsInfo?.sets ?? []).map((set) => (
              <Wp10SetCard
                key={set.setId}
                set={set}
                equippedCount={setsInfo?.equippedCountBySet[String(set.setId)] ?? 0}
                activeHeroIds={activeHeroCounts[set.setId] ?? []}
              />
            ))}
            <div className={CARD}>
              <div className="text-[12px] font-semibold text-[#f4e1b0]">160 特技池</div>
              <p className="mt-1 text-[11px] text-[#b9c6da]">
                共 {catalog.equipment.specialitys.length} 条原版特技权重；炼化突破时按装备类型权重随机觉醒，
                已穿戴特技会随武将一并进入 WP10 加成聚合。
              </p>
            </div>
          </div>
        ) : null}

        {catalog && state && tab === 'amulet' ? (
          <div className="flex flex-col gap-2" data-testid="wp10-tab-amulet">
            <div className={`${CARD} flex flex-wrap items-end gap-2`}>
              <div className="flex min-w-[200px] flex-col gap-1 text-[12px] text-[#a9b8cf]">
                <span>护符兑换模板</span>
                <SelectMenu
                  ariaLabel="护符兑换模板"
                  value={amuletTemplateId}
                  onChange={setAmuletTemplateId}
                  options={catalog.amulet.templates.map((template) => ({
                    value: String(template.id),
                    label: `#${template.id} ${template.name ?? `护符${template.id}`}（${template.socket} 槽）`,
                  }))}
                />
              </div>
              <button
                type="button"
                className={BTN_PRIMARY}
                disabled={busy !== null}
                onClick={() =>
                  void run('amulet-exchange', () =>
                    wp10EquipmentApi.exchangeAmulet(Number(amuletTemplateId)),
                  )
                }
              >
                兑换护符
              </button>
              {renderMatBadge('amulet', '护符工具', state.materials.amulet ?? 0)}
              <label className="flex items-center gap-1.5 text-[11px] text-[#a9b8cf]">
                目标武将
                <HeroIdSelect heroes={heroes} value={heroId} onChange={setHeroId} allowEmpty />
              </label>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {state.amulets.map((amulet: Wp10AmuletView) => (
                <div key={amulet.id} className={CARD}>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2 text-[12px] font-semibold text-[#f4e1b0]">
                      <img
                        src={getWp10AmuletIconUrl(
                          amulet.quality,
                          amuletSocketByTemplate.get(amulet.templateId) ?? amulet.rank,
                        )}
                        alt=""
                        className="h-9 w-9 shrink-0 rounded-md border border-[#d9b96f]/30 bg-ink-950/60 object-contain p-0.5"
                        loading="lazy"
                      />
                      <span className="truncate">{amulet.name}</span>
                    </div>
                    <span className={`text-[11px] ${NUM} text-[#cfe0f6]`}>
                      {amulet.rankName} · 槽 {amulet.socketOpens}/{amulet.maxSockets}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-1.5 text-[11px] text-[#b9c6da]">
                    <span className="rounded bg-white/[0.06] px-1.5 py-0.5">神铸 {amulet.forgeCount} 次</span>
                    <span className="rounded bg-white/[0.06] px-1.5 py-0.5">
                      宝石 {amulet.socketedGemIds.length} 颗
                    </span>
                    <span className="rounded bg-white/[0.06] px-1.5 py-0.5">{heroLabel(amulet.equippedHeroId)}</span>
                    {amulet.activeGemSuitId ? (
                      <span className="rounded bg-[#8fe0c0]/15 px-1.5 py-0.5 text-[#9fe9cd]">
                        宝石套装 {amulet.activeGemSuitId}
                      </span>
                    ) : null}
                    {amulet.specialEffectIds.length > 0 ? (
                      <span className="rounded bg-white/[0.06] px-1.5 py-0.5">
                        特效 {amulet.specialEffectIds.join('/')}
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      className={BTN_PRIMARY}
                      disabled={busy !== null}
                      onClick={() => void run(`amulet-slot-${amulet.id}`, () => wp10EquipmentApi.amuletSlotOpen(amulet.id))}
                    >
                      开槽
                    </button>
                    <button
                      type="button"
                      className={BTN_PRIMARY}
                      disabled={busy !== null}
                      onClick={() => void run(`amulet-forge-${amulet.id}`, () => wp10EquipmentApi.amuletForge(amulet.id))}
                    >
                      神铸升阶
                    </button>
                    <button
                      type="button"
                      className={BTN}
                      disabled={busy !== null || !heroId}
                      onClick={() => void run(`amulet-swap-${amulet.id}`, () => wp10EquipmentApi.amuletSwap(amulet.id, heroId))}
                    >
                      换给所选武将
                    </button>
                    <button
                      type="button"
                      className={BTN}
                      disabled={busy !== null || !heroId}
                      onClick={() =>
                        void run(`amulet-equip-${amulet.id}`, () =>
                          wp10EquipmentApi.amuletEquip(amulet.id, amulet.equippedHeroId ? null : heroId),
                        )
                      }
                    >
                      {amulet.equippedHeroId ? '卸下' : '装备'}
                    </button>
                    <button
                      type="button"
                      className={BTN}
                      disabled={busy !== null || amulet.equippedHeroId !== null}
                      onClick={() =>
                        void run(`amulet-dis-${amulet.id}`, () => wp10EquipmentApi.amuletDisassemble(amulet.id))
                      }
                    >
                      拆解
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {catalog && state && tab === 'artifact' ? (
          <div className="flex flex-col gap-2" data-testid="wp10-tab-artifact">
            <div className={`${CARD} flex flex-wrap items-end gap-2`}>
              <div className="flex min-w-[200px] flex-col gap-1 text-[12px] text-[#a9b8cf]">
                <span>法宝兑换模板</span>
                <SelectMenu
                  ariaLabel="法宝兑换模板"
                  value={artifactTemplateId}
                  onChange={setArtifactTemplateId}
                  options={catalog.artifact.templates.map((template) => ({
                    value: String(template.idartifact_template),
                    label: `#${template.idartifact_template} ${
                      catalog.artifact.forgeInfos.find(
                        (info) => info.idartifact_template === template.idartifact_template,
                      )?.name ?? '法宝'
                    }`,
                  }))}
                />
              </div>
              <button
                type="button"
                className={BTN_PRIMARY}
                disabled={busy !== null}
                onClick={() =>
                  void run('artifact-exchange', () =>
                    wp10EquipmentApi.exchangeArtifact(Number(artifactTemplateId)),
                  )
                }
              >
                兑换法宝
              </button>
              <button
                type="button"
                className={BTN}
                disabled={busy !== null}
                onClick={() =>
                  void run('artifact-material-buy', () => wp10EquipmentApi.artifactMaterialExchange(1))
                }
              >
                兑换法宝精魄 ×1
              </button>
              {renderMatBadge('relic', '法宝精魄', state.materials.relic ?? 0)}
              <span className="text-[11px] text-[#a9b8cf]">
                最高 {catalog.artifact.upgradeAdvanceds.length} 级 · 制衡元宝{' '}
                {catalog.artifact.zhihengs[0]?.gold ?? 0} · 冷却 {catalog.artifact.zhihengs[0]?.time ?? 0} 小时
              </span>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {state.artifacts.map((artifact: Wp10ArtifactView) => {
                const others = state.artifacts.filter((entry) => entry.id !== artifact.id);
                return (
                  <div key={artifact.id} className={CARD}>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2 text-[12px] font-semibold text-[#f4e1b0]">
                        <img
                          src={getWp10ArtifactIconUrl(artifactIconByTemplate.get(artifact.templateId))}
                          alt=""
                          className="h-9 w-9 shrink-0 rounded-md border border-[#d9b96f]/30 bg-ink-950/60 object-contain p-0.5"
                          loading="lazy"
                        />
                        <span className="truncate">{artifact.name}</span>
                      </div>
                      <span className={`text-[11px] ${NUM} text-[#cfe0f6]`}>
                        Lv.{artifact.level}/{artifact.maxLevel}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-1.5 text-[11px] text-[#b9c6da]">
                      <span className="rounded bg-white/[0.06] px-1.5 py-0.5">
                        经验 {artifact.exp}/{artifact.nextLevelExp}
                      </span>
                      <span className="rounded bg-white/[0.06] px-1.5 py-0.5">{heroLabel(artifact.equippedHeroId)}</span>
                      <span className="rounded bg-white/[0.06] px-1.5 py-0.5">继承 {artifact.inheritCount} 次</span>
                      <span className="rounded bg-white/[0.06] px-1.5 py-0.5">制衡 {artifact.zhihengCount} 次</span>
                      <span className={`rounded bg-white/[0.06] px-1.5 py-0.5 ${NUM}`}>
                        锻造 {artifact.forgeLevel}
                      </span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        className={BTN_PRIMARY}
                        disabled={busy !== null}
                        onClick={() =>
                          void run(`artifact-up-${artifact.id}`, () => wp10EquipmentApi.artifactUpgrade(artifact.id))
                        }
                      >
                        升级
                      </button>
                      <button
                        type="button"
                        className={BTN}
                        disabled={busy !== null || artifact.level <= 1}
                        onClick={() => setArtifactDownTargetId(artifact.id)}
                      >
                        降级
                      </button>
                      <button
                        type="button"
                        className={BTN}
                        disabled={busy !== null}
                        onClick={() =>
                          void run(`artifact-zh-${artifact.id}`, () => wp10EquipmentApi.artifactZhiheng(artifact.id))
                        }
                      >
                        制衡重铸
                      </button>
                      <button
                        type="button"
                        className={BTN}
                        disabled={busy !== null}
                        onClick={() =>
                          void run(`artifact-forge-${artifact.id}`, () => wp10EquipmentApi.artifactForge(artifact.id))
                        }
                      >
                        锻造
                      </button>
                      <button
                        type="button"
                        className={BTN}
                        disabled={busy !== null || !heroId}
                        onClick={() =>
                          void run(`artifact-equip-${artifact.id}`, () =>
                            wp10EquipmentApi.artifactEquip(artifact.id, artifact.equippedHeroId ? null : heroId),
                          )
                        }
                      >
                        {artifact.equippedHeroId ? '卸下' : '装备'}
                      </button>
                    </div>
                    {others.length > 0 ? (
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#a9b8cf]">
                        <span>继承自</span>
                        <SelectMenu
                          ariaLabel="选择继承源法宝"
                          value={inheritSourceByTarget[artifact.id] ?? others[0]!.id}
                          onChange={(val) =>
                            setInheritSourceByTarget((prev) => ({
                              ...prev,
                              [artifact.id]: val,
                            }))
                          }
                          className="min-w-[160px]"
                          options={others.map((other) => ({
                            value: other.id,
                            label: `${other.name} Lv.${other.level}`,
                          }))}
                        />
                        <button
                          type="button"
                          className={BTN}
                          disabled={busy !== null}
                          onClick={() =>
                            void run(`artifact-inherit-${artifact.id}`, () =>
                              wp10EquipmentApi.artifactInherit(
                                artifact.id,
                                inheritSourceByTarget[artifact.id] ?? others[0]!.id,
                              ),
                            )
                          }
                        >
                          继承
                        </button>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}

        {catalog && state && tab === 'gem' ? (
          <div className="flex flex-col gap-2" data-testid="wp10-tab-gem">
            <div className={`${CARD} flex flex-wrap items-end gap-2`}>
              <div className="flex min-w-[180px] flex-col gap-1 text-[12px] text-[#a9b8cf]">
                <span>目标护符</span>
                <SelectMenu
                  ariaLabel="选择目标护符"
                  value={gemAmuletId}
                  onChange={setGemAmuletId}
                  options={state.amulets.map((amulet) => ({
                    value: amulet.id,
                    label: `${amulet.name}（已开 ${amulet.socketOpens} 槽）`,
                  }))}
                />
              </div>
              <div className="flex min-w-[120px] flex-col gap-1 text-[12px] text-[#a9b8cf]">
                <span>宝石槽位</span>
                <SelectMenu
                  ariaLabel="选择宝石槽位"
                  value={String(gemSocketIndex)}
                  onChange={(val) => setGemSocketIndex(Number(val))}
                  options={Array.from({ length: 12 }, (_, index) => ({
                    value: String(index),
                    label: `槽位 ${index + 1}`,
                  }))}
                />
              </div>
              <label className="flex flex-col gap-1 text-[11px] text-[#a9b8cf]">
                宝石套装 ID
                <input
                  className={`${INPUT} w-24`}
                  value={gemSuitId}
                  onChange={(event) => setGemSuitId(event.target.value)}
                />
              </label>
              <button
                type="button"
                className={BTN_PRIMARY}
                disabled={busy !== null || !gemAmuletId}
                onClick={() =>
                  void run('gem-suit', () => wp10EquipmentApi.activateGemSuit(gemAmuletId, gemSuitId || null))
                }
              >
                激活宝石套装
              </button>
              <button
                type="button"
                className={BTN}
                disabled={busy !== null || !gemAmuletId}
                onClick={() => void run('gem-suit-off', () => wp10EquipmentApi.activateGemSuit(gemAmuletId, null))}
              >
                取消激活
              </button>
              <div className="flex min-w-[124px] flex-col gap-1 text-[12px] text-[#a9b8cf]">
                <span>合成宝石品质</span>
                <SelectMenu
                  ariaLabel="选择合成宝石品质"
                  value={String(gemSynthQuality)}
                  onChange={(val) => setGemSynthQuality(Number(val))}
                  options={[2, 3, 4, 5].map((quality) => ({
                    value: String(quality),
                    label: `品质 ${quality}`,
                  }))}
                />
              </div>
              <button
                type="button"
                className={BTN_PRIMARY}
                disabled={busy !== null}
                onClick={() => void run('gem-synthesize', () => wp10EquipmentApi.synthesizeGem(gemSynthQuality))}
              >
                合成宝石
              </button>
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#cfe0f6]">
                {renderMatBadge('gem_essence', '宝石精华', state.materials.gem_essence ?? 0)}
                {renderMatBadge('gem_shard', '宝石碎片', state.materials.gem_shard ?? 0)}
              </div>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {state.gems.map((gem: Wp10GemView) => (
                <div key={gem.id} className={CARD}>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2 text-[12px] font-semibold text-[#f4e1b0]">
                      <img
                        src={getWp10GemIconUrl(gem.quality, gem.templateId)}
                        alt=""
                        className="h-8 w-8 shrink-0 rounded-md border border-[#d9b96f]/30 bg-ink-950/60 object-contain p-0.5"
                        loading="lazy"
                      />
                      <span className="truncate">
                        {gem.name} #{gem.templateId}
                      </span>
                    </div>
                    <span className={`text-[11px] ${NUM} text-[#cfe0f6]`}>
                      Lv.{gem.level}/{gem.maxLevel}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-1.5 text-[11px] text-[#b9c6da]">
                    <span className="rounded bg-white/[0.06] px-1.5 py-0.5">品质 {gem.quality}</span>
                    <span className={`rounded bg-white/[0.06] px-1.5 py-0.5 ${NUM}`}>
                      经验 {gem.exp}/{gem.nextLevelExp}
                    </span>
                    <span className="rounded bg-white/[0.06] px-1.5 py-0.5">
                      {gem.equippedAmuletId ? `已镶嵌 · 槽 ${(gem.socketIndex ?? 0) + 1}` : '未镶嵌'}
                    </span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      className={BTN_PRIMARY}
                      disabled={busy !== null}
                      onClick={() => void run(`gem-train-${gem.id}`, () => wp10EquipmentApi.gemTrain(gem.id))}
                    >
                      培养
                    </button>
                    <button
                      type="button"
                      className={BTN}
                      disabled={busy !== null || !gemAmuletId}
                      onClick={() =>
                        void run(`gem-swap-${gem.id}`, () =>
                          wp10EquipmentApi.gemSwap(gem.id, gemAmuletId, gemSocketIndex),
                        )
                      }
                    >
                      镶嵌/替换
                    </button>
                    <button
                      type="button"
                      className={BTN}
                      disabled={busy !== null || !gem.equippedAmuletId}
                      onClick={() => void run(`gem-unload-${gem.id}`, () => wp10EquipmentApi.gemUnload(gem.id))}
                    >
                      卸下
                    </button>
                    {gem.color === WP10_ORANGE_GEM_COLOR ? (
                      <button
                        type="button"
                        className={BTN}
                        disabled={busy !== null}
                        onClick={() => setOrangeGemTargetId(gem.id)}
                      >
                        摘除
                      </button>
                    ) : (
                      <button
                        type="button"
                        className={BTN}
                        disabled={busy !== null || Boolean(gem.equippedAmuletId)}
                        onClick={() =>
                          void run(`gem-dis-${gem.id}`, () => wp10EquipmentApi.gemDisassemble(gem.id))
                        }
                      >
                        拆解
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {catalog && state && tab === 'rune' ? (
          <div className="flex flex-col gap-2" data-testid="wp10-tab-rune">
            <div className={`${CARD} flex flex-wrap items-end gap-2`}>
              <label className="flex flex-col gap-1 text-[11px] text-[#a9b8cf]">
                装配武将
                <HeroIdSelect heroes={heroes} value={heroId} onChange={setHeroId} />
              </label>
              <div className="flex min-w-[124px] flex-col gap-1 text-[12px] text-[#a9b8cf]">
                <span>装配槽位</span>
                <SelectMenu
                  ariaLabel="选择装配槽位"
                  value={String(runeSlotIndex)}
                  onChange={(val) => setRuneSlotIndex(Number(val))}
                  options={Array.from({ length: 8 }, (_, index) => ({
                    value: String(index),
                    label: `符位 ${index + 1}`,
                  }))}
                />
              </div>
              <div className="flex min-w-[124px] flex-col gap-1 text-[12px] text-[#a9b8cf]">
                <span>快速升级目标阶</span>
                <SelectMenu
                  ariaLabel="选择快速升级目标阶"
                  value={String(runeTargetRank)}
                  onChange={(val) => setRuneTargetRank(Number(val))}
                  options={Array.from({ length: 9 }, (_, index) => {
                    const rank = index + 2;
                    return { value: String(rank), label: `${rank} 阶` };
                  })}
                />
              </div>
              <div className="flex min-w-[124px] flex-col gap-1 text-[12px] text-[#a9b8cf]">
                <span>兑换符石类型</span>
                <SelectMenu
                  ariaLabel="选择兑换符石类型"
                  value={String(runeExchangeType)}
                  onChange={(val) => setRuneExchangeType(Number(val))}
                  options={Array.from({ length: 9 }, (_, index) => ({
                    value: String(index + 1),
                    label: `${index + 1} 类符石`,
                  }))}
                />
              </div>
              <button
                type="button"
                className={BTN_PRIMARY}
                disabled={busy !== null}
                onClick={() => void run('rune-exchange', () => wp10EquipmentApi.exchangeRune(runeExchangeType))}
              >
                兑换符石
              </button>
              <button
                type="button"
                className={BTN}
                disabled={busy !== null}
                onClick={() =>
                  void run('rune-slot-open', () => wp10EquipmentApi.openRuneSlot(6 + state.runeSlots.length))
                }
              >
                开启下一符位（{6 + state.runeSlots.length + 1} 号）
              </button>
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#cfe0f6]">
                {renderMatBadge('rune1', '符石碎片', state.materials.rune1 ?? 0)}
                <span className="rounded bg-white/[0.06] px-1.5 py-0.5">扩展符位 {state.runeSlots.length}/2</span>
              </div>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {state.runes.map((rune: Wp10RuneView) => {
                const materials = state.runes.filter(
                  (other) =>
                    other.id !== rune.id && other.runeType === rune.runeType && other.rank === rune.rank,
                );
                return (
                  <div key={rune.id} className={CARD}>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2 text-[12px] font-semibold text-[#f4e1b0]">
                        <img
                          src={getWp10RuneIconUrl(rune.templateId)}
                          alt=""
                          className="h-8 w-8 shrink-0 rounded-md border border-[#d9b96f]/30 bg-ink-950/60 object-contain p-0.5"
                          loading="lazy"
                        />
                        <span className="truncate">
                          符石 {rune.runeType} 类 · {rune.rank} 阶
                        </span>
                      </div>
                      <span className="text-[11px] text-[#cfe0f6]">模板 #{rune.templateId}</span>
                    </div>
                    <div className="mt-1 text-[11px] text-[#b9c6da]">
                      {rune.equippedHeroId
                        ? `已装配：${heroLabel(rune.equippedHeroId)} · 符位 ${(rune.slotIndex ?? 0) + 1}`
                        : '未装配'}
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        className={BTN_PRIMARY}
                        disabled={busy !== null || rune.equippedHeroId !== null || !heroId}
                        onClick={() =>
                          void run(`rune-equip-${rune.id}`, () =>
                            wp10EquipmentApi.runeEquip(rune.id, heroId, runeSlotIndex),
                          )
                        }
                      >
                        装配
                      </button>
                      <button
                        type="button"
                        className={BTN}
                        disabled={busy !== null || !rune.equippedHeroId}
                        onClick={() => void run(`rune-unequip-${rune.id}`, () => wp10EquipmentApi.runeUnequip(rune.id))}
                      >
                        卸载
                      </button>
                      <button
                        type="button"
                        className={BTN}
                        disabled={busy !== null || runeTargetRank <= rune.rank}
                        onClick={() =>
                          void run(`rune-up-${rune.id}`, () =>
                            wp10EquipmentApi.runeRapidUp(rune.id, runeTargetRank),
                          )
                        }
                      >
                        快速升级
                      </button>
                    </div>
                    {materials.length > 0 ? (
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#a9b8cf]">
                        <span>合成材料</span>
                        <SelectMenu
                          ariaLabel="选择符石合成材料"
                          value={runeMaterialByPrimary[rune.id] ?? materials[0]!.id}
                          onChange={(val) =>
                            setRuneMaterialByPrimary((prev) => ({
                              ...prev,
                              [rune.id]: val,
                            }))
                          }
                          className="min-w-[160px]"
                          options={materials.map((material) => ({
                            value: material.id,
                            label: `${material.name} #${material.templateId}`,
                          }))}
                        />
                        <button
                          type="button"
                          className={BTN}
                          disabled={busy !== null || rune.equippedHeroId !== null}
                          onClick={() =>
                            void run(`rune-fuse-${rune.id}`, () =>
                              wp10EquipmentApi.runeFuse(rune.id, runeMaterialByPrimary[rune.id] ?? materials[0]!.id),
                            )
                          }
                        >
                          二合一
                        </button>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}

        {catalog && state && tab === 'tech' ? (
          <div className="flex flex-col gap-2" data-testid="wp10-tab-tech">
            <div className={`${CARD} flex flex-wrap items-center justify-between gap-2`}>
              <div className="flex flex-wrap items-center gap-1.5">
                {(branches?.branches ?? []).map((branch) => (
                  <button
                    key={branch.branch}
                    type="button"
                    aria-pressed={techBranch === branch.branch}
                    className={techBranch === branch.branch ? BTN_PRIMARY : BTN}
                    onClick={() => void openTechBranch(branch.branch)}
                  >
                    {branch.label}（{branch.nodeCount} 节点）
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#c9d4e5]">
                <span className={`${NUM}`}>
                  已研究 {state.techTotalLevels} 级 · 队列 {state.techQueue.length}/{state.techQueueSlots}
                </span>
                <button
                  type="button"
                  className={BTN}
                  disabled={busy !== null}
                  onClick={() => void run('tech-queue-buy', () => wp10EquipmentApi.techQueueBuy())}
                >
                  队列槽位 +1
                </button>
                <button
                  type="button"
                  className={BTN}
                  disabled={busy !== null || state.techQueue.length === 0}
                  onClick={() => void run('tech-cd-clear', () => wp10EquipmentApi.techCdClear())}
                >
                  立即完成研究
                </button>
              </div>
            </div>
            {state.techQueue.length > 0 ? (
              <div className={`${CARD} text-[11px] text-[#cfe0f6]`}>
                {state.techQueue.map((entry) => (
                  <div key={`${entry.nodeId}:${entry.targetLevel}`} className={`${NUM}`}>
                    排队中：星脉 {entry.nodeId} → Lv.{entry.targetLevel}，预计完成{' '}
                    {new Date(entry.finishAt).toLocaleTimeString('zh-CN', { hour12: false })}
                  </div>
                ))}
              </div>
            ) : null}
            <div className="flex items-center justify-between text-[11px] text-[#93a4bd]">
              <span>
                当前星系分支 {techBranch ?? '—'} · 已展示 {techNodes.length}/{techTotal} 项秘术
              </span>
              <span>每级研习即时加成全体上阵武将属性</span>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {techNodes.map((node) => (
                <Wp10TechNodeCard
                  key={node.id}
                  node={node}
                  busy={busy !== null || techLoading}
                  locked={false}
                  onUp={(target, queue) =>
                    void run(`tech-${queue ? 'queue' : 'up'}-${target.id}`, () =>
                      wp10EquipmentApi.techNodeUp(target.id, queue),
                    )
                  }
                />
              ))}
            </div>
            {techBranch !== null && techOffset < techTotal ? (
              <button
                type="button"
                className={BTN_PRIMARY}
                disabled={techLoading}
                onClick={() => void loadTechPage(techBranch, techOffset)}
              >
                <ChevronDown size={13} className="mr-1 inline" aria-hidden="true" />
                {techLoading ? '加载中…' : `加载更多（剩余 ${techTotal - techOffset}）`}
              </button>
            ) : null}
          </div>
        ) : null}
      </main>

      {artifactDownTarget && artifactDownQuote ? (
        <div
          className="absolute inset-0 z-20 flex items-center justify-center bg-black/60 p-3"
          data-testid="wp10-artifact-downgrade-dialog"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="法宝降级"
            className="w-full max-w-[420px] rounded-xl border border-[#d9b96f]/40 bg-[#0d1930] p-3 text-[#eef2f8] shadow-2xl"
          >
            <h3 className="text-[13px] font-semibold text-[#f2d58f]">
              法宝降级 · {artifactDownTarget.name} Lv.{artifactDownTarget.level} → Lv.1
            </h3>
            <p className="mt-1 text-[11px] leading-relaxed text-[#a9b8cf]">
              原版规则：降级后等级重置为 1 级；免费仅返还累计消耗材料的 {artifactFreePercent}%，消耗{' '}
              {artifactDownQuote.goldCost} 元宝可返还 {artifactPaidPercent}%。
            </p>
            <div className="mt-2 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-white/[0.04] p-2">
                <div className="text-[11px] text-[#c9d4e5]">
                  <div className="font-semibold text-[#e8eef8]">免费降级（{artifactFreePercent}%）</div>
                  <div className={NUM}>
                    返还 铜钱 {artifactDownQuote.freeCopper} · 灵石 {artifactDownQuote.freeSpirit}
                  </div>
                </div>
                <button
                  type="button"
                  className={BTN}
                  disabled={busy !== null}
                  data-testid="wp10-artifact-downgrade-free"
                  onClick={() => {
                    const id = artifactDownTarget.id;
                    setArtifactDownTargetId(null);
                    void run(`artifact-down-${id}`, () => wp10EquipmentApi.artifactDowngrade(id, false));
                  }}
                >
                  免费降级
                </button>
              </div>
              <div className="flex items-center justify-between gap-2 rounded-lg border border-[#d9b96f]/30 bg-[#d9b96f]/[0.08] p-2">
                <div className="text-[11px] text-[#c9d4e5]">
                  <div className="font-semibold text-[#ffe9b8]">元宝降级（{artifactPaidPercent}%）</div>
                  <div className={NUM}>
                    返还 铜钱 {artifactDownQuote.paidCopper} · 灵石 {artifactDownQuote.paidSpirit} · 消耗{' '}
                    {artifactDownQuote.goldCost} 元宝
                  </div>
                </div>
                <button
                  type="button"
                  className={BTN_PRIMARY}
                  disabled={busy !== null || (snapshot?.player.gold ?? 0) < artifactDownQuote.goldCost}
                  data-testid="wp10-artifact-downgrade-paid"
                  onClick={() => {
                    const id = artifactDownTarget.id;
                    setArtifactDownTargetId(null);
                    void run(`artifact-down-${id}`, () => wp10EquipmentApi.artifactDowngrade(id, true));
                  }}
                >
                  {(snapshot?.player.gold ?? 0) < artifactDownQuote.goldCost
                    ? `元宝不足（需 ${artifactDownQuote.goldCost}）`
                    : `元宝降级（${artifactDownQuote.goldCost} 元宝）`}
                </button>
              </div>
            </div>
            <div className="mt-3 flex justify-end">
              <button type="button" className={BTN} onClick={() => setArtifactDownTargetId(null)}>
                取消
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {orangeGemTarget && orangeGemFreeQuote && orangeGemPaidQuote && catalog ? (
        <div
          className="absolute inset-0 z-20 flex items-center justify-center bg-black/60 p-3"
          data-testid="wp10-orange-remove-dialog"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="橙宝石摘除"
            className="w-full max-w-[420px] rounded-xl border border-[#d9b96f]/40 bg-[#0d1930] p-3 text-[#eef2f8] shadow-2xl"
          >
            <h3 className="text-[13px] font-semibold text-[#f2d58f]">
              橙宝石摘除 · {orangeGemTarget.name} Lv.{orangeGemTarget.level}
            </h3>
            <p className="mt-1 text-[11px] leading-relaxed text-[#a9b8cf]">
              原版规则：背包内未镶嵌的煌彩宝石多于 8 颗（≥ {catalog.gem.orangeRemove.minOwnedCount}{' '}
              颗）才可摘除；免费按成长值 ×{catalog.gem.orangeRemove.freeShardRate} 返还宝石碎片，消耗{' '}
              {catalog.gem.orangeRemove.goldCost} 元宝按成长值 ×{catalog.gem.orangeRemove.paidShardRate}{' '}
              返还。
            </p>
            <p className={`mt-1 text-[11px] text-[#c9d4e5] ${NUM}`}>
              成长值 {orangeGemFreeQuote.growValue} · 未镶嵌煌彩宝石 {orangeGemOwnedCount} /{' '}
              {catalog.gem.orangeRemove.minOwnedCount}
            </p>
            {orangeGemBlockedReason ? (
              <p className="mt-1 text-[11px] text-[#f3b7a8]">{orangeGemBlockedReason}</p>
            ) : null}
            <div className="mt-2 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-white/[0.04] p-2">
                <div className="text-[11px] text-[#c9d4e5]">
                  <div className="font-semibold text-[#e8eef8]">免费摘除</div>
                  <div className={NUM}>返还 宝石碎片 ×{orangeGemFreeQuote.shards}</div>
                </div>
                <button
                  type="button"
                  className={BTN}
                  disabled={busy !== null || Boolean(orangeGemBlockedReason)}
                  data-testid="wp10-orange-remove-free"
                  onClick={() => {
                    const id = orangeGemTarget.id;
                    setOrangeGemTargetId(null);
                    void run(`gem-orange-${id}`, () => wp10EquipmentApi.gemRemoveOrange(id, false));
                  }}
                >
                  免费摘除
                </button>
              </div>
              <div className="flex items-center justify-between gap-2 rounded-lg border border-[#d9b96f]/30 bg-[#d9b96f]/[0.08] p-2">
                <div className="text-[11px] text-[#c9d4e5]">
                  <div className="font-semibold text-[#ffe9b8]">元宝摘除</div>
                  <div className={NUM}>
                    消耗 {orangeGemPaidQuote.goldCost} 元宝 · 返还 宝石碎片 ×{orangeGemPaidQuote.shards}
                  </div>
                </div>
                <button
                  type="button"
                  className={BTN_PRIMARY}
                  disabled={
                    busy !== null ||
                    Boolean(orangeGemBlockedReason) ||
                    (orangeGemPaidQuote.goldCost > 0 &&
                      (snapshot?.player.gold ?? 0) < orangeGemPaidQuote.goldCost)
                  }
                  data-testid="wp10-orange-remove-paid"
                  onClick={() => {
                    const id = orangeGemTarget.id;
                    setOrangeGemTargetId(null);
                    void run(`gem-orange-${id}`, () => wp10EquipmentApi.gemRemoveOrange(id, true));
                  }}
                >
                  {orangeGemPaidQuote.goldCost > 0 &&
                  (snapshot?.player.gold ?? 0) < orangeGemPaidQuote.goldCost
                    ? `元宝不足（需 ${orangeGemPaidQuote.goldCost}）`
                    : `元宝摘除（${orangeGemPaidQuote.goldCost} 元宝）`}
                </button>
              </div>
            </div>
            <div className="mt-3 flex justify-end">
              <button type="button" className={BTN} onClick={() => setOrangeGemTargetId(null)}>
                取消
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/**
 * 审计 P1-4：炼器阁/神铸科技受 GAMEPLAY_UNLOCK_RULES['wp10-equipment-tech']（Lv.25）硬锁约束。
 * 未达门槛时只渲染解锁等级提示，不挂载内部请求（catalog/state/forge/tech 等），避免撞 403。
 */
export function Wp10EquipmentPanel({ playerLevel }: { playerLevel?: number | null } = {}) {
  return (
    <FeatureGate feature="wp10-equipment-tech" playerLevel={playerLevel}>
      <Wp10EquipmentPanelBody />
    </FeatureGate>
  );
}
