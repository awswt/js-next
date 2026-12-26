import type { ReactNode } from 'react';
import type { BattleReport, CombatPowerRank, Reward } from '@js/shared';
import { buildSpectateTemplateMap, toViewerPerspective } from '../../../scenes/battle/spectate';
import { usePlayerStore } from '../../../stores/player-store';
import { useSpectateStore } from '../../../stores/spectate-store';

export function Wp15Card({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`rounded-2xl border border-gold-300/22 bg-ink-950/48 p-3 backdrop-blur-md ${className}`}
    >
      {children}
    </section>
  );
}

export function RankBadge({ rank }: { rank: CombatPowerRank }) {
  const tone: Record<CombatPowerRank, string> = {
    S: 'border-gold-200/70 bg-gold-300/22 text-gold-100',
    A: 'border-jade-300/60 bg-jade-300/18 text-jade-100',
    B: 'border-sky-300/50 bg-sky-300/16 text-sky-100',
    C: 'border-mist-400/40 bg-white/[0.05] text-mist-200',
  };
  return (
    <span
      data-testid={`wp15-rank-${rank}`}
      className={`inline-flex min-h-[28px] min-w-[32px] items-center justify-center rounded-lg border px-2 text-[12px] font-bold ${tone[rank]}`}
    >
      {rank}
    </span>
  );
}

export function Wp15StatusPill({
  tone = 'neutral',
  children,
}: {
  tone?: 'neutral' | 'good' | 'warn' | 'bad';
  children: ReactNode;
}) {
  const styles = {
    neutral: 'border-white/12 bg-white/[0.05] text-mist-200',
    good: 'border-jade-300/40 bg-jade-400/14 text-jade-100',
    warn: 'border-gold-300/45 bg-gold-300/14 text-gold-100',
    bad: 'border-cinnabar-400/45 bg-cinnabar-500/16 text-cinnabar-100',
  } as const;
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[12px] font-semibold ${styles[tone]}`}
    >
      {children}
    </span>
  );
}

export function openReportReplay(
  report: BattleReport,
  options: {
    won: boolean;
    title: string;
    opponentName: string;
    source?: 'pvp' | 'arena' | 'campaign' | 'world' | 'convoy' | 'wp8' | 'city' | 'wp13' | 'replay';
    chapterName?: string;
    chapter?: number | null;
    rewards?: readonly Reward[];
  },
): void {
  const heroes = usePlayerStore.getState().snapshot?.heroes ?? [];
  const viewerReport = toViewerPerspective(report, options.won);
  useSpectateStore.getState().open({
    source: options.source ?? 'pvp',
    title: options.title,
    chapterName: options.chapterName ?? '多元社交',
    stageName: `对阵 ${options.opponentName}`,
    difficulty: 'ELITE',
    won: options.won,
    rewards: [...(options.rewards ?? [])],
    opponentName: options.opponentName,
    report: viewerReport,
    authoritativeReport: report,
    templateByUnitId: buildSpectateTemplateMap(viewerReport, heroes),
    sceneChapter: options.chapter ?? null,
  });
}

export function makeRequestId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function errorMessage(error: unknown): string {
  return error instanceof Error && error.message.trim().length > 0
    ? error.message.trim()
    : '操作失败，请稍后重试';
}
