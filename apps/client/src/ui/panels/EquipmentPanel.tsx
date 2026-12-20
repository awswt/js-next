import { useEffect, useMemo, useState } from 'react';
import { z } from 'zod';
import type { EquipmentInstanceState, InventoryViewResponse } from '@js/shared';
import { usePlayerStore } from '../../stores/player-store';
import { useUiStore } from '../../stores/ui-store';
import { apiRequest } from '../../net/http';
import { phase5Api, type InventorySortBy } from '../../net/phase5-api';
import { formatNumber } from '../../lib/format';
import { getItemIconUrl } from '../../lib/p7-assets';
import { AffixChips, P5Button, P5Card, P5Chip, P5Empty, P5Loading, P5Shell, qualityLabel, qualityTone } from '../phase5/kit';
import type { P5Tab } from '../phase5/kit';

const TABS: readonly P5Tab[] = [
  { key: 'equip', label: '装备强化' },
  { key: 'bag', label: '背包整理' },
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
const SLOT_LABEL: Record<string, string> = { WEAPON: '武器', ARMOR: '防具', ACCESSORY: '饰品', MOUNT: '坐骑' };
const SORTS: ReadonlyArray<{ key: InventorySortBy; label: string }> = [
  { key: 'QUALITY', label: '按品质' },
  { key: 'CATEGORY', label: '按类别' },
  { key: 'QUANTITY', label: '按数量' },
];

function EquipmentCard({
  instance,
  busy,
  onEnhance,
  onReforge,
  onSell,
}: {
  instance: EquipmentInstanceState;
  busy: boolean;
  onEnhance?: () => void;
  onReforge?: () => void;
  onSell?: () => void;
}) {
  return (
    <div className={`rounded-2xl border p-3 ${qualityTone(instance.quality)}`} data-testid="equipment-card">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <img
            src={getItemIconUrl(instance.itemId)}
            alt={instance.name}
            className="h-10 w-10 shrink-0 rounded-xl border border-white/15 bg-black/30 object-cover"
            loading="lazy"
          />
          <div className="min-w-0">
            <div className="truncate text-sm font-bold">
              {instance.name} <span className="text-[11px] opacity-80">+{instance.enhanceLevel}</span>
            </div>
            <div className="text-[11px] opacity-80">
              {qualityLabel(instance.quality)} · {SLOT_LABEL[instance.slot] ?? instance.slot} · 评分 {formatNumber(instance.powerScore)}
              {instance.equippedHeroId ? ' · 已穿戴' : ''}
            </div>
          </div>
        </div>
        <span className="shrink-0 rounded-full bg-black/25 px-2 py-0.5 text-[10px]">基础价 {formatNumber(instance.basePrice)}</span>
      </div>
      <div className="mt-2">
        <AffixChips affixes={instance.extraStats} />
      </div>
      {onEnhance || onReforge || onSell ? (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {onEnhance ? (
            <P5Button tone="gold" busy={busy} disabled={busy} onClick={onEnhance}>
              强化
            </P5Button>
          ) : null}
          {onReforge ? (
            <P5Button busy={busy} disabled={busy} onClick={onReforge}>
              洗练
            </P5Button>
          ) : null}
          {onSell ? (
            <P5Button tone="danger" busy={busy} disabled={busy} onClick={onSell}>
              出售
            </P5Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export function EquipmentPanel() {
  const onClose = useUiStore.getState().closeModal;
  const snapshot = usePlayerStore((state) => state.snapshot);
  const applySnapshot = usePlayerStore((state) => state.applySnapshot);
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
  const [targetHeroId, setTargetHeroId] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [inv, setInv] = useState<InventoryViewResponse | null>(null);
  const [sortBy, setSortBy] = useState<InventorySortBy>('QUALITY');
  const [lockFirst, setLockFirst] = useState(true);
  const [itemCodex, setItemCodex] = useState<ItemCodexData | null>(null);
  const [codexError, setCodexError] = useState(false);
  const [codexCategory, setCodexCategory] = useState<string>('ALL');
  const [codexQuery, setCodexQuery] = useState('');
  const [codexShowAll, setCodexShowAll] = useState(false);

  const loadEquipment = () => {
    void phase5Api
      .equipmentList()
      .then((data) => setInstances(data.instances))
      .catch(() => undefined);
  };
  const loadInventory = (by: InventorySortBy) => {
    void phase5Api
      .inventory(by)
      .then((data) => setInv(data))
      .catch(() => undefined);
  };

  useEffect(loadEquipment, []);
  useEffect(() => {
    setCodexError(false);
    void apiRequest('/p7/items-codex', { auth: false, schema: ItemCodexResponseSchema })
      .then(setItemCodex)
      .catch(() => setCodexError(true));
  }, []);
  useEffect(() => {
    if (tab === 'bag' || tab === 'codex') loadInventory(sortBy);
  }, [tab, sortBy]);

  const itemMetaById = useMemo(() => {
    const map = new Map<string, ItemCodexEntry>();
    for (const entry of itemCodex?.items ?? []) {
      map.set(entry.id, entry);
    }
    return map;
  }, [itemCodex]);

  const ownedCountByItemId = useMemo(() => {
    const map = new Map<string, number>();
    for (const it of inv?.items ?? []) {
      map.set(it.itemId, (map.get(it.itemId) ?? 0) + it.quantity);
    }
    for (const eq of instances ?? []) {
      map.set(eq.itemId, (map.get(eq.itemId) ?? 0) + 1);
    }
    return map;
  }, [inv?.items, instances]);

  const filteredCodexItems = useMemo(() => {
    const all = itemCodex?.items ?? [];
    const q = codexQuery.trim().toLowerCase();
    return all.filter((entry) => {
      if (codexCategory !== 'ALL' && entry.category !== codexCategory) return false;
      if (q && !entry.name.toLowerCase().includes(q) && !(entry.description ?? '').toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [itemCodex, codexCategory, codexQuery]);

  const activeHero = heroes.find((hero) => hero.id === targetHeroId) ?? heroes[0] ?? null;
  const equippedBySlot = useMemo(() => {
    const map: Record<string, EquipmentInstanceState | undefined> = {};
    for (const instance of instances ?? []) {
      if (activeHero && instance.equippedHeroId === activeHero.id) map[instance.slot] = instance;
    }
    return map;
  }, [instances, activeHero]);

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

  const unequip = (slot: (typeof SLOTS)[number]) =>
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
    void phase5Api
      .sortInventory(by)
      .then((data) => setInv(data))
      .catch(() => undefined);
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

  const unequipped = (instances ?? []).filter((instance) => !instance.equippedHeroId);
  const ownedAmulets: Record<string, unknown> = {};

  return (
    <P5Shell
      title="装备 · 行囊"
      subtitle="穿戴、强化、洗练与背包整理，属性变化由服务端权威结算"
      tabs={TABS}
      activeTab={tab}
      onTab={setTab}
      onClose={onClose}
      headerRight={
        snapshot ? (
          <P5Chip>
            铜钱 {formatNumber(snapshot.player.copper)} · 灵晶 {formatNumber(snapshot.player.spirit)}
          </P5Chip>
        ) : null
      }
    >
      {tab === 'equip' ? (
        <div className="space-y-3">
          <P5Card className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-gold-200">选择武将</span>
              <div className="flex flex-wrap gap-1.5">
                {heroes.map((hero) => (
                  <button
                    key={hero.id}
                    type="button"
                    onClick={() => setTargetHeroId(hero.id)}
                    className={`rounded-full border px-2.5 py-1 text-[11px] ${
                      activeHero?.id === hero.id ? 'border-gold-300/70 bg-gold-300/15 text-gold-100' : 'border-white/10 bg-ink-900/60 text-mist-200'
                    }`}
                  >
                    {deployedHeroIds.has(hero.id) ? '[阵] ' : ''}{hero.name} Lv.{hero.level}
                  </button>
                ))}
              </div>
              <div className="ml-auto flex gap-1.5">
                <P5Button tone="gold" busy={busy === 'auto'} disabled={busy !== null || heroes.length === 0} onClick={() => void autoEquip()}>
                  一键装备
                </P5Button>
              </div>
            </div>
            {activeHero ? (
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {SLOTS.map((slot) => {
                  const instance = equippedBySlot[slot];
                  const rawEquipped = (activeHero.equipment as Record<string, unknown> | undefined)?.[slot];
                  void rawEquipped;
                  void ownedAmulets;
                  return (
                    <div key={slot} className="rounded-xl border border-white/10 bg-ink-950/50 p-2">
                      <div className="mb-1 flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-gold-200">{SLOT_LABEL[slot]}</span>
                        {instance ? (
                          <button type="button" className="text-[10px] text-rose-200 underline" disabled={busy !== null} onClick={() => void unequip(slot)}>
                            卸下
                          </button>
                        ) : null}
                      </div>
                      {instance ? (
                        <div className="space-y-1.5">
                          <div className="flex items-center gap-2">
                            <img
                              src={getItemIconUrl(instance.itemId)}
                              alt={instance.name}
                              className={`h-9 w-9 shrink-0 rounded-lg border bg-black/30 object-cover ${qualityTone(instance.quality)}`}
                            />
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-xs font-bold text-mist-100">
                                {instance.name} +{instance.enhanceLevel}
                              </div>
                              <div className="text-[10px] text-mist-300">
                                {qualityLabel(instance.quality)} · 评分 {formatNumber(instance.powerScore)}
                              </div>
                            </div>
                          </div>
                          <AffixChips affixes={instance.extraStats} />
                        </div>
                      ) : (
                        <div className="py-2 text-center text-[11px] text-mist-300/70">未穿戴</div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <P5Empty>暂无武将，请先前往聚贤馆招贤。</P5Empty>
            )}
            <label className="flex items-center gap-1.5 text-[11px] text-mist-300">
              <input type="checkbox" checked={lockFirst} onChange={(event) => setLockFirst(event.target.checked)} />
              洗练时锁定第一条词条（消耗更高）
            </label>
          </P5Card>

          {instances === null ? (
            <P5Loading label="正在整理装备…" />
          ) : instances.length === 0 ? (
            <P5Empty>还没有装备，推图或活动可获得装备。</P5Empty>
          ) : (
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {(activeHero ? instances.filter((item) => item.equippedHeroId !== activeHero.id || !item.equippedHeroId) : instances).map((instance) => (
                <div key={instance.id} className="space-y-1.5">
                  <EquipmentCard
                    instance={instance}
                    busy={busy !== null}
                    onEnhance={() => void enhance(instance)}
                    onReforge={() => void reforge(instance)}
                  />
                  <div className="flex flex-wrap gap-1.5">
                    {!instance.equippedHeroId && activeHero ? (
                      <P5Button disabled={busy !== null} onClick={() => void equip(instance)}>
                        装备给 {activeHero.name}
                      </P5Button>
                    ) : null}
                    {instance.equippedHeroId && instance.equippedHeroId !== activeHero?.id ? (
                      <P5Button tone="ghost" disabled={busy !== null} onClick={() => void equip(instance)}>
                        转给 {activeHero?.name}
                      </P5Button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}
          {unequipped.length === 0 && instances !== null && instances.length > 0 ? (
            <div className="text-center text-[11px] text-mist-300/80">所有装备均已穿戴。</div>
          ) : null}
        </div>
      ) : null}

      {tab === 'bag' ? (
        <div className="space-y-3">
          <P5Card className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-gold-200">整理方式</span>
            {SORTS.map((sort) => (
              <button
                key={sort.key}
                type="button"
                onClick={() => sortInventory(sort.key)}
                className={`rounded-full border px-3 py-1 text-[11px] ${
                  sortBy === sort.key ? 'border-gold-300/70 bg-gold-300/15 text-gold-100' : 'border-white/10 bg-ink-900/60 text-mist-200'
                }`}
              >
                {sort.label}
              </button>
            ))}
            {inv ? <P5Chip>排序键：{inv.orderKey}</P5Chip> : null}
          </P5Card>
          {inv === null ? (
            <P5Loading label="正在读取行囊…" />
          ) : (
            <div className="grid gap-3 lg:grid-cols-2">
              <P5Card>
                <div className="mb-2 text-xs font-semibold text-gold-200">材料与消耗品（{inv.items.length}）</div>
                {inv.items.length === 0 ? (
                  <P5Empty>行囊空空如也。</P5Empty>
                ) : (
                  <div className="space-y-1.5">
                    {inv.items.map((item) => {
                      const meta = itemMetaById.get(item.itemId);
                      const displayName = meta?.name ?? item.itemId;
                      const iconKey = meta?.icon ?? item.itemId;
                      return (
                        <div
                          key={item.id}
                          className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 text-xs ${
                            meta ? qualityTone(meta.quality) : 'border-white/10 bg-ink-950/50'
                          }`}
                        >
                          <img
                            src={getItemIconUrl(iconKey)}
                            alt={displayName}
                            className="h-9 w-9 shrink-0 rounded-lg border border-white/15 bg-black/30 object-cover"
                            loading="lazy"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate font-bold text-mist-100">{displayName}</span>
                              {meta ? (
                                <span className="shrink-0 rounded-full bg-black/30 px-1.5 py-0.5 text-[10px]">
                                  {qualityLabel(meta.quality)}
                                </span>
                              ) : null}
                            </div>
                            {meta?.description ? (
                              <div className="truncate text-[10px] opacity-80">{meta.description}</div>
                            ) : null}
                          </div>
                          <span className="shrink-0 font-semibold text-gold-100">×{item.quantity}</span>
                          <P5Button tone="danger" disabled={busy !== null} onClick={() => void sellItem(item.itemId, 1)}>
                            卖 1
                          </P5Button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </P5Card>
              <P5Card>
                <div className="mb-2 text-xs font-semibold text-gold-200">未穿戴装备（{inv.equipment.filter((item) => !item.equippedHeroId).length}）</div>
                {inv.equipment.filter((item) => !item.equippedHeroId).length === 0 ? (
                  <P5Empty>没有可出售的闲置装备。</P5Empty>
                ) : (
                  <div className="space-y-2">
                    {inv.equipment
                      .filter((item) => !item.equippedHeroId)
                      .map((instance) => (
                        <EquipmentCard
                          key={instance.id}
                          instance={instance}
                          busy={busy !== null}
                          onSell={() => void sellEquipment(instance)}
                        />
                      ))}
                  </div>
                )}
              </P5Card>
            </div>
          )}
        </div>
      ) : null}

      {tab === 'codex' ? (
        <div className="space-y-3">
          {codexError ? (
            <P5Empty>物品图鉴数据加载失败，请稍后重试。</P5Empty>
          ) : !itemCodex ? (
            <P5Loading label="正在载入全量物品图鉴…" />
          ) : (
            <>
              <P5Card className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <P5Chip>全量收录 {itemCodex.summary.total} 件</P5Chip>
                    <P5Chip>装备 {itemCodex.summary.equipment}</P5Chip>
                    <P5Chip>材料 {itemCodex.summary.material}</P5Chip>
                    <P5Chip>珍宝 {itemCodex.summary.treasure}</P5Chip>
                    <P5Chip>消耗 {itemCodex.summary.consumable}</P5Chip>
                    <P5Chip>玉符·符石 {itemCodex.summary.gemRune}</P5Chip>
                  </div>
                  <input
                    type="search"
                    value={codexQuery}
                    onChange={(event) => {
                      setCodexQuery(event.target.value);
                      setCodexShowAll(false);
                    }}
                    placeholder="搜索物品名或说明…"
                    className="w-44 rounded-lg border border-white/15 bg-ink-950/70 px-2.5 py-1 text-xs text-mist-100 placeholder:text-mist-300/50 focus:border-gold-300/70 focus:outline-none"
                  />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {CODEX_CATEGORIES.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => {
                        setCodexCategory(cat);
                        setCodexShowAll(false);
                      }}
                      className={`rounded-full border px-3 py-1 text-[11px] ${
                        codexCategory === cat
                          ? 'border-gold-300/70 bg-gold-300/15 text-gold-100'
                          : 'border-white/10 bg-ink-900/60 text-mist-200'
                      }`}
                    >
                      {CATEGORY_LABEL[cat] ?? cat}
                    </button>
                  ))}
                </div>
              </P5Card>

              {filteredCodexItems.length === 0 ? (
                <P5Empty>未找到匹配的物品。</P5Empty>
              ) : (
                <>
                  <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {(codexShowAll ? filteredCodexItems : filteredCodexItems.slice(0, 80)).map((entry) => {
                      const ownedQty = ownedCountByItemId.get(entry.id) ?? 0;
                      return (
                        <div
                          key={entry.id}
                          className={`flex items-start gap-2.5 rounded-2xl border p-2.5 ${qualityTone(entry.quality)}`}
                          data-testid="item-codex-card"
                        >
                          <img
                            src={getItemIconUrl(entry.icon ?? entry.id)}
                            alt={entry.name}
                            className="h-10 w-10 shrink-0 rounded-xl border border-white/15 bg-black/30 object-cover"
                            loading="lazy"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-xs font-bold">{entry.name}</span>
                              <span className="shrink-0 rounded-full bg-black/30 px-1.5 py-0.5 text-[10px]">
                                {qualityLabel(entry.quality)}
                              </span>
                              {ownedQty > 0 ? (
                                <span className="ml-auto shrink-0 rounded-full bg-emerald-500/25 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-100">
                                  持有 ×{ownedQty}
                                </span>
                              ) : null}
                            </div>
                            <div className="mt-0.5 text-[10px] opacity-80">
                              {CATEGORY_LABEL[entry.category] ?? entry.category}
                              {entry.slot ? ` · ${SLOT_LABEL[entry.slot] ?? entry.slot}` : ''}
                              {entry.basePrice ? ` · 售价 ${formatNumber(entry.basePrice)}` : ''}
                            </div>
                            {entry.description ? (
                              <div className="mt-1 line-clamp-2 text-[10px] leading-relaxed opacity-85">
                                {entry.description}
                              </div>
                            ) : null}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  {!codexShowAll && filteredCodexItems.length > 80 ? (
                    <div className="flex justify-center">
                      <P5Button onClick={() => setCodexShowAll(true)}>
                        展开全部（当前 80 / {filteredCodexItems.length} 件）
                      </P5Button>
                    </div>
                  ) : null}
                </>
              )}
            </>
          )}
        </div>
      ) : null}
    </P5Shell>
  );
}
