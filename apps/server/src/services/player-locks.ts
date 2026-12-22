/**
 * 跨玩家写事务的统一加锁顺序。
 * PostgreSQL 下按玩家 ID 字典序逐行 SELECT ... FOR UPDATE，避免两个房间/挑战方
 * 以相反顺序锁同一组玩家时形成 AB/BA 锁环；SQLite 下由写事务串行化。
 */
import type { Repositories } from '../db/repositories.js';
import type { PlayerRow } from '../db/schema.js';

export async function lockPlayersInOrder(
  repos: Repositories,
  playerIds: readonly string[],
): Promise<Map<string, PlayerRow>> {
  const locked = new Map<string, PlayerRow>();
  for (const id of [...new Set(playerIds)].sort()) {
    const row = await repos.players.findByIdForUpdate(id);
    if (row) locked.set(id, row);
  }
  return locked;
}
