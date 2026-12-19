/**
 * Phase 7 WT-1：原版 919 段主线/外传剧情与 4,245 条对白的 Zod Schema（单一数据源）。
 *
 * - 数据源文件：`data/tables/seed/p7-scenarios.json`（由 `tools/extractor/extract_p7_scenarios.py` 生成）
 * - 架构红线：纯 TypeScript + Zod，零运行期环境依赖（严禁引入 fs / node:* / window 等模块）。
 */
import { z } from 'zod';
import { FACTIONS, type Faction } from '../types/enums.js';

export const SCENARIO_TRIGGERS = ['PRE_BATTLE', 'POST_BATTLE'] as const;
export type ScenarioTrigger = (typeof SCENARIO_TRIGGERS)[number];

export const SCENARIO_RAW_TRIGGERS = [
  'visible',
  'clickf',
  'attackf',
  'victoryf',
  'failure',
  'system',
  'prologue',
  'city',
  'levelup',
  'chest',
] as const;
export type ScenarioRawTrigger = (typeof SCENARIO_RAW_TRIGGERS)[number];

export const SCENARIO_CATEGORIES = [
  'PROLOGUE',
  'MAIN',
  'SIDE_STORY',
  'EVENT',
  'TUTORIAL',
] as const;
export type ScenarioCategory = (typeof SCENARIO_CATEGORIES)[number];

export const SCENARIO_SIDES = ['LEFT', 'RIGHT'] as const;
export type ScenarioSide = (typeof SCENARIO_SIDES)[number];

export const SCENARIO_SPEAKER_KINDS = [
  'HERO',
  'PLAYER',
  'SYSTEM',
  'NARRATOR',
] as const;
export type ScenarioSpeakerKind = (typeof SCENARIO_SPEAKER_KINDS)[number];

const IdSchema = z.string().min(1);
const PositiveInt = z.number().int().positive();
const NonNegativeInt = z.number().int().min(0);

/** 单条对白记录 */
export const ScenarioLineSchema = z.object({
  /** 段落内对白序号（0..N-1） */
  index: NonNegativeInt,
  /** 说话人类型 */
  speakerKind: z.enum(SCENARIO_SPEAKER_KINDS),
  /** 说话人名称（含 `{player}` 占位符，渲染时替换为玩家主角名） */
  speakerName: z.string().min(1).max(32),
  /** 关联 `heroes.json` 主键（缺失时表示旁白或系统） */
  heroId: IdSchema.optional(),
  /** 阵营主题色归属 */
  faction: z.enum(FACTIONS),
  /** 立绘站位（原版 layout 2=LEFT, 4=RIGHT） */
  side: z.enum(SCENARIO_SIDES),
  /** 清洗后的纯净对白文案（已剥离 #c=XXXXXX 颜色码，保留 `{player}` 占位符） */
  text: z.string().min(1).max(500),
});
export type ScenarioLine = z.infer<typeof ScenarioLineSchema>;

/** 单段剧情记录 */
export const ScenarioEntrySchema = z.object({
  /** 规范主键，形如 `scen_18` */
  id: IdSchema,
  /** 原版 `scenarios.id` */
  rawId: PositiveInt,
  /** 映射后的章节号（1..75） */
  chapter: z.number().int().min(1).max(75),
  /** 映射后的关卡 ID（引用 `stages.json`，如 `stage_1_1`） */
  stageId: IdSchema,
  /** 归一化触发时机（战前 / 战后） */
  trigger: z.enum(SCENARIO_TRIGGERS),
  /** 原版细粒度触发类型 */
  rawTrigger: z.enum(SCENARIO_RAW_TRIGGERS),
  /** 剧情分类 */
  category: z.enum(SCENARIO_CATEGORIES),
  /** 剧情标题或所属战役名 */
  title: z.string().min(1).max(64),
  /** 原版所属战役 ID（如有） */
  sourceCampaignId: PositiveInt.optional(),
  /** 原版所属战役名称（如有） */
  sourceCampaignName: z.string().min(1).max(64).optional(),
  /** 同关卡同触发点内的排序权重 */
  order: NonNegativeInt,
  /** 对白序列（至少 1 条） */
  lines: z.array(ScenarioLineSchema).min(1),
});
export type ScenarioEntry = z.infer<typeof ScenarioEntrySchema>;

/** 整表文件校验 Schema */
export const ScenarioFileSchema = z
  .array(ScenarioEntrySchema)
  .min(1)
  .superRefine((rows, ctx) => {
    const seenIds = new Set<string>();
    const seenRawIds = new Set<number>();
    rows.forEach((row, idx) => {
      if (seenIds.has(row.id)) {
        ctx.addIssue({
          code: 'custom',
          path: [idx, 'id'],
          message: `存在重复剧情 id: ${row.id}`,
        });
      }
      seenIds.add(row.id);
      if (seenRawIds.has(row.rawId)) {
        ctx.addIssue({
          code: 'custom',
          path: [idx, 'rawId'],
          message: `存在重复原版 rawId: ${row.rawId}`,
        });
      }
      seenRawIds.add(row.rawId);
      row.lines.forEach((line, lineIdx) => {
        if (line.index !== lineIdx) {
          ctx.addIssue({
            code: 'custom',
            path: [idx, 'lines', lineIdx, 'index'],
            message: `对白 index 必须从 0 连续递增（期望 ${lineIdx}，实际 ${line.index}）`,
          });
        }
      });
    });
  });
export type ScenarioTable = z.infer<typeof ScenarioFileSchema>;

/* -------------------------------------------------------------------------- */
/* API 协议 Schema                                                             */
/* -------------------------------------------------------------------------- */

export const ScenarioChapterParamsSchema = z.object({
  chapter: z.coerce.number().int().min(1).max(75),
});

export const ScenarioStageParamsSchema = z.object({
  stageId: z.string().min(1).max(64),
});

export const ScenarioFilterQuerySchema = z.object({
  trigger: z.enum(SCENARIO_TRIGGERS).optional(),
  category: z.enum(SCENARIO_CATEGORIES).optional(),
  includeFailure: z.coerce.boolean().optional(),
});

export const ScenarioProgressRecordSchema = z.object({
  scenarioId: IdSchema,
  stageId: IdSchema,
  trigger: z.enum(SCENARIO_TRIGGERS),
  skipped: z.boolean(),
  readAt: NonNegativeInt,
});
export type ScenarioProgressRecord = z.infer<typeof ScenarioProgressRecordSchema>;

export const StageScenariosResponseSchema = z.object({
  stageId: IdSchema,
  chapter: z.number().int().min(1).max(75),
  preBattle: z.array(ScenarioEntrySchema),
  postBattle: z.array(ScenarioEntrySchema),
  all: z.array(ScenarioEntrySchema),
  viewedScenarioIds: z.array(IdSchema),
});
export type StageScenariosResponse = z.infer<typeof StageScenariosResponseSchema>;

export const ChapterScenariosResponseSchema = z.object({
  chapter: z.number().int().min(1).max(75),
  totalScenarios: NonNegativeInt,
  totalLines: NonNegativeInt,
  scenarios: z.array(ScenarioEntrySchema),
  viewedScenarioIds: z.array(IdSchema),
});
export type ChapterScenariosResponse = z.infer<typeof ChapterScenariosResponseSchema>;

export const ScenarioSummaryResponseSchema = z.object({
  totalScenarios: NonNegativeInt,
  totalLines: NonNegativeInt,
  chaptersCovered: NonNegativeInt,
  chapters: z.array(
    z.object({
      chapter: z.number().int().min(1).max(75),
      scenarioCount: NonNegativeInt,
      lineCount: NonNegativeInt,
    }),
  ),
  viewedScenarioIds: z.array(IdSchema),
});
export type ScenarioSummaryResponse = z.infer<typeof ScenarioSummaryResponseSchema>;

export const ScenarioMarkReadRequestSchema = z.object({
  scenarioId: IdSchema,
  skipped: z.boolean().default(false),
});
export type ScenarioMarkReadRequest = z.infer<typeof ScenarioMarkReadRequestSchema>;

export const ScenarioProgressListResponseSchema = z.object({
  records: z.array(ScenarioProgressRecordSchema),
  viewedScenarioIds: z.array(IdSchema),
});
export type ScenarioProgressListResponse = z.infer<typeof ScenarioProgressListResponseSchema>;

export const ScenarioMarkReadResponseSchema = z.object({
  record: ScenarioProgressRecordSchema,
  viewedScenarioIds: z.array(IdSchema),
});
export type ScenarioMarkReadResponse = z.infer<typeof ScenarioMarkReadResponseSchema>;

/* -------------------------------------------------------------------------- */
/* 纯辅助函数                                                                  */
/* -------------------------------------------------------------------------- */

/** 将清洗后对白中的 `{player}` 占位符替换为当前主角名称 */
export function formatScenarioText(text: string, playerName = '云策'): string {
  const safeName = playerName.trim() || '云策';
  return text.replaceAll('{player}', safeName);
}

/** 根据阵营与说话人归属生成紧凑显示名牌标签 */
export function resolveScenarioSpeakerLabel(
  line: Pick<ScenarioLine, 'speakerKind' | 'speakerName'>,
  playerName = '云策',
): string {
  if (line.speakerKind === 'PLAYER' || line.speakerName === '{player}') {
    return playerName.trim() || '云策';
  }
  return formatScenarioText(line.speakerName, playerName);
}

/**
 * 筛选用于实战前/战后自动演绎的主线剧情：
 * 默认排除 `failure` 战败提示，保留按 order 排列的有效对白段。
 */
export function selectAutoPlayScenarios(
  scenarios: readonly ScenarioEntry[],
  trigger: ScenarioTrigger,
  options: { includeFailure?: boolean } = {},
): ScenarioEntry[] {
  const includeFailure = options.includeFailure ?? false;
  return scenarios
    .filter((entry) => entry.trigger === trigger)
    .filter((entry) => includeFailure || entry.rawTrigger !== 'failure')
    .slice()
    .sort((a, b) => a.order - b.order || a.rawId - b.rawId);
}

export function getFactionDisplayName(faction: Faction): string {
  switch (faction) {
    case 'SHEN':
      return '神域';
    case 'SHU':
      return '蜀汉';
    case 'WEI':
      return '曹魏';
    case 'WU':
      return '东吴';
    case 'QUN':
      return '群雄';
  }
}
