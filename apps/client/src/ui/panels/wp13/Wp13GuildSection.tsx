import { useEffect, useState } from 'react';
import { ArrowUpCircle, Crown, Plus, RefreshCw, Search, Users } from 'lucide-react';
import type {
  PlayerStateResponse,
  Wp13GuildListResponse,
  Wp13GuildStateResponse,
  Wp13GuildSummary,
  Wp13GuildTask,
  Wp13JoinPolicy,
} from '@js/shared';
import { formatNumber, formatRewards } from '../../../lib/format';
import { wp13Api } from '../../../net/wp13-api';
import { usePlayerStore } from '../../../stores/player-store';
import { useUiStore } from '../../../stores/ui-store';
import { SealButton } from '../../kit';
import { Wp13Error, Wp13Loading, Wp13RewardText, Wp13SectionTitle, Wp13Stat, WP13_CARD, WP13_SUBCARD } from './wp13-ui';

const ROLE_LABEL: Record<string, string> = {
  LEADER: '盟主',
  OFFICER: '官员',
  ELITE: '精英',
  MEMBER: '成员',
};

export function Wp13GuildSection({
  initialState,
  initialList,
}: {
  initialState?: Wp13GuildStateResponse;
  initialList?: Wp13GuildListResponse;
}) {
  const snapshot = usePlayerStore((state) => state.snapshot);
  const [state, setState] = useState<Wp13GuildStateResponse | null>(initialState ?? null);
  const [list, setList] = useState<Wp13GuildListResponse | null>(initialList ?? null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(
    initialState && initialList ? 'ready' : 'loading',
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [name, setName] = useState('');
  const [tag, setTag] = useState('');
  const [policy, setPolicy] = useState<Wp13JoinPolicy>('OPEN');

  const load = async (query = search) => {
    setStatus((previous) => (previous === 'ready' ? previous : 'loading'));
    try {
      const [nextState, nextList] = await Promise.all([
        wp13Api.guildState(),
        wp13Api.guildList(query),
      ]);
      setState(nextState);
      setList(nextList);
      setStatus('ready');
    } catch {
      setStatus('error');
    }
  };

  useEffect(() => {
    if (!initialState || !initialList) void load('');
    // Props are only used by tests/story snapshots.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const run = async (key: string, action: () => Promise<void>) => {
    if (busy) return;
    setBusy(key);
    try {
      await action();
    } catch {
      // HTTP 层统一提示
    } finally {
      setBusy(null);
    }
  };

  const applyPlayerState = (response: { playerState?: PlayerStateResponse }) => {
    if (response.playerState) usePlayerStore.getState().applySnapshot(response.playerState);
  };

  const create = () =>
    run('create', async () => {
      const next = await wp13Api.createGuild({ name, tag: tag || undefined, joinPolicy: policy });
      setState(next);
      setName('');
      setTag('');
      await load(search);
    });

  const join = (guild: Wp13GuildSummary) =>
    run(`join:${guild.id}`, async () => {
      const response = await wp13Api.joinGuild(guild.id);
      setState(response.state);
      useUiStore.getState().pushToast({
        tone: 'success',
        title: response.status === 'JOINED' ? `已加入「${response.guild.name}」` : '入盟申请已提交',
      });
      await load(search);
    });

  const donate = (resource: 'COPPER' | 'GOLD' | 'SPIRIT', amount: number) =>
    run(`donate:${resource}`, async () => {
      const response = await wp13Api.donateGuild({ resource, amount });
      applyPlayerState(response);
      useUiStore.getState().pushToast({
        tone: 'reward',
        title: `同盟贡献 +${formatNumber(response.contributionGained)}`,
        message: `同盟经验 +${formatNumber(response.guildExpGained)}`,
      });
      await load(search);
    });

  const upgradeTech = (techId: number) =>
    run(`tech:${techId}`, async () => {
      const response = await wp13Api.upgradeTech(techId);
      useUiStore.getState().pushToast({
        tone: 'success',
        title: `${response.tech.name}升至 Lv.${response.tech.level}`,
        message: `消耗同盟贡献 ${formatNumber(response.contributionSpent)}`,
      });
      await load(search);
    });

  const claimTask = (task: Wp13GuildTask) =>
    run(`task:${task.id}`, async () => {
      const response = await wp13Api.claimGuildTask(task.id);
      applyPlayerState(response);
      useUiStore.getState().pushToast({
        tone: 'reward',
        title: `${task.title}奖励已领取`,
        message: formatRewards(response.rewards),
      });
      await load(search);
    });

  const memberAction = (key: string, action: () => Promise<Wp13GuildStateResponse>) =>
    run(key, async () => {
      const next = await action();
      setState(next);
    });

  if (status === 'loading' && !state) return <Wp13Loading label="正在读取同盟档案…" />;
  if (status === 'error' && !state) return <Wp13Error message="同盟数据加载失败" onRetry={() => void load(search)} />;

  const myId = snapshot?.player.id ?? '';
  const guild = state?.guild ?? null;
  const canManage = Boolean(state?.membership?.canManage);
  const isLeader = state?.membership?.role === 'LEADER';

  return (
    <div className="thin-scroll h-full min-h-0 overflow-y-auto px-3 pb-4 pt-2" data-testid="wp13-guild-section">
      <div className="grid gap-3 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
        <section className={WP13_CARD}>
          {guild && state ? (
            <>
              <Wp13SectionTitle
                title={`${guild.name}${guild.tag ? ` · ${guild.tag}` : ''}`}
                detail={`Lv.${guild.level} · 盟主 ${guild.leaderName} · ${guild.memberCount}/${guild.capacity} 人`}
                action={
                  <SealButton
                    variant="secondary"
                    loading={busy === 'reload'}
                    onClick={() => void run('reload', () => load(search))}
                  >
                    <RefreshCw size={14} aria-hidden="true" />
                    刷新
                  </SealButton>
                }
              />
              <p className="mb-2 text-[12px] text-mist-300">{guild.description || '暂无同盟公告'}</p>
              <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                <Wp13Stat label="同盟经验" value={`${formatNumber(guild.exp)} / ${formatNumber(guild.expToNext)}`} />
                <Wp13Stat label="同盟贡献" value={formatNumber(guild.contribution)} />
                <Wp13Stat label="同盟声望" value={formatNumber(guild.reputation)} />
                <Wp13Stat
                  label="今日捐献"
                  value={`${state.membership?.donationsToday ?? 0}/${state.membership?.donationsLimit ?? 3}`}
                  hint={`个人贡献 ${formatNumber(state.membership?.contribution ?? 0)}`}
                />
              </div>

              <div className="mb-3">
                <Wp13SectionTitle
                  title="资源捐献"
                  detail="每日 3 次；捐献转化为同盟经验与公共贡献"
                />
                <div className="flex flex-wrap gap-2" data-testid="wp13-guild-donate">
                  <SealButton
                    loading={busy === 'donate:COPPER'}
                    disabled={busy !== null || (state.membership?.donationsToday ?? 0) >= (state.membership?.donationsLimit ?? 3)}
                    onClick={() => void donate('COPPER', 1000)}
                  >
                    铜钱 1000
                  </SealButton>
                  <SealButton
                    variant="secondary"
                    loading={busy === 'donate:GOLD'}
                    disabled={busy !== null || (state.membership?.donationsToday ?? 0) >= (state.membership?.donationsLimit ?? 3)}
                    onClick={() => void donate('GOLD', 100)}
                  >
                    金币 100
                  </SealButton>
                  <SealButton
                    variant="secondary"
                    loading={busy === 'donate:SPIRIT'}
                    disabled={busy !== null || (state.membership?.donationsToday ?? 0) >= (state.membership?.donationsLimit ?? 3)}
                    onClick={() => void donate('SPIRIT', 500)}
                  >
                    灵气 500
                  </SealButton>
                </div>
              </div>

              <div className="mb-3">
                <Wp13SectionTitle title="同盟科技" detail="消耗同盟公共贡献升级" />
                <div className="grid gap-2 sm:grid-cols-2">
                  {state.techs.map((tech) => (
                    <div key={tech.id} className={WP13_SUBCARD} data-testid={`wp13-guild-tech-${tech.id}`}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13px] font-semibold text-mist-100">
                          {tech.name} Lv.{tech.level}
                        </span>
                        <SealButton
                          variant="secondary"
                          loading={busy === `tech:${tech.id}`}
                          disabled={busy !== null || tech.nextRequirement === null || guild.contribution < (tech.nextRequirement ?? 0)}
                          onClick={() => void upgradeTech(tech.id)}
                          className="px-3"
                        >
                          <ArrowUpCircle size={14} aria-hidden="true" />
                          {tech.nextRequirement === null ? '满级' : `升级 ${tech.nextRequirement}`}
                        </SealButton>
                      </div>
                      <p className="mt-1 text-[11px] text-mist-400">{tech.description}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <Wp13SectionTitle title="同盟任务" detail="每日刷新，奖励由服务端唯一账本防重领" />
                <div className="grid gap-2">
                  {state.tasks.map((task) => (
                    <div key={task.id} className={WP13_SUBCARD} data-testid={`wp13-guild-task-${task.id}`}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-[13px] font-semibold text-mist-100">{task.title}</div>
                          <div className="text-[11px] text-mist-400">
                            {task.description} · 进度 {task.progress}/{task.target} · <Wp13RewardText rewards={task.rewards} />
                          </div>
                        </div>
                        <SealButton
                          variant="secondary"
                          loading={busy === `task:${task.id}`}
                          disabled={busy !== null || !task.claimable || task.claimed}
                          onClick={() => void claimTask(task)}
                          className="px-3"
                        >
                          {task.claimed ? '已领取' : task.claimable ? '领取' : '未完成'}
                        </SealButton>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <>
              <Wp13SectionTitle title="创建同盟" detail="缔结同盟，开启捐献、科技与国战协作" />
              <div className="grid gap-2 sm:grid-cols-2" data-testid="wp13-guild-create">
                <label className="text-[12px] text-mist-300">
                  同盟名称
                  <input
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    maxLength={24}
                    placeholder="如：西岐同盟"
                    className="mt-1 min-h-[44px] w-full rounded-xl border border-white/12 bg-[#081224] px-3 text-[14px] text-mist-100 outline-none focus:border-gold-300/60"
                  />
                </label>
                <label className="text-[12px] text-mist-300">
                  同盟标签（可选）
                  <input
                    value={tag}
                    onChange={(event) => setTag(event.target.value)}
                    maxLength={8}
                    placeholder="XQ"
                    className="mt-1 min-h-[44px] w-full rounded-xl border border-white/12 bg-[#081224] px-3 text-[14px] text-mist-100 outline-none focus:border-gold-300/60"
                  />
                </label>
                <label className="text-[12px] text-mist-300">
                  加入方式
                  <select
                    value={policy}
                    onChange={(event) => setPolicy(event.target.value as Wp13JoinPolicy)}
                    className="mt-1 min-h-[44px] w-full rounded-xl border border-white/12 bg-[#081224] px-3 text-[14px] text-mist-100 outline-none"
                  >
                    <option value="OPEN">直接加入</option>
                    <option value="APPROVAL">申请审批</option>
                  </select>
                </label>
                <div className="flex items-end">
                  <SealButton
                    loading={busy === 'create'}
                    disabled={busy !== null || name.trim().length < 2}
                    onClick={() => void create()}
                    className="w-full"
                  >
                    <Plus size={15} aria-hidden="true" />
                    创建同盟
                  </SealButton>
                </div>
              </div>
              {state?.pendingApplicationGuildId ? (
                <p className="mt-3 text-[12px] text-gold-200">
                  已提交入盟申请，等待目标同盟审批。
                </p>
              ) : null}
            </>
          )}
        </section>

        <div className="flex min-h-0 flex-col gap-3">
          {guild && state ? (
            <section className={WP13_CARD}>
              <Wp13SectionTitle
                title="成员与职位"
                detail={canManage ? '可审批申请、调整职位与踢出成员' : '盟主与官员可管理成员'}
              />
              <div className="thin-scroll max-h-[230px] space-y-1.5 overflow-y-auto pr-1">
                {state.members.map((member) => (
                  <div key={member.playerId} className={`${WP13_SUBCARD} flex flex-wrap items-center justify-between gap-2`}>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-[13px] font-semibold text-mist-100">
                        {member.role === 'LEADER' ? <Crown size={14} className="text-gold-200" aria-hidden="true" /> : null}
                        <span className="truncate">{member.name}</span>
                        <span className="text-[11px] text-gold-200">{ROLE_LABEL[member.role] ?? member.role}</span>
                      </div>
                      <div className="text-[11px] text-mist-400">
                        Lv.{member.level} · 贡献 {formatNumber(member.contribution)}
                      </div>
                    </div>
                    {canManage && member.role !== 'LEADER' ? (
                      <div className="flex flex-wrap gap-1">
                        {isLeader && member.role !== 'OFFICER' ? (
                          <button
                            type="button"
                            className="rounded-lg border border-white/10 px-2 py-1 text-[11px] text-mist-200"
                            onClick={() =>
                              void memberAction(`role:${member.playerId}`, () =>
                                wp13Api.setMemberRole(member.playerId, 'OFFICER'),
                              )
                            }
                          >
                            官员
                          </button>
                        ) : null}
                        {isLeader || member.role === 'MEMBER' ? (
                          <button
                            type="button"
                            className="rounded-lg border border-white/10 px-2 py-1 text-[11px] text-mist-200"
                            onClick={() =>
                              void memberAction(`kick:${member.playerId}`, () =>
                                wp13Api.kickMember(member.playerId),
                              )
                            }
                          >
                            踢出
                          </button>
                        ) : null}
                        {isLeader && member.playerId !== myId ? (
                          <button
                            type="button"
                            className="rounded-lg border border-gold-200/30 px-2 py-1 text-[11px] text-gold-100"
                            onClick={() =>
                              void memberAction(`transfer:${member.playerId}`, () =>
                                wp13Api.transferLeader(member.playerId),
                              )
                            }
                          >
                            禅让
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
              {state.applications.length > 0 ? (
                <div className="mt-3">
                  <div className="mb-1 text-[12px] font-semibold text-gold-100">入盟申请</div>
                  {state.applications.map((application) => (
                    <div key={application.id} className="mb-1.5 flex items-center justify-between gap-2 rounded-lg border border-gold-200/18 px-2 py-1.5">
                      <span className="text-[12px] text-mist-100">{application.playerName}</span>
                      <div className="flex gap-1">
                        <button
                          type="button"
                          className="rounded-lg bg-jade-400/15 px-2 py-1 text-[11px] text-jade-200"
                          onClick={() =>
                            void memberAction(`approve:${application.id}`, () =>
                              wp13Api.approveApplication(application.id),
                            )
                          }
                        >
                          同意
                        </button>
                        <button
                          type="button"
                          className="rounded-lg bg-cinnabar-500/15 px-2 py-1 text-[11px] text-cinnabar-300"
                          onClick={() =>
                            void memberAction(`reject:${application.id}`, () =>
                              wp13Api.rejectApplication(application.id),
                            )
                          }
                        >
                          拒绝
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}
              <div className="mt-3 flex justify-end">
                <SealButton
                  variant="secondary"
                  loading={busy === 'leave'}
                  disabled={busy !== null}
                  onClick={() =>
                    void run('leave', async () => {
                      const next = await wp13Api.leaveGuild();
                      setState(next);
                      await load(search);
                    })
                  }
                  className="px-3"
                >
                  退出同盟
                </SealButton>
              </div>
            </section>
          ) : null}

          <section className={WP13_CARD}>
            <Wp13SectionTitle
              title="寻找同盟"
              detail={list ? `共 ${list.guilds.length} 个结果` : '支持名称与标签搜索'}
              action={
                <div className="flex items-center gap-1">
                  <input
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="搜索同盟"
                    className="min-h-[40px] w-[128px] rounded-xl border border-white/12 bg-[#081224] px-2 text-[12px] text-mist-100 outline-none"
                  />
                  <SealButton variant="secondary" onClick={() => void load(search)} className="px-2.5">
                    <Search size={14} aria-hidden="true" />
                  </SealButton>
                </div>
              }
            />
            <div className="thin-scroll max-h-[260px] space-y-1.5 overflow-y-auto pr-1">
              {(list?.guilds ?? []).map((item) => (
                <div key={item.id} className={`${WP13_SUBCARD} flex items-center justify-between gap-2`}>
                  <div className="min-w-0">
                    <div className="truncate text-[13px] font-semibold text-mist-100">
                      {item.name} {item.tag ? `· ${item.tag}` : ''}
                    </div>
                    <div className="flex items-center gap-1.5 text-[11px] text-mist-400">
                      <Users size={12} aria-hidden="true" />
                      {item.memberCount}/{item.capacity} · Lv.{item.level} · {item.joinPolicy === 'OPEN' ? '直接加入' : '审批加入'}
                    </div>
                  </div>
                  {!guild ? (
                    <SealButton
                      variant="secondary"
                      loading={busy === `join:${item.id}`}
                      disabled={busy !== null}
                      onClick={() => void join(item)}
                      className="px-3"
                    >
                      加入
                    </SealButton>
                  ) : null}
                </div>
              ))}
              {list?.guilds.length === 0 ? (
                <p className="py-4 text-center text-[12px] text-mist-400">暂无匹配同盟</p>
              ) : null}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
