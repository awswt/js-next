/**
 * @js/shared — 前后端共享内核入口
 *
 * 架构红线：本包为纯 TypeScript，零运行期环境依赖（仅 zod），
 * 严禁引入 fs / node:crypto / window / three 等平台耦合模块。
 */
export * from './types/enums.js';
export * from './schemas/tables.schema.js';
export * from './schemas/game-config.schema.js';
export * from './schemas/pvp.schema.js';
export * from './schemas/campaign-condition.schema.js';
export * from './schemas/api.schema.js';
export * from './schemas/campaign-parity.schema.js';
export * from './schemas/phase5.schema.js';
export * from './schemas/phase6.schema.js';
export * from './schemas/spirits-parity.schema.js';
export * from './schemas/p7-scenarios.schema.js';
export * from './schemas/p7-artifact-gem.schema.js';
export * from './schemas/p7-pve-towers.schema.js';
export * from './schemas/wp8-progression.schema.js';
export * from './schemas/wp9-hero-systems.schema.js';
export * from './schemas/wp10-equipment-tech.schema.js';
export * from './schemas/wp11-pve.schema.js';
export * from './schemas/wp15-social.schema.js';
export * from './schemas/wp13-guild-nation.schema.js';
export * from './schemas/wp14a-godlist-world.schema.js';
export * from './schemas/hero-design-cards.schema.js';
export * from './schemas/hero-visual.schema.js';
export * from './schemas/battle-parity.schema.js';
export * from './schemas/formations.schema.js';
export * from './schemas/quests-mail.schema.js';
export * from './schemas/wp7-shops-economy.schema.js';
export * from './schemas/wp12-content.schema.js';
export * from './schemas/wp14b-social-events.schema.js';
export * from './schemas/p97-payment-events.schema.js';
export * from './schemas/p97-limited-shops.schema.js';
export * from './schemas/p97-festivals.schema.js';
export * from './formulas/p97-festivals.js';
export * from './schemas/p97-creation.schema.js';
export * from './schemas/p97-monetization-events.schema.js';
export * from './schemas/p10-player-mall.schema.js';
export * from './schemas/p7-dongtian-grave.schema.js';
export * from './schemas/p10-ops-admin.schema.js';
export * from './math/prng.js';
export * from './formulas/stats.js';
export * from './formulas/economy.js';
export * from './formulas/vip.js';
export * from './formulas/wp7-economy.js';
export * from './formulas/main-hero-forms.js';
export * from './formulas/main-hero-talents.js';
export * from './formulas/wp9-hero-systems.js';
export * from './formulas/wp15-social.js';
export * from './formulas/gameplay-unlocks.js';
export * from './formulas/star-progression.js';
export * from './formulas/battle-value.js';
export * from './formulas/campaign-conditions.js';
export * from './formulas/formations.js';
export * from './formulas/quests.js';
export * from './formulas/wp8-progression.js';
export * from './formulas/wp10-equipment-tech.js';
export * from './formulas/spirits-parity.js';
export * from './formulas/wp10-instance-rewards.js';
export * from './formulas/wp11-pve.js';
export * from './formulas/wp12-content.js';
export * from './formulas/wp13-guild-nation.js';
export * from './formulas/wp14a-godlist-world.js';
export * from './formulas/wp14b-social-events.js';
export * from './battle/types.js';
export * from './battle/targeting.js';
export * from './battle/buffs.js';
export * from './battle/parity-effects.js';
export * from './battle/parity.js';
export * from './battle/engine.js';

/** 共享内核版本标识（便于联调时确认前后端包版本一致） */
export const SHARED_KERNEL_VERSION = '0.2.0';
