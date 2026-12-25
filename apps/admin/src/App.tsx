import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  CalendarClock,
  Crown,
  FileSearch,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Mail,
  Menu,
  Sliders,
  Users,
  X,
} from 'lucide-react';
import {
  adminFetch,
  clearAdminKey,
  getAdminKey,
  onAdminAuthFailure,
  setAdminKey,
} from './lib/api';
import type {
  AdminBootstrapResponse,
  AdminOverviewResponse,
  EnvLabel,
  NavPageId,
  ToastMessage,
  VipConfigData,
} from './lib/types';
import { AuthGate } from './components/AuthGate';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ToastStack } from './components/ToastStack';
import { AuditLogsPage } from './pages/AuditLogsPage';
import { CdkPage } from './pages/CdkPage';
import { EventsPage } from './pages/EventsPage';
import { MailAnnouncePage } from './pages/MailAnnouncePage';
import { OpsConfigPage } from './pages/OpsConfigPage';
import { OverviewPage } from './pages/OverviewPage';
import { PlayersPage } from './pages/PlayersPage';
import { VipConfigPage } from './pages/VipConfigPage';

interface NavGroup {
  label: string;
  items: Array<{ id: NavPageId; label: string; icon: ReactNode }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: '监控总览',
    items: [{ id: 'overview', label: '运营概览', icon: <LayoutDashboard className="h-4 w-4" /> }],
  },
  {
    label: '玩家与权益',
    items: [
      { id: 'players', label: '玩家与冠名审核', icon: <Users className="h-4 w-4" /> },
      { id: 'vip', label: 'VIP 成长与权益', icon: <Crown className="h-4 w-4" /> },
      { id: 'cdk', label: 'CDK 兑换码', icon: <KeyRound className="h-4 w-4" /> },
    ],
  },
  {
    label: '运营与配置',
    items: [
      { id: 'ops-config', label: '运营热配置', icon: <Sliders className="h-4 w-4" /> },
      { id: 'events', label: '活动与测试入账', icon: <CalendarClock className="h-4 w-4" /> },
      { id: 'mail-announce', label: '邮件与公告', icon: <Mail className="h-4 w-4" /> },
    ],
  },
  {
    label: '合规与溯源',
    items: [{ id: 'audit', label: '操作审计日志', icon: <FileSearch className="h-4 w-4" /> }],
  },
];

const ENV_BANNER_STYLE: Record<EnvLabel, { bg: string; label: string }> = {
  DEV: {
    bg: 'bg-blue-600/90 text-white border-b border-blue-400/40',
    label: 'DEV 开发联调环境',
  },
  STAGING: {
    bg: 'bg-amber-500 text-slate-950 border-b border-amber-300/60',
    label: 'STAGING 预发演练环境',
  },
  PROD: {
    bg: 'bg-red-600 text-white border-b border-red-400/60',
    label: 'PROD 生产环境 · 所有写入立即影响线上玩家',
  },
};

export function App() {
  const [bootstrap, setBootstrap] = useState<AdminBootstrapResponse | null>(null);
  const [overviewMeta, setOverviewMeta] = useState<{
    env: EnvLabel;
    pendingCrownCount: number;
  } | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [activePage, setActivePage] = useState<NavPageId>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const toastSeq = useRef(1);

  const notify = useCallback(
    (tone: ToastMessage['tone'], title: string, detail?: string) => {
      const id = toastSeq.current++;
      setToasts((prev) => [...prev.slice(-4), { id, tone, title, detail }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((item) => item.id !== id));
      }, 2600);
    },
    [],
  );

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const fetchBootstrap = useCallback(async (keyOverride?: string) => {
    const res = await adminFetch<AdminBootstrapResponse>('/admin/bootstrap', { keyOverride });
    setBootstrap(res);
    return res;
  }, []);

  const handleAuthSubmit = useCallback(
    async (key: string) => {
      setAuthLoading(true);
      setAuthError(null);
      setAuthNotice(null);
      try {
        const res = await fetchBootstrap(key);
        setAdminKey(key);
        setOverviewMeta({
          env: res.isProduction ? 'PROD' : 'DEV',
          pendingCrownCount: 0,
        });
        notify('success', '工作台已解锁', `已载入 ${res.items.length} 条可发放道具目录`);
      } catch (err) {
        clearAdminKey();
        setBootstrap(null);
        setAuthError(err instanceof Error ? err.message : '密钥验证失败');
      } finally {
        setAuthLoading(false);
      }
    },
    [fetchBootstrap, notify],
  );

  const handleLogout = useCallback(
    (notice?: string) => {
      clearAdminKey();
      setBootstrap(null);
      setOverviewMeta(null);
      setAuthError(null);
      setAuthNotice(notice ?? '已清除当前会话密钥。');
    },
    [],
  );

  useEffect(() => {
    const unsubscribe = onAdminAuthFailure((reason) => {
      setBootstrap(null);
      setOverviewMeta(null);
      setAuthNotice(reason);
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    const existing = getAdminKey();
    if (!existing) return;
    setAuthLoading(true);
    fetchBootstrap(existing)
      .then((res) => {
        setOverviewMeta({
          env: res.isProduction ? 'PROD' : 'DEV',
          pendingCrownCount: 0,
        });
      })
      .catch((err) => {
        clearAdminKey();
        setAuthNotice(err instanceof Error ? err.message : '会话密钥已失效，请重新输入');
      })
      .finally(() => setAuthLoading(false));
  }, [fetchBootstrap]);

  const syncOverviewMeta = useCallback((data: AdminOverviewResponse) => {
    setOverviewMeta({ env: data.env, pendingCrownCount: data.pendingCrownCount });
  }, []);

  const refreshCrownCount = useCallback(async () => {
    try {
      const ov = await adminFetch<AdminOverviewResponse>('/admin/overview');
      syncOverviewMeta(ov);
    } catch {
      // 忽略静默刷新失败
    }
  }, [syncOverviewMeta]);

  const handleVipSaved = useCallback((vipConfig: VipConfigData) => {
    setBootstrap((prev) => (prev ? { ...prev, vipConfig } : prev));
  }, []);

  if (!bootstrap) {
    return (
      <>
        <AuthGate
          loading={authLoading}
          error={authError}
          notice={authNotice}
          onSubmit={(key) => void handleAuthSubmit(key)}
        />
        <ToastStack items={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  const currentEnv: EnvLabel = overviewMeta?.env ?? (bootstrap.isProduction ? 'PROD' : 'DEV');
  const envBanner = ENV_BANNER_STYLE[currentEnv];

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-[var(--color-canvas)]">
      {/* 顶部醒目环境警示色带 */}
      <header className="shrink-0">
        <div className={`flex items-center justify-between gap-3 px-4 py-1.5 text-[12px] font-semibold ${envBanner.bg}`}>
          <div className="flex items-center gap-2 truncate">
            <span className="rounded bg-black/25 px-1.5 py-0.5 font-mono text-[11px] tracking-wider">
              {currentEnv}
            </span>
            <span className="truncate">{envBanner.label}</span>
          </div>
          <div className="flex shrink-0 items-center gap-3">
            <span className="hidden sm:inline opacity-90">
              当前身份：<span className="font-mono">ADMIN_CONSOLE</span>
            </span>
            <button
              type="button"
              onClick={() => handleLogout('已手动清除当前会话密钥，如需继续操作请重新验证。')}
              className="ui-trans inline-flex items-center gap-1 rounded bg-black/25 px-2 py-0.5 text-[12px] hover:bg-black/40"
            >
              <LogOut className="h-3.5 w-3.5" />
              清除密钥
            </button>
          </div>
        </div>

        {/* 移动端菜单栏 */}
        <div className="flex items-center justify-between border-b border-[var(--color-line)] bg-[var(--color-sidebar)] px-4 py-2 lg:hidden">
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label="切换导航菜单"
              className="rounded p-1 text-[var(--color-fg-muted)] hover:bg-[var(--color-surface-hover)]"
              onClick={() => setMobileNavOpen((v) => !v)}
            >
              {mobileNavOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
            <span className="text-[14px] font-semibold text-[var(--color-fg)]">
              将神 · 运营工作台
            </span>
          </div>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* 左侧紧凑分组侧栏 */}
        <aside
          className={`${
            mobileNavOpen ? 'flex' : 'hidden'
          } fixed inset-x-0 top-[76px] bottom-0 z-30 w-full flex-col border-r border-[var(--color-line)] bg-[var(--color-sidebar)] lg:static lg:flex lg:w-[228px] lg:shrink-0`}
        >
          <div className="hidden border-b border-[var(--color-line)] px-4 py-3.5 lg:block">
            <div className="text-[14px] font-semibold tracking-tight text-[var(--color-fg)]">
              将神 · 运营工作台
            </div>
            <div className="mt-0.5 text-[12px] text-[var(--color-fg-subtle)]">
              LiveOps Studio
            </div>
          </div>

          <nav className="min-h-0 flex-1 space-y-4 overflow-y-auto px-3 py-3">
            {NAV_GROUPS.map((group) => (
              <div key={group.label}>
                <div className="mb-1.5 px-2 text-[12px] font-medium text-[var(--color-fg-subtle)]">
                  {group.label}
                </div>
                <div className="space-y-0.5">
                  {group.items.map((item) => {
                    const active = activePage === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setActivePage(item.id);
                          setMobileNavOpen(false);
                        }}
                        className={`ui-trans flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-[14px] ${
                          active
                            ? 'bg-blue-500/18 font-medium text-blue-200'
                            : 'text-[var(--color-fg-muted)] hover:bg-[var(--color-surface-hover)]/65 hover:text-[var(--color-fg)]'
                        }`}
                      >
                        <span className="flex items-center gap-2 truncate">
                          {item.icon}
                          <span className="truncate">{item.label}</span>
                        </span>
                        {item.id === 'players' && (overviewMeta?.pendingCrownCount ?? 0) > 0 && (
                          <span className="tabular-nums rounded-full bg-amber-500 px-1.5 text-[11px] font-semibold text-black">
                            {overviewMeta?.pendingCrownCount}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </nav>

          <div className="border-t border-[var(--color-line)] px-4 py-2.5 text-[12px] text-[var(--color-fg-subtle)]">
            <div>可发放道具：{bootstrap.items.length} 条</div>
            <div className="mt-0.5 text-[11px]">会话密钥仅存于当前标签页</div>
          </div>
        </aside>

        {/* 主内容滚动区 */}
        <main className="min-w-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6">
          <div className="mx-auto max-w-[1440px]">
            <ErrorBoundary scopeLabel="当前运营模块" resetKey={activePage}>
            {activePage === 'overview' && (
              <OverviewPage
                onNavigate={setActivePage}
                onOverviewSync={syncOverviewMeta}
                notify={notify}
              />
            )}
            {activePage === 'players' && (
              <PlayersPage
                items={bootstrap.items}
                pendingCrownCount={overviewMeta?.pendingCrownCount ?? 0}
                onCrownUpdated={() => void refreshCrownCount()}
                notify={notify}
              />
            )}
            {activePage === 'vip' && (
              <VipConfigPage
                initialConfig={bootstrap.vipConfig}
                onConfigSaved={handleVipSaved}
                notify={notify}
              />
            )}
            {activePage === 'cdk' && (
              <CdkPage
                items={bootstrap.items}
                recentCdks={bootstrap.recentCdks}
                onRefreshBootstrap={async () => {
                  await fetchBootstrap();
                }}
                notify={notify}
              />
            )}
            {activePage === 'ops-config' && (
              <OpsConfigPage items={bootstrap.items} notify={notify} />
            )}
            {activePage === 'events' && (
              <EventsPage isProduction={bootstrap.isProduction || currentEnv === 'PROD'} notify={notify} />
            )}
            {activePage === 'mail-announce' && (
              <MailAnnouncePage items={bootstrap.items} notify={notify} />
            )}
            {activePage === 'audit' && <AuditLogsPage notify={notify} />}
            </ErrorBoundary>
          </div>
        </main>
      </div>

      <ToastStack items={toasts} onDismiss={dismissToast} />
    </div>
  );
}
export default App;
