import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Crown,
  Gift,
  LogOut,
  RefreshCw,
  Swords,
  Trophy,
  UserPlus,
  Users,
} from 'lucide-react';
import type {
  BattleReport,
  PlayerStateResponse,
  Reward,
  SealDevilBossView,
  SealDevilGroupDetail,
  SealDevilGroupStatus,
  SealDevilGroupSummary,
} from '@js/shared';
import { formatNumber, formatReward } from '../../../lib/format';
import { p7PveTowersApi } from '../../../net/p7-pve-towers-api';
import { useUiStore } from '../../../stores/ui-store';
import { FOCUS_RING } from '../../lib/styles';
import { SelectMenu, type SelectMenuOption } from '../../kit/SelectMenu';
import { ToggleSwitch } from '../../kit/ToggleSwitch';
import {
  D9_GLASS_SURFACE,
  D9_TRANSITION,
  SecondaryActionButton,
} from './pve-towers-parts';

/** 本地持久化「当前封魔房间 id」，刷新页面后可继续回到同一房间。 */
const SEAL_GROUP_STORAGE_KEY = 'p7-seal-devil-current-group-id';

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
    // 本地存储不可用时忽略（不影响房间功能）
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
  /** 参战/领奖后通知父面板静默刷新封魔状态（每日次数、累计伤害）。 */
  onStateRefresh?: () => void;
}

const GROUP_STATUS_TEXT: Record<SealDevilGroupStatus, string> = {
  waiting: '等待准备',
  ready: '全员就绪',
  fighting: '讨伐中',
  settled: '已结算',
};

const GROUP_STATUS_CLASS: Record<SealDevilGroupStatus, string> = {
  waiting: 'text-[#d5dceb]/80',
  ready: 'text-[#93ebd5]',
  fighting: 'text-[#e8c982]',
  settled: 'text-[#b395ff]',
};

const WAVE_OPTIONS: ReadonlyArray<{ waveIndex: 1 | 2 | 3; label: string }> = [
  { waveIndex: 1, label: '普通' },
  { waveIndex: 2, label: '精英' },
  { waveIndex: 3, label: '英雄' },
];

const INPUT_CLASS = `min-h-[44px] min-w-[160px] flex-1 rounded-lg border border-[rgba(236,217,173,0.32)] bg-[rgba(10,18,32,0.7)] px-3 text-[13px] text-[#f8f5ec] placeholder:text-[#d5dceb]/45 ${FOCUS_RING}`;

/** 封魔首领下拉选项：未解锁首领保留为 disabled（由服务端最终校验）。 */
export function buildSealBossOptions(bosses: readonly SealDevilBossView[]): SelectMenuOption[] {
  return bosses.map((boss) => ({
    value: boss.id,
    label: `${boss.name} · ${boss.bossName}`,
    description: `Lv.${boss.unlockLevel} 解锁`,
    disabled: !boss.unlocked,
  }));
}

/** 波次下拉选项（1 普通 / 2 精英 / 3 英雄）。 */
export function buildSealWaveOptions(): SelectMenuOption[] {
  return WAVE_OPTIONS.map((opt) => ({
    value: String(opt.waveIndex),
    label: `第 ${opt.waveIndex} 波 · ${opt.label}`,
  }));
}

export function parseSealWaveIndex(value: string): 1 | 2 | 3 {
  return Number(value) === 2 ? 2 : Number(value) === 3 ? 3 : 1;
}

function isJoinableStatus(status: SealDevilGroupStatus): boolean {
  return status === 'waiting' || status === 'ready';
}

/**
 * R3-B 36 封魔 · 多人组队开房协作面板。
 *
 * 状态机：waiting（等待全员准备）→ ready（全员就绪可开战）→ fighting（共享 Boss 血量累计伤害）
 * → settled（房主结算 / Boss 血量归零自动结算，按贡献排行发奖，每人限领一次）。
 * 所有扣次数、伤害演算与奖励发放均在权威服务端完成，本组件只做展示与意图发送。
 */
export function SealDevilGroupPanel({
  bosses,
  onPlayerState,
  onBattle,
  onStateRefresh,
}: SealDevilGroupPanelProps) {
  const pushToast = useUiStore((s) => s.pushToast);
  const bossOptions = useMemo(() => buildSealBossOptions(bosses), [bosses]);
  const waveOptions = useMemo(() => buildSealWaveOptions(), []);

  const [groups, setGroups] = useState<SealDevilGroupSummary[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState(false);
  const [detail, setDetail] = useState<SealDevilGroupDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [lastClaim, setLastClaim] = useState<{ rank: number; rewards: Reward[] } | null>(null);

  // 创建房间表单
  const firstUnlockedBoss = useMemo(
    () => bosses.find((b) => b.unlocked) ?? bosses[0],
    [bosses],
  );
  const [createBossId, setCreateBossId] = useState('');
  const [createWaveIndex, setCreateWaveIndex] = useState<1 | 2 | 3>(1);
  const [createIsPublic, setCreateIsPublic] = useState(true);
  const effectiveCreateBossId = createBossId || firstUnlockedBoss?.id || '';

  // 邀请码加入 / 房主直邀
  const [inviteCodeInput, setInviteCodeInput] = useState('');
  const [invitePlayerId, setInvitePlayerId] = useState('');

  // 房主设定挑战目标
  const [genBossId, setGenBossId] = useState('');
  const [genWaveIndex, setGenWaveIndex] = useState<1 | 2 | 3>(1);
  const [genIsPublic, setGenIsPublic] = useState(true);

  const loadList = useCallback(async () => {
    try {
      const res = await p7PveTowersApi.listSealDevilGroups();
      setGroups(res.groups);
      setListError(false);
      setListLoading(false);
    } catch {
      setListError(true);
      setListLoading(false);
    }
  }, []);

  const loadDetail = useCallback(async (groupId: string, options?: { silent?: boolean }) => {
    if (!options?.silent) setDetailLoading(true);
    try {
      const res = await p7PveTowersApi.getSealDevilGroup(groupId);
      setDetail(res.group);
    } catch {
      // 房间已解散 / 已过期 / 无权查看：回到未选房状态并停止轮询
      setDetail(null);
      setLastClaim(null);
      writeStoredGroupId(null);
    } finally {
      if (!options?.silent) setDetailLoading(false);
    }
  }, []);

  // 首次挂载：拉公开房间列表 + 恢复上次所在房间
  useEffect(() => {
    void loadList();
    const stored = readStoredGroupId();
    if (stored) void loadDetail(stored);
  }, [loadList, loadDetail]);

  // 轮询当前房间（未结算时每 3 秒刷新一次成员、准备状态、Boss 血量与贡献）
  const detailId = detail?.id ?? null;
  const detailStatus = detail?.status ?? null;
  useEffect(() => {
    if (!detailId || detailStatus === 'settled') return;
    const timer = window.setInterval(() => {
      void loadDetail(detailId, { silent: true });
    }, 3000);
    return () => window.clearInterval(timer);
  }, [detailId, detailStatus, loadDetail]);

  // 房主设定目标表单与当前房间同步
  const detailBossId = detail?.bossId ?? null;
  const detailWaveIndex = detail?.waveIndex ?? null;
  const detailIsPublic = detail?.isPublic ?? null;
  useEffect(() => {
    if (!detailBossId || detailWaveIndex === null || detailIsPublic === null) return;
    setGenBossId(detailBossId);
    setGenWaveIndex(detailWaveIndex === 2 ? 2 : detailWaveIndex === 3 ? 3 : 1);
    setGenIsPublic(detailIsPublic);
  }, [detailId, detailBossId, detailWaveIndex, detailIsPublic]);

  const adoptDetail = useCallback(
    (next: SealDevilGroupDetail) => {
      setDetail(next);
      setLastClaim(null);
      writeStoredGroupId(next.id);
      void loadList();
    },
    [loadList],
  );

  const run = useCallback(
    async (key: string, fn: () => Promise<void>) => {
      if (busyKey) return;
      setBusyKey(key);
      try {
        await fn();
      } catch {
        // apiRequest 已统一提示错误
      } finally {
        setBusyKey(null);
      }
    },
    [busyKey],
  );

  const handleRefresh = () => {
    void run('refresh', async () => {
      await loadList();
      if (detailId) await loadDetail(detailId, { silent: true });
    });
  };

  const handleCreate = () => {
    if (!effectiveCreateBossId) {
      pushToast({ tone: 'error', title: '暂无可挑战的封魔首领' });
      return;
    }
    const bossId = effectiveCreateBossId;
    void run('create', async () => {
      const res = await p7PveTowersApi.createSealDevilGroup({
        bossId,
        waveIndex: createWaveIndex,
        isPublic: createIsPublic,
      });
      adoptDetail(res.group);
      pushToast({
        tone: 'success',
        title: `已创建封魔房间 ${res.group.id}`,
        message: `${res.group.bossName} · ${res.group.waveName}（${res.group.isPublic ? '公开' : '私有'}），邀请队友准备后即可开战`,
      });
    });
  };

  const handleJoinById = (groupId: string) => {
    void run(`join:${groupId}`, async () => {
      const res = await p7PveTowersApi.joinSealDevilGroup({ groupId });
      adoptDetail(res.group);
      pushToast({
        tone: 'success',
        title: '已加入封魔房间',
        message: `${res.group.bossName} · ${res.group.waveName}`,
      });
    });
  };

  const handleJoinByCode = () => {
    const code = inviteCodeInput.trim().toUpperCase();
    if (code.length < 4) {
      pushToast({ tone: 'error', title: '请输入有效的邀请码', message: '邀请码为 4–16 位字母数字' });
      return;
    }
    void run('join:code', async () => {
      const res = await p7PveTowersApi.joinSealDevilGroup({ inviteCode: code });
      adoptDetail(res.group);
      setInviteCodeInput('');
      pushToast({
        tone: 'success',
        title: '已凭邀请码加入房间',
        message: `${res.group.bossName} · ${res.group.waveName}`,
      });
    });
  };

  const handleLeave = () => {
    if (!detailId) return;
    const groupId = detailId;
    void run('leave', async () => {
      const res = await p7PveTowersApi.leaveSealDevilGroup(groupId);
      setDetail(null);
      setLastClaim(null);
      writeStoredGroupId(null);
      pushToast({
        tone: 'info',
        title: res.disbanded ? '已离开，房间已解散' : '已离开封魔房间',
        message: res.disbanded ? '你是最后一名成员，房间已解散' : undefined,
      });
      await loadList();
    });
  };

  const handleReady = () => {
    if (!detailId || !detail) return;
    const groupId = detailId;
    const nextReady = !detail.viewer.ready;
    void run('ready', async () => {
      const res = await p7PveTowersApi.setSealDevilGroupReady(groupId, nextReady);
      setDetail(res.group);
      pushToast({
        tone: nextReady ? 'success' : 'info',
        title: nextReady ? '已准备就绪' : '已取消准备',
        message: res.group.status === 'ready' ? '全员已就绪，可以开战讨伐首领' : '等待其他队友准备',
      });
    });
  };

  const handleInvite = () => {
    if (!detailId) return;
    const groupId = detailId;
    const targetId = invitePlayerId.trim();
    void run('invite', async () => {
      const res = await p7PveTowersApi.inviteSealDevilGroup(groupId, targetId || undefined);
      if (targetId) {
        setInvitePlayerId('');
        await loadDetail(groupId, { silent: true });
        pushToast({
          tone: 'success',
          title: '邀请已发送',
          message: `已邀请玩家 ${targetId}，邀请码 ${res.inviteCode}`,
        });
      } else {
        setDetail((prev) =>
          prev ? { ...prev, inviteCode: res.inviteCode, invitedPlayerIds: res.invitedPlayerIds } : prev,
        );
        pushToast({
          tone: 'info',
          title: `房间邀请码：${res.inviteCode}`,
          message: '将邀请码发给队友即可加入',
        });
      }
    });
  };

  const handleSetGen = () => {
    if (!detailId) return;
    if (!genBossId) {
      pushToast({ tone: 'error', title: '请选择封魔首领' });
      return;
    }
    const groupId = detailId;
    void run('set-gen', async () => {
      const res = await p7PveTowersApi.setSealDevilGroupGen(groupId, {
        bossId: genBossId,
        waveIndex: genWaveIndex,
        isPublic: genIsPublic,
      });
      setLastClaim(null);
      setDetail(res.group);
      pushToast({
        tone: 'success',
        title: '挑战目标已更新',
        message: `${res.group.bossName} · ${res.group.waveName}，全员需重新准备`,
      });
    });
  };

  const handleFight = () => {
    if (!detailId) return;
    const groupId = detailId;
    void run('fight', async () => {
      const res = await p7PveTowersApi.fightSealDevilGroup(groupId);
      setDetail(res.group);
      onPlayerState(res.playerState);
      onStateRefresh?.();
      pushToast(
        res.bossDefeated
          ? { tone: 'reward', title: '封魔首领已被击败！', message: '本轮讨伐自动结算，快去领取名次奖励' }
          : {
              tone: 'success',
              title: `造成伤害 ${formatNumber(res.damageDealt)}`,
              message: `Boss 剩余血量 ${formatNumber(res.group.bossHp)} / ${formatNumber(res.group.bossMaxHp)}`,
            },
      );
      const wave = bosses
        .find((b) => b.id === res.group.bossId)
        ?.waves.find((w) => w.waveIndex === res.group.waveIndex);
      onBattle({
        battleReport: res.battleReport,
        bossId: res.group.bossId,
        bossName: res.group.bossName,
        bossTitle: res.group.bossTitle,
        waveName: res.group.waveName,
        difficulty: wave?.difficulty ?? 'NORMAL',
        rewards: res.rewards,
        won: res.won,
      });
    });
  };

  const handleSettle = () => {
    if (!detailId) return;
    const groupId = detailId;
    void run('settle', async () => {
      const res = await p7PveTowersApi.settleSealDevilGroup(groupId);
      setDetail(res.group);
      pushToast({
        tone: 'reward',
        title: '本轮讨伐已结算',
        message: '奖励按贡献排行发放，每人限领一次',
      });
    });
  };

  const handleClaim = () => {
    if (!detailId) return;
    const groupId = detailId;
    void run('claim', async () => {
      const res = await p7PveTowersApi.claimSealDevilGroup(groupId);
      setDetail(res.group);
      setLastClaim({ rank: res.rank, rewards: res.rewards });
      onPlayerState(res.playerState);
      onStateRefresh?.();
      pushToast({
        tone: 'reward',
        title: `已领取第 ${res.rank} 名封魔奖励`,
        message: res.rewards.map(formatReward).join(' · '),
      });
    });
  };

  const status: SealDevilGroupStatus | null = detail?.status ?? null;
  const viewer = detail?.viewer ?? null;
  const canToggleReady = !!detail && !!viewer?.isMember && (status === 'waiting' || status === 'ready');
  const canFight = !!detail && !!viewer?.isMember && (status === 'ready' || status === 'fighting');
  const canSettle = !!detail && !!viewer?.isHost && status === 'fighting' && detail.totalDamage > 0;
  const canManage = !!detail && !!viewer?.isHost && status === 'waiting';
  const canLeave = !!viewer?.isMember && (status === 'waiting' || status === 'ready');
  const hpPct =
    detail && detail.bossMaxHp > 0
      ? Math.max(0, Math.min(100, Math.round((detail.bossHp / detail.bossMaxHp) * 100)))
      : 0;

  return (
    <div
      data-testid="p7-seal-group-panel"
      className="scrollbar-none flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pr-0.5"
    >
      {/* 顶栏：标题 + 刷新 */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px] text-[#d5dceb]">
          <span className="font-display text-[16px] font-semibold text-[#fcf0cf]">36 封魔 · 组队讨伐</span>
          <span className="text-[#d5dceb]/70">
            最多 4 人协作，伤害累计共享 Boss 血量，结算按贡献排行发奖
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

      {/* 当前房间 */}
      {detail ? (
        <section
          data-testid="p7-seal-group-detail"
          aria-label="当前封魔房间"
          className={`${D9_GLASS_SURFACE} flex shrink-0 flex-col gap-2 rounded-[18px] p-3`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px] text-[#d5dceb]/85">
              <span className="text-[14px] font-semibold text-[#fcf0cf]">
                {detail.bossName} · {detail.bossTitle}
              </span>
              <span>{detail.waveName}</span>
              <span className={`font-semibold ${GROUP_STATUS_CLASS[detail.status]}`}>
                {GROUP_STATUS_TEXT[detail.status]}
              </span>
              <span>{detail.isPublic ? '公开房间' : '私有房间'}</span>
              <span className="tabular">
                人数 {detail.memberCount}/{detail.maxMembers}
              </span>
            </div>
            {detail.inviteCode ? (
              <span className="tabular rounded-md border border-[rgba(236,217,173,0.3)] px-2 py-1 text-[12px] text-[#e8c982]">
                邀请码 {detail.inviteCode}
              </span>
            ) : null}
          </div>

          {/* 共享 Boss 血条 */}
          <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[12px] tabular-nums text-[#d5dceb]/85">
              <span>
                Boss 血量 {formatNumber(detail.bossHp)} / {formatNumber(detail.bossMaxHp)}
              </span>
              <span>全队累计伤害 {formatNumber(detail.totalDamage)}</span>
            </div>
            <div
              role="progressbar"
              aria-label="封魔 Boss 血量"
              aria-valuemin={0}
              aria-valuemax={detail.bossMaxHp}
              aria-valuenow={detail.bossHp}
              className="h-2 w-full overflow-hidden rounded-full bg-ink-950/70"
            >
              <div
                className="h-full rounded-full bg-[#e05a47]"
                style={{ width: `${hpPct}%` }}
              />
            </div>
          </div>

          {/* 房主工具：邀请 + 设定挑战目标 */}
          {canManage ? (
            <div className="flex flex-col gap-1.5 rounded-lg border border-[rgba(236,217,173,0.2)] bg-[rgba(10,18,32,0.45)] p-2">
              <div className="text-[12px] font-semibold text-[#e8c982]">房主操作 · 邀请队友 / 设定挑战目标</div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  data-testid="p7-seal-group-invite-input"
                  value={invitePlayerId}
                  onChange={(e) => setInvitePlayerId(e.target.value)}
                  placeholder="直邀玩家 ID（留空则生成/刷新邀请码）"
                  className={INPUT_CLASS}
                />
                <SecondaryActionButton
                  onClick={handleInvite}
                  busy={busyKey === 'invite'}
                  disabled={busyKey !== null}
                  testId="p7-seal-group-invite-btn"
                >
                  <UserPlus size={14} aria-hidden="true" />
                  邀请 / 邀请码
                </SecondaryActionButton>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <SelectMenu
                  testId="p7-seal-group-gen-boss"
                  ariaLabel="设定目标首领"
                  options={bossOptions}
                  value={genBossId}
                  onChange={setGenBossId}
                  placeholder="选择目标首领"
                  className="w-[220px] flex-none"
                />
                <SelectMenu
                  testId="p7-seal-group-gen-wave"
                  ariaLabel="设定目标波次"
                  options={waveOptions}
                  value={String(genWaveIndex)}
                  onChange={(next) => setGenWaveIndex(parseSealWaveIndex(next))}
                  className="w-[150px] flex-none"
                />
                <div data-testid="p7-seal-group-gen-public" className="w-[128px] shrink-0">
                  <ToggleSwitch
                    checked={genIsPublic}
                    onCheckedChange={setGenIsPublic}
                    label="公开"
                  />
                </div>
                <SecondaryActionButton
                  onClick={handleSetGen}
                  busy={busyKey === 'set-gen'}
                  disabled={busyKey !== null || !genBossId}
                  testId="p7-seal-group-gen-btn"
                >
                  设定挑战目标
                </SecondaryActionButton>
              </div>
            </div>
          ) : null}

          {detail.status === 'settled' ? (
            <div className="text-[12px] font-semibold text-[#e8c982]">
              结算排行 · 按贡献名次发奖，每人限领一次
            </div>
          ) : detail.status === 'fighting' ? (
            <div className="text-[12px] text-[#d5dceb]/75">
              讨伐进行中：队员可继续参战累计伤害；Boss 血量归零自动结算，或由房主提前结算本轮。
            </div>
          ) : detail.status === 'ready' ? (
            <div className="text-[12px] text-[#93ebd5]">全员已准备就绪，任意队员点击「讨伐首领」即可开战。</div>
          ) : detail.memberCount > 1 ? (
            <div className="text-[12px] text-[#d5dceb]/75">等待所有队员准备就绪后可开战。</div>
          ) : (
            <div className="text-[12px] text-[#d5dceb]/75">
              单人也能开战（等价原单人封魔玩法）：准备就绪后即可讨伐。
            </div>
          )}

          {/* 成员 / 结算排行 */}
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
                    {member.rank !== null ? (
                      <span className="tabular font-semibold text-[#e8c982]">#{member.rank}</span>
                    ) : null}
                    <span className={`truncate font-semibold ${isSelf ? 'text-[#fcf0cf]' : 'text-[#f8f5ec]'}`}>
                      {member.playerName}
                    </span>
                    {member.isHost ? (
                      <span className="inline-flex items-center gap-1 text-[12px] text-[#e8c982]">
                        <Crown size={12} aria-hidden="true" />
                        房主
                      </span>
                    ) : null}
                    {isSelf ? <span className="text-[12px] text-[#93ebd5]">（我）</span> : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] tabular-nums text-[#d5dceb]/85">
                    {detail.status === 'waiting' || detail.status === 'ready' ? (
                      <span className={member.ready ? 'text-[#93ebd5]' : 'text-[#d5dceb]/60'}>
                        {member.ready ? '已准备' : '未准备'}
                      </span>
                    ) : (
                      <>
                        <span>伤害 {formatNumber(member.damageTotal)}</span>
                        <span>出战 {member.fightsCount} 次</span>
                        {detail.status === 'settled' && member.rank !== null ? (
                          <span>贡献 {formatNumber(member.contribution)}</span>
                        ) : null}
                        {detail.status === 'settled' && member.rank !== null ? (
                          member.rewardClaimed ? (
                            <span className="text-[#93ebd5]">已领奖</span>
                          ) : member.canClaim ? (
                            <span className="text-[#e8c982]">待领取</span>
                          ) : (
                            <span className="text-[#d5dceb]/50">无奖励</span>
                          )
                        ) : null}
                        {detail.status === 'settled' && member.rank === null ? (
                          <span className="text-[#d5dceb]/55">未参与讨伐</span>
                        ) : null}
                      </>
                    )}
                  </div>
                  {detail.status === 'settled' && member.rank !== null && member.rewards.length > 0 && !member.rewardClaimed ? (
                    <div className="w-full text-[12px] text-[#d5dceb]/75">
                      奖励预览：{member.rewards.map(formatReward).join(' · ')}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>

          {lastClaim ? (
            <div className="rounded-lg border border-[#e8c982]/35 bg-[#e8c982]/10 px-2.5 py-1.5 text-[12px] text-[#fcf0cf]">
              已领取第 {lastClaim.rank} 名奖励：{lastClaim.rewards.map(formatReward).join(' · ')}
            </div>
          ) : null}

          {/* 操作区 */}
          <div className="flex flex-wrap items-center gap-2">
            {viewer?.isMember ? (
              <>
                {canToggleReady ? (
                  <SecondaryActionButton
                    onClick={handleReady}
                    busy={busyKey === 'ready'}
                    disabled={busyKey !== null}
                    tone={viewer.ready ? 'gold' : 'jade'}
                    testId="p7-seal-group-ready-btn"
                  >
                    {viewer.ready ? '取消准备' : '准备就绪'}
                  </SecondaryActionButton>
                ) : null}
                <SecondaryActionButton
                  onClick={handleFight}
                  busy={busyKey === 'fight'}
                  disabled={!canFight || busyKey !== null}
                  tone="jade"
                  testId="p7-seal-group-fight-btn"
                >
                  <Swords size={14} aria-hidden="true" />
                  {status === 'ready' ? '讨伐首领' : '继续讨伐'}
                </SecondaryActionButton>
                {canSettle ? (
                  <SecondaryActionButton
                    onClick={handleSettle}
                    busy={busyKey === 'settle'}
                    disabled={busyKey !== null}
                    testId="p7-seal-group-settle-btn"
                  >
                    <Trophy size={14} aria-hidden="true" />
                    结算本轮
                  </SecondaryActionButton>
                ) : null}
                {status === 'settled' && viewer.canClaim ? (
                  <SecondaryActionButton
                    onClick={handleClaim}
                    busy={busyKey === 'claim'}
                    disabled={busyKey !== null}
                    tone="jade"
                    testId="p7-seal-group-claim-btn"
                  >
                    <Gift size={14} aria-hidden="true" />
                    领取第 {viewer.rank ?? '-'} 名奖励
                  </SecondaryActionButton>
                ) : null}
                {status === 'settled' && viewer.rewardClaimed ? (
                  <span className="text-[12px] text-[#93ebd5]">本轮奖励已领取</span>
                ) : null}
                {canLeave ? (
                  <SecondaryActionButton
                    onClick={handleLeave}
                    busy={busyKey === 'leave'}
                    disabled={busyKey !== null}
                    testId="p7-seal-group-leave-btn"
                  >
                    <LogOut size={14} aria-hidden="true" />
                    离开房间
                  </SecondaryActionButton>
                ) : null}
              </>
            ) : (
              <SecondaryActionButton
                onClick={() => handleJoinById(detail.id)}
                busy={busyKey === `join:${detail.id}`}
                disabled={
                  !isJoinableStatus(detail.status) ||
                  detail.memberCount >= detail.maxMembers ||
                  busyKey !== null
                }
                tone="jade"
                testId="p7-seal-group-join-current-btn"
              >
                <Users size={14} aria-hidden="true" />
                加入此房间
              </SecondaryActionButton>
            )}
          </div>
        </section>
      ) : detailLoading ? (
        <div className="text-[12px] text-[#d5dceb]/70">正在加载封魔房间…</div>
      ) : null}

      {/* 创建房间 + 邀请码加入 */}
      <section
        aria-label="创建封魔房间"
        className={`${D9_GLASS_SURFACE} flex shrink-0 flex-col gap-2 rounded-[18px] p-3`}
      >
        <div className="flex items-center gap-2 text-[13px] font-semibold text-[#e8c982]">
          <Users size={14} aria-hidden="true" />
          创建封魔房间
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SelectMenu
            testId="p7-seal-group-create-boss"
            ariaLabel="选择封魔首领"
            options={bossOptions}
            value={effectiveCreateBossId}
            onChange={setCreateBossId}
            placeholder="选择封魔首领"
            className="w-[220px] flex-none"
          />
          <SelectMenu
            testId="p7-seal-group-create-wave"
            ariaLabel="选择目标波次"
            options={waveOptions}
            value={String(createWaveIndex)}
            onChange={(next) => setCreateWaveIndex(parseSealWaveIndex(next))}
            className="w-[150px] flex-none"
          />
          <div data-testid="p7-seal-group-create-public" className="w-[132px] shrink-0">
            <ToggleSwitch
              checked={createIsPublic}
              onCheckedChange={setCreateIsPublic}
              label="公开房间"
            />
          </div>
          <SecondaryActionButton
            onClick={handleCreate}
            busy={busyKey === 'create'}
            disabled={busyKey !== null || !effectiveCreateBossId}
            testId="p7-seal-group-create-btn"
          >
            创建房间
          </SecondaryActionButton>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            data-testid="p7-seal-group-code-input"
            value={inviteCodeInput}
            onChange={(e) => setInviteCodeInput(e.target.value)}
            placeholder="输入邀请码加入房间"
            className={INPUT_CLASS}
          />
          <SecondaryActionButton
            onClick={handleJoinByCode}
            busy={busyKey === 'join:code'}
            disabled={busyKey !== null}
            tone="jade"
            testId="p7-seal-group-join-code-btn"
          >
            凭邀请码加入
          </SecondaryActionButton>
        </div>
      </section>

      {/* 公开房间列表 */}
      <section
        aria-label="公开封魔房间列表"
        className={`${D9_GLASS_SURFACE} flex shrink-0 flex-col gap-2 rounded-[18px] p-3`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] font-semibold text-[#e8c982]">
          <span>公开房间（{groups.length}）</span>
          <span className="text-[12px] font-normal text-[#d5dceb]/65">
            创建或加入房间，与队友共同讨伐封魔首领
          </span>
        </div>
        <div data-testid="p7-seal-group-list" className="flex flex-col gap-1.5">
          {groups.length === 0 ? (
            <div className="text-[12px] text-[#d5dceb]/65">
              {listLoading
                ? '正在加载房间列表…'
                : listError
                  ? '房间列表加载失败，请点击刷新重试'
                  : '暂无可加入的公开房间，创建一个吧'}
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
                    <span className="tabular">房主 {group.hostName}</span>
                    <span className="tabular">
                      {group.memberCount}/{group.maxMembers} 人
                    </span>
                    <span className={`font-semibold ${GROUP_STATUS_CLASS[group.status]}`}>
                      {GROUP_STATUS_TEXT[group.status]}
                    </span>
                  </div>
                  {group.isMember ? (
                    <span className="text-[12px] text-[#93ebd5]">
                      {highlighted ? '当前房间' : '已加入'}
                    </span>
                  ) : (
                    <SecondaryActionButton
                      onClick={() => handleJoinById(group.id)}
                      busy={busyKey === `join:${group.id}`}
                      disabled={full || !isJoinableStatus(group.status) || busyKey !== null}
                      tone="jade"
                      testId={`p7-seal-group-join-${group.id}`}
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
