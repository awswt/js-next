import { useEffect, useMemo, useState } from 'react';
import type { EquipmentInstanceState, InventoryViewResponse } from '@js/shared';
import { usePlayerStore } from '../../stores/player-store';
import { useUiStore } from '../../stores/ui-store';
import { phase5Api, type InventorySortBy } from '../../net/phase5-api';
import { formatNumber } from '../../lib/format';
import { AffixChips, P5Button, P5Card, P5Chip, P5Empty, P5Loading, P5Shell, qualityLabel, qualityTone } from '../phase5/kit';
import type { P5Tab } from '../phase5/kit';

const TABS: readonly P5Tab[] = [
  { key: 'equip', label: '装备强化' },
  { key: 'bag', label: '背包整理' },
];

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
        <div className="min-w-0">
          <div className="truncate text-sm font-bold">
            {instance.name} <span className="text-[11px] opacity-80">+{instance.enhanceLevel}</span>
          </div>
          <div className="text-[11px] opacity-80">
            {qualityLabel(instance.quality)} · {SLOT_LABEL[instance.slot] ?? instance.slot} · 评分 {formatNumber(instance.powerScore)}
            {instance.equippedHeroId ? ' · 已穿戴' : ''}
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
    if (tab === 'bag') loadInventory(sortBy);
  }, [tab, sortBy]);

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
                        <div className="space-y-1">
                          <div className="truncate text-xs font-bold text-mist-100">
                            {instance.name} +{instance.enhanceLevel}
                          </div>
                          <div className="text-[10px] text-mist-300">评分 {formatNumber(instance.powerScore)}</div>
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
                    {inv.items.map((item) => (
                      <div key={item.id} className="flex items-center gap-2 rounded-xl border border-white/10 bg-ink-950/50 px-3 py-2 text-xs">
                        <span className="min-w-0 flex-1 truncate font-semibold text-mist-100">{item.itemId}</span>
                        <span className="text-mist-300">×{item.quantity}</span>
                        <P5Button tone="danger" disabled={busy !== null} onClick={() => void sellItem(item.itemId, 1)}>
                          卖 1
                        </P5Button>
                      </div>
                    ))}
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
    </P5Shell>
  );
}
