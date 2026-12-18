/**
 * Phase 4 排兵布阵面板。
 *
 * 交互（Pointer Events，鼠标与触屏共用同一套逻辑，touch-action: none）：
 *  - 点击：先点武将卡选中，再点九宫格阵位落位；已上阵武将可再选后换位；
 *  - 拖拽：候补武将拖入空位/已上阵阵位（替换，原阵位清空）；阵位间拖拽互换；阵位拖回武将列表下阵；
 *  - 拖拽期间使用 setPointerCapture 跟手并渲染跟手浮层，松手按落点命中阵位/武将列表结算；
 *  - 主角（isMainHero）必须上阵且不可下阵（拖到列表会被拒绝并提示，与服务端 PUT /formation 校验一致）。
 * 保存后以服务端返回的 playerState / combatPower 为准覆盖本地快照。
 */
import { useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';
import { ArrowLeft, Check, Crown, Save, ShieldAlert, Sparkles, UserMinus, Users } from 'lucide-react';
import { computeCombatPower, computeHeroCombatPower, type HeroState } from '@js/shared';
import { formationApi } from '../../net/http';
import { usePlayerStore } from '../../stores/player-store';
import { useUiStore } from '../../stores/ui-store';
import { formatNumber } from '../../lib/format';
import {
  getFactionTheme,
  getHeroAvatarUrl,
  getHeroCatalogEntry,
  getHeroClassLabel,
  getHeroQualityMeta,
} from '../../assets/hero-visuals';
import { FOCUS_RING, TOUCH_TARGET } from '../lib/styles';

export interface FormationPanelProps {
  onClose: () => void;
}

const SLOT_INDICES = [0, 1, 2, 3, 4, 5, 6, 7, 8] as const;
/** 指针移动超过该阈值才判定为拖拽，避免轻触/点击被误判 */
const DRAG_THRESHOLD_PX = 8;

type DragSource = 'slot' | 'roster';

interface ActiveDrag {
  heroId: string;
  source: DragSource;
  pointerId: number;
  pointerType: string;
  startX: number;
  startY: number;
  active: boolean;
}

interface DragVisual {
  heroId: string;
  name: string;
  templateId: string;
  x: number;
  y: number;
}

type DragOver = { type: 'slot'; slot: number } | { type: 'roster' } | null;

/** 九宫格阅读顺序：slot = rank * 3 + lane；rank 0 为前排 */
function slotLabel(slot: number): string {
  const rank = Math.floor(slot / 3);
  const lane = slot % 3;
  const laneName = lane === 0 ? '左' : lane === 1 ? '中' : '右';
  const rankName = rank === 0 ? '前' : rank === 1 ? '中' : '后';
  return `${rankName}排 · ${laneName}`;
}

function buildInitialDraft(formation: ReadonlyArray<{ slot: number; heroId: string }>): Record<number, string> {
  const draft: Record<number, string> = {};
  for (const item of formation) draft[item.slot] = item.heroId;
  return draft;
}

function HeroAvatar({ templateId, size = 56 }: { templateId: string; size?: number }) {
  const [failed, setFailed] = useState(false);
  const src = failed ? null : getHeroAvatarUrl(templateId);
  if (!src) {
    const entry = getHeroCatalogEntry(templateId);
    const theme = getFactionTheme(entry.faction);
    return (
      <div
        className="flex shrink-0 items-center justify-center rounded-xl border border-gold-300/35 font-display text-base font-black"
        style={{
          width: size,
          height: size,
          background: `radial-gradient(circle at 35% 30%, ${theme.accentHex}38, rgba(10,18,36,0.95))`,
          color: theme.badgeText,
        }}
        title={`${entry.name} · 立绘排产中`}
      >
        {entry.name.slice(0, 1)}
      </div>
    );
  }
  return (
    <img
      src={src}
      alt=""
      width={size}
      height={size}
      draggable={false}
      onError={() => setFailed(true)}
      className="shrink-0 rounded-xl border border-gold-300/35 object-cover object-top"
      style={{ width: size, height: size }}
    />
  );
}

export function FormationPanel({ onClose }: FormationPanelProps) {
  const snapshot = usePlayerStore((state) => state.snapshot);
  const applySnapshot = usePlayerStore((state) => state.applySnapshot);
  const pushToast = useUiStore((state) => state.pushToast);

  const heroes = snapshot?.heroes ?? [];
  const [draft, setDraft] = useState<Record<number, string>>(() => buildInitialDraft(snapshot?.formation ?? []));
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
    // 点选两格：空位落位 / 已有武将则快速互换（候补武将则替换原阵位武将）
    assignHeroToSlot(selectedHeroId, slot);
  };

  const handleRemoveSelected = () => {
    if (!selectedHeroId) return;
    benchHero(selectedHeroId);
  };

  /* ===== Pointer Events 拖拽（鼠标 + 触屏统一）：setPointerCapture 保证指针移出元素后仍持续收到事件 ===== */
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
    // 拖拽结束后浏览器可能补发 click，短暂抑制以免误触发点选逻辑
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
      // apiRequest 已提示具体错误（如 deploy_limit_exceeded / main_hero_required）
    } finally {
      setSaving(false);
    }
  };

  return (
    <motion.div
      data-testid="formation-panel"
      className="flex h-full min-h-0 w-full flex-col"
      initial={{ opacity: 0, x: 18 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
    >
      {/* 顶部工具条 */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 pb-2 pt-2 sm:px-6 sm:pb-3 sm:pt-3">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            data-testid="formation-back-btn"
            onClick={onClose}
            className={`ghost-button inline-flex items-center gap-1.5 rounded-full px-3 text-sm ${TOUCH_TARGET} ${FOCUS_RING}`}
          >
            <ArrowLeft size={16} aria-hidden="true" />
            返回征战
          </button>
          <div>
            <h1 className="gold-text font-display text-lg font-semibold tracking-wide sm:text-2xl">排兵布阵</h1>
            <p className="hidden text-[11px] text-mist-300 sm:block">
              九宫格阵位：前排承伤 · 中排策应 · 后排输出。拖动武将到阵位，或点选武将再点阵位。
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className="hidden items-center gap-1 rounded-full border border-gold-300/25 bg-gold-400/10 px-3 py-1.5 text-xs text-gold-200 sm:inline-flex">
            <Sparkles size={13} aria-hidden="true" />
            阵容战力 <span className="tabular font-semibold">{formatNumber(draftPower)}</span>
            <span className="mx-0.5 text-gold-300/50">·</span>
            先手 <span className="tabular font-semibold">{formatNumber(draftInitiative)}</span>
          </span>
          <button
            type="button"
            data-testid="formation-reset-btn"
            onClick={handleReset}
            className={`ghost-button rounded-full px-3 text-xs sm:text-sm ${TOUCH_TARGET} ${FOCUS_RING}`}
          >
            还原
          </button>
          <button
            type="button"
            data-testid="formation-save-btn"
            onClick={() => void handleSave()}
            disabled={saving}
            className={`gold-cta inline-flex items-center gap-1.5 rounded-full px-4 text-sm font-semibold ${TOUCH_TARGET} ${FOCUS_RING} disabled:cursor-wait disabled:opacity-60`}
          >
            {saving ? <Sparkles size={16} className="animate-spin" aria-hidden="true" /> : <Save size={16} aria-hidden="true" />}
            {saving ? '保存中…' : '保存布阵'}
          </button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden px-3 pb-2 sm:gap-3 sm:px-6 sm:pb-4 landscape:flex-row lg:flex-row">
        {/* 九宫格阵位 */}
        <div className="flex shrink-0 flex-col gap-1.5 landscape:w-[44%] lg:w-[42%] xl:w-[38%]">
          <div className="flex items-center justify-between text-[11px] text-mist-300 sm:text-xs">
            <span className="inline-flex items-center gap-1.5">
              <Users size={13} aria-hidden="true" className="text-gold-300" />
              已上阵 <span className="tabular text-gold-200">{deployedCount}</span> / {heroes.length} 名武将
            </span>
            <span className="tabular hidden sm:inline">敌方位于上方</span>
          </div>
          <div
            data-testid="formation-grid"
            className="formation-short-fit mx-auto grid w-full max-w-[340px] landscape:max-w-[min(40vw,300px)] lg:max-w-[340px] grid-cols-3 gap-1.5 rounded-2xl border border-gold-300/25 bg-[radial-gradient(ellipse_at_50%_0%,rgba(244,211,130,0.12),rgba(10,18,34,0.72)_62%)] p-1.5 sm:gap-2 sm:p-2.5"
          >
            {SLOT_INDICES.map((slot) => {
              const heroId = draft[slot];
              const hero = heroId ? heroById.get(heroId) : undefined;
              const isSelected = heroId !== undefined && heroId === selectedHeroId;
              const theme = hero ? getFactionTheme(hero.faction) : null;
              const isDropTarget = dragVisual !== null && dragOver?.type === 'slot' && dragOver.slot === slot;
              const isDraggingSource = dragVisual !== null && dragVisual.heroId === heroId;
              return (
                <button
                  key={slot}
                  type="button"
                  data-testid={`formation-slot-${slot}`}
                  data-formation-slot={slot}
                  data-hero-id={heroId ?? ''}
                  onClick={() => handleSlotClick(slot)}
                  onPointerDown={(event) => {
                    if (heroId) handleDragPointerDown(event, heroId, 'slot');
                  }}
                  onPointerMove={handleDragPointerMove}
                  onPointerUp={handleDragPointerUp}
                  onPointerCancel={handleDragPointerCancel}
                  onContextMenu={(event) => event.preventDefault()}
                  aria-label={hero ? `${slotLabel(slot)}：${hero.name}` : `${slotLabel(slot)}：空位`}
                  className={`relative flex aspect-square touch-none select-none flex-col items-center justify-center gap-0.5 overflow-hidden rounded-xl border px-1 transition-[border-color,background-color,transform] duration-150 ${FOCUS_RING} ${
                    hero
                      ? 'border-gold-300/45 bg-ink-900/80 active:scale-[0.97]'
                      : selectedHeroId
                        ? 'border-jade-300/50 border-dashed bg-jade-500/10 hover:border-gold-300/70 hover:bg-gold-400/10'
                        : 'border-white/12 border-dashed bg-white/[0.03]'
                  } ${isSelected ? 'ring-2 ring-gold-300/90' : ''} ${isDropTarget ? 'scale-[1.03] border-jade-300 ring-2 ring-jade-300/90' : ''} ${isDraggingSource ? 'opacity-40' : ''}`}
                  style={theme && hero ? { backgroundImage: `radial-gradient(circle at 50% 28%, ${theme.accentHex}26, transparent 72%)` } : undefined}
                >
                  <span className="absolute left-1 top-0.5 text-[9px] leading-none text-mist-500">{slotLabel(slot)}</span>
                  {hero ? (
                    <>
                      <HeroAvatar templateId={hero.templateId} size={44} />
                      <span className="max-w-full truncate text-[10px] font-medium text-mist-100 sm:text-xs">{hero.name}</span>
                      <span className="tabular text-[9px] leading-none text-gold-200/90">Lv.{hero.level}</span>
                      {hero.isMainHero ? (
                        <Crown size={11} className="absolute right-1 top-1 text-gold-300" aria-label="主角" />
                      ) : null}
                    </>
                  ) : (
                    <span className="text-[10px] text-mist-500 sm:text-[11px]">{selectedHeroId ? '点击上阵' : '空位'}</span>
                  )}
                </button>
              );
            })}
          </div>

          {/* 选中武将操作条 */}
          <div className="formation-short-fit mx-auto flex min-h-[40px] w-full max-w-[340px] landscape:max-w-[min(40vw,300px)] lg:max-w-[340px] items-center justify-between gap-2 rounded-xl border border-gold-300/18 bg-ink-950/50 px-2.5 py-1.5 text-[11px] sm:text-xs">
            {selectedHero ? (
              <>
                <span className="min-w-0 truncate text-mist-100">
                  已选 <span className="font-semibold text-gold-200">{selectedHero.name}</span>
                  {deployedSlotByHero.has(selectedHero.id) ? ' · 点击阵位可换位' : ' · 点击阵位落位'}
                </span>
                {selectedHero.isMainHero ? (
                  <span className="inline-flex shrink-0 items-center gap-1 text-gold-300/90">
                    <Crown size={13} aria-hidden="true" /> 主角必上阵
                  </span>
                ) : (
                  <button
                    type="button"
                    data-testid="formation-remove-btn"
                    onClick={handleRemoveSelected}
                    className={`inline-flex shrink-0 items-center gap-1 rounded-lg border border-cinnabar-400/40 bg-cinnabar-500/15 px-2 py-1 text-[11px] text-cinnabar-400 ${FOCUS_RING}`}
                  >
                    <UserMinus size={13} aria-hidden="true" /> 下阵
                  </button>
                )}
              </>
            ) : (
              <span className="text-mist-300">拖动武将卡到阵位即可上阵/互换；也可点选武将后再点阵位。</span>
            )}
          </div>
        </div>

        {/* 武将列表 */}
        <div className="flex min-h-0 flex-1 flex-col gap-1.5">
          <div className="flex items-center justify-between text-[11px] text-mist-300 sm:text-xs">
            <span>麾下武将（{heroes.length}）</span>
            <span className="hidden sm:inline">点击选中 · 再点一次取消</span>
          </div>
          <div
            data-testid="roster-list"
            data-formation-roster="true"
            className={`thin-scroll grid min-h-0 flex-1 grid-cols-2 content-start gap-1.5 overflow-y-auto rounded-xl pr-1 transition-shadow duration-150 sm:grid-cols-3 landscape:grid-cols-2 landscape:gap-1.5 lg:grid-cols-3 sm:gap-2 ${
              dragOver?.type === 'roster' ? 'ring-2 ring-jade-300/80 ring-offset-2 ring-offset-ink-950/60' : ''
            }`}
          >
            {heroes.map((hero) => {
              const theme = getFactionTheme(hero.faction);
              const quality = getHeroQualityMeta(hero.quality);
              const selected = selectedHeroId === hero.id;
              const deployed = deployedSlotByHero.has(hero.id);
              const isDraggingSource = dragVisual !== null && dragVisual.heroId === hero.id;
              const power = computeHeroCombatPower(hero.stats);
              return (
                <button
                  key={hero.id}
                  type="button"
                  data-testid={`roster-hero-${hero.templateId}`}
                  data-formation-roster="true"
                  data-hero-id={hero.id}
                  onClick={() => handleRosterClick(hero.id)}
                  onPointerDown={(event) => handleDragPointerDown(event, hero.id, 'roster')}
                  onPointerMove={handleDragPointerMove}
                  onPointerUp={handleDragPointerUp}
                  onPointerCancel={handleDragPointerCancel}
                  onContextMenu={(event) => event.preventDefault()}
                  className={`relative flex touch-none select-none items-center gap-2 rounded-xl border px-2 py-1.5 text-left transition-[border-color,background-color,transform] duration-150 active:scale-[0.98] ${FOCUS_RING} ${
                    selected
                      ? 'border-gold-300 bg-gold-400/15 shadow-[0_0_18px_rgba(244,211,130,0.22)]'
                      : 'border-white/10 bg-ink-900/60 hover:border-gold-300/40 hover:bg-ink-800/70'
                  } ${isDraggingSource ? 'opacity-40' : ''}`}
                  style={{ backgroundImage: `linear-gradient(100deg, ${theme.accentHex}1f 0%, transparent 55%)` }}
                >
                  <div className="relative shrink-0">
                    <HeroAvatar templateId={hero.templateId} size={44} />
                    {hero.isMainHero ? (
                      <Crown size={12} className="absolute -right-1 -top-1 rounded-full bg-ink-950/90 p-0.5 text-gold-300" aria-hidden="true" />
                    ) : null}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1">
                      <span className="truncate text-xs font-semibold sm:text-sm" style={{ color: quality.textHex }}>
                        {hero.name}
                      </span>
                      {deployed ? (
                        <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-jade-500/25 px-1.5 py-px text-[9px] text-jade-300">
                          <Check size={9} aria-hidden="true" /> 已上阵
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-0.5 truncate text-[10px] text-mist-300">
                      Lv.{hero.level} · {getHeroClassLabel(hero.heroClass).split(' · ')[0]}
                    </div>
                    <div className="tabular mt-0.5 text-[10px] text-gold-200/90">战力 {formatNumber(power)}</div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {hint ? (
        <div
          role="status"
          data-testid="formation-hint"
          className="pointer-events-none absolute inset-x-0 bottom-3 z-20 mx-auto flex w-fit max-w-[92%] items-center gap-1.5 rounded-full border border-gold-300/40 bg-ink-950/90 px-3.5 py-1.5 text-xs text-gold-200 shadow-lg"
        >
          <ShieldAlert size={14} aria-hidden="true" />
          {hint}
        </div>
      ) : null}

      {/* 拖拽跟手浮层：Portal 到 body，pointer-events-none 不阻挡 elementFromPoint 命中阵位 */}
      {dragVisual
        ? createPortal(
            <div
              data-testid="formation-drag-ghost"
              aria-hidden="true"
              className="pointer-events-none fixed z-[120] flex -translate-x-1/2 -translate-y-1/2 scale-105 items-center gap-2 rounded-xl border border-gold-300/70 bg-ink-950/90 px-2.5 py-1.5 shadow-[0_12px_36px_rgba(2,6,23,0.65)]"
              style={{ left: dragVisual.x, top: dragVisual.y }}
            >
              {(() => {
                const dragAvatarUrl = getHeroAvatarUrl(dragVisual.templateId);
                return dragAvatarUrl ? (
                  <img
                    src={dragAvatarUrl}
                    alt=""
                    width={40}
                    height={40}
                    draggable={false}
                    className="h-10 w-10 rounded-lg border border-gold-300/40 object-cover object-top"
                  />
                ) : (
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-gold-300/40 bg-ink-900 font-display text-sm font-black text-gold-200">
                    {dragVisual.name.slice(0, 1)}
                  </div>
                );
              })()}
              <span className="whitespace-nowrap text-xs font-semibold text-gold-100">{dragVisual.name}</span>
            </div>,
            document.body,
          )
        : null}
    </motion.div>
  );
}
