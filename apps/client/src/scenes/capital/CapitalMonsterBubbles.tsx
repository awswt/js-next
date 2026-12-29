/**
 * Wave 6C · T6C-3 主城怪物气泡层（DOM 覆盖层）。
 *
 * 每只未清剿怪物在 `CapitalMonstersLayer` 注册的锚点位置显示一枚可点击气泡：
 * - active：赤红「存活 · 点击挑战」；defeated：流金「已击败 · 点击清剿领奖」；
 * - 已清剿（cleared）不渲染气泡，等待下个周期刷新；
 * - 坐标投影完全交给 `BubbleProjector`（每帧写入 transform），本层不参与帧循环；
 * - 触控目标 ≥44px、支持长文本换行（break-words）、不使用 table/oklch。
 */
import { useEffect, useRef } from 'react';
import type { CapitalMonster } from '@js/shared';
import { isDragGestureActive } from './CameraRig';
import { registerBubbleElement } from './bubble-registry';

export interface CapitalMonsterBubblesProps {
  /** 本人主城怪物实例列表（已清剿项自动隐藏） */
  monsters: readonly CapitalMonster[];
  /** 点击气泡：打开主城怪物面板并定位到该怪物 */
  onSelect?: (monster: CapitalMonster) => void;
}

function bubbleIdOf(monster: CapitalMonster): string {
  return `monster:${monster.id}`;
}

interface MonsterBubbleProps {
  monster: CapitalMonster;
  onSelect?: (monster: CapitalMonster) => void;
}

function MonsterBubble({ monster, onSelect }: MonsterBubbleProps) {
  const bubbleId = bubbleIdOf(monster);
  const boxRef = useRef<HTMLDivElement>(null);
  const active = monster.status === 'active';

  useEffect(() => {
    registerBubbleElement(bubbleId, boxRef.current);
    return () => registerBubbleElement(bubbleId, null);
  }, [bubbleId]);

  const handleClick = (): void => {
    if (isDragGestureActive()) return;
    onSelect?.(monster);
  };

  return (
    <div
      ref={boxRef}
      data-bubble-id={bubbleId}
      style={{
        position: 'absolute',
        left: 0,
        top: 0,
        visibility: 'hidden',
        pointerEvents: 'none',
        willChange: 'transform',
      }}
    >
      <div
        style={{ pointerEvents: 'none', transform: 'translate(-50%, -100%)' }}
        className="flex select-none flex-col items-center pb-1"
      >
        <button
          type="button"
          onClick={handleClick}
          data-testid={`capital-monster-bubble-${monster.id}`}
          aria-label={`${monster.typeName} ${active ? '存活，点击打开主城怪物面板' : '已击败，点击打开主城怪物面板清剿领奖'}`}
          style={{ pointerEvents: 'auto' }}
          className={
            active
              ? 'min-h-[44px] min-w-[44px] max-w-[220px] rounded-2xl border border-rose-300/55 bg-rose-950/78 px-3 py-1.5 text-left text-rose-50 shadow-lg backdrop-blur-md transition-transform active:scale-95'
              : 'min-h-[44px] min-w-[44px] max-w-[220px] rounded-2xl border border-amber-300/60 bg-amber-950/78 px-3 py-1.5 text-left text-amber-50 shadow-lg backdrop-blur-md transition-transform active:scale-95'
          }
        >
          <span className="flex items-center gap-1.5 text-[12px] font-semibold leading-tight">
            <span aria-hidden="true">{active ? '☠' : '✦'}</span>
            <span className="min-w-0 break-words">{monster.typeName}</span>
          </span>
          <span className="mt-0.5 block text-[10px] font-normal leading-snug opacity-85">
            {active ? '存活 · 点击挑战' : '已击败 · 点击清剿'}
          </span>
        </button>
        {/* 气泡尖端：指向怪物模型 */}
        <span
          aria-hidden="true"
          className={
            active
              ? '-mt-px h-2 w-2 rotate-45 border-b border-r border-rose-300/55 bg-rose-950/78'
              : '-mt-px h-2 w-2 rotate-45 border-b border-r border-amber-300/60 bg-amber-950/78'
          }
        />
      </div>
    </div>
  );
}

/**
 * 主城怪物气泡层：与 `WorldBubbleLayer` 同级叠放在 Canvas 之上，同样在暂停/进入战斗时卸载。
 */
export function CapitalMonsterBubbles({ monsters, onSelect }: CapitalMonsterBubblesProps) {
  const visible = monsters.filter((monster) => monster.status !== 'cleared');
  if (visible.length === 0) return null;
  return (
    <div
      data-testid="capital-monster-bubbles"
      className="pointer-events-none absolute inset-0 z-10 overflow-hidden"
    >
      {visible.map((monster) => (
        <MonsterBubble key={monster.id} monster={monster} onSelect={onSelect} />
      ))}
    </div>
  );
}

export default CapitalMonsterBubbles;
