import { useEffect, useRef } from 'react';
import { ChevronRight, Coins, Lock, Zap } from 'lucide-react';
import type { CampaignChapter, CampaignProgress, CampaignStage } from '@js/shared';
import { formatNumber } from '../../../lib/format';
import { FOCUS_RING } from '../../lib/styles';
import { DIFFICULTY_META, SAGA_RANGES } from './campaign-constants';
import { StageStars } from './StageStars';

interface StageSidebarProps {
  chapters: readonly CampaignChapter[];
  visibleChapters: readonly CampaignChapter[];
  currentChapter: CampaignChapter | undefined;
  chapterStages: readonly CampaignStage[];
  activeSagaKey: string;
  selectedStageId: string | undefined;
  progressByStage: Map<string, CampaignProgress>;
  isCleared: (stageId: string) => boolean;
  isLocked: (stage: CampaignStage) => boolean;
  onChapterTab: (chapter: number) => void;
  onJumpLatest: () => void;
  onSelectStage: (stageId: string) => void;
}

export function StageSidebar({
  chapters,
  visibleChapters,
  currentChapter,
  chapterStages,
  activeSagaKey,
  selectedStageId,
  progressByStage,
  isCleared,
  isLocked,
  onChapterTab,
  onJumpLatest,
  onSelectStage,
}: StageSidebarProps) {
  const chapterListRef = useRef<HTMLDivElement | null>(null);
  const stageListRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const tab = chapterListRef.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    tab?.scrollIntoView?.({ behavior: 'auto', block: 'nearest', inline: 'center' });
  }, [currentChapter?.chapter, activeSagaKey]);

  useEffect(() => {
    const card = stageListRef.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    card?.scrollIntoView?.({ behavior: 'auto', block: 'nearest' });
  }, [selectedStageId, currentChapter?.chapter]);

  return (
    <div className="flex w-[39%] min-w-[205px] max-w-[320px] shrink-0 flex-col gap-1.5">
      {chapters.length > 12 ? (
        <div className="flex items-center justify-between gap-1">
          <div className="flex items-center gap-1">
            {SAGA_RANGES.map((saga) => {
              const isCur = saga.key === activeSagaKey;
              const firstInSaga = chapters.find((c) => c.chapter >= saga.min && c.chapter <= saga.max);
              if (!firstInSaga) return null;
              return (
                <button
                  key={saga.key}
                  type="button"
                  onClick={() => onChapterTab(firstInSaga.chapter)}
                  className={`rounded border px-1.5 py-0.5 text-[10px] font-bold transition-colors ${FOCUS_RING} ${
                    isCur
                      ? 'border-gold-300/70 bg-gold-400/20 text-gold-200'
                      : 'border-white/10 bg-ink-950/60 text-mist-400 hover:text-mist-200'
                  }`}
                >
                  {saga.label}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={onJumpLatest}
            className={`shrink-0 rounded border border-jade-300/40 bg-jade-500/15 px-1.5 py-0.5 text-[10px] font-bold text-jade-300 hover:bg-jade-500/25 ${FOCUS_RING}`}
          >
            当前进度
          </button>
        </div>
      ) : null}

      <div ref={chapterListRef} className="scrollbar-none flex items-center gap-1 overflow-x-auto" role="tablist" aria-label="章节">
        {visibleChapters.map((chapter) => {
          const active = chapter.chapter === currentChapter?.chapter;
          const clearedCount = chapter.stages.filter((stage) => isCleared(stage.stageId)).length;
          return (
            <button
              key={chapter.chapter}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`chapter-tab-${chapter.chapter}`}
              onClick={() => onChapterTab(chapter.chapter)}
              className={`inline-flex h-7 shrink-0 items-center gap-1 rounded-md border px-2 text-[11px] font-bold transition-colors ${FOCUS_RING} ${
                active
                  ? 'border-gold-300/70 bg-gold-400/18 text-gold-200'
                  : 'border-white/10 bg-ink-950/55 text-mist-300 hover:border-gold-300/35'
              }`}
            >
              <span>第{chapter.chapter}章</span>
              <span className="max-w-[68px] truncate text-[10px] font-normal opacity-85">
                {chapter.chapterName}
              </span>
              <span className="tabular text-[9px] text-mist-300/80">
                {clearedCount}/{chapter.stages.length}
              </span>
            </button>
          );
        })}
      </div>

      <div
        ref={stageListRef}
        data-testid="stage-list"
        className="thin-scroll flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto pr-0.5"
      >
        {chapterStages.map((stage) => {
          const active = selectedStageId === stage.stageId;
          const locked = isLocked(stage);
          const cleared = isCleared(stage.stageId);
          const progress = progressByStage.get(stage.stageId);
          const diff = DIFFICULTY_META[stage.difficulty];
          return (
            <button
              key={stage.stageId}
              type="button"
              data-testid={`stage-card-${stage.stageId}`}
              data-locked={locked ? 'true' : 'false'}
              data-cleared={cleared ? 'true' : 'false'}
              aria-pressed={active}
              onClick={() => onSelectStage(stage.stageId)}
              className={`flex shrink-0 items-center gap-2 rounded-lg border px-2 py-1.5 text-left transition-colors ${FOCUS_RING} ${
                active
                  ? 'border-gold-300/75 bg-gold-400/14'
                  : 'border-white/10 bg-ink-950/55 hover:border-gold-300/35'
              } ${locked ? 'opacity-65' : ''}`}
            >
              <span
                className={`tabular flex h-7 w-7 shrink-0 items-center justify-center rounded-md border font-display text-xs font-bold ${
                  active
                    ? 'border-gold-300/70 bg-gold-400/20 text-gold-200'
                    : 'border-white/12 bg-ink-900/75 text-mist-300'
                }`}
              >
                {locked ? <Lock size={12} aria-hidden="true" /> : `${stage.chapter}-${stage.index}`}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1">
                  <span className="truncate text-xs font-bold text-mist-100">{stage.name}</span>
                  <span className={`shrink-0 rounded border px-1 text-[9px] leading-tight ${diff.className}`}>
                    {diff.label}
                  </span>
                </span>
                <span className="mt-0.5 flex items-center gap-2 text-[10px] text-mist-300">
                  <span className="tabular inline-flex items-center gap-0.5">
                    <Coins size={10} className="text-gold-300/80" aria-hidden="true" />
                    {formatNumber(stage.recommendedPower)}
                  </span>
                  <span className="tabular inline-flex items-center gap-0.5">
                    <Zap size={10} className="text-gold-300/80" aria-hidden="true" />
                    {stage.staminaCost}
                  </span>
                  {cleared ? <StageStars count={progress?.stars ?? 0} size={10} /> : null}
                </span>
              </span>
              <ChevronRight
                size={13}
                className={active ? 'shrink-0 text-gold-300' : 'shrink-0 text-mist-500'}
                aria-hidden="true"
              />
            </button>
          );
        })}
      </div>
    </div>
  );
}
