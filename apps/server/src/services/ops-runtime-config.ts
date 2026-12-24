/**
 * Phase 10 WP25/WP30 · 通用运营热配置读写服务（ops_runtime_configs）。
 *
 * 覆盖 5 个配置域（严格 SSOT Zod 校验 + 乐观锁防并发覆盖）：
 * - mall_goods       玩家商城礼包目录
 * - recharge_tiers   充值档位与首充双倍
 * - privilege_cards  周卡 / 月卡特权
 * - egg_pool         砸金蛋奖池与保底
 * - ops_feature_flags 全局功能开关与维护提示
 */
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import {
  EggPoolConfigSchema,
  MallGoodsConfigListSchema,
  OpsFeatureFlagsSchema,
  PrivilegeCardsConfigSchema,
  RechargeTiersConfigSchema,
  type EggPoolConfig,
  type MallGoodsConfigList,
  type OpsConfigKey,
  type OpsFeatureFlags,
  type PrivilegeCardsConfig,
  type RechargeTiersConfig,
  type Reward,
} from '@js/shared';
import type { AppContext } from '../context.js';
import type { DbExecutor } from '../db/client.js';
import { opsRuntimeConfigs } from '../db/schema.js';
import { appError } from '../lib/errors.js';

export const DEFAULT_MALL_GOODS_CONFIG: MallGoodsConfigList = {
  goods: [
    {
      id: 'daily_stamina_pack',
      name: '每日行军补给',
      description: '补充体力与铜钱，助力日常征战',
      category: 'daily_boost',
      priceCurrency: 'gold',
      price: 30,
      originalPrice: 60,
      rewards: [
        { type: 'STAMINA', amount: 60 },
        { type: 'COPPER', amount: 5000 },
      ],
      limitCycle: 'daily',
      limitCount: 2,
      minLevel: 1,
      sortOrder: 10,
      badge: '每日推荐',
      enabled: true,
    },
    {
      id: 'daily_spirit_pack',
      name: '每日聚灵匣',
      description: '快速获取灵气与仙缘成长值',
      category: 'daily_boost',
      priceCurrency: 'gold',
      price: 80,
      originalPrice: 120,
      rewards: [
        { type: 'SPIRIT', amount: 1200 },
        { type: 'VIP_GROWTH', amount: 40 },
      ],
      limitCycle: 'daily',
      limitCount: 1,
      minLevel: 1,
      sortOrder: 20,
      badge: '超值',
      enabled: true,
    },
    {
      id: 'growth_copper_chest',
      name: '将星成长锦囊',
      description: '大额铜钱与主公经验助推升级',
      category: 'growth',
      priceCurrency: 'gold',
      price: 180,
      originalPrice: 300,
      rewards: [
        { type: 'COPPER', amount: 30000 },
        { type: 'PLAYER_EXP', amount: 2500 },
        { type: 'VIP_GROWTH', amount: 90 },
      ],
      limitCycle: 'weekly',
      limitCount: 3,
      minLevel: 1,
      sortOrder: 30,
      badge: '周限',
      enabled: true,
    },
    {
      id: 'limited_seal_bundle',
      name: '鎏金尊享礼包',
      description: '高阶灵气与友情点稀有组合',
      category: 'limited',
      priceCurrency: 'gold',
      price: 520,
      originalPrice: 880,
      rewards: [
        { type: 'SPIRIT', amount: 8000 },
        { type: 'COPPER', amount: 100000 },
        { type: 'FRIENDSHIP', amount: 600 },
        { type: 'VIP_GROWTH', amount: 260 },
      ],
      limitCycle: 'lifetime',
      limitCount: 1,
      minLevel: 1,
      sortOrder: 40,
      badge: '限购1次',
      enabled: true,
    },
    {
      id: 'copper_friendship_pack',
      name: '铜钱友情礼袋',
      description: '使用铜钱兑换友情点，零门槛日常福利',
      category: 'daily_boost',
      priceCurrency: 'copper',
      price: 2000,
      rewards: [{ type: 'FRIENDSHIP', amount: 100 }],
      limitCycle: 'daily',
      limitCount: 3,
      minLevel: 1,
      sortOrder: 50,
      enabled: true,
    },
  ],
};

export const DEFAULT_RECHARGE_TIERS_CONFIG: RechargeTiersConfig = {
  tiers: [
    { id: 'tier_6', label: '小试锋芒', rmbYuan: 6, baseGold: 60, bonusGold: 0, vipGrowth: 60, firstDoubleEnabled: true, sortOrder: 10, enabled: true },
    { id: 'tier_30', label: '聚财入门', rmbYuan: 30, baseGold: 300, bonusGold: 30, vipGrowth: 300, firstDoubleEnabled: true, badge: '推荐', sortOrder: 20, enabled: true },
    { id: 'tier_68', label: '灵玉礼遇', rmbYuan: 68, baseGold: 680, bonusGold: 100, vipGrowth: 680, firstDoubleEnabled: true, sortOrder: 30, enabled: true },
    { id: 'tier_128', label: '金戈铁马', rmbYuan: 128, baseGold: 1280, bonusGold: 260, vipGrowth: 1280, firstDoubleEnabled: true, sortOrder: 40, enabled: true },
    { id: 'tier_328', label: '霸业宏图', rmbYuan: 328, baseGold: 3280, bonusGold: 820, vipGrowth: 3280, firstDoubleEnabled: true, badge: '热选', sortOrder: 50, enabled: true },
    { id: 'tier_648', label: '封神至尊', rmbYuan: 648, baseGold: 6480, bonusGold: 1944, vipGrowth: 6480, firstDoubleEnabled: true, badge: '超值', sortOrder: 60, enabled: true },
  ],
};

export const DEFAULT_PRIVILEGE_CARDS_CONFIG: PrivilegeCardsConfig = {
  cards: [
    {
      cardType: 'weekly',
      name: '金麟周卡',
      description: '激活立得体力、灵气与仙缘成长，连续 7 日每日领取丰厚补给',
      durationDays: 7,
      priceCurrency: 'gold',
      price: 180,
      instantRewards: [
        { type: 'STAMINA', amount: 60 },
        { type: 'SPIRIT', amount: 600 },
        { type: 'VIP_GROWTH', amount: 100 },
      ],
      dailyRewards: [
        { type: 'STAMINA', amount: 40 },
        { type: 'SPIRIT', amount: 400 },
        { type: 'COPPER', amount: 6000 },
      ],
      enabled: true,
    },
    {
      cardType: 'monthly',
      name: '天玺月卡',
      description: '激活立得高额补给与仙缘成长，连续 30 日每日领金币与尊享补给',
      durationDays: 30,
      priceCurrency: 'gold',
      price: 680,
      instantRewards: [
        { type: 'STAMINA', amount: 120 },
        { type: 'SPIRIT', amount: 1500 },
        { type: 'VIP_GROWTH', amount: 300 },
      ],
      dailyRewards: [
        { type: 'GOLD', amount: 40 },
        { type: 'STAMINA', amount: 60 },
        { type: 'SPIRIT', amount: 800 },
        { type: 'COPPER', amount: 12000 },
      ],
      enabled: true,
    },
  ],
};

export const DEFAULT_EGG_POOL_CONFIG: EggPoolConfig = {
  singleCostGold: 50,
  tenCostGold: 450,
  pityLimit: 20,
  broadcastGrandPrize: true,
  items: [
    { id: 'egg_copper_s', label: '铜钱小袋', weight: 40, isGrandPrize: false, rarity: 'common', rewards: [{ type: 'COPPER', amount: 3000 }] },
    { id: 'egg_spirit_s', label: '聚灵微光', weight: 30, isGrandPrize: false, rarity: 'common', rewards: [{ type: 'SPIRIT', amount: 400 }] },
    { id: 'egg_stamina', label: '行军仙露', weight: 18, isGrandPrize: false, rarity: 'rare', rewards: [{ type: 'STAMINA', amount: 60 }] },
    { id: 'egg_gold_m', label: '碎金灵盒', weight: 8, isGrandPrize: false, rarity: 'epic', rewards: [{ type: 'GOLD', amount: 120 }] },
    { id: 'egg_grand_pack', label: '天降金玺大奖', weight: 4, isGrandPrize: true, rarity: 'legend', rewards: [{ type: 'GOLD', amount: 600 }, { type: 'SPIRIT', amount: 3000 }, { type: 'VIP_GROWTH', amount: 200 }] },
  ],
};

export const DEFAULT_OPS_FEATURE_FLAGS: OpsFeatureFlags = {
  playerMallEnabled: true,
  eggEventEnabled: true,
  fissionPromoEnabled: false,
  crownApplyEnabled: true,
  maintenanceNotice: '',
  maintenanceWindowHint: '23:55–00:10',
};

const CONFIG_SCHEMAS: Record<OpsConfigKey, z.ZodTypeAny> = {
  mall_goods: MallGoodsConfigListSchema,
  recharge_tiers: RechargeTiersConfigSchema,
  privilege_cards: PrivilegeCardsConfigSchema,
  egg_pool: EggPoolConfigSchema,
  ops_feature_flags: OpsFeatureFlagsSchema,
};

const CONFIG_DEFAULTS: Record<OpsConfigKey, unknown> = {
  mall_goods: DEFAULT_MALL_GOODS_CONFIG,
  recharge_tiers: DEFAULT_RECHARGE_TIERS_CONFIG,
  privilege_cards: DEFAULT_PRIVILEGE_CARDS_CONFIG,
  egg_pool: DEFAULT_EGG_POOL_CONFIG,
  ops_feature_flags: DEFAULT_OPS_FEATURE_FLAGS,
};

export interface OpsConfigRecord<T> {
  configKey: OpsConfigKey;
  config: T;
  version: number;
  updatedBy: string;
  updatedAt: number;
  isDefault: boolean;
}

export async function readOpsConfig<T>(
  exec: DbExecutor,
  key: OpsConfigKey,
): Promise<OpsConfigRecord<T>> {
  const rows = await exec
    .select()
    .from(opsRuntimeConfigs)
    .where(eq(opsRuntimeConfigs.configKey, key))
    .limit(1);
  const row = rows[0];
  if (!row) {
    return {
      configKey: key,
      config: structuredClone(CONFIG_DEFAULTS[key]) as T,
      version: 0,
      updatedBy: 'system_default',
      updatedAt: 0,
      isDefault: true,
    };
  }
  const schema = CONFIG_SCHEMAS[key];
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(row.configJson) as unknown;
  } catch {
    return {
      configKey: key,
      config: structuredClone(CONFIG_DEFAULTS[key]) as T,
      version: row.version,
      updatedBy: row.updatedBy,
      updatedAt: row.updatedAt,
      isDefault: true,
    };
  }
  const result = schema.safeParse(parsedJson);
  if (!result.success) {
    return {
      configKey: key,
      config: structuredClone(CONFIG_DEFAULTS[key]) as T,
      version: row.version,
      updatedBy: row.updatedBy,
      updatedAt: row.updatedAt,
      isDefault: true,
    };
  }
  return {
    configKey: key,
    config: result.data as T,
    version: row.version,
    updatedBy: row.updatedBy,
    updatedAt: row.updatedAt,
    isDefault: false,
  };
}

function validateRewardListItemIds(
  ctx: AppContext,
  rewards: readonly Reward[],
  pathPrefix: string,
  invalidRefs: Array<{ path: string; itemId: string }>,
): void {
  for (let i = 0; i < rewards.length; i += 1) {
    const reward = rewards[i]!;
    if (reward.type === 'ITEM' && (!reward.itemId || !ctx.tables.itemsById.has(reward.itemId))) {
      invalidRefs.push({ path: `${pathPrefix}.${i}.itemId`, itemId: reward.itemId ?? '' });
    }
  }
}

function validateOpsConfigItemReferences(
  ctx: AppContext,
  key: OpsConfigKey,
  data: unknown,
): void {
  const invalidRefs: Array<{ path: string; itemId: string }> = [];
  if (key === 'mall_goods') {
    const cfg = data as MallGoodsConfigList;
    cfg.goods.forEach((good, idx) => {
      validateRewardListItemIds(ctx, good.rewards, `goods.${idx}.rewards`, invalidRefs);
    });
  } else if (key === 'privilege_cards') {
    const cfg = data as PrivilegeCardsConfig;
    cfg.cards.forEach((card, idx) => {
      validateRewardListItemIds(ctx, card.instantRewards, `cards.${idx}.instantRewards`, invalidRefs);
      validateRewardListItemIds(ctx, card.dailyRewards, `cards.${idx}.dailyRewards`, invalidRefs);
    });
  } else if (key === 'egg_pool') {
    const cfg = data as EggPoolConfig;
    cfg.items.forEach((item, idx) => {
      validateRewardListItemIds(ctx, item.rewards, `items.${idx}.rewards`, invalidRefs);
    });
  }
  if (invalidRefs.length > 0) {
    throw appError('VALIDATION_ERROR', `配置 ${key} 包含不存在的物品 ID`, {
      invalidItemIds: invalidRefs,
    });
  }
}

export async function writeOpsConfig(
  ctx: AppContext,
  key: OpsConfigKey,
  rawConfig: unknown,
  updatedBy: string,
  expectedVersion?: number,
): Promise<{ previous: OpsConfigRecord<unknown>; saved: OpsConfigRecord<unknown> }> {
  const schema = CONFIG_SCHEMAS[key];
  const validated = schema.safeParse(rawConfig);
  if (!validated.success) {
    throw appError('VALIDATION_ERROR', `配置 ${key} 校验失败`, {
      issues: validated.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
  }
  validateOpsConfigItemReferences(ctx, key, validated.data);
  const now = ctx.now();
  return ctx.db.withTransaction(async (tx) => {
    const previous = await readOpsConfig<unknown>(tx, key);
    if (expectedVersion !== undefined && previous.version !== expectedVersion) {
      throw appError('CONFLICT', `配置 ${key} 已被其他人修改（当前版本 ${previous.version}，提交期望 ${expectedVersion}），请刷新后重试`, {
        currentVersion: previous.version,
        expectedVersion,
      });
    }
    const nextVersion = previous.version + 1;
    const configJson = JSON.stringify(validated.data);
    if (previous.version === 0) {
      await tx.insert(opsRuntimeConfigs).values({
        configKey: key,
        configJson,
        version: nextVersion,
        updatedBy,
        updatedAt: now,
      });
    } else {
      const updated = await tx
        .update(opsRuntimeConfigs)
        .set({ configJson, version: nextVersion, updatedBy, updatedAt: now })
        .where(
          and(
            eq(opsRuntimeConfigs.configKey, key),
            eq(opsRuntimeConfigs.version, previous.version),
          ),
        )
        .returning({ version: opsRuntimeConfigs.version });
      if (updated.length === 0) {
        throw appError('CONFLICT', `配置 ${key} 发生并发修改，请刷新后重试`, {
          expectedVersion: previous.version,
        });
      }
    }
    return {
      previous,
      saved: {
        configKey: key,
        config: validated.data,
        version: nextVersion,
        updatedBy,
        updatedAt: now,
        isDefault: false,
      },
    };
  });
}

export async function getMallGoodsConfig(exec: DbExecutor): Promise<MallGoodsConfigList> {
  return (await readOpsConfig<MallGoodsConfigList>(exec, 'mall_goods')).config;
}
export async function getRechargeTiersConfig(exec: DbExecutor): Promise<RechargeTiersConfig> {
  return (await readOpsConfig<RechargeTiersConfig>(exec, 'recharge_tiers')).config;
}
export async function getPrivilegeCardsConfig(exec: DbExecutor): Promise<PrivilegeCardsConfig> {
  return (await readOpsConfig<PrivilegeCardsConfig>(exec, 'privilege_cards')).config;
}
export async function getEggPoolConfig(exec: DbExecutor): Promise<EggPoolConfig> {
  return (await readOpsConfig<EggPoolConfig>(exec, 'egg_pool')).config;
}
export async function getOpsFeatureFlags(exec: DbExecutor): Promise<OpsFeatureFlags> {
  return (await readOpsConfig<OpsFeatureFlags>(exec, 'ops_feature_flags')).config;
}
