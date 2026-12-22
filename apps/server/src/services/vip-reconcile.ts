import type { DatabaseHandle } from '../db/client.js';
import { createRepositories } from '../db/repositories.js';
import type { VipConfigStore } from './vip-config.js';

/**
 * 按固定主键顺序逐玩家加锁，再从成长值与当前配置派生 VIP 等级。
 * 启动、配置热更新和重置共用此流程，避免只改配置却留下过期等级。
 */
export async function reconcileVipLevels(input: {
  db: DatabaseHandle;
  vipConfig: Pick<VipConfigStore, 'calcLevelFromGrowth'>;
}): Promise<void> {
  await input.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    for (const id of await repos.players.listAllIds()) {
      const player = await repos.players.findByIdForUpdate(id);
      if (!player) continue;
      const vipLevel = input.vipConfig.calcLevelFromGrowth(player.vipGrowth);
      if (vipLevel !== player.vipLevel) {
        await repos.players.update(id, { vipLevel });
      }
    }
  });
}
