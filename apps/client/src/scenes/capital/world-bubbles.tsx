import { useEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent } from 'react';
import { useFrame } from '@react-three/fiber';
import { Flame, Gem, Gift, Sparkles } from 'lucide-react';
import { Vector3 } from 'three';
import {
  BUILDING_TYPE_LABELS,
  CITY_EVENT_TYPE_LABELS,
  RESOURCE_LABELS,
  type BuildingState,
  type CityEventState,
  type ResourceKey,
  type Wp12PlacedBuilding,
} from '@js/shared';
import { formatCompactNumber, formatCountdown } from '../../lib/format';
import { usePlayerStore } from '../../stores/player-store';
import { useUiStore } from '../../stores/ui-store';
import { useWp12CityStore } from '../../stores/wp12-city-store';
import { BUILDING_ICONS } from '../../ui/lib/building-visuals';
import { isDragGestureActive } from './CameraRig';
import { EVENT_VISUALS } from './CityEventNode';
import { forEachReadyBubble, registerBubbleElement } from './bubble-registry';
import { interactWithCityEvent } from './event-actions';
import { resolveWp12CapitalBuildings } from './wp12-projection';

interface PendingSummary {
  total: number;
  detail: string;
}

function summarizePending(pending: Record<string, number>): PendingSummary {
  let total = 0;
  const parts: string[] = [];
  for (const [key, raw] of Object.entries(pending)) {
    const amount = Number.isFinite(raw) ? Math.max(0, Math.floor(raw)) : 0;
    if (amount <= 0) continue;
    total += amount;
    const label = RESOURCE_LABELS[key as ResourceKey] ?? key;
    parts.push(`${label} +${formatCompactNumber(amount)}`);
  }
  return { total, detail: parts.join(' · ') };
}

function UpgradeCountdown({ finishAt }: { finishAt: number }) {
  const [now, setNow] = useState<number>(() => Date.now());
  const syncedRef = useRef(false);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, []);

  const remaining = finishAt - now;

  useEffect(() => {
    if (remaining > 0 || syncedRef.current) return;
    syncedRef.current = true;
    void usePlayerStore.getState().fetchState({ silent: true });
  }, [remaining]);

  return (
    <div
      style={{ pointerEvents: 'none' }}
      className="mt-0.5 flex items-center gap-1 whitespace-nowrap rounded bg-ink-950/82 px-1.5 py-0.5 text-[9px] font-medium text-sky-200 ring-1 ring-sky-300/40"
    >
      <span className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-sky-300" />
      {remaining > 0 ? formatCountdown(remaining) : '即将完成'}
    </div>
  );
}

/**
 * 每帧把已注册锚点的世界坐标投影到屏幕并执行屏幕空间避让（零 setState）：
 * - 钳制在顶部资源栏下方（y >= 62px）与底栏上方（y <= height - 64px），绝不压住顶栏；
 * - 两两 AABB 排斥错开，彻底消灭「钱庄压聚贤馆」「灵泉压遗落」等叠罗汉。
 */
export function BubbleProjector() {
  const projected = useMemo(() => new Vector3(), []);
  const itemsRef = useRef<Array<{ el: HTMLElement; x: number; y: number }>>([]);

  useFrame(({ camera, size }) => {
    camera.updateMatrixWorld();
    const list = itemsRef.current;
    list.length = 0;

    forEachReadyBubble((anchor, element) => {
      projected.set(anchor[0], anchor[1], anchor[2]).project(camera);
      const inView =
        projected.z > -1 &&
        projected.z < 1 &&
        projected.x > -1.04 &&
        projected.x < 1.04 &&
        projected.y > -1.04 &&
        projected.y < 1.04;
      if (!inView) {
        if (element.style.visibility !== 'hidden') element.style.visibility = 'hidden';
        return;
      }
      const rawX = (projected.x * 0.5 + 0.5) * size.width;
      const rawY = (-projected.y * 0.5 + 0.5) * size.height;
      const clampedX = Math.max(48, Math.min(size.width - 48, rawX));
      const clampedY = Math.max(54, Math.min(size.height - 52, rawY));
      list.push({ el: element, x: clampedX, y: clampedY });
    });

    // 4 轮屏幕空间排斥，彻底避免邻近建筑标签与收取徽标互压
    list.sort((a, b) => a.y - b.y);
    for (let pass = 0; pass < 4; pass += 1) {
      for (let i = 0; i < list.length; i += 1) {
        const a = list[i]!;
        for (let j = i + 1; j < list.length; j += 1) {
          const b = list[j]!;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          if (Math.abs(dx) < 82 && Math.abs(dy) < 28) {
            const pushY = (28 - Math.abs(dy)) * 0.6;
            a.y = Math.max(54, a.y - pushY * 0.45);
            b.y = Math.min(size.height - 52, b.y + pushY * 0.85);
            if (Math.abs(dx) < 52) {
              const dir = dx >= 0 ? 1 : -1;
              a.x = Math.min(size.width - 48, Math.max(48, a.x - dir * 9));
              b.x = Math.min(size.width - 48, Math.max(48, b.x + dir * 12));
            }
          }
        }
      }
    }

    for (let i = 0; i < list.length; i += 1) {
      const item = list[i]!;
      item.el.style.transform = `translate3d(${item.x.toFixed(1)}px, ${item.y.toFixed(1)}px, 0)`;
      if (item.el.style.visibility !== 'visible') item.el.style.visibility = 'visible';
    }
  });

  return null;
}

/**
 * 建筑极简铭牌：细窄金线名签 + 待收取时的紧凑金珠图标按钮，彻底避免遮挡 3D 主城建筑。
 */
function BuildingBubble({ building }: { building: BuildingState }) {
  const buildingType = building.buildingType;
  const bubbleId = `building:${buildingType}`;
  const elementRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    registerBubbleElement(bubbleId, elementRef.current);
    return () => registerBubbleElement(bubbleId, null);
  }, [bubbleId]);

  const collecting = usePlayerStore((state) => state.isPending(`collect:${buildingType}`));
  const pending = useMemo(
    () => summarizePending(building.pendingProduction),
    [building.pendingProduction],
  );
  const upgradeFinishAt = building.upgradeFinishAt;
  const showCountdown = building.isUpgrading && upgradeFinishAt !== null;
  const showCollect = !building.isUpgrading && pending.total > 0;
  const label = BUILDING_TYPE_LABELS[buildingType];
  const BuildingIcon = BUILDING_ICONS[buildingType];

  const handleOpenBuilding = (event: ReactMouseEvent<HTMLButtonElement>): void => {
    event.stopPropagation();
    if (isDragGestureActive()) return;
    useUiStore.getState().openModal({ type: 'building', buildingType });
  };

  const handleCollect = (event: ReactMouseEvent<HTMLButtonElement>): void => {
    event.stopPropagation();
    if (isDragGestureActive()) return;
    const store = usePlayerStore.getState();
    if (store.isPending(`collect:${buildingType}`)) return;
    void store.collectBuilding(buildingType);
  };

  return (
    <div
      ref={elementRef}
      data-bubble-id={bubbleId}
      style={{ position: 'absolute', left: 0, top: 0, visibility: 'hidden', pointerEvents: 'none', willChange: 'transform' }}
    >
      <div
        style={{ pointerEvents: 'none', transform: 'translate(-50%, -100%)' }}
        className="flex select-none flex-col items-center"
      >
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleOpenBuilding}
            aria-label={`进入${label}（${building.level}级）`}
            style={{ pointerEvents: 'auto' }}
            className="pointer-events-auto flex h-6 items-center gap-1 whitespace-nowrap rounded-full border border-gold-300/55 bg-ink-950/82 px-2 text-[10px] font-semibold tracking-wide text-mist-100 shadow-[0_3px_10px_rgba(6,12,24,0.55)] backdrop-blur-sm transition-[transform,border-color,background-color] duration-150 hover:border-gold-200 hover:bg-ink-900/95 active:scale-92"
          >
            <BuildingIcon size={10} strokeWidth={2.2} className="shrink-0 text-gold-300" aria-hidden="true" />
            <span>{label}</span>
            <span className="tabular rounded bg-gold-400/20 px-1 py-px text-[9px] font-bold leading-none text-gold-200">
              Lv.{building.level}
            </span>
          </button>

          {showCollect && (
            <button
              type="button"
              onClick={handleCollect}
              disabled={collecting}
              title={`收取 ${pending.detail}`}
              aria-label={`收取${label}产出 ${pending.detail}`}
              style={{ pointerEvents: 'auto' }}
              className="gold-cta pointer-events-auto relative flex h-6 items-center justify-center gap-0.5 whitespace-nowrap rounded-full px-1.5 text-[9px] font-extrabold leading-none shadow-[0_0_12px_rgba(244,211,130,0.65)] transition-[transform,filter] duration-150 active:scale-90 disabled:opacity-60"
            >
              <Sparkles size={10} strokeWidth={2.4} aria-hidden="true" />
              <span className="tabular">+{formatCompactNumber(pending.total)}</span>
            </button>
          )}
        </div>

        <span aria-hidden="true" className="h-1.5 w-px bg-gradient-to-b from-gold-300/70 to-transparent" />

        {showCountdown && upgradeFinishAt !== null && (
          <UpgradeCountdown key={upgradeFinishAt} finishAt={upgradeFinishAt} />
        )}
      </div>
    </div>
  );
}

/** 动态事件极简图腾徽标（无大字胶囊），点击即可交互 */
function EventBubble({ event }: { event: CityEventState }) {
  const bubbleId = `event:${event.id}`;
  const elementRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    registerBubbleElement(bubbleId, elementRef.current);
    return () => registerBubbleElement(bubbleId, null);
  }, [bubbleId]);

  const busy = usePlayerStore((state) => Boolean(state.pendingActions[`event:${event.id}`]));
  const visual = EVENT_VISUALS[event.eventType];
  const typeLabel = CITY_EVENT_TYPE_LABELS[event.eventType];
  const Icon =
    event.eventType === 'TREASURE' ? Gift : event.eventType === 'ORE' ? Gem : Flame;

  const handleButtonClick = (clickEvent: ReactMouseEvent<HTMLButtonElement>): void => {
    clickEvent.stopPropagation();
    if (isDragGestureActive()) return;
    void interactWithCityEvent(event);
  };

  return (
    <div
      ref={elementRef}
      data-bubble-id={bubbleId}
      style={{ position: 'absolute', left: 0, top: 0, visibility: 'hidden', pointerEvents: 'none', willChange: 'transform' }}
    >
      <div
        style={{ pointerEvents: 'none', transform: 'translate(-50%, -100%)' }}
        className="flex select-none flex-col items-center"
      >
        <button
          type="button"
          onClick={handleButtonClick}
          disabled={busy}
          title={`${typeLabel} · ${visual.actionLabel}`}
          aria-label={`${typeLabel}，${visual.actionLabel}`}
          style={{ pointerEvents: 'auto', borderColor: visual.accent }}
          className="pointer-events-auto relative flex h-8 w-8 items-center justify-center rounded-full border-2 bg-ink-950/82 shadow-[0_0_16px_rgba(12,24,48,0.65)] transition-[transform,filter] duration-150 hover:scale-108 active:scale-90 disabled:opacity-55"
        >
          <Icon size={15} strokeWidth={2.2} style={{ color: visual.accent }} aria-hidden="true" />
          <span
            aria-hidden="true"
            className="absolute -bottom-2.5 whitespace-nowrap rounded bg-ink-950/88 px-1 text-[8px] font-bold leading-tight tracking-wide"
            style={{ color: visual.accent }}
          >
            {busy ? '…' : typeLabel.slice(0, 2)}
          </span>
        </button>
      </div>
    </div>
  );
}

/**
 * WP12 2D 主城已建造建筑的 3D 铭牌：名称 + 等级，点击打开主城经营面板。
 */
function Wp12BuildingBubble({ placed }: { placed: Wp12PlacedBuilding }) {
  const bubbleId = `wp12:${placed.id}`;
  const elementRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    registerBubbleElement(bubbleId, elementRef.current);
    return () => registerBubbleElement(bubbleId, null);
  }, [bubbleId]);

  const handleOpen = (clickEvent: ReactMouseEvent<HTMLButtonElement>): void => {
    clickEvent.stopPropagation();
    if (isDragGestureActive()) return;
    useUiStore.getState().openModal({ type: 'wp12', initialTab: 'city' });
  };

  return (
    <div
      ref={elementRef}
      data-bubble-id={bubbleId}
      style={{ position: 'absolute', left: 0, top: 0, visibility: 'hidden', pointerEvents: 'none', willChange: 'transform' }}
    >
      <div
        style={{ pointerEvents: 'none', transform: 'translate(-50%, -100%)' }}
        className="flex select-none flex-col items-center"
      >
        <button
          type="button"
          onClick={handleOpen}
          aria-label={`进入${placed.name}（${placed.level}级，主城经营）`}
          style={{ pointerEvents: 'auto' }}
          className="pointer-events-auto flex h-6 items-center gap-1 whitespace-nowrap rounded-full border border-gold-300/55 bg-ink-950/82 px-2 text-[10px] font-semibold tracking-wide text-mist-100 shadow-[0_3px_10px_rgba(6,12,24,0.55)] backdrop-blur-sm transition-[transform,border-color,background-color] duration-150 hover:border-gold-200 hover:bg-ink-900/95 active:scale-92"
        >
          <span>{placed.name}</span>
          <span className="tabular rounded bg-gold-400/20 px-1 py-px text-[9px] font-bold leading-none text-gold-200">
            Lv.{placed.level}
          </span>
        </button>
        <span aria-hidden="true" className="h-1.5 w-px bg-gradient-to-b from-gold-300/70 to-transparent" />
      </div>
    </div>
  );
}

export interface WorldBubbleLayerProps {
  buildings: readonly BuildingState[];
  events: readonly CityEventState[];
}

export function WorldBubbleLayer({ buildings }: WorldBubbleLayerProps) {
  const city = useWp12CityStore((state) => state.city);
  const wp12Views = useMemo(() => resolveWp12CapitalBuildings(city), [city]);
  return (
    <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
      {buildings.map((building) => (
        <BuildingBubble key={building.buildingType} building={building} />
      ))}
      {wp12Views.map((view) => (
        <Wp12BuildingBubble key={view.placed.id} placed={view.placed} />
      ))}
    </div>
  );
}
