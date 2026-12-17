/**
 * Phase 4 征战天下面板（全屏）。
 *
 * 关卡目录来自服务端 GET /campaign/stages（配置表投影）；玩家进度/粮草/战力来自权威快照；
 * 挑战与扫荡均由服务端结算，前端只负责展示与回放入口。支持「排兵布阵」子视图。
 */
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
import { FOCUS_RING, TOUCH_TARGET } from '../lib/styles';
import { FormationPanel } from './FormationPanel';

const DIFFICULTY_META: Record<CampaignStage['difficulty'], { label: string; className: string }> = {
  NORMAL: { label: '普通', className: 'border-jade-300/40 bg-jade-500/15 text-jade-300' },
  ELITE: { label: '精英', className: 'border-gold-300/50 bg-gold-400/15 text-gold-200' },
  BOSS: { label: '首领', className: 'border-cinnabar-400/55 bg-cinnabar-500/20 text-cinnabar-400' },
};

function Stars({ count, size = 13 }: { count: number; size?: number }) {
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
  const src = failed ? getHeroAvatarUrl('hero_main') : getHeroAvatarUrl(heroId);
  return (
    <img
      src={src}
      alt={name}
      width={44}
      height={44}
      draggable={false}
      onError={() => setFailed(true)}
      className="h-11 w-11 shrink-0 rounded-xl border border-gold-300/35 object-cover object-top sm:h-12 sm:w-12"
    />
  );
}

function EnemyCard({ enemy }: { enemy: CampaignStageEnemy }) {
  const theme = getFactionTheme(enemy.faction);
  const quality = getHeroQualityMeta(enemy.quality);
  return (
    <div
      data-testid={`enemy-${enemy.heroId}`}
      className="relative flex min-w-0 items-center gap-2 rounded-xl border border-white/10 bg-ink-900/60 px-2 py-1.5"
      style={{ backgroundImage: `linear-gradient(110deg, ${theme.accentHex}1f 0%, transparent 60%)` }}
    >
      <EnemyAvatar heroId={enemy.heroId} name={enemy.name} />
      <div className="min-w-0">
        <div className="truncate text-xs font-semibold sm:text-sm" style={{ color: quality.textHex }}>
          {enemy.name}
        </div>
        <div className="truncate text-[10px] text-mist-300">
          {theme.label} · Lv.{enemy.level} · {enemy.star} 星
        </div>
        <div className="truncate text-[10px] text-mist-500">{enemy.title}</div>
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

  // 选中关卡变化（如初始加载/切换章节）时同步章节页签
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
      className="relative flex h-full w-full flex-col overflow-hidden bg-[#0c1428] text-mist-100 select-none hud-safe"
      style={{
        backgroundImage:
          'radial-gradient(ellipse 70% 55% at 18% 0%, rgba(244,211,130,0.16) 0%, transparent 62%), radial-gradient(ellipse 60% 60% at 88% 12%, rgba(99,214,184,0.12) 0%, transparent 60%), linear-gradient(180deg, #101a33 0%, #0a1122 100%)',
      }}
    >
      <AnimatePresence mode="wait">
        {showFormation ? (
          <FormationPanel key="formation" onClose={() => setShowFormation(false)} />
        ) : (
          <motion.div
            key="campaign"
            className="flex h-full min-h-0 w-full flex-col"
            initial={{ opacity: 0, x: -14 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -10 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          >
            {/* 顶栏 */}
            <div className="flex items-center justify-between gap-2 px-3 pb-1.5 pt-2 sm:px-6 sm:pb-3 sm:pt-4">
              <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
                <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-gold-300/45 bg-gold-400/12 text-gold-200 sm:h-11 sm:w-11">
                  <Swords size={20} strokeWidth={1.8} aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <h1 className="gold-text font-display text-lg font-semibold tracking-[0.12em] sm:text-2xl">征战天下</h1>
                  <p className="hidden text-[11px] text-mist-300 sm:block">
                    乱世烽烟起，率麾下名将破关斩将 · 关卡与敌方数据均来自权威配置表
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 sm:gap-2.5">
                <span
                  data-testid="campaign-stamina"
                  className="tabular inline-flex items-center gap-1 rounded-full border border-gold-300/25 bg-ink-950/55 px-2.5 py-1 text-[11px] text-mist-100 sm:px-3 sm:py-1.5 sm:text-xs"
                >
                  <Zap size={13} className="text-gold-300" aria-hidden="true" />
                  粮草 <span className="font-semibold text-gold-200">{stamina}</span>
                  <span className="text-mist-500">/{player?.maxStamina ?? 0}</span>
                </span>
                <span className="tabular hidden items-center gap-1 rounded-full border border-jade-300/25 bg-ink-950/55 px-3 py-1.5 text-xs text-mist-100 sm:inline-flex">
                  <Sparkles size={13} className="text-jade-300" aria-hidden="true" />
                  战力 <span className="font-semibold text-jade-300">{formatNumber(combatPower)}</span>
                </span>
                <button
                  type="button"
                  data-testid="open-formation-btn"
                  onClick={() => setShowFormation(true)}
                  className={`jade-button inline-flex items-center gap-1.5 rounded-full px-3 text-xs font-semibold sm:px-4 sm:text-sm ${TOUCH_TARGET} ${FOCUS_RING}`}
                >
                  <Users size={15} aria-hidden="true" />
                  布阵
                </button>
                <ModalCloseButton onClick={() => closeModal()} label="关闭征战面板" />
              </div>
            </div>

            {/* 主体 */}
            {catalogStatus === 'loading' && !catalog ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-3 text-mist-300">
                <Sparkles size={26} className="animate-spin text-gold-300" aria-hidden="true" />
                <p className="text-sm tracking-wider">正在展开征战舆图…</p>
              </div>
            ) : catalogStatus === 'error' && !catalog ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
                <ShieldAlert size={28} className="text-cinnabar-400" aria-hidden="true" />
                <p className="text-sm text-mist-100">征战舆图加载失败</p>
                <p className="max-w-[420px] text-xs text-mist-300">{catalogError ?? '请检查与权威服务端的连接'}</p>
                <button
                  type="button"
                  onClick={() => void loadCatalog(true)}
                  className={`gold-cta rounded-full px-5 text-sm font-semibold ${TOUCH_TARGET} ${FOCUS_RING}`}
                >
                  重新加载
                </button>
              </div>
            ) : (
              <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden px-3 pb-2 sm:gap-4 sm:px-6 sm:pb-5 landscape:flex-row lg:flex-row">
                {/* 左：章节 + 关卡列表 */}
                <div className="flex max-h-[40%] min-h-0 shrink-0 flex-col gap-1.5 landscape:max-h-none landscape:w-[43%] lg:w-[38%] xl:w-[34%]">
                  <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none" role="tablist" aria-label="章节">
                    {chapters.map((chapter) => {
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
                          className={`relative inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium tracking-wider transition-colors duration-200 sm:px-4 sm:text-sm ${FOCUS_RING} ${
                            active
                              ? 'border-gold-300/70 bg-gold-400/18 text-gold-200'
                              : 'border-white/10 bg-ink-950/45 text-mist-300 hover:border-gold-300/35 hover:text-mist-100'
                          }`}
                        >
                          <span className="font-display">第{chapter.chapter}章</span>
                          <span>{chapter.chapterName}</span>
                          <span className="tabular rounded-full bg-ink-950/60 px-1.5 text-[10px] text-mist-300">
                            {clearedCount}/{chapter.stages.length}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div
                    data-testid="stage-list"
                    className="thin-scroll flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto pr-1 sm:gap-2"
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
                          className={`group relative flex shrink-0 items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left transition-[border-color,background-color,transform] duration-150 active:scale-[0.99] sm:gap-3 sm:px-3.5 sm:py-2.5 ${FOCUS_RING} ${
                            active
                              ? 'border-gold-300/75 bg-gold-400/12 shadow-[0_0_22px_rgba(244,211,130,0.14)]'
                              : 'border-white/10 bg-ink-950/50 hover:border-gold-300/40 hover:bg-ink-800/60'
                          } ${locked ? 'opacity-70' : ''}`}
                        >
                          <span
                            className={`tabular flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border font-display text-sm font-bold sm:h-10 sm:w-10 sm:text-base ${
                              active
                                ? 'border-gold-300/70 bg-gold-400/20 text-gold-200'
                                : 'border-white/12 bg-ink-900/70 text-mist-300'
                            }`}
                          >
                            {locked ? <Lock size={15} aria-hidden="true" /> : `${stage.chapter}-${stage.index}`}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center gap-1.5">
                              <span className="truncate text-sm font-semibold text-mist-100 sm:text-[15px]">{stage.name}</span>
                              <span className={`shrink-0 rounded-md border px-1.5 py-px text-[10px] leading-tight ${diff.className}`}>
                                {diff.label}
                              </span>
                              {cleared ? (
                                <span className="hidden shrink-0 rounded-md border border-jade-300/35 bg-jade-500/15 px-1.5 py-px text-[10px] leading-tight text-jade-300 sm:inline">
                                  已通关
                                </span>
                              ) : null}
                            </span>
                            <span className="mt-0.5 flex items-center gap-2 text-[11px] text-mist-300">
                              <span className="tabular inline-flex items-center gap-1">
                                <Coins size={11} aria-hidden="true" className="text-gold-300/80" />
                                推荐战力 {formatNumber(stage.recommendedPower)}
                              </span>
                              <span className="tabular inline-flex items-center gap-1">
                                <Zap size={11} aria-hidden="true" className="text-gold-300/80" />
                                {stage.staminaCost}
                              </span>
                              {cleared ? <Stars count={progress?.stars ?? 0} size={11} /> : null}
                            </span>
                          </span>
                          <ChevronRight
                            size={16}
                            aria-hidden="true"
                            className={`shrink-0 transition-transform ${active ? 'translate-x-0.5 text-gold-300' : 'text-mist-500'}`}
                          />
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 右：关卡详情 */}
                {selectedStage ? (
                  <div
                    data-testid="stage-detail"
                    className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-gold-300/25 bg-ink-950/55 shadow-[inset_0_1px_0_rgba(244,211,130,0.12)]"
                  >
                    <div className="thin-scroll min-h-0 flex-1 overflow-y-auto p-2.5 sm:p-4">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-[11px] text-gold-300/90 sm:text-xs">
                            <Trophy size={12} aria-hidden="true" />
                            第{selectedStage.chapter}章 · {selectedStage.chapterName} · 第 {selectedStage.index} 关
                          </div>
                          <h2 className="gold-text mt-0.5 font-display text-xl font-semibold tracking-wide sm:text-2xl">
                            {selectedStage.name}
                          </h2>
                        </div>
                        <div className="flex flex-col items-end gap-1">
                          <span className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${DIFFICULTY_META[selectedStage.difficulty].className}`}>
                            {DIFFICULTY_META[selectedStage.difficulty].label}关卡
                          </span>
                          {stageCleared ? (
                            <Stars count={selectedStars} size={15} />
                          ) : (
                            <span className="text-[11px] text-mist-500">尚未通关</span>
                          )}
                        </div>
                      </div>

                      <p className="mt-1.5 text-xs leading-relaxed text-mist-300 sm:mt-2 sm:text-[13px]">
                        {selectedStage.description}
                      </p>

                      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] sm:mt-3 sm:gap-2 sm:text-xs">
                        <span className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-ink-900/60 px-2 py-1 text-mist-100">
                          <Coins size={12} className="text-gold-300" aria-hidden="true" />
                          推荐战力 <span className="tabular font-semibold text-gold-200">{formatNumber(selectedStage.recommendedPower)}</span>
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-ink-900/60 px-2 py-1 text-mist-100">
                          <Zap size={12} className="text-gold-300" aria-hidden="true" />
                          消耗粮草 <span className="tabular font-semibold text-gold-200">{selectedStage.staminaCost}</span>
                        </span>
                        {combatPower < selectedStage.recommendedPower ? (
                          <span className="inline-flex items-center gap-1 rounded-lg border border-cinnabar-400/40 bg-cinnabar-500/12 px-2 py-1 text-cinnabar-400">
                            <ShieldAlert size={12} aria-hidden="true" />
                            战力低于推荐，可先布阵或强化
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-lg border border-jade-300/35 bg-jade-500/12 px-2 py-1 text-jade-300">
                            <Heart size={12} aria-hidden="true" />
                            战力充足，可一战
                          </span>
                        )}
                      </div>

                      <div className="mt-2.5 sm:mt-4">
                        <div className="mb-1.5 flex items-center gap-1.5 text-xs font-medium tracking-wider text-gold-200/90">
                          <Swords size={13} aria-hidden="true" />
                          守关敌将 <span className="tabular text-mist-500">×{selectedStage.enemies.length}</span>
                        </div>
                        <div className="grid grid-cols-1 gap-1.5 min-[420px]:grid-cols-2 sm:gap-2 lg:grid-cols-3">
                          {selectedStage.enemies.map((enemy) => (
                            <EnemyCard key={`${enemy.slot}-${enemy.heroId}`} enemy={enemy} />
                          ))}
                        </div>
                      </div>

                      <div className="mt-2.5 grid gap-2 sm:mt-4 sm:grid-cols-2 sm:gap-3">
                        <div className="rounded-xl border border-gold-300/20 bg-gold-400/[0.06] p-2 sm:p-2.5">
                          <div className="mb-1 text-[11px] font-medium tracking-wider text-gold-200">首通奖励</div>
                          <RewardChips rewards={selectedStage.firstClearRewards} emptyText="无首通额外奖励" />
                        </div>
                        <div className="rounded-xl border border-white/10 bg-white/[0.03] p-2 sm:p-2.5">
                          <div className="mb-1 text-[11px] font-medium tracking-wider text-mist-300">常规掉落</div>
                          <RewardChips rewards={selectedStage.normalRewards} emptyText="无常规掉落" />
                        </div>
                      </div>
                    </div>

                    {/* 底部操作条 */}
                    <div className="flex shrink-0 items-center gap-2 border-t border-gold-300/20 bg-ink-950/80 px-2.5 py-2 sm:gap-3 sm:px-4 sm:py-3">
                      <div className="min-w-0 flex-1 text-[11px] leading-snug text-mist-300 sm:text-xs">
                        {stageLocked ? (
                          <span className="inline-flex items-center gap-1 text-cinnabar-400">
                            <Lock size={12} aria-hidden="true" /> 请先通关前置关卡
                          </span>
                        ) : !staminaEnough ? (
                          <span className="inline-flex items-center gap-1 text-cinnabar-400">
                            <Zap size={12} aria-hidden="true" /> 粮草不足（需要 {selectedStage.staminaCost}）
                          </span>
                        ) : stageCleared ? (
                          <span>
                            已通关 · 可再次挑战或消耗粮草<b className="text-gold-200">扫荡</b>快速获取掉落
                          </span>
                        ) : (
                          <span>
                            挑战将消耗 <b className="tabular text-gold-200">{selectedStage.staminaCost}</b> 粮草 · 战报由服务端确定性引擎生成
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        data-testid="replay-btn"
                        onClick={() => selectedStage && void watchReplay(selectedStage.stageId)}
                        disabled={!selectedReplayId || anyPending}
                        title={selectedReplayId ? '回放最近一次权威战报录像' : '挑战一次该关卡后可回放录像'}
                        className={`inline-flex shrink-0 items-center gap-1 rounded-full border border-gold-300/40 bg-gold-400/10 px-3 text-xs font-semibold text-gold-200 hover:bg-gold-400/20 disabled:cursor-not-allowed disabled:opacity-35 sm:px-4 sm:text-sm ${TOUCH_TARGET} ${FOCUS_RING}`}
                      >
                        <Play size={14} aria-hidden="true" />
                        录像回放
                      </button>
                      <button
                        type="button"
                        data-testid="sweep-btn"
                        onClick={() => void sweep(selectedStage.stageId, 1)}
                        disabled={!stageCleared || stageLocked || anyPending}
                        className={`jade-button inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-semibold sm:px-4 sm:text-sm ${TOUCH_TARGET} ${FOCUS_RING} disabled:cursor-not-allowed disabled:opacity-40`}
                      >
                        {sweeping ? <Sparkles size={15} className="animate-spin" aria-hidden="true" /> : <Zap size={15} aria-hidden="true" />}
                        {sweeping ? '扫荡中…' : '扫荡'}
                      </button>
                      <button
                        type="button"
                        data-testid="challenge-btn"
                        onClick={() => void challenge(selectedStage.stageId)}
                        disabled={stageLocked || !staminaEnough || anyPending}
                        className={`gold-cta inline-flex shrink-0 items-center gap-1.5 rounded-full px-4 text-sm font-bold tracking-wider sm:px-6 ${TOUCH_TARGET} ${FOCUS_RING} disabled:cursor-not-allowed disabled:opacity-45`}
                      >
                        {challenging ? <Sparkles size={16} className="animate-spin" aria-hidden="true" /> : <Swords size={16} aria-hidden="true" />}
                        {challenging ? '出战中…' : stageCleared ? '再战' : '挑战'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-1 items-center justify-center text-sm text-mist-300">请选择左侧关卡查看详情</div>
                )}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
