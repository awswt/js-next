/**
 * Wave M0-04 静态守卫：quests-parity.json 全部 159 条任务的 condition_type（及 ct=66 子参数）
 * 必须各自存在明确的快照推导或埋点消费点，禁止 0 消费死任务。
 * 证据：原版 quests 表 159 行、quest_condition_types（3=campaign_battle_win, 2/5/6/7=cost_*, 66=tutorial）。
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

interface ParityQuest {
  id: number;
  condition_type: number;
  condition_param0?: number;
  condition_param1?: number;
}

const repoRoot = fileURLToPath(new URL('../../../../', import.meta.url));
const parity = JSON.parse(
  readFileSync(path.join(repoRoot, 'data/tables/seed/quests-parity.json'), 'utf8'),
) as { quests: ParityQuest[] };
const srcRoot = fileURLToPath(new URL('../', import.meta.url));

function collectSourceFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry === '__tests__') continue;
      collectSourceFiles(full, acc);
      continue;
    }
    if (entry.endsWith('.ts') && !entry.endsWith('.test.ts')) acc.push(full);
  }
  return acc;
}

const sourceFiles = collectSourceFiles(srcRoot);
const sourceText = sourceFiles.map((file) => readFileSync(file, 'utf8')).join('\n');
const questsSource = readFileSync(path.join(srcRoot, 'services/quests.ts'), 'utf8');

function derivedConditionTypes(): Set<number> {
  const start = questsSource.indexOf('function deriveQuestProgress(');
  if (start < 0) throw new Error('deriveQuestProgress not found');
  const rest = questsSource.slice(start + 10);
  const endCandidates = [rest.indexOf('\nfunction '), rest.indexOf('\nexport ')].filter((n) => n >= 0);
  const end = endCandidates.length > 0 ? Math.min(...endCandidates) : rest.length;
  const body = rest.slice(0, end);
  const types = new Set<number>();
  for (const match of body.matchAll(/case\s+(\d+)\s*:/g)) types.add(Number(match[1]));
  return types;
}

function eventConditionTypes(): Set<number> {
  const types = new Set<number>();
  for (const match of sourceText.matchAll(/conditionType:\s*(\d+)/g)) types.add(Number(match[1]));
  for (const match of sourceText.matchAll(/conditionTypes:\s*\[([^\]]*)\]/g)) {
    for (const part of match[1]!.matchAll(/\d+/g)) types.add(Number(part[0]));
  }
  return types;
}

function tutorialQuestIds(): Set<number> {
  const ids = new Set<number>();
  for (const match of sourceText.matchAll(/conditionType:\s*66\b[^}]*?questIds:\s*\[([^\]]*)\]/g)) {
    for (const part of match[1]!.matchAll(/\d+/g)) ids.add(Number(part[0]));
  }
  return ids;
}

describe('M0-04 quests-parity 全量消费点静态守卫（TD-SRV-057）', () => {
  it('159 条任务每条 condition_type 均存在快照推导或埋点消费点，ct=66 按 questIds 精准消费', () => {
    // ref: data/tables/seed/quests-parity.json counts.quests=159（原版 quests 表 159 行）
    expect(parity.quests.length).toBe(159);
    const derived = derivedConditionTypes();
    const events = eventConditionTypes();
    const tutorialIds = tutorialQuestIds();
    const missing: string[] = [];
    for (const quest of parity.quests) {
      if (quest.condition_type === 66) {
        // ref: quest_condition_types id=66 tutorial param0_name=tutorial_id；6 条 ct=66 任务 condition_param0=1 且以各自 questId 精准区分
        if (!tutorialIds.has(quest.id)) missing.push(`${quest.id}(ct=66 tutorial_id=${quest.condition_param0})`);
        continue;
      }
      if (!derived.has(quest.condition_type) && !events.has(quest.condition_type)) {
        missing.push(`${quest.id}(ct=${quest.condition_type})`);
      }
    }
    expect(missing, `0 消费死任务: ${missing.join(', ')}`).toEqual([]);
  });

  it('ct=3 与 ct=27 拆分独立处理；ct=2/5/6/7 捐献埋点与 /quests/:id/donate 入口存在', () => {
    const derived = derivedConditionTypes();
    const events = eventConditionTypes();
    // ref: quest_condition_types id=3 campaign_battle_win（原版战役+节点判定）；id=27 campaign_battle 事件计数
    expect(derived.has(3)).toBe(true);
    expect(derived.has(27)).toBe(true);
    expect(/case\s+3\s*:\s*case\s+27\s*:/.test(questsSource)).toBe(false);
    // ref: quest_condition_types id=2 cost_money / 5 cost_relic / 6 cost_gem / 7 cost_mana，由 donateQuest 显式分派埋点
    for (const type of [2, 5, 6, 7]) expect(events.has(type), `ct=${type} 无埋点消费点`).toBe(true);
    expect(questsSource).toMatch(/export async function donateQuest\(/);
    expect(sourceText).toContain('/quests/:id/donate');
  });
});
