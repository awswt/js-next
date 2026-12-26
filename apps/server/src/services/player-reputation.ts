import type { DbExecutor } from '../db/client.js';
import {
  createRepositories,
  type Repositories,
} from '../db/repositories.js';
import type { Wp9ReputationRow } from '../db/wp9-hero-systems.schema.js';

export async function ensurePlayerReputation(
  repos: Repositories,
  playerId: string,
  now: number,
): Promise<Wp9ReputationRow> {
  const existing = await repos.wp9.reputation.findByPlayer(playerId);
  if (existing) return existing;
  try {
    return await repos.wp9.reputation.insert({
      playerId,
      reputation: 0,
      lastSalaryDate: null,
      updatedAt: now,
    });
  } catch (error) {
    const raced = await repos.wp9.reputation.findByPlayer(playerId);
    if (raced) return raced;
    throw error;
  }
}

export async function addPlayerReputation(
  repos: Repositories,
  playerId: string,
  delta: number,
  now: number,
): Promise<number> {
  const row = await ensurePlayerReputation(repos, playerId, now);
  const next = Math.max(0, row.reputation + Math.max(0, Math.floor(delta)));
  if (next !== row.reputation) {
    await repos.wp9.reputation.update(playerId, { reputation: next, updatedAt: now });
  }
  return next;
}

export async function ensurePlayerReputationInTransaction(
  exec: DbExecutor,
  playerId: string,
  now: number,
): Promise<Wp9ReputationRow> {
  return ensurePlayerReputation(createRepositories(exec), playerId, now);
}

export async function addPlayerReputationInTransaction(
  exec: DbExecutor,
  playerId: string,
  delta: number,
  now: number,
): Promise<number> {
  return addPlayerReputation(createRepositories(exec), playerId, delta, now);
}
