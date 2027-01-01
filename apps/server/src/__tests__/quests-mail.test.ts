import { describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  ActivityClaimResponseSchema,
  ActivityResponseSchema,
  AuthResponseSchema,
  MailActionResponseSchema,
  MailClaimAllResponseSchema,
  MailClaimResponseSchema,
  MailClearReadResponseSchema,
  MailListResponseSchema,
  NewbieQuestClaimResponseSchema,
  NewbieQuestsResponseSchema,
  PlayerStateResponseSchema,
  QuestClaimResponseSchema,
  QuestsResponseSchema,
  TitleClaimResponseSchema,
  TitlesResponseSchema,
} from '@js/shared';
import { getTableConfig as getPgTableConfig } from 'drizzle-orm/pg-core';
import { getTableConfig as getSqliteTableConfig } from 'drizzle-orm/sqlite-core';
import { buildApp } from '../app.js';
import { createRepositories } from '../db/repositories.js';
import * as pgSchema from '../db/schema.pg.js';
import * as sqliteSchema from '../db/schema.sqlite.js';
import { sendPlayerMail } from '../services/mail.js';
import { recordQuestEvent } from '../services/quests.js';

const TEST_JWT_SECRET = 'p9-wp5-wp6-quests-mail-test-secret-012345';

describe('Phase 9.5 WP5/WP6 dual-dialect schema parity', () => {
  it('SQLite and PostgreSQL expose identical columns and unique-key tables', () => {
    const pairs = [
      ['playerQuests', sqliteSchema.playerQuests, pgSchema.playerQuests],
      ['playerNewbieQuests', sqliteSchema.playerNewbieQuests, pgSchema.playerNewbieQuests],
      ['playerActivityEvents', sqliteSchema.playerActivityEvents, pgSchema.playerActivityEvents],
      ['playerActivityClaims', sqliteSchema.playerActivityClaims, pgSchema.playerActivityClaims],
      ['playerTitles', sqliteSchema.playerTitles, pgSchema.playerTitles],
      ['playerMails', sqliteSchema.playerMails, pgSchema.playerMails],
      ['rewardLedger', sqliteSchema.rewardLedger, pgSchema.rewardLedger],
    ] as const;
    for (const [name, sqliteTable, pgTable] of pairs) {
      const sqliteConfig = getSqliteTableConfig(sqliteTable);
      const pgConfig = getPgTableConfig(pgTable as never);
      expect(sqliteConfig.name, name).toBe(pgConfig.name);
      expect(
        sqliteConfig.columns.map((column) => column.name),
        name,
      ).toEqual(pgConfig.columns.map((column) => column.name));
      expect(sqliteConfig.indexes.length, name).toBeGreaterThan(0);
      expect(pgConfig.indexes.length, name).toBeGreaterThan(0);
    }
  });
});

async function createTestApp(nowFn: () => number): Promise<FastifyInstance> {
  return buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: TEST_JWT_SECRET,
    jwtTtlSec: 30 * 86_400,
    now: nowFn,
    authRateLimit: false,
    gmEnabled: false,
    gmAccount: false,
    redisUrl: null,
  });
}

async function registerPlayer(app: FastifyInstance, username: string) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/register',
    payload: { username, password: 'quests-mail-password' },
  });
  expect(res.statusCode).toBe(201);
  return AuthResponseSchema.parse(res.json());
}

describe('Phase 9.5 WP5: quests, activity, newbie and titles', () => {
  it('serves 155 main quests (excludes 4 activity chest reward quests), claims by server progress and blocks duplicate claims', async () => {
    const now = Date.UTC(2026, 11, 22, 10, 0, 0);
    const app = await createTestApp(() => now);
    try {
      const auth = await registerPlayer(app, 'wp5_quest_tester');
      const headers = { authorization: `Bearer ${auth.token}` };

      const initialRes = await app.inject({ method: 'GET', url: '/api/v1/quests', headers });
      expect(initialRes.statusCode).toBe(200);
      const initial = QuestsResponseSchema.parse(initialRes.json());
      // 原断言出处：quests-parity.json 159 条全部暴露 → 新断言出处：审计 R2-P2-02 + js-origin device/quests.json id=69..72
      // （活跃奖励一~四，condition_type=62 param1=1，由活跃宝箱专用接口发放）不进入主任务列表，159-4=155。
      expect(initial.quests).toHaveLength(155);
      expect(new Set(initial.quests.map((quest) => quest.questTypeId))).toEqual(
        new Set([1, 2, 3, 5, 7]),
      );
      const first = initial.quests.find((quest) => quest.id === '1');
      expect(first?.target).toBe(10);
      expect(first?.claimable).toBe(false);
      expect(initial.quests.find((quest) => quest.id === '2001')?.periodKey).toBe('2026-12-22');
      expect(initial.quests.find((quest) => quest.id === '1001')?.periodKey).toBe('2026-12-22:08');

      await app.context.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        await repos.players.update(auth.playerId, { level: 10, updatedAt: now });
      });

      const readyRes = await app.inject({ method: 'GET', url: '/api/v1/quests', headers });
      const ready = QuestsResponseSchema.parse(readyRes.json());
      const readyFirst = ready.quests.find((quest) => quest.id === '1');
      expect(readyFirst).toMatchObject({ progress: 10, target: 10, claimable: true, status: 'COMPLETE' });

      const claimRes = await app.inject({
        method: 'POST',
        url: '/api/v1/quests/1/claim',
        headers,
        payload: {},
      });
      expect(claimRes.statusCode).toBe(200);
      const claimed = QuestClaimResponseSchema.parse(claimRes.json());
      expect(claimed.quest.claimed).toBe(true);
      expect(claimed.rewards.some((reward) => reward.type === 'COPPER')).toBe(true);
      expect(claimed.playerState.player.copper).toBeGreaterThan(0);

      const duplicate = await app.inject({
        method: 'POST',
        url: '/api/v1/quests/1/claim',
        headers,
        payload: {},
      });
      expect(duplicate.statusCode).toBe(409);
      expect(duplicate.json().code).toBe('EVENT_ALREADY_CLAIMED');

      const ledger = await app.context.db.withTransaction(async (tx) =>
        createRepositories(tx).rewardLedger.listByPlayer(auth.playerId),
      );
      expect(ledger.some((entry) => entry.sourceType === 'QUEST' && entry.sourceId === '1')).toBe(true);
    } finally {
      await app.close();
    }
  });

  it('condition_type 53 (爵位达成) completes for arena rank <= 10 and rejects rank 11', async () => {
    // ref: device/quests.json id=46 {condition_type:53, condition_param1:10, name:'爵位达成'}（ZigZag 已解码，禁止再 /2）
    // ref: device/quest_condition_types.json id=53 {name:'reach_rank', param1_name:'rank'}
    // ref: 产品口径 2026-12-30：前 10 名即可达成（rank <= condition_param1=10）
    const now = Date.UTC(2026, 11, 22, 10, 0, 0);
    const app = await createTestApp(() => now);
    try {
      const blockedAuth = await registerPlayer(app, 'wp5_quest_rank_blocked');
      const blockedHeaders = { authorization: `Bearer ${blockedAuth.token}` };
      await app.context.db.withTransaction(async (tx) => {
        await createRepositories(tx).arena.upsert({
          playerId: blockedAuth.playerId,
          rank: 11,
          defenseFormationJson: '[]',
          combatPower: 0,
          updatedAt: now,
        });
      });
      const blockedRes = await app.inject({ method: 'GET', url: '/api/v1/quests', headers: blockedHeaders });
      expect(blockedRes.statusCode).toBe(200);
      const blockedQuest = QuestsResponseSchema.parse(blockedRes.json()).quests.find((quest) => quest.id === '46');
      // ref: 前 10 名边界外：rank=11 → progress=0 < target=10
      expect(blockedQuest).toMatchObject({ progress: 0, target: 10, claimable: false, status: 'ACTIVE' });
      const blockedClaim = await app.inject({
        method: 'POST',
        url: '/api/v1/quests/46/claim',
        headers: blockedHeaders,
        payload: {},
      });
      // ref: 未达门槛拒绝（未达 target=10）
      expect(blockedClaim.statusCode).toBe(400);
      expect(blockedClaim.json().code).toBe('PREREQUISITE_NOT_MET');

      const readyAuth = await registerPlayer(app, 'wp5_quest_rank_ready');
      const readyHeaders = { authorization: `Bearer ${readyAuth.token}` };
      await app.context.db.withTransaction(async (tx) => {
        await createRepositories(tx).arena.upsert({
          playerId: readyAuth.playerId,
          rank: 10,
          defenseFormationJson: '[]',
          combatPower: 0,
          updatedAt: now,
        });
      });
      const readyRes = await app.inject({ method: 'GET', url: '/api/v1/quests', headers: readyHeaders });
      expect(readyRes.statusCode).toBe(200);
      const readyQuest = QuestsResponseSchema.parse(readyRes.json()).quests.find((quest) => quest.id === '46');
      // ref: 前 10 名边界：rank=10 → progress=10 = target=10，可领取
      expect(readyQuest).toMatchObject({ progress: 10, target: 10, claimable: true, status: 'COMPLETE' });
      const readyClaim = await app.inject({
        method: 'POST',
        url: '/api/v1/quests/46/claim',
        headers: readyHeaders,
        payload: {},
      });
      expect(readyClaim.statusCode).toBe(200);
      expect(QuestClaimResponseSchema.parse(readyClaim.json()).quest).toMatchObject({
        id: '46',
        progress: 10,
        target: 10,
        claimed: true,
      });
      const duplicate = await app.inject({
        method: 'POST',
        url: '/api/v1/quests/46/claim',
        headers: readyHeaders,
        payload: {},
      });
      expect(duplicate.statusCode).toBe(409);
      expect(duplicate.json().code).toBe('EVENT_ALREADY_CLAIMED');
    } finally {
      await app.close();
    }
  });

  it('tracks 24 activity rows, scales six reward tracks and atomically claims four chest tiers', async () => {
    const now = Date.UTC(2026, 11, 22, 10, 0, 0);
    const app = await createTestApp(() => now);
    try {
      const auth = await registerPlayer(app, 'wp5_activity_tester');
      const headers = { authorization: `Bearer ${auth.token}` };

      const emptyRes = await app.inject({ method: 'GET', url: '/api/v1/activity', headers });
      const empty = ActivityResponseSchema.parse(emptyRes.json());
      expect(empty.tasks).toHaveLength(24);
      expect(empty.rewardTracks).toHaveLength(6);
      expect(empty.chests).toHaveLength(4);
      expect(empty.questTemplates).toHaveLength(21);
      // ref: js-origin/extracted/tables/device/activity_ranks.json req = 10/50/80/100
      expect(empty.chests.map((chest) => chest.requiredScore)).toEqual([10, 50, 80, 100]);
      // ref: js-origin/extracted/tables/device/quests.json id=69/70/71/72 condition_type=62(param0=1..4,param1=1) + quest_rewards.json idquest=69..72 reward_type=11(STAMINA) param1=1
      for (const chest of empty.chests) {
        expect(chest.rewards).toEqual([{ type: 'STAMINA', amount: 1 }]);
      }

      // Ch.67: the front-end self-report endpoint is retired; activity must
      // come from server-side gameplay accounting only.
      const retired = await app.inject({
        method: 'POST',
        url: '/api/v1/activity',
        headers,
        payload: { activityId: 14, uiButtonId: 44 },
      });
      expect(retired.statusCode).toBe(404);

      const recordActivity = async (delta = 1): Promise<void> => {
        await app.context.db.withTransaction(async (tx) => {
          const repos = createRepositories(tx);
          await recordQuestEvent(repos, app.context.tables, auth.playerId, {
            activityId: 14,
            uiButtonId: 44,
            delta,
            now: app.context.now(),
          });
        });
      };

      await expect(
        app.context.db.withTransaction(async (tx) => {
          const repos = createRepositories(tx);
          await recordQuestEvent(repos, app.context.tables, auth.playerId, {
            activityId: 14,
            uiButtonId: 1,
            now: app.context.now(),
          });
        }),
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });

      await recordActivity();
      const recordRes = await app.inject({
        method: 'GET',
        url: '/api/v1/activity',
        headers,
      });
      expect(recordRes.statusCode).toBe(200);
      const recorded = ActivityResponseSchema.parse(recordRes.json());
      // ref: activitys.id=14 cond_param=10（device 解码真值，单次记 10 分）
      expect(recorded.score).toBe(10);
      expect(recorded.tasks.find((task) => task.id === '14')).toMatchObject({
        dailyCount: 1,
        dailyPoints: 10,
      });
      expect(recorded.rewardTracks.find((track) => track.id === '4')?.claimable).toBe(true);
      expect(recorded.chests.find((chest) => chest.id === '1')?.claimable).toBe(true);

      const staminaBefore = PlayerStateResponseSchema.parse(
        (await app.inject({ method: 'GET', url: '/api/v1/player/state', headers })).json(),
      ).player.stamina;
      const chestRes = await app.inject({
        method: 'POST',
        url: '/api/v1/quests/activity-chest/1/claim',
        headers,
        payload: {},
      });
      expect(chestRes.statusCode).toBe(200);
      const chestClaimed = ActivityClaimResponseSchema.parse(chestRes.json());
      // 原断言出处：硬编码 ACTIVITY_CHEST_REWARDS（COPPER 10000）→ 新断言出处：原版 quests.json id=69 + quest_rewards.json idquest=69 reward_type=11 param1=1（STAMINA×1）
      expect(chestClaimed.rewards).toEqual([{ type: 'STAMINA', amount: 1 }]);
      expect(chestClaimed.playerState.player.stamina).toBe(staminaBefore + 1);
      expect(chestClaimed.activity.chests.find((chest) => chest.id === '1')?.claimed).toBe(true);

      const duplicateChest = await app.inject({
        method: 'POST',
        url: '/api/v1/activity/chests/1/claim',
        headers,
        payload: {},
      });
      expect(duplicateChest.statusCode).toBe(409);

      const trackRes = await app.inject({
        method: 'POST',
        url: '/api/v1/activity/rewards/4/claim',
        headers,
        payload: {},
      });
      expect(trackRes.statusCode).toBe(200);
      const trackClaimed = ActivityClaimResponseSchema.parse(trackRes.json());
      expect(trackClaimed.rewards.length).toBeGreaterThan(0);
      const duplicateTrack = await app.inject({
        method: 'POST',
        url: '/api/v1/activity/rewards/4/claim',
        headers,
        payload: {},
      });
      expect(duplicateTrack.statusCode).toBe(409);

      // Five 10-point events hit exactly 50 (ref: activitys.id=14 cond_param=10) and unlock chest 2 (req 50).
      for (let index = 0; index < 4; index += 1) {
        await recordActivity();
      }
      const hundredRes = await app.inject({ method: 'GET', url: '/api/v1/activity', headers });
      const hundred = ActivityResponseSchema.parse(hundredRes.json());
      expect(hundred.score).toBe(50);
      expect(hundred.chests.find((chest) => chest.id === '2')?.claimable).toBe(true);
    } finally {
      await app.close();
    }
  });

  it('tracks 22 newbie quests and enforces title claim/equip prerequisites', async () => {
    let now = Date.UTC(2026, 11, 22, 10, 0, 0);
    const app = await createTestApp(() => now);
    try {
      const auth = await registerPlayer(app, 'wp5_newbie_title_tester');
      const headers = { authorization: `Bearer ${auth.token}` };

      const newbieRes = await app.inject({ method: 'GET', url: '/api/v1/newbie-quests', headers });
      const newbie = NewbieQuestsResponseSchema.parse(newbieRes.json());
      expect(newbie.quests).toHaveLength(22);
      expect(new Set(newbie.quests.map((quest) => quest.typeId)).size).toBeGreaterThanOrEqual(12);
      // ref: quests-parity.json newbieQuests id=2 → newbie_quest_type=2 → 装备武器
      expect(newbie.quests.find((quest) => quest.id === '2')?.typeName).toBe('装备武器');

      // ref: newbie_quests.json idnewbie_quest=17 → newbie_quest_type=10（主城建设），初始即有主城建筑可领
      const firstClaimable = newbie.quests.find((quest) => quest.id === '17');
      expect(firstClaimable?.claimable).toBe(true);

      const newbieClaimRes = await app.inject({
        method: 'POST',
        url: '/api/v1/newbie-quests/17/claim',
        headers,
        payload: {},
      });
      expect(newbieClaimRes.statusCode).toBe(200);
      const newbieClaim = NewbieQuestClaimResponseSchema.parse(newbieClaimRes.json());
      expect(newbieClaim.quest.claimed).toBe(true);
      expect(newbieClaim.rewards.length).toBeGreaterThan(0);

      const duplicateNewbie = await app.inject({
        method: 'POST',
        url: '/api/v1/newbie-quests',
        headers,
        payload: { questId: '17' },
      });
      expect(duplicateNewbie.statusCode).toBe(409);

      const titleRes = await app.inject({ method: 'GET', url: '/api/v1/titles', headers });
      const titleList = TitlesResponseSchema.parse(titleRes.json());
      expect(titleList.titles).toHaveLength(14);

      const earlyClaim = await app.inject({
        method: 'POST',
        url: '/api/v1/titles/1/claim',
        headers,
        payload: {},
      });
      expect(earlyClaim.statusCode).toBe(400);
      expect(earlyClaim.json().code).toBe('PREREQUISITE_NOT_MET');

      await app.context.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        await repos.arena.upsert({
          playerId: auth.playerId,
          rank: 1,
          defenseFormationJson: '[]',
          combatPower: 100,
          updatedAt: now,
        });
      });

      const claimTitleRes = await app.inject({
        method: 'POST',
        url: '/api/v1/titles/1/claim',
        headers,
        payload: {},
      });
      expect(claimTitleRes.statusCode).toBe(200);
      const claimedTitle = TitleClaimResponseSchema.parse(claimTitleRes.json());
      expect(claimedTitle.title.claimed).toBe(true);

      const equipRes = await app.inject({
        method: 'POST',
        url: '/api/v1/titles/1/equip',
        headers,
        payload: {},
      });
      expect(equipRes.statusCode).toBe(200);
      const equipped = TitlesResponseSchema.parse(equipRes.json());
      expect(equipped.equippedTitleId).toBe('1');
      expect(equipped.equippedTitleName).toBe('天下第一');

      await app.context.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        await repos.titles.renew(auth.playerId, 1, now - 2_592_000 * 1000);
        await repos.titles.equip(auth.playerId, 1, now);
      });
      const expiredRes = await app.inject({ method: 'GET', url: '/api/v1/titles', headers });
      expect(expiredRes.statusCode, expiredRes.body).toBe(200);
      const expired = TitlesResponseSchema.parse(expiredRes.json());
      expect(expired.equippedTitleId).toBeNull();
      expect(expired.titles[0]).toMatchObject({
        claimed: false,
        expired: true,
        equipped: false,
        claimable: true,
      });

      const expiredEquip = await app.inject({
        method: 'POST',
        url: '/api/v1/titles/1/equip',
        headers,
        payload: {},
      });
      expect(expiredEquip.statusCode).toBe(400);
      expect(expiredEquip.json().code).toBe('PREREQUISITE_NOT_MET');

      const renewRes = await app.inject({
        method: 'POST',
        url: '/api/v1/titles/1/claim',
        headers,
        payload: {},
      });
      expect(renewRes.statusCode).toBe(200);
      const renewed = TitleClaimResponseSchema.parse(renewRes.json());
      expect(renewed.title.claimed).toBe(true);
      expect(renewed.title.expired).toBe(false);
      expect(renewed.title.expiresAt).toBe(now + 2_592_000 * 1000);
    } finally {
      await app.close();
    }
  });
});

describe('Phase 9.5 WP6: mailbox, frozen attachments and idempotent claims', () => {
  it('supports send helper idempotency, inbox/read/claim/claim-all/clear-read with server ledger', async () => {
    const now = Date.UTC(2026, 11, 22, 10, 0, 0);
    const app = await createTestApp(() => now);
    try {
      const auth = await registerPlayer(app, 'wp6_mail_tester');
      const headers = { authorization: `Bearer ${auth.token}` };
      const before = (
        await app.inject({ method: 'GET', url: '/api/v1/player/state', headers })
      ).json() as { player: { copper: number; gold: number } };
      const attachments = [{ type: 'COPPER' as const, amount: 123 }];

      const firstMail = await app.context.db.withTransaction(async (tx) =>
        sendPlayerMail(createRepositories(tx), app.context.tables, {
          playerId: auth.playerId,
          senderName: '系统信使',
          category: 'REWARD',
          title: '每日奖励',
          body: '奖励已封装为附件快照',
          attachments,
          createdAt: now,
          expiresAt: now + 86_400_000,
          idempotencyKey: 'daily-reward-2026-12-22',
        }),
      );
      // Mutating the caller object must not alter the frozen stored attachment.
      attachments[0] = { type: 'COPPER', amount: 999 };

      const duplicateSend = await app.context.db.withTransaction(async (tx) =>
        sendPlayerMail(createRepositories(tx), app.context.tables, {
          playerId: auth.playerId,
          senderName: '系统信使',
          category: 'REWARD',
          title: '每日奖励',
          attachments: [{ type: 'COPPER', amount: 123 }],
          createdAt: now + 10,
          idempotencyKey: 'daily-reward-2026-12-22',
        }),
      );
      expect(duplicateSend.id).toBe(firstMail.id);

      await app.context.db.withTransaction(async (tx) =>
        sendPlayerMail(createRepositories(tx), app.context.tables, {
          playerId: auth.playerId,
          senderName: '活动执事',
          category: 'EVENT',
          title: '活动补发',
          attachments: [{ type: 'GOLD', amount: 5 }],
          createdAt: now + 20,
        }),
      );

      const listRes = await app.inject({ method: 'GET', url: '/api/v1/mails', headers });
      expect(listRes.statusCode).toBe(200);
      const list = MailListResponseSchema.parse(listRes.json());
      expect(list.total).toBe(2);
      expect(list.unreadCount).toBe(2);
      const mail = list.mails.find((item) => item.id === firstMail.id);
      expect(mail?.attachments).toEqual([{ type: 'COPPER', amount: 123 }]);

      const readRes = await app.inject({
        method: 'POST',
        url: `/api/v1/mails/${firstMail.id}/read`,
        headers,
        payload: {},
      });
      expect(readRes.statusCode).toBe(200);
      const read = MailActionResponseSchema.parse(readRes.json());
      expect(read.mail.isRead).toBe(true);
      expect(read.unreadCount).toBe(1);

      const claimRes = await app.inject({
        method: 'POST',
        url: `/api/v1/mails/${firstMail.id}/claim`,
        headers,
        payload: {},
      });
      expect(claimRes.statusCode).toBe(200);
      const claimed = MailClaimResponseSchema.parse(claimRes.json());
      expect(claimed.rewards).toEqual([{ type: 'COPPER', amount: 123 }]);
      expect(claimed.playerState.player.copper).toBe(before.player.copper + 123);
      expect(claimed.unreadCount).toBe(1);

      const duplicateClaim = await app.inject({
        method: 'POST',
        url: `/api/v1/mails/${firstMail.id}/claim`,
        headers,
        payload: {},
      });
      expect(duplicateClaim.statusCode).toBe(409);
      expect(duplicateClaim.json().code).toBe('EVENT_ALREADY_CLAIMED');

      const claimAllRes = await app.inject({
        method: 'POST',
        url: '/api/v1/mails/claim-all',
        headers,
        payload: {},
      });
      expect(claimAllRes.statusCode).toBe(200);
      const claimAll = MailClaimAllResponseSchema.parse(claimAllRes.json());
      expect(claimAll.claimedCount).toBe(1);
      expect(claimAll.rewards).toEqual([{ type: 'GOLD', amount: 5 }]);
      expect(claimAll.playerState.player.gold).toBe(before.player.gold + 5);
      expect(claimAll.unreadCount).toBe(0);

      const claimAllAgain = await app.inject({
        method: 'POST',
        url: '/api/v1/mails/claim-all',
        headers,
        payload: {},
      });
      expect(MailClaimAllResponseSchema.parse(claimAllAgain.json()).claimedCount).toBe(0);

      // A read mail with an unclaimed attachment must survive clear-read.
      const protectedMail = await app.context.db.withTransaction(async (tx) =>
        sendPlayerMail(createRepositories(tx), app.context.tables, {
          playerId: auth.playerId,
          title: '未领附件',
          attachments: [{ type: 'SPIRIT', amount: 7 }],
          createdAt: now + 30,
        }),
      );
      await app.inject({
        method: 'POST',
        url: `/api/v1/mails/${protectedMail.id}/read`,
        headers,
        payload: {},
      });

      const clearRes = await app.inject({
        method: 'DELETE',
        url: '/api/v1/mails/clear-read',
        headers,
      });
      expect(clearRes.statusCode).toBe(200);
      const cleared = MailClearReadResponseSchema.parse(clearRes.json());
      expect(cleared.deletedCount).toBe(2);

      const remaining = MailListResponseSchema.parse(
        (await app.inject({ method: 'GET', url: '/api/v1/mails', headers })).json(),
      );
      expect(remaining.total).toBe(1);
      expect(remaining.mails[0]?.id).toBe(protectedMail.id);

      const ledger = await app.context.db.withTransaction(async (tx) =>
        createRepositories(tx).rewardLedger.listByPlayer(auth.playerId),
      );
      expect(ledger.filter((entry) => entry.sourceType === 'MAIL')).toHaveLength(2);
    } finally {
      await app.close();
    }
  });
});
