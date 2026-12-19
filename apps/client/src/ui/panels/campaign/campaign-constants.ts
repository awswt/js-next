import type { CampaignStage } from '@js/shared';

export const DIFFICULTY_META: Record<
  CampaignStage['difficulty'],
  { label: string; className: string }
> = {
  NORMAL: { label: '普通', className: 'border-jade-300/40 bg-jade-500/15 text-jade-300' },
  ELITE: { label: '精英', className: 'border-gold-300/50 bg-gold-400/15 text-gold-200' },
  BOSS: { label: '首领', className: 'border-cinnabar-400/55 bg-cinnabar-500/20 text-cinnabar-400' },
};

export const SAGA_RANGES = [
  { key: 'sanguo', label: '三国篇', min: 1, max: 24 },
  { key: 'fengshen', label: '封神篇', min: 25, max: 56 },
  { key: 'xiyou', label: '西游终章', min: 57, max: 70 },
  { key: 'realm', label: '秘境试炼', min: 71, max: 999 },
] as const;
