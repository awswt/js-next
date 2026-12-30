import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  P97_MONETIZATION_TABLE_COUNTS,
  P97MonetizationSeedSchema,
  resolveTreasureReward,
} from '../index.js';

const here = dirname(fileURLToPath(import.meta.url));
const seedPath = resolve(
  here,
  '../../../../data/tables/seed/p97-monetization-events.json',
);
const raw: unknown = JSON.parse(readFileSync(seedPath, 'utf8'));

describe('P9.7 WP18 29 张商业化表提取契约', () => {
  it('29 表 885 行全部通过严格 Zod 校验', () => {
    const seed = P97MonetizationSeedSchema.parse(raw);
    expect(Object.keys(seed.tables)).toHaveLength(29);
    expect(seed.meta.tableCount).toBe(29);
    expect(seed.meta.rowTotal).toBe(885);
    expect(seed.meta.tableCounts).toEqual(P97_MONETIZATION_TABLE_COUNTS);
    expect(
      Object.values(seed.tables).reduce((sum, rows) => sum + rows.length, 0),
    ).toBe(885);
  });

  it('关键大表与扩展资源号完整保留', () => {
    const seed = P97MonetizationSeedSchema.parse(raw);
    expect(seed.tables.first_recharge_awards).toHaveLength(9);
    expect(seed.tables.first_recharge_award_news).toHaveLength(9);
    expect(seed.tables.fund_returns).toHaveLength(32);
    expect(seed.tables.gift_template_bonuss).toHaveLength(107);
    expect(seed.tables.recharge_activity_packages).toHaveLength(195);
    expect(seed.tables.cost_times_templates).toHaveLength(108);
    expect(seed.tables.groupon_new_templates).toHaveLength(40);
    expect(seed.tables.lottery_event_type_chances).toHaveLength(4);

    const referencedTypes = new Set<number>();
    const visit = (value: unknown): void => {
      if (Array.isArray(value)) {
        for (const item of value) visit(item);
        return;
      }
      if (!value || typeof value !== 'object') return;
      for (const [key, child] of Object.entries(value)) {
        if (
          (key.includes('treasure') && key.includes('type')) ||
          key === 'award_type'
        ) {
          // ref: extracted/tables/device 已解码原表用 -1 作为空槽位哨兵（first_recharge_awards / lottery_event_type_chances），非真实宝物类型
          if (typeof child === 'number' && child >= 0) referencedTypes.add(child);
        } else {
          visit(child);
        }
      }
    };
    visit(seed.tables);
    // ref: treasure_types.json id=91 god_list_element 需 param0（元素类型）才能入账；其余类型无 param0 约束
    const unmapped = [...referencedTypes].filter((type) =>
      type === 91 ? !resolveTreasureReward(type, 1, 1).ok : !resolveTreasureReward(type, 1).ok,
    );
    expect(unmapped).toEqual([]);
  });
});
