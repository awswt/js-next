import { CircleCheckBig, Gem, Gift, Star, Swords, TriangleAlert } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { CITY_EVENT_TYPE_LABELS } from '@js/shared';
import type { CityEventInteractResponse, CityEventType } from '@js/shared';
import { useUiStore } from '../../stores/ui-store';
import { formatNumber, formatPercent, formatRewards } from '../../lib/format';
import { ModalHeader } from '../components/ModalChrome';
import { RewardChips } from '../components/RewardChips';
import { FOCUS_RING, TOUCH_TARGET } from '../lib/styles';

const EVENT_ICONS: Record<CityEventType, LucideIcon> = {
  BEAST: Swords,
  TREASURE: Gift,
  ORE: Gem,
};

function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, value));
}

function HpRow({
  label,
  pct,
  tone,
}: {
  label: string;
  pct: number;
  tone: 'player' | 'enemy';
}) {
  const safePct = clampPct(pct);
  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-2 text-[10px] leading-none sm:text-[11px]">
        <span className="text-mist-300">{label}</span>
        <span
          className={`tabular font-semibold ${
            tone === 'player' ? 'text-jade-300' : 'text-cinnabar-400'
          }`}
        >
          {formatPercent(safePct / 100)}
        </span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full border border-gold-300/10 bg-ink-950/70">
        <div
          className={`h-full rounded-full transition-[width] duration-500 ease-out ${
            tone === 'player'
              ? 'bg-gradient-to-r from-jade-600 to-jade-300'
              : 'bg-gradient-to-r from-cinnabar-600 to-[#f19b87]'
          }`}
          style={{ width: `${safePct}%` }}
        />
      </div>
    </div>
  );
}

export function EventResultModal({ result }: { result: CityEventInteractResponse }) {
  const closeModal = useUiStore((state) => state.closeModal);
  const openModal = useUiStore((state) => state.openModal);
  const { event, rewards, battleReport: report } = result;
  const eventLabel = CITY_EVENT_TYPE_LABELS[event.eventType];
  const EventIcon = EVENT_ICONS[event.eventType];
  const summary = report?.summary ?? null;
  const winner = summary?.winnerSide ?? null;
  const failed = report !== null ? winner !== 'PLAYER' : event.status === 'EXPIRED';
  const battleWon = report !== null && winner === 'PLAYER';
  const beastDefeat = report !== null && winner !== 'PLAYER';
  const claimed = report === null && event.status === 'COMPLETED';

  let statusLabel = '处理成功';
  let statusDetail = '云城事件已妥善处理。';
  if (report !== null && winner !== 'PLAYER') {
    statusLabel = '挑战失利';
    statusDetail =
      event.eventType === 'BEAST'
        ? '灵兽仍盘踞，提升建筑后可再战'
        : '本次未能完成，整备后再来。';
  } else if (battleWon) {
    statusLabel = '战斗胜利';
    statusDetail = '灵兽已退散，云城重归安宁。';
  } else if (event.status === 'EXPIRED') {
    statusLabel = '事件已过期';
    statusDetail = '云气已散，等待下一次机缘。';
  } else if (claimed) {
    statusLabel = '已领取';
    statusDetail =
      event.eventType === 'TREASURE'
        ? '遗落宝箱已收入囊中。'
        : event.eventType === 'ORE'
          ? '灵矿已采撷，灵蕴入库。'
          : '云城事件已妥善处理。';
  } else if (event.eventType === 'BEAST') {
    statusLabel = '战斗胜利';
    statusDetail = '灵兽已退散，云城重归安宁。';
  }

  const actionLabel = rewards.length > 0 && !failed ? '收下奖励' : '知道了';
  const winnerLabel = winner === 'PLAYER' ? '我方' : winner === 'ENEMY' ? '敌方' : '未分胜负';

  return (
    <div className="flex max-h-[calc(100dvh_-_16px)] min-h-0 w-full flex-col">
      <ModalHeader
        eyebrow="云城异动 · 事件结算"
        title={eventLabel}
        badge={
          <span
            className={`rounded-lg border px-2 py-0.5 text-[10px] font-semibold leading-none ${
              failed
                ? 'border-cinnabar-500/40 bg-cinnabar-600/10 text-cinnabar-400'
                : 'border-jade-400/40 bg-jade-500/10 text-jade-300'
            }`}
          >
            {statusLabel}
          </span>
        }
        // 战败时灵兽仍在盘踞（服务端保持事件 ACTIVE 可再战），不能写成“异动已平息”
        subtitle={
          beastDefeat
            ? '战报已由云城记录，灵兽尚在盘踞；提升实力后可再次挑战。'
            : '异动已平息，奖励与战报已由云城结算。'
        }
        icon={<EventIcon size={20} strokeWidth={1.9} aria-hidden="true" />}
        onClose={closeModal}
      />

      <div className="thin-scroll min-h-0 flex-1 space-y-2.5 overflow-y-auto p-2.5 sm:p-3.5">
        <div
          className={`flex items-start gap-2 rounded-xl border px-2.5 py-2 ${
            failed
              ? 'border-cinnabar-500/30 bg-cinnabar-600/10'
              : 'border-jade-400/30 bg-jade-500/10'
          }`}
        >
          {failed ? (
            <TriangleAlert
              size={18}
              strokeWidth={2}
              aria-hidden="true"
              className="mt-0.5 shrink-0 text-cinnabar-400"
            />
          ) : (
            <CircleCheckBig
              size={18}
              strokeWidth={2}
              aria-hidden="true"
              className="mt-0.5 shrink-0 text-jade-300"
            />
          )}
          <div className="min-w-0">
            <p
              className={`font-display text-sm font-semibold tracking-wide sm:text-base ${
                failed ? 'text-cinnabar-400' : 'text-gold-200'
              }`}
            >
              {statusLabel}
            </p>
            <p className="mt-0.5 text-[11px] leading-snug text-mist-300 sm:text-xs">
              {statusDetail}
            </p>
          </div>
        </div>

        {failed ? (
          <section
            data-testid="wp12-defeat-growth-guides"
            aria-label="战败变强指引"
            className="rounded-xl border border-gold-300/25 bg-ink-950/30 p-2.5"
          >
            <h3 className="mb-1.5 text-xs font-semibold tracking-wide text-gold-200">
              原版变强指引 · 整备后再战
            </h3>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
              {(
                [
                  { label: '强化装备', modal: { type: 'equipment' } as const },
                  { label: '星灵科技', modal: { type: 'growth' } as const },
                  { label: '排兵布阵', modal: { type: 'campaign', initialMode: 'formation' } as const },
                  { label: '聚贤馆招募', modal: { type: 'recruit' } as const },
                ]
              ).map((item) => (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => openModal(item.modal)}
                  className={`inline-flex min-h-[44px] items-center justify-center rounded-lg border border-gold-300/30 bg-white/5 px-2 text-[12px] font-semibold text-mist-100 transition-[background-color,border-color] duration-150 hover:border-gold-200/70 hover:bg-white/10 ${FOCUS_RING}`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </section>
        ) : null}

        <section className="rounded-xl border border-gold-300/20 bg-ink-950/30 p-2.5">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold tracking-wide text-mist-100">
              {failed && rewards.length === 0 ? '战利品' : '获得奖励'}
            </h3>
            <span className="text-[10px] text-mist-500">
              {failed && rewards.length === 0 ? '未获得' : `${rewards.length} 项`}
            </span>
          </div>
          <RewardChips
            rewards={rewards}
            emptyText={failed ? '本次未获得奖励' : '本次未获得额外奖励'}
          />
          {rewards.length > 0 ? (
            <p className="mt-1.5 text-[10px] leading-snug text-mist-500">
              奖励合计：{formatRewards(rewards)}
            </p>
          ) : null}
        </section>

        {summary ? (
          <section className="rounded-xl border border-gold-300/20 bg-ink-950/30 p-2.5">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-mist-100">
                <Swords size={13} strokeWidth={2} aria-hidden="true" className="text-gold-300" />
                战报摘要
              </h3>
              <span
                className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold leading-none ${
                  winner === 'PLAYER'
                    ? 'border-jade-400/40 bg-jade-500/10 text-jade-300'
                    : 'border-cinnabar-500/40 bg-cinnabar-600/10 text-cinnabar-400'
                }`}
              >
                胜者：{winnerLabel}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
              <div className="rounded-lg border border-gold-300/10 bg-ink-900/40 px-2 py-1.5">
                <p className="text-[10px] leading-none text-mist-500">回合数</p>
                <p className="tabular mt-1 text-xs font-semibold leading-none text-mist-100 sm:text-sm">
                  {formatNumber(summary.roundsPlayed)} 回合
                </p>
              </div>
              <div className="rounded-lg border border-gold-300/10 bg-ink-900/40 px-2 py-1.5">
                <p className="text-[10px] leading-none text-mist-500">评价</p>
                <p
                  className="mt-1 flex items-center gap-0.5 leading-none"
                  aria-label={`${summary.stars} 星评价`}
                >
                  {[0, 1, 2].map((index) => (
                    <Star
                      key={index}
                      size={13}
                      strokeWidth={1.8}
                      aria-hidden="true"
                      className={
                        index < summary.stars ? 'text-gold-300' : 'text-mist-500/40'
                      }
                      fill={index < summary.stars ? 'currentColor' : 'none'}
                    />
                  ))}
                </p>
              </div>
              <div className="rounded-lg border border-gold-300/10 bg-ink-900/40 px-2 py-1.5">
                <p className="text-[10px] leading-none text-mist-500">存活数</p>
                <p className="tabular mt-1 text-[11px] font-semibold leading-none text-mist-100 sm:text-xs">
                  我方 {summary.playerSurvivors} · 敌方 {summary.enemySurvivors}
                </p>
              </div>
              <div className="rounded-lg border border-gold-300/10 bg-ink-900/40 px-2 py-1.5">
                <p className="text-[10px] leading-none text-mist-500">总伤害</p>
                <p className="tabular mt-1 text-[11px] font-semibold leading-none text-mist-100 sm:text-xs">
                  我方 {formatNumber(summary.playerTotalDamage)} · 敌方{' '}
                  {formatNumber(summary.enemyTotalDamage)}
                </p>
              </div>
            </div>

            <div className="mt-2.5 space-y-2">
              <HpRow label="我方剩余血量" pct={summary.playerHpPct} tone="player" />
              <HpRow label="敌方剩余血量" pct={summary.enemyHpPct} tone="enemy" />
            </div>
            <p
              data-testid="event-star-rule"
              className="mt-2 rounded-lg border border-gold-300/12 bg-ink-950/35 px-2 py-1 text-[11px] leading-snug text-mist-300"
            >
              评星规则：0阵亡=3★ · 1阵亡=2★ · 2+阵亡=1★
            </p>
          </section>
        ) : null}
      </div>

      <div className="shrink-0 border-t border-gold-300/16 bg-ink-950/20 p-3 sm:p-3.5">
        <button
          type="button"
          onClick={() => closeModal()}
          className={`gold-cta inline-flex w-full items-center justify-center gap-2 rounded-full px-5 text-sm font-bold tracking-wide ${TOUCH_TARGET} ${FOCUS_RING} transition-[transform,filter] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98]`}
        >
          <Gift size={16} strokeWidth={2} aria-hidden="true" />
          {actionLabel}
        </button>
      </div>
    </div>
  );
}
