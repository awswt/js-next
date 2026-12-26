import { useEffect, useMemo, useState } from 'react';
import { Pause, Play, SkipBack, SkipForward } from 'lucide-react';
import type { BattleEvent, BattleReport } from '@js/shared';
import { formatNumber } from '../../lib/format';
import { SealButton } from '../kit';

function describeEvent(event: BattleEvent, nameOf: (id: string) => string): string {
  switch (event.kind) {
    case 'DAMAGE':
      return `${nameOf(event.sourceId)} → ${nameOf(event.targetId)} 造成 ${event.amount} 伤害${event.critical ? '（暴击）' : ''}${event.blocked ? '（格挡）' : ''}${event.killed ? ' · 击倒' : ''}`;
    case 'DODGE':
      return `${nameOf(event.targetId)} 闪避了 ${nameOf(event.sourceId)} 的攻击`;
    default:
      return String((event as { kind: string }).kind);
  }
}

interface FlatAction {
  round: number;
  actorId: string;
  actionType: string;
  skillName: string | null;
  events: BattleEvent[];
  actorHpAfter: number;
  actorRageAfter: number;
  isSpirit?: boolean;
}

export function BattleReportView({ report, defaultPlayerWon = true }: { report: BattleReport; defaultPlayerWon?: boolean }) {
  const flat = useMemo<FlatAction[]>(
    () =>
      report.rounds.flatMap((frame) =>
        [
          ...(frame.spiritActions ?? []).map((spiritAction) => ({
            round: frame.round,
            actorId: spiritAction.spiritId,
            actionType: 'SPIRIT_SKILL',
            skillName: spiritAction.skillName,
            events: spiritAction.events,
            actorHpAfter: 0,
            actorRageAfter: 0,
            isSpirit: true,
          })),
          ...frame.actions.map((action) => ({
            round: frame.round,
            actorId: action.actorId,
            actionType: action.actionType,
            skillName: action.skillName,
            events: action.events,
            actorHpAfter: action.actorHpAfter,
            actorRageAfter: action.actorRageAfter,
          })),
        ],
      ),
    [report],
  );
  const nameById = useMemo(() => {
    const map = new Map(report.finalUnits.map((unit) => [unit.id, unit.name]));
    for (const frame of report.rounds) {
      for (const spiritAction of frame.spiritActions ?? []) {
        map.set(spiritAction.spiritId, spiritAction.beastName);
      }
    }
    return map;
  }, [report]);
  const nameOf = (id: string) => nameById.get(id) ?? id;
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    setIndex(0);
    setPlaying(false);
  }, [report]);

  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => {
      setIndex((current) => {
        if (current >= flat.length - 1) {
          setPlaying(false);
          return current;
        }
        return current + 1;
      });
    }, 650);
    return () => window.clearInterval(timer);
  }, [playing, flat.length]);

  const current = flat[Math.min(index, Math.max(0, flat.length - 1))] ?? null;
  const playerWon = defaultPlayerWon;

  return (
    <div className="space-y-3" data-testid="battle-report-view">
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-gold-300/20 bg-ink-950/70 p-3 text-[12px]">
        <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${playerWon ? 'bg-jade-500/25 text-jade-200' : 'bg-cinnabar-500/25 text-cinnabar-200'}`}>
          {playerWon ? '凯旋大胜' : '遗憾惜败'}
        </span>
        <span className="rounded-full border border-gold-300/25 bg-white/[0.05] px-2.5 py-0.5 tabular-nums text-mist-100">
          共 {report.summary.roundsPlayed} 回合
        </span>
        <span className="rounded-full border border-gold-300/25 bg-white/[0.05] px-2.5 py-0.5 tabular-nums text-gold-200">
          我方伤害 {formatNumber(report.summary.playerTotalDamage)}
        </span>
        <span className="rounded-full border border-white/15 bg-white/[0.05] px-2.5 py-0.5 tabular-nums text-mist-200">
          敌方伤害 {formatNumber(report.summary.enemyTotalDamage)}
        </span>
      </div>

      <div className="rounded-2xl border border-gold-300/18 bg-ink-900/65 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <SealButton variant="secondary" disabled={index <= 0} onClick={() => { setPlaying(false); setIndex((v) => Math.max(0, v - 1)); }}>
            <SkipBack size={14} aria-hidden="true" /> 上一手
          </SealButton>
          <SealButton variant="primary" disabled={flat.length === 0} onClick={() => setPlaying((v) => !v)}>
            {playing ? <Pause size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />} {playing ? '暂停回放' : '自动回放'}
          </SealButton>
          <SealButton variant="secondary" disabled={index >= flat.length - 1} onClick={() => { setPlaying(false); setIndex((v) => Math.min(flat.length - 1, v + 1)); }}>
            下一手 <SkipForward size={14} aria-hidden="true" />
          </SealButton>
          <span className="ml-auto text-[12px] tabular-nums text-mist-300">
            {flat.length === 0 ? '本场无出手记录' : `第 ${index + 1} / ${flat.length} 手`}
          </span>
        </div>
        {current ? (
          <div className="mt-3 rounded-xl border border-gold-300/20 bg-ink-950/75 p-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-full bg-jade-500/20 px-2 py-0.5 font-semibold text-jade-200">第 {current.round} 回合</span>
              <span className="font-bold text-gold-100">{nameOf(current.actorId)}</span>
              <span className="text-mist-300">
                {current.actionType === 'SPIRIT_SKILL'
                  ? `灵兽降临 · 释放「${current.skillName ?? '灵兽技能'}」`
                  : current.actionType === 'ULTIMATE_SKILL'
                    ? `释放绝技「${current.skillName ?? '绝技'}」`
                    : current.actionType === 'NORMAL_ATTACK'
                      ? '普通攻击'
                      : current.actionType === 'STUN_SKIP'
                        ? '眩晕跳过'
                        : '持续伤害结算'}
              </span>
              {current.isSpirit ? null : (
                <span className="ml-auto text-[11px] tabular-nums text-mist-300">
                  余血 {formatNumber(current.actorHpAfter)} · 怒气 {current.actorRageAfter}
                </span>
              )}
            </div>
            <div className="mt-2 flex h-2 overflow-hidden rounded-full bg-white/10">
              <div className="h-full bg-gold-300" style={{ width: `${Math.min(100, ((index + 1) / Math.max(1, flat.length)) * 100)}%` }} />
            </div>
            <ul className="mt-2 space-y-1 text-xs text-mist-200">
              {current.events.map((event, eventIndex) => (
                <li key={eventIndex} className="rounded-lg bg-white/[0.04] px-2 py-1">
                  {describeEvent(event, nameOf)}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </div>
  );
}
