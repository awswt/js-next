import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  CheckCircle2,
  Crown,
  Gift,
  Link2,
  Landmark,
  LogOut,
  ReceiptText,
  Save,
  Server,
  Shield,
  SlidersHorizontal,
  Sparkles,
  UserRound,
} from 'lucide-react';
import { CHECKIN_VIP_GROWTH_PER_DAY, buildVipMeSummary } from '@js/shared';
import type { CdkRedeemResponse, VipMeResponse } from '@js/shared';
import { getHeroAvatarUrl } from '../../assets/hero-visuals';
import { formatNumber } from '../../lib/format';
import { ApiClientError, cdkApi, vipApi } from '../../net/http';
import { p10PlayerMallApi } from '../../net/p10-player-mall-api';
import { questsApi } from '../../net/quests-mail-api';
import type { MallLedgerResponse } from '@js/shared';
import { MallVipLedgerTab } from './mall/MallVipLedgerTab';
import { useAuthStore } from '../../stores/auth-store';
import { resolveHeroVisualId, useHeroGenderStore } from '../../stores/hero-gender-store';
import { usePlayerStore } from '../../stores/player-store';
import { QUALITY_META, useUiStore } from '../../stores/ui-store';
import type { PlayerHubTab, QualityLevel, WsStatus } from '../../stores/ui-store';
import { AudioControls } from '../components/AudioControls';
import { ModalHeader } from '../components/ModalChrome';
import { QualityOptionList } from '../components/QualityOptionList';
import { FOCUS_RING, TOUCH_TARGET } from '../lib/styles';
import { useGameplayFeatureGate } from '../kit';

const WS_META: Record<WsStatus, { label: string; dot: string }> = {
  idle: { label: '未连接', dot: 'bg-mist-500' },
  connecting: { label: '连接中', dot: 'bg-gold-300' },
  connected: { label: '在线', dot: 'bg-jade-300' },
  reconnecting: { label: '重连', dot: 'bg-gold-300 animate-pulse' },
  disconnected: { label: '离线', dot: 'bg-cinnabar-500' },
};

const TABS: ReadonlyArray<{
  key: PlayerHubTab;
  label: string;
  icon: typeof UserRound;
}> = [
  { key: 'account', label: '账号', icon: UserRound },
  { key: 'audio-video', label: '音画', icon: SlidersHorizontal },
  { key: 'cdk', label: '兑换码', icon: Gift },
  { key: 'vip', label: '仙缘', icon: Crown },
  { key: 'ledger', label: '交易明细', icon: ReceiptText },
];

function createRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `cdk_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

interface GuestBindFormProps {
  idPrefix: string;
  onBoundSuccess?: () => void;
}

function GuestBindForm({ idPrefix, onBoundSuccess }: GuestBindFormProps) {
  const bindAccount = useAuthStore((state) => state.bindAccount);
  const pushToast = useUiStore((state) => state.pushToast);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedUser = username.trim();
    if (!/^[A-Za-z0-9_]{3,32}$/.test(trimmedUser)) {
      setError('用户名需为 3~32 位字母、数字或下划线');
      return;
    }
    if (password.length < 6) {
      setError('密码至少 6 位');
      return;
    }

    setSubmitting(true);
    setError(null);
    const result = await bindAccount({ username: trimmedUser, password });
    setSubmitting(false);
    if (!result.ok) {
      setError(result.error ?? '绑定失败，请稍后重试');
      return;
    }
    setUsername('');
    setPassword('');
    pushToast({
      tone: 'success',
      title: '已绑定正式账号',
      message: `账号 ${trimmedUser} 已生效，原有进度已完整保留。`,
    });
    onBoundSuccess?.();
  };

  return (
    <form onSubmit={handleSubmit} className="mt-3 space-y-2.5" data-testid={`${idPrefix}-bind-form`}>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <input
          id={`${idPrefix}-bind-username`}
          type="text"
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          placeholder="正式用户名（3~32位字母数字下划线）"
          autoComplete="username"
          disabled={submitting}
          className="min-h-[44px] w-full rounded-xl border border-gold-300/25 bg-ink-950/60 px-3 text-[13px] text-mist-100 placeholder:text-mist-500 outline-none focus:border-gold-300/70"
        />
        <input
          id={`${idPrefix}-bind-password`}
          type="password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          placeholder="设置密码（至少6位）"
          autoComplete="new-password"
          disabled={submitting}
          className="min-h-[44px] w-full rounded-xl border border-gold-300/25 bg-ink-950/60 px-3 text-[13px] text-mist-100 placeholder:text-mist-500 outline-none focus:border-gold-300/70"
        />
      </div>
      {error ? (
        <p role="alert" className="text-[12px] text-cinnabar-400">
          {error}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={submitting}
        className={`inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-gold-300/45 bg-gold-300/20 px-4 text-[13px] font-semibold text-gold-100 transition-colors hover:bg-gold-300/30 disabled:opacity-50 ${FOCUS_RING}`}
      >
        <Link2 size={15} aria-hidden="true" />
        {submitting ? '正在绑定...' : '绑定正式账号并保留进度'}
      </button>
    </form>
  );
}

export interface PlayerHubPanelProps {
  initialTab?: PlayerHubTab;
  /** 可选：显式指定主公等级（未传时读取 player-store 当前快照） */
  playerLevel?: number | null;
}

export function PlayerHubPanel({ initialTab = 'account', playerLevel }: PlayerHubPanelProps) {
  const [activeTab, setActiveTab] = useState<PlayerHubTab>(initialTab);
  const user = useAuthStore((state) => state.user);
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const sessionPlayerId = useAuthStore((state) => state.playerId);
  const serverUrl = useAuthStore((state) => state.serverUrl);
  const logout = useAuthStore((state) => state.logout);
  const setServerUrl = useAuthStore((state) => state.setServerUrl);
  const player = usePlayerStore((state) => state.snapshot?.player ?? null);
  const heroGender = useHeroGenderStore((state) => state.gender);
  const genderSaving = useHeroGenderStore((state) => state.saving);
  const setHeroGender = useHeroGenderStore((state) => state.setGender);
  const quality = useUiStore((state) => state.quality);
  const setQuality = useUiStore((state) => state.setQuality);
  const wsStatus = useUiStore((state) => state.wsStatus);
  const pushToast = useUiStore((state) => state.pushToast);
  const closeModal = useUiStore((state) => state.closeModal);
  const openModal = useUiStore((state) => state.openModal);
  // 审计 P1-4：府邸养成入口按 wp9-hero-depth（Lv.20）门控，未达门槛禁用按钮并展示解锁等级。
  const wp9Gate = useGameplayFeatureGate('wp9-hero-depth', playerLevel);

  const [serverInput, setServerInput] = useState(serverUrl);
  const [serverMessage, setServerMessage] = useState<{
    tone: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [equippedTitleName, setEquippedTitleName] = useState<string | null>(null);

  // CDK 兑换状态
  const [cdkCode, setCdkCode] = useState('');
  const [cdkSubmitting, setCdkSubmitting] = useState(false);
  const [cdkError, setCdkError] = useState<string | null>(null);
  const [cdkResult, setCdkResult] = useState<CdkRedeemResponse | null>(null);
  // 同一兑换码重试（例如请求超时）必须复用 requestId，由服务端按幂等键回放。
  const cdkPendingRef = useRef<{ code: string; requestId: string } | null>(null);

  useEffect(() => {
    if (!isAuthenticated) {
      setEquippedTitleName(null);
      return;
    }
    let cancelled = false;
    void questsApi
      .titles()
      .then((result) => {
        if (!cancelled) setEquippedTitleName(result.equippedTitleName);
      })
      .catch(() => {
        if (!cancelled) setEquippedTitleName(null);
      });
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, sessionPlayerId]);

  // 账号、角色或服务器任一变化都是新作用域；旧快照、错误和幂等键绝不能跨作用域展示或复用。
  const scopeKey =
    isAuthenticated && user && sessionPlayerId
      ? `${serverUrl}\u0000${user.id}\u0000${sessionPlayerId}`
      : null;
  // 作用域纪元在渲染期同步推进；即使 A→B→A 回到相同 key，旧请求也已被作废。
  const scopeStateRef = useRef<{ key: string | null; epoch: number }>({ key: scopeKey, epoch: 0 });
  if (scopeStateRef.current.key !== scopeKey) {
    scopeStateRef.current = { key: scopeKey, epoch: scopeStateRef.current.epoch + 1 };
  }
  // VIP 仅展示状态，快照绑定其所属作用域。
  const [vipState, setVipState] = useState<{
    scopeKey: string;
    data: VipMeResponse | null;
    loading: boolean;
    error: string | null;
  } | null>(null);
  const [vipRefreshKey, setVipRefreshKey] = useState(0);
  const [vipClaimingKey, setVipClaimingKey] = useState<string | null>(null);
  const [ledgerData, setLedgerData] = useState<MallLedgerResponse | null>(null);
  const [ledgerLoading, setLedgerLoading] = useState(false);

  useEffect(() => {
    setVipState(null);
    setLedgerData(null);
    setCdkError(null);
    setCdkResult(null);
    setCdkSubmitting(false);
    setCdkCode('');
    cdkPendingRef.current = null;
  }, [scopeKey]);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    setServerInput(serverUrl);
  }, [serverUrl]);

  useEffect(() => {
    setAvatarFailed(false);
  }, [heroGender]);

  useEffect(() => {
    if (activeTab !== 'vip' || !scopeKey) return;
    let cancelled = false;
    setVipState((previous) =>
      previous && previous.scopeKey === scopeKey
        ? { ...previous, loading: true, error: null }
        : { scopeKey, data: null, loading: true, error: null },
    );
    void vipApi
      .getMe(true)
      .then((res) => {
        if (!cancelled) {
          setVipState({ scopeKey, data: res, loading: false, error: null });
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          const message =
            error instanceof Error && error.message
              ? error.message
              : '仙缘信息同步失败，请稍后重试';
          setVipState((previous) =>
            previous && previous.scopeKey === scopeKey
              ? { ...previous, loading: false, error: message }
              : { scopeKey, data: null, loading: false, error: message },
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, scopeKey, player?.vipGrowth, player?.vipLevel, vipRefreshKey]);

  useEffect(() => {
    if (activeTab !== 'ledger' || !scopeKey) return;
    let cancelled = false;
    setLedgerLoading(true);
    void p10PlayerMallApi
      .ledger()
      .then((res) => {
        if (!cancelled) setLedgerData(res);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLedgerLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, scopeKey]);

  const avatarUrl = getHeroAvatarUrl(resolveHeroVisualId('hero_main', heroGender));
  const displayName = player?.name ?? user?.username ?? '云城修士';
  const accountType = user ? (user.isGuest ? '游客' : '正式账号') : '未入籍';
  const wsMeta = WS_META[wsStatus];

  // 不等待清理 effect：作用域失配的当次渲染也不得读取旧作用域数据。
  const currentVip = scopeKey !== null && vipState?.scopeKey === scopeKey ? vipState : null;
  const vipData = currentVip?.data ?? null;
  const vipLoading = currentVip?.loading ?? false;
  const vipError = currentVip?.error ?? null;
  const resolvedVip: VipMeResponse =
    vipData ?? buildVipMeSummary(player?.vipGrowth ?? 0, player?.vipLevel ?? 0);
  const displayedVipLevel = scopeKey !== null ? (vipData?.level ?? player?.vipLevel ?? 0) : 0;
  const vipSynced = vipData !== null && vipError === null;

  const handleServerSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const result = setServerUrl(serverInput);
    if (!result.ok) {
      setServerMessage({
        tone: 'error',
        text: result.error ?? '服务器地址格式不正确，请输入 http(s) 地址或留空。',
      });
      return;
    }
    if (result.changed) {
      const normalized = useAuthStore.getState().serverUrl;
      setServerInput(normalized);
      setServerMessage({
        tone: 'success',
        text: `服务器已切换为 ${normalized || '同源代理'}，请重新入籍或登录。`,
      });
    } else {
      setServerMessage({ tone: 'info', text: '当前已是该服务器。' });
    }
  };

  const handleLogout = () => {
    logout();
    closeModal();
    openModal({ type: 'auth' });
  };

  const handleQualitySelect = (level: QualityLevel) => {
    setQuality(level);
    pushToast({
      tone: 'info',
      title: `画质已切换为「${QUALITY_META[level].label}」`,
      message: QUALITY_META[level].hint,
    });
  };

  const handleClaimVipDaily = async () => {
    const submittedScope = scopeKey;
    if (!submittedScope || vipClaimingKey) return;
    const submittedEpoch = scopeStateRef.current.epoch;
    const isCurrentRequest = () =>
      scopeStateRef.current.key === submittedScope && scopeStateRef.current.epoch === submittedEpoch;
    setVipClaimingKey('daily');
    try {
      const res = await vipApi.claimDaily(true);
      if (!isCurrentRequest()) return;
      setVipState({ scopeKey: submittedScope, data: res.vip, loading: false, error: null });
      pushToast({
        tone: 'success',
        title: `已领取 VIP ${res.level} 每日仙缘福利`,
        message: res.rewards.map((r) => `${r.label} +${formatNumber(r.amount)}`).join(' · '),
      });
      await usePlayerStore.getState().fetchState({ silent: true });
    } catch (error) {
      if (!isCurrentRequest()) return;
      pushToast({
        tone: 'error',
        title: '无法领取每日福利',
        message: error instanceof Error ? error.message : '请稍后重试',
      });
    } finally {
      if (isCurrentRequest()) setVipClaimingKey(null);
    }
  };

  const handleClaimVipLevel = async (level: number) => {
    const submittedScope = scopeKey;
    if (!submittedScope || vipClaimingKey) return;
    const submittedEpoch = scopeStateRef.current.epoch;
    const isCurrentRequest = () =>
      scopeStateRef.current.key === submittedScope && scopeStateRef.current.epoch === submittedEpoch;
    const key = `level:${level}`;
    setVipClaimingKey(key);
    try {
      const res = await vipApi.claimLevel(level, true);
      if (!isCurrentRequest()) return;
      setVipState({ scopeKey: submittedScope, data: res.vip, loading: false, error: null });
      pushToast({
        tone: 'success',
        title: `已领取 VIP ${level} 等级礼包`,
        message: res.rewards.map((r) => `${r.label} +${formatNumber(r.amount)}`).join(' · '),
      });
      await usePlayerStore.getState().fetchState({ silent: true });
    } catch (error) {
      if (!isCurrentRequest()) return;
      pushToast({
        tone: 'error',
        title: '无法领取等级礼包',
        message: error instanceof Error ? error.message : '请稍后重试',
      });
    } finally {
      if (isCurrentRequest()) setVipClaimingKey(null);
    }
  };

  const handleCdkSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const submittedScope = scopeKey;
    if (!submittedScope) {
      setCdkError('请先登录后再兑换');
      return;
    }
    const submittedEpoch = scopeStateRef.current.epoch;
    const isCurrentRequest = () =>
      scopeStateRef.current.key === submittedScope && scopeStateRef.current.epoch === submittedEpoch;
    const normalized = cdkCode.trim().toUpperCase();
    if (normalized.length < 4) {
      setCdkError('请输入至少 4 位有效兑换码');
      return;
    }
    setCdkSubmitting(true);
    setCdkError(null);
    setCdkResult(null);
    let pending = cdkPendingRef.current;
    if (!pending || pending.code !== normalized) {
      pending = { code: normalized, requestId: createRequestId() };
      cdkPendingRef.current = pending;
    }
    try {
      const res = await cdkApi.redeem({ code: normalized, requestId: pending.requestId }, true);
      if (!isCurrentRequest()) return;
      cdkPendingRef.current = null;
      setCdkResult(res);
      setCdkCode('');
      pushToast({
        tone: 'success',
        title: '兑换成功',
        message: `兑换码 ${res.codeMasked} 奖励已发放到账`,
      });
      await usePlayerStore.getState().fetchState({ silent: true });
      if (!isCurrentRequest()) return;
      setVipRefreshKey((key) => key + 1);
    } catch (error) {
      if (!isCurrentRequest()) return;
      setCdkError(error instanceof Error ? error.message : '兑换失败，请稍后重试');
      // 若该码已由先前的请求兑换成功，本次失败不代表到账失败；刷新权威快照。
      if (error instanceof ApiClientError && error.code === 'CDK_ALREADY_REDEEMED') {
        cdkPendingRef.current = null;
        await usePlayerStore.getState().fetchState({ silent: true });
        if (!isCurrentRequest()) return;
        setVipRefreshKey((key) => key + 1);
      }
    } finally {
      if (isCurrentRequest()) setCdkSubmitting(false);
    }
  };

  return (
    <div className="flex max-h-[88vh] flex-col" data-testid="player-hub-panel">
      <ModalHeader
        icon={<UserRound size={18} strokeWidth={1.9} />}
        title="主公府邸"
        subtitle="账号 · 音画 · 兑换码 · 仙缘 · 交易明细"
        onClose={closeModal}
      />

      {/* 顶部紧凑角色名片摘要（单行释放横屏纵高） */}
      <div className="flex items-center justify-between gap-2 border-b border-gold-300/15 bg-ink-950/45 px-3 py-1.5">
        <div className="flex min-w-0 items-center gap-2">
          <div className="relative flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full border border-gold-300/60 bg-gradient-to-br from-ink-800 to-ink-950">
            {!avatarFailed && avatarUrl ? (
              <img
                src={avatarUrl}
                alt={displayName}
                className="h-full w-full object-cover object-top"
                onError={() => setAvatarFailed(true)}
              />
            ) : (
              <Shield size={16} className="text-gold-200" aria-hidden="true" />
            )}
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <span className="truncate font-display text-[14px] font-bold text-mist-100">
              {displayName}
            </span>
            <span
              data-testid="player-hub-account-badge"
              className="rounded-full border border-gold-300/35 bg-gold-300/15 px-1.5 py-0.5 text-[11px] font-semibold text-gold-200"
            >
              {accountType}
            </span>
            <span className="rounded-full border border-jade-400/35 bg-jade-500/15 px-1.5 py-0.5 text-[11px] font-semibold text-jade-200">
              VIP {displayedVipLevel}
            </span>
            {equippedTitleName ? (
              <span
                data-testid="player-hub-equipped-title"
                className="rounded-full border border-gold-300/45 bg-gold-300/15 px-1.5 py-0.5 text-[11px] font-semibold text-gold-100"
              >
                {equippedTitleName}
              </span>
            ) : null}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2.5 text-[12px] tabular-nums text-mist-300">
          <span>Lv.{player?.level ?? 1}</span>
          <span>战力 {formatNumber(player?.combatPower ?? 0)}</span>
          <span className="inline-flex items-center gap-1">
            <span className={`h-2 w-2 rounded-full ${wsMeta.dot}`} aria-hidden="true" />
            {wsMeta.label}
          </span>
        </div>
      </div>

      {/* 主体：左竖导航 + 右侧宽敞内容区（避免矮横屏多层叠头压扁正文） */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div
          role="tablist"
          aria-label="角色中心栏目"
          className="flex w-[108px] shrink-0 flex-col gap-1 border-r border-gold-300/15 bg-ink-950/35 p-1.5 sm:w-[122px]"
        >
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`player-hub-tab-${tab.key}`}
                onClick={() => setActiveTab(tab.key)}
                className={`inline-flex min-h-[44px] w-full items-center gap-1.5 rounded-xl border px-2.5 text-[12px] font-semibold transition-colors ${FOCUS_RING} ${
                  active
                    ? 'border-gold-300/65 bg-gold-300/20 text-gold-100'
                    : 'border-transparent text-mist-300 hover:border-gold-300/25 hover:bg-white/[0.04] hover:text-mist-100'
                }`}
              >
                <Icon size={14} strokeWidth={2} aria-hidden="true" className="shrink-0" />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* 内容区 */}
        <div className="thin-scroll min-h-0 flex-1 overflow-y-auto px-3 py-2.5 sm:px-4 sm:py-3">
        {activeTab === 'account' ? (
          <div className="space-y-4" role="tabpanel" aria-label="账号设置">
            <section className="rounded-2xl border border-gold-300/20 bg-ink-950/40 p-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-[13px] font-semibold text-gold-200">主角形象</p>
                  <p className="text-[12px] text-mist-400">切换云策立绘与 3D 模型性别</p>
                </div>
                <div className="inline-flex overflow-hidden rounded-xl border border-gold-300/35 bg-ink-950/70">
                  {(['MALE', 'FEMALE'] as const).map((g) => {
                    const active = heroGender === g;
                    return (
                      <button
                        key={g}
                        type="button"
                        disabled={genderSaving}
                        onClick={() => {
                          if (active) return;
                          void setHeroGender(g);
                          pushToast({
                            tone: 'info',
                            title: g === 'FEMALE' ? '已切换为女主形象（云策）' : '已切换为男主形象（云策）',
                          });
                        }}
                        className={`min-h-[44px] min-w-[56px] px-3 text-[12px] font-bold transition-colors ${FOCUS_RING} ${
                          active ? 'bg-gold-300 text-ink-950' : 'text-mist-200 hover:bg-white/10'
                        }`}
                      >
                        {g === 'MALE' ? '男主' : '女主'}
                      </button>
                    );
                  })}
                </div>
              </div>
              <p className="mt-2 text-[12px] text-mist-400">
                登录账号：{user?.username ?? '—'}
              </p>
            </section>

            <button
              type="button"
              data-testid="wp9-hub-entry"
              disabled={!wp9Gate.unlocked}
              onClick={() => openModal({ type: 'wp9-hub' })}
              className={`flex w-full items-center justify-between gap-2 rounded-2xl border border-gold-300/30 bg-gold-300/10 p-3 text-left transition-colors hover:bg-gold-300/15 disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-gold-300/10 ${FOCUS_RING}`}
            >
              <span className="flex items-center gap-2">
                <Landmark size={17} aria-hidden="true" className="text-gold-200" />
                <span>
                  <span className="block text-[13px] font-semibold text-gold-100">府邸养成</span>
                  <span className="mt-0.5 block text-[11px] text-mist-300">
                    {wp9Gate.unlocked
                      ? '官职俸禄 · 门派宝库 · 冥想巡查 · 橙将任务'
                      : `达到 Lv.${wp9Gate.requiredLevel} 解锁（当前 Lv.${wp9Gate.currentLevel ?? 1}）`}
                  </span>
                </span>
              </span>
              <span className="text-[11px] font-semibold text-gold-200">
                {wp9Gate.unlocked ? '进入 ›' : `Lv.${wp9Gate.requiredLevel} 解锁`}
              </span>
            </button>

            {user?.isGuest ? (
              <section
                data-testid="account-guest-bind-card"
                className="rounded-2xl border border-gold-300/35 bg-gold-300/10 p-3"
              >
                <div className="flex items-center gap-1.5 text-[13px] font-semibold text-gold-100">
                  <Link2 size={15} aria-hidden="true" />
                  <span>绑定正式账号</span>
                </div>
                <p className="mt-1 text-[12px] leading-5 text-mist-300">
                  当前为游客身份，绑定正式账号后将完整保留角色进度并解锁兑换码功能。
                </p>
                <GuestBindForm idPrefix="account" />
              </section>
            ) : null}

            <form
              onSubmit={handleServerSubmit}
              className="rounded-2xl border border-gold-300/20 bg-ink-950/40 p-3"
            >
              <label
                htmlFor="player-hub-server-url"
                className="flex items-center gap-1.5 text-[13px] font-semibold text-gold-200"
              >
                <Server size={14} aria-hidden="true" />
                切换服务器
              </label>
              <div className="mt-2 flex gap-2">
                <input
                  id="player-hub-server-url"
                  type="url"
                  value={serverInput}
                  onChange={(event) => setServerInput(event.target.value)}
                  placeholder="留空使用同源代理，例如 http://127.0.0.1:3001"
                  className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-gold-300/25 bg-ink-950/60 px-3 text-[13px] text-mist-100 placeholder:text-mist-500 outline-none focus:border-gold-300/70"
                />
                <button
                  type="submit"
                  className={`ghost-button inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl px-3.5 text-[12px] font-semibold ${FOCUS_RING}`}
                >
                  <Save size={14} aria-hidden="true" />
                  保存
                </button>
              </div>
              {serverMessage ? (
                <p
                  className={`mt-2 text-[12px] ${
                    serverMessage.tone === 'error'
                      ? 'text-cinnabar-400'
                      : serverMessage.tone === 'success'
                        ? 'text-jade-300'
                        : 'text-mist-300'
                  }`}
                >
                  {serverMessage.text}
                </p>
              ) : null}
            </form>

            <section className="rounded-2xl border border-gold-300/20 bg-ink-950/40 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="flex items-center gap-1.5 text-[13px] font-semibold text-gold-200">
                    <Shield size={14} aria-hidden="true" />
                    切磋权限 · 头像切换
                  </p>
                  <p className="mt-1 text-[12px] leading-snug text-mist-400">
                    OptionUI 切磋权限（关闭/仅好友/好友与同盟/所有人）与 IconUI 头像拥有校验。
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="player-hub-wp15-social"
                  onClick={() => openModal({ type: 'wp15-social', initialTab: 'settings' })}
                  className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border border-gold-300/35 bg-gold-300/12 px-3 text-[12px] font-semibold text-gold-100 hover:bg-gold-300/20 ${FOCUS_RING}`}
                >
                  <SlidersHorizontal size={14} aria-hidden="true" />
                  打开设置
                </button>
              </div>
            </section>

            <button
              type="button"
              onClick={handleLogout}
              className={`ghost-button inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2 text-[13px] font-semibold text-cinnabar-400 ${TOUCH_TARGET} ${FOCUS_RING}`}
            >
              <LogOut size={16} strokeWidth={2} aria-hidden="true" />
              退出登录
            </button>
          </div>
        ) : null}

        {activeTab === 'audio-video' ? (
          <div className="space-y-4" role="tabpanel" aria-label="音画设置">
            <div className="rounded-2xl border border-gold-300/20 bg-ink-950/40 p-3">
              <AudioControls />
            </div>
            <div className="rounded-2xl border border-gold-300/20 bg-ink-950/40 p-3">
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <p className="text-[13px] font-semibold text-gold-200">画面品质</p>
                <span className="text-[12px] text-mist-400">
                  当前：{QUALITY_META[quality].label}
                </span>
              </div>
              <QualityOptionList quality={quality} onSelect={handleQualitySelect} />
            </div>
          </div>
        ) : null}

        {activeTab === 'cdk' ? (
          <div role="tabpanel" aria-label="兑换码" className="space-y-3">
            <div className="rounded-2xl border border-gold-300/20 bg-ink-950/40 p-4">
              <div className="flex items-center gap-2 text-[14px] font-semibold text-gold-200">
                <Gift size={16} aria-hidden="true" className="text-gold-300" />
                <span>仙城兑换码</span>
              </div>

              {user?.isGuest ? (
                <div className="mt-2" data-testid="cdk-guest-gate">
                  <p className="text-[12px] leading-5 text-mist-300">
                    请先绑定正式账号后兑换。绑定后将完整保留当前游客进度，并立即返回本页进行兑换。
                  </p>
                  <GuestBindForm idPrefix="cdk" />
                </div>
              ) : (
                <form onSubmit={handleCdkSubmit} className="mt-3 space-y-2.5" data-testid="cdk-redeem-form">
                  <p className="text-[12px] leading-5 text-mist-300">
                    输入官方活动兑换码，服务端核验后将直接发放资源、道具与仙缘成长值。
                  </p>
                  <div className="flex gap-2">
                    <input
                      id="player-hub-cdk-input"
                      data-testid="cdk-code-input"
                      type="text"
                      value={cdkCode}
                      onChange={(event) => {
                        const nextCode = event.target.value.toUpperCase();
                        setCdkCode(nextCode);
                        if (
                          cdkPendingRef.current &&
                          cdkPendingRef.current.code !== nextCode.trim()
                        ) {
                          cdkPendingRef.current = null;
                        }
                        if (cdkError) setCdkError(null);
                      }}
                      placeholder="例如 JS-WELCOME-2026"
                      autoComplete="off"
                      spellCheck={false}
                      disabled={cdkSubmitting}
                      className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-gold-300/25 bg-ink-950/60 px-3 font-mono text-[13px] tracking-wider text-mist-100 placeholder:font-sans placeholder:tracking-normal placeholder:text-mist-500 outline-none focus:border-gold-300/70"
                    />
                    <button
                      type="submit"
                      data-testid="cdk-redeem-submit"
                      disabled={cdkSubmitting || cdkCode.trim().length === 0}
                      className={`inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-gold-300/50 bg-gold-300/20 px-4 text-[13px] font-semibold text-gold-100 transition-colors hover:bg-gold-300/30 disabled:opacity-50 ${FOCUS_RING}`}
                    >
                      <Sparkles size={14} aria-hidden="true" />
                      {cdkSubmitting ? '核验中...' : '立即兑换'}
                    </button>
                  </div>
                  {cdkError ? (
                    <p role="alert" data-testid="cdk-error-msg" className="text-[12px] text-cinnabar-400">
                      {cdkError}
                    </p>
                  ) : null}
                </form>
              )}
            </div>

            {cdkResult ? (
              <section
                data-testid="cdk-reward-card"
                className="rounded-2xl border border-jade-400/35 bg-jade-500/10 p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-[13px] font-semibold text-jade-200">
                    <CheckCircle2 size={16} aria-hidden="true" />
                    <span>兑换奖励已到账</span>
                  </div>
                  <span className="font-mono text-[11px] text-mist-300">{cdkResult.codeMasked}</span>
                </div>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {cdkResult.rewards.map((item, idx) => (
                    <span
                      key={`${item.type}-${item.itemId ?? idx}`}
                      className="rounded-xl border border-gold-300/25 bg-ink-950/55 px-2.5 py-1 text-[12px] font-semibold text-gold-100"
                    >
                      {item.label} +{formatNumber(item.amount)}
                    </span>
                  ))}
                </div>
                <p className="mt-2.5 text-[12px] text-mist-300">
                  当前仙缘：VIP {cdkResult.vip.level} · 成长值 {formatNumber(cdkResult.vip.growth)}
                  {cdkResult.vip.nextLevelGrowth !== null
                    ? ` / ${formatNumber(cdkResult.vip.nextLevelGrowth)}`
                    : '（已满级）'}
                </p>
              </section>
            ) : null}
          </div>
        ) : null}

        {activeTab === 'vip' ? (
          <div role="tabpanel" aria-label="仙缘" className="space-y-3" data-testid="vip-panel">
            <section className="rounded-2xl border border-gold-300/25 bg-ink-950/40 p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[14px] font-semibold text-gold-200">
                  <Crown size={16} aria-hidden="true" className="text-gold-300" />
                  <span>仙缘等级 · VIP {displayedVipLevel}</span>
                </div>
                <span
                  data-testid="vip-sync-status"
                  className="rounded-full border border-gold-300/25 bg-ink-950/60 px-2.5 py-0.5 text-[11px] text-mist-300"
                >
                  {vipLoading
                    ? '同步中...'
                    : vipError
                      ? '同步失败 · 本地快照'
                      : vipData
                        ? '已同步'
                        : '本地快照'}
                </span>
              </div>

              {vipError ? (
                <div
                  role="alert"
                  data-testid="vip-sync-error"
                  className="mt-3 rounded-xl border border-cinnabar-400/35 bg-cinnabar-500/10 p-3 text-[12px] text-cinnabar-300"
                >
                  <p className="leading-5">
                    {vipData
                      ? `仙缘同步失败，当前显示上次同步结果（${vipError}）。`
                      : `仙缘同步失败，上方为本地快照，不代表最新服务端数据（${vipError}）。`}
                  </p>
                  <button
                    type="button"
                    data-testid="vip-retry"
                    onClick={() => setVipRefreshKey((key) => key + 1)}
                    className={`mt-2 inline-flex min-h-[44px] items-center rounded-xl border border-gold-300/35 px-3 text-[12px] font-semibold text-gold-100 ${FOCUS_RING}`}
                  >
                    重新同步
                  </button>
                </div>
              ) : null}

              <div className="mt-3">
                <div className="flex items-center justify-between text-[12px] text-mist-300">
                  <span>仙缘成长值</span>
                  <span data-testid="vip-growth-ratio" className="font-mono font-semibold text-gold-100">
                    {`${formatNumber(resolvedVip.growth)} / ${
                      resolvedVip.nextLevelGrowth !== null
                        ? formatNumber(resolvedVip.nextLevelGrowth)
                        : 'MAX'
                    }`}
                  </span>
                </div>
                <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-ink-950/80">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-gold-400 to-gold-200 transition-[width] duration-300"
                    style={{ width: `${resolvedVip.progressPct}%` }}
                  />
                </div>
                <p className="mt-2 text-[12px] leading-5 text-mist-400">
                  {resolvedVip.nextLevelGrowth !== null
                    ? `距离 VIP ${resolvedVip.level + 1} 还需 ${formatNumber(
                        Math.max(0, resolvedVip.nextLevelGrowth - resolvedVip.growth),
                      )} 成长值。每日签到（+${CHECKIN_VIP_GROWTH_PER_DAY}/日）与官方兑换码均可累积。`
                    : '已达到当前版本最高仙缘等级。'}
                </p>
              </div>
            </section>

            {/* 每日免费仙缘福利 */}
            <section
              data-testid="vip-daily-gift-card"
              className="rounded-2xl border border-gold-300/25 bg-ink-950/40 p-3.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-[13px] font-semibold text-gold-200">每日仙缘福利</p>
                  <p className="mt-0.5 text-[11px] text-mist-400">
                    {resolvedVip.dailyGift
                      ? `VIP ${resolvedVip.dailyGift.level} 每日免费领取一次（零充值）`
                      : '达到 VIP 1 后每日可免费领取仙缘福利'}
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="vip-claim-daily-btn"
                  disabled={
                    !vipSynced ||
                    !resolvedVip.dailyGift ||
                    resolvedVip.dailyClaimedToday ||
                    vipClaimingKey !== null
                  }
                  onClick={() => void handleClaimVipDaily()}
                  className={`inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-xl border px-3.5 text-[12px] font-semibold transition-colors ${
                    resolvedVip.dailyClaimedToday
                      ? 'border-jade-400/35 bg-jade-500/15 text-jade-200'
                      : resolvedVip.dailyGift && vipSynced
                        ? 'border-gold-300/50 bg-gold-300/20 text-gold-100 hover:bg-gold-300/30'
                        : 'border-mist-500/30 bg-ink-900/50 text-mist-400'
                  } disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS_RING}`}
                >
                  {resolvedVip.dailyClaimedToday
                    ? '今日已领'
                    : !resolvedVip.dailyGift
                      ? 'VIP 1 解锁'
                      : vipClaimingKey === 'daily'
                        ? '领取中...'
                        : '领取每日福利'}
                </button>
              </div>
              {resolvedVip.dailyGift ? (
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {resolvedVip.dailyGift.rewards.map((item, idx) => (
                    <span
                      key={`${item.type}-${item.itemId ?? idx}`}
                      className="rounded-lg border border-gold-300/20 bg-ink-950/60 px-2 py-0.5 text-[11px] font-semibold text-gold-100"
                    >
                      {item.label} +{formatNumber(item.amount)}
                    </span>
                  ))}
                </div>
              ) : null}
            </section>

            {/* VIP 1..10 一次性等级里程碑礼包 */}
            <section
              data-testid="vip-level-gifts-section"
              className="rounded-2xl border border-gold-300/20 bg-ink-950/40 p-3"
            >
              <p className="mb-2 text-[13px] font-semibold text-gold-200">仙缘等级礼包</p>
              <ul className="space-y-2">
                {resolvedVip.levelGifts.map((gift) => {
                  const claimKey = `level:${gift.level}`;
                  const canClaim = vipSynced && gift.unlocked && !gift.claimed;
                  return (
                    <li
                      key={gift.level}
                      data-testid={`vip-level-gift-${gift.level}`}
                      className="flex items-center justify-between gap-2 rounded-xl border border-gold-300/15 bg-ink-950/45 px-3 py-2"
                    >
                      <div className="min-w-0 flex-1">
                        <span className="text-[12px] font-semibold text-gold-200">VIP {gift.level} 里程碑礼包</span>
                        <div className="mt-1 flex flex-wrap gap-1.5">
                          {gift.rewards.map((item, idx) => (
                            <span
                              key={`${gift.level}-${item.type}-${item.itemId ?? idx}`}
                              className="rounded bg-ink-900 px-1.5 py-0.5 text-[11px] text-mist-200"
                            >
                              {item.label} +{formatNumber(item.amount)}
                            </span>
                          ))}
                        </div>
                      </div>
                      <button
                        type="button"
                        data-testid={`vip-claim-level-${gift.level}`}
                        disabled={!canClaim || vipClaimingKey !== null}
                        onClick={() => void handleClaimVipLevel(gift.level)}
                        className={`inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-xl border px-3 text-[12px] font-semibold transition-colors ${
                          gift.claimed
                            ? 'border-jade-400/35 bg-jade-500/15 text-jade-200'
                            : canClaim
                              ? 'border-gold-300/50 bg-gold-300/20 text-gold-100 hover:bg-gold-300/30'
                              : 'border-mist-500/30 bg-ink-900/50 text-mist-400'
                        } disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS_RING}`}
                      >
                        {gift.claimed
                          ? '已领取'
                          : !gift.unlocked
                            ? `VIP ${gift.level} 解锁`
                            : vipClaimingKey === claimKey
                              ? '领取中...'
                              : '领取礼包'}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>

            <section className="rounded-2xl border border-gold-300/20 bg-ink-950/40 p-3">
              <p className="mb-2 text-[13px] font-semibold text-gold-200">仙缘权益一览</p>
              <ul className="space-y-2">
                {resolvedVip.benefits.map((benefit) => (
                  <li
                    key={benefit.id}
                    className="flex items-start justify-between gap-2 rounded-xl border border-gold-300/15 bg-ink-950/45 px-3 py-2"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[12px] font-semibold text-mist-100">
                          {benefit.title}
                        </span>
                        <span className="rounded bg-ink-900 px-1.5 py-0.5 text-[11px] font-semibold text-gold-300">
                          VIP {benefit.requiredLevel}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] leading-4 text-mist-400">{benefit.desc}</p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                        benefit.previewOnly || !vipSynced
                          ? 'border-gold-300/25 bg-ink-900/70 text-mist-300'
                          : benefit.active
                            ? 'border-jade-400/40 bg-jade-500/15 text-jade-200'
                            : 'border-mist-500/30 bg-ink-900/50 text-mist-400'
                      }`}
                    >
                      {benefit.previewOnly
                        ? '预告'
                        : !vipSynced
                          ? '待同步'
                          : benefit.active
                            ? '已生效'
                            : '未达成'}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        ) : null}

        {activeTab === 'ledger' ? (
          <div role="tabpanel" aria-label="交易明细" data-testid="player-hub-ledger-panel">
            <MallVipLedgerTab ledger={ledgerData} loading={ledgerLoading} />
          </div>
        ) : null}
      </div>
      </div>
    </div>
  );
}
