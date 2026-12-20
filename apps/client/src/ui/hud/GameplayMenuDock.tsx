import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ChevronUp, Compass, Lock, X } from 'lucide-react';
import { phase5Api } from '../../net/phase5-api';
import { useAuthStore } from '../../stores/auth-store';
import { usePlayerStore } from '../../stores/player-store';
import { useUiStore } from '../../stores/ui-store';
import { FOCUS_RING } from '../lib/styles';
import { MORE_MENU, type GameplayModalType } from './gameplay-menu-data';

export interface GameplayMenuDockProps {
  className?: string;
  /** 可选受控展开态，未传时默认与 ui-store.gameplayMenuOpen 同步 */
  open?: boolean;
  /** 可选玩家等级覆盖，未传时默认读取 player-store */
  playerLevel?: number;
  /** 供单测或外部自定义跳转覆盖，默认调用 ui-store.openModal */
  onNavigate?: (modal: GameplayModalType) => void;
}

const HUD_LABEL_SHADOW =
  '[text-shadow:0_1px_3px_rgba(8,14,28,0.96),0_0_6px_rgba(8,14,28,0.85)]';

/**
 * 现代手游底部右侧单列向上弹出玩法按钮组：
 * - 收纳态：底部右侧仅保留一枚无方框的独立圆形入口按钮；
 * - 展开态：全端统一沿右侧单列垂直向上依次浮出 10 个独立玩法图标按钮（绝不向左展开，矮横屏单列内平滑滚动）；
 * - 去除厚重正方形外框背景，仅保留轻透圆形图标本体与带描边投影的 2-3 字短名。
 */
export function GameplayMenuDock({
  className = '',
  open: controlledOpen,
  playerLevel: controlledLevel,
  onNavigate,
}: GameplayMenuDockProps) {
  const storeOpen = useUiStore((state) => state.gameplayMenuOpen);
  const open = controlledOpen ?? storeOpen;
  const toggleOpen = useUiStore((state) => state.toggleGameplayMenu);
  const setOpen = useUiStore((state) => state.setGameplayMenuOpen);
  const hasModalOpen = useUiStore((state) => state.modalStack.length > 0);
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const storePlayerLevel = usePlayerStore((state) => state.snapshot?.player?.level ?? 1);
  const playerLevel = controlledLevel ?? storePlayerLevel;
  const reducedMotion = useReducedMotion();

  const [claimableCount, setClaimableCount] = useState<number>(0);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  // 已登录时静默拉取可领福利数量，驱动红点角标。
  useEffect(() => {
    if (!isAuthenticated) {
      setClaimableCount(0);
      return;
    }
    let cancelled = false;
    void phase5Api
      .welfare()
      .then((data) => {
        if (!cancelled) {
          setClaimableCount(data.achievements.filter((item) => item.claimable).length);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, open]);

  // 按 Esc 键一键收起玩法按钮组并将焦点归还触发按钮。
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || hasModalOpen) return;
      event.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, hasModalOpen, setOpen]);

  const handleEntryClick = (modal: GameplayModalType) => {
    setOpen(false);
    if (onNavigate) {
      onNavigate(modal);
      return;
    }
    useUiStore.getState().openModal({ type: modal });
  };

  return (
    <div
      className={`pointer-events-none relative z-30 flex flex-col-reverse items-center gap-1.5 ${className}`}
    >
      {/* 底部右侧单一主入口：无方框，仅保留精致圆形图标本体与短字 */}
      <button
        ref={triggerRef}
        type="button"
        onClick={toggleOpen}
        aria-expanded={open}
        aria-controls="hud-gameplay-buttons"
        aria-label={open ? '收起玩法入口' : '展开玩法入口'}
        data-testid="gameplay-menu-toggle"
        className={`pointer-events-auto group relative flex w-[42px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-full bg-transparent p-0.5 transition-transform duration-150 active:scale-90 ${FOCUS_RING}`}
      >
        <span
          aria-hidden="true"
          className={`relative flex h-8 w-8 items-center justify-center rounded-full border shadow-[0_3px_10px_rgba(6,12,24,0.5)] backdrop-blur-md transition-[background-color,border-color,transform] duration-150 group-hover:scale-105 ${
            open
              ? 'border-gold-200/85 bg-ink-900/85 text-gold-200'
              : 'border-gold-300/65 bg-ink-950/65 text-gold-200 group-hover:border-gold-200/90'
          }`}
        >
          {open ? (
            <X size={15} strokeWidth={2.3} />
          ) : (
            <Compass
              size={15}
              strokeWidth={2.1}
              className="transition-transform duration-200 group-hover:rotate-12"
            />
          )}

          {!open ? (
            <ChevronUp
              size={9}
              strokeWidth={2.8}
              className="absolute -top-1.5 left-1/2 -translate-x-1/2 text-gold-200 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]"
            />
          ) : null}

          {!open && claimableCount > 0 ? (
            <span
              aria-label={`${claimableCount} 项福利可领`}
              data-testid="gameplay-menu-badge"
              className="tabular absolute -right-1 -top-1 flex h-3.5 min-w-[14px] items-center justify-center rounded-full bg-cinnabar-500 px-1 text-[8px] font-bold leading-none text-white ring-1 ring-ink-950"
            >
              {claimableCount}
            </span>
          ) : null}
        </span>

        <span
          className={`font-display text-[10px] font-bold leading-none tracking-tight text-mist-100 ${HUD_LABEL_SHADOW}`}
        >
          {open ? '收起' : '玩法'}
        </span>
      </button>

      {/* 全端统一单列垂直向上弹出：无方框背景，仅保留每个玩法独立图标按钮本体 */}
      <AnimatePresence>
        {open ? (
          <motion.nav
            key="gameplay-buttons-column"
            id="hud-gameplay-buttons"
            aria-label="仙城玩法快捷按钮"
            data-testid="gameplay-menu-list"
            initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 8 }}
            transition={
              reducedMotion
                ? { duration: 0.01 }
                : { duration: 0.16, ease: [0.22, 1, 0.36, 1] }
            }
            className="scrollbar-none pointer-events-auto flex max-h-[calc(100dvh_-_132px)] flex-col items-center gap-1.5 overflow-y-auto px-1 py-1"
          >
            {MORE_MENU.map((entry, index) => {
              const Icon = entry.icon;
              const hasWelfareBadge = entry.modal === 'social' && claimableCount > 0;
              const belowRecLevel = playerLevel < entry.unlockLevel;
              const reverseDelay = (MORE_MENU.length - 1 - index) * 0.014;

              return (
                <motion.button
                  key={entry.modal}
                  type="button"
                  title={`${entry.title}：${entry.description}`}
                  aria-label={
                    belowRecLevel
                      ? `${entry.title}，推荐等级 ${entry.unlockLevel} 级`
                      : `${entry.title}，${entry.description}`
                  }
                  data-testid={`more-entry-${entry.modal}`}
                  onClick={() => handleEntryClick(entry.modal)}
                  initial={
                    reducedMotion
                      ? { opacity: 0 }
                      : { opacity: 0, y: 10, scale: 0.86 }
                  }
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={
                    reducedMotion
                      ? { opacity: 0 }
                      : { opacity: 0, y: 8, scale: 0.88 }
                  }
                  transition={
                    reducedMotion
                      ? { duration: 0.01 }
                      : {
                          duration: 0.14,
                          delay: reverseDelay,
                          ease: [0.22, 1, 0.36, 1],
                        }
                  }
                  className={`group relative flex w-[42px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-full bg-transparent p-0.5 text-center transition-transform duration-150 active:scale-90 ${FOCUS_RING}`}
                >
                  <span
                    aria-hidden="true"
                    className={`relative flex h-7 w-7 items-center justify-center rounded-full border bg-ink-950/60 shadow-[0_3px_10px_rgba(6,12,24,0.48)] backdrop-blur-md transition-[transform,border-color,background-color] duration-150 group-hover:scale-110 group-hover:border-gold-200/85 group-hover:bg-ink-900/80 ${entry.iconBg} ${entry.iconColor}`}
                  >
                    <Icon size={14} strokeWidth={2.1} />

                    {hasWelfareBadge ? (
                      <span className="tabular absolute -right-1 -top-1 flex h-3.5 min-w-[14px] items-center justify-center rounded-full bg-cinnabar-500 px-1 text-[8px] font-bold leading-none text-white ring-1 ring-ink-950">
                        {claimableCount}
                      </span>
                    ) : belowRecLevel ? (
                      <span className="tabular absolute -right-1.5 -top-1 inline-flex items-center gap-px rounded-full border border-gold-300/40 bg-ink-950/90 px-1 py-px text-[7px] font-bold leading-none text-gold-300">
                        <Lock size={6} aria-hidden="true" />
                        <span>{entry.unlockLevel}</span>
                      </span>
                    ) : null}
                  </span>

                  <span
                    className={`max-w-full truncate font-display text-[10px] font-bold leading-none tracking-tight text-mist-100 ${HUD_LABEL_SHADOW}`}
                  >
                    {entry.shortTitle}
                  </span>
                </motion.button>
              );
            })}
          </motion.nav>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
