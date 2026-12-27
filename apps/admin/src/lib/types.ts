import type {
  AnnouncementSeverity,
  AnnouncementView,
  CrownApplicationStatus,
  EggPoolConfig,
  EventWindowView,
  ItemCategory,
  MallCurrencyType,
  MallGoodPriceCurrency,
  MallGoodsCategory,
  MallGoodsConfigList,
  MallLimitCycle,
  OpsConfigKey,
  OpsFeatureFlags,
  PaymentProductKind,
  PrivilegeCardType,
  PrivilegeCardsConfig,
  Quality,
  RechargeTiersConfig,
  Reward,
  RewardType,
} from '@js/shared';

export type EnvLabel = 'DEV' | 'STAGING' | 'PROD';

export type NavPageId =
  | 'overview'
  | 'players'
  | 'vip'
  | 'cdk'
  | 'ops-config'
  | 'events'
  | 'mail-announce'
  | 'audit';

export interface AdminItemCatalogEntry {
  id: string;
  name: string;
  category: ItemCategory | string;
  quality: Quality | string;
  description: string;
}

export interface VipBenefitConfig {
  id: string;
  title: string;
  desc: string;
  requiredLevel: number;
  previewOnly: boolean;
}

export interface VipConfigData {
  thresholds: number[];
  benefits: VipBenefitConfig[];
  updatedAt: number;
}

export interface VipPreviewResult {
  totalPlayers: number;
  upgradeCount: number;
  downgradeCount: number;
  unchangedCount: number;
}

export interface RecentPlayerEntry {
  playerId: string;
  userId: string;
  username: string;
  isGuest: boolean;
  name: string;
  level: number;
  vipLevel: number;
  vipGrowth: number;
  copper: number;
  gold: number;
  spirit: number;
  stamina: number;
  updatedAt: number;
}

export interface RecentCdkEntry {
  id: string;
  codeMasked: string;
  batchId: string;
  rewards: Reward[];
  enabled: boolean;
  startsAt: number | null;
  expiresAt: number | null;
  maxRedemptions: number;
  redeemedCount: number;
  createdAt: number;
}

export interface AdminBootstrapResponse {
  vipConfig: VipConfigData;
  rewardTypeLabels: Record<RewardType, string>;
  items: AdminItemCatalogEntry[];
  players: RecentPlayerEntry[];
  recentCdks: RecentCdkEntry[];
  isProduction: boolean;
}

export interface AdminAuditSummary {
  id: string;
  actorType?: string;
  actorName: string;
  actorIp?: string;
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  summary: string;
  createdAt: number;
}

export interface AdminAuditLogRow {
  id: string;
  actorType: string;
  actorId: string;
  actorName: string;
  actorIp: string;
  action: string;
  targetType: string | null;
  targetId: string | null;
  summary: string;
  payloadJson: string;
  createdAt: number;
}

export interface AdminOverviewResponse {
  env: EnvLabel;
  isProduction: boolean;
  serverNow: number;
  onlinePlayerCount: number;
  wsConnectionCount: number;
  totalPlayers: number;
  totalUsers: number;
  activeAnnouncementCount: number;
  enabledEventOverrideCount: number;
  pendingCrownCount: number;
  paymentChannelsEnabled: boolean;
  recentAudits: AdminAuditSummary[];
}

export interface AdminPlayerListItem {
  playerId: string;
  userId: string;
  username: string;
  isGuest: boolean;
  name: string;
  level: number;
  vipLevel: number;
  vipGrowth: number;
  copper: number;
  gold: number;
  spirit: number;
  friendship: number;
  lastLoginAt: number | null;
  updatedAt: number;
  online: boolean;
  banned: boolean;
  permanentBan: boolean;
  bannedUntil: number | null;
  banReason: string | null;
}

export interface AdminPlayerListResponse {
  total: number;
  page: number;
  limit: number;
  items: AdminPlayerListItem[];
}

export interface PlayerRechargeRow {
  id: string;
  playerId: string;
  orderId: string | null;
  amountCents: number;
  currency: string;
  source: string;
  productKind: string;
  productRefId: string;
  idempotencyKey: string;
  createdAt: number;
}

export interface PlayerConsumeRow {
  id: string;
  playerId: string;
  amount: number;
  spendKind: string;
  productKind: string;
  productRefId: string;
  idempotencyKey: string;
  createdAt: number;
}

export interface PlayerPrivilegeCardView {
  id: string;
  playerId: string;
  cardType: PrivilegeCardType | string;
  expiresAt: number;
  lastClaimDate: string | null;
  source: string;
  createdAt: number;
  updatedAt: number;
  active: boolean;
}

export interface PlayerCdkRedemptionMini {
  id: string;
  codeId: string;
  redeemedAt: number;
  batchId: string;
  codeMasked: string;
}

export interface AdminPlayerDetailResponse {
  player: AdminPlayerListItem & {
    exp: number;
    stamina: number;
  };
  recharges: PlayerRechargeRow[];
  consumes: PlayerConsumeRow[];
  privilegeCards: PlayerPrivilegeCardView[];
  cdkRedemptions: PlayerCdkRedemptionMini[];
  recentAudits: AdminAuditSummary[];
}

export interface CrownApplicationItem {
  id: string;
  playerId: string;
  playerName: string;
  requestedTitle: string;
  note: string;
  status: CrownApplicationStatus | string;
  reviewNote: string | null;
  reviewedBy: string | null;
  reviewedAt: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface CdkBatchSummary {
  batchId: string;
  codeCount: number;
  enabledCount: number;
  totalQuota: number;
  redeemedCount: number;
  startsAt: number | null;
  expiresAt: number | null;
  rewards: Reward[];
  latestCreatedAt: number;
}

export interface CdkGeneratedItem {
  id: string;
  code: string;
  codeMasked: string;
}

export interface CdkRedemptionRow {
  id: string;
  codeId: string;
  batchId: string;
  codeMasked: string;
  playerId: string;
  playerName: string;
  redeemedAt: number;
  rewardSnapshotJson: string;
}

export interface PaginatedResponse<T> {
  total: number;
  page: number;
  limit: number;
  items: T[];
}

export interface OpsConfigRecord<T> {
  configKey: OpsConfigKey;
  config: T;
  version: number;
  updatedBy: string;
  updatedAt: number;
  isDefault: boolean;
}

export interface OpsConfigMap {
  mall_goods: MallGoodsConfigList;
  recharge_tiers: RechargeTiersConfig;
  privilege_cards: PrivilegeCardsConfig;
  egg_pool: EggPoolConfig;
  ops_feature_flags: OpsFeatureFlags;
}

export interface EventWindowsListResponse {
  paymentChannelsEnabled: boolean;
  paymentDisabledReason: string;
  windows: EventWindowView[];
}

export interface MockRechargeResult {
  entry: {
    id: string;
    playerId: string;
    amountCents: number;
    currency: string;
    productKind: string;
    productRefId: string;
    createdAt: number;
  };
  totalRechargedCents: number;
  idempotent: boolean;
}

export type {
  AnnouncementSeverity,
  AnnouncementView,
  EventWindowView,
  MallCurrencyType,
  MallGoodPriceCurrency,
  MallGoodsCategory,
  MallLimitCycle,
  OpsConfigKey,
  PaymentProductKind,
  PrivilegeCardType,
  Reward,
  RewardType,
};

export interface DiffChangeRow {
  label: string;
  before: string;
  after: string;
  danger?: boolean;
}

export interface ToastMessage {
  id: number;
  tone: 'success' | 'error' | 'warning' | 'info';
  title: string;
  detail?: string;
}

export const MALL_CATEGORY_LABELS: Record<MallGoodsCategory, string> = {
  daily_boost: '日常补给',
  growth: '成长礼包',
  limited: '限时限购',
  privilege: '特权礼包',
};

export const MALL_CURRENCY_LABELS: Record<MallCurrencyType, string> = {
  gold: '元宝',
  copper: '铜钱',
  spirit: '灵气',
  friendship: '友情点',
};

export const MALL_GOOD_PRICE_CURRENCY_LABELS: Record<MallGoodPriceCurrency, string> = {
  ...MALL_CURRENCY_LABELS,
  rmb: '人民币（¥，单位：分）',
};

export const MALL_LIMIT_LABELS: Record<MallLimitCycle, string> = {
  daily: '每日',
  weekly: '每周',
  lifetime: '永久',
  none: '不限购',
};

export const PRIVILEGE_CARD_LABELS: Record<PrivilegeCardType, string> = {
  weekly: '周卡',
  monthly: '月卡',
};

export const ANNOUNCEMENT_SEVERITY_LABELS: Record<AnnouncementSeverity, string> = {
  info: '常规通知',
  warning: '重要提示',
  maintenance: '维护公告',
};

export const EGG_RARITY_LABELS: Record<'common' | 'rare' | 'epic' | 'legend', string> = {
  common: '普通',
  rare: '稀有',
  epic: '史诗',
  legend: '传说',
};

export const PRODUCT_KIND_LABELS: Record<PaymentProductKind, string> = {
  direct_recharge: '直充元宝',
  first_recharge: '首充',
  growth_fund: '成长基金',
  gift_bag: '礼包',
  groupon: '团购',
  recharge_activity: '累充活动',
  christmas_recharge: '节日充值',
  mall_good: '商城礼包',
};
