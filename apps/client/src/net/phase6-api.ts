/**
 * Phase 6 客户端接口封装（GM 调试台 + 玩家存档导入导出）。
 * 所有结果都由服务端校验并返回权威快照；本文件只做请求发送与 Zod 响应校验。
 */
import {
  BackupExportResponseSchema,
  BackupImportResponseSchema,
  GmActionResponseSchema,
  GmStatusResponseSchema,
  type BackupImportResponse,
  type GmActionResponse,
  type GmGrantRequest,
  type GmSetLevelRequest,
  type GmStatusResponse,
  type PlayerBackup,
} from '@js/shared';
import { apiRequest } from './http';

export const phase6Api = {
  gmStatus: (): Promise<GmStatusResponse> =>
    apiRequest('/gm/status', { schema: GmStatusResponseSchema, silentError: true }),

  gmGrant: (input: GmGrantRequest): Promise<GmActionResponse> =>
    apiRequest('/gm/grant', { method: 'POST', body: input, schema: GmActionResponseSchema, silentError: true }),

  gmSetLevel: (input: GmSetLevelRequest): Promise<GmActionResponse> =>
    apiRequest('/gm/level', { method: 'POST', body: input, schema: GmActionResponseSchema, silentError: true }),

  gmRefillStamina: (): Promise<GmActionResponse> =>
    apiRequest('/gm/stamina', { method: 'POST', body: {}, schema: GmActionResponseSchema, silentError: true }),

  exportBackup: (): Promise<PlayerBackup> =>
    apiRequest('/backup/export', { schema: BackupExportResponseSchema, silentError: true }),

  importBackup: (backup: PlayerBackup): Promise<BackupImportResponse> =>
    apiRequest('/backup/import', {
      method: 'POST',
      body: { backup },
      schema: BackupImportResponseSchema,
      silentError: true,
    }),
};
