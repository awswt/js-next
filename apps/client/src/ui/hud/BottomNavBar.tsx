import { Backpack, Castle, Ellipsis, LockKeyhole, Swords, UserRound } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useUiStore } from '../../stores/ui-store';
import { FOCUS_RING } from '../lib/styles';

interface NavItem {
  key: string;
  label: string;
  icon: LucideIcon;
  active?: boolean;
  soonDetail?: string;
}

const NAV_ITEMS: readonly NavItem[] = [
  { key: 'capital', label: '主城', icon: Castle, active: true },
  {
    key: 'campaign',
    label: '征战',
    icon: Swords,
    soonDetail: 'Phase 4 开放 3D 战场与关卡挑战，届时可派将出征、逐鹿云海。',
  },
  {
    key: 'heroes',
    label: '武将',
    icon: UserRound,
    soonDetail: '后续阶段开放武将招募、阵容编成与养成系统。',
  },
  {
    key: 'bag',
    label: '灵囊',
    icon: Backpack,
    soonDetail: '后续阶段开放灵囊背包，用于收纳灵宝、材料与道具。',
  },
  {
    key: 'more',
    label: '更多',
    icon: Ellipsis,
    soonDetail: '后续阶段开放更多云城玩法与便捷设置，敬请期待。',
  },
];

export function BottomNavBar({ className = '' }: { className?: string }) {
  const openModal = useUiStore((state) => state.openModal);
  const pushToast = useUiStore((state) => state.pushToast);

  return (
    <nav
      aria-label="主城导航"
      className={`glass-card-strong pointer-events-auto flex items-center gap-1 rounded-2xl border border-gold-300/30 p-1 shadow-2xl sm:gap-1.5 sm:p-1.5 ${className}`}
    >
      {NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        const active = item.active === true;
        const handleClick = () => {
          if (active) {
            pushToast({
              tone: 'info',
              title: '已在浮空主城',
              message: '拖拽云海可环视主城，点击建筑即可收取产出或升级。',
            });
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
            aria-label={active ? `${item.label}（当前）` : `${item.label}（即将开放）`}
            className={`pointer-events-auto relative flex min-h-[48px] min-w-[54px] flex-col items-center justify-center gap-0.5 rounded-xl border px-2 py-1 transition-[background-color,border-color,color,transform] duration-150 active:scale-95 sm:min-w-[68px] ${FOCUS_RING} ${
              active
                ? 'border-gold-300/50 bg-jade-500/20 text-gold-200 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                : 'border-transparent text-mist-300 hover:border-gold-300/25 hover:bg-ink-800/40'
            }`}
          >
            <Icon size={18} strokeWidth={1.9} aria-hidden="true" />
            <span className="text-[10px] font-medium leading-none tracking-wide sm:text-[11px]">
              {item.label}
            </span>
            {!active ? (
              <LockKeyhole
                size={10}
                strokeWidth={2.1}
                aria-hidden="true"
                className="absolute right-1 top-1 text-gold-300/80"
              />
            ) : null}
          </button>
        );
      })}
    </nav>
  );
}
