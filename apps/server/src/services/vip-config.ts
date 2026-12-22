/**
 * Phase 9 WP6+: 可持久化、可热更新的 VIP 后台配置存储。
 *
 * - 默认回退到 @js/shared 中的 VIP_GROWTH_THRESHOLDS 与 VIP_BENEFIT_DEFINITIONS；
 * - 通过独立后台页面 (/admin/vip) 调控保存后，立即生效并持久化到本地 JSON 文件（不随客户端打包）；
 * - 内存测试环境（:memory:）不读写共享磁盘文件，确保测试隔离。
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  VIP_BENEFIT_DEFINITIONS,
  VIP_GROWTH_THRESHOLDS,
  buildVipGiftsProjection,
  type VipMeResponse,
} from '@js/shared';
import { z } from 'zod';
import { SERVER_ROOT } from '../config/table-loader.js';

export const VipBenefitConfigSchema = z.object({
  id: z.string().trim().min(1).max(64),
  title: z.string().trim().min(1).max(64),
  desc: z.string().trim().min(1).max(200),
  requiredLevel: z.number().int().min(0).max(20),
  previewOnly: z.boolean(),
});

export const VipConfigSchema = z
  .object({
    thresholds: z
      .array(z.number().int().min(0).max(10_000_000))
      .min(2)
      .max(21)
      .refine((arr) => arr[0] === 0, 'VIP 0 阈值必须为 0')
      .refine(
        (arr) => arr.every((val, idx) => idx === 0 || val > (arr[idx - 1] ?? 0)),
        'VIP 等级阈值必须严格递增',
      ),
    benefits: z.array(VipBenefitConfigSchema).max(50),
    updatedAt: z.number().int().nonnegative().optional(),
  })
  .strict();

export type VipConfigData = {
  thresholds: number[];
  benefits: Array<z.infer<typeof VipBenefitConfigSchema>>;
  updatedAt: number;
};

export function createDefaultVipConfig(now = Date.now()): VipConfigData {
  return {
    thresholds: [...VIP_GROWTH_THRESHOLDS],
    benefits: VIP_BENEFIT_DEFINITIONS.map((b) => ({
      id: b.id,
      title: b.title,
      desc: b.desc,
      requiredLevel: b.requiredLevel,
      previewOnly: b.previewOnly,
    })),
    updatedAt: now,
  };
}

export class VipConfigStore {
  private config: VipConfigData;
  private readonly filePath: string | null;

  constructor(filePath: string | null) {
    this.filePath = filePath;
    this.config = this.loadFromDisk() ?? createDefaultVipConfig();
  }

  private loadFromDisk(): VipConfigData | null {
    if (!this.filePath || !existsSync(this.filePath)) return null;
    try {
      const raw = readFileSync(this.filePath, 'utf8');
      const parsed = VipConfigSchema.safeParse(JSON.parse(raw));
      if (!parsed.success) return null;
      return {
        thresholds: [...parsed.data.thresholds],
        benefits: parsed.data.benefits.map((b) => ({ ...b })),
        updatedAt: parsed.data.updatedAt ?? Date.now(),
      };
    } catch {
      return null;
    }
  }

  get(): VipConfigData {
    return {
      thresholds: [...this.config.thresholds],
      benefits: this.config.benefits.map((b) => ({ ...b })),
      updatedAt: this.config.updatedAt,
    };
  }

  save(input: z.infer<typeof VipConfigSchema>, now = Date.now()): VipConfigData {
    const validated = VipConfigSchema.parse(input);
    const next: VipConfigData = {
      thresholds: [...validated.thresholds],
      benefits: validated.benefits.map((b) => ({ ...b })),
      updatedAt: now,
    };
    if (this.filePath) {
      mkdirSync(path.dirname(this.filePath), { recursive: true });
      const tmpPath = `${this.filePath}.tmp`;
      writeFileSync(tmpPath, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
      renameSync(tmpPath, this.filePath);
    }
    this.config = next;
    return this.get();
  }

  reset(now = Date.now()): VipConfigData {
    const defaults = createDefaultVipConfig(now);
    return this.save(defaults, now);
  }

  calcLevelFromGrowth(growth: number): number {
    const safeGrowth = Number.isFinite(growth) ? Math.max(0, Math.floor(growth)) : 0;
    const thresholds = this.config.thresholds;
    let level = 0;
    for (let i = 1; i < thresholds.length; i += 1) {
      const t = thresholds[i];
      if (t !== undefined && safeGrowth >= t) {
        level = i;
      } else {
        break;
      }
    }
    return level;
  }

  getGrowthFloorForLevel(level: number): number {
    const maxLevel = Math.max(0, this.config.thresholds.length - 1);
    const clamped = Math.min(maxLevel, Math.max(0, Math.floor(Number.isFinite(level) ? level : 0)));
    return this.config.thresholds[clamped] ?? 0;
  }

  calcProgress(growth: number): {
    level: number;
    growth: number;
    currentLevelGrowth: number;
    nextLevelGrowth: number | null;
    progressPct: number;
  } {
    const safeGrowth = Number.isFinite(growth) ? Math.max(0, Math.floor(growth)) : 0;
    const maxLevel = Math.max(0, this.config.thresholds.length - 1);
    const computedLevel = this.calcLevelFromGrowth(safeGrowth);
    const level = computedLevel;
    const currentLevelGrowth = this.getGrowthFloorForLevel(level);
    const nextLevelGrowth = level >= maxLevel ? null : (this.config.thresholds[level + 1] ?? null);

    let progressPct = 100;
    if (nextLevelGrowth !== null) {
      const span = Math.max(1, nextLevelGrowth - currentLevelGrowth);
      const gained = Math.max(0, safeGrowth - currentLevelGrowth);
      progressPct = Math.min(100, Math.max(0, Math.floor((gained / span) * 100)));
    }
    return { level, growth: safeGrowth, currentLevelGrowth, nextLevelGrowth, progressPct };
  }

  buildVipMe(
    growth: number,
    claimedLevelGifts: readonly number[] = [],
    dailyClaimedToday = false,
  ): VipMeResponse {
    const progress = this.calcProgress(growth);
    const gifts = buildVipGiftsProjection(progress.level, claimedLevelGifts, dailyClaimedToday);
    return {
      level: progress.level,
      growth: progress.growth,
      nextLevelGrowth: progress.nextLevelGrowth,
      progressPct: progress.progressPct,
      benefits: this.config.benefits.map((b) => ({
        id: b.id,
        title: b.title,
        desc: b.desc,
        requiredLevel: b.requiredLevel,
        active: progress.level >= b.requiredLevel,
        previewOnly: b.previewOnly,
      })),
      ...gifts,
    };
  }
}

export function resolveVipConfigPath(databaseUrl: string | undefined): string | null {
  if (databaseUrl === ':memory:' || databaseUrl === 'file::memory:') {
    return null;
  }
  const custom = process.env.VIP_CONFIG_PATH?.trim();
  if (custom) return path.resolve(custom);
  return path.resolve(SERVER_ROOT, 'data', 'vip-config.json');
}
