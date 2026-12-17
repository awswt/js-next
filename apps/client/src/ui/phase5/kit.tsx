import type { ReactNode } from 'react';
import { LoaderCircle } from 'lucide-react';
import { getHeroAvatarUrl, getHeroPortraitUrlForTier, getUnlockedAscensionTier } from '../../assets/hero-visuals';
import { FOCUS_RING, TOUCH_TARGET } from '../lib/styles';
import { ModalCloseButton } from '../components/ModalChrome';

export const P5_QUALITY_LABEL: Record<string, string> = {
  BLUE: '蓝',
  PURPLE: '紫',
  GOLD: '金',
  RED: '红',
  GOD: '神',
};

export const P5_QUALITY_TONE: Record<string, string> = {
  BLUE: 'border-sky-300/50 bg-sky-400/15 text-sky-100',
  PURPLE: 'border-violet-300/50 bg-violet-400/15 text-violet-100',
  GOLD: 'border-gold-300/60 bg-gold-400/15 text-gold-100',
  RED: 'border-rose-300/55 bg-rose-400/15 text-rose-100',
  GOD: 'border-amber-200/70 bg-amber-200/20 text-amber-50',
};

export const P5_SLOT_LABEL: Record<string, string> = {
  WEAPON: '武器',
  ARMOR: '护甲',
  ACCESSORY: '饰品',
  MOUNT: '坐骑',
};

export const P5_STAT_LABEL: Record<string, string> = {
  HP: '生命',
  ATK: '攻击',
  DEF: '防御',
  SPEED: '速度',
  CRIT_RATE: '暴击率',
  CRIT_DAMAGE: '暴击伤害',
  DODGE_RATE: '闪避率',
  BLOCK_RATE: '格挡率',
  DAMAGE_BONUS: '增伤',
  DAMAGE_REDUCTION: '减伤',
  HEAL_BONUS: '治疗加成',
  ALL_ATK_PCT: '全体攻击',
  ALL_HP_PCT: '全体生命',
  ALL_DEF_PCT: '全体防御',
};

export function qualityLabel(quality: string): string {
  return P5_QUALITY_LABEL[quality] ?? quality;
}

export function qualityTone(quality: string): string {
  return P5_QUALITY_TONE[quality] ?? 'border-white/25 bg-white/10 text-mist-100';
}

export function AffixChips({ affixes }: { affixes: ReadonlyArray<{ stat: string; value: number }> }) {
  if (affixes.length === 0) return <span className="text-xs text-mist-300">暂无词条</span>;
  return (
    <div className="flex flex-wrap gap-1.5">
      {affixes.map((affix, index) => (
        <span
          key={`${affix.stat}-${index}`}
          className="rounded-full border border-gold-300/25 bg-ink-900/60 px-2 py-0.5 text-[11px] font-medium text-gold-100"
        >
          {P5_STAT_LABEL[affix.stat] ?? affix.stat} +{Number.isInteger(affix.value) ? affix.value : affix.value.toFixed(2)}
        </span>
      ))}
    </div>
  );
}

export function HeroAvatar({
  templateId,
  star = 1,
  size = 'md',
  className = '',
}: {
  templateId: string;
  star?: number;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  const tier = getUnlockedAscensionTier(star);
  const dims = size === 'sm' ? 'h-10 w-10' : size === 'lg' ? 'h-24 w-24' : 'h-14 w-14';
  return (
    <div
      className={`${dims} shrink-0 overflow-hidden rounded-full border border-gold-300/45 bg-gradient-to-br from-indigo-900/70 to-ink-900 ${className}`}
    >
      <img
        src={getHeroPortraitUrlForTier(templateId, tier)}
        onError={(event) => {
          const img = event.currentTarget;
          const fallback = getHeroAvatarUrl(templateId);
          if (img.src !== fallback && !img.dataset.fallback) {
            img.dataset.fallback = '1';
            img.src = fallback;
          }
        }}
        alt={templateId}
        className="h-full w-full object-cover object-top"
        loading="lazy"
      />
    </div>
  );
}

export function P5Button({
  children,
  onClick,
  disabled,
  busy,
  tone = 'normal',
  className = '',
  title,
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  busy?: boolean;
  tone?: 'normal' | 'gold' | 'danger' | 'ghost';
  className?: string;
  title?: string;
}) {
  const styles: Record<string, string> = {
    normal:
      'border border-sky-300/40 bg-sky-500/20 text-sky-50 hover:bg-sky-500/30 active:scale-[0.97]',
    gold: 'gold-cta text-[#3a2608] font-bold active:scale-[0.97]',
    danger:
      'border border-rose-300/45 bg-rose-500/20 text-rose-50 hover:bg-rose-500/30 active:scale-[0.97]',
    ghost:
      'border border-white/20 bg-white/5 text-mist-100 hover:bg-white/10 active:scale-[0.97]',
  };
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={`pointer-events-auto inline-flex items-center justify-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold tracking-wide transition disabled:cursor-not-allowed disabled:opacity-45 ${styles[tone]} ${TOUCH_TARGET} ${FOCUS_RING} ${className}`}
    >
      {busy ? <LoaderCircle size={14} className="animate-spin" aria-hidden="true" /> : null}
      {children}
    </button>
  );
}

export function P5Chip({ children, tone = 'normal' }: { children: ReactNode; tone?: 'normal' | 'warn' | 'ok' | 'muted' }) {
  const tones: Record<string, string> = {
    normal: 'border-gold-300/30 bg-gold-400/10 text-gold-100',
    warn: 'border-rose-300/40 bg-rose-500/15 text-rose-100',
    ok: 'border-emerald-300/40 bg-emerald-500/15 text-emerald-100',
    muted: 'border-white/15 bg-white/5 text-mist-300',
  };
  return (
    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${tones[tone]}`}>
      {children}
    </span>
  );
}

export function P5Loading({ label = '读取灵脉数据…' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-10 text-sm text-mist-300">
      <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
      {label}
    </div>
  );
}

export function P5Empty({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-white/15 px-4 py-8 text-center text-sm text-mist-300">
      {children}
    </div>
  );
}

export interface P5Tab {
  key: string;
  label: string;
  badge?: string | number;
}

/** Phase 5 所有全屏玩法面板的统一外壳：星夜墨色底 + 金纹标题栏 + 分页条 + 可滚动内容区 */
export function P5Shell({
  title,
  subtitle,
  tabs,
  activeTab,
  onTab,
  onClose,
  headerRight,
  children,
}: {
  title: string;
  subtitle?: string;
  tabs?: readonly P5Tab[];
  activeTab?: string;
  onTab?: (key: string) => void;
  onClose: () => void;
  headerRight?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className="pointer-events-auto relative flex h-full w-full flex-col overflow-hidden bg-[radial-gradient(circle_at_20%_0%,rgba(46,66,120,0.92),rgba(10,16,32,0.98)_55%,rgba(6,10,20,1))] text-mist-100"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -left-24 top-10 h-72 w-72 rounded-full bg-gold-300/10 blur-3xl"
      />
      <header className="relative z-10 flex shrink-0 flex-wrap items-center gap-2 border-b border-gold-300/20 px-4 py-3 sm:gap-3 sm:px-6">
        <div className="min-w-0 flex-1">
          <h2 className="gold-text font-display text-lg font-semibold tracking-wide sm:text-2xl">{title}</h2>
          {subtitle ? <p className="mt-0.5 text-[11px] text-mist-300 sm:text-xs">{subtitle}</p> : null}
        </div>
        {headerRight}
        <ModalCloseButton onClick={onClose} label={`关闭${title}`} />
      </header>
      {tabs && tabs.length > 0 ? (
        <nav className="relative z-10 flex shrink-0 gap-1.5 overflow-x-auto border-b border-white/10 px-3 py-2 sm:px-6">
          {tabs.map((tab) => {
            const active = tab.key === activeTab;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => onTab?.(tab.key)}
                aria-pressed={active}
                className={`relative inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition sm:text-sm ${FOCUS_RING} ${
                  active
                    ? 'bg-gold-300/20 text-gold-100 shadow-[inset_0_0_0_1px_rgba(255,214,130,0.45)]'
                    : 'text-mist-300 hover:bg-white/8 hover:text-mist-100'
                }`}
              >
                {tab.label}
                {tab.badge !== undefined && tab.badge !== 0 ? (
                  <span className="rounded-full bg-rose-500/80 px-1.5 text-[10px] font-bold text-white">
                    {tab.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>
      ) : null}
      <div className="phase5-scroll relative z-10 min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-3 sm:px-6 sm:py-4">
        {children}
      </div>
    </section>
  );
}

export function P5Card({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`rounded-2xl border border-gold-300/18 bg-ink-900/60 p-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] backdrop-blur-sm sm:p-4 ${className}`}>
      {children}
    </div>
  );
}
