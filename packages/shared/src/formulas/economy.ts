/**
 * 经济与离线收益公式（纯函数，无 I/O）。
 *
 * 所有可调参数集中在共享内核，服务端与客户端使用同一套确定性算法。
 */
import type { BuildingTableRow, Reward, StageEnemy } from '../schemas/tables.schema.js';
import type { CityEventType, ResourceKey } from '../types/enums.js';

export const MAX_OFFLINE_HOURS = 12;
export const MS_PER_HOUR = 3_600_000;
export const STAMINA_RECOVERY_INTERVAL_MS = 5 * 60 * 1000;
export const DEFAULT_MAX_STAMINA = 120;
export const DEPLOY_SLOTS_HARD_CAP = 9;

export const INITIAL_PLAYER_RESOURCES: Readonly<Record<ResourceKey, number>> = Object.freeze({
  copper: 1500,
  gold: 100,
  spirit: 100,
  stamina: 100,
  friendship: 0,
});

/** 新玩家默认三人阵位：主角 0（rank=0,lane=0），引导武将 1（0,1）与 3（1,0） */
export const STARTER_FORMATION_SLOTS = [0, 1, 3] as const;

export const CITY_EVENT_TTL_MS = 12 * MS_PER_HOUR;
export const CITY_EVENT_TARGET_ACTIVE = 3;

export interface OfflineProductionBuilding {
  productionPerHour: Readonly<Record<string, number>>;
  lastCollectedAt: number;
  /** 产出倍率，1 = 100%；科技/星灵加成可传入 >1 的值 */
  multiplier?: number;
}

export interface OfflineProductionResult {
  elapsedMs: number;
  effectiveMs: number;
  resources: Record<string, number>;
}

/** 离线产出：最多累计 12 小时，按每个资源键独立向下取整。 */
export function calcOfflineProduction(building: OfflineProductionBuilding, nowMs: number): OfflineProductionResult {
  if (!Number.isFinite(nowMs) || !Number.isFinite(building.lastCollectedAt)) {
    throw new RangeError('calcOfflineProduction requires finite timestamps');
  }
  const multiplier = building.multiplier ?? 1;
  if (!Number.isFinite(multiplier) || multiplier < 0) {
    throw new RangeError(`Invalid production multiplier: ${multiplier}`);
  }
  const elapsedMs = Math.max(0, nowMs - building.lastCollectedAt);
  const effectiveMs = Math.min(elapsedMs, MAX_OFFLINE_HOURS * MS_PER_HOUR);
  const resources: Record<string, number> = {};
  for (const [key, rate] of Object.entries(building.productionPerHour)) {
    if (!Number.isFinite(rate) || rate <= 0) continue;
    resources[key] = Math.max(0, Math.floor((rate * effectiveMs * multiplier) / MS_PER_HOUR));
  }
  return { elapsedMs, effectiveMs, resources };
}

export interface StaminaRecoveryResult {
  stamina: number;
  /** 下次结算起点：保留未满一个恢复周期的余数时间 */
  lastAtMs: number;
  recovered: number;
  nextRecoveryAt: number | null;
}

/**
 * 体力恢复：每 STAMINA_RECOVERY_INTERVAL_MS 恢复 1 点。
 * 未满时保留余数时间戳；达到上限时把锚点推进到 nowMs（不囤积溢出体力）。
 */
export function calcStaminaRecovery(
  stamina: number,
  maxStamina: number,
  lastAtMs: number,
  nowMs: number,
  intervalMs: number = STAMINA_RECOVERY_INTERVAL_MS,
): StaminaRecoveryResult {
  if (!Number.isFinite(lastAtMs) || !Number.isFinite(nowMs) || !Number.isFinite(stamina) || !Number.isFinite(maxStamina)) {
    throw new RangeError('calcStaminaRecovery requires finite numbers');
  }
  if (maxStamina < 0 || intervalMs <= 0) {
    throw new RangeError('Invalid stamina recovery parameters');
  }
  const current = Math.max(0, Math.min(maxStamina, Math.floor(stamina)));
  const max = Math.floor(maxStamina);
  if (current >= max) {
    return { stamina: max, lastAtMs: nowMs, recovered: 0, nextRecoveryAt: null };
  }
  const elapsed = Math.max(0, nowMs - lastAtMs);
  const ticks = Math.floor(elapsed / intervalMs);
  if (ticks <= 0) {
    return {
      stamina: current,
      lastAtMs,
      recovered: 0,
      nextRecoveryAt: lastAtMs + intervalMs,
    };
  }
  const nextStamina = Math.min(max, current + ticks);
  const reachedCap = nextStamina >= max;
  const nextLastAt = reachedCap ? nowMs : lastAtMs + ticks * intervalMs;
  return {
    stamina: nextStamina,
    lastAtMs: nextLastAt,
    recovered: nextStamina - current,
    nextRecoveryAt: reachedCap ? null : nextLastAt + intervalMs,
  };
}

export interface BuildingUpgradeCost {
  level: number;
  copperCost: number;
  timeSec: number;
}

/** 读取升到 nextLevel 的铜钱与时间；等级非法时抛出 RangeError。 */
export function calcBuildingUpgradeCost(building: BuildingTableRow, nextLevel: number): BuildingUpgradeCost {
  if (!Number.isInteger(nextLevel) || nextLevel < 1 || nextLevel > building.maxLevel) {
    throw new RangeError(`Invalid building level ${nextLevel} for ${building.id}`);
  }
  const level = building.levels[nextLevel - 1];
  if (!level) {
    throw new RangeError(`Missing level ${nextLevel} in building ${building.id}`);
  }
  return { level: nextLevel, copperCost: level.upgradeCostCopper, timeSec: level.upgradeTimeSec };
}

/**
 * 建筑升级加速元宝费用（原版 Building.goldConsume(ts) 非 automatic 建筑分支）。
 * ref: js-origin source/Assembly-CSharp-firstpass/Database/Building.cs:122-141
 *   public int goldConsume(int ts) { ... else { result = (int)Math.Ceiling((float)ts / 1800f); } }
 * 即每 30 分钟（1800 秒）向上取整 1 元宝；timeSec=0 不耗时也不扣元宝。
 */
export function calcBuildingAccelerateGoldCost(timeSec: number): number {
  if (!Number.isFinite(timeSec) || timeSec < 0) {
    throw new RangeError(`Invalid building accelerate timeSec ${timeSec}`);
  }
  if (timeSec === 0) return 0;
  return Math.ceil(timeSec / 1800);
}

const copper = (amount: number): Reward => ({ type: 'COPPER', amount });
const gold = (amount: number): Reward => ({ type: 'GOLD', amount });
const spirit = (amount: number): Reward => ({ type: 'SPIRIT', amount });
const vipGrowth = (amount: number): Reward => ({ type: 'VIP_GROWTH', amount });
const item = (itemId: string, amount: number): Reward => ({ type: 'ITEM', itemId, amount });

/** 每日签到固定附赠的仙缘（VIP）成长值（前后端统一引用，禁止 UI 硬编码）。 */
export const CHECKIN_VIP_GROWTH_PER_DAY = 10;

/** 七日签到奖励循环（streak 从 1 开始，7 天一轮；每日固定附赠 CHECKIN_VIP_GROWTH_PER_DAY 仙缘成长值，整轮 70）。 */
export const CHECKIN_REWARD_CYCLE: readonly (readonly Reward[])[] = Object.freeze([
  Object.freeze([copper(200), gold(10), vipGrowth(CHECKIN_VIP_GROWTH_PER_DAY)]),
  Object.freeze([copper(250), spirit(20), vipGrowth(CHECKIN_VIP_GROWTH_PER_DAY)]),
  Object.freeze([copper(300), gold(15), vipGrowth(CHECKIN_VIP_GROWTH_PER_DAY)]),
  Object.freeze([copper(350), spirit(30), vipGrowth(CHECKIN_VIP_GROWTH_PER_DAY)]),
  Object.freeze([copper(400), gold(20), vipGrowth(CHECKIN_VIP_GROWTH_PER_DAY)]),
  Object.freeze([copper(450), spirit(40), vipGrowth(CHECKIN_VIP_GROWTH_PER_DAY)]),
  Object.freeze([copper(500), gold(50), vipGrowth(CHECKIN_VIP_GROWTH_PER_DAY)]),
]);

export function calcCheckinRewards(streak: number): Reward[] {
  const index = ((Math.max(1, Math.floor(streak)) - 1) % CHECKIN_REWARD_CYCLE.length) | 0;
  const cycle = CHECKIN_REWARD_CYCLE[index];
  if (!cycle) throw new RangeError('Invalid checkin reward index');
  return cycle.map((reward) => ({ ...reward }));
}

export interface CityEventPayload {
  rewards: readonly Reward[];
  enemies?: readonly StageEnemy[];
}

export interface CityEventTemplate {
  eventType: CityEventType;
  posX: number;
  posZ: number;
  payload: CityEventPayload;
}

/**
 * 岛屿动态事件模板。BEAST 的敌人 ID 会在服务端按当前配置表做存在性回退，
 * 以便在不同配置表源（seed / extracted）下也能生成合法事件。
 */
export const CITY_EVENT_TEMPLATES: readonly CityEventTemplate[] = Object.freeze([
  Object.freeze({
    eventType: 'BEAST',
    posX: 4.5,
    posZ: -2.5,
    payload: Object.freeze({
      rewards: Object.freeze([copper(180), spirit(20)]),
      enemies: Object.freeze([
        { heroId: 'hero_gen_95', level: 1, slot: 0, star: 1 },
        { heroId: 'hero_gen_99', level: 1, slot: 1, star: 1 },
      ]),
    }),
  }),
  Object.freeze({
    eventType: 'TREASURE',
    posX: -5.2,
    posZ: 3.1,
    payload: Object.freeze({
      rewards: Object.freeze([copper(160), item('item_mat_xuantie', 1)]),
    }),
  }),
  Object.freeze({
    eventType: 'ORE',
    posX: 2.4,
    posZ: 5.3,
    payload: Object.freeze({
      rewards: Object.freeze([spirit(60), copper(80)]),
    }),
  }),
]);
