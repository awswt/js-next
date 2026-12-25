import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { z } from 'zod';
import { Backpack, PlusCircle, RefreshCw, Search, Shield, Sparkles, Swords } from 'lucide-react';
import type { EquipmentInstanceState, InventoryViewResponse, Wp7DepotStateResponse } from '@js/shared';
import {
  getHeroAvatarUrl,
  getHeroPortraitUrlForTier,
  getUnlockedAscensionTier,
} from '../../assets/hero-visuals';
import { resolveHeroVisualId, useHeroGenderStore } from '../../stores/hero-gender-store';
import { usePlayerStore } from '../../stores/player-store';
import { useUiStore } from '../../stores/ui-store';
import { apiRequest } from '../../net/http';
import { phase5Api, type InventorySortBy } from '../../net/phase5-api';
import { wp7ShopApi } from '../../net/wp7-shop-api';
import { formatNumber } from '../../lib/format';
import { getItemIconUrl } from '../../lib/p7-assets';
import {
  ITEM_QUALITY_NAME_COLOR,
  ItemSlot,
  SealButton,
  StageShell,
  StatLine,
  ToggleSwitch,
  type ItemQuality,
  type StageTab,
} from '../kit';
import { FOCUS_RING } from '../lib/styles';

const TABS: readonly StageTab[] = [
  { key: 'equip', label: '装备强化' },
  { key: 'bag', label: '行囊整理' },
  { key: 'codex', label: '物品图鉴' },
];

const ItemCodexEntrySchema = z.object({
  id: z.string(),
  name: z.string(),
  category: z.string(),
  quality: z.string(),
  slot: z.string().nullable().optional(),
  basePrice: z.number().optional(),
  icon: z.string().optional(),
  description: z.string().optional(),
  source: z.string().optional(),
});

const ItemCodexResponseSchema = z.object({
  summary: z.object({
    total: z.number(),
    equipment: z.number(),
    material: z.number(),
    consumable: z.number(),
    treasure: z.number(),
    gemRune: z.number(),
  }),
  items: z.array(ItemCodexEntrySchema),
});

type ItemCodexEntry = z.infer<typeof ItemCodexEntrySchema>;
type ItemCodexData = z.infer<typeof ItemCodexResponseSchema>;

const CATEGORY_LABEL: Record<string, string> = {
  ALL: '全部',
  EQUIPMENT: '装备',
  MATERIAL: '材料',
  TREASURE: '珍宝',
  CONSUMABLE: '消耗',
  GEM_RUNE: '玉符·符石',
};

const CODEX_CATEGORIES = ['ALL', 'EQUIPMENT', 'MATERIAL', 'TREASURE', 'CONSUMABLE', 'GEM_RUNE'] as const;
const SLOTS = ['WEAPON', 'ARMOR', 'ACCESSORY', 'MOUNT'] as const;
type EquipmentSlotKey = (typeof SLOTS)[number];
const SLOT_LABEL: Record<string, string> = {
  WEAPON: '武器',
  ARMOR: '护甲',
  ACCESSORY: '饰品',
  MOUNT: '坐骑',
};
const SORTS: ReadonlyArray<{ key: InventorySortBy; label: string }> = [
  { key: 'QUALITY', label: '按品质' },
  { key: 'CATEGORY', label: '按类别' },
  { key: 'QUANTITY', label: '按数量' },
];
const QUALITY_LABEL: Record<string, string> = {
  BLUE: '蓝',
  PURPLE: '紫',
  GOLD: '金',
  RED: '红',
  GOD: '神',
};
const AFFIX_LABEL: Record<string, string> = {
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
const SLOT_POSITION: Record<EquipmentSlotKey, string> = {
  WEAPON: 'left-[7%] top-[18%]',
  ARMOR: 'right-[7%] top-[18%]',
  ACCESSORY: 'left-[7%] bottom-[20%]',
  MOUNT: 'right-[7%] bottom-[20%]',
};

function qualityLabel(value: string): string {
  return QUALITY_LABEL[value] ?? value;
}

function toItemQuality(value: string): ItemQuality | undefined {
  return value === 'BLUE' ||
    value === 'PURPLE' ||
    value === 'GOLD' ||
    value === 'RED' ||
    value === 'GOD'
    ? value
    : undefined;
}

function qualityNameColor(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const quality = toItemQuality(value);
  return quality ? ITEM_QUALITY_NAME_COLOR[quality] : undefined;
}

function formatAffixValue(affix: EquipmentInstanceState['extraStats'][number]): string {
  const label = AFFIX_LABEL[affix.stat] ?? affix.stat;
  const value = Number.isInteger(affix.value) ? affix.value : affix.value.toFixed(2);
  return `${label} +${value}`;
}

export function EquipmentPanel() {
  const closeModal = useUiStore((state) => state.closeModal);
  const snapshot = usePlayerStore((state) => state.snapshot);
  const applySnapshot = usePlayerStore((state) => state.applySnapshot);
  const heroGender = useHeroGenderStore((state) => state.gender);
  const [depotState, setDepotState] = useState<Wp7DepotStateResponse | null>(null);
  const [depotBusy, setDepotBusy] = useState(false);

  const loadDepot = useCallback(() => {
    void wp7ShopApi
      .depotState()
      .then((res) => setDepotState(res))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    loadDepot();
  }, [loadDepot]);

  const nextDepotTier = useMemo(
    () => depotState?.tiers.find((tier) => !tier.purchased) ?? null,
    [depotState],
  );

  const handleExpandDepot = async () => {
    if (depotBusy) return;
    setDepotBusy(true);
    try {
      const res = await wp7ShopApi.depotExpand();
      loadDepot();
      void usePlayerStore.getState().fetchState({ silent: true });
      useUiStore.getState().pushToast({
        tone: 'success',
        title: '行囊扩容成功',
        message: `当前容量上限提升至 ${res.currentSlots} 格`,
      });
    } catch {
      // http 层统一提示
    } finally {
      setDepotBusy(false);
    }
  };

  const deployedHeroIds = useMemo(
    () => new Set((snapshot?.formation ?? []).map((item) => item.heroId)),
    [snapshot?.formation],
  );
  const deployedSlotMap = useMemo(
    () => new Map((snapshot?.formation ?? []).map((item) => [item.heroId, item.slot])),
    [snapshot?.formation],
  );
  const heroes = useMemo(() => {
    const raw = snapshot?.heroes ?? [];
    return [...raw].sort((a, b) => {
      const aDeployed = deployedHeroIds.has(a.id);
      const bDeployed = deployedHeroIds.has(b.id);
      if (aDeployed !== bDeployed) return Number(bDeployed) - Number(aDeployed);
      if (aDeployed && bDeployed) {
        if (a.isMainHero !== b.isMainHero) return Number(b.isMainHero) - Number(a.isMainHero);
        return (deployedSlotMap.get(a.id) ?? 99) - (deployedSlotMap.get(b.id) ?? 99);
      }
      return Number(b.isMainHero) - Number(a.isMainHero) || b.star - a.star || b.level - a.level;
    });
  }, [snapshot?.heroes, deployedHeroIds, deployedSlotMap]);

  const [tab, setTab] = useState('equip');
  const [instances, setInstances] = useState<EquipmentInstanceState[] | null>(null);
  const [equipError, setEquipError] = useState(false);
  const [targetHeroId, setTargetHeroId] = useState<string | null>(null);
  const [activeSlot, setActiveSlot] = useState<EquipmentSlotKey | null>(null);
  const [selectedEquipmentId, setSelectedEquipmentId] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [inv, setInv] = useState<InventoryViewResponse | null>(null);
  const [invError, setInvError] = useState(false);
  const [sortBy, setSortBy] = useState<InventorySortBy>('QUALITY');
  const invRequestIdRef = useRef(0);
  const [lockFirst, setLockFirst] = useState(true);
  const [itemCodex, setItemCodex] = useState<ItemCodexData | null>(null);
  const [codexError, setCodexError] = useState(false);
  const [codexCategory, setCodexCategory] = useState<string>('ALL');
  const [codexQuery, setCodexQuery] = useState('');
  const [codexShowAll, setCodexShowAll] = useState(false);

  const loadEquipment = () => {
    setEquipError(false);
    void phase5Api
      .equipmentList()
      .then((data) => setInstances(data.instances))
      .catch(() => setEquipError(true));
  };
  const loadInventory = (by: InventorySortBy) => {
    const reqId = ++invRequestIdRef.current;
    setInvError(false);
    void phase5Api
      .inventory(by)
      .then((data) => {
        if (reqId === invRequestIdRef.current) setInv(data);
      })
      .catch(() => {
        if (reqId === invRequestIdRef.current) setInvError(true);
      });
  };

  useEffect(loadEquipment, []);
  useEffect(() => {
    setCodexError(false);
    void apiRequest('/p7/items-codex', { auth: false, schema: ItemCodexResponseSchema })
      .then(setItemCodex)
      .catch(() => setCodexError(true));
  }, []);
  // 修 #29：仅切入背包/图鉴时加载，不再监听 sortBy 避免与 sortInventory POST 竞态
  useEffect(() => {
    if (tab === 'bag' || tab === 'codex') loadInventory(sortBy);
  }, [tab]);

  const itemMetaById = useMemo(() => {
    const map = new Map<string, ItemCodexEntry>();
    for (const entry of itemCodex?.items ?? []) map.set(entry.id, entry);
    return map;
  }, [itemCodex]);

  const ownedCountByItemId = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of inv?.items ?? []) {
      map.set(item.itemId, (map.get(item.itemId) ?? 0) + item.quantity);
    }
    for (const equipment of instances ?? []) {
      map.set(equipment.itemId, (map.get(equipment.itemId) ?? 0) + 1);
    }
    return map;
  }, [inv?.items, instances]);

  const filteredCodexItems = useMemo(() => {
    const query = codexQuery.trim().toLowerCase();
    return (itemCodex?.items ?? []).filter((entry) => {
      if (codexCategory !== 'ALL' && entry.category !== codexCategory) return false;
      if (
        query &&
        !entry.name.toLowerCase().includes(query) &&
        !(entry.description ?? '').toLowerCase().includes(query)
      ) {
        return false;
      }
      return true;
    });
  }, [codexCategory, codexQuery, itemCodex]);

  const activeHero = heroes.find((hero) => hero.id === targetHeroId) ?? heroes[0] ?? null;
  useEffect(() => {
    setActiveSlot(null);
    setSelectedEquipmentId(null);
  }, [activeHero?.id]);

  const equippedBySlot = useMemo(() => {
    const map: Partial<Record<EquipmentSlotKey, EquipmentInstanceState>> = {};
    for (const instance of instances ?? []) {
      if (activeHero && instance.equippedHeroId === activeHero.id && SLOTS.includes(instance.slot)) {
        map[instance.slot] = instance;
      }
    }
    return map;
  }, [activeHero, instances]);

  const selectedEquipment =
    (instances ?? []).find((instance) => instance.id === selectedEquipmentId) ?? null;
  const compareEquipped = selectedEquipment
    ? equippedBySlot[selectedEquipment.slot] ?? null
    : null;
  const equipmentPowerDelta =
    selectedEquipment && compareEquipped && compareEquipped.id !== selectedEquipment.id
      ? selectedEquipment.powerScore - compareEquipped.powerScore
      : null;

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

  const equip = (instance: EquipmentInstanceState) =>
    run(`eq:${instance.id}`, async () => {
      if (!activeHero) return;
      const response = await phase5Api.equip(activeHero.id, String(instance.id));
      applySnapshot(response.playerState);
      setInstances(response.instances);
      useUiStore.getState().pushToast({ tone: 'success', title: `${response.hero.name} 已穿戴 ${instance.name}` });
    });

  const unequip = (slot: EquipmentSlotKey) =>
    run(`un:${slot}`, async () => {
      if (!activeHero) return;
      const response = await phase5Api.unequip(activeHero.id, slot);
      applySnapshot(response.playerState);
      setInstances(response.instances);
    });

  const enhance = (instance: EquipmentInstanceState) =>
    run(`en:${instance.id}`, async () => {
      const response = await phase5Api.enhance(String(instance.id));
      applySnapshot(response.playerState);
      loadEquipment();
      useUiStore.getState().pushToast({
        tone: 'success',
        title: `${response.instance.name} 强化至 +${response.instance.enhanceLevel}`,
      });
    });

  const reforge = (instance: EquipmentInstanceState) =>
    run(`rf:${instance.id}`, async () => {
      const response = await phase5Api.reforge(String(instance.id), lockFirst ? [0] : []);
      applySnapshot(response.playerState);
      loadEquipment();
      useUiStore.getState().pushToast({ tone: 'reward', title: `${response.instance.name} 洗练完成`, message: '新词条已生效' });
    });

  const autoEquip = () =>
    run('auto', async () => {
      const response = await phase5Api.autoEquip();
      applySnapshot(response.playerState);
      setInstances(response.instances);
      useUiStore.getState().pushToast({
        tone: 'reward',
        title: '一键装备完成',
        message: `共调整 ${response.assignments.length} 个部位`,
      });
    });

  const sortInventory = (by: InventorySortBy) => {
    setSortBy(by);
    const reqId = ++invRequestIdRef.current;
    setInvError(false);
    void phase5Api
      .sortInventory(by)
      .then((data) => {
        if (reqId === invRequestIdRef.current) setInv(data);
      })
      .catch(() => {
        if (reqId === invRequestIdRef.current) setInvError(true);
      });
  };

  const sellItem = (itemId: string, quantity: number) =>
    run(`si:${itemId}`, async () => {
      const response = await phase5Api.sell('ITEM', itemId, quantity);
      applySnapshot(response.playerState);
      loadInventory(sortBy);
      useUiStore.getState().pushToast({ tone: 'success', title: `出售获得 ${formatNumber(response.copperGained)} 铜钱` });
    });

  const sellEquipment = (instance: EquipmentInstanceState) =>
    run(`se:${instance.id}`, async () => {
      const response = await phase5Api.sell('EQUIPMENT', String(instance.id));
      applySnapshot(response.playerState);
      loadInventory(sortBy);
      loadEquipment();
      useUiStore.getState().pushToast({ tone: 'success', title: `出售获得 ${formatNumber(response.copperGained)} 铜钱` });
    });

  const visibleEquipment = (instances ?? []).filter((instance) => !activeSlot || instance.slot === activeSlot);
  const heroPortrait =
    activeHero
      ? (getHeroPortraitUrlForTier(
          resolveHeroVisualId(activeHero.templateId, heroGender),
          getUnlockedAscensionTier(activeHero.star),
        ) ?? getHeroAvatarUrl(activeHero.templateId))
      : null;

  return (
    <div
      data-testid="equipment-panel"
      className="h-full w-full bg-[radial-gradient(ellipse_at_50%_8%,rgba(242,213,143,0.12),rgba(9,17,32,0.9)_50%,rgba(5,11,24,0.96))] backdrop-blur-md"
    >
      <StageShell
        title="神兵行囊"
        tabs={TABS}
        activeTab={tab}
        onTabChange={setTab}
        onClose={() => closeModal()}
        resources={
          snapshot ? (
            <span className="text-[12px] tabular-nums text-gold-100">
              铜钱 {formatNumber(snapshot.player.copper)} · 灵晶 {formatNumber(snapshot.player.spirit)}
            </span>
          ) : null
        }
      >
        {tab === 'equip' ? (
          <div className="thin-scroll grid h-full min-h-0 grid-cols-1 gap-3 overflow-y-auto p-2 sm:p-3 md:grid-cols-[minmax(270px,0.9fr)_minmax(310px,1.1fr)] md:overflow-hidden">
            <section
              aria-label="当前武将装备检视台"
              className="relative flex min-h-[340px] flex-col overflow-hidden md:min-h-0"
            >
              <div className="scrollbar-none flex shrink-0 items-center gap-1.5 overflow-x-auto pb-1">
                {heroes.map((hero) => {
                  const selected = activeHero?.id === hero.id;
                  const avatar = getHeroAvatarUrl(resolveHeroVisualId(hero.templateId, heroGender));
                  return (
                    <button
                      key={hero.id}
                      type="button"
                      onClick={() => setTargetHeroId(hero.id)}
                      aria-label={`${hero.name} Lv.${hero.level}${deployedHeroIds.has(hero.id) ? '，已上阵' : ''}`}
                      aria-pressed={selected}
                      title={`${hero.name} Lv.${hero.level}`}
                      className={`relative h-[48px] w-[48px] shrink-0 overflow-hidden rounded-[12px] bg-ink-950/40 ${FOCUS_RING}`}
                      style={{
                        boxShadow: selected
                          ? '0 0 0 2px rgba(252,240,207,0.92), 0 0 14px rgba(242,213,143,0.35)'
                          : 'inset 0 -2px 0 rgba(242,213,143,0.28)',
                      }}
                    >
                      {avatar ? (
                        <img src={avatar} alt="" loading="lazy" draggable={false} className="h-full w-full object-cover object-top" />
                      ) : (
                        <span className="flex h-full w-full items-center justify-center font-display text-[14px] text-gold-100">
                          {hero.name.slice(0, 1)}
                        </span>
                      )}
                      {deployedHeroIds.has(hero.id) ? (
                        <span className="absolute right-0 top-0 h-[10px] w-[10px] rounded-bl bg-jade-300" />
                      ) : null}
                    </button>
                  );
                })}
                <SealButton
                  variant="secondary"
                  loading={busy === 'auto'}
                  disabled={busy !== null || heroes.length === 0}
                  onClick={() => void autoEquip()}
                  className="ml-auto shrink-0 px-3"
                >
                  <Sparkles size={16} aria-hidden="true" />
                  一键装备
                </SealButton>
              </div>

              {activeHero ? (
                <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden">
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 bg-[radial-gradient(circle_at_50%_42%,rgba(242,213,143,0.14),transparent_58%)]"
                  />
                  {heroPortrait ? (
                    <img
                      src={heroPortrait}
                      alt={activeHero.name}
                      draggable={false}
                      className="relative h-full max-h-full w-auto max-w-[62%] object-contain drop-shadow-[0_18px_32px_rgba(4,10,22,0.46)]"
                    />
                  ) : (
                    <div className="font-display text-[56px] font-semibold text-gold-100">
                      {activeHero.name.slice(0, 1)}
                    </div>
                  )}
                  <div className="pointer-events-none absolute left-2 top-2 text-mist-100">
                    <div className="font-display text-[18px] font-semibold text-gold-100">
                      {activeHero.name}
                    </div>
                    <div className="text-[12px] text-mist-300">Lv.{activeHero.level} · {activeHero.star}★</div>
                  </div>

                  {SLOTS.map((slot) => {
                    const instance = equippedBySlot[slot];
                    const selected = activeSlot === slot;
                    return (
                      <div key={slot} className={`absolute z-20 ${SLOT_POSITION[slot]}`}>
                        <ItemSlot
                          label={
                            instance
                              ? `${SLOT_LABEL[slot]}：${instance.name} +${instance.enhanceLevel}`
                              : `${SLOT_LABEL[slot]}：未装备`
                          }
                          imageSrc={instance ? getItemIconUrl(instance.itemId) : undefined}
                          fallback={<span className="font-display text-[18px]">{SLOT_LABEL[slot]?.slice(0, 1)}</span>}
                          quality={instance ? toItemQuality(instance.quality) : undefined}
                          enhancement={instance?.enhanceLevel}
                          selected={selected}
                          onClick={() => {
                            setActiveSlot((current) => (current === slot ? null : slot));
                            setSelectedEquipmentId(instance?.id ?? null);
                          }}
                        />
                        <div className="mt-1 text-center text-[12px] font-semibold text-gold-100 [text-shadow:0_2px_6px_rgba(5,10,22,0.95)]">
                          {SLOT_LABEL[slot]}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="flex flex-1 items-center justify-center text-[14px] text-mist-300">
                  暂无武将，请先前往聚贤馆招贤
                </div>
              )}
            </section>

            <section className="flex min-h-[320px] min-w-0 flex-col md:min-h-0">
              <div className="mb-1 flex shrink-0 items-center justify-between gap-2 px-1">
                <div className="flex items-center gap-2">
                  <Backpack size={17} className="text-gold-200" aria-hidden="true" />
                  <span className="text-[14px] font-semibold text-gold-100">
                    {activeSlot ? `${SLOT_LABEL[activeSlot]}装备` : '全部装备'}
                  </span>
                  {activeSlot ? (
                    <button
                      type="button"
                      onClick={() => setActiveSlot(null)}
                      className="min-h-[44px] px-2 text-[12px] text-mist-300 hover:text-gold-100"
                    >
                      清除筛选
                    </button>
                  ) : null}
                </div>
                <span className="text-[12px] tabular-nums text-mist-400">
                  {visibleEquipment.length} 件
                </span>
              </div>

              {instances === null ? (
                equipError ? (
                  <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center">
                    <p className="text-[13px] text-cinnabar-400">装备数据加载失败</p>
                    <SealButton variant="secondary" onClick={loadEquipment} className="px-4">
                      <RefreshCw size={15} aria-hidden="true" />
                      重试
                    </SealButton>
                  </div>
                ) : (
                  <div className="flex flex-1 items-center justify-center text-[14px] text-mist-300">
                    正在整理装备…
                  </div>
                )
              ) : visibleEquipment.length === 0 ? (
                <div className="flex flex-1 items-center justify-center text-center text-[14px] text-mist-300">
                  当前部位还没有装备，推图或活动可获得神兵。
                </div>
              ) : (
                <div className="thin-scroll min-h-[148px] flex-1 overflow-y-auto px-1 py-1">
                  <div className="grid grid-cols-4 gap-x-2 gap-y-2.5 sm:grid-cols-5 lg:grid-cols-6">
                    {visibleEquipment.map((instance) => {
                      const worn = Boolean(instance.equippedHeroId);
                      return (
                        <div key={instance.id} className="relative flex justify-center">
                          <ItemSlot
                            label={`${instance.name} +${instance.enhanceLevel}，评分 ${instance.powerScore}${worn ? '，已穿戴' : ''}`}
                            imageSrc={getItemIconUrl(instance.itemId)}
                            fallback={<Swords size={22} aria-hidden="true" />}
                            quality={toItemQuality(instance.quality)}
                            enhancement={instance.enhanceLevel}
                            selected={selectedEquipmentId === instance.id}
                            onClick={() => setSelectedEquipmentId(instance.id)}
                          />
                          {worn ? (
                            <span className="pointer-events-none absolute -top-1 left-1/2 z-10 -translate-x-1/2 rounded-full bg-jade-500 px-1.5 text-[12px] font-semibold leading-[18px] text-slate-950">
                              装
                            </span>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 紧凑双列底部操作横条（高度压在 ~116px 内，保证上方装备图标网格至少 2-3 行完整可见） */}
              <div className="relative mt-1 shrink-0 bg-gradient-to-b from-transparent to-ink-950/38 px-1 pb-1 pt-1.5 after:pointer-events-none after:absolute after:inset-x-2 after:top-0 after:h-px after:bg-gradient-to-r after:from-transparent after:via-gold-200/55 after:to-transparent">
                {selectedEquipment ? (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline gap-1.5">
                          <span className="truncate text-[14px] font-semibold text-mist-100">
                            {selectedEquipment.name} +{selectedEquipment.enhanceLevel}
                          </span>
                          <span className="shrink-0 text-[12px]" style={{ color: qualityNameColor(selectedEquipment.quality) }}>
                            {qualityLabel(selectedEquipment.quality)}·{SLOT_LABEL[selectedEquipment.slot] ?? selectedEquipment.slot}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[12px]">
                          <span className="tabular-nums text-gold-200">
                            评分 {formatNumber(selectedEquipment.powerScore)}
                          </span>
                          {equipmentPowerDelta !== null ? (
                            <span
                              className={`tabular-nums font-semibold ${
                                equipmentPowerDelta >= 0 ? 'text-jade-300' : 'text-cinnabar-400'
                              }`}
                            >
                              {equipmentPowerDelta >= 0 ? `↑+${formatNumber(equipmentPowerDelta)}` : `↓-${formatNumber(Math.abs(equipmentPowerDelta))}`}
                            </span>
                          ) : null}
                          {selectedEquipment.extraStats.slice(0, 2).map((affix, index) => (
                            <span key={`${affix.stat}-${index}`} className="text-gold-100/90">
                              {formatAffixValue(affix)}
                            </span>
                          ))}
                        </div>
                      </div>
                      <div className="shrink-0">
                        <ToggleSwitch
                          checked={lockFirst}
                          onCheckedChange={setLockFirst}
                          label="锁首条"
                        />
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <SealButton
                        variant="secondary"
                        loading={busy === `en:${selectedEquipment.id}`}
                        disabled={busy !== null}
                        onClick={() => void enhance(selectedEquipment)}
                        className="flex-1 px-2"
                      >
                        强化
                      </SealButton>
                      <SealButton
                        variant="secondary"
                        loading={busy === `rf:${selectedEquipment.id}`}
                        disabled={busy !== null}
                        onClick={() => void reforge(selectedEquipment)}
                        className="flex-1 px-2"
                      >
                        洗练
                      </SealButton>
                      <SealButton
                        loading={busy === `eq:${selectedEquipment.id}` || busy === `un:${selectedEquipment.slot}`}
                        disabled={busy !== null || !activeHero}
                        onClick={() => {
                          if (selectedEquipment.equippedHeroId === activeHero?.id) {
                            void unequip(selectedEquipment.slot);
                          } else {
                            void equip(selectedEquipment);
                          }
                        }}
                        className="min-w-[88px] flex-1 px-3"
                      >
                        {selectedEquipment.equippedHeroId === activeHero?.id ? '卸下' : '穿戴'}
                      </SealButton>
                    </div>
                  </div>
                ) : (
                  <div className="flex min-h-[56px] items-center justify-center text-center text-[12px] text-mist-300">
                    点击上方装备查看属性对比、强化、洗练与穿戴操作
                  </div>
                )}
              </div>
            </section>
          </div>
        ) : null}

        {tab === 'bag' ? (
          <div className="flex h-full min-h-0 flex-col gap-2 p-3">
            <div className="flex shrink-0 flex-wrap items-center gap-1">
              <span className="mr-2 text-[14px] font-semibold text-gold-100">整理方式</span>
              {SORTS.map((sort) => (
                <button
                  key={sort.key}
                  type="button"
                  aria-pressed={sortBy === sort.key}
                  onClick={() => sortInventory(sort.key)}
                  className={`min-h-[44px] rounded-full px-3 text-[12px] font-semibold ${
                    sortBy === sort.key ? 'bg-gold-300/20 text-gold-100' : 'text-mist-300 hover:bg-white/[0.06]'
                  } ${FOCUS_RING}`}
                >
                  {sort.label}
                </button>
              ))}
              {inv ? (
                <span className="text-[12px] text-mist-400">
                  当前：{SORTS.find((s) => s.key === sortBy)?.label ?? '默认排序'}
                </span>
              ) : null}
            </div>
            {inv === null ? (
              invError ? (
                <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center">
                  <p className="text-[13px] text-cinnabar-400">行囊数据加载失败</p>
                  <SealButton
                    variant="secondary"
                    onClick={() => loadInventory(sortBy)}
                    className="px-4"
                  >
                    <RefreshCw size={15} aria-hidden="true" />
                    重试
                  </SealButton>
                </div>
              ) : (
                <div className="flex flex-1 items-center justify-center text-[14px] text-mist-300">
                  正在读取行囊…
                </div>
              )
            ) : (
              <div
                className={`grid min-h-0 flex-1 gap-3 overflow-hidden ${
                  inv.equipment.some((item) => !item.equippedHeroId)
                    ? 'grid-cols-2'
                    : 'grid-cols-1'
                }`}
              >
                <section className="thin-scroll min-h-0 overflow-y-auto pr-1">
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <h3 className="text-[14px] font-semibold text-gold-100">
                      行囊材料与消耗品 · {inv.items.length} 种
                    </h3>
                    {!inv.equipment.some((item) => !item.equippedHeroId) ? (
                      <span className="text-[12px] text-mist-400">当前无闲置装备</span>
                    ) : null}
                  </div>
                  {inv.items.length === 0 ? (
                    <p className="py-8 text-center text-[14px] text-mist-300">行囊空空如也。</p>
                  ) : (
                    <div
                      className={
                        inv.equipment.some((item) => !item.equippedHeroId)
                          ? 'space-y-1'
                          : 'grid grid-cols-1 gap-2 sm:grid-cols-2'
                      }
                    >
                    {inv.items.map((item) => {
                      const meta = itemMetaById.get(item.itemId);
                      const fallbackName =
                        item.itemId === 'item_mat_enhance_stone'
                          ? '强化石'
                          : item.itemId === 'item_mat_refine_stone'
                            ? '洗练石'
                            : item.itemId === 'item_mat_stamina'
                              ? '行军粮草'
                              : /^[a-z0-9_]+$/i.test(item.itemId)
                                ? '行囊材料'
                                : item.itemId;
                      const name = meta?.name ?? fallbackName;
                      const fallbackDesc =
                        name.includes('强化')
                          ? '用于提升神兵强化等级，大幅增强主属性'
                          : name.includes('洗练')
                            ? '用于重铸神兵附加词条，追求极品属性'
                            : name.includes('粮')
                              ? '征战与扫荡消耗的补给丸药'
                              : name.includes('玄铁')
                                ? '锻造与进阶高阶神兵的核心矿材'
                                : '仙城养成与锻造材料';
                      const desc =
                        meta?.description && meta.description !== '行囊物品'
                          ? meta.description
                          : fallbackDesc;
                      return (
                        <div
                          key={item.id}
                          className="relative flex min-h-[54px] items-center gap-2.5 rounded-xl border border-gold-300/18 bg-ink-950/45 px-2.5 py-1.5"
                        >
                          <ItemSlot
                            label={`${name}，数量 ${item.quantity}`}
                            imageSrc={getItemIconUrl(meta?.icon ?? item.itemId)}
                            fallback={<span className="font-display text-[14px]">{name.slice(0, 1)}</span>}
                            quality={meta ? toItemQuality(meta.quality) : undefined}
                            quantity={item.quantity}
                            size="sm"
                            onClick={() => undefined}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-[13px] font-semibold" style={{ color: qualityNameColor(meta?.quality) }}>{name}</div>
                            <div className="line-clamp-1 text-[11px] text-mist-300">
                              {desc}
                            </div>
                          </div>
                          <SealButton
                            variant="secondary"
                            disabled={busy !== null}
                            onClick={() => void sellItem(item.itemId, 1)}
                            className="min-h-[44px] min-w-[64px] shrink-0 px-2 text-[12px] text-cinnabar-300"
                          >
                            出售 1
                          </SealButton>
                        </div>
                      );
                    })}
                    </div>
                  )}
                </section>
                {inv.equipment.some((item) => !item.equippedHeroId) ? (
                <section className="thin-scroll min-h-0 overflow-y-auto pr-1">
                  <h3 className="mb-1.5 text-[14px] font-semibold text-gold-100">
                    闲置神兵 · {inv.equipment.filter((item) => !item.equippedHeroId).length}
                  </h3>
                  {inv.equipment
                    .filter((item) => !item.equippedHeroId)
                    .map((instance) => (
                      <div key={instance.id} className="mb-1.5 flex items-center gap-2.5 rounded-xl border border-gold-300/18 bg-ink-950/45 px-2.5 py-1.5">
                        <ItemSlot
                          label={instance.name}
                          imageSrc={getItemIconUrl(instance.itemId)}
                          fallback={<Shield size={20} aria-hidden="true" />}
                          quality={toItemQuality(instance.quality)}
                          enhancement={instance.enhanceLevel}
                          size="sm"
                          onClick={() => undefined}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[13px] font-semibold" style={{ color: qualityNameColor(instance.quality) }}>
                            {instance.name} +{instance.enhanceLevel}
                          </div>
                          <div className="text-[11px] text-mist-300">
                            评分 {formatNumber(instance.powerScore)}
                          </div>
                        </div>
                        <SealButton
                          variant="secondary"
                          disabled={busy !== null}
                          onClick={() => void sellEquipment(instance)}
                          className="min-h-[44px] min-w-[64px] shrink-0 px-2 text-[12px] text-cinnabar-300"
                        >
                          出售
                        </SealButton>
                      </div>
                    ))}
                </section>
                ) : null}
              </div>
            )}
            <div className="mt-2 flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-gold-300/20 pt-2">
              <span className="text-[12px] tabular-nums text-mist-300">
                行囊容量：{depotState ? `${depotState.currentSlots}/${depotState.maxSlots} 格` : '读取中…'}
              </span>
              <SealButton
                variant="secondary"
                loading={depotBusy}
                loadingLabel="扩容中…"
                disabled={depotBusy || !nextDepotTier}
                data-testid="equipment-depot-expand"
                onClick={() => void handleExpandDepot()}
                className="min-h-[44px] px-4 text-[12px]"
              >
                <PlusCircle size={14} aria-hidden="true" />
                {nextDepotTier
                  ? `扩容 +${nextDepotTier.slotsGained} 格（${nextDepotTier.goldCost} 元宝）`
                  : '仓库已达上限'}
              </SealButton>
            </div>
          </div>
        ) : null}

        {tab === 'codex' ? (
          <div className="flex h-full min-h-0 flex-col gap-2 p-3">
            {codexError ? (
              <div className="flex flex-1 items-center justify-center text-[14px] text-mist-300">
                物品图鉴数据加载失败，请稍后重试。
              </div>
            ) : !itemCodex ? (
              <div className="flex flex-1 items-center justify-center text-[14px] text-mist-300">
                正在载入全量物品图鉴…
              </div>
            ) : (
              <>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <div className="flex min-h-[44px] min-w-[220px] flex-1 items-center gap-2 rounded-full bg-white/[0.05] px-3">
                    <Search size={16} className="text-gold-200" aria-hidden="true" />
                    <label htmlFor="equipment-codex-search" className="sr-only">搜索物品</label>
                    <input
                      id="equipment-codex-search"
                      type="search"
                      value={codexQuery}
                      onChange={(event) => {
                        setCodexQuery(event.target.value);
                        setCodexShowAll(false);
                      }}
                      placeholder="搜索物品名或说明"
                      className="min-h-[44px] min-w-0 flex-1 bg-transparent text-[14px] text-mist-100 outline-none placeholder:text-mist-500"
                    />
                  </div>
                  <span className="text-[12px] tabular-nums text-mist-300">
                    全量 {itemCodex.summary.total} · 装备 {itemCodex.summary.equipment} · 材料 {itemCodex.summary.material}
                  </span>
                </div>
                <div className="scrollbar-none flex shrink-0 gap-1 overflow-x-auto">
                  {CODEX_CATEGORIES.map((category) => (
                    <button
                      key={category}
                      type="button"
                      aria-pressed={codexCategory === category}
                      onClick={() => {
                        setCodexCategory(category);
                        setCodexShowAll(false);
                      }}
                      className={`min-h-[44px] shrink-0 rounded-full px-3 text-[12px] font-semibold ${
                        codexCategory === category ? 'bg-gold-300/20 text-gold-100' : 'text-mist-300 hover:bg-white/[0.06]'
                      } ${FOCUS_RING}`}
                    >
                      {CATEGORY_LABEL[category] ?? category}
                    </button>
                  ))}
                </div>
                <div className="thin-scroll min-h-0 flex-1 overflow-y-auto pr-1">
                  {filteredCodexItems.length === 0 ? (
                    <p className="py-10 text-center text-[14px] text-mist-300">未找到匹配的物品。</p>
                  ) : (
                    <div className="grid grid-cols-3 gap-x-3 gap-y-3 sm:grid-cols-4 lg:grid-cols-6">
                      {(codexShowAll ? filteredCodexItems : filteredCodexItems.slice(0, 120)).map((entry) => {
                        const ownedQty = ownedCountByItemId.get(entry.id) ?? 0;
                        return (
                          <div key={entry.id} data-testid="item-codex-card" className="flex min-w-0 flex-col items-center text-center">
                            <ItemSlot
                              label={`${entry.name}，${qualityLabel(entry.quality)}${ownedQty > 0 ? `，持有 ${ownedQty}` : ''}`}
                              imageSrc={getItemIconUrl(entry.icon ?? entry.id)}
                              fallback={<span className="font-display text-[14px]">{entry.name.slice(0, 1)}</span>}
                              quality={toItemQuality(entry.quality)}
                              size="md"
                              onClick={() => undefined}
                            />
                            <span className="mt-1 w-full truncate text-[12px] font-semibold" style={{ color: qualityNameColor(entry.quality) }}>
                              {entry.name}
                            </span>
                            <span className="w-full truncate text-[12px] text-mist-400">
                              {ownedQty > 0 ? `持有 ×${ownedQty}` : CATEGORY_LABEL[entry.category] ?? entry.category}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {!codexShowAll && filteredCodexItems.length > 120 ? (
                    <div className="flex justify-center py-4">
                      <SealButton variant="secondary" onClick={() => setCodexShowAll(true)}>
                        展开全部 · {filteredCodexItems.length}
                      </SealButton>
                    </div>
                  ) : null}
                </div>
              </>
            )}
          </div>
        ) : null}
      </StageShell>
    </div>
  );
}
