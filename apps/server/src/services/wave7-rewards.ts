import { randomUUID } from 'node:crypto';
import { resolveOriginalTreasureReward, type Reward } from '@js/shared';
import type { Repositories } from '../db/repositories.js';
import type { LoadedTables } from '../config/table-loader.js';
import type { Wp10RuneRow } from '../db/wp10-equipment-tech.schema.js';
import { appError } from '../lib/errors.js';
import { loadWp10Tables } from './wp10-equipment-tech.js';
import { applyRewards } from './rewards.js';

/** 一笔原版资源三元组（与 db 表 treasure_type / param0 / param1 对齐）。 */
export interface OriginalTreasureTriple {
  readonly treasureType: number;
  readonly param0?: number;
  readonly param1: number;
}

/** 给前端奖励弹窗/到账提示用的纯展示摘要（真实入账已在函数内部完成）。 */
export interface Wave7GrantedRewardView {
  readonly label: string;
  readonly amount: number;
}

function rewardViewLabel(r: Reward): string {
  if ('currencyLabel' in r && typeof r.currencyLabel === 'string' && r.currencyLabel.length > 0) {
    return r.currencyLabel;
  }
  return r.type;
}

/**
 * 按指定原版 rune_templates.idrune_template（即 treasure_type=60 时的 param0）精确发放符石实例。
 * 依据：原版 Character.cs:1106-1112 runes 以 param0 为键；Global.getRuneName(param0) 直接用 idrune_template 查模板；
 * 文案 texts 33119「5级符石*2」对应 param0=45（rune_templates 中 rank=5 的指定模板）。
 */
export async function grantSpecificRuneTemplates(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  idruneTemplate: number,
  count: number,
  now: number,
): Promise<Wave7GrantedRewardView[]> {
  const n = Math.floor(count);
  if (!Number.isInteger(n) || n <= 0) {
    throw appError('INTERNAL_ERROR', `符石发放数量非法: ${count}`);
  }
  const wp10 = await loadWp10Tables(tables.dir);
  const tpl = wp10.rune_templates.find((row) => row.idrune_template === idruneTemplate);
  if (!tpl) {
    throw appError('INTERNAL_ERROR', `符石模板 ${idruneTemplate} 在 WP10 rune_templates 中不存在`, {
      reason: 'RUNE_TEMPLATE_MISSING',
      idruneTemplate,
    });
  }
  for (let i = 0; i < n; i += 1) {
    const row: Wp10RuneRow = {
      id: randomUUID(),
      playerId,
      templateId: tpl.idrune_template,
      runeType: tpl.rune_type,
      rank: tpl.rank,
      level: 1,
      equippedHeroId: null,
      slotIndex: null,
      createdAt: now,
      updatedAt: now,
    };
    await repos.wp10.runes.insert(row);
  }
  return [{ label: `${tpl.rank}级符石（模板${tpl.idrune_template}）`, amount: n }];
}

/**
 * 批量解析并发放原版资源三元组（任一无法映射立即抛 INTERNAL_ERROR，调用方在 ctx.db.withTransaction 中调用则整事务回滚，绝不静默吞奖）。
 * 注意：本函数内部不开新事务，必须由调用方在外层事务内调用。
 */
export async function grantOriginalTreasureTriples(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  items: readonly OriginalTreasureTriple[],
  now: number,
): Promise<Wave7GrantedRewardView[]> {
  const standard: Reward[] = [];
  const granted: Wave7GrantedRewardView[] = [];
  for (const item of items) {
    if (!Number.isFinite(item.param1) || item.param1 <= 0) continue;
    if (item.treasureType === 60 && item.param0 !== undefined && item.param0 > 0) {
      // 指定模板符石：精确发放对应 idrune_template 实例，不走随机池
      const runeViews = await grantSpecificRuneTemplates(repos, tables, playerId, item.param0, item.param1, now);
      granted.push(...runeViews);
      continue;
    }
    const reward = resolveOriginalTreasureReward(item.treasureType, item.param1);
    if (!reward) {
      throw appError('INTERNAL_ERROR', `原版奖励类型 ${item.treasureType} 未配置可入账映射或禁止发放`, {
        reason: 'UNMAPPED_TREASURE_TYPE',
        treasureType: item.treasureType,
      });
    }
    standard.push(reward);
    granted.push({ label: rewardViewLabel(reward), amount: item.param1 });
  }
  if (standard.length > 0) {
    await applyRewards(repos, tables, playerId, standard, now);
  }
  return granted;
}

/** 71 团购奖励专用：award_type 即原版 treasure_type，award_param 为数量。 */
export async function grantClubAward(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  awardType: number,
  awardParam: number,
  now: number,
): Promise<Wave7GrantedRewardView[]> {
  return grantOriginalTreasureTriples(repos, tables, playerId, [{ treasureType: awardType, param1: awardParam }], now);
}

/**
 * 元宝扣费（带 player_consume_ledger 幂等流水），严格照 trial-maze.ts chargeGold 安全顺序。
 * 返回 'ok'（本次实扣成功）或 'duplicate'（同幂等键已处理过，未重复扣费）。
 * 余额不足抛 INSUFFICIENT_RESOURCES（在写流水之前拦截）。
 */
export async function chargeGoldIdempotent(
  repos: Repositories,
  playerId: string,
  amount: number,
  productKind: string,
  productRefId: string,
  idempotencyKey: string,
  now: number,
): Promise<'ok' | 'duplicate'> {
  const cost = Math.max(0, Math.floor(amount));
  if (cost <= 0) return 'ok';
  const player = await repos.players.findByIdForUpdate(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  if (player.gold < cost) {
    throw appError('INSUFFICIENT_RESOURCES', `元宝不足（需要 ${cost}，当前 ${player.gold}）`, {
      resource: 'GOLD',
      required: cost,
      current: player.gold,
    });
  }
  const ledger = await repos.p97Consume.recordGold(playerId, {
    amount: cost,
    productKind,
    productRefId,
    idempotencyKey,
    now,
  });
  if (ledger.idempotent) return 'duplicate';
  await repos.players.update(playerId, { gold: player.gold - cost, updatedAt: now });
  return 'ok';
}

/** 非元宝 wp7 货币扣费（押注积分 craft_bet_point、荣誉点 honor_point、神赐 ladder_gift 等），绝不写消费账本。 */
export async function spendWp7CurrencyStrict(
  repos: Repositories,
  playerId: string,
  currencyId: string,
  currencyLabel: string,
  amount: number,
  now: number,
): Promise<void> {
  const cost = Math.max(0, Math.floor(amount));
  if (cost === 0) return;
  const ok = await repos.wp7.currencies.trySpend(playerId, currencyId, cost, now);
  if (!ok) {
    throw appError('INSUFFICIENT_RESOURCES', `${currencyLabel}不足（需要 ${cost}）`, {
      currencyId,
      required: cost,
    });
  }
}
