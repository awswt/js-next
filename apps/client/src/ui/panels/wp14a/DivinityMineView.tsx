/**
 * Wave 6A · T6A-4 神格采矿纯展示视图（无副作用，供 renderToStaticMarkup 测试与面板复用）。
 * 全部使用卡片流与中文业务词，不暴露底层协议字段。
 */
import { Crown, Pickaxe, Shield, Sparkles } from 'lucide-react';
import type {
  DivinityBattleResponse,
  DivinityGuard,
  DivinityHarvestResponse,
  DivinityStateResponse,
} from '@js/shared';
import { formatNumber } from '../../../lib/format';
import { SealButton, StatLine } from '../../kit';

export interface DivinityMineViewProps {
  state: DivinityStateResponse;
  onHarvest: (harvestTimes: 1 | 2 | 3) => void;
  onBattle: (guardSlot: number) => void;
  onReplay?: (battle: DivinityBattleResponse) => void;
  lastBattle: DivinityBattleResponse | null;
  lastHarvest?: DivinityHarvestResponse | null;
  busyKey: string | null;
  /** 本地 1 秒递减的剩余冷却毫秒，归零后由面板重新拉取权威状态。 */
  cooldownRemainingMs: number;
  /** 玩家当前元宝余额；用于禁用元宝不足的收获档位。 */
  gold?: number;
  /** 嵌入到封神榜页签时去掉外层重复滚动与内边距，避免双层滚动条。 */
  embedded?: boolean;
  error?: string | null;
  onRetry?: () => void;
}

const HARVEST_TIERS: ReadonlyArray<{
  times: 1 | 2 | 3;
  label: string;
  goldCost: number;
}> = [
  { times: 1, label: '1x 免费收获', goldCost: 0 },
  { times: 2, label: '2x 元宝收获', goldCost: 10 },
  { times: 3, label: '3x 元宝收获', goldCost: 20 },
];

const COMPASS_DIRECTIONS = ['正东', '东南', '正南', '西南', '正西', '西北', '正北', '东北'] as const;
const ORDINALS = ['一', '二', '三', '四', '五'] as const;

function guardDirection(position: DivinityGuard['position']): string {
  const angle = Math.atan2(position.z, position.x);
  const index = Math.round(((angle + Math.PI * 2) % (Math.PI * 2)) / (Math.PI / 4)) % 8;
  return COMPASS_DIRECTIONS[index] ?? '镇守中';
}

function cooldownSeconds(ms: number): number {
  return Math.max(0, Math.ceil(ms / 1000));
}

export function DivinityMineView({
  state,
  onHarvest,
  onBattle,
  onReplay,
  lastBattle,
  lastHarvest = null,
  busyKey,
  cooldownRemainingMs,
  gold,
  embedded = false,
  error = null,
  onRetry,
}: DivinityMineViewProps) {
  const cdSec = cooldownSeconds(cooldownRemainingMs);
  const inCooldown = cdSec > 0;
  const noHarvestLeft = state.harvestRemaining === 0;
  const busy = busyKey !== null;

  return (
    <div
      data-testid="divinity-mine-view"
      className={embedded ? 'min-h-0' : 'thin-scroll h-full min-h-0 overflow-y-auto p-3'}
    >
      <section
        data-testid="divinity-mine-overview"
        className="mb-3 rounded-[16px] border border-gold-300/25 bg-ink-950/45 p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[16px] font-semibold text-gold-100">
            <Crown size={19} aria-hidden="true" />
            神格秘境 · 矿脉概览
          </div>
          <span className="rounded-full border border-gold-300/25 px-2 py-0.5 text-[12px] text-gold-200">
            日切周期 {state.dateKey}
          </span>
        </div>
        <div className="mt-3 grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2">
          <StatLine
            label="铭石余额"
            value={`${formatNumber(state.stoneBalance)} 铭石`}
          />
          <StatLine label="矿脉等级" value={`Lv.${state.mineLevel}`} />
          <StatLine
            label="今日收获"
            value={`${state.harvestTimesUsed}/${state.dailyHarvestLimit}（剩余 ${state.harvestRemaining} 次）`}
          />
          <StatLine
            label="守军进度"
            value={`${state.guards.filter((guard) => guard.defeated).length}/${state.guards.length} 名已击败`}
          />
        </div>
        <div className="mt-3 space-y-1.5 rounded-[14px] border border-gold-300/20 bg-gold-300/5 p-3 text-[12px] leading-relaxed text-mist-300">
          <p className="text-gold-100">
            {state.killall
              ? '全清加成 +5 已生效，当前矿脉收获产量已提升。'
              : '击败全部5名守军可享矿脉等级+5，收获产量大幅提升。'}
          </p>
          <p>铭石可用于神格槽升级材料不足时一键补足，形成采矿到神格养成的闭环。</p>
          <p>提升 VIP 等级可增加每日收获次数；每日 UTC 00:00 刷新收获次数与守军进度，铭石余额跨日保留。</p>
        </div>
      </section>

      <section
        data-testid="divinity-harvest-section"
        className="mb-3 rounded-[16px] border border-white/10 bg-white/[0.035] p-4"
      >
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[14px] font-semibold text-gold-100">
            <Pickaxe size={16} aria-hidden="true" />
            铭石收获
          </div>
          <span className="text-[12px] text-mist-300">
            单次基础产量 {formatNumber(state.baseStonePerHarvest)} 铭石
          </span>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {HARVEST_TIERS.map((tier) => {
            const shortGold = gold !== undefined && gold < tier.goldCost;
            const disabled = noHarvestLeft || shortGold || busy;
            return (
              <article
                key={tier.times}
                data-testid={`divinity-harvest-tier-${tier.times}`}
                className="flex flex-col justify-between gap-2 rounded-[14px] border border-white/10 bg-ink-950/40 p-3"
              >
                <div>
                  <div className="text-[14px] font-semibold text-gold-100">{tier.label}</div>
                  <div className="mt-1 text-[12px] text-mist-300">
                    {tier.goldCost === 0
                      ? '0 元宝'
                      : `${tier.goldCost} 元宝`}
                    {' · '}
                    预计得 {formatNumber(state.baseStonePerHarvest * tier.times)} 铭石
                  </div>
                  {shortGold && !noHarvestLeft ? (
                    <div className="mt-1 text-[11px] text-cinnabar-400">元宝不足</div>
                  ) : null}
                </div>
                <SealButton
                  variant={tier.times === 1 ? 'primary' : 'secondary'}
                  disabled={disabled}
                  loading={busyKey === `harvest:${tier.times}`}
                  onClick={() => onHarvest(tier.times)}
                  className="min-h-[44px] w-full px-3 text-[12px]"
                >
                  收获 {tier.times}x
                </SealButton>
              </article>
            );
          })}
        </div>
        {noHarvestLeft ? (
          <p
            data-testid="divinity-harvest-exhausted"
            className="mt-2 rounded-[14px] border border-cinnabar-400/25 bg-cinnabar-500/10 p-2.5 text-[12px] text-cinnabar-400"
          >
            今日收获次数已用完，UTC 日切后刷新或提升 VIP 等级增加次数。
          </p>
        ) : null}
        {lastHarvest ? (
          <p
            data-testid="divinity-harvest-result"
            className="mt-2 rounded-[14px] border border-jade-300/25 bg-jade-500/10 p-2.5 text-[12px] text-jade-300"
          >
            收获成功 · 获得铭石 +{formatNumber(lastHarvest.stoneOutput)}
            {lastHarvest.goldConsume > 0
              ? ` · 消耗元宝 ${formatNumber(lastHarvest.goldConsume)}`
              : ' · 免费档位'}
          </p>
        ) : null}
      </section>

      <section data-testid="divinity-guards-section" className="mb-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[14px] font-semibold text-gold-100">
            <Shield size={16} aria-hidden="true" />
            矿区守军（{state.guards.length}）
          </div>
          <span className="text-[12px] text-mist-300">
            {inCooldown ? `挑战冷却中 ${cdSec} s` : '击败守军可得铭石奖励'}
          </span>
        </div>
        <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
          {state.guards.map((guard, index) => {
            const key = `battle:${guard.slotIndex}`;
            const prevLocked = index > 0 && !state.guards[index - 1]?.defeated;
            const guardDisabled = guard.defeated || prevLocked || inCooldown || busy;
            const statusText = guard.defeated
              ? '已击败 ✓'
              : prevLocked
                ? `需先击败第 ${index} 名守军`
                : inCooldown
                  ? `挑战冷却中 ${cdSec} s`
                  : '可挑战';
            const buttonText = guard.defeated
              ? '已击败'
              : prevLocked
                ? '前置未击败'
                : inCooldown
                  ? `挑战冷却中 ${cdSec} s`
                  : '挑战守军';
            return (
              <article
                key={key}
                data-testid={`divinity-guard-${index + 1}`}
                className="rounded-[16px] border border-white/10 bg-white/[0.035] p-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 text-[14px] font-semibold text-gold-100">
                      <span>第 {index + 1} 名 · {guard.name}</span>
                      {index === state.guards.length - 1 ? (
                        <span className="rounded-full border border-cinnabar-400/40 bg-cinnabar-500/15 px-2 py-0.5 text-[11px] text-cinnabar-400">
                          首领
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-1 text-[12px] text-mist-300">
                      Lv.{guard.level} ·{' '}
                      {guard.levelDown > 0
                        ? `比玩家低 ${guard.levelDown} 级`
                        : '与玩家同级'}
                      {' · '}镇守方位 {guardDirection(guard.position)}
                    </div>
                  </div>
                  <span
                    aria-hidden="true"
                    className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full border border-gold-300/30 bg-ink-950/60 text-[12px] text-gold-200"
                  >
                    {ORDINALS[index] ?? index + 1}
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[12px]">
                  <span className="text-gold-200">击败奖励 +{guard.rewardStone} 铭石</span>
                  <span
                    className={
                      guard.defeated
                        ? 'text-jade-300'
                        : inCooldown
                          ? 'text-cinnabar-400'
                          : 'text-mist-200'
                    }
                  >
                    {statusText}
                  </span>
                </div>
                <div className="mt-2">
                  <SealButton
                    variant={guard.defeated || inCooldown ? 'secondary' : 'primary'}
                    disabled={guardDisabled}
                    loading={busyKey === key}
                    onClick={() => onBattle(guard.slotIndex)}
                    className="min-h-[44px] w-full px-3 text-[12px]"
                  >
                    {buttonText}
                  </SealButton>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {lastBattle ? (
        <section
          data-testid="divinity-battle-result"
          className="mb-3 rounded-[16px] border border-white/10 bg-white/[0.035] p-4"
        >
          <div className="mb-2 flex items-center gap-2 text-[14px] font-semibold text-gold-100">
            <Sparkles size={16} aria-hidden="true" />
            最近一次挑战
          </div>
          <p
            data-testid="divinity-battle-headline"
            className={`text-[14px] font-semibold ${lastBattle.won ? 'text-jade-300' : 'text-cinnabar-400'}`}
          >
            {lastBattle.won
              ? `挑战胜利 · 获得铭石 +${formatNumber(lastBattle.stoneGained)}`
              : `挑战失利 · 休整 ${Math.round(lastBattle.cooldownMs / 1000)} 秒后可再次挑战`}
          </p>
          {lastBattle.killall ? (
            <p
              data-testid="divinity-killall-banner"
              className="mt-2 rounded-[14px] border border-gold-300/35 bg-gold-300/10 p-2.5 text-[13px] font-semibold text-gold-100"
            >
              已全清守军！矿脉等级 +5，收获产量大幅提升
            </p>
          ) : null}
          <p className="mt-2 text-[12px] text-mist-300">
            战况：共 {lastBattle.battleReport.summary.roundsPlayed} 回合 ·{' '}
            {lastBattle.won ? '我方胜出' : '我方失利'} · 我方存活{' '}
            {lastBattle.battleReport.summary.playerSurvivors} 人 / 敌方存活{' '}
            {lastBattle.battleReport.summary.enemySurvivors} 人
          </p>
          {onReplay ? (
            <div className="mt-2">
              <SealButton
                variant="secondary"
                data-testid="divinity-battle-3d-replay"
                onClick={() => onReplay(lastBattle)}
                className="min-h-[40px] px-3 text-[12px]"
              >
                观看 3D 战报回放
              </SealButton>
            </div>
          ) : null}
        </section>
      ) : null}

      {error ? (
        <section
          data-testid="divinity-error"
          className="rounded-[14px] border border-cinnabar-400/30 bg-cinnabar-500/10 p-3"
        >
          <p className="text-[12px] text-cinnabar-400">{error}</p>
          {onRetry ? (
            <SealButton
              variant="secondary"
              onClick={onRetry}
              className="mt-2 min-h-[36px] px-3 text-[12px]"
            >
              重新同步
            </SealButton>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
