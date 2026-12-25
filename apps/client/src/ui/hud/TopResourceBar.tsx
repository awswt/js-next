import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Mail, Shield, ShoppingBag, Sparkles, UserRound } from 'lucide-react';
import { RESOURCE_KEYS, RESOURCE_LABELS } from '@js/shared';
import type { ResourceKey } from '@js/shared';
import { getHeroAvatarUrl } from '../../assets/hero-visuals';
import { useAuthStore } from '../../stores/auth-store';
import { resolveHeroVisualId, useHeroGenderStore } from '../../stores/hero-gender-store';
import { usePlayerStore } from '../../stores/player-store';
import { useUiStore } from '../../stores/ui-store';
import { useMailStore } from '../../stores/mail-store';
import { formatCompactNumber, formatNumber } from '../../lib/format';
import { RESOURCE_ICONS, RESOURCE_TONES } from '../lib/resource-visuals';
import { FOCUS_RING } from '../lib/styles';
import { ResourceInfoPopover } from './ResourceInfoPopover';

export function ResourceCell({
  resourceKey,
  value,
  maxValue,
  syncing,
  active,
  onSelect,
  buttonRef,
}: {
  resourceKey: ResourceKey;
  value: number;
  maxValue?: number;
  syncing: boolean;
  active: boolean;
  onSelect: () => void;
  buttonRef: (node: HTMLButtonElement | null) => void;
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
  const accessibleValue = syncing ? '同步中' : fullValue;
  const compactValue = syncing
    ? '…'
    : resourceKey === 'stamina'
      ? `${value}/${maxValue ?? 0}`
      : value >= 10000
        ? formatCompactNumber(value)
        : formatNumber(value);

  return (
    <button
      ref={buttonRef}
      type="button"
      onClick={onSelect}
      aria-haspopup="dialog"
      aria-expanded={active}
      aria-label={`${label} ${accessibleValue}，点击查看说明`}
      data-testid={`resource-cell-${resourceKey}`}
      className={`relative -my-1.5 flex min-h-[44px] items-center gap-1.5 px-2 py-2.5 transition-colors first:rounded-l-md last:rounded-r-md hover:bg-gold-300/12 active:bg-gold-300/20 ${FOCUS_RING} ${
        active ? 'bg-gold-300/18 text-gold-200' : ''
      }`}
    >
      {pulseId > 0 ? (
        <motion.span
          key={`glow-${pulseId}`}
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 inset-y-1.5 bg-gold-300/20"
          initial={{ opacity: 0.9 }}
          animate={{ opacity: 0 }}
          transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
        />
      ) : null}
      <Icon size={14} strokeWidth={2.2} aria-hidden="true" className={`relative shrink-0 ${tone}`} />
      <motion.span
        key={`val-${pulseId}`}
        className="tabular relative min-w-[20px] whitespace-nowrap text-[12px] font-bold leading-none text-mist-100"
        initial={pulseId > 0 ? { scale: 1.15 } : false}
        animate={{ scale: 1 }}
        transition={{ type: 'spring', stiffness: 480, damping: 22 }}
      >
        {compactValue}
      </motion.span>
    </button>
  );
}

export function TopResourceBar({
  className = '',
  unreadMailCountOverride,
}: {
  className?: string;
  unreadMailCountOverride?: number;
}) {
  const player = usePlayerStore((state) => state.snapshot?.player ?? null);
  const playerStatus = usePlayerStore((state) => state.status);
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const heroGender = useHeroGenderStore((state) => state.gender);
  const syncGender = useHeroGenderStore((state) => state.syncFromServer);
  const openModal = useUiStore((state) => state.openModal);
  const selectedResource = useUiStore((state) => state.resourcePopover);
  const setSelectedResource = useUiStore((state) => state.setResourcePopover);
  const unreadMailCount = useMailStore((state) => state.unreadCount);
  const displayedUnreadMailCount = unreadMailCountOverride ?? unreadMailCount;
  const syncUnreadMail = useMailStore((state) => state.syncUnread);
  const [avatarFailed, setAvatarFailed] = useState(false);

  const resourceGroupRef = useRef<HTMLDivElement | null>(null);
  const cellButtonRefs = useRef<Partial<Record<ResourceKey, HTMLButtonElement | null>>>({});
  const previousResourceRef = useRef<ResourceKey | null>(null);

  useEffect(() => {
    if (isAuthenticated) void syncGender();
  }, [isAuthenticated, syncGender]);

  useEffect(() => {
    if (isAuthenticated) void syncUnreadMail();
  }, [isAuthenticated, syncUnreadMail]);

  useEffect(() => {
    setAvatarFailed(false);
  }, [heroGender]);

  // Escape、关闭按钮、点击外部和 Android 返回键都会归约到同一状态；仅在实际关闭时回焦触发按钮。
  useEffect(() => {
    const previous = previousResourceRef.current;
    previousResourceRef.current = selectedResource;
    if (previous && !selectedResource) {
      cellButtonRefs.current[previous]?.focus();
    }
  }, [selectedResource]);

  useEffect(() => {
    if (!selectedResource) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Node && resourceGroupRef.current?.contains(target)) return;
      setSelectedResource(null);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented) return;
      event.preventDefault();
      setSelectedResource(null);
    };
    document.addEventListener('pointerdown', handlePointerDown, true);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [selectedResource, setSelectedResource]);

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

  const handleAvatarClick = () => {
    setSelectedResource(null);
    if (isAuthenticated) {
      openModal({ type: 'player-hub' });
    } else {
      openModal({ type: 'auth' });
    }
  };

  return (
    <div className={`pointer-events-none flex min-w-0 flex-1 items-center justify-between gap-2 ${className}`}>
      {/* 左上主公铭牌：唯一账号/音画/兑换/仙缘总入口 */}
      <button
        type="button"
        onClick={handleAvatarClick}
        data-testid="hud-player-avatar"
        aria-label={
          isAuthenticated && player
            ? `主公府邸：${player.name}，等级 ${player.level}，战力 ${subline}`
            : isAuthenticated
              ? '打开主公府邸'
              : '未入籍，点击入籍或登录'
        }
        title={isAuthenticated ? '主公府邸 · 账号与音画设置' : '入籍浮空城'}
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

      {/* 顶部合并单条可点资源栏：视觉 32px，按钮热区 ≥44px，点击弹出说明与获取途径 */}
      <div className="pointer-events-auto flex shrink-0 items-center gap-1">
        <div ref={resourceGroupRef} className="relative">
          <div
            className="game-glass flex h-[32px] items-center divide-x divide-gold-300/20 rounded-md"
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
                active={selectedResource === key}
                buttonRef={(node) => {
                  cellButtonRefs.current[key] = node;
                }}
                onSelect={() => setSelectedResource(selectedResource === key ? null : key)}
              />
            ))}
          </div>

          <AnimatePresence>
            {selectedResource ? (
              <ResourceInfoPopover
                resourceKey={selectedResource}
                value={player ? player[selectedResource] : 0}
                maxValue={selectedResource === 'stamina' ? (player?.maxStamina ?? 0) : undefined}
                syncing={syncing}
                onClose={() => setSelectedResource(null)}
              />
            ) : null}
          </AnimatePresence>
        </div>

        <button
          type="button"
          onClick={() => {
            setSelectedResource(null);
            openModal({ type: 'p97-liveops', initialTab: 'first-recharge' });
          }}
          aria-label="打开盛典活动中心"
          title="盛典活动"
          data-testid="hud-festival-hub-button"
          className={`game-glass relative inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-md text-[#ffe19c] transition-[border-color,background-color,transform] duration-150 hover:border-gold-200/70 hover:bg-ink-800/65 active:scale-[0.96] motion-reduce:transition-none motion-reduce:active:scale-100 ${FOCUS_RING}`}
        >
          <Sparkles size={17} strokeWidth={2} aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => {
            setSelectedResource(null);
            openModal({ type: 'player-mall' });
          }}
          aria-label="打开万宝天阁"
          title="万宝天阁"
          data-testid="hud-player-mall-button"
          className={`game-glass relative inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-md text-gold-200 transition-[border-color,background-color,transform] duration-150 hover:border-gold-200/70 hover:bg-ink-800/65 active:scale-[0.96] motion-reduce:transition-none motion-reduce:active:scale-100 ${FOCUS_RING}`}
        >
          <ShoppingBag size={17} strokeWidth={2} aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => {
            setSelectedResource(null);
            openModal({ type: 'mail' });
          }}
          aria-label={
            displayedUnreadMailCount > 0
              ? `打开传书信箱，${displayedUnreadMailCount} 封未读邮件`
              : '打开传书信箱'
          }
          title="传书信箱"
          data-testid="hud-mail-button"
          className={`game-glass relative inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-md text-gold-200 transition-[border-color,background-color,transform] duration-150 hover:border-gold-200/70 hover:bg-ink-800/65 active:scale-[0.96] motion-reduce:transition-none motion-reduce:active:scale-100 ${FOCUS_RING}`}
        >
          <Mail size={17} strokeWidth={2} aria-hidden="true" />
          {displayedUnreadMailCount > 0 ? (
            <span
              data-testid="hud-mail-badge"
              className="tabular absolute -right-1 -top-1 inline-flex min-h-[16px] min-w-[16px] items-center justify-center rounded-full border border-ink-950/70 bg-cinnabar-500 px-1 text-[12px] font-bold leading-none text-white"
            >
              {displayedUnreadMailCount > 99 ? '99+' : displayedUnreadMailCount}
            </span>
          ) : null}
        </button>
      </div>
    </div>
  );
}
