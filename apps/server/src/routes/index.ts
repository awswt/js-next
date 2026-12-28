/**
 * /api/v1 路由聚合（由 app.ts 统一挂载 prefix=/api/v1）。
 */
import type { FastifyPluginAsync } from 'fastify';
import { adminApiRoutes } from './admin-vip.js';
import { authRoutes } from './auth.js';
import { campaignRoutes } from './campaign.js';
import { capitalRoutes } from './capital.js';
import { cdkVipRoutes } from './cdk.js';
import { heroRoutes } from './hero.js';
import { heroesGrowthRoutes } from './heroes-growth.js';
import { mainHeroRoutes } from './main-hero.js';
import { mailRoutes } from './mail.js';
import { phase5Routes } from './phase5.js';
import { phase6Routes } from './phase6.js';
import { p7ScenariosRoutes } from './p7-scenarios.js';
import { p7PveTowersRoutes } from './p7-pve-towers.js';
import { p7QuizRoutes } from './p7-quiz.js';
import { p7SystemsRoutes } from './p7-systems.js';
import { p7Wp8ProgressionRoutes } from './p7-wp8-progression.js';
import { wp10EquipmentTechRoutes } from './wp10-equipment-tech.js';
import { wp13GuildNationRoutes } from './wp13-guild-nation.js';
import { playerRoutes } from './player.js';
import { spiritRoutes } from './spirits.js';
import { questsRoutes } from './quests.js';
import { shopRoutes } from './shop.js';
import { wp11PveRoutes } from './wp11-pve.js';
import { wp12ContentRoutes } from './wp12-content.js';
import { wp15SocialRoutes } from './wp15-social.js';
import { wp14aGodListWorldRoutes } from './wp14a-godlist-world.js';
import { r3cProgressionRoutes } from './r3c-progression.js';
import { wp14bSocialEventsRoutes } from './wp14b-social-events.js';
import { p97EventAdminRoutes } from './p97-event-admin.js';
import { p97FestivalsRoutes } from './p97-festivals.js';
import { p97LimitedShopRoutes } from './p97-limited-shops.js';
import { p97MonetizationEventsRoutes } from './p97-monetization-events.js';
import { p97PaymentRoutes } from './p97-payment.js';
import { p10OpsAdminRoutes } from './p10-ops-admin.js';
import { p10PlayerMallRoutes } from './p10-player-mall.js';
import { resolveP97RuntimeDefaultWindows } from '../services/p97-runtime-event-windows.js';
import { wave6aCampaignAutoRoutes } from './wave6a-campaign-auto.js';
import { wave6aPracticeExchangeRoutes } from './wave6a-practice-exchange.js';
import { wave6aHeroSwitchRoutes } from './wave6a-hero-switch.js';
import { wave6aDivinityRoutes } from './wave6a-divinity.js';
import { wave6bAnecdoteRoutes } from './wave6b-anecdote.js';
import { wave6bHeavenRoutes } from './wave6b-heaven.js';
import { wave6bMazeRoutes } from './wave6b-maze.js';

export const apiRoutes: FastifyPluginAsync = async (app) => {
  await app.register(authRoutes);
  await app.register(playerRoutes);
  await app.register(wp14bSocialEventsRoutes);
  await app.register(p97PaymentRoutes, {
    resolveDefaultEventWindows: resolveP97RuntimeDefaultWindows,
  });
  await app.register(p97EventAdminRoutes, {
    resolveDefaultEventWindows: resolveP97RuntimeDefaultWindows,
  });
  await app.register(p97FestivalsRoutes);
  await app.register(p97LimitedShopRoutes);
  await app.register(p97MonetizationEventsRoutes);
  await app.register(capitalRoutes);
  await app.register(heroRoutes);
  await app.register(heroesGrowthRoutes);
  await app.register(campaignRoutes);
  await app.register(phase5Routes);
  await app.register(phase6Routes);
  await app.register(p7ScenariosRoutes);
  await app.register(p7PveTowersRoutes);
  await app.register(p7QuizRoutes);
  await app.register(p7SystemsRoutes);
  await app.register(spiritRoutes);
  await app.register(p7Wp8ProgressionRoutes);
  await app.register(wp10EquipmentTechRoutes);
  await app.register(wp13GuildNationRoutes);
  await app.register(cdkVipRoutes);
  await app.register(mainHeroRoutes);
  await app.register(questsRoutes);
  await app.register(mailRoutes);
  await app.register(wp11PveRoutes);
  await app.register(wp15SocialRoutes);
  await app.register(wp14aGodListWorldRoutes);
  await app.register(r3cProgressionRoutes);
  await app.register(adminApiRoutes);
  await app.register(p10OpsAdminRoutes);
  await app.register(p10PlayerMallRoutes);
  await app.register(shopRoutes);
  await app.register(wp12ContentRoutes);
  await app.register(wave6aCampaignAutoRoutes);
  await app.register(wave6aPracticeExchangeRoutes);
  await app.register(wave6aHeroSwitchRoutes);
  await app.register(wave6aDivinityRoutes);
  await app.register(wave6bAnecdoteRoutes);
  await app.register(wave6bMazeRoutes);
  await app.register(wave6bHeavenRoutes);
};
