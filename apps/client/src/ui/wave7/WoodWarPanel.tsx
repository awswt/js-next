/**
 * 阶段 7 · T7-A2 41 木人机关 主面板 + 多段连斩回放衔接 + 控制器。
 * ref: docs/plans/PHASE-7-TASK-LIST.md T7-A2 §8 前端实现
 * ref: js-origin/source/Assembly-CSharp/WoodWarUI.cs（三态卡片/连斩结算/快速挑战）
 * // ref: docs/plans/PHASE-7-TASK-LIST.md T7-A2 §9 前端 #13~#16
 */
import { useEffect, useRef, useState } from 'react';
import { Gift, HelpCircle, History, Swords, Zap } from 'lucide-react';
import {
  calcWoodWarUiLevel,
  formatDurationHms,
  formatOriginalText,
  formatWoodWarNumber,
  type BattleReport,
  type WoodWarChallengeResponse,
  type WoodWarClaimResponse,
  type WoodWarFastCompleteResponse,
  type WoodWarInfoResponse,
  type WoodWarLastReplayResponse,
  type WoodWarRankingResponse,
} from '@js/shared';
import { woodWarApi } from '../../net/wood-war-api';
import { usePlayerStore } from '../../stores/player-store';
import { useSpectateStore } from '../../stores/spectate-store';
import { useUiStore } from '../../stores/ui-store';
import { FOCUS_RING } from '../lib/styles';
import { openReportReplay } from '../panels/wp15/Wp15Shared';
import { WoodWarReplayChainBarView } from './WoodWarReplayChainBar';
import { Wave7Dialog } from './Wave7Dialog';
import { useWave7aUiStore } from './wave7a-ui-store';

export const WOOD_WAR_RANK_LIMIT = 10;
export const WOOD_WAR_FAST_EXHAUSTED_TEXT = '今日已用完快速挑战，每天20:00刷新快速挑战';

type WoodWarBusy = null | 'challenge' | 'claim' | 'fast';

export type WoodWarOverlay =
  | { readonly kind: 'result'; readonly result: WoodWarChallengeResponse }
  | { readonly kind: 'fast'; readonly result: WoodWarFastCompleteResponse }
  | { readonly kind: 'claim'; readonly result: WoodWarClaimResponse }
  | { readonly kind: 'help' }
  | null;

export interface WoodWarReplayChain {
  readonly reports: readonly BattleReport[];
  readonly startTurnIndices: readonly number[];
  readonly index: number;
  readonly layer: number;
  readonly challengeLevel: number;
  readonly autoNext: boolean;
}

export interface WoodWarUiSnapshot {
  readonly open: boolean;
  readonly loading: boolean;
  readonly busy: WoodWarBusy;
  readonly info: WoodWarInfoResponse | null;
  readonly ranking: WoodWarRankingResponse | null;
  readonly error: string | null;
  readonly overlay: WoodWarOverlay;
  readonly replayChain: WoodWarReplayChain | null;
  readonly playingSegment: boolean;
}

export interface WoodWarToast {
  tone: 'success' | 'error' | 'info' | 'reward';
  title: string;
  message?: string;
}

export interface WoodWarApiPort {
  info: () => Promise<WoodWarInfoResponse>;
  challenge: (body: { requestId: string }) => Promise<WoodWarChallengeResponse>;
  claim: (body: { requestId: string }) => Promise<WoodWarClaimResponse>;
  fastComplete: (body: { requestId: string }) => Promise<WoodWarFastCompleteResponse>;
  ranking: (limit?: number) => Promise<WoodWarRankingResponse>;
  lastReplay: () => Promise<WoodWarLastReplayResponse>;
}

export interface WoodWarControllerDeps {
  readonly api?: WoodWarApiPort;
  readonly pushToast?: (toast: WoodWarToast) => unknown;
  readonly refreshPlayer?: () => unknown;
  readonly openReplay?: (
    report: BattleReport,
    options: { won: boolean; title: string; opponentName: string },
  ) => void;
  readonly isSpectateClosed?: () => boolean;
  readonly onChange?: (snapshot: WoodWarUiSnapshot) => void;
}

function makeWoodWarRequestId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message.trim().length > 0
    ? error.message.trim()
    : '操作失败，请稍后重试';
}

const EMPTY_SNAPSHOT: WoodWarUiSnapshot = {
  open: false,
  loading: false,
  busy: null,
  info: null,
  ranking: null,
  error: null,
  overlay: null,
  replayChain: null,
  playingSegment: false,
};

export class WoodWarController {
  private readonly deps: Required<Pick<WoodWarControllerDeps, 'api' | 'pushToast' | 'refreshPlayer' | 'openReplay' | 'isSpectateClosed' | 'onChange'>>;
  private snap: WoodWarUiSnapshot = EMPTY_SNAPSHOT;

  constructor(deps: WoodWarControllerDeps = {}) {
    this.deps = {
      api: deps.api ?? woodWarApi,
      pushToast: deps.pushToast ?? ((toast) => useUiStore.getState().pushToast(toast)),
      refreshPlayer: deps.refreshPlayer ?? (() => usePlayerStore.getState().fetchState({ silent: true })),
      openReplay:
        deps.openReplay ??
        ((report, options) =>
          openReportReplay(report, {
            won: options.won,
            title: options.title,
            opponentName: options.opponentName,
            source: 'replay',
          })),
      isSpectateClosed: deps.isSpectateClosed ?? (() => useSpectateStore.getState().session === null),
      onChange: deps.onChange ?? (() => undefined),
    };
  }

  snapshot(): WoodWarUiSnapshot {
    return this.snap;
  }

  private set(patch: Partial<WoodWarUiSnapshot>): void {
    this.snap = { ...this.snap, ...patch };
    this.deps.onChange(this.snap);
  }

  /** 打开面板：加载 info + 今日榜单。 */
  async open(): Promise<void> {
    this.set({ open: true, loading: true, error: null });
    try {
      const [info, ranking] = await Promise.all([
        this.deps.api.info(),
        this.deps.api.ranking(WOOD_WAR_RANK_LIMIT).catch(() => null),
      ]);
      this.set({ info, ranking: ranking ?? this.snap.ranking, loading: false });
    } catch (error) {
      // 例如未达 Lv.30：展示服务端权威拒绝文案
      this.set({ error: errorMessage(error), loading: false });
    }
  }

  close(): void {
    this.set({ open: false, overlay: null, error: null });
  }

  async help(): Promise<void> {
    this.set({ overlay: { kind: 'help' } });
  }

  closeOverlay(): void {
    const overlay = this.snap.overlay;
    this.set({ overlay: null });
    if (overlay?.kind === 'claim') {
      // 关闭领奖结果后刷新服务端状态，确保已领奖不重复出现
      void this.refreshInfo();
    }
  }

  private async refreshInfo(): Promise<void> {
    try {
      const [info, ranking] = await Promise.all([
        this.deps.api.info(),
        this.deps.api.ranking(WOOD_WAR_RANK_LIMIT).catch(() => null),
      ]);
      this.set({ info, ranking: ranking ?? this.snap.ranking });
    } catch {
      // 静默：保留当前服务端权威快照
    }
  }

  private async refreshRankingOnly(): Promise<void> {
    try {
      const ranking = await this.deps.api.ranking(WOOD_WAR_RANK_LIMIT);
      this.set({ ranking });
    } catch {
      // 榜单刷新失败不影响主流程
    }
  }

  private patchInfoFromStatus(status: WoodWarInfoResponse['status'], extra?: Partial<WoodWarInfoResponse>): void {
    const info = this.snap.info;
    if (!info) return;
    this.set({ info: { ...info, ...extra, status } });
  }

  async challenge(): Promise<void> {
    if (this.snap.busy !== null) return;
    this.set({ busy: 'challenge' });
    try {
      const result = await this.deps.api.challenge({ requestId: makeWoodWarRequestId('woodwar_challenge') });
      this.patchInfoFromStatus(result.rewardStatus, {
        lastReplaySummary: {
          hasReplay: result.reportCount > 0,
          reportCount: result.reportCount,
          waveCount: result.waveCount,
          challengeLevel: result.nextChallengeLevel,
        },
      });
      this.set({ overlay: { kind: 'result', result } });
      await this.refreshRankingOnly();
    } catch (error) {
      this.deps.pushToast({ tone: 'error', title: '挑战失败', message: errorMessage(error) });
    } finally {
      this.set({ busy: null });
    }
  }

  async claim(): Promise<void> {
    if (this.snap.busy !== null) return;
    const info = this.snap.info;
    if (!info || !info.status.player.canTake) return;
    this.set({ busy: 'claim' });
    try {
      const result = await this.deps.api.claim({ requestId: makeWoodWarRequestId('woodwar_claim') });
      this.patchInfoFromStatus(result.rewardStatus);
      this.set({ overlay: { kind: 'claim', result } });
      if (result.claimed && result.expGranted > 0) {
        this.deps.pushToast({
          tone: 'reward',
          title: '领奖成功',
          message: `恭喜获得经验值 +${result.expGranted}`,
        });
        void this.deps.refreshPlayer();
      } else {
        this.deps.pushToast({ tone: 'info', title: '木人机关', message: '暂无可领取奖励' });
      }
    } catch (error) {
      this.deps.pushToast({ tone: 'error', title: '领奖失败', message: errorMessage(error) });
    } finally {
      this.set({ busy: null });
    }
  }

  async fastComplete(): Promise<void> {
    if (this.snap.busy !== null) return;
    const info = this.snap.info;
    if (!info) return;
    if (info.status.player.fastChallengeLeftTimes <= 0) {
      // 遵循仓库“尽量不禁用，点击给反馈”原则：次数为 0 时仅提示不请求
      this.deps.pushToast({ tone: 'info', title: '木人机关', message: WOOD_WAR_FAST_EXHAUSTED_TEXT });
      return;
    }
    this.set({ busy: 'fast' });
    try {
      const result = await this.deps.api.fastComplete({ requestId: makeWoodWarRequestId('woodwar_fast') });
      this.patchInfoFromStatus(result.status, {
        lastReplaySummary: {
          hasReplay: result.waveCount > 0 || result.enemyCount > 0,
          reportCount: 1,
          waveCount: result.waveCount,
          challengeLevel: result.levelFinished ? result.status.player.nextChallengeLevel : result.status.player.challengeLevel,
        },
      });
      if (result.state === 'REWARD') {
        this.deps.pushToast({ tone: 'success', title: '快速挑战完成', message: '快速挑战完成，获得可领取奖励！' });
      } else if (result.state === 'FINISH') {
        this.set({ overlay: { kind: 'fast', result } });
      } else {
        this.deps.pushToast({ tone: 'info', title: '快速挑战完成', message: '未能击破木人，请提升实力后再试' });
      }
      await this.refreshRankingOnly();
    } catch (error) {
      this.deps.pushToast({ tone: 'error', title: '快速挑战失败', message: errorMessage(error) });
    } finally {
      this.set({ busy: null });
    }
  }

  /** 结算弹窗 / 快速挑战弹窗中的「观看回放 / 观看本场回放」。 */
  openResultReplay(): void {
    const overlay = this.snap.overlay;
    if (overlay?.kind === 'result') {
      const foughtLevel =
        overlay.result.rewardStatus.player.challengeLevel > 0
          ? overlay.result.rewardStatus.player.challengeLevel
          : overlay.result.nextChallengeLevel;
      this.startReplayChain(
        overlay.result.replayPayload.reports as unknown as BattleReport[],
        overlay.result.replayPayload.startTurnIndices,
        foughtLevel,
      );
      return;
    }
    if (overlay?.kind === 'fast') {
      void this.openLastReplay();
    }
  }

  /** 主面板「回放上次挑战」：服务端 last-replay 返回最近一次战报。 */
  async openLastReplay(): Promise<void> {
    try {
      const payload = await this.deps.api.lastReplay();
      if (!payload.hasReplay || payload.reports.length === 0) {
        this.deps.pushToast({ tone: 'info', title: '木人机关', message: '暂无可回放的连斩战报' });
        return;
      }
      this.startReplayChain(
        payload.reports as unknown as BattleReport[],
        payload.startTurnIndices,
        payload.challengeLevel,
      );
    } catch (error) {
      this.deps.pushToast({ tone: 'error', title: '回放加载失败', message: errorMessage(error) });
    }
  }

  private startReplayChain(reports: readonly BattleReport[], startTurnIndices: readonly number[], challengeLevel: number): void {
    if (reports.length === 0) {
      this.deps.pushToast({ tone: 'info', title: '木人机关', message: '暂无可回放的连斩战报' });
      return;
    }
    const info = this.snap.info;
    const layer = info ? Math.max(1, woodWarLayerFor(info, challengeLevel)) : 1;
    this.set({
      overlay: null,
      replayChain: {
        reports,
        startTurnIndices,
        index: 0,
        layer,
        challengeLevel,
        autoNext: true,
      },
    });
    this.playSegment(0);
  }

  private playSegment(index: number): void {
    const chain = this.snap.replayChain;
    if (!chain) return;
    const report = chain.reports[index];
    if (!report) return;
    this.set({
      replayChain: { ...chain, index },
      playingSegment: true,
    });
    this.deps.openReplay(report, {
      won: true,
      title: `木人机关 第${chain.layer}层 第${index + 1}/${chain.reports.length}段`,
      opponentName: '机关木人',
    });
  }

  nextReplaySegment(): void {
    const chain = this.snap.replayChain;
    if (!chain || chain.index >= chain.reports.length - 1) return;
    this.playSegment(chain.index + 1);
  }

  closeReplayChain(): void {
    this.set({ replayChain: null, playingSegment: false });
  }

  setAutoNext(autoNext: boolean): void {
    const chain = this.snap.replayChain;
    if (!chain) return;
    this.set({ replayChain: { ...chain, autoNext } });
  }

  /** 由宿主定时轮询：当前段回放结束且勾选自动连播时衔接下一段。 */
  pollAutoReplay(): void {
    const chain = this.snap.replayChain;
    if (!chain || !chain.autoNext || !this.snap.playingSegment || !this.deps.isSpectateClosed()) return;
    if (chain.index < chain.reports.length - 1) {
      this.playSegment(chain.index + 1);
    } else {
      this.set({ playingSegment: false });
    }
  }
}

export function createWoodWarController(deps: WoodWarControllerDeps = {}): WoodWarController {
  return new WoodWarController(deps);
}

/* ------------------------------- 派生态辅助 ------------------------------- */

export function woodWarPlayState(info: WoodWarInfoResponse): 'init' | 'no' | 'ok' {
  if (info.status.rank <= 0) return 'init';
  return info.status.player.canTake ? 'ok' : 'no';
}

export function woodWarTargetLevel(info: WoodWarInfoResponse): number {
  const player = info.status.player;
  return player.nextChallengeLevel > 0 ? player.nextChallengeLevel : info.startLevel;
}

/** 层号统一由服务端下发的模板参数（startLevel/levelIncrease/maxLayer）计算，客户端不硬编码 30/5。 */
export function woodWarLayerFor(info: WoodWarInfoResponse, challengeLevel: number): number {
  return calcWoodWarUiLevel(challengeLevel, info.startLevel, info.levelIncrease, info.maxLayer);
}

function bonusPrefix(name: string): string {
  return name.startsWith('第') ? '挑战等级奖励：' : '消灭敌人奖励：';
}

/* ------------------------------- 纯展示组件 ------------------------------- */

function StatChip({ label, value }: { label: string; value: string }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-lg border border-white/12 bg-white/[0.04] px-2 py-1 text-[12px] text-mist-200">
      <span className="text-mist-400">{label}</span>
      <span className="font-semibold text-mist-100">{value}</span>
    </span>
  );
}

function OverlayActionButtons({
  primaryLabel,
  primaryTestId,
  onPrimary,
  onClose,
}: {
  primaryLabel: string;
  primaryTestId: string;
  onPrimary: () => void;
  onClose: () => void;
}) {
  return (
    <div className="flex flex-wrap justify-end gap-2">
      <button
        type="button"
        data-testid={primaryTestId}
        onClick={onPrimary}
        className={`inline-flex min-h-[44px] items-center justify-center rounded-xl border border-gold-300/55 bg-gold-500/25 px-5 text-[14px] font-semibold text-gold-100 hover:bg-gold-500/35 ${FOCUS_RING}`}
      >
        {primaryLabel}
      </button>
      <button
        type="button"
        data-testid="wood-war-overlay-ok"
        onClick={onClose}
        className={`inline-flex min-h-[44px] items-center justify-center rounded-xl border border-white/15 bg-white/5 px-5 text-[14px] font-semibold text-mist-100 hover:bg-white/10 ${FOCUS_RING}`}
      >
        确定
      </button>
    </div>
  );
}

export function WoodWarResultDialog({
  result,
  info,
  passWavesRequired,
  onReplay,
  onClose,
}: {
  readonly result: WoodWarChallengeResponse;
  readonly info: WoodWarInfoResponse;
  readonly passWavesRequired: number;
  readonly onReplay: () => void;
  readonly onClose: () => void;
}) {
  const nextLayer = Math.max(1, woodWarLayerFor(info, result.nextChallengeLevel));
  return (
    <Wave7Dialog title="连斩战绩结算" subtitle="木人机关 · 本次连斩战报" testId="wood-war-result" onClose={onClose}>
      <div className="flex flex-col gap-3">
        <div
          data-testid="wood-war-result-summary"
          className="rounded-xl border border-gold-300/25 bg-ink-900/70 px-4 py-3 text-[14px] font-semibold leading-relaxed text-mist-100"
        >
          本次击败 {result.waveCount} 波 · 连斩 {result.enemyCount} 人 · 总伤害{' '}
          {formatWoodWarNumber(result.totalDamage)} · 消耗 {result.roundsUsed} 回合
        </div>
        {result.levelFinished ? (
          <p data-testid="wood-war-result-levelup" className="text-[20px] font-bold leading-snug text-gold-200">
            成功击败{passWavesRequired}波！下次可挑战第 {nextLayer} 层（更高级木人）
          </p>
        ) : null}
        {result.allCleared ? (
          <p data-testid="wood-war-result-allcleared" className="text-[16px] font-semibold text-emerald-300">
            {result.noticeText.trim().length > 0 ? result.noticeText : '木人机关已全部击破，登峰造极！'}
          </p>
        ) : null}
        <OverlayActionButtons
          primaryLabel="观看连斩回放"
          primaryTestId="wood-war-btn-watch-replay"
          onPrimary={onReplay}
          onClose={onClose}
        />
      </div>
    </Wave7Dialog>
  );
}

export function WoodWarFastResultDialog({
  result,
  info,
  passWavesRequired,
  onReplay,
  onClose,
}: {
  readonly result: WoodWarFastCompleteResponse;
  readonly info: WoodWarInfoResponse;
  readonly passWavesRequired: number;
  readonly onReplay: () => void;
  readonly onClose: () => void;
}) {
  const nextLayer = Math.max(1, woodWarLayerFor(info, result.status.player.nextChallengeLevel));
  return (
    <Wave7Dialog title="快速挑战战绩" subtitle="木人机关 · 快速挑战结算" testId="wood-war-fast-result" onClose={onClose}>
      <div className="flex flex-col gap-3">
        <div
          data-testid="wood-war-fast-summary"
          className="rounded-xl border border-gold-300/25 bg-ink-900/70 px-4 py-3 text-[14px] font-semibold leading-relaxed text-mist-100"
        >
          本次击败 {result.waveCount} 波 · 连斩 {result.enemyCount} 人 · 总伤害{' '}
          {formatWoodWarNumber(result.totalDamage)}
        </div>
        {result.levelFinished ? (
          <p data-testid="wood-war-fast-levelup" className="text-[19px] font-bold leading-snug text-gold-200">
            成功击败{passWavesRequired}波！下次可挑战第 {nextLayer} 层（更高级木人）
          </p>
        ) : null}
        <OverlayActionButtons
          primaryLabel="观看本场回放"
          primaryTestId="wood-war-fast-replay"
          onPrimary={onReplay}
          onClose={onClose}
        />
      </div>
    </Wave7Dialog>
  );
}

export function WoodWarClaimDialog({
  result,
  onClose,
}: {
  readonly result: WoodWarClaimResponse;
  readonly onClose: () => void;
}) {
  return (
    <Wave7Dialog title="领奖成功" subtitle="木人机关 · 里程碑经验奖励" testId="wood-war-claim-result" onClose={onClose}>
      <div className="flex flex-col gap-3">
        {result.claimed ? (
          <>
            <p data-testid="wood-war-claim-exp" className="text-[16px] font-bold text-gold-100">
              获得经验值 +{result.expGranted}
            </p>
            <ul className="flex flex-col gap-1 text-[13px] text-mist-200">
              {result.bonuses.map((bonus) => (
                <li key={`${bonus.type}-${bonus.label}`}>
                  {bonusPrefix(bonus.label)}
                  {bonus.label}
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="text-[14px] text-mist-200">暂无可领取奖励，继续挑战冲击更高成就吧！</p>
        )}
        <div className="flex justify-end">
          <button
            type="button"
            data-testid="wood-war-claim-ok"
            onClick={onClose}
            className={`inline-flex min-h-[44px] items-center justify-center rounded-xl border border-gold-300/55 bg-gold-500/25 px-5 text-[14px] font-semibold text-gold-100 hover:bg-gold-500/35 ${FOCUS_RING}`}
          >
            确定
          </button>
        </div>
      </div>
    </Wave7Dialog>
  );
}

export function WoodWarHelpDialog({
  info,
  onClose,
}: {
  readonly info: WoodWarInfoResponse;
  readonly onClose: () => void;
}) {
  const paragraphs = formatOriginalText(info.helpText)
    .split(/\n+/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  return (
    <Wave7Dialog title="玩法说明" subtitle="木人机关 · 规则与奖励" testId="wood-war-help" onClose={onClose}>
      <div className="flex flex-col gap-3 text-[13px] leading-relaxed text-mist-200">
        <section data-testid="wood-war-help-text" className="flex flex-col gap-1.5 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5">
          {paragraphs.length > 0 ? (
            paragraphs.map((line, index) => <p key={`help-${index}`}>{line}</p>)
          ) : (
            <p>挑战木人机关冲击更高层，每天20:00结算排名奖励。</p>
          )}
        </section>
        <section data-testid="wood-war-help-rewards" className="flex flex-col gap-2">
          <h3 className="font-semibold text-gold-200">奖励规则</h3>
          <ul className="flex flex-col gap-1">
            {info.waveMilestones.map((m) => (
              <li key={`help-wave-${m.waves}`}>
                消灭敌人奖励：累计击败 {m.waves} 波敌人 · 经验值 +{m.exp}
              </li>
            ))}
          </ul>
          <ul className="flex flex-col gap-1">
            {info.rankRewardTiers.map((tier) => (
              <li key={`help-rank-${tier.from}-${tier.to}`}>
                战绩排名奖励：第{tier.from}~{tier.to}名 · 经验值 +{tier.exp} · 声望 +{tier.reputation}
              </li>
            ))}
          </ul>
          <p className="text-[12px] text-mist-400">
            每日 {info.fastVipRequired} 以上 VIP 可享 {info.fastTimesPerDay} 次快速挑战，每天20:00刷新。
          </p>
        </section>
      </div>
    </Wave7Dialog>
  );
}

export interface WoodWarPanelViewProps {
  readonly info: WoodWarInfoResponse | null;
  readonly ranking: WoodWarRankingResponse | null;
  readonly loading: boolean;
  readonly busy: WoodWarBusy;
  readonly error: string | null;
  readonly overlay: WoodWarOverlay;
  readonly replayChain: WoodWarReplayChain | null;
  readonly vipLevel: number;
  readonly nowMs: number;
  readonly onClose: () => void;
  readonly onChallenge: () => void;
  readonly onClaim: () => void;
  readonly onFast: () => void;
  readonly onHelp: () => void;
  readonly onLastReplay: () => void;
  readonly onCloseOverlay: () => void;
  readonly onResultReplay: () => void;
  readonly onNextReplay: () => void;
  readonly onCloseReplayChain: () => void;
  readonly onToggleAuto: (next: boolean) => void;
}

export function WoodWarPanelView({
  info,
  ranking,
  loading,
  busy,
  error,
  overlay,
  replayChain,
  vipLevel,
  nowMs,
  onClose,
  onChallenge,
  onClaim,
  onFast,
  onHelp,
  onLastReplay,
  onCloseOverlay,
  onResultReplay,
  onNextReplay,
  onCloseReplayChain,
  onToggleAuto,
}: WoodWarPanelViewProps) {
  const showLoading = (loading || (!info && !error));
  return (
    <>
      <Wave7Dialog
        wide
        title="木人机关"
        subtitle="连斩木人 · 冲击更高层 · 每日20:00排名结算"
        testId="wood-war-panel"
        onClose={onClose}
      >
        {showLoading && !error ? (
          <div data-testid="wood-war-loading" className="py-10 text-center text-[14px] text-mist-300">
            正在进入木人机关…
          </div>
        ) : error && !info ? (
          <div data-testid="wood-war-error" className="flex flex-col items-center gap-3 py-10 text-center">
            <p className="text-[14px] font-semibold text-cinnabar-100">{error}</p>
            <button
              type="button"
              data-testid="wood-war-error-close"
              onClick={onClose}
              className={`inline-flex min-h-[44px] items-center justify-center rounded-xl border border-white/15 bg-white/5 px-5 text-[14px] font-semibold text-mist-100 ${FOCUS_RING}`}
            >
              知道了
            </button>
          </div>
        ) : info ? (
          <WoodWarPanelBody
            info={info}
            ranking={ranking}
            busy={busy}
            vipLevel={vipLevel}
            nowMs={nowMs}
            onChallenge={onChallenge}
            onClaim={onClaim}
            onFast={onFast}
            onHelp={onHelp}
            onLastReplay={onLastReplay}
          />
        ) : null}
      </Wave7Dialog>

      {overlay?.kind === 'result' && info ? (
        <WoodWarResultDialog
          result={overlay.result}
          info={info}
          passWavesRequired={info.passWavesRequired}
          onReplay={onResultReplay}
          onClose={onCloseOverlay}
        />
      ) : null}
      {overlay?.kind === 'fast' && info ? (
        <WoodWarFastResultDialog
          result={overlay.result}
          info={info}
          passWavesRequired={info.passWavesRequired}
          onReplay={onResultReplay}
          onClose={onCloseOverlay}
        />
      ) : null}
      {overlay?.kind === 'claim' ? (
        <WoodWarClaimDialog result={overlay.result} onClose={onCloseOverlay} />
      ) : null}
      {overlay?.kind === 'help' && info ? <WoodWarHelpDialog info={info} onClose={onCloseOverlay} /> : null}
      {replayChain ? (
        <WoodWarReplayChainBarView
          index={replayChain.index}
          total={replayChain.reports.length}
          layer={replayChain.layer}
          autoNext={replayChain.autoNext}
          onNext={onNextReplay}
          onClose={onCloseReplayChain}
          onToggleAuto={onToggleAuto}
        />
      ) : null}
    </>
  );
}

function WoodWarPanelBody({
  info,
  ranking,
  busy,
  vipLevel,
  nowMs,
  onChallenge,
  onClaim,
  onFast,
  onHelp,
  onLastReplay,
}: {
  readonly info: WoodWarInfoResponse;
  readonly ranking: WoodWarRankingResponse | null;
  readonly busy: WoodWarBusy;
  readonly vipLevel: number;
  readonly nowMs: number;
  readonly onChallenge: () => void;
  readonly onClaim: () => void;
  readonly onFast: () => void;
  readonly onHelp: () => void;
  readonly onLastReplay: () => void;
}) {
  const player = info.status.player;
  const state = woodWarPlayState(info);
  const targetLevel = woodWarTargetLevel(info);
  const targetLayer = Math.max(1, woodWarLayerFor(info, targetLevel));
  const bestLevel = player.challengeLevel > 0 ? player.challengeLevel : targetLevel;
  const bestLayer = Math.max(1, woodWarLayerFor(info, bestLevel));
  const fastLeft = player.fastChallengeLeftTimes;
  const remainingSec = Math.max(0, Math.floor((info.finishTimestamp - nowMs) / 1000));
  const rank = info.status.rank;
  const rows = ranking && ranking.list.length > 0 ? ranking.list : info.topRankings;
  const myRank = ranking && ranking.myRank > 0 ? ranking.myRank : rank;
  const totalBonusExp = player.bonuses.reduce((sum, bonus) => sum + bonus.param1, 0);
  const settlement = info.lastSettledRankReward;
  const rankText =
    rank > 50
      ? formatOriginalText('{0}名以外', rank)
      : rank > 0
        ? `第 ${rank} 名`
        : '未上榜';
  const myRankText =
    myRank > 50 ? formatOriginalText('{0}名以外', myRank) : myRank > 0 ? `第 ${myRank} 名` : '未上榜';
  const challengeLabel = busy === 'challenge' ? '战斗中…' : state === 'ok' ? '继续挑战' : '挑战';

  return (
    <div className="flex flex-col gap-3 lg:grid lg:grid-cols-[minmax(0,1fr)_300px] lg:items-start">
      <div className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2">
          <span
            data-testid="wood-war-vip-badge"
            className="inline-flex min-h-[28px] items-center rounded-lg border border-gold-300/45 bg-gold-500/15 px-2 text-[12px] font-bold text-gold-100"
          >
            VIP{vipLevel}
          </span>
          <span data-testid="wood-war-target" className="text-[14px] font-semibold text-gold-100">
            当前木人目标：{formatOriginalText('第{0}层({1}级)', targetLayer, targetLevel)}
          </span>
          <span className="ml-auto text-[12px] text-mist-300" data-testid="wood-war-fast-left">
            {vipLevel >= info.fastVipRequired
              ? `快速挑战剩余：${fastLeft} 次`
              : `VIP${info.fastVipRequired} 解锁快速挑战`}
          </span>
          <span
            data-testid="wood-war-countdown"
            className="w-full text-[12px] font-semibold text-emerald-300 sm:w-auto"
          >
            距 20:00 结算 {formatDurationHms(remainingSec)}
          </span>
        </div>

        <div
          data-testid="wood-war-state"
          data-state={state}
          className="flex flex-col gap-2 rounded-xl border border-gold-300/25 bg-ink-900/70 px-4 py-3"
        >
          {state === 'init' ? (
            <>
              <p className="text-[15px] font-bold text-gold-100">今日尚未参与挑战，立即出战开启连斩排名！</p>
              <p className="text-[13px] text-mist-300">
                当前挑战目标：
                {formatOriginalText('第{0}层({1}级)', targetLayer, targetLevel)} · 连续击败 {info.passWavesRequired}{' '}
                波即可升层
              </p>
            </>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-[15px] font-bold text-gold-100">
                  {state === 'ok' ? '有可领取奖励！' : '当日最佳战绩'}
                </p>
                {state === 'ok' ? (
                  <span
                    data-testid="wood-war-claim-badge"
                    className="inline-flex min-h-[28px] items-center rounded-full border border-emerald-300/55 bg-emerald-400/15 px-2 text-[12px] font-bold text-emerald-200"
                  >
                    有可领取奖励！
                  </span>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-2">
                <StatChip label="当前最佳层" value={`第 ${bestLayer} 层`} />
                <StatChip label="连斩" value={formatOriginalText('{0}斩', player.enemyCount)} />
                <StatChip label="总伤害" value={formatWoodWarNumber(player.totalDamage)} />
                <StatChip label="排名" value={rankText} />
              </div>
              {state === 'ok' ? (
                <div data-testid="wood-war-bonus-preview" className="mt-1 flex flex-col gap-1 rounded-lg border border-emerald-300/30 bg-emerald-400/[0.06] px-3 py-2">
                  <p className="text-[12px] font-semibold text-emerald-200">可领奖励明细</p>
                  {player.bonuses.map((bonus) => (
                    <p key={`bonus-${bonus.treasureType}-${bonus.param0}-${bonus.param1}`} className="text-[13px] text-mist-100">
                      {bonusPrefix(bonus.name)}
                      {bonus.name}
                    </p>
                  ))}
                  <p className="text-[13px] font-bold text-gold-100">
                    总奖励：{totalBonusExp.toLocaleString('en-US')} 经验值
                  </p>
                </div>
              ) : null}
              {settlement ? (
                <p data-testid="wood-war-last-settlement" className="text-[12px] text-mist-400">
                  上一期20:00结算：第 {settlement.rank} 名 · 经验值 +{settlement.exp} · 声望 +{settlement.reputation}
                </p>
              ) : null}
            </>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            data-testid="wood-war-btn-challenge"
            disabled={busy !== null}
            onClick={onChallenge}
            className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border px-5 text-[14px] font-semibold disabled:opacity-60 ${FOCUS_RING} ${
              state === 'ok'
                ? 'border-white/15 bg-white/5 text-mist-100 hover:bg-white/10'
                : 'border-gold-300/55 bg-gold-500/25 text-gold-100 hover:bg-gold-500/35'
            }`}
          >
            <Swords size={16} aria-hidden="true" />
            {challengeLabel}
          </button>
          {player.canTake ? (
            <button
              type="button"
              data-testid="wood-war-btn-claim"
              disabled={busy !== null}
              onClick={onClaim}
              className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-gold-300/55 bg-gold-500/25 px-5 text-[14px] font-semibold text-gold-100 hover:bg-gold-500/35 disabled:opacity-60 ${FOCUS_RING}`}
            >
              <Gift size={16} aria-hidden="true" />
              {busy === 'claim' ? '领取中…' : '领奖'}
            </button>
          ) : null}
          {vipLevel >= info.fastVipRequired ? (
            <button
              type="button"
              data-testid="wood-war-btn-fast"
              disabled={busy !== null}
              onClick={onFast}
              className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-sky-300/45 bg-sky-400/15 px-4 text-[13px] font-semibold text-sky-100 hover:bg-sky-400/25 disabled:opacity-60 ${FOCUS_RING}`}
            >
              <Zap size={16} aria-hidden="true" />
              {busy === 'fast' ? '快速挑战中…' : `快速挑战${fastLeft > 0 ? `（${fastLeft}次）` : ''}`}
            </button>
          ) : null}
          <button
            type="button"
            data-testid="wood-war-btn-help"
            onClick={onHelp}
            className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-4 text-[13px] font-semibold text-mist-100 hover:bg-white/10 ${FOCUS_RING}`}
          >
            <HelpCircle size={16} aria-hidden="true" />
            玩法说明
          </button>
          {info.lastReplaySummary?.hasReplay ? (
            <button
              type="button"
              data-testid="wood-war-btn-last-replay"
              onClick={onLastReplay}
              className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-4 text-[13px] font-semibold text-mist-100 hover:bg-white/10 ${FOCUS_RING}`}
            >
              <History size={16} aria-hidden="true" />
              回放上次挑战
            </button>
          ) : null}
        </div>
      </div>

      <aside
        data-testid="wood-war-ranking-list"
        className="flex min-w-0 flex-col gap-1.5 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5"
      >
        <h3 className="font-display text-[13px] font-semibold text-gold-200">今日前十排行</h3>
        <div className="grid grid-cols-[38px_minmax(0,1fr)_54px_46px_64px] gap-1 border-b border-white/10 pb-1 text-[11px] font-semibold text-mist-400">
          <span>名次</span>
          <span>主公</span>
          <span>层级</span>
          <span>斩敌</span>
          <span className="text-right">伤害</span>
        </div>
        {rows.slice(0, 10).map((row) => {
          const highlight = row.rank <= 3;
          const rowLayer = Math.max(1, row.layer > 0 ? row.layer : woodWarLayerFor(info, row.challengeLevel));
          return (
            <div
              key={`rank-${row.rank}-${row.playerId}`}
              data-testid={`wood-war-rank-row-${row.rank}`}
              className={`grid grid-cols-[38px_minmax(0,1fr)_54px_46px_64px] items-center gap-1 rounded-lg px-1 py-1 text-[12px] ${
                highlight
                  ? 'border border-gold-300/40 bg-gold-500/10 text-gold-100'
                  : 'text-mist-200'
              }`}
            >
              <span className="font-bold">{row.rank <= 3 ? `★${row.rank}` : row.rank}</span>
              <span className="truncate">{row.name}</span>
              <span>第{rowLayer}层</span>
              <span>{row.enemyCount}</span>
              <span className="text-right">{formatWoodWarNumber(row.totalDamage)}</span>
            </div>
          );
        })}
        {rows.length < 10 ? (
          <p
            data-testid="wood-war-ranking-empty"
            className="rounded-lg border border-dashed border-white/10 px-2 py-1.5 text-center text-[12px] text-mist-400"
          >
            虚位以待，快来挑战登榜！
          </p>
        ) : null}
        <p data-testid="wood-war-my-rank" className="mt-1 border-t border-white/10 pt-1.5 text-[12px] font-semibold text-gold-100">
          我的排名：{myRankText}
        </p>
      </aside>
    </div>
  );
}

/* -------------------------------- 宿主组件 -------------------------------- */

export function WoodWarPanel() {
  const open = useWave7aUiStore((state) => state.woodWarOpen);
  const closeStore = useWave7aUiStore((state) => state.closeWoodWar);
  const vipLevel = usePlayerStore((state) => state.snapshot?.player.vipLevel ?? 0);
  const [snap, setSnap] = useState<WoodWarUiSnapshot>(EMPTY_SNAPSHOT);
  const ctrlRef = useRef<WoodWarController | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const ctrl = createWoodWarController({ onChange: setSnap });
    ctrlRef.current = ctrl;
    return () => {
      ctrlRef.current = null;
    };
  }, []);

  useEffect(() => {
    const ctrl = ctrlRef.current;
    if (!ctrl) return;
    if (open) {
      setNowMs(Date.now());
      void ctrl.open();
    } else {
      ctrl.close();
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [open]);

  useEffect(() => {
    const timer = setInterval(() => {
      ctrlRef.current?.pollAutoReplay();
    }, 800);
    return () => clearInterval(timer);
  }, []);

  return (
    <>
      {open ? (
        <WoodWarPanelView
          info={snap.info}
          ranking={snap.ranking}
          loading={snap.loading}
          busy={snap.busy}
          error={snap.error}
          overlay={snap.overlay}
          replayChain={snap.replayChain}
          vipLevel={vipLevel}
          nowMs={nowMs}
          onClose={() => {
            ctrlRef.current?.close();
            closeStore();
          }}
          onChallenge={() => void ctrlRef.current?.challenge()}
          onClaim={() => void ctrlRef.current?.claim()}
          onFast={() => void ctrlRef.current?.fastComplete()}
          onHelp={() => void ctrlRef.current?.help()}
          onLastReplay={() => void ctrlRef.current?.openLastReplay()}
          onCloseOverlay={() => ctrlRef.current?.closeOverlay()}
          onResultReplay={() => ctrlRef.current?.openResultReplay()}
          onNextReplay={() => ctrlRef.current?.nextReplaySegment()}
          onCloseReplayChain={() => ctrlRef.current?.closeReplayChain()}
          onToggleAuto={(next) => ctrlRef.current?.setAutoNext(next)}
        />
      ) : snap.replayChain ? (
        <WoodWarReplayChainBarView
          index={snap.replayChain.index}
          total={snap.replayChain.reports.length}
          layer={snap.replayChain.layer}
          autoNext={snap.replayChain.autoNext}
          onNext={() => ctrlRef.current?.nextReplaySegment()}
          onClose={() => ctrlRef.current?.closeReplayChain()}
          onToggleAuto={(next) => ctrlRef.current?.setAutoNext(next)}
        />
      ) : null}
    </>
  );
}
