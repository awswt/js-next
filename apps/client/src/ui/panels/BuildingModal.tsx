import { useEffect, useState } from 'react';
import {
  ArrowRight,
  Clock3,
  CloudOff,
  LoaderCircle,
  Sparkles,
  Sprout,
  Trophy,
} from 'lucide-react';
import type { BuildingEffectKind, BuildingType } from '@js/shared';
import { BUILDING_TYPE_LABELS } from '@js/shared';
import { usePlayerStore } from '../../stores/player-store';
import { useUiStore } from '../../stores/ui-store';
import type { ModalInput } from '../../stores/ui-store';
import {
  formatCountdown,
  formatDurationText,
  formatNumber,
} from '../../lib/format';
import { BUILDING_DESCRIPTIONS, BUILDING_ICONS } from '../lib/building-visuals';
import { getBuildingIconUrl } from '../../lib/p7-assets';
import { ModalHeader } from '../components/ModalChrome';
import { ResourceAmountChips } from '../components/ResourceChips';
import { FOCUS_RING, TOUCH_TARGET } from '../lib/styles';

function hasPositiveAmount(amounts: Record<string, number>): boolean {
  return Object.values(amounts).some((value) => Number.isFinite(value) && value > 0);
}

const BUILDING_EFFECT_META: Record<
  BuildingEffectKind,
  { label: string; format: (value: number) => string }
> = {
  MAX_BUILDING_LEVEL: { label: '建筑等级上限', format: (v) => `Lv.${v}` },
  MAX_HERO_LEVEL: { label: '武将等级上限', format: (v) => `Lv.${v}` },
  DEPLOY_SLOTS: { label: '上阵人数上限', format: (v) => `${v} 人` },
  ARMY_ATK_PCT: { label: '全军攻击加成', format: (v) => `+${v}%` },
  ARMY_DEF_PCT: { label: '全军防御加成', format: (v) => `+${v}%` },
  ARMY_HP_PCT: { label: '全军生命加成', format: (v) => `+${v}%` },
  COPPER_PER_HOUR: { label: '铜钱产出', format: (v) => `${formatNumber(v)}/时` },
  SPIRIT_PER_HOUR: { label: '灵晶产出', format: (v) => `${formatNumber(v)}/时` },
  EQUIP_ENHANCE_CAP: { label: '装备强化上限', format: (v) => `+${v} 级` },
  EQUIP_ENHANCE_PCT: { label: '装备强化收益', format: (v) => `+${v}%` },
  RECRUIT_DISCOUNT_PCT: { label: '铜钱招贤折扣', format: (v) => `-${v}%` },
  UNLOCK_FEATURE: { label: '功能解锁', format: (v) => `阶段 ${v}` },
};

const BUILDING_SHORTCUT: Partial<Record<BuildingType, { label: string; modal: ModalInput }>> = {
  BARRACKS: { label: '前往武将', modal: { type: 'roster' } },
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
  for (const eff of currentEffects) {
    if (eff.kind === 'UNLOCK_FEATURE') continue;
    if (!currentMap.has(eff.kind)) order.push(eff.kind);
    currentMap.set(eff.kind, eff.value);
  }
  const nextMap = new Map<BuildingEffectKind, number>();
  if (nextEffects) {
    for (const eff of nextEffects) {
      if (eff.kind === 'UNLOCK_FEATURE') continue;
      if (!currentMap.has(eff.kind) && !nextMap.has(eff.kind)) order.push(eff.kind);
      nextMap.set(eff.kind, eff.value);
    }
  }
  return order.map((kind) => {
    const meta = BUILDING_EFFECT_META[kind];
    const cur = currentMap.get(kind);
    const next = nextMap.get(kind);
    const currentText = cur !== undefined ? meta.format(cur) : '未解锁';
    const nextText = next !== undefined ? meta.format(next) : null;
    const changed = next !== undefined && next !== cur;
    return { kind, label: meta.label, currentText, nextText, changed };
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

  const isUpgrading = building?.isUpgrading ?? false;
  const finishAt = building?.upgradeFinishAt ?? null;
  const remainingMs = isUpgrading && finishAt !== null ? Math.max(0, finishAt - now) : 0;

  useEffect(() => {
    if (!isUpgrading || finishAt === null) {
      return;
    }
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [isUpgrading, finishAt]);

  // 到达完工时刻后静默拉取权威快照；若客户端时钟略快于服务端导致尚未完工，下一秒（now 更新）会自动重试。
  useEffect(() => {
    if (!isUpgrading || finishAt === null) return;
    if (finishAt - now > 0) return;
    const timer = window.setTimeout(() => {
      void fetchState({ silent: true });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [isUpgrading, finishAt, now, fetchState]);

  const label = BUILDING_TYPE_LABELS[buildingType];
  const Icon = BUILDING_ICONS[buildingType];
  const description = BUILDING_DESCRIPTIONS[buildingType];

  if (!building) {
    return (
      <div className="flex max-h-[calc(100dvh_-_16px)] min-h-0 w-full flex-col">
        <ModalHeader
          eyebrow="浮空主城 · 建筑"
          title={label}
          subtitle="建筑详情"
          icon={<Icon size={20} strokeWidth={1.9} aria-hidden="true" />}
          onClose={closeModal}
        />
        <div className="thin-scroll flex min-h-0 flex-1 flex-col items-center justify-center gap-2.5 overflow-y-auto px-4 py-6 text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl border border-gold-300/30 bg-ink-950/50 text-gold-300">
            <CloudOff size={22} strokeWidth={1.8} aria-hidden="true" />
          </span>
          <p className="font-display text-base font-semibold text-gold-200">
            未找到「{label}」的建筑数据
          </p>
          <p className="max-w-sm text-xs leading-relaxed text-mist-300">
            云城可能尚未同步或已离线。请稍后重试，或重新入籍后查看主城建筑。
          </p>
          <button
            type="button"
            onClick={() => closeModal()}
            className={`ghost-button mt-1 inline-flex items-center justify-center rounded-xl px-5 text-sm font-semibold ${TOUCH_TARGET} ${FOCUS_RING} transition-transform duration-150 active:scale-[0.97]`}
          >
            知道了
          </button>
        </div>
      </div>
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
  const upgradeLevel = nextUpgrade?.level ?? building.level + 1;
  const collectDisabled = collecting || !hasPending;
  const upgradeDisabled =
    isUpgrading || upgradingPending || nextUpgrade === null || insufficientCopper;
  const effectRows = buildEffectRows(building.effects ?? [], nextUpgrade?.effects ?? null);
  const shortcut = BUILDING_SHORTCUT[buildingType];

  const handleShortcut = () => {
    if (!shortcut) return;
    closeModal();
    openModal(shortcut.modal);
  };

  return (
    <div className="flex max-h-[calc(100dvh_-_16px)] min-h-0 w-full flex-col">
      <ModalHeader
        eyebrow="浮空主城 · 建筑"
        title={label}
        badge={
          <span className="tabular rounded-lg border border-gold-300/40 bg-gold-400/10 px-2 py-0.5 text-[11px] font-semibold leading-none text-gold-200">
            Lv.{building.level}
          </span>
        }
        subtitle={description}
        icon={
          <img
            src={getBuildingIconUrl(buildingType)}
            alt={label}
            className="h-7 w-7 rounded-lg object-cover"
            onError={(e) => {
              e.currentTarget.style.display = 'none';
            }}
          />
        }
        onClose={closeModal}
      />

      <div className="thin-scroll min-h-0 flex-1 overflow-y-auto p-2.5 sm:p-3.5">
        {error ? (
          <p
            role="alert"
            className="mb-2 rounded-xl border border-cinnabar-500/40 bg-cinnabar-600/10 px-2.5 py-2 text-[11px] leading-snug text-cinnabar-400 sm:text-xs"
          >
            {error}
          </p>
        ) : null}

        <div className="grid gap-2.5 sm:grid-cols-2 sm:gap-3">
          <div className="flex flex-col gap-2.5">
            {showProductionPanel ? (
              <>
                <section className="rounded-xl border border-gold-300/20 bg-ink-950/30 p-2.5">
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold tracking-wide text-mist-100">当前产出</h3>
                    <span className="text-[10px] text-mist-500">每小时</span>
                  </div>
                  <ResourceAmountChips
                    amounts={building.productionPerHour}
                    suffix="/时"
                    emptyText="当前无产出"
                  />
                </section>

                <section className="rounded-xl border border-jade-400/25 bg-jade-700/10 p-2.5">
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold tracking-wide text-mist-100">待收产出</h3>
                    {hasPending ? (
                      <span className="rounded-full border border-jade-400/30 bg-jade-500/10 px-1.5 py-0.5 text-[9px] leading-none text-jade-300">
                        可收取
                      </span>
                    ) : null}
                  </div>
                  <ResourceAmountChips
                    amounts={building.pendingProduction}
                    emptyText="暂无可收产出"
                  />
                </section>
              </>
            ) : null}

            {effectRows.length > 0 ? (
              <section className="rounded-xl border border-gold-300/25 bg-gold-400/[0.06] p-2.5">
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <h3 className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-gold-200">
                    <Sparkles size={13} strokeWidth={2} aria-hidden="true" />
                    建筑效果
                  </h3>
                  {nextUpgrade ? (
                    <span className="text-[10px] text-mist-400">
                      当前 → Lv.{nextUpgrade.level}
                    </span>
                  ) : (
                    <span className="text-[10px] text-gold-300/80">已满级</span>
                  )}
                </div>
                <dl className="flex flex-col gap-1.5 text-[11px] sm:text-xs">
                  {effectRows.map((row) => (
                    <div
                      key={row.kind}
                      className="flex items-center justify-between gap-2 rounded-lg bg-ink-950/35 px-2 py-1"
                    >
                      <dt className="text-mist-300">{row.label}</dt>
                      <dd className="tabular flex items-center gap-1 text-right font-medium text-mist-100">
                        <span>{row.currentText}</span>
                        {row.changed && row.nextText ? (
                          <>
                            <ArrowRight
                              size={11}
                              strokeWidth={2.2}
                              aria-hidden="true"
                              className="text-jade-400/80"
                            />
                            <span className="font-semibold text-jade-300">{row.nextText}</span>
                          </>
                        ) : null}
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            ) : null}
          </div>

          <div className="flex flex-col gap-2.5">
            <section className="rounded-xl border border-gold-300/20 bg-ink-950/30 p-2.5">
              <h3 className="mb-1.5 text-xs font-semibold tracking-wide text-mist-100">升级信息</h3>
              {nextUpgrade ? (
                <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[11px] sm:text-xs">
                  <dt className="text-mist-500">目标等级</dt>
                  <dd className="tabular text-right font-medium text-gold-200">
                    Lv.{nextUpgrade.level}
                  </dd>
                  <dt className="text-mist-500">所需铜钱</dt>
                  <dd
                    className={`tabular text-right font-medium ${
                      insufficientCopper ? 'text-cinnabar-400' : 'text-mist-100'
                    }`}
                  >
                    {formatNumber(nextUpgrade.copperCost)}
                  </dd>
                  <dt className="text-mist-500">持有铜钱</dt>
                  <dd
                    className={`tabular text-right ${
                      insufficientCopper ? 'text-cinnabar-400' : 'text-mist-300'
                    }`}
                  >
                    {formatNumber(copper)}
                  </dd>
                  <dt className="text-mist-500">升级耗时</dt>
                  <dd className="tabular text-right text-mist-100">
                    {formatDurationText(nextUpgrade.timeSec)}
                  </dd>
                  {insufficientCopper ? (
                    <>
                      <dt className="text-cinnabar-400">铜钱不足</dt>
                      <dd className="tabular text-right text-cinnabar-400">
                        还差 {formatNumber(Math.max(0, copperCost - copper))}
                      </dd>
                    </>
                  ) : null}
                </dl>
              ) : (
                <p className="flex items-center gap-1.5 text-xs text-gold-200">
                  <Trophy size={14} strokeWidth={1.9} aria-hidden="true" />
                  已达当前上限
                </p>
              )}
            </section>

            {isUpgrading ? (
              <section className="rounded-xl border border-gold-300/30 bg-gold-400/10 p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-gold-200">
                    <Clock3 size={13} strokeWidth={2} aria-hidden="true" />
                    升级进行中
                  </h3>
                  <span className="tabular text-base font-semibold leading-none text-gold-200 sm:text-lg">
                    {remainingMs > 0 ? formatCountdown(remainingMs) : '即将完成'}
                  </span>
                </div>
                <p className="mt-1.5 text-[10px] leading-snug text-mist-500">
                  倒计时结束后将自动刷新建筑状态，无需手动操作。
                </p>
              </section>
            ) : null}
          </div>
        </div>
      </div>

      <div className="shrink-0 border-t border-gold-300/16 bg-ink-950/20 p-3 sm:p-3.5">
        <div className={showProductionPanel || shortcut ? 'grid grid-cols-2 gap-2.5' : 'grid grid-cols-1'}>
          {showProductionPanel ? (
            <button
              type="button"
              onClick={() => void collectBuilding(buildingType)}
              disabled={collectDisabled}
              aria-busy={collecting}
              className={`inline-flex items-center justify-center gap-1.5 rounded-full px-4 text-xs font-bold tracking-wide disabled:cursor-not-allowed disabled:opacity-45 sm:text-sm ${TOUCH_TARGET} ${FOCUS_RING} transition-[transform,filter] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.97] ${
                hasPending && !collecting ? 'gold-cta' : 'ghost-button'
              }`}
            >
              {collecting ? (
                <LoaderCircle size={15} strokeWidth={2} aria-hidden="true" className="animate-spin" />
              ) : (
                <Sprout size={15} strokeWidth={2} aria-hidden="true" />
              )}
              {collecting ? '收取中…' : '收取产出'}
            </button>
          ) : shortcut ? (
            <button
              type="button"
              onClick={handleShortcut}
              className={`ghost-button inline-flex items-center justify-center gap-1.5 rounded-full px-4 text-xs font-semibold tracking-wide sm:text-sm ${TOUCH_TARGET} ${FOCUS_RING} transition-[transform,filter] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.97]`}
            >
              <Icon size={15} strokeWidth={2} aria-hidden="true" />
              {shortcut.label}
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => void upgradeBuilding(buildingType)}
            disabled={upgradeDisabled}
            aria-busy={upgradingPending && !isUpgrading}
            className={`inline-flex items-center justify-center gap-1.5 rounded-full px-4 text-xs font-semibold tracking-wide disabled:cursor-not-allowed disabled:opacity-45 sm:text-sm ${TOUCH_TARGET} ${FOCUS_RING} transition-[transform,filter] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.97] ${
              nextUpgrade && !insufficientCopper && !isUpgrading
                ? 'jade-button'
                : 'ghost-button border-gold-300/20'
            }`}
          >
            {upgradingPending && !isUpgrading ? (
              <LoaderCircle size={15} strokeWidth={2} aria-hidden="true" className="animate-spin" />
            ) : null}
            {nextUpgrade ? `升级至 Lv.${upgradeLevel}` : '已达当前上限'}
          </button>
        </div>
      </div>
    </div>
  );
}
