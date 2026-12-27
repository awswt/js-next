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
  let row = await repos.wp9.reputation.findByPlayer(playerId);
  if (!row) {
    await repos.wp9.reputation.insertIgnore({
      playerId,
      reputation: 0,
      lastSalaryDate: null,
      updatedAt: now,
    });
    row = await repos.wp9.reputation.findByPlayer(playerId);
    if (!row) {
      row = {
        playerId,
        reputation: 0,
        lastSalaryDate: null,
        updatedAt: now,
      };
    }
  }
  const legacyAmount = await repos.wp9.reputation.drainLegacySocialReputation(playerId, now);
  if (legacyAmount > 0) {
    const merged = await repos.wp9.reputation.addAtomic(playerId, legacyAmount, now);
    return { ...row, reputation: merged, updatedAt: now };
  }
  return row;
}

export async function addPlayerReputation(
  repos: Repositories,
  playerId: string,
  delta: number,
  now: number,
): Promise<number> {
  const row = await ensurePlayerReputation(repos, playerId, now);
  const safeDelta = Math.max(0, Math.floor(delta));
  if (safeDelta <= 0) return row.reputation;
  return repos.wp9.reputation.addAtomic(playerId, safeDelta, now);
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
