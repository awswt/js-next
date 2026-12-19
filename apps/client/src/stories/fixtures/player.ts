import { PlayerStateResponseSchema, type PlayerStateResponse } from '@js/shared';

/** 固定时钟：2026-12-19 17:30 (UTC+8)，保证快照在任意机器上渲染一致 */
export const FIXTURE_NOW = Date.UTC(2026, 11, 19, 9, 30, 0);

type PlayerPatch = Partial<PlayerStateResponse['player']>;

/**
 * 构造一份通过 Zod 校验的完整玩家快照。
 * 故事只关心 HUD 需要的 player 字段，其余集合给空数组即可通过 PlayerStateResponseSchema。
 */
export function makePlayerState(patch: PlayerPatch = {}): PlayerStateResponse {
  return PlayerStateResponseSchema.parse({
    player: {
      id: 'p-demo',
      userId: 'u-demo',
      name: '云策',
      level: 28,
      exp: 3260,
      vipLevel: 6,
      copper: 1286500,
      gold: 2880,
      spirit: 1260,
      stamina: 96,
      maxStamina: 120,
      friendship: 420,
      combatPower: 186420,
      lastStaminaAt: FIXTURE_NOW - 8 * 60_000,
      nextStaminaAt: FIXTURE_NOW + 4 * 60_000,
      checkedInToday: true,
      checkinStreak: 12,
      lastCheckinDate: '2026-12-19',
      mainStageId: 'stage_1_5',
      createdAt: FIXTURE_NOW - 86_400_000 * 30,
      updatedAt: FIXTURE_NOW,
      ...patch,
    },
    buildings: [],
    heroes: [],
    formation: [],
    inventory: [],
    events: [],
    campaign: [],
    techSpirit: { techLevels: {}, starSpiritNodes: {} },
  });
}

/** 中期主公：资源充裕、体力接近上限、已签到 */
export const midGamePlayerState = makePlayerState();

/** 新手指引期：低等级、资源见底、尚未签到 */
export const newbiePlayerState = makePlayerState({
  name: '初入仙城',
  level: 1,
  exp: 0,
  vipLevel: 0,
  copper: 1200,
  gold: 0,
  spirit: 30,
  stamina: 20,
  maxStamina: 60,
  friendship: 0,
  combatPower: 1280,
  checkedInToday: false,
  checkinStreak: 0,
  lastCheckinDate: null,
  mainStageId: null,
  nextStaminaAt: FIXTURE_NOW + 6 * 60_000,
});

/** 资源全空：验证资源条「0 值仍占位」与空态排版 */
export const emptyWalletPlayerState = makePlayerState({
  name: '囊中羞涩',
  copper: 0,
  gold: 0,
  spirit: 0,
  stamina: 0,
  friendship: 0,
  nextStaminaAt: null,
});
