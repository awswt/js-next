/**
 * 浮空岛动态事件领域辅助：模板 → 持久化行、持久化行 → API 视图。
 * 事件奖励/敌人均按当前配置表做存在性过滤，避免配置源切换导致脏引用。
 */
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  CITY_EVENT_TEMPLATES,
  CITY_EVENT_TARGET_ACTIVE,
  CITY_EVENT_TTL_MS,
  RewardListSchema,
  StageEnemySchema,
  type CityEventState,
  type Reward,
  type StageEnemy,
} from '@js/shared';
import type { LoadedTables } from '../config/table-loader.js';
import { parseStoredJson } from '../lib/errors.js';
import type { NewPlayerCityEventRow, PlayerCityEventRow } from '../db/schema.js';

export const CityEventPayloadSchema = z
  .object({
    rewards: RewardListSchema,
    enemies: z.array(StageEnemySchema).optional(),
  })
  .strict();

export type CityEventPayload = z.infer<typeof CityEventPayloadSchema>;

export interface ResolvedEventTemplate {
  eventType: (typeof CITY_EVENT_TEMPLATES)[number]['eventType'];
  posX: number;
  posZ: number;
  payload: CityEventPayload;
}

/** 过滤不存在/非法的奖励与敌人，并保证 BEAST 至少有一个可战斗敌人。 */
export function resolveEventTemplate(templateIndex: number, tables: LoadedTables): ResolvedEventTemplate {
  const template = CITY_EVENT_TEMPLATES[templateIndex % CITY_EVENT_TEMPLATES.length];
  if (!template) throw new Error(`事件模板索引越界: ${templateIndex}`);

  const rewards: Reward[] = [];
  for (const reward of template.payload.rewards) {
    if (reward.type === 'ITEM') {
      if (!reward.itemId || !tables.itemsById.has(reward.itemId)) continue;
      rewards.push({ ...reward });
    } else {
      rewards.push({ ...reward });
    }
  }

  let enemies: StageEnemy[] | undefined;
  if (template.eventType === 'BEAST') {
    const candidates = template.payload.enemies ?? [];
    const seenSlots = new Set<number>();
    enemies = [];
    for (const enemy of candidates) {
      if (!tables.heroesById.has(enemy.heroId) || seenSlots.has(enemy.slot)) continue;
      seenSlots.add(enemy.slot);
      enemies.push({ ...enemy });
    }
    if (enemies.length === 0) {
      const fallbackHeroes = tables.heroes.filter((hero) => !hero.isMainHero);
      const picks = (fallbackHeroes.length > 0 ? fallbackHeroes : [...tables.heroes]).slice(0, 2);
      enemies = picks.map((hero, index) => ({ heroId: hero.id, level: 1, star: 1, slot: index }));
    }
  }

  return {
    eventType: template.eventType,
    posX: template.posX,
    posZ: template.posZ,
    payload: enemies ? { rewards, enemies } : { rewards },
  };
}

export function buildCityEventRow(
  playerId: string,
  templateIndex: number,
  now: number,
  tables: LoadedTables,
): NewPlayerCityEventRow {
  const resolved = resolveEventTemplate(templateIndex, tables);
  return {
    id: randomUUID(),
    playerId,
    templateId: `${resolved.eventType.toLowerCase()}_${templateIndex + 1}`,
    eventType: resolved.eventType,
    posX: resolved.posX,
    posZ: resolved.posZ,
    status: 'ACTIVE',
    rewardsJson: JSON.stringify(resolved.payload.rewards),
    payloadJson: JSON.stringify(resolved.payload),
    createdAt: now,
    expiresAt: now + CITY_EVENT_TTL_MS,
    finishedAt: null,
  };
}

/**
 * 生成一批新的岛屿事件波次（新玩家初始化为第 0 波）。
 * 一波固定包含 CITY_EVENT_TARGET_ACTIVE 个事件，共用同一 TTL。
 *
 * 经济安全约束：事件完成/领取后不会立即补刷；只有当前没有任何 ACTIVE 事件，
 * 且最新一波的 expiresAt 已到（即一个完整 TTL 周期结束）时，settle 才会生成下一波。
 * 因此每 TTL 周期最多领取一波事件奖励，同时允许晚登录玩家在旧波到期后补上新波。
 */
export function buildCityEventWave(
  playerId: string,
  waveIndex: number,
  now: number,
  tables: LoadedTables,
): NewPlayerCityEventRow[] {
  const rows: NewPlayerCityEventRow[] = [];
  for (let i = 0; i < CITY_EVENT_TARGET_ACTIVE; i += 1) {
    const templateIndex = (waveIndex + i) % CITY_EVENT_TEMPLATES.length;
    rows.push(buildCityEventRow(playerId, templateIndex, now, tables));
  }
  return rows;
}

export function parseEventPayload(row: Pick<PlayerCityEventRow, 'payloadJson'>): CityEventPayload {
  return parseStoredJson(CityEventPayloadSchema, row.payloadJson, 'player_city_events.payload_json');
}

export function toCityEventState(row: PlayerCityEventRow): CityEventState {
  const payload = parseEventPayload(row);
  return {
    id: row.id,
    eventType: row.eventType as CityEventState['eventType'],
    templateId: row.templateId,
    posX: row.posX,
    posZ: row.posZ,
    status: row.status as CityEventState['status'],
    rewards: payload.rewards.map((reward) => ({ ...reward })),
    ...(payload.enemies ? { enemies: payload.enemies.map((enemy) => ({ ...enemy })) } : {}),
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
    finishedAt: row.finishedAt,
  };
}
