/**
 * WP10 实例类奖励「宝珠类型 → 实体实例」统一约定（Ch.03）。
 *
 * 原版 `treasure_types` 里 3/36/42/43/54/60/84 这几类并不是可堆叠的货币，而是
 * 「发放一件装备 / 护符 / 法宝 / 宝石 / 符石实例」。为了在既有 `Reward` 管道（战斗结算、
 * 邮件、任务、商城、活动、离线 Backup）里零改动流转，这里用 CURRENCY 形态承载：
 *
 *   { type: 'CURRENCY', currencyId: 'instance:<kind>', currencyLabel: '装备', amount: N }
 *
 * 表示「发放 N 件 <kind> 实例」；服务端 `applyRewards` 负责真正落库为 wp10 实例行，
 * 任何只把它当普通货币写入 wp7 钱包的实现都视为静默吞奖。
 */

export const WP10_INSTANCE_REWARD_KINDS = ['equipment', 'amulet', 'artifact', 'gem', 'rune'] as const;
export type Wp10InstanceRewardKind = (typeof WP10_INSTANCE_REWARD_KINDS)[number];

/** 实例类奖励 currencyId 的统一前缀。 */
export const WP10_INSTANCE_CURRENCY_PREFIX = 'instance:';

export const WP10_INSTANCE_REWARD_LABELS: Readonly<Record<Wp10InstanceRewardKind, string>> = Object.freeze({
  equipment: '装备',
  amulet: '护符',
  artifact: '法宝',
  gem: '宝石',
  rune: '符石',
});

export function isWp10InstanceRewardKind(value: string): value is Wp10InstanceRewardKind {
  return (WP10_INSTANCE_REWARD_KINDS as readonly string[]).includes(value);
}

/** 生成实例类奖励的 currencyId，如 `instance:equipment`。 */
export function wp10InstanceRewardCurrencyId(kind: Wp10InstanceRewardKind): string {
  return `${WP10_INSTANCE_CURRENCY_PREFIX}${kind}`;
}

/**
 * 解析实例类奖励 currencyId；普通货币返回 null。
 * @example parseWp10InstanceCurrencyId('instance:gem') // 'gem'
 */
export function parseWp10InstanceCurrencyId(currencyId: string | undefined | null): Wp10InstanceRewardKind | null {
  if (!currencyId || !currencyId.startsWith(WP10_INSTANCE_CURRENCY_PREFIX)) return null;
  const kind = currencyId.slice(WP10_INSTANCE_CURRENCY_PREFIX.length);
  return isWp10InstanceRewardKind(kind) ? kind : null;
}

/** 构造一条实例类奖励（CURRENCY 承载）。amount 为发放实例数量（正整数）。 */
export function wp10InstanceReward(kind: Wp10InstanceRewardKind, amount: number): {
  type: 'CURRENCY';
  currencyId: string;
  currencyLabel: string;
  amount: number;
} {
  return {
    type: 'CURRENCY',
    currencyId: wp10InstanceRewardCurrencyId(kind),
    currencyLabel: WP10_INSTANCE_REWARD_LABELS[kind],
    amount,
  };
}
