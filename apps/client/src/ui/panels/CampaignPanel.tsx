import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ChevronRight,
  Coins,
  Heart,
  Lock,
  Play,
  ShieldAlert,
  Sparkles,
  Star,
  Swords,
  Trophy,
  Users,
  Zap,
} from 'lucide-react';
import type { CampaignStage, CampaignStageEnemy } from '@js/shared';
import { useCampaignStore } from '../../stores/campaign-store';
import { usePlayerStore } from '../../stores/player-store';
import { useUiStore } from '../../stores/ui-store';
import { formatNumber } from '../../lib/format';
import {
  getFactionTheme,
  getHeroAvatarUrl,
  getHeroQualityMeta,
} from '../../assets/hero-visuals';
import { ModalCloseButton } from '../components/ModalChrome';
import { RewardChips } from '../components/RewardChips';
import { FOCUS_RING } from '../lib/styles';
import { FormationPanel } from './FormationPanel';

const DIFFICULTY_META: Record<CampaignStage['difficulty'], { label: string; className: string }> = {
  NORMAL: { label: '普通', className: 'border-jade-300/40 bg-jade-500/15 text-jade-300' },
  ELITE: { label: '精英', className: 'border-gold-300/50 bg-gold-400/15 text-gold-200' },
  BOSS: { label: '首领', className: 'border-cinnabar-400/55 bg-cinnabar-500/20 text-cinnabar-400' },
};

function Stars({ count, size = 11 }: { count: number; size?: number }) {
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`${count} 星通关`}>
      {[0, 1, 2].map((index) => (
        <Star
          key={index}
          size={size}
          strokeWidth={1.8}
          aria-hidden="true"
          className={index < count ? 'fill-gold-300 text-gold-300' : 'text-mist-500/60'}
        />
      ))}
    </span>
  );
}

function EnemyAvatar({ heroId, name }: { heroId: string; name: string }) {
  const [failed, setFailed] = useState(false);
  const src = failed ? null : getHeroAvatarUrl(heroId);
  if (!src) {
    return (
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-gold-300/35 bg-ink-900 font-display text-sm font-black text-gold-200">
        {name.slice(0, 1)}
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={name}
      width={36}
      height={36}
      draggable={false}
      onError={() => setFailed(true)}
      className="h-9 w-9 shrink-0 rounded-lg border border-gold-300/35 object-cover object-top"
    />
  );
}

function EnemyCard({ enemy }: { enemy: CampaignStageEnemy }) {
  const theme = getFactionTheme(enemy.faction);
  const quality = getHeroQualityMeta(enemy.quality);
  return (
    <div
      data-testid={`enemy-${enemy.heroId}`}
      className="relative flex min-w-0 items-center gap-2 rounded-lg border border-white/10 bg-ink-900/65 px-2 py-1"
      style={{ backgroundImage: `linear-gradient(110deg, ${theme.accentHex}1f 0%, transparent 65%)` }}
    >
      <EnemyAvatar heroId={enemy.heroId} name={enemy.name} />
      <div className="min-w-0">
        <div className="truncate text-xs font-bold leading-tight" style={{ color: quality.textHex }}>
          {enemy.name}
        </div>
        <div className="truncate text-[10px] text-mist-300">
          Lv.{enemy.level} · {enemy.star}★
        </div>
      </div>
    </div>
  );
}

export function CampaignPanel() {
  const catalog = useCampaignStore((state) => state.catalog);
  const catalogStatus = useCampaignStore((state) => state.catalogStatus);
  const catalogError = useCampaignStore((state) => state.catalogError);
  const selectedStageId = useCampaignStore((state) => state.selectedStageId);
  const pendingStageId = useCampaignStore((state) => state.pendingStageId);
  const sweepingStageId = useCampaignStore((state) => state.sweepingStageId);
  const loadCatalog = useCampaignStore((state) => state.loadCatalog);
  const selectStage = useCampaignStore((state) => state.selectStage);
  const challenge = useCampaignStore((state) => state.challenge);
  const sweep = useCampaignStore((state) => state.sweep);
  const replayByStage = useCampaignStore((state) => state.replayByStage);
  const watchReplay = useCampaignStore((state) => state.watchReplay);

  const snapshot = usePlayerStore((state) => state.snapshot);
  const closeModal = useUiStore((state) => state.closeModal);

  const [showFormation, setShowFormation] = useState(false);
  const [activeChapter, setActiveChapter] = useState<number | null>(null);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  const stages = catalog?.stages ?? [];
  const selectedStage = useMemo(
    () => stages.find((stage) => stage.stageId === selectedStageId) ?? stages[0],
    [stages, selectedStageId],
  );

  useEffect(() => {
    if (selectedStage) setActiveChapter(selectedStage.chapter);
  }, [selectedStage]);

  const progressByStage = useMemo(
    () => new Map((snapshot?.campaign ?? []).map((item) => [item.stageId, item])),
    [snapshot],
  );
  const isCleared = (stageId: string): boolean => {
    const progress = progressByStage.get(stageId);
    return progress !== undefined && progress.clearedAt !== null;
  };
  const isLocked = (stage: CampaignStage): boolean =>
    stage.unlockAfter !== null && !isCleared(stage.unlockAfter);

  const player = snapshot?.player;
  const stamina = player?.stamina ?? 0;
  const combatPower = player?.combatPower ?? 0;

  const chapters = catalog?.chapters ?? [];
  const currentChapter = chapters.find((chapter) => chapter.chapter === activeChapter) ?? chapters[0];
  const chapterStages = currentChapter?.stages ?? [];

  const SAGA_RANGES = [
    { key: 'sanguo', label: '三国篇', min: 1, max: 24 },
    { key: 'fengshen', label: '封神篇', min: 25, max: 56 },
    { key: 'xiyou', label: '西游终章', min: 57, max: 70 },
    { key: 'realm', label: '秘境试炼', min: 71, max: 999 },
  ] as const;

  const activeSaga =
    SAGA_RANGES.find(
      (s) => (currentChapter?.chapter ?? 1) >= s.min && (currentChapter?.chapter ?? 1) <= s.max,
    ) ?? SAGA_RANGES[0];

  const visibleChapters = useMemo(() => {
    if (chapters.length <= 12) return chapters;
    return chapters.filter((ch) => ch.chapter >= activeSaga.min && ch.chapter <= activeSaga.max);
  }, [chapters, activeSaga]);

  const handleJumpLatest = () => {
    const nextUnlocked = stages.find((st) => !isCleared(st.stageId) && !isLocked(st)) ?? stages[stages.length - 1];
    if (nextUnlocked) {
      setActiveChapter(nextUnlocked.chapter);
      selectStage(nextUnlocked.stageId);
    }
  };

  const handleChapterTab = (chapter: number) => {
    setActiveChapter(chapter);
    const target = chapters.find((item) => item.chapter === chapter);
    const firstStage = target?.stages[0];
    if (firstStage) selectStage(firstStage.stageId);
  };

  const stageLocked = selectedStage ? isLocked(selectedStage) : false;
  const stageCleared = selectedStage ? isCleared(selectedStage.stageId) : false;
  const staminaEnough = selectedStage ? stamina >= selectedStage.staminaCost : false;
  const challenging = selectedStage !== undefined && pendingStageId === selectedStage.stageId;
  const sweeping = selectedStage !== undefined && sweepingStageId === selectedStage.stageId;
  const anyPending = pendingStageId !== null || sweepingStageId !== null;

  const selectedProgress = selectedStage ? progressByStage.get(selectedStage.stageId) : undefined;
  const selectedStars = selectedProgress?.stars ?? 0;
  const selectedReplayId = selectedStage ? replayByStage[selectedStage.stageId] : undefined;

  return (
    <div
      data-testid="campaign-panel"
      className="relative flex h-full w-full flex-col overflow-hidden bg-[#0b1326] text-mist-100 select-none hud-safe"
      style={{
        backgroundImage:
          'radial-gradient(ellipse 70% 50% at 18% 0%, rgba(244,211,130,0.14) 0%, transparent 62%), linear-gradient(180deg, #101a33 0%, #091020 100%)',
      }}
    >
      <AnimatePresence mode="wait">
        {showFormation ? (
          <FormationPanel key="formation" onClose={() => setShowFormation(false)} />
        ) : (
          <motion.div
            key="campaign"
            className="flex h-full min-h-0 w-full flex-col"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
          >
            {/* 紧凑顶栏（高 40px，全横屏单行） */}
            <header className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-gold-300/20 bg-ink-950/60 px-3 sm:h-12 sm:px-5">
              <div className="flex min-w-0 items-center gap-2">
                <Swords size={16} strokeWidth={2} className="shrink-0 text-gold-300" aria-hidden="true" />
                <h1 className="gold-text truncate font-display text-sm font-bold tracking-[0.12em] sm:text-lg">
                  征战天下
                </h1>
              </div>

              <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
                <span
                  data-testid="campaign-stamina"
                  className="tabular inline-flex h-7 items-center gap-1 rounded-md border border-gold-300/25 bg-ink-950/70 px-2 text-[11px] text-mist-100"
                >
                  <Zap size={12} className="text-gold-300" aria-hidden="true" />
                  <span>
                    <b className="font-bold text-gold-200">{stamina}</b>
                    <span className="text-mist-400">/{player?.maxStamina ?? 0}</span>
                  </span>
                </span>
                <span className="tabular hidden h-7 items-center gap-1 rounded-md border border-jade-300/25 bg-ink-950/70 px-2 text-[11px] text-mist-100 sm:inline-flex">
                  <Sparkles size={12} className="text-jade-300" aria-hidden="true" />
                  <span className="font-bold text-jade-300">{formatNumber(combatPower)}</span>
                </span>
                <button
                  type="button"
                  data-testid="open-formation-btn"
                  onClick={() => setShowFormation(true)}
                  className={`jade-button inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-[11px] font-bold sm:h-8 sm:px-3 sm:text-xs ${FOCUS_RING}`}
                >
                  <Users size={13} aria-hidden="true" />
                  布阵
                </button>
                <ModalCloseButton onClick={() => closeModal()} label="关闭征战面板" />
              </div>
            </header>

            {/* 主体双栏：手机横屏严格 38% / 62%，杜绝挤压与截断 */}
            {catalogStatus === 'loading' && !catalog ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-2 text-mist-300">
                <Sparkles size={22} className="animate-spin text-gold-300" aria-hidden="true" />
                <p className="text-xs tracking-wider">正在展开征战舆图…</p>
              </div>
            ) : catalogStatus === 'error' && !catalog ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-2.5 px-6 text-center">
                <ShieldAlert size={24} className="text-cinnabar-400" aria-hidden="true" />
                <p className="text-xs text-mist-100">{catalogError ?? '征战舆图加载失败'}</p>
                <button
                  type="button"
                  onClick={() => void loadCatalog(true)}
                  className={`gold-cta h-8 rounded-lg px-4 text-xs font-bold ${FOCUS_RING}`}
                >
                  重新加载
                </button>
              </div>
            ) : (
              <div className="flex min-h-0 flex-1 flex-row gap-2 overflow-hidden p-2 sm:gap-3 sm:p-3.5">
                {/* 左栏：篇章切换 + 章节 + 关卡清单 */}
                <div className="flex w-[39%] min-w-[205px] max-w-[320px] shrink-0 flex-col gap-1.5">
                  {chapters.length > 12 ? (
                    <div className="flex items-center justify-between gap-1">
                      <div className="flex items-center gap-1">
                        {SAGA_RANGES.map((saga) => {
                          const isCur = saga.key === activeSaga.key;
                          const firstInSaga = chapters.find((c) => c.chapter >= saga.min && c.chapter <= saga.max);
                          if (!firstInSaga) return null;
                          return (
                            <button
                              key={saga.key}
                              type="button"
                              onClick={() => handleChapterTab(firstInSaga.chapter)}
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
                        onClick={handleJumpLatest}
                        className={`shrink-0 rounded border border-jade-300/40 bg-jade-500/15 px-1.5 py-0.5 text-[10px] font-bold text-jade-300 hover:bg-jade-500/25 ${FOCUS_RING}`}
                      >
                        当前进度
                      </button>
                    </div>
                  ) : null}

                  <div className="scrollbar-none flex items-center gap-1 overflow-x-auto" role="tablist" aria-label="章节">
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
                          onClick={() => handleChapterTab(chapter.chapter)}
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
                    data-testid="stage-list"
                    className="thin-scroll flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto pr-0.5"
                  >
                    {chapterStages.map((stage) => {
                      const active = selectedStage?.stageId === stage.stageId;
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
                          onClick={() => selectStage(stage.stageId)}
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
                              {cleared ? <Stars count={progress?.stars ?? 0} size={10} /> : null}
                            </span>
                          </span>
                          <ChevronRight size={13} className={active ? 'shrink-0 text-gold-300' : 'shrink-0 text-mist-500'} aria-hidden="true" />
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 右栏：关卡详情与独立防溢出操作栏 */}
                {selectedStage ? (
                  <div
                    data-testid="stage-detail"
                    className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-gold-300/25 bg-ink-950/65"
                  >
                    <div className="thin-scroll min-h-0 flex-1 overflow-y-auto p-2 sm:p-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-baseline gap-2">
                          <h2 className="gold-text truncate font-display text-sm font-bold sm:text-lg">
                            {selectedStage.name}
                          </h2>
                          <span className="hidden shrink-0 items-center gap-1 text-[10px] text-gold-300/85 sm:inline-flex">
                            <Trophy size={10} aria-hidden="true" />
                            第{selectedStage.chapter}章·第{selectedStage.index}关
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <span className="inline-flex items-center gap-1 rounded border border-white/10 bg-ink-900/70 px-1.5 py-0.5 text-[10px] text-mist-100">
                            推战 <b className="tabular text-gold-200">{formatNumber(selectedStage.recommendedPower)}</b>
                          </span>
                          <span className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${DIFFICULTY_META[selectedStage.difficulty].className}`}>
                            {DIFFICULTY_META[selectedStage.difficulty].label}
                          </span>
                          {stageCleared ? <Stars count={selectedStars} size={12} /> : null}
                        </div>
                      </div>

                      <div className="mt-1.5">
                        <div className="mb-1 flex items-center justify-between text-[10px] font-bold text-gold-200/90">
                          <span className="inline-flex items-center gap-1">
                            <Swords size={11} aria-hidden="true" />
                            守关敌将 <span className="tabular text-mist-500">×{selectedStage.enemies.length}</span>
                          </span>
                          {combatPower < selectedStage.recommendedPower ? (
                            <span className="inline-flex items-center gap-0.5 text-cinnabar-400">
                              <ShieldAlert size={10} aria-hidden="true" /> 战力偏低
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-0.5 text-jade-300">
                              <Heart size={10} aria-hidden="true" /> 战力充足
                            </span>
                          )}
                        </div>
                        <div className="grid grid-cols-2 gap-1.5 lg:grid-cols-3">
                          {selectedStage.enemies.map((enemy) => (
                            <EnemyCard key={`${enemy.slot}-${enemy.heroId}`} enemy={enemy} />
                          ))}
                        </div>
                      </div>

                      <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                        <div className="rounded-lg border border-gold-300/20 bg-gold-400/[0.06] px-2 py-1">
                          <div className="mb-0.5 text-[10px] font-bold text-gold-200">首通奖励</div>
                          <RewardChips rewards={selectedStage.firstClearRewards} emptyText="无" />
                        </div>
                        <div className="rounded-lg border border-white/10 bg-white/[0.03] px-2 py-1">
                          <div className="mb-0.5 text-[10px] font-bold text-mist-300">常规掉落</div>
                          <RewardChips rewards={selectedStage.normalRewards} emptyText="无" />
                        </div>
                      </div>
                    </div>

                    {/* 底部操作条：单行紧凑，确保首屏无截断 */}
                    <div className="flex shrink-0 items-center justify-between gap-2 border-t border-gold-300/20 bg-ink-950/92 px-2.5 py-1.5 sm:px-3.5">
                      <span className="min-w-0 truncate text-[10px] text-mist-300">
                        {stageLocked
                          ? '需通关前置关卡'
                          : !staminaEnough
                            ? `粮草不足(${selectedStage.staminaCost})`
                            : `消耗 ${selectedStage.staminaCost} 粮草`}
                      </span>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          data-testid="replay-btn"
                          onClick={() => selectedStage && void watchReplay(selectedStage.stageId)}
                          disabled={!selectedReplayId || anyPending}
                          className={`inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-gold-300/35 bg-ink-900/80 px-2 text-[11px] font-bold text-gold-200 hover:bg-gold-400/20 disabled:opacity-30 sm:h-8 sm:px-3 sm:text-xs ${FOCUS_RING}`}
                        >
                          <Play size={11} aria-hidden="true" />
                          录像
                        </button>
                        <button
                          type="button"
                          data-testid="sweep-btn"
                          onClick={() => void sweep(selectedStage.stageId, 1)}
                          disabled={!stageCleared || stageLocked || anyPending}
                          className={`inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2.5 text-[11px] font-bold sm:h-8 sm:px-3.5 sm:text-xs ${
                            !stageCleared || stageLocked
                              ? 'border border-white/15 bg-ink-900/75 text-mist-500 opacity-45'
                              : 'jade-button'
                          } ${FOCUS_RING}`}
                        >
                          <Zap size={11} aria-hidden="true" />
                          {sweeping ? '扫荡中…' : '扫荡'}
                        </button>
                        <button
                          type="button"
                          data-testid="challenge-btn"
                          onClick={() => void challenge(selectedStage.stageId)}
                          disabled={stageLocked || !staminaEnough || anyPending}
                          className={`gold-cta inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-3.5 text-xs font-black tracking-wider disabled:opacity-45 sm:h-8 sm:px-5 ${FOCUS_RING}`}
                        >
                          <Swords size={12} aria-hidden="true" />
                          {challenging ? '出战中…' : stageCleared ? '再战' : '挑战'}
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-1 items-center justify-center text-xs text-mist-300">请选择左侧关卡</div>
                )}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
