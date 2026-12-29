/**
 * 阶段 7 · 63 好友详情/装备/成就只读查看（T7-C2）共享契约。
 * ref: PHASE-7-TASK-LIST.md §四 T7-C2 3. 接口返回 Schema 设计（3084-3124 行）
 * ref: 原版协议 CSInspectInfo_0x159 / CSInspectGenInfo_0x15a / CSInspectAchievement_0x271
 */
import { z } from 'zod';

/** 武将品质内部枚举 → 中文品阶标签（前端与 service 共用）。 */
// ref: PHASE-7-TASK-LIST.md §四 T7-C2 3083 行
export const INSPECT_QUALITY_LABELS: Record<string, string> = {
  GOD: '神品',
  GOLD: '金品',
  PURPLE: '紫品',
  BLUE: '蓝品',
  RED: '红品',
};

/* -------------------------------------------------------------------------- */
/* 种子 wave7-inspect-lookup.json（Zod 校验字段形状）                          */
/* -------------------------------------------------------------------------- */

export const InspectAchievementSeedSchema = z.object({
  idachievement: z.number().int(),
  name: z.string(),
  desc: z.string(),
  color: z.number().int(),
  param0: z.number().int(),
  time_limit: z.number().int(),
});

export const InspectSpiritSkillSeedSchema = z.object({
  name: z.string(),
  skillId: z.number().int(),
  quality: z.number().int(),
  skillTypeName: z.string(),
});

export const Wave7InspectLookupSchema = z.object({
  /** ref: 原版 achievements 表 14 行 */
  achievements: z.array(InspectAchievementSeedSchema),
  /** ref: 原版 rune 模板名（键为 templateId 字符串） */
  runeTemplateNames: z.record(z.string(), z.string()),
  /** ref: 原版星灵节点中文名（键为节点 id） */
  starSpiritNodeNames: z.record(z.string(), z.string()),
  /** ref: 原版科技树节点中文名（键为节点 id） */
  techTreeNodeNames: z.record(z.string(), z.string()),
  /** ref: 原版灵兽中文名（键为 beastId 字符串） */
  spiritBeastNames: z.record(z.string(), z.string()),
  /** ref: 原版灵兽技能信息（键为 spirit_skills.id 字符串） */
  spiritSkillInfo: z.record(z.string(), InspectSpiritSkillSeedSchema),
});
export type Wave7InspectLookup = z.infer<typeof Wave7InspectLookupSchema>;

/* -------------------------------------------------------------------------- */
/* 四接口响应 Schema                                                           */
/* -------------------------------------------------------------------------- */

// ref: PHASE-7-TASK-LIST.md §四 T7-C2 3084-3106 行
export const InspectOverviewResponseSchema = z.object({
  playerId: z.string().min(1),
  name: z.string().min(1),
  level: z.number().int().min(1),
  combatPower: z.number().int().min(0),
  arenaRank: z.number().int().min(0),
  brawlRank: z.number().int().min(0),
  heroCounts: z.object({
    blue: z.number().int().min(0),
    purple: z.number().int().min(0),
    orange: z.number().int().min(0),
    total: z.number().int().min(0),
  }),
  formationTemplateId: z.string(),
  formationName: z.string(),
  formationHeroes: z.array(
    z.object({
      heroRowId: z.string(),
      templateId: z.string(),
      name: z.string(),
      level: z.number().int(),
      star: z.number().int(),
      slot: z.number().int(),
      qualityLabel: z.string(),
      maxHp: z.number(),
      atk: z.number(),
      def: z.number(),
      speed: z.number(),
    }),
  ),
  spiritSummary: z.object({
    unlocked: z.boolean(),
    beastId: z.number().int(),
    name: z.string(),
    tier: z.number().int(),
    level: z.number().int(),
  }),
  startech: z.number().int().min(0),
  activeTitle: z.object({ titleId: z.number().int(), name: z.string() }).nullable(),
  icon: z.string(),
});
export type InspectOverviewResponse = z.infer<typeof InspectOverviewResponseSchema>;

// ref: PHASE-7-TASK-LIST.md §四 T7-C2 3107-3121 行
export const InspectGeneralsResponseSchema = z.object({
  playerId: z.string(),
  formationName: z.string(),
  heroes: z.array(
    z.object({
      heroRowId: z.string(),
      templateId: z.string(),
      name: z.string(),
      level: z.number().int(),
      star: z.number().int(),
      quality: z.string(),
      qualityLabel: z.string(),
      deployed: z.boolean(),
      slot: z.number().int().nullable(),
      maxHp: z.number(),
      atk: z.number(),
      def: z.number(),
      speed: z.number(),
      combatPower: z.number().int().min(0),
      equipment: z.array(
        z.object({
          id: z.string(),
          name: z.string(),
          qualityText: z.string(),
          slotText: z.string(),
          enhanceText: z.string(),
        }),
      ),
      amulets: z.array(
        z.object({
          id: z.string(),
          name: z.string(),
          qualityText: z.string(),
          rankText: z.string(),
          gems: z.array(
            z.object({
              id: z.string(),
              name: z.string(),
              qualityText: z.string(),
              levelText: z.string(),
            }),
          ),
        }),
      ),
      runes: z.array(
        z.object({
          id: z.string(),
          name: z.string(),
          levelText: z.string(),
        }),
      ),
    }),
  ),
});
export type InspectGeneralsResponse = z.infer<typeof InspectGeneralsResponseSchema>;

// ref: PHASE-7-TASK-LIST.md §四 T7-C2 3123 行（第 3 个接口 GET /inspect/:playerId/spirit-tech）
export const InspectSpiritSkillSchema = z.object({
  slotIndex: z.number().int().min(0),
  skillId: z.number().int(),
  name: z.string(),
  qualityText: z.string(),
  typeLabel: z.string(),
});

export const InspectSpiritTechResponseSchema = z.object({
  playerId: z.string(),
  spirit: z.object({
    unlocked: z.boolean(),
    beastId: z.number().int(),
    name: z.string(),
    tier: z.number().int(),
    level: z.number().int(),
    exp: z.number().int(),
    skills: z.array(InspectSpiritSkillSchema),
  }),
  techTree: z.array(
    z.object({
      techId: z.string(),
      name: z.string(),
      level: z.number().int(),
    }),
  ),
  starSpiritNodes: z.array(
    z.object({
      nodeId: z.string(),
      name: z.string(),
      level: z.number().int(),
    }),
  ),
});
export type InspectSpiritTechResponse = z.infer<typeof InspectSpiritTechResponseSchema>;

// ref: PHASE-7-TASK-LIST.md §四 T7-C2 3124 行（第 4 个接口 GET /inspect/:playerId/honor）
export const InspectHonorResponseSchema = z.object({
  playerId: z.string(),
  activeTitle: z.object({ titleId: z.number().int(), name: z.string() }).nullable(),
  titles: z.array(
    z.object({
      titleId: z.number().int(),
      name: z.string(),
      desc: z.string(),
      acquired: z.boolean(),
      equipped: z.boolean(),
      claimedAt: z.number().int(),
      timeLimitSec: z.number().int(),
    }),
  ),
});
export type InspectHonorResponse = z.infer<typeof InspectHonorResponseSchema>;
