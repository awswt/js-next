import { motion } from 'framer-motion';
import { Backpack, Castle, Ellipsis, LockKeyhole, Sparkles, Swords } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useUiStore } from '../../stores/ui-store';
import { FOCUS_RING } from '../lib/styles';

interface NavItem {
  key: 'capital' | 'campaign' | 'heroes' | 'equipment' | 'more';
  label: string;
  icon: LucideIcon;
  unlocked?: boolean;
  soonDetail?: string;
}

const NAV_ITEMS: readonly NavItem[] = [
  { key: 'capital', label: '主城', icon: Castle, unlocked: true },
  {
    key: 'heroes',
    label: '武将',
    icon: Sparkles,
    unlocked: true,
  },
  {
    key: 'campaign',
    label: '征战',
    icon: Swords,
    unlocked: true,
  },
  {
    key: 'equipment',
    label: '灵囊',
    icon: Backpack,
    unlocked: true,
  },
  {
    key: 'more',
    label: '更多',
    icon: Ellipsis,
    unlocked: true,
  },
];

export function BottomNavBar({ className = '' }: { className?: string }) {
  const openModal = useUiStore((state) => state.openModal);
  const pushToast = useUiStore((state) => state.pushToast);
  const heroStageOpen = useUiStore((state) =>
    state.modalStack.some((entry) => entry.type === 'hero-stage'),
  );
  const campaignOpen = useUiStore((state) =>
    state.modalStack.some((entry) => entry.type === 'campaign'),
  );
  const equipmentOpen = useUiStore((state) =>
    state.modalStack.some((entry) => entry.type === 'equipment'),
  );
  const moreOpen = useUiStore((state) =>
    state.modalStack.some((entry) => entry.type === 'more'),
  );
  const closeAllModals = useUiStore((state) => state.closeAllModals);

  return (
    <nav
      aria-label="主城导航"
      className={`glass-card pointer-events-auto flex items-center gap-1 rounded-full px-2 py-1 sm:gap-1.5 sm:px-2.5 sm:py-1.5 ${className}`}
    >
      {NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        const active =
          (item.key === 'capital' && !heroStageOpen && !campaignOpen && !equipmentOpen && !moreOpen) ||
          (item.key === 'heroes' && heroStageOpen) ||
          (item.key === 'campaign' && campaignOpen) ||
          (item.key === 'equipment' && equipmentOpen) ||
          (item.key === 'more' && moreOpen);
        const unlocked = item.unlocked === true;

        const handleClick = () => {
          if (item.key === 'capital') {
            if (campaignOpen || heroStageOpen || equipmentOpen || moreOpen) {
              closeAllModals();
            }
            pushToast({
              tone: 'info',
              title: '已在浮空仙城',
              message: '拖拽云海可环视仙城，点击建筑即可收取产出或升级。',
            });
            return;
          }
          if (item.key === 'heroes') {
            openModal({ type: 'hero-stage' });
            return;
          }
          if (item.key === 'campaign') {
            openModal({ type: 'campaign' });
            return;
          }
          if (item.key === 'equipment') {
            openModal({ type: 'equipment' });
            return;
          }
          if (item.key === 'more') {
            openModal({ type: 'more' });
            return;
          }
          openModal({
            type: 'soon',
            title: item.label,
            detail: item.soonDetail ?? '该模块将在后续阶段开放，敬请期待。',
          });
        };

        return (
          <button
            key={item.key}
            type="button"
            onClick={handleClick}
            aria-current={active ? 'page' : undefined}
            aria-label={
              active
                ? `${item.label}（当前）`
                : unlocked
                  ? `打开${item.label}`
                  : `${item.label}（即将开放）`
            }
            className={`pointer-events-auto relative flex min-h-[48px] min-w-[56px] flex-col items-center justify-center gap-0.5 rounded-full px-3 py-1 transition-[background-color,color,transform] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-95 sm:min-w-[70px] ${FOCUS_RING} ${
              active
                ? 'bg-gold-300/18 text-gold-200'
                : unlocked
                  ? 'text-mist-100 hover:bg-white/10 hover:text-gold-200'
                  : 'text-mist-300/80 hover:bg-white/8 hover:text-mist-100'
            }`}
          >
            {active ? (
              <motion.span
                layoutId="nav-active-diamond"
                aria-hidden="true"
                className="liyue-diamond absolute -top-0.5 left-1/2 -translate-x-1/2"
              />
            ) : null}
            <Icon size={18} strokeWidth={1.9} aria-hidden="true" />
            <span className="text-[11px] font-medium leading-none tracking-wide">
              {item.label}
            </span>
            {!unlocked ? (
              <LockKeyhole
                size={10}
                strokeWidth={2.1}
                aria-hidden="true"
                className="absolute right-1.5 top-1.5 text-gold-300/70"
              />
            ) : null}
          </button>
        );
      })}
    </nav>
  );
}
