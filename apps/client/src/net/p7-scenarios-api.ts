/**
 * Phase 7 WT-1：原版 919 段剧情只读拉取与进度记录客户端接口。
 *
 * 合并提醒：若已将 `p7-scenarios.schema.ts` 纳入 `packages/shared/src/index.ts` 统一导出，
 * 可将下方 Schema 导入路径收拢为 `'@js/shared'`。
 */
import { apiRequest } from './http';
import {
  ChapterScenariosResponseSchema,
  ScenarioMarkReadResponseSchema,
  ScenarioProgressListResponseSchema,
  ScenarioSummaryResponseSchema,
  StageScenariosResponseSchema,
  type ChapterScenariosResponse,
  type ScenarioCategory,
  type ScenarioMarkReadResponse,
  type ScenarioProgressListResponse,
  type ScenarioSummaryResponse,
  type ScenarioTrigger,
  type StageScenariosResponse,
} from '../../../../packages/shared/src/schemas/p7-scenarios.schema';

export interface StageScenariosQuery {
  trigger?: ScenarioTrigger;
  category?: ScenarioCategory;
  includeFailure?: boolean;
}

function buildQueryString(query?: StageScenariosQuery): string {
  if (!query) return '';
  const params = new URLSearchParams();
  if (query.trigger) params.set('trigger', query.trigger);
  if (query.category) params.set('category', query.category);
  if (query.includeFailure !== undefined) {
    params.set('includeFailure', String(query.includeFailure));
  }
  const encoded = params.toString();
  return encoded ? `?${encoded}` : '';
}

export const p7ScenariosApi = {
  summary: (): Promise<ScenarioSummaryResponse> =>
    apiRequest('/p7/scenarios/summary', {
      schema: ScenarioSummaryResponseSchema,
      auth: true,
      silentError: true,
    }),

  getChapter: (chapter: number, query?: StageScenariosQuery): Promise<ChapterScenariosResponse> =>
    apiRequest(`/p7/scenarios/chapters/${chapter}${buildQueryString(query)}`, {
      schema: ChapterScenariosResponseSchema,
      auth: true,
      silentError: true,
    }),

  getStage: (stageId: string, query?: StageScenariosQuery): Promise<StageScenariosResponse> =>
    apiRequest(`/p7/scenarios/stages/${encodeURIComponent(stageId)}${buildQueryString(query)}`, {
      schema: StageScenariosResponseSchema,
      auth: true,
      silentError: true,
    }),

  listProgress: (): Promise<ScenarioProgressListResponse> =>
    apiRequest('/p7/scenarios/progress', {
      schema: ScenarioProgressListResponseSchema,
    }),

  markRead: (scenarioId: string, skipped = false): Promise<ScenarioMarkReadResponse> =>
    apiRequest('/p7/scenarios/progress', {
      method: 'POST',
      body: { scenarioId, skipped },
      schema: ScenarioMarkReadResponseSchema,
      silentError: true,
    }),
};
