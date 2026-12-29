/**
 * 阶段 7 · 70 全服战报管理 客户端 API 封装。
 * ref: PHASE-7-TASK-LIST §四 T7-C1 7. 前端实现 A
 */
import {
  EnsureReportShareResponseSchema,
  PublishReportChatResponseSchema,
  ReportManagerBoardResponseSchema,
  ReportViewResponseSchema,
} from '@js/shared';
import type {
  EnsureReportShareResponse,
  PublishReportChatResponse,
  ReportManagerBoardResponse,
  ReportViewResponse,
} from '@js/shared';
import { apiRequest } from './http';
import { wp15SocialApi } from './wp15-social-api';

export const wave7ReportMgrApi = {
  managerBoard: (): Promise<ReportManagerBoardResponse> =>
    apiRequest('/reports/manager', { schema: ReportManagerBoardResponseSchema }),

  ensureShare: (reportId: string): Promise<EnsureReportShareResponse> =>
    apiRequest(`/reports/${encodeURIComponent(reportId)}/ensure-share`, {
      method: 'POST',
      body: {},
      schema: EnsureReportShareResponseSchema,
    }),

  publishChat: (reportId: string, requestId: string): Promise<PublishReportChatResponse> =>
    apiRequest(`/reports/${encodeURIComponent(reportId)}/publish-chat`, {
      method: 'POST',
      body: { requestId },
      schema: PublishReportChatResponseSchema,
    }),

  viewReportWithToken: (reportId: string, token?: string): Promise<ReportViewResponse> =>
    wp15SocialApi.viewReport(reportId, token).then((response) => ReportViewResponseSchema.parse(response)),
};
