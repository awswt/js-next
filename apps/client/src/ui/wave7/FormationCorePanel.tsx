/**
 * Wave 7B · T7-B1 洛书·阵核拼图面板。
 * 结构：纯控制器 createFormationCoreController（可独立单测）+ 纯展示 FormationCorePanelView（SSR 可测）
 *      + React 容器 FormationCorePanel（订阅控制器并触发 refresh）。
 * 所有棋盘放置 / 旋转 / 升级 / 突破 / 分解 / 凝练均由服务端权威判定；
 * 前端只做选中、预览合法性（复用 shared validatePlacement）与意图发送。
 */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  FORMATION_CORE_ATTR_LABELS,
  validatePlacement,
  type FormationCorePieceView,
  type FormationCoreStateResponse,
  type FormationEffectKey,
} from '@js/shared';
import type { ReactNode } from 'react';
import { RotateCw, Sparkles, RefreshCw, ArrowUp, Trash2 } from 'lucide-react';
import { wave7FormationCoreApi, type Wave7FormationCoreApi } from '../../net/wave7-formation-core-api';
import { useUiStore } from '../../stores/ui-store';
import { FOCUS_RING } from '../lib/styles';

export type ToastToneLike = 'success' | 'error' | 'info' | 'reward';

export interface FormationCoreToastInput {
  tone: ToastToneLike;
  title: string;
  message?: string;
}

export interface FormationCoreControllerDeps {
  api: Wave7FormationCoreApi;
  pushToast: (toast: FormationCoreToastInput) => unknown;
  genRequestId?: () => string;
}

export interface FormationCorePreviewPos {
  x: number;
  y: number;
}

export interface FormationCoreUiState {
  data: FormationCoreStateResponse | null;
  loading: boolean;
  error: string | null;
  selectedUid: string | null;
  previewRotated: number;
  previewPos: FormationCorePreviewPos | null;
  confirmDecomposeUid: string | null;
  notice: string | null;
  conflictReason: string | null;
  pending: boolean;
}

export interface FormationCoreActions {
  refresh: () => Promise<void>;
  selectPiece: (pieceUid: string) => void;
  clickCell: (x: number, y: number) => Promise<void>;
  rotate: () => Promise<void>;
  placeSelected: () => Promise<void>;
  remove: () => Promise<void>;
  upgrade: () => Promise<void>;
  decompose: () => void;
  confirmDecompose: () => Promise<void>;
  cancelDecompose: () => void;
  forge: () => Promise<void>;
  limitBreak: () => Promise<void>;
}

export interface FormationCoreController extends FormationCoreActions {
  getState: () => FormationCoreUiState;
  subscribe: (listener: () => void) => () => void;
}

const DEFAULT_REQUEST_ID_PREFIX = 'fc';

function defaultGenRequestId(): string {
  const rand = Math.random().toString(36).slice(2, 12);
  const ts = Date.now().toString(36);
  return `${DEFAULT_REQUEST_ID_PREFIX}-${ts}-${rand}`;
}

function errorMessageOf(error: unknown): string {
  if (error && typeof error === 'object' && 'message' in error) {
    const msg = (error as { message?: unknown }).message;
    if (typeof msg === 'string' && msg.trim().length > 0) return msg;
  }
  return '操作失败，请稍后重试';
}

export function createFormationCoreController(deps: FormationCoreControllerDeps): FormationCoreController {
  const genRequestId = deps.genRequestId ?? defaultGenRequestId;
  const listeners = new Set<() => void>();
  let state: FormationCoreUiState = {
    data: null,
    loading: false,
    error: null,
    selectedUid: null,
    previewRotated: 0,
    previewPos: null,
    confirmDecomposeUid: null,
    notice: null,
    conflictReason: null,
    pending: false,
  };

  const emit = (): void => {
    for (const listener of listeners) listener();
  };

  const set = (patch: Partial<FormationCoreUiState>): void => {
    state = { ...state, ...patch };
    emit();
  };

  const getState = (): FormationCoreUiState => state;

  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  const selectedPiece = (): FormationCorePieceView | null => {
    if (!state.data || !state.selectedUid) return null;
    return state.data.pieces.find((p) => p.pieceUid === state.selectedUid) ?? null;
  };

  const notify = (toast: FormationCoreToastInput): void => {
    try {
      deps.pushToast(toast);
    } catch {
      /* 通知失败不影响业务展示 */
    }
  };

  const applyResult = (
    res: FormationCoreStateResponse,
    override?: {
      selectUid?: string | null;
      previewPos?: FormationCorePreviewPos | null;
      previewRotated?: number;
    },
  ): void => {
    const selectUid = override && 'selectUid' in override ? override.selectUid ?? null : state.selectedUid;
    const sel = selectUid ? res.pieces.find((p) => p.pieceUid === selectUid) ?? null : null;
    const nextPos =
      override?.previewPos !== undefined
        ? override.previewPos
        : sel && sel.placed === 1
          ? { x: sel.nodeX, y: sel.nodeY }
          : null;
    const nextRotated = override?.previewRotated !== undefined ? override.previewRotated : sel ? sel.rotated : 0;
    state = {
      ...state,
      data: res,
      error: null,
      selectedUid: sel ? sel.pieceUid : null,
      previewPos: nextPos,
      previewRotated: nextRotated,
    };
    emit();
  };

  const refresh = async (): Promise<void> => {
    set({ loading: true, error: null });
    try {
      const res = await deps.api.getState();
      const sel = state.selectedUid ? res.pieces.find((p) => p.pieceUid === state.selectedUid) ?? null : null;
      state = {
        ...state,
        data: res,
        loading: false,
        error: null,
        selectedUid: sel ? sel.pieceUid : null,
        previewPos: sel && sel.placed === 1 ? { x: sel.nodeX, y: sel.nodeY } : null,
        previewRotated: sel ? sel.rotated : 0,
      };
      emit();
    } catch (err) {
      set({ loading: false, error: errorMessageOf(err) });
    }
  };

  const selectPiece = (pieceUid: string): void => {
    if (!state.data) return;
    const piece = state.data.pieces.find((p) => p.pieceUid === pieceUid);
    if (!piece) return;
    set({
      selectedUid: piece.pieceUid,
      previewRotated: piece.rotated,
      previewPos: piece.placed === 1 ? { x: piece.nodeX, y: piece.nodeY } : null,
      confirmDecomposeUid: null,
      conflictReason: null,
      notice:
        piece.placed === 1
          ? `已选中「${piece.name}」，点击其他棋盘格可移动，点旋转可原地转向`
          : `已选中「${piece.name}」，点击棋盘目标格放置，可先点旋转调整方向`,
    });
  };

  const placeAt = async (piece: FormationCorePieceView, x: number, y: number, rotated: number): Promise<void> => {
    if (state.pending) return;
    set({ pending: true });
    try {
      const res = await deps.api.place({ pieceUid: piece.pieceUid, nodeX: x, nodeY: y, rotated });
      state = {
        ...state,
        pending: false,
        conflictReason: null,
      };
      applyResult(res, {
        selectUid: piece.pieceUid,
        previewPos: { x: res.pieces.find((p) => p.pieceUid === piece.pieceUid)?.nodeX ?? x, y: res.pieces.find((p) => p.pieceUid === piece.pieceUid)?.nodeY ?? y },
        previewRotated: rotated,
      });
      set({ notice: res.actionMessage ?? `已放置「${piece.name}」` });
    } catch (err) {
      const msg = errorMessageOf(err);
      set({ pending: false, notice: msg, conflictReason: msg, previewPos: { x, y }, previewRotated: rotated });
      notify({ tone: 'error', title: '摆放失败', message: msg });
    }
  };

  const clickCell = async (x: number, y: number): Promise<void> => {
    const piece = selectedPiece();
    if (!piece) {
      // 未选中任何棋子时点击已上阵棋子所在格：直接选中该棋子，便于重开面板后旋转/升级/卸下
      const occupant = state.data?.pieces.find(
        (p) => p.placed === 1 && p.occupiedCells.some(([cx, cy]) => cx === x && cy === y),
      );
      if (occupant) {
        selectPiece(occupant.pieceUid);
        return;
      }
      set({ notice: '请先从下方背包选择要放置的棋子' });
      return;
    }
    await placeAt(piece, x, y, state.previewRotated);
  };

  const placeSelected = async (): Promise<void> => {
    const piece = selectedPiece();
    if (!piece) {
      set({ notice: '请先从下方背包选择要放置的棋子' });
      return;
    }
    if (state.previewPos) {
      await placeAt(piece, state.previewPos.x, state.previewPos.y, state.previewRotated);
      return;
    }
    if (piece.placed === 1) {
      await placeAt(piece, piece.nodeX, piece.nodeY, state.previewRotated);
      return;
    }
    await placeAt(piece, 0, 0, state.previewRotated);
  };

  const rotate = async (): Promise<void> => {
    const piece = selectedPiece();
    if (!piece) {
      set({ notice: '请先选择要旋转的棋子' });
      return;
    }
    const next = (state.previewRotated + 1) % 4;
    if (piece.placed === 1) {
      await placeAt(piece, piece.nodeX, piece.nodeY, next);
    } else {
      set({
        previewRotated: next,
        conflictReason: null,
        notice: `已将「${piece.name}」旋转为第 ${next} 向，点击棋盘目标格放置`,
      });
    }
  };

  const runAction = async (
    call: () => Promise<FormationCoreStateResponse>,
    opts: {
      fallbackMessage: string;
      successToast?: boolean;
      onSuccess?: (res: FormationCoreStateResponse) => void;
    },
  ): Promise<void> => {
    if (state.pending) return;
    set({ pending: true });
    try {
      const res = await call();
      state = { ...state, pending: false };
      applyResult(res);
      const msg = res.actionMessage ?? opts.fallbackMessage;
      set({ notice: msg });
      opts.onSuccess?.(res);
      if (opts.successToast) notify({ tone: 'success', title: '洛书阵核', message: msg });
    } catch (err) {
      const msg = errorMessageOf(err);
      set({ pending: false, notice: msg });
      notify({ tone: 'error', title: '洛书阵核', message: msg });
    }
  };

  const remove = async (): Promise<void> => {
    const piece = selectedPiece();
    if (!piece) {
      set({ notice: '请先选择要卸下的棋子' });
      return;
    }
    if (piece.placed !== 1) {
      set({ notice: '该棋子已在背包中，无需卸下' });
      return;
    }
    await runAction(() => deps.api.remove({ pieceUid: piece.pieceUid }), {
      fallbackMessage: `已卸下「${piece.name}」`,
    });
  };

  const upgrade = async (): Promise<void> => {
    const piece = selectedPiece();
    if (!piece) {
      set({ notice: '请先选择要升级的棋子' });
      return;
    }
    if (!piece.canUpgrade) {
      const reason = piece.upgradeBlockReason ?? '当前无法升级';
      set({ notice: reason });
      notify({ tone: 'info', title: '无法升级', message: reason });
      return;
    }
    await runAction(() => deps.api.upgrade({ pieceUid: piece.pieceUid, requestId: genRequestId() }), {
      fallbackMessage: `已将「${piece.name}」升至下一级`,
      successToast: true,
    });
  };

  const decompose = (): void => {
    const piece = selectedPiece();
    if (!piece) {
      set({ notice: '请先选择要分解的棋子' });
      return;
    }
    if (piece.placed === 1) {
      const msg = '请先卸下该棋子再分解，避免误分解已上阵棋子';
      set({ notice: msg });
      notify({ tone: 'info', title: '无法分解', message: msg });
      return;
    }
    set({
      confirmDecomposeUid: piece.pieceUid,
      notice: `分解后将无法找回，返还洛书精华 ×${piece.decomposeRefund}，确认分解？`,
    });
  };

  const confirmDecompose = async (): Promise<void> => {
    const uid = state.confirmDecomposeUid;
    if (!uid) return;
    await runAction(() => deps.api.decompose({ pieceUid: uid, requestId: genRequestId() }), {
      fallbackMessage: '分解成功',
      successToast: true,
      onSuccess: () => {
        set({ confirmDecomposeUid: null });
      },
    });
  };

  const cancelDecompose = (): void => {
    set({ confirmDecomposeUid: null, notice: '已取消分解' });
  };

  const forge = async (): Promise<void> => {
    await runAction(() => deps.api.forge({ requestId: genRequestId() }), {
      fallbackMessage: '凝练成功，获得新的阵核棋子',
      successToast: true,
    });
  };

  const limitBreak = async (): Promise<void> => {
    const next = state.data?.limitBreakNext ?? null;
    if (!next) {
      set({ notice: '阵核已突破至最高阶' });
      return;
    }
    if (!next.canBreak) {
      const reason = next.blockReason ?? '当前无法突破';
      set({ notice: reason });
      notify({ tone: 'info', title: '无法突破', message: reason });
      return;
    }
    await runAction(() => deps.api.limitBreak({ requestId: genRequestId() }), {
      fallbackMessage: `阵核已突破至第 ${next.targetStage} 阶`,
      successToast: true,
    });
  };

  return {
    getState,
    subscribe,
    refresh,
    selectPiece,
    clickCell,
    rotate,
    placeSelected,
    remove,
    upgrade,
    decompose,
    confirmDecompose,
    cancelDecompose,
    forge,
    limitBreak,
  };
}

const RANK_LABELS: Readonly<Record<number, string>> = {
  1: '一阶',
  2: '二阶',
  3: '三阶',
  4: '四阶',
  5: '五阶',
};

function rankLabel(rank: number): string {
  return RANK_LABELS[rank] ?? `${rank}阶`;
}

function formatPercent(value: number): string {
  return `+${(value * 100).toFixed(2)}%`;
}

function formatNumber(value: number): string {
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

const FACTOR_KEYS = Object.keys(FORMATION_CORE_ATTR_LABELS) as FormationEffectKey[];

const PIECE_TONE: Record<FormationEffectKey, string> = {
  dmgBonus: 'border-orange-400/50 bg-orange-500/15 text-orange-200',
  dmgReduction: 'border-sky-400/50 bg-sky-500/15 text-sky-200',
  hitRate: 'border-teal-400/50 bg-teal-500/15 text-teal-200',
  critRate: 'border-amber-400/50 bg-amber-500/15 text-amber-200',
  blockRate: 'border-indigo-400/50 bg-indigo-500/15 text-indigo-200',
  dodgeRate: 'border-cyan-400/50 bg-cyan-500/15 text-cyan-200',
  critResist: 'border-rose-400/50 bg-rose-500/15 text-rose-200',
  initiative: 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200',
  counterRate: 'border-purple-400/50 bg-purple-500/15 text-purple-200',
};

function MiniShape({ cells, className }: { cells: ReadonlyArray<readonly number[]>; className?: string }) {
  let maxX = 0;
  let maxY = 0;
  for (const cell of cells) {
    const x = cell[0] ?? 0;
    const y = cell[1] ?? 0;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  const cols = maxX + 1;
  const rows = maxY + 1;
  const filled = new Set(cells.map(([x, y]) => `${x},${y}`));
  const items: ReactNode[] = [];
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) {
      const on = filled.has(`${x},${y}`);
      items.push(
        <span
          key={`${x},${y}`}
          className={`block h-2.5 w-2.5 rounded-[2px] ${on ? 'bg-gold-300' : 'bg-transparent'} ${className ?? ''}`}
        />,
      );
    }
  }
  return (
    <span
      className="inline-grid gap-0.5"
      style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
      aria-hidden="true"
    >
      {items}
    </span>
  );
}

export interface FormationCorePanelViewProps {
  readonly ui: FormationCoreUiState;
  readonly actions: FormationCoreActions;
}

export function FormationCorePanelView({ ui, actions }: FormationCorePanelViewProps) {
  if (ui.loading && !ui.data) {
    return (
      <div data-testid="formation-core-panel" className="space-y-4">
        <p data-testid="fc-loading" className="rounded-xl border border-white/10 bg-ink-950/60 p-4 text-[13px] text-mist-200">
          正在读取阵核…
        </p>
      </div>
    );
  }
  if (ui.error && !ui.data) {
    return (
      <div data-testid="formation-core-panel" className="space-y-4">
        <div className="rounded-xl border border-rose-400/40 bg-rose-500/10 p-4 text-[13px] text-rose-200">
          <p>{ui.error}</p>
          <button
            type="button"
            data-testid="fc-btn-retry"
            onClick={() => actions.refresh()}
            className={`mt-3 inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-4 text-[13px] text-mist-100 ${FOCUS_RING}`}
          >
            <RefreshCw size={14} aria-hidden="true" />
            重新加载
          </button>
        </div>
      </div>
    );
  }
  const data = ui.data;
  if (!data) {
    return (
      <div data-testid="formation-core-panel" className="space-y-4">
        <p className="rounded-xl border border-white/10 bg-ink-950/60 p-4 text-[13px] text-mist-300">暂无阵核数据</p>
      </div>
    );
  }

  const { board } = data;
  const bag = data.pieces.filter((p) => p.placed === 0);
  const selected = ui.selectedUid ? data.pieces.find((p) => p.pieceUid === ui.selectedUid) ?? null : null;
  const shapesByPieceId: Record<number, ReadonlyArray<readonly [number, number]>> = {};
  for (const p of data.pieces) {
    if (!shapesByPieceId[p.pieceId]) {
      shapesByPieceId[p.pieceId] = p.shape.map(([x, y]) => [x, y] as readonly [number, number]);
    }
  }
  const boardCells = [] as Array<{ x: number; y: number; location: number; isMain: boolean }>;
  const mainRowLimit = Math.floor(board.height / 2);
  for (let y = 0; y < board.height; y += 1) {
    for (let x = 0; x < board.width; x += 1) {
      boardCells.push({ x, y, location: y * board.width + x + 1, isMain: y < mainRowLimit });
    }
  }
  const placedPieces = data.pieces
    .filter((p) => p.placed === 1)
    .map((p) => ({
      pieceUid: p.pieceUid,
      pieceId: p.pieceId,
      nodeX: p.nodeX,
      nodeY: p.nodeY,
      rotated: p.rotated,
      placed: p.placed,
    }));
  const previewCheck =
    selected && ui.previewPos
      ? validatePlacement({
          nodeX: ui.previewPos.x,
          nodeY: ui.previewPos.y,
          rotated: ui.previewRotated,
          shape: shapesByPieceId[selected.pieceId] ?? [],
          ignorePieceUid: selected.placed === 1 ? selected.pieceUid : '',
          otherPlacedPieces: placedPieces,
          shapesByPieceId,
          boardCells,
        })
      : null;
  const previewCellKeys = new Set<string>();
  if (selected && ui.previewPos && previewCheck) {
    for (const [cx, cy] of previewCheck.cells) previewCellKeys.add(`${cx},${cy}`);
  }
  const occupiedLookup = new Map<string, FormationCorePieceView>();
  for (const p of data.pieces) {
    if (p.placed !== 1) continue;
    for (const [cx, cy] of p.occupiedCells) occupiedLookup.set(`${cx},${cy}`, p);
  }

  return (
    <div data-testid="formation-core-panel" className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-[12px]">
        <span className="rounded-full border border-gold-300/30 bg-gold-500/10 px-3 py-1 text-gold-100">
          阵核等级 Lv.{data.level}
        </span>
        <span className="rounded-full border border-purple-400/30 bg-purple-500/10 px-3 py-1 text-purple-100">
          突破 {data.activeLimitBreak} / {data.maxLimitBreak} 阶（全局阵核效果 +{data.activeLimitBreak * 10}%）
        </span>
        <span className="rounded-full border border-jade-400/30 bg-jade-500/10 px-3 py-1 text-jade-100">
          洛书精华：{formatNumber(data.formationSetCurrency)}（突破材料）
        </span>
      </div>

      <section className="rounded-2xl border border-white/10 bg-ink-950/50 p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-[14px] font-semibold text-gold-100">洛书棋盘</h3>
          <span className="text-[11px] text-mist-300">
            金色边框为主位（主位共鸣 ×{board.mainNodeMultiplier}，可激活多格大阵型）
          </span>
        </div>
        {previewCheck && !previewCheck.ok ? (
          <p data-testid="fc-conflict-hint" className="mb-2 rounded-lg border border-rose-400/40 bg-rose-500/10 px-3 py-2 text-[12px] text-rose-200">
            {previewCheck.message}
          </p>
        ) : null}
        <div
          data-testid="fc-board"
          className="grid gap-1.5"
          style={{ gridTemplateColumns: `repeat(${board.width}, minmax(64px, 1fr))` }}
        >
          {Array.from({ length: board.height }).map((_, y) =>
            Array.from({ length: board.width }).map((__, x) => {
              const key = `${x},${y}`;
              const cell = boardCells.find((c) => c.x === x && c.y === y);
              const isMain = cell?.isMain === true;
              const occupant = occupiedLookup.get(key) ?? null;
              const inPreview = previewCellKeys.has(key);
              const previewClass =
                inPreview && previewCheck
                  ? previewCheck.ok
                    ? 'border-emerald-400 ring-2 ring-emerald-400/60'
                    : 'border-rose-400 ring-2 ring-rose-400/60'
                  : isMain
                    ? 'border-gold-300/45 bg-ink-900/70'
                    : 'border-ink-500/50 bg-ink-950/70';
              return (
                <button
                  key={key}
                  type="button"
                  data-testid={`fc-cell-${x}-${y}`}
                  onClick={() => actions.clickCell(x, y)}
                  aria-label={`第${x + 1}列第${y + 1}行${isMain ? '主位' : '辅位'}${occupant ? `，已放置${occupant.name}` : '，空位'}`}
                  className={`relative flex min-h-[64px] min-w-[64px] flex-col items-center justify-center rounded-xl border p-1 ${previewClass} ${FOCUS_RING}`}
                >
                  {isMain ? (
                    <span className="absolute left-1 top-1 rounded bg-gold-500/25 px-1 text-[11px] font-semibold leading-4 text-gold-200">
                      主
                    </span>
                  ) : null}
                  {occupant ? (
                    <span
                      className={`flex flex-col items-center justify-center rounded-lg border px-1.5 py-0.5 text-[11px] font-semibold leading-4 ${PIECE_TONE[occupant.attribute]}`}
                    >
                      <span>{occupant.name.slice(0, 2)}</span>
                      <span>Lv.{occupant.level}</span>
                    </span>
                  ) : null}
                </button>
              );
            }),
          )}
        </div>
      </section>

      {ui.notice ? (
        <p
          data-testid="fc-action-message"
          role="status"
          className="rounded-xl border border-white/10 bg-ink-950/70 px-3 py-2 text-[12px] text-mist-100"
        >
          {ui.notice}
        </p>
      ) : null}

      {selected ? (
        <section
          data-testid="fc-selected-actions"
          className="rounded-2xl border border-gold-300/25 bg-ink-950/60 p-3"
        >
          <div className="flex flex-wrap items-center gap-2 text-[12px] text-mist-100">
            <span className="text-[14px] font-semibold text-gold-100">{selected.name}</span>
            <span className="rounded bg-white/10 px-1.5 py-0.5 text-[11px]">{rankLabel(selected.rank)}</span>
            <span>Lv.{selected.level}</span>
            <span>
              {selected.attributeLabel} {formatPercent(selected.currentValue)}
            </span>
            <span className="text-mist-300">占用 {selected.shape.length} 格</span>
            {selected.nextLevelValue !== null ? (
              <span className="text-emerald-200">下一级 {formatPercent(selected.nextLevelValue)}</span>
            ) : null}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              data-testid="fc-btn-rotate"
              onClick={() => actions.rotate()}
              className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 text-[13px] text-mist-100 ${FOCUS_RING}`}
            >
              <RotateCw size={14} aria-hidden="true" />
              旋转
            </button>
            <button
              type="button"
              data-testid="fc-btn-place"
              onClick={() => actions.placeSelected()}
              className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-gold-300/30 bg-gold-500/15 px-3 text-[13px] text-gold-100 ${FOCUS_RING}`}
            >
              <Sparkles size={14} aria-hidden="true" />
              放到此处
            </button>
            {selected.placed === 1 ? (
              <button
                type="button"
                data-testid="fc-btn-remove"
                onClick={() => actions.remove()}
                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 text-[13px] text-mist-100 ${FOCUS_RING}`}
              >
                <Trash2 size={14} aria-hidden="true" />
                卸下
              </button>
            ) : null}
            <button
              type="button"
              data-testid="fc-btn-upgrade"
              onClick={() => actions.upgrade()}
              className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-emerald-400/35 bg-emerald-500/10 px-3 text-[13px] text-emerald-100 ${FOCUS_RING}`}
            >
              <ArrowUp size={14} aria-hidden="true" />
              升级
              {selected.upgradeCosts.length > 0
                ? `（${selected.upgradeCosts.map((c) => `${c.label} ${formatNumber(c.amount)}`).join(' · ')}）`
                : ''}
            </button>
            {selected.placed === 0 ? (
              <button
                type="button"
                data-testid="fc-btn-decompose"
                onClick={() => actions.decompose()}
                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-rose-400/35 bg-rose-500/10 px-3 text-[13px] text-rose-100 ${FOCUS_RING}`}
              >
                分解
              </button>
            ) : null}
          </div>
          {selected.canUpgrade === false && selected.upgradeBlockReason ? (
            <p data-testid="fc-upgrade-block-reason" className="mt-2 text-[12px] text-amber-200">
              {selected.upgradeBlockReason}
            </p>
          ) : null}
          {selected.placed === 0 && ui.confirmDecomposeUid === selected.pieceUid ? (
            <div
              data-testid="fc-decompose-confirm"
              className="mt-3 rounded-xl border border-rose-400/40 bg-rose-500/10 p-3 text-[12px] text-rose-100"
            >
              <p>
                分解后将无法找回，返还洛书精华 ×{formatNumber(selected.decomposeRefund)}，确认分解「{selected.name}」？
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  data-testid="fc-btn-decompose-confirm"
                  onClick={() => actions.confirmDecompose()}
                  className={`inline-flex min-h-[44px] items-center rounded-xl border border-rose-400/50 bg-rose-500/25 px-4 text-[13px] text-rose-50 ${FOCUS_RING}`}
                >
                  确认分解
                </button>
                <button
                  type="button"
                  data-testid="fc-btn-decompose-cancel"
                  onClick={() => actions.cancelDecompose()}
                  className={`inline-flex min-h-[44px] items-center rounded-xl border border-white/20 bg-white/5 px-4 text-[13px] text-mist-100 ${FOCUS_RING}`}
                >
                  取消
                </button>
              </div>
            </div>
          ) : null}
        </section>
      ) : null}

      <section className="rounded-2xl border border-white/10 bg-ink-950/50 p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-[14px] font-semibold text-gold-100">
            阵核背包（{bag.length}/{board.maxBagSize}）
          </h3>
          <button
            type="button"
            data-testid="fc-btn-forge"
            onClick={() => actions.forge()}
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-gold-300/35 bg-gold-500/15 px-3 text-[13px] text-gold-100 ${FOCUS_RING}`}
          >
            <Sparkles size={14} aria-hidden="true" />
            凝练新棋子（铜钱 {formatNumber(data.forgeCost.copper)} · 灵气 {formatNumber(data.forgeCost.spirit)}）
          </button>
        </div>
        {bag.length === 0 ? (
          <p className="rounded-xl border border-white/10 bg-ink-950/60 p-3 text-[12px] text-mist-300">
            背包暂无棋子，点击右上角「凝练新棋子」获取
          </p>
        ) : (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
            {bag.map((piece) => {
              const isSelected = ui.selectedUid === piece.pieceUid;
              return (
                <button
                  key={piece.pieceUid}
                  type="button"
                  data-testid={`fc-bag-piece-${piece.pieceUid}`}
                  onClick={() => actions.selectPiece(piece.pieceUid)}
                  aria-pressed={isSelected}
                  className={`flex min-h-[44px] flex-col items-start gap-1 rounded-xl border p-2 text-left text-[12px] ${
                    PIECE_TONE[piece.attribute]
                  } ${isSelected ? 'ring-2 ring-gold-300' : ''} ${FOCUS_RING}`}
                >
                  <span className="flex w-full items-center justify-between gap-1">
                    <span className="text-[13px] font-semibold">{piece.name}</span>
                    <span className="rounded bg-black/25 px-1 text-[11px]">{rankLabel(piece.rank)}</span>
                  </span>
                  <span className="flex w-full items-center justify-between gap-1 text-[11px]">
                    <span>{piece.attributeLabel}</span>
                    <span>Lv.{piece.level}</span>
                  </span>
                  <span className="flex w-full items-center justify-between gap-1 text-[11px]">
                    <MiniShape cells={piece.shape} />
                    <span>{formatPercent(piece.currentValue)}</span>
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      <section data-testid="fc-effects" className="rounded-2xl border border-white/10 bg-ink-950/50 p-3">
        <h3 className="mb-2 text-[14px] font-semibold text-gold-100">阵核总加成（全队生效）</h3>
        <div className="flex flex-wrap gap-2">
          {FACTOR_KEYS.map((key) => {
            const value = data.effects[key] ?? 0;
            return (
              <span
                key={key}
                data-testid={`fc-effect-${key}`}
                className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-[12px] text-mist-100"
              >
                {FORMATION_CORE_ATTR_LABELS[key]} {formatPercent(value)}
              </span>
            );
          })}
        </div>
        {FACTOR_KEYS.every((key) => (data.effects[key] ?? 0) === 0) ? (
          <p className="mt-2 text-[12px] text-mist-300">摆放棋子到棋盘即可激活全队属性加成</p>
        ) : null}
      </section>

      <section
        data-testid="fc-limit-break"
        className="rounded-2xl border border-purple-400/25 bg-purple-500/5 p-3"
      >
        <h3 className="mb-2 text-[14px] font-semibold text-purple-100">阵核突破</h3>
        {data.limitBreakNext ? (
          <>
            <p className="text-[12px] text-mist-100">
              下一阶：第 {data.limitBreakNext.targetStage} 阶 · 全局阵核效果提升至 +
              {data.limitBreakNext.targetStage * 10}%
            </p>
            <p className="mt-1 text-[11px] text-mist-300">突破后棋子可解锁更高等级上限与更高培养强度</p>
            <p className="mt-1 text-[12px] text-mist-100">
              消耗：
              {data.limitBreakNext.costs.map((c) => `${c.label} ×${formatNumber(c.amount)}`).join(' · ')}
            </p>
            {!data.limitBreakNext.canBreak && data.limitBreakNext.blockReason ? (
              <p data-testid="fc-limit-break-block" className="mt-1 text-[12px] text-amber-200">
                {data.limitBreakNext.blockReason}
              </p>
            ) : null}
            <button
              type="button"
              data-testid="fc-btn-limit-break"
              onClick={() => actions.limitBreak()}
              className={`mt-2 inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-purple-400/40 bg-purple-500/15 px-4 text-[13px] text-purple-100 ${FOCUS_RING}`}
            >
              阵核突破（→ 第 {data.limitBreakNext.targetStage} 阶）
            </button>
          </>
        ) : (
          <p className="text-[12px] text-mist-300">阵核已突破至最高阶</p>
        )}
      </section>
    </div>
  );
}

export function FormationCorePanel() {
  const controllerRef = useRef<FormationCoreController | null>(null);
  if (controllerRef.current === null) {
    controllerRef.current = createFormationCoreController({
      api: wave7FormationCoreApi,
      pushToast: (toast) => useUiStore.getState().pushToast(toast),
    });
  }
  const controller = controllerRef.current;
  const ui = useSyncExternalStore(controller.subscribe, controller.getState, controller.getState);
  useEffect(() => {
    void controller.refresh();
  }, [controller]);
  const [actions] = useState<FormationCoreActions>(() => controller);
  return <FormationCorePanelView ui={ui} actions={actions} />;
}
