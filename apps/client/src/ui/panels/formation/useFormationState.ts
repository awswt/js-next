import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import {
  computeCombatPower,
  computeFormationCombatPower,
  evaluateFormationUnlock,
  getFormationDeploySlotBonus,
  normalizeFormationTemplateId,
  previewFormationPower,
  type FormationOption,
  type FormationSet,
  type FormationTemplateId,
  type HeroState,
} from '@js/shared';
import { formationApi } from '../../../net/http';
import { usePlayerStore } from '../../../stores/player-store';
import { useUiStore } from '../../../stores/ui-store';
import { formatNumber } from '../../../lib/format';
import {
  DRAG_THRESHOLD_PX,
  ROSTER_LONG_PRESS_MS,
  buildInitialDraft,
  buildFallbackFormationOptions,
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
  const playerLevel = snapshot?.player.level ?? 1;
  const techLevels = snapshot?.techSpirit?.techLevels;
  const [draft, setDraft] = useState<Record<number, string>>(() =>
    buildInitialDraft(snapshot?.formation ?? []),
  );
  const [selectedHeroId, setSelectedHeroId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const [dragVisual, setDragVisual] = useState<DragVisual | null>(null);
  const [dragOver, setDragOver] = useState<DragOver>(null);
  const [selectedTemplateId, setSelectedTemplateId] = useState<FormationTemplateId>(() =>
    normalizeFormationTemplateId(snapshot?.formationTemplateId),
  );
  const [serverFormations, setServerFormations] = useState<readonly FormationOption[] | null>(null);
  const [serverDeploy, setServerDeploy] = useState<{
    slots: number;
    templateId: FormationTemplateId;
    baseSlots?: number;
  } | null>(null);
  const [newbieFormationIds, setNewbieFormationIds] = useState<readonly number[]>([]);
  const [sets, setSets] = useState<readonly FormationSet[]>([]);
  const [activeSetId, setActiveSetId] = useState<string | null>(null);
  const [presetName, setPresetName] = useState('');
  const [presetBusy, setPresetBusy] = useState(false);
  const dragRef = useRef<ActiveDrag | null>(null);
  const suppressClickUntilRef = useRef(0);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [options, setsResponse] = await Promise.all([formationApi.options(), formationApi.listSets()]);
        if (cancelled) return;
        setServerFormations(options.formations);
        if (options.deploySlots !== undefined) {
          setServerDeploy({
            slots: options.deploySlots,
            templateId: options.currentTemplateId,
            ...(options.baseDeploySlots !== undefined
              ? { baseSlots: options.baseDeploySlots }
              : {}),
          });
        }
        setNewbieFormationIds(options.newbieFormations.map((item) => item.id));
        setSelectedTemplateId(options.currentTemplateId);
        setSets(setsResponse.sets);
        setActiveSetId(setsResponse.activeSetId);
      } catch {
        // apiRequest 已提示具体错误；保留共享定义的首屏降级投影
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (snapshot?.formationTemplateId) {
      setSelectedTemplateId(normalizeFormationTemplateId(snapshot.formationTemplateId));
    }
  }, [snapshot?.formationTemplateId]);

  const formations = useMemo<readonly FormationOption[]>(() => {
    const base = serverFormations ?? buildFallbackFormationOptions(playerLevel, techLevels);
    return base.map((option) => ({
      ...option,
      unlocked: techLevels
        ? evaluateFormationUnlock(option.id, playerLevel, techLevels).unlocked
        : serverFormations
          ? option.unlocked
          : evaluateFormationUnlock(option.id, playerLevel).unlocked,
    }));
  }, [serverFormations, playerLevel, techLevels]);

  const maxDeploySlots = useMemo(() => {
    if (!techLevels) return serverDeploy?.slots ?? 8;
    if (serverDeploy) {
      const base =
        serverDeploy.baseSlots ??
        serverDeploy.slots - getFormationDeploySlotBonus(serverDeploy.templateId, techLevels);
      return Math.max(
        1,
        Math.min(8, base + getFormationDeploySlotBonus(selectedTemplateId, techLevels)),
      );
    }
    return Math.max(
      1,
      Math.min(8, 3 + getFormationDeploySlotBonus(selectedTemplateId, techLevels)),
    );
  }, [serverDeploy, selectedTemplateId, techLevels]);

  const selectedTemplate = useMemo(
    () => formations.find((option) => option.id === selectedTemplateId) ?? formations[0],
    [formations, selectedTemplateId],
  );

  const heroById = useMemo(() => new Map(heroes.map((hero) => [hero.id, hero])), [heroes]);
  const deployedSlotByHero = useMemo(() => {
    const map = new Map<string, number>();
    for (const [slotKey, heroId] of Object.entries(draft)) map.set(heroId, Number(slotKey));
    return map;
  }, [draft]);

  const selectedHero: HeroState | null = selectedHeroId ? (heroById.get(selectedHeroId) ?? null) : null;
  const deployedCount = Object.keys(draft).length;

  const draftStats = useMemo(() => {
    const statsList: Array<HeroState['stats']> = [];
    for (const heroId of Object.values(draft)) {
      const hero = heroById.get(heroId);
      if (hero) statsList.push(hero.stats);
    }
    return statsList;
  }, [draft, heroById]);

  const draftBasePower = useMemo(() => computeCombatPower(draftStats), [draftStats]);
  const draftPower = useMemo(
    () => computeFormationCombatPower(draftStats, selectedTemplateId),
    [draftStats, selectedTemplateId],
  );
  const powerPreview = useMemo(() => {
    const preview = previewFormationPower(draftStats, selectedTemplateId);
    if (preview) return preview;
    return {
      templateId: selectedTemplateId,
      templateName: selectedTemplate?.name ?? '',
      basePower: draftBasePower,
      power: draftPower,
      delta: draftPower - draftBasePower,
      deltaPct: draftBasePower > 0 ? (draftPower - draftBasePower) / draftBasePower : 0,
      effectText: selectedTemplate?.effectText ?? '无阵型加成',
      effects: selectedTemplate?.effects ?? {},
    };
  }, [draftStats, selectedTemplateId, selectedTemplate, draftBasePower, draftPower]);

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
    const isAlreadyDeployed = Object.values(draft).includes(heroId);
    const targetOccupied = draft[slot] !== undefined;
    if (!isAlreadyDeployed && !targetOccupied && deployedCount >= maxDeploySlots) {
      setHint(`当前最多可上阵 ${maxDeploySlots} 名武将（可替换已有阵位武将，或先下阵再上阵）`);
      return;
    }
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

  const clearDragTimer = (drag: ActiveDrag | null) => {
    if (drag?.longPressTimer != null) {
      window.clearTimeout(drag.longPressTimer);
      drag.longPressTimer = null;
    }
  };

  useEffect(() => {
    return () => {
      clearDragTimer(dragRef.current);
    };
  }, []);

  const activateDrag = (
    targetEl: HTMLButtonElement | null,
    drag: ActiveDrag,
    clientX: number,
    clientY: number,
  ) => {
    clearDragTimer(drag);
    drag.active = true;
    setSelectedHeroId(null);
    if (targetEl) {
      try {
        if (!targetEl.hasPointerCapture(drag.pointerId)) {
          targetEl.setPointerCapture(drag.pointerId);
        }
      } catch {
        // 部分合成事件不支持指针捕获时退化为普通指针移动监听
      }
    }
    const hero = heroById.get(drag.heroId);
    if (hero) {
      setDragVisual({
        heroId: hero.id,
        name: hero.name,
        templateId: hero.templateId,
        x: clientX,
        y: clientY,
      });
    }
  };

  const handleDragPointerDown = (
    event: ReactPointerEvent<HTMLButtonElement>,
    heroId: string,
    source: DragSource,
  ) => {
    if (saving) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (dragRef.current) return;
    const isTouchRoster = source === 'roster' && event.pointerType !== 'mouse';
    const targetEl = event.currentTarget;
    const drag: ActiveDrag = {
      heroId,
      source,
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      startX: event.clientX,
      startY: event.clientY,
      active: false,
      cancelledByScroll: false,
      longPressTimer: null,
    };
    dragRef.current = drag;

    if (isTouchRoster) {
      // 触屏列表不抢占 pointerdown，优先保留原生纵向拖滑滚动；长按或横向拖出再进入拖拽上阵
      drag.longPressTimer = window.setTimeout(() => {
        if (dragRef.current !== drag || drag.active || drag.cancelledByScroll) return;
        activateDrag(targetEl, drag, drag.startX, drag.startY);
      }, ROSTER_LONG_PRESS_MS);
      return;
    }

    try {
      targetEl.setPointerCapture(event.pointerId);
    } catch {
      // 部分合成事件不支持指针捕获时退化为普通指针移动监听
    }
  };

  const handleDragPointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId || drag.cancelledByScroll) return;
    if (!drag.active) {
      const dx = event.clientX - drag.startX;
      const dy = event.clientY - drag.startY;
      const absX = Math.abs(dx);
      const absY = Math.abs(dy);
      const isTouchRoster = drag.source === 'roster' && drag.pointerType !== 'mouse';
      if (isTouchRoster) {
        if (absY >= DRAG_THRESHOLD_PX && absY >= absX) {
          // 明显纵向滑动：放弃本次拖拽，交由浏览器原生 touch-pan-y 流畅滚动列表
          clearDragTimer(drag);
          drag.cancelledByScroll = true;
          return;
        }
        if (absX >= DRAG_THRESHOLD_PX && absX > absY * 1.2) {
          activateDrag(event.currentTarget, drag, event.clientX, event.clientY);
        } else {
          return;
        }
      } else {
        const distance = Math.hypot(dx, dy);
        if (distance < DRAG_THRESHOLD_PX) return;
        activateDrag(event.currentTarget, drag, event.clientX, event.clientY);
      }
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
      if (Number.isInteger(slot) && slot >= 0 && slot <= 7) {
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
    clearDragTimer(drag);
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
    if (!drag.active || drag.cancelledByScroll) return;
    suppressClickUntilRef.current = performance.now() + (drag.pointerType === 'touch' ? 450 : 80);
    if (cancelled) return;
    const under = document.elementFromPoint(event.clientX, event.clientY);
    const slotEl = under instanceof Element ? under.closest<HTMLElement>('[data-formation-slot]') : null;
    if (slotEl) {
      const slot = Number(slotEl.dataset.formationSlot);
      if (Number.isInteger(slot) && slot >= 0 && slot <= 7) assignHeroToSlot(drag.heroId, slot);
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
    setSelectedTemplateId(normalizeFormationTemplateId(snapshot?.formationTemplateId));
    setSelectedHeroId(null);
    setHint(null);
  };

  const handleSelectTemplate = (templateId: FormationTemplateId) => {
    const option = formations.find((item) => item.id === templateId);
    if (!option) return;
    if (!option.unlocked) {
      const evaluation = evaluateFormationUnlock(templateId, playerLevel, techLevels);
      setHint(
        evaluation.reason === 'TECH_LOCKED'
          ? `阵型「${option.name}」尚未解锁：需先在科技树研习「${option.name}」科技 Lv.${evaluation.requiredTechLevel ?? 1}`
          : `阵型「${option.name}」尚未解锁：需要玩家等级 Lv.${option.requiredLevel}（当前 Lv.${playerLevel}）`,
      );
      return;
    }
    setSelectedTemplateId(templateId);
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
      const response = await formationApi.update(formation, selectedTemplateId);
      applySnapshot(response.playerState);
      setDraft(buildInitialDraft(response.formation));
      setSelectedTemplateId(response.formationTemplateId);
      setSets((prev) => prev.map((item) => ({ ...item, active: false })));
      setActiveSetId(null);
      setSelectedHeroId(null);
      setHint(null);
      pushToast({
        tone: 'success',
        title: '布阵已保存',
        message: `上阵 ${response.formation.length} 人 · 阵型 ${selectedTemplate?.name ?? response.formationTemplateId} · 战力 ${formatNumber(response.combatPower)}`,
      });
    } catch {
      // apiRequest 已提示具体错误
    } finally {
      setSaving(false);
    }
  };

  const handleSavePreset = async () => {
    if (presetBusy) return;
    const name = presetName.trim();
    if (!name) {
      setHint('请输入阵容预设名称');
      return;
    }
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
    setPresetBusy(true);
    try {
      const response = await formationApi.saveSet({
        name,
        formationTemplateId: selectedTemplateId,
        heroes: formation,
      });
      setSets(response.sets);
      setActiveSetId(response.sets.find((item) => item.active)?.id ?? null);
      setPresetName('');
      setHint(null);
      pushToast({
        tone: 'success',
        title: '阵容预设已保存',
        message: `「${name}」· 上阵 ${formation.length} 人 · 阵型 ${selectedTemplate?.name ?? selectedTemplateId}`,
      });
    } catch {
      // apiRequest 已提示具体错误
    } finally {
      setPresetBusy(false);
    }
  };

  const handleActivateSet = async (setId: string) => {
    if (presetBusy) return;
    setPresetBusy(true);
    try {
      const response = await formationApi.activateSet(setId);
      applySnapshot(response.playerState);
      setDraft(buildInitialDraft(response.formation));
      setSelectedTemplateId(response.formationTemplateId);
      setSets((prev) => prev.map((item) => ({ ...item, active: item.id === response.set.id })));
      setActiveSetId(response.set.id);
      setSelectedHeroId(null);
      setHint(null);
      pushToast({
        tone: 'success',
        title: '阵容预设已切换',
        message: `「${response.set.name}」· 阵型 ${response.formationTemplateId} · 战力 ${formatNumber(response.combatPower)}`,
      });
    } catch {
      // apiRequest 已提示具体错误
    } finally {
      setPresetBusy(false);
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
    maxDeploySlots,
    formations,
    selectedTemplateId,
    selectedTemplate,
    draftBasePower,
    draftPower,
    powerPreview,
    sets,
    activeSetId,
    presetName,
    setPresetName,
    presetBusy,
    newbieFormationIds,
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
    handleSelectTemplate,
    handleSavePreset,
    handleActivateSet,
  };
}
