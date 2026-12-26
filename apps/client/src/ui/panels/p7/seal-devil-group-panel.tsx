import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Crown,
  DoorOpen,
  Gift,
  LogOut,
  Megaphone,
  Radio,
  RefreshCw,
  ScrollText,
  Swords,
  UserMinus,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  HERO_CLASS_LABELS,
  type BattleReport,
  type HeroClass,
  type PlayerStateResponse,
  type Reward,
  type SealDevilBossView,
  type SealDevilGroupDetail,
  type SealDevilGroupGeneralOption,
  type SealDevilGroupMemberView,
  type SealDevilGroupMessageView,
  type SealDevilGroupSummary,
} from '@js/shared';
import { formatNumber, formatReward } from '../../../lib/format';
import { p7PveTowersApi } from '../../../net/p7-pve-towers-api';
import { useUiStore } from '../../../stores/ui-store';
import { FOCUS_RING } from '../../lib/styles';
import { SelectMenu, type SelectMenuOption } from '../../kit/SelectMenu';
import {
  D9_GLASS_SURFACE,
  D9_TRANSITION,
  SecondaryActionButton,
} from './pve-towers-parts';

/** 本地持久化「当前所在封魔队伍 id」，刷新页面后可回到同一队伍。 */
const SEAL_GROUP_STORAGE_KEY = 'p7-seal-devil-group-id';

function readStoredGroupId(): string | null {
  try {
    const raw = window.localStorage.getItem(SEAL_GROUP_STORAGE_KEY);
    return raw && raw.length > 0 ? raw : null;
  } catch {
    return null;
  }
}

function writeStoredGroupId(groupId: string | null): void {
  try {
    if (groupId) window.localStorage.setItem(SEAL_GROUP_STORAGE_KEY, groupId);
    else window.localStorage.removeItem(SEAL_GROUP_STORAGE_KEY);
  } catch {
    // 本地存储不可用时忽略（不影响队伍功能）
  }
}

export interface SealDevilGroupBattlePayload {
  battleReport: BattleReport;
  bossId: string;
  bossName: string;
  bossTitle: string;
  waveName: string;
  difficulty: SealDevilBossView['waves'][number]['difficulty'];
  rewards: Reward[];
  won: boolean;
}

export interface SealDevilGroupPanelProps {
  bosses: readonly SealDevilBossView[];
  onPlayerState: (playerState: PlayerStateResponse) => void;
  onBattle: (payload: SealDevilGroupBattlePayload) => void;
  /** 开战/领奖后通知父面板静默刷新封魔状态（每日次数等）。 */
  onStateRefresh?: () => void;
}

/** 原版名次语义：S = 队伍结算（ended），isWin 区分胜负。 */
const SEAL_SCOPE_TEXT: Record<SealDevilGroupMessageView['scope'], string> = {
  nearby: '附近邀请',
  global: '全服邀请',
};

const POS_LABELS = ['一号位', '二号位', '三号位', '四号位'] as const;

function SealJoinInput({
  value,
  onChange,
  disabled,
}: {
  value: string;
  onChange: (next: string) => void;
  disabled: boolean;
}) {
  const draft = value.trim();
  return (
    <div className="flex min-h-[44px] min-w-0 flex-1 flex-wrap items-center gap-2">
      <textarea
        data-testid="p7-seal-group-join-input"
        aria-label="输入队长玩家 ID 或队伍 ID 加入"
        rows={1}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        placeholder="输入队长玩家 ID 或队伍 ID 加入"
        className={`min-h-[44px] min-w-[160px] flex-1 resize-none rounded-lg border border-[rgba(236,217,173,0.32)] bg-[rgba(10,18,32,0.7)] px-3 py-2.5 text-[13px] text-[#f8f5ec] outline-none [field-sizing:content] placeholder:text-[#d5dceb]/45 ${FOCUS_RING}`}
      />
      <div className="text-[11px] text-[#d5dceb]/65">{draft.length > 0 ? '等待点击加入队伍' : '可粘贴队伍 ID 或队长玩家 ID'}</div>
    </div>
  );
}

/** 封魔首领下拉选项：未解锁首领保留为 disabled（由服务端最终校验）。 */
export function buildSealBossOptions(bosses: readonly SealDevilBossView[]): SelectMenuOption[] {
  return bosses.map((boss) => ({
    value: boss.id,
    label: `${boss.name} · ${boss.bossName}`,
    description: `Lv.${boss.unlockLevel} 解锁`,
    disabled: !boss.unlocked,
  }));
}

/** 阶段（wave）下拉选项：第 1/2/3 步，对应原版 sealdevil_campaigns 的 idstep。 */
export function buildSealWaveOptions(boss?: SealDevilBossView): SelectMenuOption[] {
  const waves = boss?.waves ?? [];
  if (waves.length === 0) {
    return [
      { value: '1', label: '第 1 步' },
      { value: '2', label: '第 2 步' },
      { value: '3', label: '第 3 步' },
    ];
  }
  return waves.map((wave) => ({
    value: String(wave.waveIndex),
    label: `第 ${wave.waveIndex} 步 · ${wave.name}`,
    description: `Lv.${wave.startLevel}+ · 推荐战力 ${formatNumber(wave.recommendedPower)}`,
  }));
}

export function parseSealWaveIndex(value: string): 1 | 2 | 3 {
  return Number(value) === 2 ? 2 : Number(value) === 3 ? 3 : 1;
}

/** 房间状态文案：waiting 等待开战；ended 由 isWin 决定胜负。 */
export function sealGroupResultText(group: Pick<SealDevilGroupSummary, 'status' | 'isWin'>): string {
  if (group.status === 'ended') return group.isWin ? '讨伐胜利' : '讨伐失败';
  return '等待开战';
}

/** 原版 cs_fight 逻辑：队伍中「非队长」成员未准备时给出提示（队长自身不检查）。 */
export function collectSealFightAdvisories(
  detail: Pick<SealDevilGroupDetail, 'members' | 'memberCount' | 'maxMembers'>,
): { notAllReady: boolean; lessThanFour: boolean } {
  const notAllReady = detail.members.some((m) => !m.isLeader && !m.isReady);
  const lessThanFour = detail.memberCount < detail.maxMembers;
  return { notAllReady, lessThanFour };
}

/**
 * R3-B 36 封魔 · 组队协作面板（按原版协议语义实现）。
 *
 * - CSSealDevilCreateGroup_0x16c：队长选首领与阶段（stage/step）创建 4 人队伍（waiting）。
 * - CSSealDevilJoin_0x16e / Leave_0x16f：按队长 id / 队伍 id 加入；队员离开仅移除自己；队长离开 =
 *   解散（原版 DeleteGroup 语义）。
 * - CSSealDevilSetReady_0x17c：队员各自就绪；开战前只做提示不拦截。
 * - CSSealDevilSetGen_0x171{genid, pos}：摆阵（主角站位 / 副将上阵与站位），不改目标、不重置进度。
 * - CSSealDevilInvite_0x175{global_invite}：附近邀请（全队）/ 全服邀请（队长）→ 大厅消息流。
 * - CSSealDevilFight_0x172：仅队长发起；服务端一次演算整队各成员战报并给出胜负与整队奖励。
 * - CSSealDevilShowReward_0x174：结束后每名成员确认领取一次整队奖励（重复领取拒绝）。
 *
 * 所有扣次数、战斗演算与奖励发放均在权威服务端完成，本组件只做展示与意图发送。
 */
export function SealDevilGroupPanel({
  bosses,
  onPlayerState,
  onBattle,
  onStateRefresh,
}: SealDevilGroupPanelProps) {
  const pushToast = useUiStore((s) => s.pushToast);
  const bossOptions = useMemo(() => buildSealBossOptions(bosses), [bosses]);

  // 大厅状态
  const [groups, setGroups] = useState<SealDevilGroupSummary[]>([]);
  const [messages, setMessages] = useState<SealDevilGroupMessageView[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState(false);

  // 当前队伍
  const [detail, setDetail] = useState<SealDevilGroupDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [lastClaim, setLastClaim] = useState<Reward[] | null>(null);

  // 创建表单
  const initialBoss = useMemo(() => bosses.find((b) => b.unlocked) ?? bosses[0], [bosses]);
  const [createBossId, setCreateBossId] = useState('');
  const [createWaveIndex, setCreateWaveIndex] = useState<1 | 2 | 3>(1);
  const effectiveCreateBossId = createBossId || initialBoss?.id || '';
  const effectiveCreateBoss = useMemo(
    () => bosses.find((b) => b.id === effectiveCreateBossId),
    [bosses, effectiveCreateBossId],
  );
  const waveOptions = useMemo(() => buildSealWaveOptions(effectiveCreateBoss), [effectiveCreateBoss]);

  // 加入输入（队长 ID 或队伍 ID）
  const [joinInput, setJoinInput] = useState('');
  // 布阵：选中的副将（模板 id）
  const [genPick, setGenPick] = useState('');

  const busyRef = useRef(false);

  const loadList = useCallback(async () => {
    try {
      const res = await p7PveTowersApi.listSealDevilGroups();
      setGroups(res.groups);
      setMessages(res.messages);
      setListError(false);
    } catch {
      setListError(true);
    } finally {
      setListLoading(false);
    }
  }, []);

  const loadDetail = useCallback(async (groupId: string, options?: { silent?: boolean }) => {
    if (!options?.silent) setDetailLoading(true);
    try {
      const res = await p7PveTowersApi.getSealDevilGroup(groupId);
      setDetail(res.group);
      writeStoredGroupId(res.group.id);
    } catch {
      // 队伍已解散 / 已结束被清理：回到大厅并停止轮询
      setDetail(null);
      setLastClaim(null);
      writeStoredGroupId(null);
    } finally {
      if (!options?.silent) setDetailLoading(false);
    }
  }, []);

  // 首次挂载：拉大厅 + 恢复上次所在队伍
  useEffect(() => {
    void loadList();
    const stored = readStoredGroupId();
    if (stored) void loadDetail(stored);
  }, [loadList, loadDetail]);

  // 大厅消息/列表轮询（5 秒）：队友邀请消息、新队伍可见
  useEffect(() => {
    const timer = window.setInterval(() => {
      void loadList();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [loadList]);

  // 当前队伍轮询（3 秒，仅 waiting）：成员进出、准备、布阵变化对队长/队员可见
  const detailId = detail?.id ?? null;
  const detailStatus = detail?.status ?? null;
  useEffect(() => {
    if (!detailId || detailStatus !== 'waiting') return;
    const timer = window.setInterval(() => {
      void loadDetail(detailId, { silent: true });
    }, 3000);
    return () => window.clearInterval(timer);
  }, [detailId, detailStatus, loadDetail]);

  const adoptDetail = useCallback(
    (next: SealDevilGroupDetail) => {
      setDetail(next);
      setLastClaim(null);
      setGenPick('');
      writeStoredGroupId(next.id);
      void loadList();
    },
    [loadList],
  );

  const run = useCallback(
    async (key: string, fn: () => Promise<void>) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setBusyKey(key);
      try {
        await fn();
      } catch (error) {
        pushToast({
          tone: 'error',
          title: '操作失败',
          message: error instanceof Error ? error.message : undefined,
        });
      } finally {
        busyRef.current = false;
        setBusyKey(null);
      }
    },
    [pushToast],
  );

  const handleRefresh = () => {
    void run('refresh', async () => {
      await loadList();
      if (detailId) await loadDetail(detailId, { silent: true });
    });
  };

  const handleCreate = () => {
    if (!effectiveCreateBossId) {
      pushToast({ tone: 'error', title: '请选择封魔首领' });
      return;
    }
    const bossId = effectiveCreateBossId;
    void run('create', async () => {
      const res = await p7PveTowersApi.createSealDevilGroup({
        bossId,
        waveIndex: createWaveIndex,
      });
      adoptDetail(res.group);
      pushToast({
        tone: 'success',
        title: '已创建封魔讨伐队伍',
        message: `${res.group.bossName} · ${res.group.waveName}（${res.group.memberCount}/${res.group.maxMembers}）`,
      });
    });
  };

  const handleJoin = (payload: { leaderId?: string; groupId?: string }, key: string) => {
    void run(key, async () => {
      const res = await p7PveTowersApi.joinSealDevilGroup(payload);
      adoptDetail(res.group);
      pushToast({
        tone: 'success',
        title: '已加入封魔讨伐队伍',
        message: `${res.group.bossName} · ${res.group.waveName}`,
      });
    });
  };

  const handleJoinByInput = () => {
    const raw = joinInput.trim();
    if (!raw) {
      pushToast({ tone: 'error', title: '请输入队长 ID 或队伍 ID' });
      return;
    }
    handleJoin(raw.startsWith('sdg_') ? { groupId: raw } : { leaderId: raw }, 'join:input');
    setJoinInput('');
  };

  const handleEnterRoom = (groupId: string) => {
    void run(`enter:${groupId}`, async () => {
      await loadDetail(groupId);
    });
  };

  const handleLeave = () => {
    if (!detailId || !detail) return;
    const groupId = detailId;
    const isLeader = detail.viewer.isLeader;
    if (isLeader) {
      if (typeof window !== 'undefined' && typeof window.confirm === 'function') {
        const ok = window.confirm('你是队长，离开后队伍将解散（其他成员会被移出队伍），确定离开吗？');
        if (!ok) return;
      }
    }
    void run('leave', async () => {
      const res = await p7PveTowersApi.leaveSealDevilGroup(groupId);
      setDetail(null);
      setLastClaim(null);
      writeStoredGroupId(null);
      pushToast({
        tone: 'info',
        title: res.disbanded ? '队伍已解散' : '已离开队伍',
        message: res.disbanded ? '队长离开，队伍已解散' : undefined,
      });
      await loadList();
    });
  };

  const handleReady = () => {
    if (!detailId || !detail) return;
    const groupId = detailId;
    const nextReady = !detail.viewer.isReady;
    void run('ready', async () => {
      const res = await p7PveTowersApi.setSealDevilGroupReady(groupId, nextReady);
      setDetail(res.group);
      pushToast({
        tone: nextReady ? 'success' : 'info',
        title: nextReady ? '已准备就绪' : '已取消准备',
      });
    });
  };

  const handleKick = (member: SealDevilGroupMemberView) => {
    if (!detailId) return;
    const groupId = detailId;
    if (typeof window !== 'undefined' && typeof window.confirm === 'function') {
      const ok = window.confirm(`确定将 ${member.name} 移出队伍吗？`);
      if (!ok) return;
    }
    void run(`kick:${member.playerId}`, async () => {
      const res = await p7PveTowersApi.kickSealDevilGroupMember(groupId, member.playerId);
      setDetail(res.group);
      pushToast({ tone: 'info', title: `已将 ${member.name} 移出队伍` });
    });
  };

  const handleSetGen = (genId: string, pos: number) => {
    if (!detailId) return;
    const groupId = detailId;
    void run('set-gen', async () => {
      const res = await p7PveTowersApi.setSealDevilGroupGen(groupId, { genId, pos });
      setDetail(res.group);
      pushToast({ tone: 'success', title: '布阵已更新', message: `${POS_LABELS[pos] ?? `位置 ${pos}`}` });
    });
  };

  const handleInvite = (globalInvite: boolean) => {
    if (!detailId) return;
    const groupId = detailId;
    void run(globalInvite ? 'invite:global' : 'invite:nearby', async () => {
      const res = await p7PveTowersApi.inviteSealDevilGroup(groupId, globalInvite);
      pushToast({
        tone: 'info',
        title: '邀请已发布到封魔大厅',
        message: res.message.content,
      });
      await loadList();
    });
  };

  const handleFight = () => {
    if (!detailId || !detail) return;
    const groupId = detailId;
    const advisories = collectSealFightAdvisories(detail);
    if (typeof window !== 'undefined' && typeof window.confirm === 'function') {
      if (advisories.notAllReady) {
        const ok = window.confirm('有队员尚未准备，仍要开始讨伐吗？');
        if (!ok) return;
      }
      if (advisories.lessThanFour) {
        const ok = window.confirm(
          `队伍人数不足 4 人（当前 ${detail.memberCount}/${detail.maxMembers}），仍要开始讨伐吗？`,
        );
        if (!ok) return;
      }
    }
    void run('fight', async () => {
      const res = await p7PveTowersApi.fightSealDevilGroup(groupId);
      setDetail(res.group);
      setLastClaim(null);
      onPlayerState(res.playerState);
      onStateRefresh?.();
      pushToast(
        res.won
          ? {
              tone: 'reward',
              title: '封魔讨伐胜利！',
              message: res.rewards.length > 0 ? '队长与队员可确认领取整队奖励' : undefined,
            }
          : { tone: 'error', title: '封魔讨伐失败', message: '调整布阵或提升战力后再来挑战' },
      );
      for (const report of res.reports) {
        onBattle({
          battleReport: report.battleReport,
          bossId: res.group.bossId,
          bossName: res.group.bossName,
          bossTitle: res.group.bossTitle,
          waveName: res.group.waveName,
          difficulty: res.group.difficulty,
          rewards: res.rewards,
          won: res.won,
        });
      }
      await loadList();
    });
  };

  const handleClaim = () => {
    if (!detailId) return;
    const groupId = detailId;
    void run('reward', async () => {
      const res = await p7PveTowersApi.claimSealDevilGroupReward(groupId);
      setDetail(res.group);
      setLastClaim(res.rewards);
      onPlayerState(res.playerState);
      onStateRefresh?.();
      pushToast({
        tone: 'reward',
        title: '已领取封魔讨伐奖励',
        message: res.rewards.map(formatReward).join(' · '),
      });
    });
  };

  const handleReplayReport = (playerId: string) => {
    if (!detail) return;
    const report = detail.reports.find((r) => r.playerId === playerId);
    if (!report) return;
    onBattle({
      battleReport: report.battleReport,
      bossId: detail.bossId,
      bossName: detail.bossName,
      bossTitle: detail.bossTitle,
      waveName: detail.waveName,
      difficulty: detail.difficulty,
      rewards: detail.rewards,
      won: detail.isWin === true,
    });
  };

  const viewer = detail?.viewer ?? null;
  const isWaiting = detailStatus === 'waiting';
  const isEnded = detailStatus === 'ended';
  const viewerMember = detail && viewer?.isMember ? detail.members.find((m) => m.playerId === viewer.playerId) ?? null : null;
  const winning = detail?.isWin === true;
  const usedPositions = useMemo(() => {
    if (!viewerMember) return new Set<number>();
    const set = new Set<number>([viewerMember.gen1Pos]);
    if (viewerMember.gen2Id !== null) set.add(viewerMember.gen2Pos);
    return set;
  }, [viewerMember]);
  const pickOptions: SealDevilGroupGeneralOption[] = useMemo(() => {
    if (!detail) return [];
    return detail.myGenerals;
  }, [detail]);
  const effectiveGenPick = genPick || pickOptions[0]?.heroId || '';

  return (
    <div
      data-testid="p7-seal-group-panel"
      className="scrollbar-none flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pr-0.5"
    >
      {/* 顶栏 */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px] text-[#d5dceb]">
          <span className="font-display text-[16px] font-semibold text-[#fcf0cf]">36 封魔 · 组队讨伐</span>
          <span className="text-[#d5dceb]/70">
            最多 4 人组队；队长发起整队讨伐，结束时每名成员确认领取一次奖励
          </span>
        </div>
        <SecondaryActionButton
          onClick={handleRefresh}
          busy={busyKey === 'refresh'}
          disabled={busyKey !== null}
          testId="p7-seal-group-refresh"
        >
          <RefreshCw size={14} aria-hidden="true" />
          刷新
        </SecondaryActionButton>
      </div>

      {/* 当前队伍 */}
      {detail ? (
        <section
          data-testid="p7-seal-group-detail"
          aria-label="当前封魔讨伐队伍"
          className={`${D9_GLASS_SURFACE} flex shrink-0 flex-col gap-2 rounded-[18px] p-3`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px] text-[#d5dceb]/85">
              <span className="text-[14px] font-semibold text-[#fcf0cf]">
                {detail.bossName} · {detail.bossTitle}
              </span>
              <span>{detail.waveName}</span>
              <span className="tabular">
                第 {detail.stage} 象 · 第 {detail.step} 步
              </span>
              <span className={`font-semibold ${isEnded ? (winning ? 'text-[#93ebd5]' : 'text-[#e05a47]') : 'text-[#e8c982]'}`}>
                {sealGroupResultText(detail)}
              </span>
              <span className="tabular">
                人数 {detail.memberCount}/{detail.maxMembers}
              </span>
              <span>队长 {detail.leaderName}</span>
            </div>
            <span className="text-[12px] text-[#d5dceb]/60">队伍 {detail.id}</span>
          </div>

          {/* 成员（原版 SDDetailMember：座次 / 主角与站位 / 副将与站位 / 准备 / 领奖） */}
          <ul className="flex flex-col gap-1.5">
            {detail.members.map((member) => {
              const isSelf = member.playerId === viewer?.playerId;
              return (
                <li
                  key={member.playerId}
                  data-testid={`p7-seal-group-member-${member.playerId}`}
                  className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-lg border border-[rgba(236,217,173,0.16)] bg-[rgba(10,18,32,0.5)] px-2.5 py-1.5"
                >
                  <div className="flex min-w-0 flex-wrap items-center gap-x-2 text-[13px]">
                    <span className="tabular rounded border border-[rgba(236,217,173,0.3)] px-1 text-[12px] text-[#e8c982]">
                      {member.pos + 1}号位
                    </span>
                    <span className={`truncate font-semibold ${isSelf ? 'text-[#fcf0cf]' : 'text-[#f8f5ec]'}`}>
                      {member.name}
                    </span>
                    <span className="tabular text-[12px] text-[#d5dceb]/65">Lv.{member.level}</span>
                    {member.isLeader ? (
                      <span className="inline-flex items-center gap-1 text-[12px] text-[#e8c982]">
                        <Crown size={12} aria-hidden="true" />
                        队长
                      </span>
                    ) : null}
                    {isSelf ? <span className="text-[12px] text-[#93ebd5]">（我）</span> : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-[#d5dceb]/85">
                    <span>
                      主角 {member.gen1Name} · {POS_LABELS[member.gen1Pos] ?? `位置 ${member.gen1Pos}`}
                    </span>
                    <span>
                      副将 {member.gen2Id ? `${member.gen2Name ?? member.gen2Id} · ${POS_LABELS[member.gen2Pos] ?? `位置 ${member.gen2Pos}`}` : '未上阵'}
                    </span>
                    {isWaiting ? (
                      <span className={member.isReady ? 'text-[#93ebd5]' : 'text-[#d5dceb]/60'}>
                        {member.isReady ? '已准备' : '未准备'}
                      </span>
                    ) : member.rewardClaimed ? (
                      <span className="text-[#93ebd5]">已领取奖励</span>
                    ) : member.canClaim ? (
                      <span className="text-[#e8c982]">待领取奖励</span>
                    ) : (
                      <span className="text-[#d5dceb]/55">未领奖</span>
                    )}
                    {isWaiting && viewer?.isLeader && !member.isLeader ? (
                      <button
                        type="button"
                        data-testid={`p7-seal-group-kick-${member.playerId}`}
                        onClick={() => handleKick(member)}
                        disabled={busyKey !== null}
                        className={`inline-flex min-h-[44px] items-center gap-1 rounded-lg border border-[rgba(236,110,90,0.4)] px-2.5 text-[12px] text-[#f4b4a6] disabled:opacity-50 ${D9_TRANSITION} ${FOCUS_RING}`}
                      >
                        <UserMinus size={13} aria-hidden="true" />
                        移出队伍
                      </button>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>

          {/* 我的布阵（SetGen：只是摆阵，不改挑战目标） */}
          {viewer?.isMember && viewerMember && isWaiting ? (
            <div
              data-testid="p7-seal-group-formation"
              className="flex flex-col gap-1.5 rounded-lg border border-[rgba(236,217,173,0.2)] bg-[rgba(10,18,32,0.45)] p-2"
            >
              <div className="text-[12px] font-semibold text-[#e8c982]">我的布阵 · 主角站位 / 副将上阵（仅调整站位，不改变首领与挑战阶段）</div>
              <div className="flex flex-wrap items-center gap-2 text-[12px] text-[#d5dceb]/85">
                <span>主角（{viewerMember.gen1Name}）站位：</span>
                {[0, 1, 2, 3].map((pos) => {
                  const active = viewerMember.gen1Pos === pos;
                  return (
                    <button
                      key={pos}
                      type="button"
                      data-testid={`p7-seal-group-gen1-pos-${pos}`}
                      onClick={() => handleSetGen('0', pos)}
                      disabled={busyKey !== null}
                      aria-pressed={active}
                      className={`min-h-[44px] min-w-[64px] rounded-lg border px-2.5 text-[12px] disabled:opacity-50 ${D9_TRANSITION} ${FOCUS_RING} ${
                        active
                          ? 'border-[#e8c982]/70 bg-[#e8c982]/15 text-[#fcf0cf]'
                          : 'border-[rgba(236,217,173,0.24)] text-[#d5dceb]/85'
                      }`}
                    >
                      {POS_LABELS[pos]}
                    </button>
                  );
                })}
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[12px] text-[#d5dceb]/85">
                <span>副将上阵：</span>
                {pickOptions.length === 0 ? (
                  <span className="text-[#d5dceb]/55">暂无可上阵的副将</span>
                ) : (
                  <>
                    <SelectMenu
                      testId="p7-seal-group-gen2-pick"
                      ariaLabel="选择副将"
                      options={pickOptions.map((opt) => ({
                        value: opt.heroId,
                        label: `${opt.name}（${HERO_CLASS_LABELS[opt.armyType as HeroClass] ?? opt.armyType} · ${opt.skill}）`,
                        description:
                          opt.deployedPos !== null
                            ? `当前${POS_LABELS[opt.deployedPos] ?? opt.deployedPos}`
                            : '未上阵',
                      }))}
                      value={effectiveGenPick}
                      onChange={setGenPick}
                      disabled={busyKey !== null}
                      placeholder="选择副将"
                    />
                    <SecondaryActionButton
                      onClick={() => {
                        const targetPos = [0, 1, 2, 3].find(
                          (pos) => pos !== viewerMember.gen1Pos && !(viewerMember.gen2Id !== null && viewerMember.gen2Id !== effectiveGenPick && pos === viewerMember.gen2Pos),
                        );
                        if (targetPos === undefined) {
                          pushToast({ tone: 'error', title: '没有可用站位' });
                          return;
                        }
                        handleSetGen(effectiveGenPick, targetPos);
                      }}
                      busy={busyKey === 'set-gen'}
                      disabled={busyKey !== null || !effectiveGenPick}
                      testId="p7-seal-group-gen2-mount-btn"
                    >
                      上阵
                    </SecondaryActionButton>
                    <span className="text-[12px] text-[#d5dceb]/60">
                      上阵后可在下方按站位移动
                    </span>
                  </>
                )}
              </div>
              {viewerMember.gen2Id ? (
                <div className="flex flex-wrap items-center gap-2 text-[12px] text-[#d5dceb]/85">
                  <span>
                    副将 {viewerMember.gen2Name ?? viewerMember.gen2Id} 当前位置：
                    {POS_LABELS[viewerMember.gen2Pos] ?? `位置 ${viewerMember.gen2Pos}`}，移动到：
                  </span>
                  {[0, 1, 2, 3].map((pos) => (
                    <button
                      key={pos}
                      type="button"
                      data-testid={`p7-seal-group-gen2-pos-${pos}`}
                      onClick={() => handleSetGen(viewerMember.gen2Id as string, pos)}
                      disabled={busyKey !== null || pos === viewerMember.gen1Pos || (usedPositions.has(pos) && pos !== viewerMember.gen2Pos)}
                      className={`min-h-[44px] min-w-[56px] rounded-lg border border-[rgba(236,217,173,0.24)] px-2 text-[12px] text-[#d5dceb]/85 disabled:opacity-40 ${D9_TRANSITION} ${FOCUS_RING}`}
                    >
                      {POS_LABELS[pos]}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}

          {isWaiting ? (
            <div className="flex flex-wrap items-center gap-2">
              {viewer?.isMember ? (
                <>
                  <SecondaryActionButton
                    onClick={handleReady}
                    busy={busyKey === 'ready'}
                    disabled={busyKey !== null}
                    tone={viewer.isReady ? 'gold' : 'jade'}
                    testId="p7-seal-group-ready-btn"
                  >
                    {viewer.isReady ? '取消准备' : '准备就绪'}
                  </SecondaryActionButton>
                  <SecondaryActionButton
                    onClick={() => handleInvite(false)}
                    busy={busyKey === 'invite:nearby'}
                    disabled={busyKey !== null}
                    testId="p7-seal-group-invite-nearby-btn"
                  >
                    <Megaphone size={14} aria-hidden="true" />
                    附近邀请
                  </SecondaryActionButton>
                  {viewer.isLeader ? (
                    <SecondaryActionButton
                      onClick={() => handleInvite(true)}
                      busy={busyKey === 'invite:global'}
                      disabled={busyKey !== null}
                      tone="gold"
                      testId="p7-seal-group-invite-global-btn"
                    >
                      <Radio size={14} aria-hidden="true" />
                      全服邀请
                    </SecondaryActionButton>
                  ) : null}
                  {viewer.isLeader ? (
                    <SecondaryActionButton
                      onClick={handleFight}
                      busy={busyKey === 'fight'}
                      disabled={busyKey !== null}
                      tone="jade"
                      testId="p7-seal-group-fight-btn"
                    >
                      <Swords size={14} aria-hidden="true" />
                      发起讨伐
                    </SecondaryActionButton>
                  ) : (
                    <span className="text-[12px] text-[#d5dceb]/70">仅队长可发起讨伐，队员请等待队长开战</span>
                  )}
                  <SecondaryActionButton
                    onClick={handleLeave}
                    busy={busyKey === 'leave'}
                    disabled={busyKey !== null}
                    testId="p7-seal-group-leave-btn"
                  >
                    <LogOut size={14} aria-hidden="true" />
                    {viewer.isLeader ? '解散队伍' : '离开队伍'}
                  </SecondaryActionButton>
                </>
              ) : (
                <SecondaryActionButton
                  onClick={() => handleJoin({ groupId: detail.id }, `join:${detail.id}`)}
                  busy={busyKey === `join:${detail.id}`}
                  disabled={detail.memberCount >= detail.maxMembers || busyKey !== null}
                  tone="jade"
                  testId="p7-seal-group-join-current-btn"
                >
                  <Users size={14} aria-hidden="true" />
                  加入此队伍
                </SecondaryActionButton>
              )}
            </div>
          ) : null}

          {/* 结束（原版 SCSealDevilEnd_0x173）：胜负 + 整队奖励 + 战报 + 确认领取 */}
          {isEnded ? (
            <div className="flex flex-col gap-2">
              <div
                data-testid="p7-seal-group-result"
                className={`flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border px-2.5 py-1.5 text-[13px] ${
                  winning
                    ? 'border-[#93ebd5]/40 bg-[#93ebd5]/10 text-[#93ebd5]'
                    : 'border-[#e05a47]/40 bg-[#e05a47]/10 text-[#f4b4a6]'
                }`}
              >
                <span className="font-semibold">{winning ? '讨伐胜利' : '讨伐失败'}</span>
                {detail.rewards.length > 0 ? (
                  <span className="text-[12px] text-[#fcf0cf]">
                    整队奖励：{detail.rewards.map(formatReward).join(' · ')}
                  </span>
                ) : (
                  <span className="text-[12px] text-[#d5dceb]/65">本阶段无可领取奖励</span>
                )}
              </div>

              {detail.reports.length > 0 ? (
                <div data-testid="p7-seal-group-reports" className="flex flex-col gap-1">
                  <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[#e8c982]">
                    <ScrollText size={13} aria-hidden="true" />
                    整队战报（{detail.reports.length} 份）
                  </div>
                  {detail.reports.map((report) => (
                    <div
                      key={report.playerId}
                      className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-lg border border-[rgba(236,217,173,0.16)] bg-[rgba(10,18,32,0.5)] px-2.5 py-1.5 text-[12px] text-[#d5dceb]/85"
                    >
                      <span>
                        {report.name} · 回合 {report.battleReport.rounds.length} · 总伤害{' '}
                        {formatNumber(report.battleReport.summary.playerTotalDamage)} ·{' '}
                        {report.battleReport.summary.winnerSide === 'PLAYER' ? '胜利' : '失败'}
                      </span>
                      <SecondaryActionButton
                        onClick={() => handleReplayReport(report.playerId)}
                        testId={`p7-seal-group-replay-${report.playerId}`}
                      >
                        重播战报
                      </SecondaryActionButton>
                    </div>
                  ))}
                </div>
              ) : null}

              <div className="flex flex-wrap items-center gap-2">
                {viewer?.isMember && viewer.canClaim ? (
                  <SecondaryActionButton
                    onClick={handleClaim}
                    busy={busyKey === 'reward'}
                    disabled={busyKey !== null}
                    tone="jade"
                    testId="p7-seal-group-claim-btn"
                  >
                    <Gift size={14} aria-hidden="true" />
                    确认领取奖励
                  </SecondaryActionButton>
                ) : null}
                {viewer?.isMember && viewer.rewardClaimed ? (
                  <span className="text-[12px] text-[#93ebd5]">本轮奖励已领取（每人限领一次）</span>
                ) : null}
                {viewer?.isMember && !viewer.rewardClaimed && !viewer.canClaim ? (
                  <span className="text-[12px] text-[#d5dceb]/60">本轮无可领取奖励</span>
                ) : null}
                {viewer?.isMember ? (
                  <SecondaryActionButton
                    onClick={handleLeave}
                    busy={busyKey === 'leave'}
                    disabled={busyKey !== null}
                    testId="p7-seal-group-leave-btn"
                  >
                    <DoorOpen size={14} aria-hidden="true" />
                    退出此队伍
                  </SecondaryActionButton>
                ) : (
                  <span className="text-[12px] text-[#d5dceb]/60">仅队伍成员可查看战报与领取奖励</span>
                )}
              </div>
              {lastClaim ? (
                <div className="rounded-lg border border-[#e8c982]/35 bg-[#e8c982]/10 px-2.5 py-1.5 text-[12px] text-[#fcf0cf]">
                  已领取：{lastClaim.map(formatReward).join(' · ')}
                </div>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : detailLoading ? (
        <div className="text-[12px] text-[#d5dceb]/70">正在加载封魔讨伐队伍…</div>
      ) : null}

      {/* 创建队伍 + 按队长 ID / 队伍 ID 加入 */}
      <section
        aria-label="创建封魔讨伐队伍"
        className={`${D9_GLASS_SURFACE} flex shrink-0 flex-col gap-2 rounded-[18px] p-3`}
      >
        <div className="flex items-center gap-2 text-[13px] font-semibold text-[#e8c982]">
          <Users size={14} aria-hidden="true" />
          创建封魔讨伐队伍（队长）
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SelectMenu
            testId="p7-seal-group-create-boss"
            ariaLabel="选择封魔首领"
            options={bossOptions}
            value={effectiveCreateBossId}
            onChange={setCreateBossId}
            placeholder="选择封魔首领"
            className="w-[240px] flex-none"
          />
          <SelectMenu
            testId="p7-seal-group-create-wave"
            ariaLabel="选择挑战阶段"
            options={waveOptions}
            value={String(createWaveIndex)}
            onChange={(next) => setCreateWaveIndex(parseSealWaveIndex(next))}
            className="w-[200px] flex-none"
          />
          <SecondaryActionButton
            onClick={handleCreate}
            busy={busyKey === 'create'}
            disabled={busyKey !== null || !effectiveCreateBossId}
            testId="p7-seal-group-create-btn"
          >
            创建队伍
          </SecondaryActionButton>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SealJoinInput value={joinInput} onChange={setJoinInput} disabled={busyKey !== null} />
          <SecondaryActionButton
            onClick={handleJoinByInput}
            busy={busyKey === 'join:input'}
            disabled={busyKey !== null}
            tone="jade"
            testId="p7-seal-group-join-input-btn"
          >
            <UserPlus size={14} aria-hidden="true" />
            加入队伍
          </SecondaryActionButton>
        </div>
      </section>

      {/* 封魔大厅消息（原版 SCSealDevilMessage_0x221） */}
      <section
        aria-label="封魔大厅消息"
        className={`${D9_GLASS_SURFACE} flex shrink-0 flex-col gap-2 rounded-[18px] p-3`}
      >
        <div className="flex items-center gap-2 text-[13px] font-semibold text-[#e8c982]">
          <Megaphone size={14} aria-hidden="true" />
          封魔大厅消息（{messages.length}）
        </div>
        <div data-testid="p7-seal-group-messages" className="flex flex-col gap-1">
          {messages.length === 0 ? (
            <div className="text-[12px] text-[#d5dceb]/65">暂无组队邀请消息，队长/队员可发布附近或全服邀请</div>
          ) : (
            [...messages]
              .reverse()
              .slice(0, 8)
              .map((message) => (
                <div
                  key={message.id}
                  data-testid={`p7-seal-group-message-${message.id}`}
                  className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-[rgba(236,217,173,0.16)] bg-[rgba(10,18,32,0.5)] px-2.5 py-1.5 text-[12px] text-[#d5dceb]/85"
                >
                  <span
                    className={`rounded border px-1 text-[12px] ${
                      message.scope === 'global'
                        ? 'border-[#e8c982]/50 text-[#e8c982]'
                        : 'border-[#93ebd5]/50 text-[#93ebd5]'
                    }`}
                  >
                    {SEAL_SCOPE_TEXT[message.scope]}
                  </span>
                  <span className="font-semibold text-[#f8f5ec]">{message.senderName}</span>
                  <span className="min-w-0 flex-1">{message.content}</span>
                </div>
              ))
          )}
        </div>
      </section>

      {/* 等待开战的队伍列表 */}
      <section
        aria-label="封魔讨伐队伍列表"
        className={`${D9_GLASS_SURFACE} flex shrink-0 flex-col gap-2 rounded-[18px] p-3`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] font-semibold text-[#e8c982]">
          <span>等待开战的队伍（{groups.length}）</span>
          <span className="text-[12px] font-normal text-[#d5dceb]/65">
            最多 4 人；队长发起整队讨伐
          </span>
        </div>
        <div data-testid="p7-seal-group-list" className="flex flex-col gap-1.5">
          {groups.length === 0 ? (
            <div className="text-[12px] text-[#d5dceb]/65">
              {listLoading
                ? '正在加载队伍列表…'
                : listError
                  ? '队伍列表加载失败，请点击刷新重试'
                  : '暂无等待开战的封魔队伍，创建一个吧'}
            </div>
          ) : (
            groups.map((group) => {
              const full = group.memberCount >= group.maxMembers;
              const highlighted = group.id === detailId;
              return (
                <article
                  key={group.id}
                  data-testid={`p7-seal-group-card-${group.id}`}
                  className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-lg border px-2.5 py-1.5 ${
                    highlighted
                      ? 'border-[#e8c982]/60 bg-[#e8c982]/10'
                      : 'border-[rgba(236,217,173,0.18)] bg-[rgba(10,18,32,0.45)]'
                  } ${D9_TRANSITION}`}
                >
                  <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px] text-[#d5dceb]/85">
                    <span className="text-[13px] font-semibold text-[#f8f5ec]">
                      {group.bossName} · {group.bossTitle}
                    </span>
                    <span>{group.waveName}</span>
                    <span className="tabular">
                      第 {group.stage} 象 · 第 {group.step} 步
                    </span>
                    <span className="tabular">队长 {group.leaderName}</span>
                    <span className="tabular">
                      {group.memberCount}/{group.maxMembers} 人
                    </span>
                  </div>
                  {group.isMember ? (
                    <SecondaryActionButton
                      onClick={() => handleEnterRoom(group.id)}
                      busy={busyKey === `enter:${group.id}`}
                      disabled={busyKey !== null}
                      tone="jade"
                      testId={`p7-seal-group-enter-${group.id}`}
                    >
                      {highlighted ? '当前队伍' : '进入队伍'}
                    </SecondaryActionButton>
                  ) : (
                    <SecondaryActionButton
                      onClick={() => handleJoin({ leaderId: group.leaderId }, `join:${group.leaderId}`)}
                      busy={busyKey === `join:${group.leaderId}`}
                      disabled={full || busyKey !== null}
                      tone="jade"
                      testId={`p7-seal-group-join-${group.leaderId}`}
                    >
                      加入
                    </SecondaryActionButton>
                  )}
                </article>
              );
            })
          )}
        </div>
      </section>
    </div>
  );
}
