import { useEffect, useMemo, useRef, useState } from 'react';
import { Crown, Radio, Swords, Timer, Users } from 'lucide-react';
import { usePlayerStore } from '../../stores/player-store';
import { useUiStore } from '../../stores/ui-store';
import { usePvpStore } from '../../stores/pvp-store';
import { useSpectateStore } from '../../stores/spectate-store';
import { buildPvpSpectateSession } from '../../scenes/battle/spectate';
import { formatNumber, formatRewards } from '../../lib/format';
import { HeroAvatar, P5Button, P5Card, P5Chip, P5Empty, P5Shell } from '../phase5/kit';
import { BattleReportView } from '../phase5/BattleReportView';

const DRAFT_SECONDS = 30;

export function PvpPanel() {
  const onClose = () => {
    const pvp = usePvpStore.getState();
    if (pvp.phase === 'searching') pvp.leaveQueue();
    else if (pvp.phase === 'room') pvp.leaveRoom();
    if (pvp.phase === 'result') pvp.clearResult();
    usePvpStore.setState({ phase: 'idle', queueStatus: 'IDLE' });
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
  const [picked, setPicked] = useState<string[]>([]);
  const [remaining, setRemaining] = useState<number>(DRAFT_SECONDS);
  const serverOffsetRef = useRef(0);

  // 进入房间时按默认阵容预填盲选，并校准服务器时钟偏移
  useEffect(() => {
    if (!room) return;
    serverOffsetRef.current = room.serverTime - Date.now();
    if (picked.length === 0 && snapshot) {
      const preset = snapshot.formation.map((slot) => slot.heroId).filter(Boolean);
      setPicked(preset.length > 0 ? preset : heroes.slice(0, 5).map((hero) => hero.id));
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

  // 面板打开时若连接仍在且此前处于 idle，切到大厅
  useEffect(() => {
    if (usePvpStore.getState().phase === 'idle') usePvpStore.setState({ phase: 'lobby' });
  }, []);

  const myId = snapshot?.player.id ?? '';
  const myName = snapshot?.player.name ?? '';
  const isHost = room?.hostId === myId;
  const mySubmitted = lastSubmitted !== null;
  const pickedHeroes = useMemo(
    () => picked.map((id) => heroes.find((hero) => hero.id === id)).filter((hero): hero is NonNullable<typeof hero> => Boolean(hero)),
    [picked, heroes],
  );

  const togglePick = (heroId: string) => {
    if (mySubmitted || remaining <= 0) return;
    setPicked((prev) => {
      if (prev.includes(heroId)) return prev.filter((id) => id !== heroId);
      if (prev.length >= 9) return prev;
      return [...prev, heroId];
    });
  };

  const submit = () => {
    const formation = picked.map((heroId, slot) => ({ slot, heroId }));
    if (formation.length === 0) return;
    submitFormation(formation);
  };

  const title = '实时在线 PK';
  const subtitle = '随机匹配或好友房 · 30 秒盲选调阵，双方确认后自动同步 3D 演出';

  return (
    <P5Shell
      title={title}
      subtitle={subtitle}
      onClose={onClose}
      headerRight={
        <P5Chip tone={queueStatus === 'IDLE' ? 'muted' : 'ok'}>
          <Radio size={11} aria-hidden="true" /> {queueStatus === 'QUEUED' ? `匹配中 · 队列 ${searchingCount} 人` : queueStatus === 'MATCHED' ? '已匹配' : '灵脉已连接'}
        </P5Chip>
      }
    >
      {error ? (
        <div className="mb-3 rounded-xl border border-amber-300/30 bg-amber-300/10 px-3 py-2 text-xs text-amber-100">{error}</div>
      ) : null}

      {phase === 'idle' || phase === 'lobby' ? (
        <div className="grid gap-3 lg:grid-cols-2">
          <P5Card className="space-y-3">
            <div className="flex items-center gap-2 text-sm font-bold text-gold-100">
              <Swords size={16} aria-hidden="true" /> 随机匹配
            </div>
            <p className="text-xs leading-relaxed text-mist-300">
              由服务端在匹配池中为你寻找实力相近的在线玩家；匹配成功后进入 30 秒盲选调阵，双方锁定即开战，3D 战斗演出同步回放。
            </p>
            <P5Button tone="gold" onClick={() => joinQueue()} disabled={phase === 'idle'}>
              开始匹配
            </P5Button>
          </P5Card>

          <P5Card className="space-y-3">
            <div className="flex items-center gap-2 text-sm font-bold text-gold-100">
              <Users size={16} aria-hidden="true" /> 好友房
            </div>
            <p className="text-xs leading-relaxed text-mist-300">
              创建房间后把 6 位房间码告诉好友；好友输入房间码加入，满 2 人后由房主开始盲选调阵。
            </p>
            <div className="flex flex-wrap gap-2">
              <P5Button tone="gold" onClick={() => createRoom()} disabled={phase === 'idle'}>
                创建好友房
              </P5Button>
              <input
                value={joinCode}
                onChange={(event) => setJoinCode(event.target.value.toUpperCase().slice(0, 8))}
                placeholder="输入房间码"
                className="w-32 rounded-full border border-white/15 bg-ink-950/70 px-3 py-1.5 text-xs tracking-widest text-mist-100 outline-none placeholder:text-mist-300/60 focus:border-gold-300/60"
              />
              <P5Button onClick={() => joinRoom(joinCode)} disabled={phase === 'idle' || joinCode.trim().length === 0}>
                加入房间
              </P5Button>
            </div>
          </P5Card>

          <P5Card className="space-y-2 lg:col-span-2">
            <div className="text-xs font-semibold text-gold-200">我的出战候选（{heroes.length}）</div>
            <div className="flex flex-wrap gap-2">
              {heroes.map((hero) => (
                <div key={hero.id} className="flex items-center gap-1.5 rounded-full border border-white/10 bg-ink-950/50 px-2 py-1 text-[11px] text-mist-100">
                  <HeroAvatar templateId={hero.templateId} star={hero.star} size="sm" />
                  {hero.name} Lv.{hero.level} · 战力 {formatNumber(hero.stats.atk + hero.stats.hp + hero.stats.def)}
                </div>
              ))}
              {heroes.length === 0 ? <P5Empty>暂无武将，请先前往聚贤馆招贤。</P5Empty> : null}
            </div>
          </P5Card>
        </div>
      ) : null}

      {phase === 'searching' ? (
        <P5Card className="mx-auto mt-6 max-w-md space-y-4 text-center">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full border-2 border-gold-300/50 bg-gold-300/10">
            <Timer size={26} className="animate-pulse text-gold-200" aria-hidden="true" />
          </div>
          <div className="text-base font-bold text-gold-100">正在为你寻找对手…</div>
          <div className="text-xs text-mist-300">当前匹配队列 {searchingCount} 人 · 请保持页面在线</div>
          <P5Button tone="ghost" onClick={() => leaveQueue()}>
            取消匹配
          </P5Button>
        </P5Card>
      ) : null}

      {phase === 'room' && room ? (
        <div className="space-y-3">
          <P5Card className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <div>
              <div className="text-[11px] text-mist-300">{room.mode === 'RANDOM' ? '随机匹配房间' : '好友房房间码'}</div>
              <div className="font-mono text-2xl font-bold tracking-[0.3em] text-gold-100">{room.code}</div>
            </div>
            <P5Chip tone={room.phase === 'READY' ? 'ok' : 'warn'}>
              {room.phase === 'DRAFT' ? '盲选调阵中' : room.phase === 'READY' ? '双方已确认' : room.phase === 'SETTLED' ? '已结算' : '已关闭'}
            </P5Chip>
            <div className="ml-auto flex items-center gap-2 text-lg font-bold text-gold-100">
              <Timer size={18} aria-hidden="true" /> {remaining}s
            </div>
          </P5Card>

          <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <P5Card className="space-y-2">
              <div className="flex items-center justify-between">
                <div className="text-xs font-semibold text-gold-200">房间成员</div>
                {isHost && room.phase === 'DRAFT' ? (
              <P5Chip tone="warn">
                    <Crown size={11} aria-hidden="true" /> 你是房主
                  </P5Chip>
                ) : null}
              </div>
              {room.players.map((player, index) => (
                <div key={player.playerId} className="flex items-center gap-3 rounded-xl border border-white/10 bg-ink-950/50 px-3 py-2 text-xs">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-gold-300/15 font-bold text-gold-100">{index === 0 ? '房' : '客'}</span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold text-mist-100">
                      {player.name}
                      {player.playerId === myId ? '（我）' : ''}
                    </div>
                    <div className="text-[11px] text-mist-300">
                      Lv.{player.level} · 战力 {formatNumber(player.combatPower)}
                    </div>
                  </div>
                  <P5Chip tone={player.submitted ? 'ok' : 'warn'}>{player.submitted ? '已锁定阵容' : '调阵中'}</P5Chip>
                </div>
              ))}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {room.phase === 'DRAFT' && !mySubmitted ? (
                  <span className="text-[11px] text-mist-300">盲选阶段：对手看不到你的选择，倒计时结束或双方锁定后开战。</span>
                ) : null}
                <P5Button tone="ghost" onClick={() => leaveRoom()}>
                  离开房间
                </P5Button>
              </div>
            </P5Card>

            <P5Card className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="text-xs font-semibold text-gold-200">盲选调阵（已选 {picked.length} / 9）</div>
                {mySubmitted ? <P5Chip tone="ok">已提交，等待对手</P5Chip> : <P5Chip tone="warn">剩余 {remaining}s</P5Chip>}
              </div>
              <div className="flex flex-wrap gap-2">
                {pickedHeroes.length === 0 ? <span className="text-[11px] text-mist-300">点击下方武将加入阵容（按点击顺序排列 1-9 号位）。</span> : null}
                {pickedHeroes.map((hero, index) => (
                  <button
                    key={hero.id}
                    type="button"
                    disabled={mySubmitted || remaining <= 0}
                    onClick={() => togglePick(hero.id)}
                    className="flex items-center gap-1.5 rounded-xl border border-gold-300/50 bg-gold-300/10 px-2 py-1 text-[11px] text-gold-100 disabled:opacity-70"
                  >
                    <span className="font-bold">{index + 1}</span>
                    <HeroAvatar templateId={hero.templateId} star={hero.star} size="sm" />
                    {hero.name}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {heroes.map((hero) => {
                  const active = picked.includes(hero.id);
                  return (
                    <button
                      key={hero.id}
                      type="button"
                      disabled={mySubmitted || remaining <= 0}
                      onClick={() => togglePick(hero.id)}
                      className={`flex items-center gap-1.5 rounded-full border px-2 py-1 text-[11px] disabled:opacity-50 ${
                        active ? 'border-gold-300/70 bg-gold-300/15 text-gold-100' : 'border-white/10 bg-ink-950/60 text-mist-200 hover:border-gold-300/40'
                      }`}
                    >
                      <HeroAvatar templateId={hero.templateId} star={hero.star} size="sm" />
                      {hero.name}
                    </button>
                  );
                })}
              </div>
              <div className="flex items-center gap-2">
                <P5Button tone="gold" disabled={mySubmitted || picked.length === 0 || remaining <= 0} onClick={() => submit()}>
                  {mySubmitted ? '已锁定阵容' : '锁定阵容'}
                </P5Button>
                {mySubmitted ? <span className="text-[11px] text-emerald-200">已提交 {lastSubmitted?.length ?? 0} 名武将，对方提交后自动开战。</span> : null}
              </div>
            </P5Card>
          </div>
        </div>
      ) : null}

      {phase === 'result' && result ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-gold-300/30 bg-[radial-gradient(circle_at_20%_20%,rgba(255,216,138,0.18),rgba(10,14,26,0.9))] p-4">
            <div className={`font-display text-2xl font-bold ${result.won ? 'text-emerald-200' : 'text-rose-200'}`}>
              {result.won ? '实时对战胜利' : '实时对战惜败'}
            </div>
            <div className="text-xs text-mist-200">对手：{result.opponent.name} Lv.{result.opponent.level}</div>
            <div className="text-xs text-gold-100">奖励：{formatRewards(result.rewards)}</div>
            <div className="ml-auto flex gap-2">
              <P5Button
                tone="gold"
                onClick={() => useSpectateStore.getState().open(buildPvpSpectateSession(result, heroes))}
              >
                <span data-testid="pvp-replay-3d-btn">3D 回放</span>
              </P5Button>
              <P5Button tone="ghost" onClick={() => clearResult()}>
                返回大厅
              </P5Button>
            </div>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <P5Card>
              <div className="mb-1.5 text-xs font-semibold text-gold-200">我的阵容</div>
              <div className="flex flex-wrap gap-1.5">
                {result.myFormation.map((slot) => {
                  const hero = heroes.find((item) => item.id === slot.heroId);
                  return (
                    <P5Chip key={`${slot.slot}-${slot.heroId}`}>
                      {slot.slot + 1}. {hero?.name ?? slot.heroId}
                    </P5Chip>
                  );
                })}
              </div>
            </P5Card>
            <P5Card>
              <div className="mb-1.5 text-xs font-semibold text-gold-200">对手阵容（{result.opponent.name}）</div>
              <div className="flex flex-wrap gap-1.5">
                {result.opponent.formation.map((slot) => (
                  <P5Chip key={`${slot.slot}-${slot.heroId}`}>
                    {slot.slot + 1}. {slot.heroId}
                  </P5Chip>
                ))}
              </div>
            </P5Card>
          </div>
          <BattleReportView report={result.battleReport} defaultPlayerWon={result.won} />
          <div className="flex flex-wrap items-center gap-2">
            <P5Button tone="gold" onClick={() => { clearResult(); joinQueue(); }}>
              再来一局
            </P5Button>
            <P5Button tone="ghost" onClick={() => { clearResult(); createRoom(); }}>
              创建好友房
            </P5Button>
          </div>
        </div>
      ) : null}
    </P5Shell>
  );
}
