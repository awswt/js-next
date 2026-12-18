import { motion } from 'framer-motion';
import { Backpack, Castle, Compass, Sparkles, Swords } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useUiStore } from '../../stores/ui-store';
import { FOCUS_RING } from '../lib/styles';

interface NavItem {
  key: 'capital' | 'campaign' | 'heroes' | 'equipment' | 'more';
  label: string;
  icon: LucideIcon;
  featured?: boolean;
}

const NAV_ITEMS: readonly NavItem[] = [
  { key: 'capital', label: '仙城', icon: Castle },
  { key: 'heroes', label: '武将', icon: Sparkles },
  { key: 'campaign', label: '征战', icon: Swords, featured: true },
  { key: 'equipment', label: '灵囊', icon: Backpack },
  { key: 'more', label: '玩法', icon: Compass },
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
      className={`game-glass pointer-events-auto flex items-center gap-0.5 rounded-xl px-1.5 py-1 sm:gap-1 sm:px-2 ${className}`}
    >
      {NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        const active =
          (item.key === 'capital' && !heroStageOpen && !campaignOpen && !equipmentOpen && !moreOpen) ||
          (item.key === 'heroes' && heroStageOpen) ||
          (item.key === 'campaign' && campaignOpen) ||
          (item.key === 'equipment' && equipmentOpen) ||
          (item.key === 'more' && moreOpen);

        const handleClick = () => {
          if (item.key === 'capital') {
            if (campaignOpen || heroStageOpen || equipmentOpen || moreOpen) {
              closeAllModals();
            } else {
              pushToast({
                tone: 'info',
                title: '浮空仙城',
                message: '滑动屏幕环视主城，点击殿宇可升级或收取灵脉。',
              });
            }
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
          openModal({ type: 'more' });
        };

        return (
          <button
            key={item.key}
            type="button"
            onClick={handleClick}
            aria-current={active ? 'page' : undefined}
            aria-label={active ? `${item.label}（当前）` : `打开${item.label}`}
            className={`pointer-events-auto relative flex h-9 min-w-[52px] items-center justify-center gap-1 rounded-lg px-2.5 transition-[background-color,color,transform] duration-150 active:scale-95 sm:h-10 sm:min-w-[66px] sm:px-3 ${FOCUS_RING} ${
              item.featured
                ? 'gold-cta text-[#2b1e0d]'
                : active
                  ? 'bg-gold-300/20 text-gold-200 ring-1 ring-gold-300/40'
                  : 'text-mist-100/90 hover:bg-white/10 hover:text-gold-200'
            }`}
          >
            {active && !item.featured ? (
              <motion.span
                layoutId="nav-active-diamond"
                aria-hidden="true"
                className="absolute bottom-0.5 left-1/2 h-[2px] w-5 -translate-x-1/2 rounded-full bg-gold-300 shadow-[0_0_8px_rgba(244,211,130,0.9)]"
              />
            ) : null}
            <Icon size={15} strokeWidth={item.featured ? 2.3 : 1.9} aria-hidden="true" />
            <span className="text-[11px] font-bold leading-none tracking-wide sm:text-xs">
              {item.label}
            </span>
          </button>
        );
      })}
    </nav>
  );
}
