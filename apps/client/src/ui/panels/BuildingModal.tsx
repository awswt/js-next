import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Clock3, CloudOff, Sprout, Trophy } from 'lucide-react';
import type { BuildingEffectKind, BuildingType } from '@js/shared';
import { BUILDING_TYPE_LABELS, RESOURCE_LABELS } from '@js/shared';
import { usePlayerStore } from '../../stores/player-store';
import { useUiStore } from '../../stores/ui-store';
import type { ModalInput } from '../../stores/ui-store';
import { formatCountdown, formatDurationText, formatNumber } from '../../lib/format';
import { BUILDING_DESCRIPTIONS, BUILDING_ICONS } from '../lib/building-visuals';
import { getBuildingIconUrl } from '../../lib/p7-assets';
import { FloatingDrawer, SealButton, StatLine } from '../kit';

function hasPositiveAmount(amounts: Record<string, number>): boolean {
  return Object.values(amounts).some((value) => Number.isFinite(value) && value > 0);
}

function formatAmounts(amounts: Record<string, number>, suffix = ''): string {
  const values = Object.entries(amounts)
    .filter(([, value]) => Number.isFinite(value) && value > 0)
    .map(
      ([key, value]) =>
        `${RESOURCE_LABELS[key as keyof typeof RESOURCE_LABELS] ?? key} ${formatNumber(value)}${suffix}`,
    );
  return values.length > 0 ? values.join(' · ') : '无';
}

const BUILDING_EFFECT_META: Record<
  BuildingEffectKind,
  { label: string; format: (value: number) => string }
> = {
  MAX_BUILDING_LEVEL: { label: '建筑等级上限', format: (value) => `Lv.${value}` },
  MAX_HERO_LEVEL: { label: '武将等级上限', format: (value) => `Lv.${value}` },
  DEPLOY_SLOTS: { label: '上阵人数上限', format: (value) => `${value} 人` },
  ARMY_ATK_PCT: { label: '全军攻击加成', format: (value) => `+${value}%` },
  ARMY_DEF_PCT: { label: '全军防御加成', format: (value) => `+${value}%` },
  ARMY_HP_PCT: { label: '全军生命加成', format: (value) => `+${value}%` },
  COPPER_PER_HOUR: { label: '铜钱产出', format: (value) => `${formatNumber(value)}/时` },
  SPIRIT_PER_HOUR: { label: '灵晶产出', format: (value) => `${formatNumber(value)}/时` },
  EQUIP_ENHANCE_CAP: { label: '装备强化上限', format: (value) => `+${value} 级` },
  EQUIP_ENHANCE_PCT: { label: '装备强化收益', format: (value) => `+${value}%` },
  RECRUIT_DISCOUNT_PCT: { label: '铜钱招贤折扣', format: (value) => `-${value}%` },
  UNLOCK_FEATURE: { label: '功能解锁', format: (value) => `阶段 ${value}` },
};

const BUILDING_SHORTCUT: Partial<Record<BuildingType, { label: string; modal: ModalInput }>> = {
  BARRACKS: { label: '前往武将', modal: { type: 'roster' } },
  BANK: { label: '前往坊市', modal: { type: 'shop', initialTab: 'workshop' } },
  FORGE: { label: '前往锻造', modal: { type: 'equipment' } },
  RECRUIT_HALL: { label: '前往招贤', modal: { type: 'recruit' } },
};

interface EffectComparisonRow {
  kind: BuildingEffectKind;
  label: string;
  currentText: string;
  nextText: string | null;
  changed: boolean;
}

function buildEffectRows(
  currentEffects: ReadonlyArray<{ kind: BuildingEffectKind; value: number }>,
  nextEffects: ReadonlyArray<{ kind: BuildingEffectKind; value: number }> | null,
): EffectComparisonRow[] {
  const currentMap = new Map<BuildingEffectKind, number>();
  const order: BuildingEffectKind[] = [];
  for (const effect of currentEffects) {
    if (effect.kind === 'UNLOCK_FEATURE') continue;
    if (!currentMap.has(effect.kind)) order.push(effect.kind);
    currentMap.set(effect.kind, effect.value);
  }
  const nextMap = new Map<BuildingEffectKind, number>();
  if (nextEffects) {
    for (const effect of nextEffects) {
      if (effect.kind === 'UNLOCK_FEATURE') continue;
      if (!currentMap.has(effect.kind) && !nextMap.has(effect.kind)) order.push(effect.kind);
      nextMap.set(effect.kind, effect.value);
    }
  }
  return order.map((kind) => {
    const meta = BUILDING_EFFECT_META[kind];
    const current = currentMap.get(kind);
    const next = nextMap.get(kind);
    return {
      kind,
      label: meta.label,
      currentText: current !== undefined ? meta.format(current) : '未解锁',
      nextText: next !== undefined ? meta.format(next) : null,
      changed: next !== undefined && next !== current,
    };
  });
}

export function BuildingModal({ buildingType }: { buildingType: BuildingType }) {
  const snapshot = usePlayerStore((state) => state.snapshot);
  const error = usePlayerStore((state) => state.error);
  const pendingActions = usePlayerStore((state) => state.pendingActions);
  const collectBuilding = usePlayerStore((state) => state.collectBuilding);
  const upgradeBuilding = usePlayerStore((state) => state.upgradeBuilding);
  const fetchState = usePlayerStore((state) => state.fetchState);
  const closeModal = useUiStore((state) => state.closeModal);
  const openModal = useUiStore((state) => state.openModal);

  const building = snapshot?.buildings.find((item) => item.buildingType === buildingType) ?? null;
  const [now, setNow] = useState(() => Date.now());
  const [drawerOpen, setDrawerOpen] = useState(true);
  const closingRef = useRef(false);
  const closeTimerRef = useRef<number | null>(null);
  const isUpgrading = building?.isUpgrading ?? false;
  const finishAt = building?.upgradeFinishAt ?? null;
  const remainingMs = isUpgrading && finishAt !== null ? Math.max(0, finishAt - now) : 0;

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
    };
  }, []);

  const closeWithTransition = () => {
    if (closingRef.current) return;
    closingRef.current = true;
    setDrawerOpen(false);
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      closeModal();
    }, 160);
  };

  useEffect(() => {
    if (!isUpgrading || finishAt === null) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [finishAt, isUpgrading]);

  useEffect(() => {
    if (!isUpgrading || finishAt === null || finishAt - now > 0) return;
    const timer = window.setTimeout(() => {
      void fetchState({ silent: true });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [fetchState, finishAt, isUpgrading, now]);

  const label = BUILDING_TYPE_LABELS[buildingType];
  const Icon = BUILDING_ICONS[buildingType];
  const description = BUILDING_DESCRIPTIONS[buildingType];

  if (!building) {
    return (
      <FloatingDrawer
        open={drawerOpen}
        side="right"
        title={label}
        width={320}
        onClose={closeWithTransition}
        footer={
          <SealButton className="w-full" onClick={closeWithTransition}>
            知道了
          </SealButton>
        }
      >
        <div className="flex min-h-48 flex-col items-center justify-center gap-3 text-center">
          <CloudOff size={28} className="text-gold-200" aria-hidden="true" />
          <p className="text-[14px] text-mist-100">未找到「{label}」的建筑数据</p>
          <p className="text-[12px] leading-5 text-mist-300">
            云城可能尚未同步或已离线，请稍后重试。
          </p>
        </div>
      </FloatingDrawer>
    );
  }

  const collecting = Boolean(pendingActions[`collect:${buildingType}`]);
  const upgradingPending = Boolean(pendingActions[`upgrade:${buildingType}`]);
  const hasProduction = hasPositiveAmount(building.productionPerHour);
  const hasPending = hasPositiveAmount(building.pendingProduction);
  const showProductionPanel = hasProduction || hasPending;
  const copper = snapshot?.player.copper ?? 0;
  const nextUpgrade = building.nextUpgrade;
  const copperCost = nextUpgrade?.copperCost ?? 0;
  const insufficientCopper = nextUpgrade !== null && copper < copperCost;
  const collectDisabled = collecting || !hasPending;
  const upgradeDisabled =
    isUpgrading || upgradingPending || nextUpgrade === null || insufficientCopper;
  const effectRows = buildEffectRows(building.effects ?? [], nextUpgrade?.effects ?? null);
  const shortcut = BUILDING_SHORTCUT[buildingType];

  const handleShortcut = () => {
    if (!shortcut) return;
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    closingRef.current = true;
    closeModal();
    openModal(shortcut.modal);
  };

  return (
    <FloatingDrawer
      open={drawerOpen}
      side="right"
      title={`${label} · Lv.${building.level}`}
      width={340}
      bodyClassName="px-3.5 py-2"
      onClose={closeWithTransition}
      footer={
        <div className="flex items-center gap-2">
          {showProductionPanel ? (
            <SealButton
              variant="secondary"
              loading={collecting}
              loadingLabel="收取中"
              disabled={collectDisabled}
              onClick={() => void collectBuilding(buildingType)}
              className="shrink-0 px-3"
            >
              <Sprout size={15} aria-hidden="true" />
              收取
            </SealButton>
          ) : shortcut ? (
            <SealButton
              variant="secondary"
              onClick={handleShortcut}
              className="shrink-0 px-3"
            >
              <Icon size={15} aria-hidden="true" />
              {shortcut.label}
            </SealButton>
          ) : null}
          <SealButton
            loading={upgradingPending && !isUpgrading}
            loadingLabel="升级中"
            disabled={upgradeDisabled}
            onClick={() => void upgradeBuilding(buildingType)}
            className="min-w-0 flex-1 px-3"
          >
            <Trophy size={16} aria-hidden="true" />
            {isUpgrading
              ? '升级中'
              : nextUpgrade
                ? insufficientCopper
                  ? '铜钱不足'
                  : `升级 Lv.${nextUpgrade.level}`
                : '已满级'}
          </SealButton>
        </div>
      }
    >
      <div className="flex items-center gap-2.5 pb-1">
        <img
          src={getBuildingIconUrl(buildingType)}
          alt=""
          className="h-[40px] w-[40px] shrink-0 rounded-[12px] bg-white/[0.05] object-cover"
          onError={(event) => {
            event.currentTarget.style.display = 'none';
          }}
        />
        <p className="min-w-0 flex-1 line-clamp-2 text-[12px] leading-4 text-mist-300">
          {description}
        </p>
      </div>

      {error ? (
        <p role="alert" className="mt-1.5 text-[12px] leading-4 text-cinnabar-400">
          {error}
        </p>
      ) : null}

      {showProductionPanel ? (
        <section className="mt-1">
          {hasProduction ? (
            <StatLine
              label="当前产出"
              value={formatAmounts(building.productionPerHour, '/时')}
              className="py-1"
            />
          ) : null}
          <StatLine
            label="待收产出"
            value={hasPending ? formatAmounts(building.pendingProduction) : '暂无可收产出'}
            className="py-1"
          />
        </section>
      ) : null}

      {effectRows.length > 0 ? (
        <section className="mt-1.5">
          <h3 className="text-[12px] font-semibold text-gold-200">
            建筑效果{nextUpgrade ? ` · 当前 → Lv.${nextUpgrade.level}` : ''}
          </h3>
          {effectRows.map((row) => (
            <StatLine
              key={row.kind}
              label={row.label}
              className="py-1"
              value={
                <span className="inline-flex items-center gap-1">
                  <span>{row.currentText}</span>
                  {row.changed && row.nextText ? (
                    <>
                      <ArrowRight size={13} className="text-jade-300" aria-hidden="true" />
                      <span className="text-jade-300">{row.nextText}</span>
                    </>
                  ) : null}
                </span>
              }
            />
          ))}
        </section>
      ) : null}

      <section className="mt-1.5">
        {nextUpgrade ? (
          <>
            <StatLine
              label={`升级至 Lv.${nextUpgrade.level} 消耗`}
              className="py-1"
              value={
                <span className={insufficientCopper ? 'text-cinnabar-400' : 'text-gold-100'}>
                  铜钱 {formatNumber(nextUpgrade.copperCost)}
                  <span className="ml-1 text-[12px] text-mist-400">
                    （持有 {formatNumber(copper)}）
                  </span>
                </span>
              }
            />
            <StatLine
              label="升级耗时"
              value={formatDurationText(nextUpgrade.timeSec)}
              className="py-1"
            />
          </>
        ) : (
          <StatLine label="建筑品阶" value="已达当前上限" className="py-1" />
        )}
      </section>

      {isUpgrading ? (
        <section className="mt-1.5">
          <StatLine
            label={
              <span className="inline-flex items-center gap-1 text-gold-200">
                <Clock3 size={13} aria-hidden="true" />
                升级剩余
              </span>
            }
            value={remainingMs > 0 ? formatCountdown(remainingMs) : '即将完成'}
            className="py-1"
          />
        </section>
      ) : null}
    </FloatingDrawer>
  );
}
