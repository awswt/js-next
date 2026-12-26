import { useEffect, useMemo, useRef, useState } from 'react';
import { Crown, Radio, Swords, Timer, Users } from 'lucide-react';
import { getFormationTemplate, normalizeFormationTemplateId } from '@js/shared';
import { usePlayerStore } from '../../stores/player-store';
import { useUiStore } from '../../stores/ui-store';
import { usePvpStore } from '../../stores/pvp-store';
import { useSpectateStore } from '../../stores/spectate-store';
import { buildPvpSpectateSession } from '../../scenes/battle/spectate';
import { formatNumber, formatRewards } from '../../lib/format';
import { SealButton, StageShell } from '../kit';
import { HeroAvatar } from '../phase5/kit';
import { BattleReportView } from '../phase5/BattleReportView';
import { FOCUS_RING } from '../lib/styles';
import {
  DEFAULT_FORMATION_LOCATIONS,
  FORMATION_CELL_LOCATIONS,
  buildLocationToSlotMap,
  formationLocationLabel,
} from './formation/formation-utils';
import { Wp13EntryAction } from './wp13/Wp13GuildNationPanel';

const DRAFT_SECONDS = 30;

export function PvpPanel() {
  const onClose = () => {
    usePvpStore.getState().cleanupSession();
    useUiStore.getState().closeModal();
  };
  const phase = usePvpStore((state) => state.phase);
  const queueStatus = usePvpStore((state) => state.queueStatus);
  const searchingCount = usePvpStore((state) => state.searchingCount);
  const room = usePvpStore((state) => state.room);
  const result = usePvpStore((state) => state.result);
  const error = usePvpStore((state) => state.error);
  const lastSubmitted = usePvpStore((state) => state.lastSubmitted);
  const joinQueue = usePvpStore((state) => state.joinQueue);
  const leaveQueue = usePvpStore((state) => state.leaveQueue);
  const createRoom = usePvpStore((state) => state.createRoom);
  const joinRoom = usePvpStore((state) => state.joinRoom);
  const leaveRoom = usePvpStore((state) => state.leaveRoom);
  const submitFormation = usePvpStore((state) => state.submitFormation);
  const clearResult = usePvpStore((state) => state.clearResult);

  const snapshot = usePlayerStore((state) => state.snapshot);
  const heroes = snapshot?.heroes ?? [];
  const [joinCode, setJoinCode] = useState('');
  const [draft, setDraft] = useState<Record<number, string>>({});
  const [selectedHeroId, setSelectedHeroId] = useState<string | null>(null);
  const [remaining, setRemaining] = useState(DRAFT_SECONDS);
  const serverOffsetRef = useRef(0);
  const formationTemplate = useMemo(
    () => getFormationTemplate(normalizeFormationTemplateId(snapshot?.formationTemplateId)),
    [snapshot?.formationTemplateId],
  );
  const formationLocations = formationTemplate?.locations ?? DEFAULT_FORMATION_LOCATIONS;
  const locationToSlot = useMemo(
    () => buildLocationToSlotMap(formationLocations),
    [formationLocations],
  );

  // 换房或进入新房间时重新预填默认阵容并清空旧选人（修 #1）
  useEffect(() => {
    if (!room) {
      setDraft({});
      setSelectedHeroId(null);
      return;
    }
    serverOffsetRef.current = room.serverTime - Date.now();
    if (snapshot) {
      const preset: Record<number, string> = {};
      for (const item of snapshot.formation) {
        if (item.slot >= 0 && item.slot < 8 && item.heroId) preset[item.slot] = item.heroId;
      }
      if (Object.keys(preset).length === 0) {
        heroes.slice(0, 8).forEach((hero, slot) => {
          preset[slot] = hero.id;
        });
      }
      setDraft(preset);
      setSelectedHeroId(null);
    }
  }, [room?.roomId]);

  useEffect(() => {
    if (!room) return;
    const update = () => {
      if (room.deadlineAt == null) {
        setRemaining(DRAFT_SECONDS);
        return;
      }
      const serverNow = Date.now() + serverOffsetRef.current;
      setRemaining(Math.max(0, Math.ceil((room.deadlineAt - serverNow) / 1000)));
    };
    update();
    const timer = window.setInterval(update, 250);
    return () => window.clearInterval(timer);
  }, [room?.roomId, room?.deadlineAt]);

  // 进入恢复会话，卸载时无论 Esc / 遮罩 / 返回键都执行幂等离队离房（修 #5）
  useEffect(() => {
    const state = usePvpStore.getState();
    if (state.phase === 'idle' || state.sessionClosed) {
      usePvpStore.setState({ phase: 'lobby', sessionClosed: false });
    }
    return () => {
      usePvpStore.getState().cleanupSession();
    };
  }, []);

  const myId = snapshot?.player.id ?? '';
  const isHost = room?.hostId === myId;
  const mySubmitted = lastSubmitted !== null;
  const pickedCount = Object.keys(draft).length;
  const heroById = useMemo(() => new Map(heroes.map((hero) => [hero.id, hero])), [heroes]);

  const togglePick = (heroId: string) => {
    if (mySubmitted || remaining <= 0) return;
    const deployed = Object.values(draft).includes(heroId);
    setDraft((previous) => {
      const occupiedSlot = Object.entries(previous).find(([, id]) => id === heroId);
      if (occupiedSlot) {
        const next = { ...previous };
        delete next[Number(occupiedSlot[0])];
        return next;
      }
      return previous;
    });
    if (deployed) {
      setSelectedHeroId(null);
      return;
    }
    setSelectedHeroId((current) => (current === heroId ? null : heroId));
  };

  const placeSelectedInSlot = (slot: number) => {
    if (mySubmitted || remaining <= 0) return;
    if (!selectedHeroId) {
      const occupant = draft[slot];
      if (occupant) togglePick(occupant);
      return;
    }
    setDraft((previous) => {
      const next: Record<number, string> = { ...previous };
      const fromEntry = Object.entries(next).find(([, id]) => id === selectedHeroId);
      const fromSlot = fromEntry ? Number(fromEntry[0]) : null;
      const occupant = next[slot];
      if (fromSlot !== null) delete next[fromSlot];
      if (occupant && occupant !== selectedHeroId) {
        if (fromSlot !== null) next[fromSlot] = occupant;
        else delete next[slot];
      }
      next[slot] = selectedHeroId;
      return next;
    });
    setSelectedHeroId(null);
  };

  const submit = () => {
    const formation = Object.entries(draft)
      .map(([slotKey, heroId]) => ({ slot: Number(slotKey), heroId }))
      .sort((a, b) => a.slot - b.slot);
    if (formation.length > 0) submitFormation(formation);
  };

  return (
    <div className="h-full w-full bg-[radial-gradient(ellipse_at_50%_8%,rgba(94,196,182,0.1),rgba(9,17,32,0.9)_50%,rgba(5,11,24,0.96))] backdrop-blur-md">
      <StageShell
        title="实时在线 PK"
        onClose={onClose}
        resources={
          <span className="inline-flex items-center gap-1.5 text-[12px] text-mist-200">
            <Radio
              size={14}
              className={queueStatus === 'IDLE' ? 'text-mist-400' : 'text-jade-300'}
              aria-hidden="true"
            />
            {queueStatus === 'QUEUED'
              ? `匹配中 · ${searchingCount} 人`
              : queueStatus === 'MATCHED'
                ? '已匹配'
                : '灵脉已连接'}
          </span>
        }
        actions={
          <Wp13EntryAction
            label="跨服竞技"
            initialTab="ladder"
            testId="open-wp13-cross"
          />
        }
        className="[&_button]:min-h-[44px]"
      >
        {error ? (
          <div className="mx-3 mb-1 text-[12px] text-cinnabar-400">{error}</div>
        ) : null}

        {phase === 'idle' || phase === 'lobby' ? (
          <div className="grid h-full min-h-0 grid-cols-[minmax(0,1fr)_96px_minmax(0,1fr)] items-center gap-2 px-3 pb-3">
            <section className="flex h-full min-h-0 flex-col items-center justify-center">
              <div className="text-[12px] font-semibold tracking-wide text-gold-200">己方阵容</div>
              <div className="relative mt-3 flex h-[188px] w-[188px] items-center justify-center rounded-full border border-gold-200/35 bg-[radial-gradient(circle_at_50%_38%,rgba(242,213,143,0.24),rgba(8,17,34,0.56)_56%,rgba(4,10,22,0.78)_100%)]">
                <div className="absolute inset-[24px] rounded-full border border-dashed border-gold-200/24" />
                {heroes[0] ? (
                  <HeroAvatar templateId={heroes[0].templateId} star={heroes[0].star} size="lg" />
                ) : (
                  <Swords size={48} className="text-gold-200/70" aria-hidden="true" />
                )}
              </div>
              <div className="mt-3 font-display text-[18px] font-semibold text-gold-100">
                {snapshot?.player.name ?? '尚未入籍'}
              </div>
              <div className="text-[12px] tabular-nums text-mist-300">
                战力 {formatNumber(snapshot?.player.combatPower ?? 0)} · 候选武将 {heroes.length}
              </div>
              <div className="scrollbar-none mt-3 flex max-w-full gap-2 overflow-x-auto">
                {heroes.slice(0, 6).map((hero) => (
                  <HeroAvatar
                    key={hero.id}
                    templateId={hero.templateId}
                    star={hero.star}
                    size="sm"
                  />
                ))}
              </div>
            </section>

            <div className="flex flex-col items-center justify-center">
              <span className="font-display text-[42px] font-bold tracking-tight text-gold-100 [text-shadow:0_0_24px_rgba(242,213,143,0.38)]">
                VS
              </span>
              <span className="mt-1 text-[12px] text-mist-400">30 秒盲选</span>
            </div>

            <section className="flex h-full min-h-0 flex-col items-center justify-center">
              <div className="text-[12px] font-semibold tracking-wide text-gold-200">
                匹配雷达 · 好友房
              </div>
              <div className="relative mt-2 flex h-[150px] w-[150px] items-center justify-center rounded-full border border-jade-300/40 bg-[radial-gradient(circle_at_50%_50%,rgba(94,196,182,0.24),rgba(8,17,34,0.54)_56%,rgba(4,10,22,0.78)_100%)]">
                <span className="absolute inset-[20px] rounded-full border border-dashed border-jade-300/28" />
                <span className="absolute inset-[46px] rounded-full border border-jade-300/22" />
                <Users size={42} className="relative text-jade-200" aria-hidden="true" />
              </div>
              <div className="mt-3 flex items-center gap-2">
                <SealButton
                  onClick={() => joinQueue()}
                  disabled={phase === 'idle'}
                  className="min-w-[128px]"
                >
                  开始匹配
                </SealButton>
                <SealButton
                  variant="secondary"
                  onClick={() => createRoom()}
                  disabled={phase === 'idle'}
                  className="min-w-[128px]"
                >
                  创建好友房
                </SealButton>
              </div>
              <div className="mt-2 flex items-center gap-1.5">
                <label htmlFor="pvp-room-code" className="sr-only">
                  输入好友房房间码
                </label>
                <input
                  id="pvp-room-code"
                  value={joinCode}
                  onChange={(event) => setJoinCode(event.target.value.toUpperCase().slice(0, 8))}
                  placeholder="好友房房间码"
                  className="min-h-[44px] w-[142px] rounded-full bg-white/[0.05] px-3 text-center text-[14px] tracking-widest text-mist-100 outline-none placeholder:text-[12px] placeholder:text-mist-500 focus-visible:bg-white/[0.08]"
                />
                <SealButton
                  variant="secondary"
                  onClick={() => joinRoom(joinCode)}
                  disabled={phase === 'idle' || joinCode.trim().length === 0}
                  className="px-3"
                >
                  加入
                </SealButton>
              </div>
            </section>
          </div>
        ) : null}

        {phase === 'searching' ? (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <div className="relative flex h-[210px] w-[210px] items-center justify-center rounded-full border border-gold-200/40 bg-[radial-gradient(circle,rgba(242,213,143,0.22),rgba(8,17,34,0.62)_58%,rgba(4,10,22,0.8))]">
              <span className="absolute inset-[28px] animate-ping rounded-full border border-gold-200/35 [animation-duration:2.4s] motion-reduce:animate-none" />
              <span className="absolute inset-[58px] rounded-full border border-dashed border-gold-200/35" />
              <Timer size={54} className="text-gold-100" aria-hidden="true" />
            </div>
            <div className="mt-4 font-display text-[20px] font-semibold text-gold-100">
              正在寻找旗鼓相当的对手…
            </div>
            <div className="mt-1 text-[12px] text-mist-300">
              当前匹配队列 {searchingCount} 人 · 请保持页面在线
            </div>
            <SealButton
              variant="secondary"
              onClick={() => leaveQueue()}
              className="mt-4 min-w-[128px]"
            >
              取消匹配
            </SealButton>
          </div>
        ) : null}

        {phase === 'room' && room ? (
          <div className="flex h-full min-h-0 flex-col px-3 pb-3">
            <div className="flex min-h-[48px] shrink-0 items-center justify-between gap-3">
              <div className="flex items-baseline gap-3">
                <span className="text-[12px] text-mist-300">
                  {room.mode === 'RANDOM' ? '随机匹配房间' : '好友房房间码'}
                </span>
                <span className="font-mono text-[20px] font-semibold tracking-[0.24em] text-gold-100">
                  {room.code}
                </span>
              </div>
              <div className="flex items-center gap-3 text-[14px] font-semibold text-gold-100">
                <Timer size={18} aria-hidden="true" />
                {remaining}s
              </div>
            </div>

            <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1.15fr)_76px_minmax(0,0.85fr)] items-stretch gap-2">
              <section className="flex min-h-0 flex-col">
                <div className="flex items-center justify-between gap-2 text-[12px]">
                  <span className="font-semibold text-gold-200">
                    盲选调阵 · 已选 {pickedCount}/8 · {formationTemplate?.name ?? '天覆阵'} 4×4
                  </span>
                  <span className={mySubmitted ? 'text-jade-300' : 'text-mist-300'}>
                    {mySubmitted ? `已提交 ${lastSubmitted?.length ?? 0} 将` : `剩余 ${remaining}s`}
                  </span>
                </div>
                <div className="thin-scroll mt-1 min-h-0 flex-1 overflow-y-auto pr-0.5">
                  <div
                    className="mx-auto grid max-w-[240px] grid-cols-4 gap-1"
                    data-testid="pvp-formation-grid"
                    data-pvp-grid="4x4"
                  >
                    {FORMATION_CELL_LOCATIONS.map((location) => {
                      const slot = locationToSlot.get(location);
                      if (slot === undefined) {
                        return (
                          <span
                            key={`inactive-${location}`}
                            aria-hidden="true"
                            className="aspect-square rounded-lg border border-white/[0.04] bg-ink-950/35"
                          />
                        );
                      }
                      const heroId = draft[slot];
                      const hero = heroId ? heroById.get(heroId) : undefined;
                      const locLabel = formationLocationLabel(location, slot);
                      return (
                        <button
                          key={location}
                          type="button"
                          disabled={mySubmitted || remaining <= 0 || (!hero && !selectedHeroId)}
                          onClick={() => placeSelectedInSlot(slot)}
                          aria-label={
                            selectedHeroId
                              ? `${locLabel}：放置所选武将`
                              : hero
                                ? `${locLabel}：移除 ${hero.name}`
                                : `${locLabel}：空阵位`
                          }
                          className={`flex aspect-square min-h-[40px] items-center justify-center rounded-lg px-0.5 ${
                            hero
                              ? 'bg-gold-300/14 text-gold-100'
                              : selectedHeroId
                                ? 'border border-dashed border-jade-300/60 bg-jade-500/10 text-jade-200'
                                : 'bg-white/[0.035] text-mist-500'
                          } ${FOCUS_RING}`}
                        >
                          {hero ? (
                            <span className="truncate text-[12px] font-semibold">{hero.name}</span>
                          ) : (
                            <span className="text-[12px] text-mist-500">{slot + 1}</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                  <div className="scrollbar-none mt-1.5 flex gap-1.5 overflow-x-auto pb-0.5">
                    {heroes.map((hero) => {
                      const active = Object.values(draft).includes(hero.id);
                      return (
                        <button
                          key={hero.id}
                          type="button"
                          disabled={mySubmitted || remaining <= 0}
                          onClick={() => togglePick(hero.id)}
                          aria-pressed={active}
                          className={`flex h-[64px] w-[60px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-0.5 disabled:opacity-50 ${
                            active
                              ? 'bg-gold-300/18 text-gold-100'
                              : selectedHeroId === hero.id
                                ? 'bg-jade-400/15 text-jade-100 ring-1 ring-jade-300/60'
                                : 'text-mist-200 hover:bg-white/[0.05]'
                          } ${FOCUS_RING}`}
                        >
                          <HeroAvatar templateId={hero.templateId} star={hero.star} size="sm" />
                          <span className="w-full truncate text-[12px]">{hero.name}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
                <SealButton
                  disabled={mySubmitted || pickedCount === 0 || remaining <= 0}
                  onClick={submit}
                  className="mt-1.5 w-full shrink-0"
                >
                  {mySubmitted ? '已锁定阵容' : '锁定阵容'}
                </SealButton>
              </section>

              <div className="flex flex-col items-center justify-center">
                <span className="font-display text-[34px] font-bold text-gold-100">VS</span>
                <span className="mt-1 text-center text-[12px] tabular-nums text-mist-300">
                  {room.phase === 'READY' ? '双方已确认' : '盲选中'}
                </span>
              </div>

              <section className="flex min-h-0 flex-col">
                <div className="flex items-center justify-between text-[12px]">
                  <span className="font-semibold text-gold-200">房间成员</span>
                  {isHost && room.phase === 'DRAFT' ? (
                    <span className="inline-flex items-center gap-1 text-gold-300">
                      <Crown size={13} aria-hidden="true" />
                      房主
                    </span>
                  ) : null}
                </div>
                <div className="thin-scroll mt-1 min-h-0 flex-1 overflow-y-auto">
                  {room.players.map((player, index) => (
                    <div
                      key={player.playerId}
                      className="flex items-center gap-2 py-2 after:pointer-events-none"
                    >
                      <span className="flex h-[40px] w-[40px] shrink-0 items-center justify-center rounded-full bg-gold-300/14 text-[14px] font-semibold text-gold-100">
                        {index === 0 ? '房' : '客'}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[14px] font-semibold text-mist-100">
                          {player.name}
                          {player.playerId === myId ? '（我）' : ''}
                        </span>
                        <span className="block text-[12px] tabular-nums text-mist-300">
                          Lv.{player.level} · {formatNumber(player.combatPower)}
                        </span>
                      </span>
                      <span
                        className={`shrink-0 text-[12px] ${
                          player.submitted ? 'text-jade-300' : 'text-gold-200'
                        }`}
                      >
                        {player.submitted ? '已锁' : '调阵'}
                      </span>
                    </div>
                  ))}
                </div>
                <SealButton
                  variant="secondary"
                  onClick={() => leaveRoom()}
                  className="mt-2 w-full"
                >
                  离开房间
                </SealButton>
              </section>
            </div>
          </div>
        ) : null}

        {phase === 'result' && result ? (
          <div className="thin-scroll h-full min-h-0 overflow-y-auto px-3 pb-3">
            <div className="flex flex-wrap items-center gap-3 py-3">
              <div
                className={`font-display text-[22px] font-semibold ${
                  result.won ? 'text-jade-300' : 'text-cinnabar-400'
                }`}
              >
                {result.won ? '实时对战胜利' : '实时对战惜败'}
              </div>
              <span className="text-[12px] text-mist-200">
                对手 {result.opponent.name} · Lv.{result.opponent.level}
              </span>
              <span className="text-[12px] text-gold-100">
                奖励 {formatRewards(result.rewards)}
              </span>
              <div className="ml-auto flex gap-2">
                <SealButton
                  variant="secondary"
                  onClick={() =>
                    useSpectateStore
                      .getState()
                      .open(buildPvpSpectateSession(result, heroes))
                  }
                  className="px-3"
                >
                  <span data-testid="pvp-replay-3d-btn">3D 回放</span>
                </SealButton>
                <SealButton
                  variant="ghost"
                  onClick={() => clearResult()}
                  className="px-3"
                >
                  返回大厅
                </SealButton>
              </div>
            </div>
            <BattleReportView report={result.battleReport} defaultPlayerWon={result.won} />
            <div className="mt-3 flex gap-2">
              <SealButton
                onClick={() => {
                  clearResult();
                  joinQueue();
                }}
              >
                再来一局
              </SealButton>
              <SealButton
                variant="secondary"
                onClick={() => {
                  clearResult();
                  createRoom();
                }}
              >
                创建好友房
              </SealButton>
            </div>
          </div>
        ) : null}
      </StageShell>
    </div>
  );
}
