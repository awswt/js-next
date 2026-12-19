import { useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { computeCombatPower, type HeroState } from '@js/shared';
import { formationApi } from '../../../net/http';
import { usePlayerStore } from '../../../stores/player-store';
import { useUiStore } from '../../../stores/ui-store';
import { formatNumber } from '../../../lib/format';
import {
  DRAG_THRESHOLD_PX,
  buildInitialDraft,
  type ActiveDrag,
  type DragOver,
  type DragSource,
  type DragVisual,
} from './formation-utils';

export function useFormationState() {
  const snapshot = usePlayerStore((state) => state.snapshot);
  const applySnapshot = usePlayerStore((state) => state.applySnapshot);
  const pushToast = useUiStore((state) => state.pushToast);

  const heroes = snapshot?.heroes ?? [];
  const [draft, setDraft] = useState<Record<number, string>>(() =>
    buildInitialDraft(snapshot?.formation ?? []),
  );
  const [selectedHeroId, setSelectedHeroId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const [dragVisual, setDragVisual] = useState<DragVisual | null>(null);
  const [dragOver, setDragOver] = useState<DragOver>(null);
  const dragRef = useRef<ActiveDrag | null>(null);
  const suppressClickUntilRef = useRef(0);

  const heroById = useMemo(() => new Map(heroes.map((hero) => [hero.id, hero])), [heroes]);
  const deployedSlotByHero = useMemo(() => {
    const map = new Map<string, number>();
    for (const [slotKey, heroId] of Object.entries(draft)) map.set(heroId, Number(slotKey));
    return map;
  }, [draft]);

  const selectedHero: HeroState | null = selectedHeroId ? (heroById.get(selectedHeroId) ?? null) : null;
  const deployedCount = Object.keys(draft).length;

  const draftPower = useMemo(() => {
    const statsList: Array<HeroState['stats']> = [];
    for (const heroId of Object.values(draft)) {
      const hero = heroById.get(heroId);
      if (hero) statsList.push(hero.stats);
    }
    return computeCombatPower(statsList);
  }, [draft, heroById]);

  /** 先手值预览：与战斗引擎默认规则一致，总速度高的一方先手 */
  const draftInitiative = useMemo(() => {
    let total = 0;
    for (const heroId of Object.values(draft)) {
      const hero = heroById.get(heroId);
      if (hero) total += hero.stats.speed;
    }
    return Math.round(total);
  }, [draft, heroById]);

  const clickSuppressed = () => performance.now() < suppressClickUntilRef.current;

  /** 把武将放入目标阵位：目标已有其他武将时与之互换；若武将在候补则替换原阵位武将（原武将下阵）。 */
  const assignHeroToSlot = (heroId: string, slot: number) => {
    setDraft((prev) => {
      const next: Record<number, string> = { ...prev };
      let fromSlot: number | null = null;
      for (const [slotKey, occupantId] of Object.entries(next)) {
        if (occupantId === heroId) fromSlot = Number(slotKey);
      }
      const targetOccupant = next[slot];
      if (fromSlot !== null) delete next[fromSlot];
      if (fromSlot !== null && targetOccupant !== undefined && targetOccupant !== heroId) {
        next[fromSlot] = targetOccupant;
      }
      next[slot] = heroId;
      return next;
    });
    setSelectedHeroId(null);
    setHint(null);
  };

  /** 武将下阵；主角必须上阵，不允许下阵。 */
  const benchHero = (heroId: string): boolean => {
    const hero = heroById.get(heroId);
    if (hero?.isMainHero) {
      setHint('主角必须上阵，不能下阵（可移动到其他阵位）');
      return false;
    }
    setDraft((prev) => {
      const next: Record<number, string> = { ...prev };
      for (const [slotKey, occupantId] of Object.entries(next)) {
        if (occupantId === heroId) delete next[Number(slotKey)];
      }
      return next;
    });
    setSelectedHeroId(null);
    setHint(null);
    return true;
  };

  const handleRosterClick = (heroId: string) => {
    if (clickSuppressed()) return;
    setHint(null);
    setSelectedHeroId((current) => (current === heroId ? null : heroId));
  };

  const handleSlotClick = (slot: number) => {
    if (clickSuppressed()) return;
    setHint(null);
    const occupantId = draft[slot];
    if (!selectedHeroId) {
      if (occupantId) setSelectedHeroId(occupantId);
      else setHint('请先在右侧（或下方）武将列表中点选一名武将');
      return;
    }
    assignHeroToSlot(selectedHeroId, slot);
  };

  const handleRemoveSelected = () => {
    if (!selectedHeroId) return;
    benchHero(selectedHeroId);
  };

  const handleDragPointerDown = (
    event: ReactPointerEvent<HTMLButtonElement>,
    heroId: string,
    source: DragSource,
  ) => {
    if (saving) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (dragRef.current) return;
    dragRef.current = {
      heroId,
      source,
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      startX: event.clientX,
      startY: event.clientY,
      active: false,
    };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // 部分合成事件不支持指针捕获时退化为普通指针移动监听
    }
  };

  const handleDragPointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (!drag.active) {
      const distance = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY);
      if (distance < DRAG_THRESHOLD_PX) return;
      drag.active = true;
      setSelectedHeroId(null);
    }
    const hero = heroById.get(drag.heroId);
    if (hero) {
      setDragVisual({
        heroId: hero.id,
        name: hero.name,
        templateId: hero.templateId,
        x: event.clientX,
        y: event.clientY,
      });
    }
    const under = document.elementFromPoint(event.clientX, event.clientY);
    const slotEl = under instanceof Element ? under.closest<HTMLElement>('[data-formation-slot]') : null;
    if (slotEl) {
      const slot = Number(slotEl.dataset.formationSlot);
      if (Number.isInteger(slot) && slot >= 0 && slot <= 8) {
        setDragOver((prev) => (prev?.type === 'slot' && prev.slot === slot ? prev : { type: 'slot', slot }));
        return;
      }
    }
    if (under instanceof Element && under.closest('[data-formation-roster]')) {
      setDragOver((prev) => (prev?.type === 'roster' ? prev : { type: 'roster' }));
      return;
    }
    setDragOver((prev) => (prev === null ? prev : null));
  };

  const finishDrag = (event: ReactPointerEvent<HTMLButtonElement>, cancelled: boolean) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch {
      // 捕获已释放时忽略
    }
    setDragVisual(null);
    setDragOver(null);
    if (!drag.active) return;
    suppressClickUntilRef.current = performance.now() + (drag.pointerType === 'touch' ? 450 : 80);
    if (cancelled) return;
    const under = document.elementFromPoint(event.clientX, event.clientY);
    const slotEl = under instanceof Element ? under.closest<HTMLElement>('[data-formation-slot]') : null;
    if (slotEl) {
      const slot = Number(slotEl.dataset.formationSlot);
      if (Number.isInteger(slot) && slot >= 0 && slot <= 8) assignHeroToSlot(drag.heroId, slot);
      return;
    }
    if (under instanceof Element && under.closest('[data-formation-roster]')) {
      benchHero(drag.heroId);
    }
  };

  const handleDragPointerUp = (event: ReactPointerEvent<HTMLButtonElement>) => finishDrag(event, false);
  const handleDragPointerCancel = (event: ReactPointerEvent<HTMLButtonElement>) => finishDrag(event, true);

  const handleReset = () => {
    setDraft(buildInitialDraft(snapshot?.formation ?? []));
    setSelectedHeroId(null);
    setHint(null);
  };

  const handleSave = async () => {
    if (saving) return;
    const formation = Object.entries(draft)
      .map(([slotKey, heroId]) => ({ slot: Number(slotKey), heroId }))
      .sort((a, b) => a.slot - b.slot);
    if (formation.length === 0) {
      setHint('至少需要上阵 1 名武将');
      return;
    }
    const mainHero = heroes.find((hero) => hero.isMainHero);
    if (mainHero && !formation.some((item) => item.heroId === mainHero.id)) {
      setHint('主角必须上阵，请把主角放入任意阵位');
      return;
    }
    setSaving(true);
    try {
      const response = await formationApi.update(formation);
      applySnapshot(response.playerState);
      setDraft(buildInitialDraft(response.formation));
      setSelectedHeroId(null);
      setHint(null);
      pushToast({
        tone: 'success',
        title: '布阵已保存',
        message: `上阵 ${response.formation.length} 人 · 战力 ${formatNumber(response.combatPower)}`,
      });
    } catch {
      // apiRequest 已提示具体错误
    } finally {
      setSaving(false);
    }
  };

  return {
    heroes,
    draft,
    heroById,
    deployedSlotByHero,
    selectedHeroId,
    selectedHero,
    deployedCount,
    draftPower,
    draftInitiative,
    saving,
    hint,
    dragVisual,
    dragOver,
    handleRosterClick,
    handleSlotClick,
    handleRemoveSelected,
    handleDragPointerDown,
    handleDragPointerMove,
    handleDragPointerUp,
    handleDragPointerCancel,
    handleReset,
    handleSave,
  };
}
