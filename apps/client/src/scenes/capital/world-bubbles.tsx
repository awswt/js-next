import { useEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent } from 'react';
import { useFrame } from '@react-three/fiber';
import { Vector3 } from 'three';
import {
  BUILDING_TYPE_LABELS,
  CITY_EVENT_TYPE_LABELS,
  RESOURCE_LABELS,
  type BuildingState,
  type CityEventState,
  type ResourceKey,
} from '@js/shared';
import { formatCompactNumber, formatCountdown } from '../../lib/format';
import { usePlayerStore } from '../../stores/player-store';
import { isDragGestureActive } from './CameraRig';
import { EVENT_VISUALS } from './CityEventNode';
import { forEachReadyBubble, registerBubbleElement } from './bubble-registry';
import { interactWithCityEvent } from './event-actions';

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

/**
 * 升级倒计时：唯一使用 React 定时器的地方（不放进 useFrame）。
 * 倒计时归零后触发一次静默拉取，让服务端完成态落到 store；用 ref 防止重复请求。
 */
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
      className="mt-1.5 flex items-center gap-1.5 whitespace-nowrap rounded-full border border-sky-200/55 bg-ink-900/72 px-2.5 py-1 text-[11px] font-medium text-sky-50 backdrop-blur-md shadow-[0_4px_14px_rgba(12,24,48,0.28)]"
    >
      <span className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-sky-300" />
      {remaining > 0 ? `升级中 ${formatCountdown(remaining)}` : '升级即将完成…'}
    </div>
  );
}

/**
 * 每帧把已注册气泡的世界坐标投影到屏幕，直接写 DOM style（零 setState / 零 Zustand set）。
 * 必须放在 <CameraRig /> 之后挂载：同一帧内先更新相机，再投影。
 */
export function BubbleProjector() {
  const projected = useMemo(() => new Vector3(), []);

  useFrame(({ camera, size }) => {
    camera.updateMatrixWorld();
    forEachReadyBubble((anchor, element) => {
      projected.set(anchor[0], anchor[1], anchor[2]).project(camera);
      const inView =
        projected.z > -1 &&
        projected.z < 1 &&
        projected.x > -1.2 &&
        projected.x < 1.2 &&
        projected.y > -1.2 &&
        projected.y < 1.2;
      if (!inView) {
        if (element.style.visibility !== 'hidden') element.style.visibility = 'hidden';
        return;
      }
      const x = (projected.x * 0.5 + 0.5) * size.width;
      const y = (-projected.y * 0.5 + 0.5) * size.height;
      element.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
      if (element.style.visibility !== 'visible') element.style.visibility = 'visible';
    });
  });

  return null;
}

/** 单个建筑气泡：名称/等级、升级倒计时或「可收菜」按钮（DOM 常规节点，随主 React 根渲染） */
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
        style={{ pointerEvents: 'none', transform: 'translate(-50%, -50%)' }}
        className="flex select-none flex-col items-center"
      >
        <div className="flex items-center gap-1.5 whitespace-nowrap rounded-full border border-gold-200/60 bg-ink-900/68 px-3 py-1 text-[11px] font-semibold tracking-wide text-mist-100 backdrop-blur-md shadow-[0_4px_14px_rgba(12,24,48,0.24)]">
          <span className="liyue-diamond shrink-0" aria-hidden="true" />
          <span>{label}</span>
          <span className="tabular text-gold-300">Lv.{building.level}</span>
        </div>

        {showCountdown && upgradeFinishAt !== null && (
          <UpgradeCountdown key={upgradeFinishAt} finishAt={upgradeFinishAt} />
        )}

        {showCollect && (
          <button
            type="button"
            onClick={handleCollect}
            disabled={collecting}
            title={pending.detail}
            style={{ pointerEvents: 'auto' }}
            className="gold-cta pointer-events-auto mt-1.5 flex min-h-[48px] min-w-[48px] cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-2 text-xs font-bold transition-[transform,filter] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-95 disabled:cursor-wait disabled:opacity-60"
          >
            {collecting ? '收取中…' : `可收菜 +${formatCompactNumber(pending.total)}`}
          </button>
        )}
      </div>
    </div>
  );
}

/** 单个动态事件气泡：类型标签 + 交互按钮（开启宝箱 / 采集灵矿 / 迎战灵兽） */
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
        style={{ pointerEvents: 'none', transform: 'translate(-50%, -50%)' }}
        className="flex select-none flex-col items-center"
      >
        <div
          className="whitespace-nowrap rounded-full border bg-ink-900/68 px-3 py-1 text-[11px] font-semibold tracking-wide backdrop-blur-md shadow-[0_4px_14px_rgba(12,24,48,0.24)]"
          style={{ color: visual.accent, borderColor: `${visual.accent}88` }}
        >
          {typeLabel}
        </div>
        <button
          type="button"
          onClick={handleButtonClick}
          disabled={busy}
          style={{ pointerEvents: 'auto' }}
          className={`pointer-events-auto mt-1.5 flex min-h-[48px] min-w-[48px] cursor-pointer items-center justify-center whitespace-nowrap rounded-full border bg-gradient-to-b px-4 py-2 text-xs font-bold shadow-[0_6px_18px_rgba(14,24,46,0.34)] transition-[transform,filter] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-95 disabled:cursor-wait disabled:opacity-60 ${visual.actionClass}`}
        >
          {busy ? '处理中…' : visual.actionLabel}
        </button>
      </div>
    </div>
  );
}

export interface WorldBubbleLayerProps {
  buildings: readonly BuildingState[];
  events: readonly CityEventState[];
}

/**
 * 主城 DOM 气泡层：叠在 Canvas 之上、HUD（z-20）之下；容器不拦截指针，只有气泡按钮可点。
 * 位置由 Canvas 内的 BubbleProjector 每帧直接写入，不触发 React 重渲染。
 */
export function WorldBubbleLayer({ buildings, events }: WorldBubbleLayerProps) {
  return (
    <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
      {buildings.map((building) => (
        <BuildingBubble key={building.buildingType} building={building} />
      ))}
      {events.map((event) => (
        <EventBubble key={event.id} event={event} />
      ))}
    </div>
  );
}
