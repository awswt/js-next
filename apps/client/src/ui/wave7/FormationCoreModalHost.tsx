/**
 * Wave 7B · T7-B1 洛书·阵核浮层入口。
 * 导出：
 * - useFormationCoreModalStore：全局开关（待开放菜单入口与泊位共用）
 * - FormationCoreModalHost：挂在 HudRoot，打开时渲染 Wave7Dialog + FeatureGate + 面板
 * - FormationCoreDockButton：挂在 GameplayMenuDock，未解锁禁用并给出中文提示
 */
import { create } from 'zustand';
import { Boxes } from 'lucide-react';
import { Wave7Dialog } from './Wave7Dialog';
import { FormationCorePanel } from './FormationCorePanel';
import { FeatureGate, useGameplayFeatureGate } from '../kit/FeatureGate';
import { FOCUS_RING } from '../lib/styles';
import { useUiStore } from '../../stores/ui-store';

export interface FormationCoreModalState {
  open: boolean;
  setOpen: (open: boolean) => void;
  openModal: () => void;
  closeModal: () => void;
}

export const useFormationCoreModalStore = create<FormationCoreModalState>((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
  openModal: () => set({ open: true }),
  closeModal: () => set({ open: false }),
}));

/**
 * 菜单泊位点击守卫：未解锁不打开（返回 false），解锁后打开全局浮层并返回 true。
 * 抽成纯函数便于在无 DOM 环境下单测真实入口链路（按钮 onClick 直接复用）。
 */
export function handleFormationCoreDockClick(unlocked: boolean): boolean {
  if (!unlocked) return false;
  useUiStore.getState().setGameplayMenuOpen(false);
  useFormationCoreModalStore.getState().setOpen(true);
  return true;
}

export function FormationCoreModalHost() {
  const open = useFormationCoreModalStore((s) => s.open);
  const setOpen = useFormationCoreModalStore((s) => s.setOpen);
  if (!open) return null;
  return (
    <Wave7Dialog
      title="洛书·阵核"
      subtitle="阵核拼图 · 主位共鸣 · 全队属性加成"
      testId="formation-core-dialog"
      wide
      onClose={() => setOpen(false)}
    >
      <FeatureGate feature="formation">
        <FormationCorePanel />
      </FeatureGate>
    </Wave7Dialog>
  );
}

export interface FormationCoreDockButtonViewProps {
  readonly locked: boolean;
  readonly requiredLevel: number;
  readonly onOpen: () => void;
}

export function FormationCoreDockButtonView({ locked, requiredLevel, onOpen }: FormationCoreDockButtonViewProps) {
  return (
    <button
      type="button"
      data-testid="wave7-dock-formation-core"
      disabled={locked}
      aria-disabled={locked}
      title={locked ? `需要主公达到 Lv.${requiredLevel} 解锁` : '洛书·阵核'}
      onClick={onOpen}
      className={`inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-gold-300/35 bg-gold-500/10 px-3 text-[13px] font-semibold text-gold-100 ${
        locked ? 'cursor-not-allowed opacity-50' : 'hover:bg-gold-500/20'
      } ${FOCUS_RING}`}
    >
      <Boxes size={16} aria-hidden="true" />
      <span>洛书阵核</span>
      <span className="rounded-md bg-black/25 px-1.5 py-0.5 text-[11px] font-normal text-mist-200">
        {locked ? `主公 Lv.${requiredLevel} 解锁` : '阵核拼图'}
      </span>
    </button>
  );
}

export interface FormationCoreDockButtonProps {
  readonly playerLevel?: number | null;
}

export function FormationCoreDockButton({ playerLevel }: FormationCoreDockButtonProps = {}) {
  const gate = useGameplayFeatureGate('formation', playerLevel);
  const locked = !gate.unlocked;
  return (
    <FormationCoreDockButtonView
      locked={locked}
      requiredLevel={gate.requiredLevel}
      onOpen={() => {
        handleFormationCoreDockClick(gate.unlocked);
      }}
    />
  );
}
