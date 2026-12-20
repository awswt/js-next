import { useEffect, useState, type ReactNode } from 'react';
import { LoaderCircle } from 'lucide-react';
import {
  getFactionTheme,
  getHeroAvatarUrl,
  getHeroCatalogEntry,
  getHeroPortraitUrlForTier,
  getUnlockedAscensionTier,
  getWeaponFamilyLabel,
} from '../../assets/hero-visuals';
import { resolveHeroVisualId, useHeroGenderStore } from '../../stores/hero-gender-store';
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
  const heroGender = useHeroGenderStore((state) => state.gender);
  const visualTemplateId = resolveHeroVisualId(templateId, heroGender);
  const tier = getUnlockedAscensionTier(star);
  const entry = getHeroCatalogEntry(templateId);
  const theme = getFactionTheme(entry.faction);
  const tierUrl = getHeroPortraitUrlForTier(visualTemplateId, tier);
  const avatarUrl = getHeroAvatarUrl(visualTemplateId);
  const [stage, setStage] = useState<'tier' | 'avatar' | 'badge'>(
    tierUrl ? 'tier' : avatarUrl ? 'avatar' : 'badge',
  );

  useEffect(() => {
    setStage(tierUrl ? 'tier' : avatarUrl ? 'avatar' : 'badge');
  }, [tierUrl, avatarUrl]);

  const activeSrc = stage === 'tier' ? tierUrl : stage === 'avatar' ? avatarUrl : null;
  const dims = size === 'sm' ? 'h-10 w-10' : size === 'lg' ? 'h-24 w-24' : 'h-14 w-14';
  const weaponLabel = getWeaponFamilyLabel(entry.weaponFamily);

  return (
    <div
      className={`${dims} shrink-0 overflow-hidden rounded-full border border-gold-300/45 bg-gradient-to-br from-indigo-900/70 to-ink-900 ${className}`}
      title={activeSrc ? `${entry.name} · ${entry.title}` : `${entry.name} · ${theme.label} · ${weaponLabel} · 立绘排产中`}
    >
      {activeSrc ? (
        <img
          src={activeSrc}
          onError={() => {
            if (stage === 'tier' && avatarUrl && avatarUrl !== tierUrl) {
              setStage('avatar');
            } else {
              setStage('badge');
            }
          }}
          alt={entry.name}
          className="h-full w-full object-cover object-top"
          loading="lazy"
        />
      ) : (
        <div
          data-testid="hero-avatar-placeholder"
          className="flex h-full w-full flex-col items-center justify-center text-center leading-tight"
          style={{
            background: `radial-gradient(circle at 35% 30%, ${theme.accentHex}3d, rgba(10,18,36,0.96))`,
            color: theme.badgeText,
          }}
        >
          <span className={size === 'lg' ? 'font-display text-2xl font-black' : size === 'sm' ? 'font-display text-sm font-black' : 'font-display text-base font-black'}>
            {entry.name.slice(0, 1)}
          </span>
          {size === 'lg' ? (
            <>
              <span className="mt-0.5 text-[9px] font-bold opacity-90">
                {theme.label} · {weaponLabel}
              </span>
              <span className="text-[8px] text-gold-200/85">立绘排产中</span>
            </>
          ) : size === 'md' ? (
            <span className="text-[8px] font-bold opacity-85">{theme.label}</span>
          ) : null}
        </div>
      )}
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
      className={`pointer-events-auto inline-flex h-7 items-center justify-center gap-1 rounded-md px-2.5 text-[11px] font-bold tracking-wide transition-[transform,filter,background-color] duration-150 disabled:cursor-not-allowed disabled:opacity-45 sm:h-8 sm:px-3 sm:text-xs ${styles[tone]} ${FOCUS_RING} ${className}`}
    >
      {busy ? <LoaderCircle size={12} className="animate-spin" aria-hidden="true" /> : null}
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

/** 玩法悬浮窗统一紧凑国潮手游外壳：36px 鎏金顶栏 + 28px 页签条 + 自适应滚动内容区 */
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
      className="pointer-events-auto relative flex h-full min-h-0 w-full flex-col overflow-hidden text-mist-100"
    >
      <header className="relative z-10 flex h-9 shrink-0 items-center justify-between gap-2 border-b border-gold-300/20 bg-ink-950/55 px-3 sm:h-10 sm:px-4">
        <div className="flex min-w-0 items-baseline gap-1.5">
          <span className="liyue-diamond shrink-0 self-center" aria-hidden="true" />
          <h2 className="gold-text truncate font-display text-xs font-bold tracking-wider sm:text-sm">{title}</h2>
          {subtitle ? (
            <p className="hidden truncate text-[10px] text-mist-300/80 md:block">{subtitle}</p>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {headerRight}
          <ModalCloseButton onClick={onClose} label={`关闭${title}`} />
        </div>
      </header>
      {tabs && tabs.length > 0 ? (
        <nav className="scrollbar-none relative z-10 flex shrink-0 gap-1 overflow-x-auto border-b border-white/10 bg-ink-950/35 px-2.5 py-1 sm:px-4">
          {tabs.map((tab) => {
            const active = tab.key === activeTab;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => onTab?.(tab.key)}
                aria-pressed={active}
                className={`relative inline-flex h-6 shrink-0 items-center gap-1 rounded px-2 text-[11px] font-bold transition-colors sm:h-7 sm:px-2.5 ${FOCUS_RING} ${
                  active
                    ? 'bg-gold-300/22 text-gold-100 ring-1 ring-gold-300/45'
                    : 'text-mist-300 hover:bg-white/8 hover:text-mist-100'
                }`}
              >
                {tab.label}
                {tab.badge !== undefined && tab.badge !== 0 ? (
                  <span className="rounded-full bg-rose-500/90 px-1 text-[9px] font-bold text-white">
                    {tab.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>
      ) : null}
      <div className="phase5-scroll thin-scroll relative z-10 min-h-0 flex-1 overflow-y-auto overscroll-contain px-2.5 py-2 sm:px-4 sm:py-2.5">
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
    <div className={`rounded-xl border border-gold-300/18 bg-ink-900/58 p-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] backdrop-blur-sm sm:p-3 ${className}`}>
      {children}
    </div>
  );
}
