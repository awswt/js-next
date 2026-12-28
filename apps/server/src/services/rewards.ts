/**
 * 奖励合并与落库（全部在调用方事务内执行）。
 * 所有奖励均来自配置表；服务端只负责把抽象 Reward 映射到玩家资产。
 */
import {
  INITIAL_MAIN_HERO_DIVINE_SOUL,
  INITIAL_MAIN_HERO_PRACTICE,
  calcVipLevelFromGrowth,
  canonicalizeHeroCurrencyId,
  parseWp10InstanceCurrencyId,
  type Reward,
} from '@js/shared';
import type { LoadedTables } from '../config/table-loader.js';
import type { Repositories } from '../db/repositories.js';
import { appError } from '../lib/errors.js';
import type { VipConfigStore } from './vip-config.js';
import { addPlayerReputation } from './player-reputation.js';
import { grantWp10InstanceRewards, type Wp10InstanceGrant } from './wp10-instance-grants.js';

export const MAX_PLAYER_LEVEL = 999;

/** 玩家升级所需经验：level * 100。 */
export function playerExpToNext(level: number): number {
  return Math.max(1, Math.floor(level)) * 100;
}

/** 按 type（ITEM 再按 itemId）合并同种奖励，保留首次出现顺序。 */
export function mergeRewards(rewards: readonly Reward[]): Reward[] {
  const merged = new Map<string, Reward>();
  for (const reward of rewards) {
    const currencyId =
      reward.type === 'CURRENCY' && reward.currencyId
        ? canonicalizeHeroCurrencyId(reward.currencyId)
        : reward.currencyId;
    const key =
      reward.type === 'ITEM'
        ? `ITEM:${reward.itemId ?? ''}`
        : reward.type === 'CURRENCY'
          ? `CURRENCY:${currencyId ?? ''}`
          : reward.type;
    const existing = merged.get(key);
    if (existing) {
      merged.set(key, { ...existing, amount: existing.amount + reward.amount });
    } else {
      merged.set(key, currencyId === reward.currencyId ? { ...reward } : { ...reward, currencyId });
    }
  }
  return [...merged.values()].filter((reward) => reward.amount > 0);
}

export function multiplyRewards(rewards: readonly Reward[], times: number): Reward[] {
  return mergeRewards(rewards.map((reward) => ({ ...reward, amount: reward.amount * times })));
}

/**
 * 把奖励应用到玩家资产并落库；返回实际发放的奖励副本。
 * 调用方必须在 withTransaction 中调用。
 */
export async function applyRewards(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  rewards: readonly Reward[],
  now: number,
  vipConfig?: VipConfigStore,
): Promise<Reward[]> {
  if (rewards.length === 0) return [];
  // 同一玩家的并发发奖（不同 CDK、签到/结算或后台发放）必须串行读取余额再写回。
  const player = await repos.players.findByIdForUpdate(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');

  const patch: Partial<typeof player> = {};
  let copper = player.copper;
  let gold = player.gold;
  let spirit = player.spirit;
  let friendship = player.friendship;
  let stamina = player.stamina;
  let lastStaminaAt = player.lastStaminaAt;
  let level = player.level;
  let exp = player.exp;
  let vipGrowth = player.vipGrowth;
  let vipLevel = player.vipLevel;
  let heroExpDelta = 0;
  let practiceDelta = 0;
  let divineSoulDelta = 0;
  let wp8OrangeSoulDelta = 0;
  let wp8SkillPointDelta = 0;
  // R3-C Ch.26：兵书残卷（book_scroll）经统一奖励通道写入 WP8 兵书抄录钱包。
  let bookScrollDelta = 0;
  // R4 Ch.64：声望（reputation）经统一奖励通道写入 player_reputation 唯一事实源。
  let reputationDelta = 0;
  const currencyDeltas = new Map<string, number>();
  // Ch.03：原版宝藏 3/36/42/43/54/60/84 → 真实 wp10 实例（装备/法宝/宝石/护符/符石），不再当钱包货币吞掉。
  const instanceGrants: Wp10InstanceGrant[] = [];
  let touched = false;

  for (const raw of rewards) {
    const reward = { ...raw };
    if (reward.type === 'CURRENCY' && reward.currencyId) {
      reward.currencyId = canonicalizeHeroCurrencyId(reward.currencyId);
    }
    if (reward.amount <= 0) continue;
    switch (reward.type) {
      case 'COPPER':
        copper += reward.amount;
        touched = true;
        break;
      case 'GOLD':
        gold += reward.amount;
        touched = true;
        break;
      case 'SPIRIT':
        spirit += reward.amount;
        touched = true;
        break;
      case 'FRIENDSHIP':
        friendship += reward.amount;
        touched = true;
        break;
      case 'STAMINA': {
        const before = stamina;
        stamina = Math.min(player.maxStamina, stamina + reward.amount);
        if (stamina >= player.maxStamina && before < player.maxStamina) {
          lastStaminaAt = now;
        }
        if (stamina !== before) touched = true;
        break;
      }
      case 'PLAYER_EXP': {
        exp += reward.amount;
        while (level < MAX_PLAYER_LEVEL && exp >= playerExpToNext(level)) {
          exp -= playerExpToNext(level);
          level += 1;
        }
        if (level >= MAX_PLAYER_LEVEL) exp = Math.max(0, exp);
        touched = true;
        break;
      }
      case 'HERO_EXP':
        heroExpDelta += reward.amount;
        touched = true;
        break;
      case 'ITEM': {
        if (!reward.itemId || !tables.itemsById.has(reward.itemId)) break;
        await repos.inventory.add(playerId, reward.itemId, reward.amount, now, 0);
        touched = true;
        break;
      }
      case 'CURRENCY': {
        const currencyId = reward.currencyId;
        if (!currencyId) break;
        const instanceKind = parseWp10InstanceCurrencyId(currencyId);
        if (instanceKind) {
          instanceGrants.push({ kind: instanceKind, amount: reward.amount });
        } else if (currencyId === 'practice') {
          practiceDelta += reward.amount;
        } else if (currencyId === 'divine_soul') {
          divineSoulDelta += reward.amount;
        } else if (currencyId === 'wp8_orange_soul') {
          // Ch.21：神将试炼奖励走统一发奖通道，写入 WP8 神将钱包（橙魂）。
          wp8OrangeSoulDelta += reward.amount;
        } else if (currencyId === 'wp8_skill_point') {
          // Ch.21：神将试炼奖励走统一发奖通道，写入 WP8 神将钱包（技能点）。
          wp8SkillPointDelta += reward.amount;
        } else if (currencyId === 'book_scroll') {
          // R3-C Ch.26：兵书残卷产出统一经 applyRewards 落入 player_book_copy.scrolls。
          bookScrollDelta += reward.amount;
        } else if (currencyId === 'reputation') {
          // R4 Ch.64：声望唯一事实源为 player_reputation，不再落入 wp7_player_currencies。
          reputationDelta += reward.amount;
        } else {
          currencyDeltas.set(currencyId, (currencyDeltas.get(currencyId) ?? 0) + reward.amount);
        }
        touched = true;
        break;
      }
      case 'VIP_GROWTH': {
        vipGrowth += reward.amount;
        const computedLevel = vipConfig
          ? vipConfig.calcLevelFromGrowth(vipGrowth)
          : calcVipLevelFromGrowth(vipGrowth);
        // 等级是成长值相对当前阈值表的派生值；配置调高门槛后不得被旧等级永久抬高。
        vipLevel = computedLevel;
        touched = true;
        break;
      }
      default:
        break;
    }
  }

  if (heroExpDelta > 0) {
    const formation = await repos.formations.findByPlayerId(playerId);
    const formedIds = formation
      ? [formation.slot0, formation.slot1, formation.slot2, formation.slot3, formation.slot4, formation.slot5, formation.slot6, formation.slot7, formation.slot8].filter(
          (id): id is string => typeof id === 'string' && id.length > 0,
        )
      : [];
    const heroes = await repos.heroes.listByPlayer(playerId);
    const targets = formedIds.length > 0 ? heroes.filter((hero) => formedIds.includes(hero.id)) : heroes;
    const fallback = targets.length > 0 ? targets : heroes;
    for (const hero of fallback) {
      await repos.heroes.update(hero.id, { exp: hero.exp + heroExpDelta, updatedAt: now });
    }
  }

  if (copper !== player.copper) patch.copper = copper;
  if (gold !== player.gold) patch.gold = gold;
  if (spirit !== player.spirit) patch.spirit = spirit;
  if (friendship !== player.friendship) patch.friendship = friendship;
  if (stamina !== player.stamina) patch.stamina = stamina;
  if (lastStaminaAt !== player.lastStaminaAt) patch.lastStaminaAt = lastStaminaAt;
  if (level !== player.level) patch.level = level;
  if (exp !== player.exp) patch.exp = exp;
  if (vipGrowth !== player.vipGrowth) patch.vipGrowth = vipGrowth;
  if (vipLevel !== player.vipLevel) patch.vipLevel = vipLevel;
  if (touched) patch.updatedAt = now;
  if (Object.keys(patch).length > 0) await repos.players.update(playerId, patch);
  if (practiceDelta > 0 || divineSoulDelta > 0) {
    const current = await repos.mainHero.getCurrencies(playerId);
    await repos.mainHero.upsertCurrencies(
      playerId,
      (current?.practice ?? INITIAL_MAIN_HERO_PRACTICE) + practiceDelta,
      (current?.divineSoul ?? INITIAL_MAIN_HERO_DIVINE_SOUL) + divineSoulDelta,
      now,
    );
  }
  for (const [currencyId, delta] of currencyDeltas) {
    await repos.wp7.currencies.add(playerId, currencyId, delta, now);
  }
  if (instanceGrants.length > 0) {
    await grantWp10InstanceRewards(repos, tables, playerId, instanceGrants, now);
  }
  if (wp8OrangeSoulDelta > 0 || wp8SkillPointDelta > 0) {
    const current = await repos.wp8.divineGeneral.findByPlayerId(playerId);
    await repos.wp8.divineGeneral.upsert({
      playerId,
      level: current?.level ?? 1,
      exp: current?.exp ?? 0,
      skillPoints: (current?.skillPoints ?? 0) + wp8SkillPointDelta,
      soul: (current?.soul ?? 0) + wp8OrangeSoulDelta,
      ownedNodesJson: current?.ownedNodesJson ?? '[]',
      completedQuestsJson: current?.completedQuestsJson ?? '{}',
      lastResetDate: current?.lastResetDate ?? '',
      updatedAt: now,
    });
  }
  if (bookScrollDelta > 0) {
    await repos.wp8.bookCopy.addScrolls(playerId, bookScrollDelta, now);
  }
  if (reputationDelta > 0) {
    await addPlayerReputation(repos, playerId, reputationDelta, now);
  }
  return rewards.map((reward) => {
    const copy = { ...reward };
    if (copy.type === 'CURRENCY' && copy.currencyId) {
      copy.currencyId = canonicalizeHeroCurrencyId(copy.currencyId);
    }
    return copy;
  });
}

export interface LedgeredRewardOptions {
  sourceType: string;
  sourceId: string;
  idempotencyKey: string;
  vipConfig?: VipConfigStore;
}

/**
 * Atomically reserve a reward-ledger idempotency key and apply rewards.
 * Callers must run inside the same transaction; duplicate settlement throws
 * instead of silently granting twice.
 */
export async function applyRewardsWithLedger(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  rewards: readonly Reward[],
  now: number,
  options: LedgeredRewardOptions,
): Promise<Reward[]> {
  if (rewards.length === 0) return [];
  const canonicalRewards = rewards.map((reward) =>
    reward.type === 'CURRENCY' && reward.currencyId
      ? { ...reward, currencyId: canonicalizeHeroCurrencyId(reward.currencyId) }
      : { ...reward },
  );
  const inserted = await repos.rewardLedger.insertIfAbsent({
    playerId,
    sourceType: options.sourceType,
    sourceId: options.sourceId,
    idempotencyKey: options.idempotencyKey,
    rewardsJson: JSON.stringify(canonicalRewards),
    createdAt: now,
  });
  if (!inserted) {
    throw appError('EVENT_ALREADY_CLAIMED', '该奖励已结算，请勿重复领取');
  }
  return applyRewards(repos, tables, playerId, canonicalRewards, now, options.vipConfig);
}
