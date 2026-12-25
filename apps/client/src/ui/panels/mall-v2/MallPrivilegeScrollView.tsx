import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarCheck2,
  ChevronLeft,
  ChevronRight,
  Crown,
  Gift,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type {
  MallOverviewResponse,
  MallPrivilegeCardView,
  PrivilegeCardType,
  VipMeResponse,
  Wp7ShopCatalogResponse,
  Wp7ShopOfferView,
  Wp7VipPrivilegesResponse,
} from '@js/shared';
import { formatNumber } from '../../../lib/format';
import { resolvePublicAssetUrl } from '../../../net/endpoints';
import { RewardIconRow, ScrollSheet, TreasureCard } from '../../kit';
import { FOCUS_RING } from '../../lib/styles';
import {
  CURRENCY_LABEL,
  PRIVILEGE_CARD_IMAGES,
  SCROLL_GHOST_BTN,
  SCROLL_SEAL_BTN,
  buildOfferQuotaLabel,
  cdkRewardToDisplayItem,
  formatCostOption,
  formatTimeCompact,
  grantToDisplayItem,
  isOfferClean,
  resolveOfferImage,
  rewardToDisplayItem,
  wp7QualityToItemQuality,
} from './mall-v2-shared';

interface PrivilegeCardSlotProps {
  variant: 'weekly' | 'monthly' | 'lifetime';
  title: string;
  subtitle: string;
  imageSrc: string;
  card?: MallPrivilegeCardView;
  walletBalance?: number;
  busyKey: string | null;
  onActivate: (cardType: PrivilegeCardType) => void;
  onClaim: (cardType: PrivilegeCardType) => void;
}

const CARD_FRAME_TONE = {
  weekly: {
    border: 'border-[rgba(29,122,110,0.42)]',
    heroBg: 'linear-gradient(180deg, #1b4342 0%, #245b56 62%, #ebe3cf 100%)',
    sealBg: 'bg-[#1d7a6e] text-[#fbf8f0]',
    tag: '青玉令',
  },
  monthly: {
    border: 'border-[rgba(154,108,28,0.5)]',
    heroBg: 'linear-gradient(180deg, #3c2c16 0%, #735322 62%, #ebe3cf 100%)',
    sealBg: 'bg-[#9a6c1c] text-[#fbf8f0]',
    tag: '鎏金令',
  },
  lifetime: {
    border: 'border-[rgba(199,70,54,0.44)]',
    heroBg: 'linear-gradient(180deg, #401b1b 0%, #7c2d25 62%, #ebe3cf 100%)',
    sealBg: 'bg-[#c74636] text-[#fbf8f0]',
    tag: '龙纹令',
  },
} as const;

function PrivilegeCardSlot({
  variant,
  title,
  subtitle,
  imageSrc,
  card,
  walletBalance = 0,
  busyKey,
  onActivate,
  onClaim,
}: PrivilegeCardSlotProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const tone = CARD_FRAME_TONE[variant];
  const isPlaceholder = !card;
  const activating = card ? busyKey === `pcard-act:${card.cardType}` : false;
  const claiming = card ? busyKey === `pcard-claim:${card.cardType}` : false;
  const canAfford = card ? walletBalance >= card.price : false;
  const currencyText = card ? CURRENCY_LABEL[card.priceCurrency] : '';

  return (
    <article
      data-testid={card ? `mall-pcard-${card.cardType}` : `mall-pcard-${variant}-placeholder`}
      className={`scroll-card flex min-w-0 flex-col overflow-hidden rounded-[14px] border ${tone.border}`}
    >
      {/* 顶部竖立玉牌主视觉：手机端紧凑玉牌头 + 4 格单行奖励，确保 3 张卡的 44px 激活按钮 100% 落入 360px 首屏 */}
      <div
        className="relative flex min-h-[28px] flex-col items-center justify-center px-2 py-0.5 text-center lg:min-h-[126px] lg:px-3 lg:pb-3 lg:pt-4"
        style={{ backgroundImage: tone.heroBg }}
      >
        <span
          className={`absolute left-1.5 top-1 rounded-[5px] px-1.5 py-0.5 text-[11px] font-bold leading-none lg:left-2 lg:top-2 lg:text-[12px] lg:leading-tight ${tone.sealBg}`}
        >
          {tone.tag}
        </span>

        {card ? (
          <span
            className={`absolute right-1.5 top-1 rounded-[5px] px-1.5 py-0.5 text-[11px] font-semibold leading-none tabular-nums lg:right-2 lg:top-2 lg:text-[12px] lg:leading-tight ${
              card.active
                ? 'bg-[#1d7a6e] text-[#fbf8f0]'
                : 'bg-[rgba(17,26,44,0.7)] text-[#f2ecdd]'
            }`}
          >
            {card.active ? `余 ${card.remainingDays} 天` : '未激活'}
          </span>
        ) : (
          <span className="absolute right-1.5 top-1 rounded-[5px] bg-[rgba(17,26,44,0.72)] px-1.5 py-0.5 text-[11px] font-semibold leading-none text-[#f7e5b6] lg:right-2 lg:top-2 lg:text-[12px] lg:leading-tight">
            即将启封
          </span>
        )}

        <div className="relative flex h-[22px] w-[22px] items-center justify-center lg:h-[84px] lg:w-[70px]">
          {!imgFailed ? (
            <img
              src={resolvePublicAssetUrl(imageSrc)}
              alt=""
              draggable={false}
              onError={() => setImgFailed(true)}
              className="h-[22px] w-[22px] select-none object-contain drop-shadow-[0_6px_10px_rgba(12,16,24,0.45)] lg:h-[80px] lg:w-[66px]"
            />
          ) : (
            <div className="flex h-[20px] w-[20px] flex-col items-center justify-center rounded-[6px] border border-[rgba(255,244,214,0.62)] bg-[rgba(18,26,42,0.58)] text-[#f7e5b6] lg:h-[74px] lg:w-[58px] lg:rounded-[10px]">
              <Crown size={12} aria-hidden="true" />
            </div>
          )}
        </div>
      </div>

      {/* 下半部象牙卷轴详情与操作 */}
      <div className="flex flex-1 flex-col gap-0.5 p-1 lg:gap-2 lg:p-3">
        <div className="text-center">
          <h4 className="font-display text-[12px] font-bold leading-tight text-[#232938] lg:text-[16px]">
            {card ? card.name : title}
          </h4>
          <p className="mt-0.5 hidden text-[12px] leading-tight text-[#5d6475] lg:block">
            {variant === 'weekly'
              ? '7 日持续领取补给'
              : variant === 'monthly'
                ? '30 日每日领元宝补给'
                : '专属常驻俸禄预告'}
          </p>
        </div>

        {isPlaceholder ? (
          <div className="scroll-tray flex flex-1 flex-col items-center justify-center gap-0.5 rounded-[8px] px-1.5 py-1.5 text-center lg:gap-1.5 lg:p-3">
            <ShieldCheck size={15} className="text-[#9a6c1c]" aria-hidden="true" />
            <p className="text-[11px] font-semibold text-[#232938] lg:text-[13px]">常驻俸禄 · 即将启封</p>
            <p className="line-clamp-2 text-[11px] leading-tight text-[#5d6475]">每日元宝与专属仙缘尊享</p>
          </div>
        ) : (
          <div className="flex flex-1 flex-col gap-0.5 lg:gap-1.5">
            {card.instantRewards.length > 0 ? (
              <div className="scroll-tray rounded-[7px] px-1 py-0.5 lg:rounded-[10px] lg:p-2">
                <div className="mb-0.5 text-[11px] font-semibold leading-none text-[#9a6c1c] lg:text-[12px]">激活立得</div>
                <RewardIconRow
                  items={card.instantRewards.map((reward, index) =>
                    rewardToDisplayItem(reward, index),
                  )}
                  tone="scroll"
                  size="xs"
                  maxVisible={4}
                />
              </div>
            ) : null}

            <div className="scroll-tray rounded-[7px] px-1 py-0.5 lg:rounded-[10px] lg:p-2">
              <div className="mb-0.5 flex items-center gap-1 text-[11px] font-semibold leading-none text-[#1d7a6e] lg:text-[12px]">
                <CalendarCheck2 size={11} aria-hidden="true" />
                <span>每日可领</span>
              </div>
              <RewardIconRow
                items={card.dailyRewards.map((reward, index) =>
                  rewardToDisplayItem(reward, index),
                )}
                tone="scroll"
                size="xs"
                maxVisible={4}
              />
            </div>

            {card.active && card.expiresAt ? (
              <p className="text-center tabular-nums text-[11px] text-[#5d6475]">
                有效期至 {formatTimeCompact(card.expiresAt)}
              </p>
            ) : null}
          </div>
        )}

        <div className="mt-auto flex flex-col gap-1 pt-0.5 lg:gap-1.5 lg:pt-1">
          {isPlaceholder ? (
            <button
              type="button"
              disabled
              className={`${SCROLL_GHOST_BTN} w-full ${FOCUS_RING}`}
            >
              即将启封
            </button>
          ) : (
            <>
              {card.active ? (
                <button
                  type="button"
                  disabled={busyKey !== null || !card.canClaimToday}
                  onClick={() => onClaim(card.cardType)}
                  className={`${SCROLL_SEAL_BTN} w-full ${FOCUS_RING}`}
                >
                  {claiming ? '领取中…' : card.canClaimToday ? '领取今日俸禄' : '今日已领'}
                </button>
              ) : null}
              <button
                type="button"
                disabled={busyKey !== null || !canAfford}
                onClick={() => onActivate(card.cardType)}
                className={`${card.active ? SCROLL_GHOST_BTN : SCROLL_SEAL_BTN} w-full ${FOCUS_RING}`}
              >
                {activating
                  ? '办理中…'
                  : card.active
                    ? `续费 ${formatNumber(card.price)} ${currencyText}`
                    : !canAfford
                      ? `${currencyText}不足（${formatNumber(card.price)}）`
                      : `${formatNumber(card.price)} ${currencyText} 激活`}
              </button>
            </>
          )}
        </div>
      </div>
    </article>
  );
}

interface VipScrollItem {
  level: number;
  requiredGrowth: number | null;
  changeGoldTimes: number | null;
  godHarvestTimes: number | null;
  staminaBuyTimes: number | null;
  challengeBuyTimes: number | null;
  trainingTimes: number | null;
  patrolTimes: number | null;
  desc: string;
  giftUnlocked: boolean;
  giftClaimed: boolean;
  giftRewards: ReturnType<typeof cdkRewardToDisplayItem>[];
}

export interface MallPrivilegeScrollViewProps {
  overview: MallOverviewResponse;
  vipPrivileges: Wp7VipPrivilegesResponse | null;
  vipMe: VipMeResponse | null;
  vipDailyCatalog: Wp7ShopCatalogResponse | null;
  busyKey: string | null;
  onActivateCard: (cardType: PrivilegeCardType) => void;
  onClaimCard: (cardType: PrivilegeCardType) => void;
  onClaimVipLevel: (level: number) => void;
  onClaimVipDaily: () => void;
  onBuyOffer: (offer: Wp7ShopOfferView) => void;
}

export function MallPrivilegeScrollView({
  overview,
  vipPrivileges,
  vipMe,
  vipDailyCatalog,
  busyKey,
  onActivateCard,
  onClaimCard,
  onClaimVipLevel,
  onClaimVipDaily,
  onBuyOffer,
}: MallPrivilegeScrollViewProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const currentLevel = vipMe?.level ?? vipPrivileges?.level ?? overview.wallet.vipLevel;
  const currentGrowth = vipMe?.growth ?? vipPrivileges?.growth ?? overview.wallet.vipGrowth;
  const nextGrowth = vipMe?.nextLevelGrowth ?? vipPrivileges?.nextLevelGrowth ?? overview.wallet.nextVipGrowth;
  const progressPct =
    vipMe?.progressPct ??
    (nextGrowth && nextGrowth > 0 ? Math.min(100, Math.round((currentGrowth / nextGrowth) * 100)) : 100);

  const [selectedVip, setSelectedVip] = useState<number>(Math.max(1, currentLevel || 1));

  useEffect(() => {
    if (currentLevel > 0) setSelectedVip(currentLevel);
  }, [currentLevel]);

  const weeklyCard = overview.privilegeCards.find((card) => card.cardType === 'weekly');
  const monthlyCard = overview.privilegeCards.find((card) => card.cardType === 'monthly');

  const vipItems = useMemo<VipScrollItem[]>(() => {
    const rowMap = new Map(
      (vipPrivileges?.levels ?? []).map((row) => [row.vipLevel, row]),
    );
    const giftMap = new Map(
      (vipMe?.levelGifts ?? []).map((gift) => [gift.level, gift]),
    );
    const maxLvl = Math.max(
      20,
      ...(vipPrivileges?.levels ?? []).map((row) => row.vipLevel),
      ...(vipMe?.levelGifts ?? []).map((gift) => gift.level),
    );
    const items: VipScrollItem[] = [];
    for (let lvl = 1; lvl <= maxLvl; lvl += 1) {
      const row = rowMap.get(lvl);
      const gift = giftMap.get(lvl);
      items.push({
        level: lvl,
        requiredGrowth: row ? row.requiredGold : null,
        changeGoldTimes: row ? row.changeGoldTimes : null,
        godHarvestTimes: row ? row.godHarvestTimes : null,
        staminaBuyTimes: row ? row.staminaBuyTimes : null,
        challengeBuyTimes: row ? row.challengeBuyTimes : null,
        trainingTimes: row ? row.trainingTimes : null,
        patrolTimes: row ? row.patrolTimes : null,
        desc: (row?.desc ?? '').replace(/金币/g, '元宝'),
        giftUnlocked: gift?.unlocked ?? currentLevel >= lvl,
        giftClaimed: gift?.claimed ?? false,
        giftRewards: (gift?.rewards ?? []).map((item, idx) => cdkRewardToDisplayItem(item, idx)),
      });
    }
    return items;
  }, [currentLevel, vipMe?.levelGifts, vipPrivileges?.levels]);

  const activeItem = vipItems.find((item) => item.level === selectedVip) ?? vipItems[0];
  const vipDailyOffers = useMemo(
    () => (vipDailyCatalog?.offers ?? []).filter(isOfferClean),
    [vipDailyCatalog?.offers],
  );

  const scrollTrack = (delta: number) => {
    trackRef.current?.scrollBy({ left: delta, behavior: 'smooth' });
  };

  const vipSectionRef = useRef<HTMLDivElement>(null);

  return (
    <div className="flex min-w-0 flex-col gap-2.5" data-testid="shop-tab-content-privilege">
      {/* 3 枚竖立实体特权玉牌 */}
      <ScrollSheet
        title="特权玉牌"
        padding="sm"
        className="!p-1.5 sm:!p-2 lg:!p-3"
        headerActions={
          <button
            type="button"
            onClick={() => vipSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
            className={`${SCROLL_GHOST_BTN} !min-h-[32px] px-2 text-[11px] lg:!min-h-[44px] lg:px-2.5 lg:text-[12px] ${FOCUS_RING}`}
          >
            <Crown size={13} className="text-[#9a6c1c]" aria-hidden="true" />
            <span>仙缘等级 VIP {currentLevel}</span>
          </button>
        }
      >
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <PrivilegeCardSlot
            variant="weekly"
            title="青玉周卡"
            subtitle="七日连享每日元宝与补给俸禄，助主公轻骑前行。"
            imageSrc={PRIVILEGE_CARD_IMAGES.weekly}
            busyKey={busyKey}
            onActivate={onActivateCard}
            onClaim={onClaimCard}
            {...(weeklyCard
              ? {
                  card: weeklyCard,
                  walletBalance: overview.wallet[weeklyCard.priceCurrency] ?? 0,
                }
              : {})}
          />
          <PrivilegeCardSlot
            variant="monthly"
            title="鎏金月卡"
            subtitle="三十日厚礼连赠，兼享成长加速与日常补给。"
            imageSrc={PRIVILEGE_CARD_IMAGES.monthly}
            busyKey={busyKey}
            onActivate={onActivateCard}
            onClaim={onClaimCard}
            {...(monthlyCard
              ? {
                  card: monthlyCard,
                  walletBalance: overview.wallet[monthlyCard.priceCurrency] ?? 0,
                }
              : {})}
          />
          <PrivilegeCardSlot
            variant="lifetime"
            title="龙纹终身尊享"
            subtitle="一朝请命，长伴仙途；后续启封专属常驻俸禄。"
            imageSrc={PRIVILEGE_CARD_IMAGES.lifetime}
            busyKey={busyKey}
            onActivate={onActivateCard}
            onClaim={onClaimCard}
          />
        </div>
      </ScrollSheet>

      {/* 仙缘 VIP 成长进度与横向 1-20 等级画卷 */}
      <div ref={vipSectionRef} className="h-0" aria-hidden="true" />
      <ScrollSheet
        title="仙缘等级画卷"
        padding="sm"
        headerActions={
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="向左滑动等级画卷"
              onClick={() => scrollTrack(-320)}
              className={`${SCROLL_GHOST_BTN} h-[44px] w-[44px] px-0 ${FOCUS_RING}`}
            >
              <ChevronLeft size={18} aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="向右滑动等级画卷"
              onClick={() => scrollTrack(320)}
              className={`${SCROLL_GHOST_BTN} h-[44px] w-[44px] px-0 ${FOCUS_RING}`}
            >
              <ChevronRight size={18} aria-hidden="true" />
            </button>
          </div>
        }
      >
        <div className="scroll-tray mb-3 flex flex-wrap items-center justify-between gap-3 rounded-[12px] p-3">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <span className="inline-flex h-[44px] shrink-0 items-center justify-center rounded-[10px] bg-[#c74636] px-3 font-display text-[15px] font-bold tabular-nums text-[#fbf8f0]">
              VIP {currentLevel}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline justify-between gap-2 text-[12px] font-medium text-[#232938]">
                <span className="tabular-nums">
                  仙缘成长 {formatNumber(currentGrowth)}
                  {nextGrowth ? ` / ${formatNumber(nextGrowth)}` : '（已达顶峰）'}
                </span>
                <span className="text-[#1d7a6e]">签到与活动均可积累成长</span>
              </div>
              <div className="mt-1.5 h-[8px] w-full overflow-hidden rounded-full bg-[rgba(168,134,72,0.22)]">
                <div
                  className="h-full rounded-full bg-[linear-gradient(90deg,#c74636,#d9a441)] transition-[width] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          </div>

          {vipMe?.dailyGift ? (
            <button
              type="button"
              disabled={busyKey !== null || vipMe.dailyClaimedToday}
              onClick={onClaimVipDaily}
              className={`${SCROLL_SEAL_BTN} shrink-0 ${FOCUS_RING}`}
            >
              <Gift size={15} aria-hidden="true" />
              {busyKey === 'vip:daily'
                ? '领取中…'
                : vipMe.dailyClaimedToday
                  ? '今日仙缘礼已领'
                  : '领取今日仙缘礼'}
            </button>
          ) : null}
        </div>

        {/* 横向滑动 VIP 1–20 等级画卷（严禁裸表格） */}
        <div
          ref={trackRef}
          role="listbox"
          aria-label="VIP 1 至 20 级特权画卷"
          data-testid="vip-scroll-track"
          className="scroll-thin flex gap-2.5 overflow-x-auto pb-2"
        >
          {vipItems.map((item) => {
            const isSelected = item.level === selectedVip;
            const isCurrent = item.level === currentLevel;
            return (
              <button
                key={item.level}
                type="button"
                role="option"
                aria-selected={isSelected}
                data-testid={`vip-scroll-item-${item.level}`}
                onClick={() => setSelectedVip(item.level)}
                className={`relative flex min-h-[132px] w-[132px] shrink-0 flex-col justify-between rounded-[12px] border p-2.5 text-left transition-[border-color,background-color,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98] motion-reduce:transition-none ${FOCUS_RING} ${
                  isSelected
                    ? 'border-[#c74636] bg-[#fffaf0] shadow-[0_6px_16px_rgba(110,36,24,0.16)]'
                    : isCurrent
                      ? 'border-[#9a6c1c] bg-[#f8f1df]'
                      : 'border-[rgba(168,134,72,0.3)] bg-[#f4ecda] hover:border-[#9a6c1c]'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="font-display text-[15px] font-bold tabular-nums text-[#9a6c1c]">
                    VIP {item.level}
                  </span>
                  {isCurrent ? (
                    <span className="rounded-[4px] bg-[#c74636] px-1.5 py-0.5 text-[12px] font-bold leading-none text-[#fbf8f0]">
                      当前
                    </span>
                  ) : item.giftRewards.length > 0 && item.giftUnlocked && !item.giftClaimed ? (
                    <span className="rounded-[4px] bg-[#1d7a6e] px-1.5 py-0.5 text-[12px] font-bold leading-none text-[#fbf8f0]">
                      可领
                    </span>
                  ) : null}
                </div>

                <div className="mt-2 space-y-1 text-[12px] tabular-nums text-[#232938]">
                  {item.changeGoldTimes !== null ? (
                    <div className="flex justify-between gap-1">
                      <span className="text-[#5d6475]">招财</span>
                      <span className="font-semibold">{item.changeGoldTimes} 次</span>
                    </div>
                  ) : null}
                  {item.godHarvestTimes !== null ? (
                    <div className="flex justify-between gap-1">
                      <span className="text-[#5d6475]">赐宝</span>
                      <span className="font-semibold">{item.godHarvestTimes} 次</span>
                    </div>
                  ) : null}
                  {item.staminaBuyTimes !== null ? (
                    <div className="flex justify-between gap-1">
                      <span className="text-[#5d6475]">体力</span>
                      <span className="font-semibold">{item.staminaBuyTimes} 次</span>
                    </div>
                  ) : null}
                  {item.changeGoldTimes === null ? (
                    <div className="text-[12px] leading-snug text-[#5d6475]">
                      {item.giftRewards.length > 0 ? `尊享礼 ×${item.giftRewards.length}` : '进阶仙缘档'}
                    </div>
                  ) : null}
                </div>
              </button>
            );
          })}
        </div>

        {/* 当前选中档位详情托盘 */}
        {activeItem ? (
          <div className="scroll-tray mt-2.5 flex flex-col gap-3 rounded-[12px] p-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 font-display text-[15px] font-bold text-[#9a6c1c]">
                  <Sparkles size={15} aria-hidden="true" />
                  <span>VIP {activeItem.level} 权益详情</span>
                </span>
                {activeItem.requiredGrowth !== null ? (
                  <span className="tabular-nums text-[12px] text-[#5d6475]">
                    需累计成长 {formatNumber(activeItem.requiredGrowth)}
                  </span>
                ) : null}
              </div>

              <div className="flex flex-wrap gap-2 text-[12px] tabular-nums text-[#232938]">
                {activeItem.changeGoldTimes !== null ? (
                  <span className="rounded-[8px] bg-[#faf6ec] px-2.5 py-1 font-medium">
                    每日招财 {activeItem.changeGoldTimes} 次
                  </span>
                ) : null}
                {activeItem.godHarvestTimes !== null ? (
                  <span className="rounded-[8px] bg-[#faf6ec] px-2.5 py-1 font-medium">
                    天神赐宝 {activeItem.godHarvestTimes} 次
                  </span>
                ) : null}
                {activeItem.staminaBuyTimes !== null ? (
                  <span className="rounded-[8px] bg-[#faf6ec] px-2.5 py-1 font-medium">
                    体力补给 {activeItem.staminaBuyTimes} 次
                  </span>
                ) : null}
                {activeItem.challengeBuyTimes !== null ? (
                  <span className="rounded-[8px] bg-[#faf6ec] px-2.5 py-1 font-medium">
                    演武挑战 {activeItem.challengeBuyTimes} 次
                  </span>
                ) : null}
                {activeItem.trainingTimes !== null ? (
                  <span className="rounded-[8px] bg-[#faf6ec] px-2.5 py-1 font-medium">
                    演武训练 {activeItem.trainingTimes} 次
                  </span>
                ) : null}
                {activeItem.patrolTimes !== null ? (
                  <span className="rounded-[8px] bg-[#faf6ec] px-2.5 py-1 font-medium">
                    游历巡逻 {activeItem.patrolTimes} 次
                  </span>
                ) : null}
              </div>

              {activeItem.desc ? (
                <p className="text-[12px] leading-relaxed text-[#5d6475]">{activeItem.desc}</p>
              ) : null}

              {activeItem.giftRewards.length > 0 ? (
                <div className="pt-1">
                  <div className="mb-1.5 text-[12px] font-semibold text-[#5d6475]">等级达标礼匣</div>
                  <RewardIconRow items={activeItem.giftRewards} tone="scroll" size="sm" />
                </div>
              ) : null}
            </div>

            {activeItem.giftRewards.length > 0 ? (
              <button
                type="button"
                disabled={
                  busyKey !== null || !activeItem.giftUnlocked || activeItem.giftClaimed
                }
                onClick={() => onClaimVipLevel(activeItem.level)}
                className={`${SCROLL_SEAL_BTN} shrink-0 ${FOCUS_RING}`}
              >
                {busyKey === `vip:level:${activeItem.level}`
                  ? '领取中…'
                  : activeItem.giftClaimed
                    ? '已领取'
                    : activeItem.giftUnlocked
                      ? `领取 VIP ${activeItem.level} 礼`
                      : `需达到 VIP ${activeItem.level}`}
              </button>
            ) : null}
          </div>
        ) : null}
      </ScrollSheet>

      {/* 仙缘每日专享货架（保留原有 vip_daily 购买能力） */}
      {vipDailyOffers.length > 0 ? (
        <ScrollSheet title="仙缘每日专享" padding="md">
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
            {vipDailyOffers.map((offer) => {
              const firstCost = offer.costOptions[0];
              const priceLabel = firstCost ? formatCostOption(firstCost) : '查看详情';
              const quotaLabel = buildOfferQuotaLabel(offer);
              const imageSrc = resolveOfferImage(offer);
              return (
                <TreasureCard
                  key={offer.offerId}
                  testId={`shop-offer-${offer.offerId}`}
                  name={offer.name}
                  subtitle={offer.description || offer.rewards.map((r) => `${r.label} ×${formatNumber(r.amount)}`).join(' · ')}
                  quality={wp7QualityToItemQuality(offer.quality)}
                  priceLabel={priceLabel}
                  actionLabel={busyKey === `buy:${offer.offerId}` ? '请购中…' : offer.available ? priceLabel : (offer.unavailableReason ?? '暂不可购')}
                  disabled={busyKey !== null || !offer.available}
                  onAction={() => onBuyOffer(offer)}
                  {...(imageSrc ? { imageSrc } : {})}
                  {...(quotaLabel ? { quotaLabel } : {})}
                />
              );
            })}
          </div>
        </ScrollSheet>
      ) : null}
    </div>
  );
}
