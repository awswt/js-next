/**
 * /api/v1/formation — 九宫格布阵更新（Phase 2 归档文档指定的权威路径）。
 * slot 0..8 由 rank*3+lane 得到；校验无重复、主角必上阵、人数不超主殿解锁上限。
 */
import type { FastifyPluginAsync } from 'fastify';
import {
  FormationUpdateRequestSchema,
  type FormationUpdateResponse,
} from '@js/shared';
import { createRepositories } from '../db/repositories.js';
import { summarizeBuildingEffects } from '../domain/player-modifiers.js';
import { getAuth, requireAuth } from '../lib/auth.js';
import { appError, parseInput } from '../lib/errors.js';
import { settlePlayerState } from '../services/player-state.js';

export const heroRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;

  app.put('/formation', { preHandler: requireAuth(ctx) }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(FormationUpdateRequestSchema, request.body);
    const now = ctx.now();

    const response: FormationUpdateResponse = await ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      await settlePlayerState(repos, ctx.tables, auth.playerId, now);
      const heroRows = await repos.heroes.listByPlayer(auth.playerId);
      const buildingRows = await repos.buildings.listByPlayer(auth.playerId);

      const slotSet = new Set<number>();
      const heroSet = new Set<string>();
      for (const entry of body.formation) {
        if (slotSet.has(entry.slot)) {
          throw appError('FORMATION_INVALID', `阵位重复: slot ${entry.slot}`, { reason: 'duplicate_slot', slot: entry.slot });
        }
        slotSet.add(entry.slot);
        if (heroSet.has(entry.heroId)) {
          throw appError('FORMATION_INVALID', '同一武将不能重复上阵', { reason: 'duplicate_hero', heroId: entry.heroId });
        }
        heroSet.add(entry.heroId);
        if (!heroRows.some((hero) => hero.id === entry.heroId)) {
          throw appError('HERO_NOT_OWNED', '不能上阵尚未拥有的武将', { heroId: entry.heroId });
        }
      }

      const mainHero = heroRows.find((hero) => hero.isMainHero);
      if (!mainHero || !heroSet.has(mainHero.id)) {
        throw appError('FORMATION_INVALID', '主角必须上阵', { reason: 'main_hero_required' });
      }

      const deploySlots = summarizeBuildingEffects(ctx.tables, buildingRows).deploySlots;
      if (body.formation.length > deploySlots) {
        throw appError('FORMATION_INVALID', `上阵人数超过当前上限（${deploySlots} 人）`, {
          reason: 'deploy_limit_exceeded',
          maxSlots: deploySlots,
          requested: body.formation.length,
        });
      }

      const slots: (string | null)[] = new Array<string | null>(9).fill(null);
      for (const entry of body.formation) slots[entry.slot] = entry.heroId;
      await repos.formations.upsert(auth.playerId, slots, now);

      const playerState = await settlePlayerState(repos, ctx.tables, auth.playerId, now);
      return {
        formation: playerState.formation,
        combatPower: playerState.player.combatPower,
        playerState,
      };
    });
    return response;
  });
};
