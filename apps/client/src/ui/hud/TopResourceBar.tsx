import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { ShieldCheck, UserRound } from 'lucide-react';
import { RESOURCE_KEYS, RESOURCE_LABELS } from '@js/shared';
import type { ResourceKey } from '@js/shared';
import { resolveAssetUrl } from '../../net/endpoints';
import { useAuthStore } from '../../stores/auth-store';
import { usePlayerStore } from '../../stores/player-store';
import { useUiStore } from '../../stores/ui-store';
import { formatNumber } from '../../lib/format';
import { RESOURCE_ICONS, RESOURCE_TONES } from '../lib/resource-visuals';
import { FOCUS_RING, TOUCH_TARGET } from '../lib/styles';

const AVATAR_SRC = resolveAssetUrl('textures/faces/face1268.webp');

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
    <div className="relative flex min-h-[36px] shrink-0 items-center gap-1 overflow-hidden rounded-xl border border-gold-300/10 bg-ink-950/40 px-1.5 py-1 sm:gap-1.5 sm:px-2">
      {pulseId > 0 ? (
        <motion.span
          key={pulseId}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-xl bg-[radial-gradient(circle_at_50%_30%,rgba(244,213,141,0.5),transparent_72%)]"
          initial={{ opacity: 0.95, scale: 1.04 }}
          animate={{ opacity: 0, scale: 1.18 }}
          transition={{ duration: 0.55, ease: 'easeOut' }}
        />
      ) : null}
      <Icon size={13} strokeWidth={1.9} aria-hidden="true" className={`relative shrink-0 ${tone}`} />
      <span className="relative min-w-0">
        <span className="block text-[9px] leading-none text-mist-500 sm:text-[10px]">
          {RESOURCE_LABELS[resourceKey]}
        </span>
        <motion.span
          key={pulseId}
          className="tabular mt-0.5 block whitespace-nowrap text-[10px] font-semibold leading-none text-mist-100 sm:text-xs"
          initial={pulseId > 0 ? { scale: 1.22, y: rising ? -1.5 : 1.5 } : false}
          animate={{ scale: 1, y: 0 }}
          transition={{ type: 'spring', stiffness: 520, damping: 18 }}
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
        className={`pointer-events-auto flex min-h-[48px] shrink-0 items-center gap-1.5 rounded-2xl border border-gold-300/25 bg-ink-950/50 px-1.5 py-1 text-left backdrop-blur-md transition-[background-color,border-color,transform] duration-150 hover:border-gold-300/40 active:scale-[0.98] ${FOCUS_RING}`}
      >
        <span className="relative flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-gold-300/80 bg-ink-800 text-gold-200 shadow-[0_0_0_1px_rgba(240,210,143,0.25),0_2px_8px_rgba(0,0,0,0.35)] sm:h-10 sm:w-10">
          {player && !avatarFailed ? (
            <img
              src={AVATAR_SRC}
              alt=""
              draggable={false}
              onError={() => setAvatarFailed(true)}
              className="h-full w-full object-cover"
            />
          ) : player ? (
            <span className="font-display text-base font-semibold sm:text-lg">{firstChar}</span>
          ) : (
            <UserRound size={18} strokeWidth={1.8} aria-hidden="true" />
          )}
        </span>
        <span className="min-w-0">
          <span className="flex items-center gap-1">
            <span
              className={`max-w-[74px] truncate text-[11px] font-semibold leading-tight sm:max-w-[128px] sm:text-xs ${
                player ? 'text-mist-100' : 'text-mist-300'
              }`}
            >
              {displayName}
            </span>
            {player ? (
              <span className="tabular rounded bg-gold-400/10 px-1 py-px text-[9px] font-medium leading-none text-gold-200">
                Lv.{player.level}
              </span>
            ) : null}
          </span>
          <span className="mt-0.5 flex items-center gap-1 text-[9px] leading-none text-mist-500 sm:text-[10px]">
            {player ? (
              <ShieldCheck
                size={11}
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
