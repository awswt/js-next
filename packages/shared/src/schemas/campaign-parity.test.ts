import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  CAMPAIGN_CONDITION_KINDS,
  CampaignParityFileSchema,
  ItemTableFileSchema,
  StageTableFileSchema,
} from '../index.js';

const here = dirname(fileURLToPath(import.meta.url));
const SEED_DIR = resolve(here, '../../../../data/tables/seed');

function readSeed(name: string): unknown {
  return JSON.parse(readFileSync(resolve(SEED_DIR, name), 'utf8')) as unknown;
}

describe('campaign-parity.json：WP1/WP2 原版战绩真源', () => {
  const parity = CampaignParityFileSchema.parse(readSeed('campaign-parity.json'));
  const items = ItemTableFileSchema.parse(readSeed('items.json'));
  const stages = StageTableFileSchema.parse(readSeed('stages.json'));

  it('精确覆盖 35 星级档位 / 16 宝箱 / 40 掉落 / 15 首杀悬赏 / 473 条件 / 5 条件类型', () => {
    expect(parity.starAwards).toHaveLength(35);
    expect(parity.chests).toHaveLength(16);
    expect(parity.chestDrops).toHaveLength(40);
    expect(parity.bounties).toHaveLength(15);
    expect(parity.specialConditions).toHaveLength(473);
    expect(parity.conditionTypes).toHaveLength(5);
    expect(parity.counts).toEqual({
      starAwards: 35,
      chests: 16,
      chestDrops: 40,
      bounties: 15,
      conditionTypes: 5,
      specialConditions: 473,
      equipmentMappings: parity.equipmentMappings.length,
    });
  });

  it('35 档累计星级严格按 60★ 步进至 2100★，强化石与装备碎片交替', () => {
    expect(parity.starAwards.map((award) => award.sourceId)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25,
      26, 27, 28, 29, 30, 31, 32, 33, 34, 36,
    ]);
    expect(parity.starAwards.map((award) => award.needStars)).toEqual(
      Array.from({ length: 35 }, (_, index) => (index + 1) * 60),
    );
    for (const award of parity.starAwards) {
      expect(award.reward.type).toBe('ITEM');
      if ((award.needStars / 60) % 2 === 1) {
        expect(award.sourceType).toBe('强化石');
        expect(award.reward.itemId).toBe('item_mat_enhance_stone');
      } else {
        expect(award.sourceType).toBe('装备');
        expect(award.reward.itemId).toMatch(/^item_orig_main_\d+$/);
        expect(award.originalParam).not.toBeNull();
      }
    }
  });

  it('39 个原版装备 ID 显式映射并全部命中 items.json，宝箱只使用 3 类已收录 treasure_type', () => {
    expect(parity.equipmentMappings).toHaveLength(39);
    const itemIds = new Set(items.map((item) => item.id));
    const mappingByEquipmentId = new Map(
      parity.equipmentMappings.map((row) => [row.originalEquipmentId, row]),
    );
    for (const mapping of parity.equipmentMappings) {
      expect(itemIds.has(mapping.itemId), `${mapping.originalEquipmentId} -> ${mapping.itemId}`).toBe(true);
      expect(items.find((item) => item.id === mapping.itemId)?.category).toBe('EQUIPMENT');
    }
    const starEquipmentIds = new Set(
      parity.starAwards
        .map((award) => award.originalParam)
        .filter((id): id is number => id !== null),
    );
    expect(starEquipmentIds).toHaveLength(17);
    for (const equipmentId of starEquipmentIds) {
      expect(mappingByEquipmentId.get(equipmentId)?.usedBy).toContain('starAward');
    }
    expect(new Set(parity.chestDrops.map((drop) => drop.treasureType))).toEqual(new Set([3, 4, 9]));
    for (const drop of parity.chestDrops) {
      expect([3, 4, 9]).toContain(drop.treasureType);
      if (drop.reward.type === 'ITEM') {
        expect(itemIds.has(drop.reward.itemId!)).toBe(true);
      }
    }
  });

  it('473 条特殊条件保留原始坐标，5 类条件各有可玩绑定且关卡真实存在', () => {
    const stageIds = new Set(stages.map((stage) => stage.id));
    expect(parity.conditionTypes.map((row) => row.id)).toEqual([0, 1, 2, 3, 4]);
    expect(parity.conditionTypes.map((row) => row.kind)).toEqual([...CAMPAIGN_CONDITION_KINDS]);
    expect(new Set(parity.specialConditions.map((row) => row.kind))).toEqual(
      new Set(CAMPAIGN_CONDITION_KINDS),
    );
    expect(new Set(parity.specialConditions.map((row) => row.sourceId)).size).toBe(473);
    expect(new Set(parity.specialConditions.map((row) => row.campaignId)).size).toBeGreaterThan(100);
    for (const condition of parity.specialConditions) {
      expect(condition.campaignId).toBeGreaterThanOrEqual(214);
      if (condition.stageId !== null) {
        expect(stageIds.has(condition.stageId)).toBe(true);
      }
    }
    const bound = parity.specialConditions.filter((row) => row.stageId !== null);
    expect(bound).toHaveLength(5);
    expect(new Set(bound.map((row) => row.kind))).toEqual(new Set(CAMPAIGN_CONDITION_KINDS));
  });

  it('每条赏金都指向存在的关卡，且章节分布包含 1 与 27-36 封神段', () => {
    const stageIds = new Set(stages.map((stage) => stage.id));
    for (const bounty of parity.bounties) {
      expect(stageIds.has(bounty.stageId)).toBe(true);
      expect(bounty.reward.amount).toBeGreaterThan(0);
    }
    const chapters = new Set(parity.bounties.map((bounty) => bounty.chapter));
    expect(chapters.has(1)).toBe(true);
    expect([...chapters].some((chapter) => chapter >= 27 && chapter <= 36)).toBe(true);
  });
});
