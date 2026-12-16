import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { ShieldCheck, UserRound } from 'lucide-react';
import { RESOURCE_KEYS, RESOURCE_LABELS } from '@js/shared';
import type { ResourceKey } from '@js/shared';
import { getHeroAvatarUrl } from '../../assets/hero-visuals';
import { useAuthStore } from '../../stores/auth-store';
import { usePlayerStore } from '../../stores/player-store';
import { useUiStore } from '../../stores/ui-store';
import { formatNumber } from '../../lib/format';
import { RESOURCE_ICONS, RESOURCE_TONES } from '../lib/resource-visuals';
import { FOCUS_RING } from '../lib/styles';

const MAIN_HERO_AVATAR = getHeroAvatarUrl('hero_main');

function ResourceItem({
  resourceKey,
  value,
  maxValue,
  syncing,
}: {
  resourceKey: ResourceKey;
  value: number;
  maxValue?: number;
  syncing: boolean;
}) {
  const previousRef = useRef(value);
  const [pulseId, setPulseId] = useState(0);
  const [rising, setRising] = useState(true);

  useEffect(() => {
    if (previousRef.current === value) return;
    setRising(value > previousRef.current);
    previousRef.current = value;
    setPulseId((id) => id + 1);
  }, [value]);

  const Icon = RESOURCE_ICONS[resourceKey];
  const tone = RESOURCE_TONES[resourceKey];
  const displayValue = syncing
    ? '…'
    : resourceKey === 'stamina'
      ? `${formatNumber(value)}/${formatNumber(maxValue ?? 0)}`
      : formatNumber(value);

  return (
    <div className="relative flex min-h-[38px] shrink-0 items-center gap-1.5 overflow-hidden rounded-full border border-gold-200/28 bg-ink-950/48 px-2.5 py-1 backdrop-blur-md shadow-[0_4px_14px_rgba(12,24,48,0.2)] sm:gap-2 sm:px-3">
      {pulseId > 0 ? (
        <motion.span
          key={pulseId}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-full bg-[radial-gradient(circle_at_50%_30%,rgba(248,225,164,0.58),transparent_72%)]"
          initial={{ opacity: 0.95, scale: 1.04 }}
          animate={{ opacity: 0, scale: 1.16 }}
          transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
        />
      ) : null}
      <Icon size={14} strokeWidth={2} aria-hidden="true" className={`relative shrink-0 ${tone}`} />
      <span className="relative min-w-0">
        <span className="block text-[10px] leading-none text-mist-300/80">
          {RESOURCE_LABELS[resourceKey]}
        </span>
        <motion.span
          key={pulseId}
          className="tabular mt-0.5 block whitespace-nowrap text-xs font-semibold leading-none text-mist-100"
          initial={pulseId > 0 ? { scale: 1.2, y: rising ? -1.5 : 1.5 } : false}
          animate={{ scale: 1, y: 0 }}
          transition={{ type: 'spring', stiffness: 520, damping: 20 }}
        >
          {displayValue}
        </motion.span>
      </span>
    </div>
  );
}

export function TopResourceBar({ className = '' }: { className?: string }) {
  const player = usePlayerStore((state) => state.snapshot?.player ?? null);
  const playerStatus = usePlayerStore((state) => state.status);
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const openModal = useUiStore((state) => state.openModal);
  const [avatarFailed, setAvatarFailed] = useState(false);

  const syncing =
    isAuthenticated && !player && (playerStatus === 'idle' || playerStatus === 'loading');
  const displayName = player?.name ?? '未入籍';
  const firstChar = player?.name.trim().charAt(0) || '将';
  const subline = player
    ? `战力 ${formatNumber(player.combatPower)}`
    : syncing
      ? '云城同步中…'
      : '点击入籍';

  return (
    <div
      className={`pointer-events-none flex min-w-0 flex-1 items-center gap-1 sm:gap-1.5 ${className}`}
    >
      <button
        type="button"
        onClick={() => openModal({ type: 'auth' })}
        aria-label={
          player
            ? `账号与服务器设置：${player.name}，等级 ${player.level}，${subline}`
            : '未入籍，点击入籍或登录'
        }
        title="账号 / 服务器设置"
        className={`pointer-events-auto flex min-h-[50px] shrink-0 items-center gap-2 rounded-full border border-gold-200/42 bg-ink-950/48 py-1 pl-1.5 pr-3.5 text-left backdrop-blur-md shadow-[0_6px_20px_rgba(12,24,48,0.22)] transition-[background-color,border-color,transform] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:border-gold-200/75 hover:bg-ink-900/62 active:scale-[0.97] ${FOCUS_RING}`}
      >
        <span className="relative flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-gold-200/90 bg-ink-800 text-gold-200 shadow-[0_0_0_2px_rgba(242,213,143,0.22),0_4px_12px_rgba(12,24,48,0.36)] sm:h-11 sm:w-11">
          {!avatarFailed ? (
            <img
              src={MAIN_HERO_AVATAR}
              alt=""
              draggable={false}
              onError={() => setAvatarFailed(true)}
              className="h-full w-full object-cover object-top"
            />
          ) : player ? (
            <span className="font-display text-base font-semibold sm:text-lg">{firstChar}</span>
          ) : (
            <UserRound size={18} strokeWidth={1.8} aria-hidden="true" />
          )}
        </span>
        <span className="min-w-0">
          <span className="flex items-center gap-1.5">
            <span
              className={`max-w-[82px] truncate font-display text-xs font-semibold leading-tight tracking-wide sm:max-w-[132px] sm:text-sm ${
                player ? 'text-mist-100' : 'text-mist-300'
              }`}
            >
              {displayName}
            </span>
            {player ? (
              <span className="tabular text-[11px] font-semibold leading-none text-gold-300">
                Lv.{player.level}
              </span>
            ) : null}
          </span>
          <span className="mt-1 flex items-center gap-1 text-[11px] leading-none text-mist-300/90">
            {player ? (
              <ShieldCheck
                size={12}
                strokeWidth={2}
                aria-hidden="true"
                className="shrink-0 text-gold-300"
              />
            ) : null}
            <span className="tabular whitespace-nowrap">{subline}</span>
          </span>
        </span>
      </button>

      <div
        className="flex min-w-0 flex-1 items-center gap-1 sm:gap-1.5"
        role="group"
        aria-label="资源概览"
      >
        {RESOURCE_KEYS.map((key) => (
          <ResourceItem
            key={key}
            resourceKey={key}
            value={player ? player[key] : 0}
            maxValue={key === 'stamina' ? (player?.maxStamina ?? 0) : undefined}
            syncing={syncing}
          />
        ))}
      </div>
    </div>
  );
}
