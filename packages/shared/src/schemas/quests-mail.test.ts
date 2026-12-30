import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  ACTIVITY_CHEST_SCORE_CAP,
  QuestsParityFileSchema,
  activityLevelRate,
  emergencyWindow,
  newbieQuestTarget,
  questPeriodKey,
  questTargetFromCondition,
  scaleActivityReward,
  utcWeekKey,
} from '../index.js';

const here = dirname(fileURLToPath(import.meta.url));
const seedDir = resolve(here, '../../../../data/tables/seed');

describe('WP5 quests parity seed and deterministic clocks', () => {
  it('validates all 15 original tables and exact row counts', () => {
    const raw = JSON.parse(readFileSync(resolve(seedDir, 'quests-parity.json'), 'utf8')) as unknown;
    const parsed = QuestsParityFileSchema.parse(raw);
    expect(parsed.quests).toHaveLength(159);
    expect(parsed.questTypes).toHaveLength(8);
    expect(parsed.questRewards).toHaveLength(166);
    expect(parsed.questConditionTypes).toHaveLength(63);
    expect(parsed.questRefreshTypes).toHaveLength(12);
    expect(parsed.questRequireTypes).toHaveLength(3);
    expect(parsed.newbieQuests).toHaveLength(22);
    expect(parsed.newbieQuestTypes).toHaveLength(12);
    expect(parsed.activitys).toHaveLength(24);
    expect(parsed.activityQuestTemplates).toHaveLength(21);
    expect(parsed.activityRanks).toHaveLength(4);
    expect(parsed.activityRewards).toHaveLength(6);
    expect(parsed.activityRewardRates).toHaveLength(110);
    expect(parsed.activityTreasures).toHaveLength(6);
    expect(parsed.achievements).toHaveLength(14);
  });

  it('uses original emergency windows and Tuesday weekly resets', () => {
    const beforeFirst = Date.UTC(2026, 11, 22, 7, 59, 59);
    const first = emergencyWindow(beforeFirst);
    expect(first.endsAt).toBe(Date.UTC(2026, 11, 22, 8, 0, 0));
    expect(first.key).toBe('2026-12-21:21');

    const midday = emergencyWindow(Date.UTC(2026, 11, 22, 13, 0, 0));
    expect(midday.key).toBe('2026-12-22:12');
    expect(midday.endsAt).toBe(Date.UTC(2026, 11, 22, 17, 0, 0));

    const evening = emergencyWindow(Date.UTC(2026, 11, 22, 22, 0, 0));
    expect(evening.key).toBe('2026-12-22:21');
    expect(evening.endsAt).toBe(Date.UTC(2026, 11, 23, 8, 0, 0));

    // 2026-12-22 is Tuesday; Monday still belongs to the previous Tuesday reset.
    expect(utcWeekKey(Date.UTC(2026, 11, 22, 1, 0, 0))).toBe('W:2026-12-22');
    expect(utcWeekKey(Date.UTC(2026, 11, 21, 23, 0, 0))).toBe('W:2026-12-15');
  });

  it('maps refresh types, quest targets and activity level curves', () => {
    const now = Date.UTC(2026, 11, 22, 10, 0, 0);
    expect(questPeriodKey(1, { id: 1, name: 'never_refresh' }, now)).toBe('ONCE');
    expect(questPeriodKey(2, { id: 2, name: 'emergency' }, now)).toBe('2026-12-22:08');
    expect(questPeriodKey(4, { id: 6, name: 'always' }, now)).toBe('2026-12-22');

    // ref: 已解码种子 quests-parity.json 的 condition_param1 为真值（如任务 2006 = 1000），目标值不再 /2。
    expect(questTargetFromCondition(20)).toBe(20);
    expect(questTargetFromCondition(2)).toBe(2);
    expect(questTargetFromCondition(undefined)).toBe(1);
    expect(newbieQuestTarget({ newbie_quest_type: 7, param0: 52 })).toBe(52);
    expect(newbieQuestTarget({ newbie_quest_type: 2, param0: 99 })).toBe(1);

    // ref: device/activity_rewardrates.json（1..14 级 rate=100）、device/activity_ranks.json（max=100）
    // & ActivityUI.cs:323-325（num2 = num2 * rate / 100）
    const rates = [
      { id: 1, rate: 100 },
      { id: 50, rate: 200 },
      { id: 110, rate: 600 },
    ];
    expect(activityLevelRate(1, rates)).toBe(100);
    expect(activityLevelRate(50, rates)).toBe(200);
    expect(activityLevelRate(999, rates)).toBe(600);
    expect(scaleActivityReward(20000, 100)).toBe(20000);
    expect(scaleActivityReward(20000, 300)).toBe(60000);
    expect(ACTIVITY_CHEST_SCORE_CAP).toBe(100);
  });
});
