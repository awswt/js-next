import { useEffect, useState } from 'react';
import {
  Ban,
  Check,
  HeartHandshake,
  PlayCircle,
  RefreshCw,
  Repeat2,
  Shield,
  Swords,
  UserPlus,
  X,
} from 'lucide-react';
import {
  DUEL_PERMISSION_LABELS,
  type DuelListResponse,
  type DuelPermissionResponse,
  type DuelReplyRequest,
  type FriendDuelView,
  type Wp15PlayerSummary,
} from '@js/shared';
import { formatDateTime, formatNumber } from '../../../lib/format';
import { wp15SocialApi } from '../../../net/wp15-social-api';
import { usePlayerStore } from '../../../stores/player-store';
import { useUiStore } from '../../../stores/ui-store';
import { SealButton } from '../../kit';
import { errorMessage, openReportReplay, Wp15Card, Wp15StatusPill } from './Wp15Shared';

const STATUS_LABEL: Record<FriendDuelView['status'], string> = {
  PENDING: '待回应',
  ACCEPTED: '已接受 · 待确认',
  DECLINED: '已拒绝',
  CANCELLED: '已取消',
  EXPIRED: '已过期',
  FINISHED: '已结算',
};

function statusTone(
  status: FriendDuelView['status'],
): 'neutral' | 'good' | 'warn' | 'bad' {
  if (status === 'FINISHED' || status === 'ACCEPTED') return 'good';
  if (status === 'PENDING') return 'warn';
  if (status === 'DECLINED' || status === 'CANCELLED' || status === 'EXPIRED') return 'bad';
  return 'neutral';
}

export function DuelTab() {
  const snapshot = usePlayerStore((state) => state.snapshot);
  const [list, setList] = useState<DuelListResponse | null>(null);
  const [permission, setPermission] = useState<DuelPermissionResponse | null>(null);
  const [directory, setDirectory] = useState<Wp15PlayerSummary[]>([]);
  const [friends, setFriends] = useState<Wp15PlayerSummary[]>([]);
  const [guilds, setGuilds] = useState<Wp15PlayerSummary[]>([]);
  const [targetId, setTargetId] = useState('');
  const [relationTargetId, setRelationTargetId] = useState('');
  const [firstMover, setFirstMover] = useState<'INVITER' | 'INVITEE' | 'RANDOM'>('RANDOM');
  const [busy, setBusy] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const refresh = async () => {
    try {
      const [duels, perm, relations, dir] = await Promise.all([
        wp15SocialApi.duels(),
        wp15SocialApi.duelPermission(),
        wp15SocialApi.socialRelations(),
        wp15SocialApi.socialDirectory(),
      ]);
      setList(duels);
      setPermission(perm);
      setFriends(relations.friends);
      setGuilds(relations.guilds);
      setDirectory(dir.players);
      setLoadError(null);
    } catch (error) {
      setLoadError(errorMessage(error));
    }
  };

  useEffect(() => {
    void refresh();
  }, []);

  const run = async (key: string, task: () => Promise<void>) => {
    if (busy) return;
    setBusy(key);
    try {
      await task();
      await refresh();
    } catch (error) {
      setLoadError(errorMessage(error));
    } finally {
      setBusy(null);
    }
  };

  const pushToast = (title: string, message?: string, tone: 'success' | 'reward' | 'info' | 'error' = 'success') => {
    useUiStore.getState().pushToast({ tone, title, ...(message ? { message } : {}) });
  };

  const invite = () => {
    const targetPlayerId = targetId.trim();
    if (!targetPlayerId) {
      pushToast('请选择切磋对象', '可从右侧玩家目录选择或输入玩家 ID', 'info');
      return;
    }
    const formation =
      snapshot?.formation && snapshot.formation.length > 0
        ? snapshot.formation
        : (snapshot?.heroes ?? []).slice(0, 3).map((hero, index) => ({
            slot: [0, 1, 3][index] ?? index,
            heroId: hero.id,
          }));
    if (formation.length === 0) {
      pushToast('尚未布阵', '请先在布阵界面安排至少一名武将', 'info');
      return;
    }
    void run('invite', async () => {
      await wp15SocialApi.inviteDuel({
        targetPlayerId,
        formation,
        firstMover,
        requestId: `ui_${Date.now()}`,
      });
      setTargetId('');
      pushToast('切磋邀请已发出', '对方可在邀请列表接受或拒绝');
    });
  };

  const reply = (duel: FriendDuelView, decision: DuelReplyRequest['decision']) => {
    const formation = snapshot?.formation && snapshot.formation.length > 0 ? snapshot.formation : undefined;
    void run(`reply:${duel.id}:${decision}`, async () => {
      const response = await wp15SocialApi.replyDuel(duel.id, {
        decision,
        ...(decision === 'ACCEPT' && formation ? { formation } : {}),
      });
      pushToast(
        decision === 'DECLINE' ? '已拒绝切磋' : decision === 'CONFIRM' ? '切磋已结算' : '已接受切磋',
        decision === 'CONFIRM' ? '权威战报已写入回放列表' : undefined,
      );
      if (response.battleReport) {
        // 结算结果仍在列表中展示；点击回放可进入 3D 观战会话。
      }
    });
  };

  const accept = (duel: FriendDuelView) => {
    const formation = snapshot?.formation && snapshot.formation.length > 0 ? snapshot.formation : undefined;
    void run(`accept:${duel.id}`, async () => {
      await wp15SocialApi.acceptDuel(duel.id, formation ? { formation } : {});
      pushToast('已接受切磋', '双方确认后由服务端使用真实阵容快照结算');
    });
  };

  const setRelation = (kind: 'FRIEND' | 'GUILD' | 'BLOCK', active: boolean) => {
    const targetPlayerId = relationTargetId.trim();
    if (!targetPlayerId) {
      pushToast('请先选择玩家', '输入或从目录选中玩家 ID', 'info');
      return;
    }
    void run(`relation:${kind}:${active}`, async () => {
      await wp15SocialApi.setSocialRelation({ targetPlayerId, relation: kind, active });
      pushToast(active ? '社交关系已更新' : '社交关系已解除');
    });
  };

  const duels = list?.duels ?? [];
  const permissionLabel = permission
    ? DUEL_PERMISSION_LABELS[permission.permission]
    : '所有人';
  const staticPermissionOptions = Object.entries(DUEL_PERMISSION_LABELS);

  return (
    <div className="thin-scroll h-full min-h-0 overflow-y-auto p-3" data-testid="wp15-duel-tab">
      <div className="grid min-h-0 grid-cols-1 gap-3 lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)]">
        <div className="space-y-3">
          <Wp15Card>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-[16px] font-semibold text-gold-100">好友实时切磋</h3>
                <p className="mt-1 text-[12px] text-mist-300">
                  双方真实养成快照 · 同一 PVP 规则结算 · 不进入神将榜排名
                </p>
              </div>
              <SealButton
                variant="ghost"
                onClick={() => void refresh()}
                disabled={busy !== null}
                className="px-3"
              >
                <RefreshCw size={15} aria-hidden="true" />
                刷新
              </SealButton>
            </div>

            <div className="mt-3 rounded-xl border border-gold-300/18 bg-ink-900/45 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <Shield size={16} className="text-gold-200" aria-hidden="true" />
                <span className="text-[12px] text-mist-300">当前切磋权限</span>
                <Wp15StatusPill tone="warn">{permissionLabel}</Wp15StatusPill>
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5" aria-label="切磋权限摘要">
                {staticPermissionOptions.map(([key, label]) => (
                  <span
                    key={key}
                    className={`rounded-full border px-2 py-0.5 text-[12px] ${
                      permission?.permission === key
                        ? 'border-gold-300/60 bg-gold-300/16 text-gold-100'
                        : 'border-white/10 text-mist-400'
                    }`}
                  >
                    {label}
                  </span>
                ))}
              </div>
              <p className="mt-2 text-[12px] text-mist-400">
                权限修改与 OptionUI 位于「权限 / 头像」页签，屏蔽名单优先于所有权限。
              </p>
            </div>

            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_132px_auto]">
              <label className="sr-only" htmlFor="wp15-duel-target">
                切磋对手玩家 ID
              </label>
              <input
                id="wp15-duel-target"
                value={targetId}
                onChange={(event) => {
                  setTargetId(event.target.value);
                  setRelationTargetId(event.target.value);
                }}
                placeholder="对手玩家 ID"
                className="min-h-[44px] min-w-0 rounded-xl border border-gold-300/25 bg-ink-950/65 px-3 text-[13px] text-mist-100 outline-none placeholder:text-mist-500 focus:border-gold-300/65"
              />
              <label className="sr-only" htmlFor="wp15-duel-first-mover">
                先手选择
              </label>
              <select
                id="wp15-duel-first-mover"
                value={firstMover}
                onChange={(event) => setFirstMover(event.target.value as typeof firstMover)}
                className="min-h-[44px] rounded-xl border border-gold-300/25 bg-ink-950/65 px-2 text-[13px] text-mist-100 outline-none focus:border-gold-300/65"
              >
                <option value="RANDOM">随机先手</option>
                <option value="INVITER">发起方先手</option>
                <option value="INVITEE">应战方先手</option>
              </select>
              <SealButton
                onClick={invite}
                loading={busy === 'invite'}
                disabled={busy !== null}
                className="px-4"
              >
                <Swords size={16} aria-hidden="true" />
                发起切磋
              </SealButton>
            </div>
            <p className="mt-2 text-[12px] text-mist-400">
              我方阵容：{snapshot?.formation?.length ?? 0} 将（来自当前权威布阵）；先手由服务端种子最终裁定。
            </p>
          </Wp15Card>

          <Wp15Card>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-[15px] font-semibold text-gold-100">社交关系管理</h3>
                <p className="text-[12px] text-mist-300">好友、同盟与屏蔽均写入服务端并跨会话生效</p>
              </div>
              <div className="flex flex-wrap gap-1">
                <Wp15StatusPill>好友 {friends.length}</Wp15StatusPill>
                <Wp15StatusPill>同盟 {guilds.length}</Wp15StatusPill>
              </div>
            </div>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_repeat(2,auto)]">
              <input
                aria-label="社交关系目标玩家 ID"
                value={relationTargetId}
                onChange={(event) => setRelationTargetId(event.target.value)}
                placeholder="玩家 ID（好友/同盟/屏蔽）"
                className="min-h-[44px] min-w-0 rounded-xl border border-gold-300/25 bg-ink-950/65 px-3 text-[13px] text-mist-100 outline-none placeholder:text-mist-500 focus:border-gold-300/65"
              />
              <div className="flex gap-1.5">
                <SealButton
                  variant="secondary"
                  onClick={() => setRelation('FRIEND', true)}
                  disabled={busy !== null}
                  className="min-w-[88px] px-3"
                >
                  <UserPlus size={15} aria-hidden="true" />
                  好友
                </SealButton>
                <SealButton
                  variant="secondary"
                  onClick={() => setRelation('GUILD', true)}
                  disabled={busy !== null}
                  className="min-w-[88px] px-3"
                >
                  <HeartHandshake size={15} aria-hidden="true" />
                  同盟
                </SealButton>
              </div>
              <div className="flex gap-1.5">
                <SealButton
                  variant="secondary"
                  onClick={() => setRelation('BLOCK', true)}
                  disabled={busy !== null}
                  className="min-w-[88px] px-3"
                >
                  <Ban size={15} aria-hidden="true" />
                  屏蔽
                </SealButton>
                <SealButton
                  variant="ghost"
                  onClick={() => setRelation('BLOCK', false)}
                  disabled={busy !== null}
                  className="min-w-[88px] px-3"
                >
                  解除屏蔽
                </SealButton>
              </div>
            </div>
            <div className="thin-scroll mt-2 flex max-h-[148px] flex-col gap-1 overflow-y-auto pr-1">
              {directory.length === 0 ? (
                <p className="py-2 text-[12px] text-mist-400">暂无可选玩家目录</p>
              ) : (
                directory.map((player) => (
                  <div
                    key={player.id}
                    className="flex min-h-[44px] items-center gap-2 rounded-xl border border-white/8 bg-white/[0.03] px-2.5 py-1"
                  >
                    <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-mist-100">
                      {player.name}
                    </span>
                    <span className="shrink-0 text-[12px] tabular-nums text-mist-400">
                      Lv.{player.level} · 战力 {formatNumber(player.combatPower)}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setTargetId(player.id);
                        setRelationTargetId(player.id);
                      }}
                      className="min-h-[44px] shrink-0 rounded-full border border-gold-300/30 px-3 text-[12px] font-semibold text-gold-100 hover:bg-gold-300/12"
                    >
                      选中
                    </button>
                  </div>
                ))
              )}
            </div>
          </Wp15Card>
        </div>

        <Wp15Card className="min-h-[320px]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-[16px] font-semibold text-gold-100">邀请与战绩列表</h3>
              <p className="mt-0.5 text-[12px] text-mist-300">
                待回应 / 已接受 / 已结算 · 同一请求幂等，断线超时由服务端终止
              </p>
            </div>
            <button
              type="button"
              onClick={() => void refresh()}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-gold-300/25 px-3 text-[12px] font-semibold text-gold-100 hover:bg-gold-300/10"
            >
              <RefreshCw size={14} aria-hidden="true" />
              同步
            </button>
          </div>

          {loadError ? (
            <p role="alert" className="mt-3 rounded-xl border border-cinnabar-400/35 bg-cinnabar-500/12 px-3 py-2 text-[12px] text-cinnabar-100">
              {loadError}
            </p>
          ) : null}

          <div className="mt-3 space-y-2" data-testid="wp15-duel-list">
            {list === null ? (
              <p className="py-8 text-center text-[13px] text-mist-300">正在读取切磋列表…</p>
            ) : duels.length === 0 ? (
              <div className="rounded-xl border border-dashed border-gold-300/25 px-3 py-8 text-center">
                <Swords size={28} className="mx-auto text-gold-200/70" aria-hidden="true" />
                <p className="mt-2 text-[13px] font-semibold text-mist-100">暂无切磋邀请</p>
                <p className="mt-1 text-[12px] text-mist-400">输入好友玩家 ID 发起第一场切磋</p>
              </div>
            ) : (
              duels.map((duel) => {
                const opponent = duel.myRole === 'CHALLENGER' ? duel.target : duel.challenger;
                const isTarget = duel.myRole === 'TARGET';
                const isChallenger = duel.myRole === 'CHALLENGER';
                return (
                  <article
                    key={duel.id}
                    className="rounded-xl border border-gold-300/18 bg-ink-900/45 p-3"
                    data-testid={`wp15-duel-${duel.id}`}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <Wp15StatusPill tone={statusTone(duel.status)}>
                        {STATUS_LABEL[duel.status]}
                      </Wp15StatusPill>
                      <span className="text-[13px] font-semibold text-mist-100">
                        {isTarget ? '来自 ' : '邀请 '}
                        {opponent.name}
                      </span>
                      <span className="ml-auto text-[12px] tabular-nums text-mist-400">
                        Lv.{opponent.level} · 战力 {formatNumber(opponent.combatPower)}
                      </span>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-mist-300">
                      <span>我方阵容 {duel.myFormation.length} 将</span>
                      <span>
                        对方阵容 {duel.opponentFormation ? `${duel.opponentFormation.length} 将` : '待提交'}
                      </span>
                      <span>
                        先手：
                        {duel.firstMover === 'PLAYER'
                          ? '发起方'
                          : duel.firstMover === 'ENEMY'
                            ? '应战方'
                            : duel.firstMoverPreference === 'INVITER'
                              ? '发起方'
                              : duel.firstMoverPreference === 'INVITEE'
                                ? '应战方'
                                : '随机'}
                      </span>
                      {duel.finishedAt ? <span>{formatDateTime(duel.finishedAt)}</span> : null}
                      {duel.repostCount > 0 ? <span>重发 {duel.repostCount} 次</span> : null}
                    </div>
                    {duel.status === 'FINISHED' && duel.battleReport ? (
                      <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-jade-300/22 bg-jade-400/8 px-2.5 py-2">
                        <span className={`text-[13px] font-semibold ${duel.wonForMe ? 'text-jade-200' : 'text-cinnabar-200'}`}>
                          {duel.wonForMe ? '胜利' : '惜败'}
                        </span>
                        <span className="text-[12px] text-mist-300">
                          种子 {duel.seed ?? '—'} · {duel.battleReport.summary.roundsPlayed} 回合
                        </span>
                        <SealButton
                          variant="secondary"
                          onClick={() =>
                            openReportReplay(duel.battleReport!, {
                              won: Boolean(duel.wonForMe),
                              title: `好友切磋 · ${opponent.name}`,
                              opponentName: opponent.name,
                              rewards: duel.rewards,
                            })
                          }
                          className="ml-auto px-3"
                        >
                          <PlayCircle size={15} aria-hidden="true" />
                          3D 回放
                        </SealButton>
                      </div>
                    ) : null}
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      {duel.status === 'PENDING' && isTarget ? (
                        <>
                          <SealButton
                            onClick={() => accept(duel)}
                            loading={busy === `accept:${duel.id}`}
                            disabled={busy !== null}
                            className="min-w-[92px] px-3"
                          >
                            <Check size={15} aria-hidden="true" />
                            接受
                          </SealButton>
                          <SealButton
                            variant="secondary"
                            onClick={() => reply(duel, 'DECLINE')}
                            loading={busy === `reply:${duel.id}:DECLINE`}
                            disabled={busy !== null}
                            className="min-w-[92px] px-3"
                          >
                            <X size={15} aria-hidden="true" />
                            拒绝
                          </SealButton>
                        </>
                      ) : null}
                      {duel.status === 'PENDING' && isChallenger ? (
                        <>
                          <SealButton
                            variant="secondary"
                            onClick={() =>
                              void run(`repost:${duel.id}`, async () => {
                                await wp15SocialApi.repostDuel(duel.id);
                                pushToast('已重发切磋邀请');
                              })
                            }
                            loading={busy === `repost:${duel.id}`}
                            disabled={busy !== null}
                            className="min-w-[108px] px-3"
                          >
                            <Repeat2 size={15} aria-hidden="true" />
                            重发邀请
                          </SealButton>
                          <SealButton
                            variant="ghost"
                            onClick={() =>
                              void run(`cancel:${duel.id}`, async () => {
                                await wp15SocialApi.cancelDuel(duel.id);
                                pushToast('已取消切磋邀请');
                              })
                            }
                            loading={busy === `cancel:${duel.id}`}
                            disabled={busy !== null}
                            className="min-w-[88px] px-3"
                          >
                            取消
                          </SealButton>
                        </>
                      ) : null}
                      {duel.status === 'ACCEPTED' ? (
                        <>
                          <SealButton
                            onClick={() => reply(duel, 'CONFIRM')}
                            loading={busy === `reply:${duel.id}:CONFIRM`}
                            disabled={busy !== null}
                            className="min-w-[108px] px-3"
                          >
                            <Swords size={15} aria-hidden="true" />
                            确认开战
                          </SealButton>
                          <SealButton
                            variant="ghost"
                            onClick={() =>
                              void run(`cancel:${duel.id}`, async () => {
                                await wp15SocialApi.cancelDuel(duel.id);
                                pushToast('已取消切磋');
                              })
                            }
                            loading={busy === `cancel:${duel.id}`}
                            disabled={busy !== null}
                            className="min-w-[88px] px-3"
                          >
                            取消
                          </SealButton>
                        </>
                      ) : null}
                    </div>
                  </article>
                );
              })
            )}
          </div>
        </Wp15Card>
      </div>
    </div>
  );
}
