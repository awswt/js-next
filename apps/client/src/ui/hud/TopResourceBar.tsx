import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Shield, UserRound } from 'lucide-react';
import { RESOURCE_KEYS, RESOURCE_LABELS } from '@js/shared';
import type { ResourceKey } from '@js/shared';
import { getHeroAvatarUrl } from '../../assets/hero-visuals';
import { useAuthStore } from '../../stores/auth-store';
import { resolveHeroVisualId, useHeroGenderStore } from '../../stores/hero-gender-store';
import { usePlayerStore } from '../../stores/player-store';
import { useUiStore } from '../../stores/ui-store';
import { formatCompactNumber, formatNumber } from '../../lib/format';
import { RESOURCE_ICONS, RESOURCE_TONES } from '../lib/resource-visuals';
import { FOCUS_RING } from '../lib/styles';

function ResourceCell({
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

  useEffect(() => {
    if (previousRef.current === value) return;
    previousRef.current = value;
    setPulseId((id) => id + 1);
  }, [value]);

  const Icon = RESOURCE_ICONS[resourceKey];
  const tone = RESOURCE_TONES[resourceKey];
  const label = RESOURCE_LABELS[resourceKey];
  const fullValue =
    resourceKey === 'stamina'
      ? `${formatNumber(value)}/${formatNumber(maxValue ?? 0)}`
      : formatNumber(value);
  const compactValue = syncing
    ? '…'
    : resourceKey === 'stamina'
      ? `${value}/${maxValue ?? 0}`
      : value >= 10000
        ? formatCompactNumber(value)
        : formatNumber(value);

  return (
    <div
      title={`${label}：${fullValue}`}
      aria-label={`${label} ${fullValue}`}
      className="relative flex items-center gap-1.5 px-2 py-1"
    >
      {pulseId > 0 ? (
        <motion.span
          key={`glow-${pulseId}`}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gold-300/20"
          initial={{ opacity: 0.9 }}
          animate={{ opacity: 0 }}
          transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
        />
      ) : null}
      <Icon size={14} strokeWidth={2.2} aria-hidden="true" className={`relative shrink-0 ${tone}`} />
      <motion.span
        key={`val-${pulseId}`}
        className="tabular relative whitespace-nowrap text-[12px] font-bold leading-none text-mist-100"
        initial={pulseId > 0 ? { scale: 1.15 } : false}
        animate={{ scale: 1 }}
        transition={{ type: 'spring', stiffness: 480, damping: 22 }}
      >
        {compactValue}
      </motion.span>
    </div>
  );
}

export function TopResourceBar({ className = '' }: { className?: string }) {
  const player = usePlayerStore((state) => state.snapshot?.player ?? null);
  const playerStatus = usePlayerStore((state) => state.status);
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const heroGender = useHeroGenderStore((state) => state.gender);
  const syncGender = useHeroGenderStore((state) => state.syncFromServer);
  const openModal = useUiStore((state) => state.openModal);
  const [avatarFailed, setAvatarFailed] = useState(false);

  useEffect(() => {
    if (isAuthenticated) void syncGender();
  }, [isAuthenticated, syncGender]);

  useEffect(() => {
    setAvatarFailed(false);
  }, [heroGender]);

  const mainHeroAvatar = getHeroAvatarUrl(resolveHeroVisualId('hero_main', heroGender));

  const syncing =
    isAuthenticated && !player && (playerStatus === 'idle' || playerStatus === 'loading');
  const displayName = player?.name ?? '未入籍';
  const firstChar = player?.name.trim().charAt(0) || '将';
  const subline = player
    ? formatNumber(player.combatPower)
    : syncing
      ? '同步中…'
      : '点击登录';

  return (
    <div className={`pointer-events-none flex min-w-0 flex-1 items-center justify-between gap-2 ${className}`}>
      {/* 左上主公铭牌：紧凑手游比例（高 36px） */}
      <button
        type="button"
        onClick={() => openModal({ type: 'auth' })}
        aria-label={
          player
            ? `账号与服务器设置：${player.name}，等级 ${player.level}，战力 ${subline}`
            : '未入籍，点击入籍或登录'
        }
        title="账号与服务器设置"
        className={`game-glass pointer-events-auto flex h-[44px] shrink-0 items-center gap-1.5 rounded-lg py-1 pl-1 pr-2 text-left transition-[border-color,transform] duration-150 hover:border-gold-200/70 active:scale-[0.97] ${FOCUS_RING}`}
      >
        <span className="relative flex h-[32px] w-[32px] shrink-0 items-center justify-center overflow-hidden rounded-md border border-gold-300/80 bg-ink-800 text-gold-200">
          {!avatarFailed && mainHeroAvatar ? (
            <img
              src={mainHeroAvatar}
              alt=""
              draggable={false}
              onError={() => setAvatarFailed(true)}
              className="h-full w-full object-cover object-top"
            />
          ) : player ? (
            <span className="font-display text-[14px] font-bold">{firstChar}</span>
          ) : (
            <UserRound size={16} strokeWidth={1.8} aria-hidden="true" />
          )}
          {player ? (
            <span className="tabular absolute bottom-0 right-0 min-w-[16px] rounded-tl bg-ink-950/90 px-0.5 text-center text-[12px] font-bold leading-[16px] text-gold-300">
              {player.level}
            </span>
          ) : null}
        </span>

        <span className="min-w-0">
          <span
            className={`block max-w-[76px] truncate font-display text-[12px] font-bold leading-tight tracking-wide sm:max-w-[104px] ${
              player ? 'text-mist-100' : 'text-mist-300'
            }`}
          >
            {displayName}
          </span>
          <span className="mt-0.5 flex items-center gap-1 text-[12px] leading-none text-gold-200/95">
            {player ? <Shield size={12} strokeWidth={2.2} aria-hidden="true" className="shrink-0 text-gold-300" /> : null}
            <span className="tabular whitespace-nowrap font-semibold">{subline}</span>
          </span>
        </span>
      </button>

      {/* 顶部合并单条资源栏：手游紧凑比例，不遮挡 3D 主城 */}
      <div
        className="game-glass pointer-events-auto flex h-[32px] shrink-0 items-center divide-x divide-gold-300/20 overflow-hidden rounded-md"
        role="group"
        aria-label="资源概览"
      >
        {RESOURCE_KEYS.map((key) => (
          <ResourceCell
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
