/**
 * Wave 6C · T6C-3 主城清剿怪物面板。
 *
 * 设计要点：
 * - 纯展示 + 远端动作：全部数值（怪物状态、血量、奖励、剩余协助次数、下次刷新时间）以服务端响应为准；
 * - 数据注入：`api` / `initialState` / `initialError` / `friends` / `initialFriendView` / `replay` 均可注入，
 *   既可由主城 3D 场景内嵌挂载，也可由 ModalHost 注册打开，也便于无 jsdom 环境的 SSR 单测；
 * - 3D 战报回放：默认经 `openReportReplay(..., { source: 'city' })` 复用既有观战/回放管线，不新造渲染器；
 * - WebView110 兼容：无表格标签、无 oklch 色值、触控目标 ≥44px、文本 `min-w-0 break-words` 不溢出。
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  BattleReport,
  CapitalFriendMonstersResponse,
  CapitalMonster,
  CapitalMonstersResponse,
  Reward,
} from '@js/shared';
import { formatCountdown, formatNumber, formatRewards } from '../../../lib/format';
import { capitalMonstersApi, type CapitalMonstersApi } from '../../../net/capital-monsters-api';
import { wp15SocialApi } from '../../../net/wp15-social-api';
import { SealButton } from '../../kit';
import { openReportReplay } from '../wp15/Wp15Shared';

/* --------------------------------- 类型 --------------------------------- */

/** 好友摘要（来自社交关系接口或注入） */
export interface CapitalFriendSummary {
  id: string;
  name: string;
  level?: number;
  combatPower?: number;
}

/** 一次战斗/协助讨伐的战报回放入参（交给 replay 注入函数） */
export interface CapitalMonsterReplayPayload {
  report: BattleReport;
  won: boolean;
  title: string;
  opponentName: string;
  rewards: readonly Reward[];
}

export type MonsterNoticeTone = 'ok' | 'warn' | 'error';

export interface MonsterNotice {
  tone: MonsterNoticeTone;
  text: string;
}

export interface CapitalMonstersPanelProps {
  /** REST 实现，默认走 `capitalMonstersApi` */
  api?: CapitalMonstersApi;
  /** 预置名单（单测/SSR 用）；传入后跳过挂载时的自动加载 */
  initialState?: CapitalMonstersResponse | null;
  /** 预置首屏错误 */
  initialError?: string | null;
  /** 注入好友列表；传入后不再自动拉取社交关系 */
  friends?: readonly CapitalFriendSummary[];
  /** 好友列表加载器，默认消费 `wp15SocialApi.socialRelations()` */
  loadFriends?: () => Promise<readonly CapitalFriendSummary[]>;
  /** 预置好友主城怪物视图（单测用） */
  initialFriendView?: CapitalFriendMonstersResponse | null;
  /** 直接定位到某个好友的协助视图（好友面板「助战」入口传入）；列表就绪后自动拉取该好友怪物 */
  initialFriendId?: string | null;
  /** 3D 战报回放打开函数；默认 `openReportReplay(source: 'city')` */
  replay?: (payload: CapitalMonsterReplayPayload) => void;
  /** 本人怪物列表变化后回调（供主城 3D 场景同步怪物标记） */
  onChanged?: (monsters: readonly CapitalMonster[]) => void;
  /** 关闭入口；由 ModalHost 或主城场景注入 */
  onClose?: () => void;
}

/* ------------------------------- 常量与纯函数 ------------------------------- */

const CARD = 'rounded-2xl border border-gold-300/22 bg-ink-950/48 p-3 backdrop-blur-md';
const SUB_CARD = 'rounded-xl border border-gold-300/25 bg-ink-900/55 p-2.5';
const PILL = 'inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap';
const NOTICE_BASE = 'mt-3 rounded-xl border px-3 py-2 text-[12px] leading-relaxed break-words';

/** 怪物状态文案（与 shared CapitalMonsterStatusSchema 一一对应） */
// ref: packages/shared/src/schemas/wave6c-capital-monsters.schema.ts:18 CapitalMonsterStatusSchema
export const MONSTER_STATUS_LABEL: Record<CapitalMonster['status'], string> = {
  active: '存活',
  defeated: '已击败 · 待清剿',
  cleared: '已清剿',
};

// ref: packages/shared/src/schemas/wave6c-capital-monsters.schema.ts:7 status 流转语义
const MONSTER_STATUS_PILL: Record<CapitalMonster['status'], string> = {
  active: 'border-rose-400/45 bg-rose-500/14 text-rose-100',
  defeated: 'border-gold-300/45 bg-gold-300/14 text-gold-100',
  cleared: 'border-white/12 bg-white/[0.05] text-mist-300',
};

/** 存活怪物才可发起挑战；已击败/已清剿不可重复挑战 */
// ref: apps/server/src/services/wave6c-capital-monsters.ts:608-613 归属与状态校验
export function canBattleMonster(monster: CapitalMonster): boolean {
  return monster.status === 'active';
}

/** 已击败（未清剿）才可由房主清剿领奖 */
// ref: apps/server/src/services/wave6c-capital-monsters.ts:669-679 幂等与未击败拒绝
export function canClearMonster(monster: CapitalMonster): boolean {
  return monster.status === 'defeated';
}

/**
 * 好友协助：怪物存活即可协助；超过每日 5 次奖励上限后仍可击杀怪物，只是不再获得奖励。
 * ref: 原版 Source/BuildingMonsterScript.cs 0x4C1 BattleEnd；texts.json 20186「协助击杀已达5次，不再获得奖励」
 */
export function canAssistMonster(monster: CapitalMonster, _remainingAssists: number): boolean {
  return monster.status === 'active';
}

export function monsterStatusLabel(status: CapitalMonster['status']): string {
  return MONSTER_STATUS_LABEL[status];
}

/** 坐标显示（最多两位小数，避免浮点噪声撑破卡片） */
export function formatMonsterCoords(monster: Pick<CapitalMonster, 'position'>): string {
  const round2 = (value: number): string =>
    Number.isFinite(value) ? String(Math.round(value * 100) / 100) : '0';
  return `(${round2(monster.position.x)}, ${round2(monster.position.z)})`;
}

export function monsterErrorText(error: unknown): string {
  if (error instanceof Error && error.message.trim().length > 0) return error.message;
  if (typeof error === 'string' && error.trim().length > 0) return error;
  return '请求失败，请稍后重试';
}

/** 默认好友列表：复用社交关系接口的 friends 字段 */
export async function loadSocialFriends(): Promise<readonly CapitalFriendSummary[]> {
  const res = await wp15SocialApi.socialRelations();
  return res.friends.map((friend) => ({
    id: friend.id,
    name: friend.name,
    level: friend.level,
    combatPower: friend.combatPower,
  }));
}

/** 默认 3D 战报回放：复用既有观战管线（source = 'city' 主城巡查权威战报回放） */
export function defaultMonsterReplay(payload: CapitalMonsterReplayPayload): void {
  try {
    openReportReplay(payload.report, {
      won: payload.won,
      title: payload.title,
      opponentName: payload.opponentName,
      source: 'city',
      chapterName: '主城清剿',
      rewards: payload.rewards,
    });
  } catch {
    // 回放层不可用（例如独立挂载未进入主城场景）时忽略，不阻断战斗结果展示
  }
}

function assistHintFor(monster: CapitalMonster, remaining: number): string {
  if (monster.status === 'cleared') return '好友已清剿该怪物';
  if (monster.status === 'defeated') return '该怪物已被击败，等候房主清剿';
  if (remaining <= 0) return '协助击杀已达5次，仍可协助击杀但不再获得奖励';
  return `协助击杀后奖励归你，今日还可协助 ${remaining} 次`;
}

function assistLabelFor(monster: CapitalMonster, remaining: number): string {
  if (monster.status === 'cleared') return '已清剿';
  if (monster.status === 'defeated') return '已击败';
  if (remaining <= 0) return '协助击杀（无奖励）';
  return '协助讨伐';
}

/* --------------------------------- 子组件 --------------------------------- */

function PanelHeader({ onClose }: { onClose?: () => void }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0 flex-1">
        <h2 className="break-words text-[16px] font-bold text-gold-100">主城清剿怪物</h2>
        <p className="mt-1 text-[12px] leading-snug text-mist-300">
          打探浮空岛上的妖怪盘踞点，击败后清剿领奖；也可前往好友主城协助讨伐。
        </p>
      </div>
      {onClose ? (
        <SealButton
          variant="ghost"
          className="shrink-0 px-3"
          onClick={onClose}
          data-testid="capital-monsters-close"
          aria-label="关闭主城怪物面板"
        >
          关闭
        </SealButton>
      ) : null}
    </div>
  );
}

function StatBox({ label, value, testId }: { label: string; value: string; testId: string }) {
  return (
    <div className="min-w-0 rounded-xl border border-white/10 bg-white/[0.03] px-2 py-2 text-center">
      <div className="text-[11px] text-mist-300">{label}</div>
      <div className="mt-0.5 break-all text-[13px] font-bold text-gold-100 tabular-nums" data-testid={testId}>
        {value}
      </div>
    </div>
  );
}

interface SelfMonsterCardProps {
  monster: CapitalMonster;
  anyBusy: boolean;
  battleBusy: boolean;
  clearBusy: boolean;
  onBattle: () => void;
  onClear: () => void;
}

function MonsterHead({
  monster,
  testIdPrefix,
}: {
  monster: CapitalMonster;
  testIdPrefix: string;
}) {
  const hpPercent =
    monster.maxHp > 0 ? Math.max(0, Math.min(100, Math.round((monster.hp / monster.maxHp) * 100))) : 0;
  const clearedText =
    monster.clearedAt !== null && monster.clearedAt > 0
      ? ` · 清剿于 ${new Date(monster.clearedAt).toLocaleTimeString('zh-CN', { hour12: false })}`
      : '';
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <h4 className="break-words text-[14px] font-bold text-gold-100">
            {monster.typeName}
            <span className="ml-1.5 text-[11px] font-normal text-mist-400">
              刷新点 #{monster.spawnId}
            </span>
          </h4>
          <p className="mt-0.5 break-words text-[11px] leading-snug text-mist-300">
            区域 {monster.areaId} · 坐标 {formatMonsterCoords(monster)}
            <span className="ml-1.5">模型 {monster.modelName}</span>
          </p>
        </div>
        <span
          className={`${PILL} ${MONSTER_STATUS_PILL[monster.status]}`}
          data-testid={`${testIdPrefix}-status-${monster.id}`}
        >
          {MONSTER_STATUS_LABEL[monster.status]}
        </span>
      </div>

      <div className="mt-2">
        <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-mist-300">
          <span className="tabular-nums" data-testid={`${testIdPrefix}-hp-${monster.id}`}>
            气血 {formatNumber(monster.hp)} / {formatNumber(monster.maxHp)}
          </span>
          <span className="text-gold-200/90">奖励倍率 {monster.bonusRatio}%</span>
        </div>
        <div className="mt-1 h-2.5 w-full overflow-hidden rounded-full border border-white/10 bg-ink-900/80">
          <div
            className="h-full rounded-full bg-gradient-to-r from-rose-500/80 via-rose-400/85 to-gold-300/90"
            style={{ width: `${hpPercent}%` }}
          />
        </div>
      </div>

      <p
        className="mt-2 break-words text-[12px] leading-snug text-jade-100"
        data-testid={`${testIdPrefix}-rewards-${monster.id}`}
      >
        清剿奖励：{formatRewards(monster.rewards)}
      </p>
      {clearedText ? (
        <p className="mt-0.5 break-words text-[11px] text-mist-400">{clearedText.slice(3)}</p>
      ) : null}
    </>
  );
}

function SelfMonsterCard({
  monster,
  anyBusy,
  battleBusy,
  clearBusy,
  onBattle,
  onClear,
}: SelfMonsterCardProps) {
  const battleDisabled = !canBattleMonster(monster) || anyBusy;
  const clearDisabled = !canClearMonster(monster) || anyBusy;
  const battleLabel = monster.status === 'active' ? '挑战' : monster.status === 'defeated' ? '已击败' : '已清剿';
  const clearLabel =
    monster.status === 'cleared'
      ? '已清剿'
      : monster.status === 'defeated'
        ? '清剿领奖'
        : '清剿（需先击败）';
  const battleHint =
    monster.status === 'active'
      ? '挑战由服务端权威演算，胜利后转为「已击败」'
      : monster.status === 'defeated'
        ? '已击败，直接清剿领奖即可'
        : '本周期已清剿，等待下次刷新';
  const clearHint =
    monster.status === 'defeated'
      ? '同周期重复清剿不重复发奖'
      : monster.status === 'cleared'
        ? '本周期奖励已领取'
        : '击败怪物后才可清剿领奖';

  return (
    <div className={SUB_CARD} data-testid={`monster-card-${monster.id}`}>
      <MonsterHead monster={monster} testIdPrefix="monster" />
      <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div className="min-w-0">
          <SealButton
            variant="primary"
            className="w-full px-3"
            onClick={onBattle}
            disabled={battleDisabled}
            loading={battleBusy}
            loadingLabel="挑战中…"
            data-testid={`monster-battle-${monster.id}`}
          >
            {battleLabel}
          </SealButton>
          <p className="mt-1 break-words text-[11px] leading-snug text-mist-400">{battleHint}</p>
        </div>
        <div className="min-w-0">
          <SealButton
            variant="secondary"
            className="w-full px-3"
            onClick={onClear}
            disabled={clearDisabled}
            loading={clearBusy}
            loadingLabel="清剿中…"
            data-testid={`monster-clear-${monster.id}`}
          >
            {clearLabel}
          </SealButton>
          <p className="mt-1 break-words text-[11px] leading-snug text-mist-400">{clearHint}</p>
        </div>
      </div>
    </div>
  );
}

interface AssistMonsterCardProps {
  monster: CapitalMonster;
  remaining: number;
  anyBusy: boolean;
  assistBusy: boolean;
  onAssist: () => void;
}

function AssistMonsterCard({
  monster,
  remaining,
  anyBusy,
  assistBusy,
  onAssist,
}: AssistMonsterCardProps) {
  const disabled = !canAssistMonster(monster, remaining) || anyBusy;
  return (
    <div className={SUB_CARD} data-testid={`friend-monster-card-${monster.id}`}>
      <MonsterHead monster={monster} testIdPrefix="friend-monster" />
      <div className="mt-2.5">
        <SealButton
          variant="primary"
          className="w-full px-3"
          onClick={onAssist}
          disabled={disabled}
          loading={assistBusy}
          loadingLabel="协助中…"
          data-testid={`monster-assist-${monster.id}`}
        >
          {assistLabelFor(monster, remaining)}
        </SealButton>
        <p className="mt-1 break-words text-[11px] leading-snug text-mist-400">
          {assistHintFor(monster, remaining)}
        </p>
      </div>
    </div>
  );
}

/* --------------------------------- 主组件 --------------------------------- */

export function CapitalMonstersPanel({
  api = capitalMonstersApi,
  initialState,
  initialError = null,
  friends,
  loadFriends = loadSocialFriends,
  initialFriendView = null,
  initialFriendId = null,
  replay = defaultMonsterReplay,
  onChanged,
  onClose,
}: CapitalMonstersPanelProps = {}) {
  const [state, setState] = useState<CapitalMonstersResponse | null>(initialState ?? null);
  const [loading, setLoading] = useState(initialState === undefined);
  const [error, setError] = useState<string | null>(initialError);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<MonsterNotice | null>(null);
  const [lastReplay, setLastReplay] = useState<CapitalMonsterReplayPayload | null>(null);
  const [now, setNow] = useState<number>(() => Date.now());

  const aliveRef = useRef(true);
  const inFlightRef = useRef<string | null>(null);
  const onChangedRef = useRef(onChanged);
  onChangedRef.current = onChanged;
  const loadFriendsRef = useRef(loadFriends);
  loadFriendsRef.current = loadFriends;

  // 好友协助状态
  const [loadedFriends, setLoadedFriends] = useState<readonly CapitalFriendSummary[] | null>(null);
  const [friendsLoading, setFriendsLoading] = useState(false);
  const [friendsError, setFriendsError] = useState<string | null>(null);
  const [friendReloadNonce, setFriendReloadNonce] = useState(0);
  const [selectedFriendId, setSelectedFriendId] = useState<string | null>(
    initialFriendView?.friendId ?? initialFriendId ?? null,
  );
  const [friendView, setFriendView] = useState<CapitalFriendMonstersResponse | null>(
    initialFriendView,
  );
  const [friendViewError, setFriendViewError] = useState<string | null>(null);
  const [friendViewLoading, setFriendViewLoading] = useState(false);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  // 倒计时秒表：仅在面板挂载期间每秒刷新一次文本，不参与 3D 帧循环
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const skipInitialLoad = initialState !== undefined;
  useEffect(() => {
    if (skipInitialLoad) return undefined;
    let cancelled = false;
    setLoading(true);
    setError(null);
    void (async () => {
      try {
        const res = await api.list();
        if (cancelled) return;
        setState(res);
        onChangedRef.current?.(res.monsters);
      } catch (err) {
        if (!cancelled) setError(monsterErrorText(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [api, skipInitialLoad, reloadNonce]);

  const skipFriendsLoad = friends !== undefined || initialFriendView !== null;
  useEffect(() => {
    if (skipFriendsLoad) return undefined;
    let cancelled = false;
    setFriendsLoading(true);
    setFriendsError(null);
    void (async () => {
      try {
        const list = await loadFriendsRef.current();
        if (!cancelled) setLoadedFriends(list);
      } catch (err) {
        if (!cancelled) setFriendsError(monsterErrorText(err));
      } finally {
        if (!cancelled) setFriendsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [skipFriendsLoad, friendReloadNonce]);

  const friendList: readonly CapitalFriendSummary[] | null = useMemo(() => {
    if (friends !== undefined) return friends;
    if (loadedFriends !== null) return loadedFriends;
    if (initialFriendView) {
      return [{ id: initialFriendView.friendId, name: initialFriendView.friendName }];
    }
    return null;
  }, [friends, loadedFriends, initialFriendView]);

  const effectiveFriendId = useMemo(() => {
    if (!friendList || friendList.length === 0) return null;
    if (selectedFriendId && friendList.some((friend) => friend.id === selectedFriendId)) {
      return selectedFriendId;
    }
    return friendList[0]?.id ?? null;
  }, [friendList, selectedFriendId]);

  const activeFriendView = useMemo(() => {
    if (!friendView || !effectiveFriendId) return null;
    return friendView.friendId === effectiveFriendId ? friendView : null;
  }, [friendView, effectiveFriendId]);

  /** 串行化所有远端动作：同一时刻只允许一个请求在途，杜绝连点重复发奖/重复挑战 */
  const runExclusive = async (key: string, run: () => Promise<void>): Promise<void> => {
    if (inFlightRef.current !== null) return;
    inFlightRef.current = key;
    setBusy(key);
    try {
      await run();
    } finally {
      inFlightRef.current = null;
      if (aliveRef.current) setBusy(null);
    }
  };

  const handleRefresh = (): void => {
    void runExclusive('refresh', async () => {
      setNotice(null);
      try {
        const res = await api.refresh();
        if (!aliveRef.current) return;
        let nextMonsters: readonly CapitalMonster[] = res.monsters;
        const prev = state;
        if (prev) {
          setState({
            ...prev,
            dateKey: res.dateKey,
            nextRefreshAt: res.nextRefreshAt,
            monsters: res.monsters,
          });
        } else {
          try {
            const full = await api.list();
            if (!aliveRef.current) return;
            setState(full);
            nextMonsters = full.monsters;
          } catch {
            // 刷新成功但补拉名单失败时，仍保留刷新提示
          }
        }
        onChangedRef.current?.(nextMonsters);
        const activeCount = res.monsters.filter((m) => m.status === 'active').length;
        setNotice(
          res.refreshed
            ? { tone: 'ok', text: `已刷新主城怪物：本次生成 ${res.spawned} 只，当前存活 ${activeCount} 只` }
            : { tone: 'warn', text: '本周期刷新点已生成，无需重复刷新，等待下个周期' },
        );
      } catch (err) {
        if (aliveRef.current) setNotice({ tone: 'error', text: monsterErrorText(err) });
      }
    });
  };

  const handleBattle = (monster: CapitalMonster): void => {
    if (!canBattleMonster(monster)) return;
    void runExclusive(`battle:${monster.id}`, async () => {
      setNotice(null);
      try {
        const res = await api.battle(monster.id);
        if (!aliveRef.current) return;
        const prev = state;
        const merged = prev
          ? prev.monsters.map((m) => (m.id === res.monster.id ? res.monster : m))
          : null;
        if (prev && merged) {
          setState({ ...prev, nextRefreshAt: res.nextRefreshAt, monsters: merged });
          onChangedRef.current?.(merged);
        }
        const payload: CapitalMonsterReplayPayload = {
          report: res.battleReport,
          won: res.won,
          title: res.won
            ? `击败 ${res.monster.typeName}`
            : `挑战 ${res.monster.typeName} 失利`,
          opponentName: res.monster.typeName,
          rewards: [],
        };
        setLastReplay(payload);
        setNotice(
          res.won
            ? { tone: 'ok', text: `击败了 ${res.monster.typeName}，点击「清剿领奖」领取奖励` }
            : { tone: 'warn', text: `挑战 ${res.monster.typeName} 失败，怪物仍在主城盘踞，可再次挑战` },
        );
        try {
          replay(payload);
        } catch {
          // 回放异常不影响战斗结果与状态
        }
      } catch (err) {
        if (aliveRef.current) setNotice({ tone: 'error', text: monsterErrorText(err) });
      }
    });
  };

  const handleClear = (monster: CapitalMonster): void => {
    if (!canClearMonster(monster)) return;
    void runExclusive(`clear:${monster.id}`, async () => {
      setNotice(null);
      try {
        const res = await api.clear(monster.id);
        if (!aliveRef.current) return;
        const prev = state;
        const merged = prev
          ? prev.monsters.map((m) => (m.id === res.monster.id ? res.monster : m))
          : null;
        if (prev && merged) {
          setState({ ...prev, nextRefreshAt: res.nextRefreshAt, monsters: merged });
          onChangedRef.current?.(merged);
        }
        setNotice(
          res.alreadyCleared
            ? { tone: 'warn', text: `${res.monster.typeName} 本周期已清剿过，奖励不重复发放` }
            : { tone: 'ok', text: `清剿 ${res.monster.typeName} 成功：${formatRewards(res.rewards)}` },
        );
      } catch (err) {
        if (aliveRef.current) setNotice({ tone: 'error', text: monsterErrorText(err) });
      }
    });
  };

  const handleReplayLast = (): void => {
    if (!lastReplay) return;
    try {
      replay(lastReplay);
    } catch {
      // 忽略回放层异常
    }
  };

  const handleSelectFriend = (friend: CapitalFriendSummary): void => {
    if (inFlightRef.current !== null) return;
    setSelectedFriendId(friend.id);
    setFriendViewError(null);
    setNotice(null);
    void runExclusive(`friend:${friend.id}`, async () => {
      setFriendViewLoading(true);
      try {
        const res = await api.friendMonsters(friend.id);
        if (!aliveRef.current) return;
        if (res.friendId === friend.id) setFriendView(res);
      } catch (err) {
        if (aliveRef.current) setFriendViewError(monsterErrorText(err));
      } finally {
        if (aliveRef.current) setFriendViewLoading(false);
      }
    });
  };

  /** 「助战」直达：好友列表就绪后自动加载 initialFriendId 对应的怪物视图（每个 id 只尝试一次，失败留在好友视图错误提示） */
  const autoFriendTriedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!initialFriendId) return;
    if (autoFriendTriedRef.current === initialFriendId) return;
    if (!friendList) return;
    const target = friendList.find((friend) => friend.id === initialFriendId);
    if (!target) return;
    autoFriendTriedRef.current = initialFriendId;
    if (friendView?.friendId === initialFriendId) return;
    handleSelectFriend(target);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialFriendId, friendList, friendView]);

  const handleAssist = (friendId: string, monster: CapitalMonster): void => {
    if (inFlightRef.current !== null) return;
    const view = activeFriendView;
    if (!view || view.friendId !== friendId) return;
    if (!canAssistMonster(monster, view.remainingAssists)) return;
    void runExclusive(`assist:${monster.id}`, async () => {
      setNotice(null);
      setFriendViewError(null);
      try {
        const res = await api.assist(friendId, monster.id);
        if (!aliveRef.current) return;
        const base = activeFriendView ?? view;
        setFriendView({
          ...base,
          friendId: res.friendId,
          friendName: res.friendName,
          monsters: base.monsters.map((m) => (m.id === res.monster.id ? res.monster : m)),
          assistsToday: res.assistsToday,
          remainingAssists: res.remainingAssists,
        });
        const payload: CapitalMonsterReplayPayload = {
          report: res.battleReport,
          won: res.won,
          title: res.won
            ? `协助击败 ${res.monster.typeName}`
            : `协助挑战 ${res.monster.typeName} 失利`,
          opponentName: res.monster.typeName,
          rewards: res.rewards,
        };
        setLastReplay(payload);
        setNotice(
          res.won
            ? res.rewardBlocked
              ? {
                  tone: 'warn',
                  text: res.message ?? `协助 ${res.friendName} 击败 ${res.monster.typeName}：协助击杀已达5次，不再获得奖励`,
                }
              : {
                tone: 'ok',
                text: `协助 ${res.friendName} 击败 ${res.monster.typeName}：${formatRewards(res.rewards)}（今日剩余 ${res.remainingAssists}/${res.dailyLimit} 次）`,
              }
            : {
                tone: 'warn',
                text: `协助 ${res.friendName} 挑战 ${res.monster.typeName} 失败，未消耗协助次数`,
              },
        );
        try {
          replay(payload);
        } catch {
          // 回放异常不影响助战结果
        }
      } catch (err) {
        if (aliveRef.current) setFriendViewError(monsterErrorText(err));
      }
    });
  };

  /* ------------------------------- 早期分支 ------------------------------- */

  if (loading && !state) {
    return (
      <section
        className={CARD}
        data-testid="capital-monsters-panel"
        data-state="loading"
        aria-busy="true"
      >
        <PanelHeader onClose={onClose} />
        <div
          role="status"
          className="mt-3 flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-4 text-[13px] text-mist-200"
        >
          <span
            className="inline-block h-3 w-3 animate-pulse rounded-full bg-gold-300/80"
            aria-hidden="true"
          />
          正在打探主城怪物动向…
        </div>
      </section>
    );
  }

  if (!state && error) {
    return (
      <section className={CARD} data-testid="capital-monsters-panel" data-state="error">
        <PanelHeader onClose={onClose} />
        <div
          role="alert"
          data-testid="capital-monsters-error"
          className="mt-3 break-words rounded-xl border border-rose-400/35 bg-rose-500/12 px-3 py-3 text-[13px] text-rose-100"
        >
          加载主城怪物失败：{error}
        </div>
        <div className="mt-3">
          <SealButton
            variant="primary"
            className="w-full px-4"
            onClick={() => setReloadNonce((n) => n + 1)}
            data-testid="capital-monsters-retry"
          >
            重新加载
          </SealButton>
        </div>
      </section>
    );
  }

  /* ------------------------------- 就绪渲染 ------------------------------- */

  const monsters = state?.monsters ?? [];
  const activeCount = monsters.filter((m) => m.status === 'active').length;
  const defeatedCount = monsters.filter((m) => m.status === 'defeated').length;
  const clearedCount = monsters.filter((m) => m.status === 'cleared').length;
  const refreshRemainMs = state ? Math.max(0, state.nextRefreshAt - now) : 0;
  const refreshBusy = busy === 'refresh';
  const noticeClass =
    notice?.tone === 'ok'
      ? 'border-jade-300/35 bg-jade-400/12 text-jade-100'
      : notice?.tone === 'warn'
        ? 'border-gold-300/40 bg-gold-300/12 text-gold-100'
        : 'border-rose-400/35 bg-rose-500/12 text-rose-100';

  return (
    <section className={CARD} data-testid="capital-monsters-panel" data-state="ready">
      <PanelHeader onClose={onClose} />

      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="capital-monsters-summary">
        <StatBox label="存活" value={`${activeCount} 只`} testId="capital-monsters-count-active" />
        <StatBox
          label="待清剿"
          value={`${defeatedCount} 只`}
          testId="capital-monsters-count-defeated"
        />
        <StatBox label="已清剿" value={`${clearedCount} 只`} testId="capital-monsters-count-cleared" />
        <StatBox label="周期" value={state?.dateKey ?? '—'} testId="capital-monsters-date" />
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2">
        <span className="text-[12px] text-mist-200" data-testid="capital-monsters-countdown">
          距下次刷新：{formatCountdown(refreshRemainMs)}
        </span>
        <span className="break-words text-[11px] text-mist-400">
          同一周期内每只怪物奖励只发一次，跨周期后刷新点重置
        </span>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
        <SealButton
          variant="primary"
          className="w-full px-3"
          onClick={handleRefresh}
          disabled={refreshBusy}
          loading={refreshBusy}
          loadingLabel="刷新中…"
          data-testid="capital-monsters-refresh"
        >
          刷新怪物
        </SealButton>
        <SealButton
          variant="secondary"
          className="w-full px-3"
          onClick={handleReplayLast}
          disabled={!lastReplay}
          data-testid="capital-monsters-replay-last"
        >
          回放最近战报
        </SealButton>
      </div>

      {notice ? (
        <div
          role={notice.tone === 'ok' ? 'status' : 'alert'}
          aria-live={notice.tone === 'ok' ? 'polite' : 'assertive'}
          data-testid={`capital-monsters-notice-${notice.tone}`}
          className={`${NOTICE_BASE} ${noticeClass}`}
        >
          {notice.text}
        </div>
      ) : null}

      <div className="mt-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-[13px] font-bold text-gold-100">我的主城怪物</h3>
          <span className="text-[11px] text-mist-400">共 {monsters.length} 处刷新点</span>
        </div>
        {monsters.length === 0 ? (
          <div
            data-testid="capital-monsters-empty"
            className="rounded-xl border border-dashed border-gold-300/30 bg-white/[0.02] px-3 py-4 text-center text-[12px] leading-relaxed text-mist-300"
          >
            主城暂未发现怪物盘踞，点击「刷新怪物」查看本周期刷新点。
          </div>
        ) : (
          <ol className="space-y-2" data-testid="capital-monsters-list">
            {monsters.map((monster) => (
              <li key={monster.id}>
                <SelfMonsterCard
                  monster={monster}
                  anyBusy={busy !== null}
                  battleBusy={busy === `battle:${monster.id}`}
                  clearBusy={busy === `clear:${monster.id}`}
                  onBattle={() => handleBattle(monster)}
                  onClear={() => handleClear(monster)}
                />
              </li>
            ))}
          </ol>
        )}
      </div>

      {/* ------------------------------ 好友协助 ------------------------------ */}
      <section
        className={`${SUB_CARD} mt-3`}
        data-testid="capital-friends-section"
        aria-label="好友协助"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <h3 className="text-[13px] font-bold text-gold-100">好友协助</h3>
            <p className="mt-0.5 text-[11px] leading-snug text-mist-400">
              协助好友击败其主城怪物：奖励归协助者，每日有次数上限；已被击败或已清剿的怪物不可重复协助。
            </p>
          </div>
        </div>

        {friendsLoading && friendList === null ? (
          <div
            role="status"
            data-testid="capital-friends-loading"
            className="mt-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-3 text-[12px] text-mist-200"
          >
            正在加载好友列表…
          </div>
        ) : friendsError ? (
          <div
            role="alert"
            data-testid="capital-friends-error"
            className="mt-2 rounded-xl border border-rose-400/35 bg-rose-500/12 px-3 py-2 text-[12px] text-rose-100"
          >
            <div className="break-words">加载好友失败：{friendsError}</div>
            <div className="mt-2">
              <SealButton
                variant="secondary"
                className="w-full px-3"
                onClick={() => setFriendReloadNonce((n) => n + 1)}
                data-testid="capital-friends-retry"
              >
                重试
              </SealButton>
            </div>
          </div>
        ) : !friendList || friendList.length === 0 ? (
          <div
            data-testid="capital-friends-empty"
            className="mt-2 rounded-xl border border-dashed border-gold-300/30 bg-white/[0.02] px-3 py-3 text-center text-[12px] leading-relaxed text-mist-300"
          >
            暂无好友，添加好友后可前往其主城协助讨伐怪物。
          </div>
        ) : (
          <>
            <div
              className="mt-2 flex flex-wrap gap-2"
              role="group"
              aria-label="选择好友"
              data-testid="capital-friends-list"
            >
              {friendList.map((friend) => {
                const selected = friend.id === effectiveFriendId;
                const loadingThis = busy === `friend:${friend.id}`;
                return (
                  <button
                    key={friend.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => handleSelectFriend(friend)}
                    data-testid={`capital-friend-${friend.id}`}
                    className={`min-h-[44px] min-w-[44px] max-w-full break-words rounded-full border px-3 py-1.5 text-[13px] font-semibold transition-colors ${
                      selected
                        ? 'border-gold-200/75 bg-gold-300/22 text-gold-100'
                        : 'border-white/14 bg-ink-900/55 text-mist-100 hover:border-gold-200/50'
                    }`}
                  >
                    {loadingThis ? `${friend.name}（加载中…）` : friend.name}
                  </button>
                );
              })}
            </div>

            {friendViewError ? (
              <div
                role="alert"
                data-testid="capital-friend-view-error"
                className="mt-2 break-words rounded-xl border border-rose-400/35 bg-rose-500/12 px-3 py-2 text-[12px] text-rose-100"
              >
                {friendViewError}
              </div>
            ) : null}

            {friendViewLoading ? (
              <div
                role="status"
                data-testid="capital-friend-view-loading"
                className="mt-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-3 text-[12px] text-mist-200"
              >
                正在查看好友主城…
              </div>
            ) : activeFriendView ? (
              <div className="mt-3" data-testid="capital-friend-view">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2">
                  <span className="min-w-0 break-words text-[13px] font-semibold text-gold-100">
                    {activeFriendView.friendName} 的主城
                  </span>
                  <span
                    className="text-[12px] text-mist-200 tabular-nums"
                    data-testid="capital-friend-assists"
                  >
                    今日协助 {activeFriendView.assistsToday}/{activeFriendView.dailyLimit} 次 · 剩余{' '}
                    {activeFriendView.remainingAssists} 次
                  </span>
                </div>

                {activeFriendView.remainingAssists <= 0 ? (
                  <div
                    role="status"
                    data-testid="capital-friend-limit-reached"
                    className="mt-2 rounded-xl border border-gold-300/40 bg-gold-300/12 px-3 py-2 text-[12px] text-gold-100"
                  >
                  今日协助奖励次数已用完，仍可协助击杀但不再获得奖励。
                  </div>
                ) : null}

                {activeFriendView.monsters.length === 0 ? (
                  <div
                    data-testid="capital-friend-monsters-empty"
                    className="mt-2 rounded-xl border border-dashed border-gold-300/30 bg-white/[0.02] px-3 py-3 text-center text-[12px] text-mist-300"
                  >
                    好友主城暂未发现怪物。
                  </div>
                ) : (
                  <ol className="mt-2 space-y-2" data-testid="capital-friend-monsters-list">
                    {activeFriendView.monsters.map((monster) => (
                      <li key={monster.id}>
                        <AssistMonsterCard
                          monster={monster}
                          remaining={activeFriendView.remainingAssists}
                          anyBusy={busy !== null}
                          assistBusy={busy === `assist:${monster.id}`}
                          onAssist={() =>
                            handleAssist(activeFriendView.friendId, monster)
                          }
                        />
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            ) : (
              <div
                data-testid="capital-friend-view-hint"
                className="mt-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-[12px] text-mist-300"
              >
                点击上方好友名查看其主城怪物并发起协助讨伐。
              </div>
            )}
          </>
        )}
      </section>
    </section>
  );
}

export default CapitalMonstersPanel;
