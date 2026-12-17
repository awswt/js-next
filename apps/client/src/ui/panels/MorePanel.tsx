import { useEffect, useState, type ComponentType } from 'react';
import { Backpack, BookMarked, Castle, Sparkles, Swords, Users, UsersRound, Wifi, Wrench, type LucideIcon } from 'lucide-react';
import { useUiStore } from '../../stores/ui-store';
import { phase5Api } from '../../net/phase5-api';
import { P5Card, P5Chip, P5Shell } from '../phase5/kit';

export interface MoreMenuEntry {
  modal: 'recruit' | 'roster' | 'equipment' | 'growth' | 'arena' | 'pvp' | 'social' | 'gm';
  title: string;
  description: string;
  icon: LucideIcon;
  accent: string;
}

export const MORE_MENU: readonly MoreMenuEntry[] = [
  { modal: 'recruit', title: '聚贤馆', description: '全屏立绘招贤：单抽 / 十连，保底与碎片转化', icon: Sparkles, accent: 'from-amber-400/25 to-rose-500/10' },
  { modal: 'roster', title: '武将 · 将谱', description: '升级、升星突破、图鉴收集加成与 360° 3D 品鉴', icon: Users, accent: 'from-sky-400/25 to-indigo-500/10' },
  { modal: 'equipment', title: '装备 · 行囊', description: '穿戴、强化、洗练、一键装备与背包整理出售', icon: Backpack, accent: 'from-violet-400/25 to-fuchsia-500/10' },
  { modal: 'growth', title: '星灵 · 科技', description: '星座点亮连线、护符、灵兽助战与科技研习', icon: BookMarked, accent: 'from-emerald-400/25 to-teal-500/10' },
  { modal: 'arena', title: '神将榜', description: '异步 PK：挑战真实玩家防守阵容、排名奖励与战报回放', icon: Swords, accent: 'from-rose-400/25 to-orange-500/10' },
  { modal: 'pvp', title: '实时在线 PK', description: '随机匹配 / 好友房、30 秒盲选调阵、同步 3D 演出', icon: Wifi, accent: 'from-cyan-400/25 to-blue-500/10' },
  { modal: 'social', title: '社交 · 日常', description: '世界聊天、每日签到、福利成就、秘宝迷宫、押镖劫镖', icon: UsersRound, accent: 'from-lime-400/25 to-emerald-500/10' },
  { modal: 'gm', title: '天机阁 · 调试与存档', description: 'GM 调试指令（受服务端开关保护）与 JSON 存档导出 / 导入', icon: Wrench, accent: 'from-slate-300/25 to-cyan-500/10' },
];

export function MorePanel({ onNavigate }: { onNavigate?: (modal: MoreMenuEntry['modal']) => void }) {
  const onClose = useUiStore.getState().closeModal;
  const [playerLevel, setPlayerLevel] = useState<number | null>(null);
  const [openCount, setOpenCount] = useState<number | null>(null);

  useEffect(() => {
    void phase5Api
      .welfare()
      .then((data) => setOpenCount(data.achievements.filter((item) => item.claimable).length))
      .catch(() => undefined);
    void phase5Api
      .arenaRanking()
      .then((data) => setPlayerLevel(data.myRank))
      .catch(() => undefined);
  }, []);

  const go = (modal: MoreMenuEntry['modal']) => {
    if (onNavigate) onNavigate(modal);
    else useUiStore.getState().openModal({ type: modal } as never);
  };
  void setPlayerLevel;
  void Castle;
  void P5Card;
  void P5Chip;

  return (
    <P5Shell
      title="更多玩法"
      subtitle="Phase 5 全部养成、竞技与社交系统入口"
      onClose={onClose}
      headerRight={openCount !== null && openCount > 0 ? <P5Chip tone="warn">有 {openCount} 项福利可领取</P5Chip> : null}
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {MORE_MENU.map((entry) => {
          const Icon: ComponentType<{ size?: number; className?: string }> = entry.icon;
          return (
            <button
              key={entry.modal}
              type="button"
              onClick={() => go(entry.modal)}
              className={`group relative overflow-hidden rounded-3xl border border-white/10 bg-gradient-to-br ${entry.accent} p-4 text-left transition hover:border-gold-300/50 hover:shadow-[0_0_32px_rgba(255,216,138,0.12)]`}
              data-testid={`more-entry-${entry.modal}`}
            >
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-white/15 bg-ink-950/60 text-gold-100 shadow-inner">
                <Icon size={22} className="transition group-hover:scale-110" />
              </div>
              <div className="mt-3 font-display text-lg font-bold text-mist-50">{entry.title}</div>
              <div className="mt-1 text-xs leading-relaxed text-mist-200/90">{entry.description}</div>
              <div className="mt-3 inline-flex items-center gap-1 text-[11px] font-semibold text-gold-200">
                进入玩法 <span aria-hidden="true">→</span>
              </div>
            </button>
          );
        })}
      </div>
      <div className="mt-4 rounded-2xl border border-white/10 bg-ink-950/50 px-4 py-2.5 text-[11px] leading-relaxed text-mist-300">
        以上玩法数值均由服务端权威结算（资源扣减、抽卡随机、战斗演算与奖励发放），前端仅展示结果与动画，不存任何可伪造的本地结算逻辑。
      </div>
    </P5Shell>
  );
}
