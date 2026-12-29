/**
 * Wave 7E-1 · T7-E72 点将台服务端聚合。
 * 三卡数据一次汇总：神将录 / 将星录（WP8 将星挑战剩余次数红点）/ 名将录（原版 Lv.80 占位）。
 * ref: 任务单 T7-E72 §2.2 / §3；原版 名将录 Lv.80 门槛见任务卡。
 */
import {
  DianJiangTaiSummaryResponseSchema,
  getGameplayUnlockLevel,
  type DianJiangTaiCardView,
  type DianJiangTaiSummaryResponse,
} from '@js/shared';
import type { AppContext } from '../context.js';
import { ensureWave6aGrowthSchema } from '../db/wave6a-growth.schema.js';
import { createRepositories } from '../db/repositories.js';
import { getWp8ProgressionState } from './wp8-progression.js';

/** 原版名将录开放等级（任务卡 T7-E72 固定门槛）。 */
const MINGJIANGLU_UNLOCK_LEVEL = 80;

export async function getDianjiangtaiSummary(ctx: AppContext, playerId: string): Promise<DianJiangTaiSummaryResponse> {
  await ensureWave6aGrowthSchema(ctx.db);
  const nowMs = ctx.now();
  const wp8UnlockLevel = getGameplayUnlockLevel('wp8-progression');

  const { playerLevel, starRemaining } = await ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findById(playerId);
    const level = player?.level ?? 1;
    const unlocked = level >= wp8UnlockLevel;
    let remaining = 0;
    if (unlocked) {
      // ref: 任务单 T7-E72 §2.2 红点 = max(0, dailyLimit - dailyUsed)（仅 WP8 已解锁时计算）
      const wp8State = await getWp8ProgressionState(repos, ctx.tables, playerId, nowMs, tx);
      remaining = Math.max(0, wp8State.generalStar.dailyLimit - wp8State.generalStar.dailyUsed);
    }
    return { playerLevel: level, starRemaining: remaining };
  });

  const wp8Unlocked = playerLevel >= wp8UnlockLevel;
  const wp8Status = wp8Unlocked ? '已开启' : `Lv.${wp8UnlockLevel} 解锁`;
  const mingUnlocked = playerLevel >= MINGJIANGLU_UNLOCK_LEVEL;

  const cards: DianJiangTaiCardView[] = [
    {
      key: 'shenjianglu',
      title: '神将录',
      subtitle: '神将图鉴收录与上阵位一览',
      cardIndex: 0,
      unlockLevel: wp8UnlockLevel,
      unlocked: wp8Unlocked,
      playable: true,
      redCount: 0,
      redHint: '',
      statusText: wp8Status,
      targetLabel: '前往神将录',
    },
    {
      key: 'jiangxinglu',
      title: '将星录',
      subtitle: '将星进阶培养与挑战次数提醒',
      cardIndex: 1,
      unlockLevel: wp8UnlockLevel,
      unlocked: wp8Unlocked,
      playable: true,
      redCount: starRemaining,
      redHint: starRemaining > 0 ? `今日将星挑战还可进行 ${starRemaining} 次` : '',
      statusText: wp8Unlocked
        ? starRemaining > 0
          ? `今日还可挑战 ${starRemaining} 次`
          : '已开启'
        : `Lv.${wp8UnlockLevel} 解锁`,
      targetLabel: '前往将星录',
    },
    {
      key: 'mingjianglu',
      title: '名将录',
      subtitle: '原版 Lv.80 开放的名将集录',
      cardIndex: 2,
      unlockLevel: MINGJIANGLU_UNLOCK_LEVEL,
      unlocked: mingUnlocked,
      playable: false,
      redCount: 0,
      redHint: '',
      statusText: mingUnlocked ? '敬请期待' : `Lv.${MINGJIANGLU_UNLOCK_LEVEL} 解锁`,
      targetLabel: '敬请期待',
    },
  ];

  return DianJiangTaiSummaryResponseSchema.parse({
    playerLevel,
    cards,
    serverTimeMs: nowMs,
  });
}
