import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { HeroTableFileSchema, StageTableFileSchema } from './tables.schema.js';
import {
  ScenarioFileSchema,
  formatScenarioText,
  resolveScenarioSpeakerLabel,
  selectAutoPlayScenarios,
  type ScenarioTable,
} from './p7-scenarios.schema.js';

const here = dirname(fileURLToPath(import.meta.url));
const SEED_DIR = resolve(here, '../../../../data/tables/seed');

function loadJson(name: string): unknown {
  return JSON.parse(readFileSync(resolve(SEED_DIR, name), 'utf8'));
}

const scenarios: ScenarioTable = ScenarioFileSchema.parse(loadJson('p7-scenarios.json'));
const stages = StageTableFileSchema.parse(loadJson('stages.json'));
const heroes = HeroTableFileSchema.parse(loadJson('heroes.json'));

describe('data/tables/seed/p7-scenarios.json 校验与外键完整性', () => {
  it('完整提取原版 919 段剧情与 4,245 条对白并 100% 通过 Zod Schema', () => {
    expect(scenarios).toHaveLength(919);
    const totalLines = scenarios.reduce((sum, item) => sum + item.lines.length, 0);
    expect(totalLines).toBe(4245);
  });

  it('id 与 rawId 全局唯一，且覆盖全部 75 章', () => {
    const seenIds = new Set<string>();
    const seenRawIds = new Set<number>();
    const coveredChapters = new Set<number>();

    for (const row of scenarios) {
      expect(seenIds.has(row.id), `重复 id: ${row.id}`).toBe(false);
      expect(seenRawIds.has(row.rawId), `重复 rawId: ${row.rawId}`).toBe(false);
      seenIds.add(row.id);
      seenRawIds.add(row.rawId);
      coveredChapters.add(row.chapter);
    }

    expect(coveredChapters.size).toBe(75);
    for (let ch = 1; ch <= 75; ch += 1) {
      expect(coveredChapters.has(ch), `缺少第 ${ch} 章剧情`).toBe(true);
    }
  });

  it('stageId 与 heroId 外键 100% 闭合于 stages.json / heroes.json', () => {
    const stageById = new Map(stages.map((s) => [s.id, s]));
    const heroIds = new Set(heroes.map((h) => h.id));

    for (const row of scenarios) {
      const stage = stageById.get(row.stageId);
      expect(stage, `${row.id} 引用了不存在的关卡 ${row.stageId}`).toBeDefined();
      expect(row.chapter, `${row.id} chapter 与 stage.chapter 不一致`).toBe(stage?.chapter);

      for (const line of row.lines) {
        if (line.heroId !== undefined) {
          expect(heroIds.has(line.heroId), `${row.id} 引用了不存在的武将 ${line.heroId}`).toBe(true);
        }
      }
    }
  });

  it('所有对白文本已完成富文本清洗，无 #c= / #me / CR 控制符残留', () => {
    for (const row of scenarios) {
      for (const line of row.lines) {
        expect(line.text.length).toBeGreaterThan(0);
        expect(line.text).not.toMatch(/#c=/i);
        expect(line.text).not.toContain('#me');
        expect(line.text).not.toContain('\r');
        expect(line.text).not.toContain('#');
      }
    }
  });

  it('纯辅助函数正确替换主角名与筛选战前/战后自动触发片段', () => {
    expect(formatScenarioText('{player}，欢迎来到洞天。', '天命云策')).toBe('天命云策，欢迎来到洞天。');
    expect(resolveScenarioSpeakerLabel({ speakerKind: 'PLAYER', speakerName: '{player}' }, '赵云')).toBe('赵云');

    const stage11 = scenarios.filter((s) => s.stageId === 'stage_1_1');
    const pre = selectAutoPlayScenarios(stage11, 'PRE_BATTLE');
    const post = selectAutoPlayScenarios(stage11, 'POST_BATTLE');
    expect(pre.length).toBeGreaterThan(0);
    expect(post.length).toBeGreaterThan(0);
    expect(pre.every((s) => s.trigger === 'PRE_BATTLE' && s.rawTrigger !== 'failure')).toBe(true);
    expect(post.every((s) => s.trigger === 'POST_BATTLE' && s.rawTrigger !== 'failure')).toBe(true);
    expect(pre[0]?.category).toBe('PROLOGUE');
  });
});
