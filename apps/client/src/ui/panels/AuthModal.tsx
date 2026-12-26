import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import {
  CircleExclamationPoint,
  Dices,
  LoaderCircle,
  LogOut,
  Save,
  Server,
  ShieldCheck,
  UserPlus,
  UserRound,
} from 'lucide-react';
import {
  PasswordSchema,
  PlayerNameSchema,
  UsernameSchema,
} from '@js/shared';
import { getHeroAvatarUrl } from '../../assets/hero-visuals';
import { useAuthStore } from '../../stores/auth-store';
import { resolveHeroVisualId, useHeroGenderStore } from '../../stores/hero-gender-store';
import { usePlayerStore } from '../../stores/player-store';
import { useUiStore } from '../../stores/ui-store';
import { formatNumber } from '../../lib/format';
import { playerApi } from '../../net/http';
import { ModalHeader } from '../components/ModalChrome';
import { ParallaxStage } from '../kit';
import { FOCUS_RING, TOUCH_TARGET } from '../lib/styles';

type AuthTab = 'login' | 'register';

interface FieldErrors {
  username?: string;
  password?: string;
  name?: string;
}

interface ServerMessage {
  tone: 'success' | 'error' | 'info';
  text: string;
}

const INPUT_CLASS =
  'min-h-[48px] w-full rounded-xl border bg-ink-950/45 px-3.5 text-sm text-mist-100 placeholder:text-mist-500 outline-none transition-[border-color,background-color,box-shadow] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] focus:border-gold-300/70 focus:bg-ink-950/70 focus:ring-2 focus:ring-gold-300/25';

export const RANDOM_NAME_FAILURE_MESSAGE = '随机起名失败，请重试';

interface RandomNameFailureHandlers {
  setRegisterError: (message: string | null) => void;
  setRenameError: (message: string | null) => void;
  pushToast: (toast: {
    tone: 'error';
    title: string;
    message: string;
  }) => void;
}

export function notifyRandomNameFailure(
  target: 'register' | 'rename',
  handlers: RandomNameFailureHandlers,
): void {
  if (target === 'register') {
    handlers.setRegisterError(RANDOM_NAME_FAILURE_MESSAGE);
  } else {
    handlers.setRenameError(RANDOM_NAME_FAILURE_MESSAGE);
  }
  handlers.pushToast({
    tone: 'error',
    title: '随机起名失败',
    message: RANDOM_NAME_FAILURE_MESSAGE,
  });
}

export function AuthModal() {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const heroGender = useHeroGenderStore((state) => state.gender);
  const genderSaving = useHeroGenderStore((state) => state.saving);
  const setHeroGender = useHeroGenderStore((state) => state.setGender);
  const authAvatarUrl = getHeroAvatarUrl(resolveHeroVisualId('hero_main', heroGender));
  const status = useAuthStore((state) => state.status);
  const error = useAuthStore((state) => state.error);
  const user = useAuthStore((state) => state.user);
  const serverUrl = useAuthStore((state) => state.serverUrl);
  const guestLogin = useAuthStore((state) => state.guestLogin);
  const login = useAuthStore((state) => state.login);
  const register = useAuthStore((state) => state.register);
  const logout = useAuthStore((state) => state.logout);
  const setServerUrl = useAuthStore((state) => state.setServerUrl);
  const player = usePlayerStore((state) => state.snapshot?.player ?? null);
  const closeModal = useUiStore((state) => state.closeModal);
  const openModal = useUiStore((state) => state.openModal);

  const [tab, setTab] = useState<AuthTab>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [guestName, setGuestName] = useState('');
  const [guestNameError, setGuestNameError] = useState<string | null>(null);
  const [nameSuggestionLoading, setNameSuggestionLoading] = useState(false);
  const [renameDraft, setRenameDraft] = useState(player?.name ?? '');
  const [renameError, setRenameError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [serverInput, setServerInput] = useState(serverUrl);
  const [serverMessage, setServerMessage] = useState<ServerMessage | null>(null);

  useEffect(() => {
    setServerInput(serverUrl);
  }, [serverUrl]);

  useEffect(() => {
    if (player?.name) setRenameDraft(player.name);
  }, [player?.name]);

  const busy = status === 'loading';

  const drawRandomName = async (target: 'guest' | 'register' | 'rename') => {
    if (nameSuggestionLoading || busy || renaming) return;
    setNameSuggestionLoading(true);
    if (target === 'guest') {
      setGuestNameError(null);
    } else if (target === 'register') {
      setFieldErrors((prev) => ({ ...prev, name: undefined }));
    } else {
      setRenameError(null);
    }
    try {
      const result = await playerApi.randomNames(1);
      const suggestion = result.names[0];
      if (!suggestion) throw new Error('random names response was empty');
      if (target === 'guest') {
        setGuestName(suggestion);
        setGuestNameError(null);
      } else if (target === 'register') {
        setName(suggestion);
        setFieldErrors((prev) => ({ ...prev, name: undefined }));
      } else {
        setRenameDraft(suggestion);
      }
    } catch {
      if (target === 'guest') {
        setGuestNameError(RANDOM_NAME_FAILURE_MESSAGE);
        useUiStore.getState().pushToast({
          tone: 'error',
          title: '随机起名失败',
          message: RANDOM_NAME_FAILURE_MESSAGE,
        });
      } else {
        notifyRandomNameFailure(target, {
          setRegisterError: (message) =>
            setFieldErrors((prev) => ({ ...prev, name: message ?? undefined })),
          setRenameError,
          pushToast: (toast) => useUiStore.getState().pushToast(toast),
        });
      }
    } finally {
      setNameSuggestionLoading(false);
    }
  };

  const handleRename = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (renaming) return;
    const parsed = PlayerNameSchema.safeParse(renameDraft.trim());
    if (!parsed.success) {
      setRenameError(parsed.error.issues[0]?.message ?? '道号需为 1–24 个字符');
      return;
    }
    setRenaming(true);
    setRenameError(null);
    try {
      const result = await usePlayerStore.getState().rename(parsed.data);
      if (!result) return;
      setRenameDraft(result.name);
      useUiStore.getState().pushToast({
        tone: 'success',
        title: result.previousName === result.name ? '道号未变更' : `道号已改为「${result.name}」`,
      });
    } finally {
      setRenaming(false);
    }
  };

  const handleGuest = async () => {
    if (busy) return;
    setFormError(null);
    setGuestNameError(null);
    const trimmed = guestName.trim();
    if (trimmed.length > 0) {
      const parsed = PlayerNameSchema.safeParse(trimmed);
      if (!parsed.success) {
        setGuestNameError(parsed.error.issues[0]?.message ?? '昵称需为 1–24 个字符');
        return;
      }
      const ok = await guestLogin(parsed.data);
      if (ok) closeModal();
      return;
    }
    const ok = await guestLogin();
    if (ok) closeModal();
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setFormError(null);

    const usernameResult = UsernameSchema.safeParse(username.trim());
    const passwordResult = PasswordSchema.safeParse(password);
    const trimmedName = name.trim();
    const nameResult =
      tab === 'register' && trimmedName.length > 0
        ? PlayerNameSchema.safeParse(trimmedName)
        : null;

    const errors: FieldErrors = {};
    if (!usernameResult.success) {
      errors.username = usernameResult.error.issues[0]?.message ?? '用户名格式不正确';
    }
    if (!passwordResult.success) {
      errors.password = passwordResult.error.issues[0]?.message ?? '密码格式不正确';
    }
    if (nameResult !== null && !nameResult.success) {
      errors.name = nameResult.error.issues[0]?.message ?? '昵称需为 1–24 个字符';
    }
    setFieldErrors(errors);

    if (
      Object.keys(errors).length > 0 ||
      !usernameResult.success ||
      !passwordResult.success ||
      (nameResult !== null && !nameResult.success)
    ) {
      return;
    }

    const ok =
      tab === 'login'
        ? await login({ username: usernameResult.data, password: passwordResult.data })
        : await register(
            nameResult !== null && nameResult.success
              ? {
                  username: usernameResult.data,
                  password: passwordResult.data,
                  name: nameResult.data,
                }
              : { username: usernameResult.data, password: passwordResult.data },
          );

    if (ok) {
      setPassword('');
      closeModal();
    }
  };

  const handleServerSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const result = setServerUrl(serverInput);
    if (!result.ok) {
      setServerMessage({
        tone: 'error',
        text: result.error ?? '服务器地址格式不正确，请输入 http(s) 地址或留空。',
      });
      return;
    }
    setFormError(null);
    setFieldErrors({});
    if (result.changed) {
      const normalized = useAuthStore.getState().serverUrl;
      setServerInput(normalized);
      setServerMessage({
        tone: 'success',
        text: `服务器已切换为 ${normalized || '同源代理'}，请重新入籍或登录。`,
      });
    } else {
      setServerMessage({ tone: 'info', text: '当前已是该服务器' });
    }
  };

  const handleLogout = () => {
    logout();
    openModal({ type: 'auth' });
  };

  const inlineError = formError ?? error;
  const displayName = player?.name ?? user?.username ?? '云城修士';
  const accountType = user ? (user.isGuest ? '游客' : '账号') : '未入籍';

  return (
    <div className="relative flex max-h-[calc(100vh_-_16px)] min-h-0 w-full flex-col overflow-hidden rounded-2xl">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0 opacity-28">
        <ParallaxStage
          sceneSrc="/assets/ui/redesign/parallax/login_scene.webp"
          midSrc="/assets/ui/redesign/parallax/login_mid.webp"
          nearSrc="/assets/ui/redesign/parallax/login_near.webp"
          className="h-full w-full"
          intensity={6}
        />
      </div>
      <div className="relative z-[1] flex min-h-0 flex-1 flex-col bg-ink-950/72 backdrop-blur-[4px]">
      <ModalHeader
        title={isAuthenticated ? '云城户籍' : '入籍浮空城'}
        subtitle={
          isAuthenticated
            ? '管理你的账号、服务器与出征身份。'
            : '游客一键开局，或使用账号登录保存进度。'
        }
        icon={
          isAuthenticated ? (
            <UserRound size={20} strokeWidth={1.9} aria-hidden="true" />
          ) : (
            <ShieldCheck size={20} strokeWidth={1.9} aria-hidden="true" />
          )
        }
        onClose={closeModal}
      />

      <div className="thin-scroll min-h-0 flex-1 overflow-y-auto px-3 py-1.5 sm:px-4 sm:py-2">
        {isAuthenticated ? (
          <section aria-label="当前账号" className="rounded-2xl border border-gold-300/25 bg-ink-950/40 p-3">
            <div className="flex items-center gap-3">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-gold-200/85 bg-ink-800 font-display text-lg font-semibold text-gold-200">
                {authAvatarUrl ? (
                  <img
                    key={authAvatarUrl}
                    src={authAvatarUrl}
                    alt=""
                    draggable={false}
                    className="h-full w-full object-cover object-top"
                    onError={(event) => {
                      event.currentTarget.style.display = 'none';
                    }}
                  />
                ) : null}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <p className="truncate font-display text-base font-semibold text-mist-100">
                    {displayName}
                  </p>
                  <span className="rounded-md border border-gold-300/30 bg-gold-400/10 px-1.5 py-0.5 text-[10px] leading-none text-gold-200">
                    {accountType}
                  </span>
                </div>
                <p className="mt-1 truncate text-xs text-mist-300">
                  账号：{user?.username ?? '—'}
                </p>
                <p className="tabular mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-mist-300">
                  <span>战力 {formatNumber(player?.combatPower ?? 0)}</span>
                  <span className="max-w-full truncate text-mist-500">
                    服务器：{serverUrl || '同源代理'}
                  </span>
                </p>
                <div className="mt-2 flex items-center gap-2">
                  <span className="text-[11px] text-mist-400">主角形象</span>
                  <div className="inline-flex overflow-hidden rounded-lg border border-gold-300/40 bg-ink-950/75">
                    {(['MALE', 'FEMALE'] as const).map((g) => {
                      const active = heroGender === g;
                      return (
                        <button
                          key={g}
                          type="button"
                          disabled={genderSaving}
                          onClick={() => {
                            void setHeroGender(g);
                            useUiStore.getState().pushToast({
                              tone: 'info',
                              title: g === 'FEMALE' ? '已切换为女主形象（云策）' : '已切换为男主形象（云策）',
                            });
                          }}
                          className={`min-h-[44px] min-w-[44px] px-3 py-1 text-xs font-bold transition-colors ${
                            active ? 'bg-gold-300 text-ink-950' : 'text-mist-200 hover:bg-white/10'
                          }`}
                        >
                          {g === 'MALE' ? '男主' : '女主'}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <form onSubmit={(event) => void handleRename(event)} className="mt-2.5 space-y-1.5">
                  <label htmlFor="auth-rename-input" className="block text-[11px] text-mist-400">
                    道号改名
                  </label>
                  <div className="flex items-stretch gap-1.5">
                    <input
                      id="auth-rename-input"
                      name="rename"
                      type="text"
                      value={renameDraft}
                      maxLength={24}
                      onChange={(event) => {
                        setRenameDraft(event.target.value);
                        setRenameError(null);
                      }}
                      disabled={renaming}
                      aria-invalid={renameError ? true : undefined}
                      className={`${INPUT_CLASS} min-w-0 flex-1 border-gold-300/20 disabled:opacity-60`}
                    />
                    <button
                      type="button"
                      disabled={renaming || nameSuggestionLoading || busy}
                      onClick={() => void drawRandomName('rename')}
                      className={`inline-flex min-h-[48px] shrink-0 items-center justify-center gap-1 rounded-xl border border-gold-300/30 px-2.5 text-[12px] font-semibold text-gold-100 disabled:opacity-45 ${FOCUS_RING}`}
                    >
                      <Dices size={14} aria-hidden="true" />
                      随机
                    </button>
                    <button
                      type="submit"
                      disabled={renaming || busy}
                      className={`inline-flex min-h-[48px] shrink-0 items-center justify-center rounded-xl border border-jade-400/40 bg-jade-500/15 px-3 text-[12px] font-semibold text-jade-200 disabled:opacity-45 ${FOCUS_RING}`}
                    >
                      {renaming ? '保存中…' : '改名'}
                    </button>
                  </div>
                  {renameError ? (
                    <p role="alert" className="text-[11px] leading-snug text-cinnabar-400">
                      {renameError}
                    </p>
                  ) : null}
                </form>
              </div>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className={`ghost-button mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold text-cinnabar-400 ${TOUCH_TARGET} ${FOCUS_RING} transition-[transform,background-color] duration-150 active:scale-[0.98]`}
            >
              <LogOut size={16} strokeWidth={2} aria-hidden="true" />
              退出登录
            </button>
          </section>
        ) : (
          <>
            <div className="rounded-xl border border-gold-300/18 bg-ink-950/25 p-2">
              {tab === 'login' ? (
                <>
                  <p className="mb-1 text-[11px] font-medium text-gold-200/85">
                    游客快速入籍（无需注册）
                  </p>
                  <div className="mb-1.5 flex items-stretch gap-1.5">
                    <input
                      type="text"
                      value={guestName}
                      maxLength={24}
                      onChange={(event) => {
                        setGuestName(event.target.value);
                        if (guestNameError) setGuestNameError(null);
                      }}
                      placeholder="开局道号（可选，留空由系统分配）"
                      aria-label="游客开局道号"
                      className={`${INPUT_CLASS} min-h-[40px] min-w-0 flex-1 border-gold-300/20 text-xs`}
                    />
                    <button
                      type="button"
                      disabled={busy || nameSuggestionLoading}
                      onClick={() => void drawRandomName('guest')}
                      className={`inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1 rounded-xl border border-gold-300/30 px-2.5 text-[12px] font-semibold text-gold-100 disabled:opacity-45 ${FOCUS_RING}`}
                    >
                      {nameSuggestionLoading ? (
                        <LoaderCircle size={13} aria-hidden="true" className="animate-spin" />
                      ) : (
                        <Dices size={13} aria-hidden="true" />
                      )}
                      随机
                    </button>
                  </div>
                  {guestNameError ? (
                    <p role="alert" className="mb-1 text-[11px] leading-snug text-cinnabar-400">
                      {guestNameError}
                    </p>
                  ) : null}
                </>
              ) : null}
              <button
                type="button"
                onClick={() => void handleGuest()}
                disabled={busy}
                className={`gold-cta inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full px-5 py-2 text-sm font-bold tracking-wide disabled:cursor-wait disabled:opacity-65 ${TOUCH_TARGET} ${FOCUS_RING} transition-[transform,filter] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98]`}
              >
                {busy ? (
                  <LoaderCircle size={17} strokeWidth={2} aria-hidden="true" className="animate-spin" />
                ) : (
                  <UserPlus size={17} strokeWidth={2} aria-hidden="true" />
                )}
                {busy ? '入籍中…' : '游客一键开局'}
              </button>
            </div>

            <div className="my-1 flex items-center gap-2 text-[12px] tracking-wider text-mist-400">
              <span className="h-px flex-1 bg-gold-300/15" />
              或使用账号
              <span className="h-px flex-1 bg-gold-300/15" />
            </div>

            <div
              role="tablist"
              aria-label="账号入口"
              className="flex items-center gap-1 rounded-xl border border-gold-300/20 bg-ink-950/30 p-0.5"
            >
              {(
                [
                  { key: 'login', label: '账号登录' },
                  { key: 'register', label: '注册账号' },
                ] as const
              ).map((item) => {
                const active = tab === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    aria-controls="auth-form-panel"
                    disabled={busy}
                    onClick={() => {
                      setTab(item.key);
                      setFieldErrors({});
                      setFormError(null);
                    }}
                    className={`inline-flex min-h-[40px] flex-1 items-center justify-center rounded-lg border px-3 text-xs font-semibold transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.98] disabled:cursor-wait disabled:opacity-60 lg:min-h-[44px] sm:text-sm ${FOCUS_RING} ${
                      active
                        ? 'border-gold-300/60 bg-gold-300/20 text-gold-100'
                        : 'border-transparent text-mist-300 hover:bg-ink-800/40'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>

            <form
              id="auth-form-panel"
              role="tabpanel"
              onSubmit={(event) => void handleSubmit(event)}
              noValidate
              className="mt-1.5 flex flex-col gap-1"
            >
              <div className={tab === 'login' ? 'grid grid-cols-2 gap-2' : 'flex flex-col gap-1.5'}>
              <div>
                <label htmlFor="auth-username" className="mb-0.5 block text-[12px] font-medium text-mist-100">
                  用户名
                </label>
                <input
                  id="auth-username"
                  name="username"
                  type="text"
                  value={username}
                  onChange={(event) => {
                    setUsername(event.target.value);
                    if (fieldErrors.username) {
                      setFieldErrors((prev) => ({ ...prev, username: undefined }));
                    }
                  }}
                  autoComplete="username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder="3–32 位账号"
                  aria-invalid={fieldErrors.username ? true : undefined}
                  aria-describedby={fieldErrors.username ? 'auth-username-error' : undefined}
                  className={`${INPUT_CLASS} min-h-[44px] ${
                    fieldErrors.username ? 'border-cinnabar-500/70' : 'border-gold-300/20'
                  }`}
                />
                {fieldErrors.username ? (
                  <p id="auth-username-error" className="mt-0.5 text-[12px] leading-snug text-cinnabar-400">
                    {fieldErrors.username}
                  </p>
                ) : null}
              </div>

              <div>
                <label htmlFor="auth-password" className="mb-0.5 block text-[12px] font-medium text-mist-100">
                  密码
                </label>
                <input
                  id="auth-password"
                  name="password"
                  type="password"
                  value={password}
                  onChange={(event) => {
                    setPassword(event.target.value);
                    if (fieldErrors.password) {
                      setFieldErrors((prev) => ({ ...prev, password: undefined }));
                    }
                  }}
                  autoComplete={tab === 'login' ? 'current-password' : 'new-password'}
                  placeholder="至少 6 位"
                  aria-invalid={fieldErrors.password ? true : undefined}
                  aria-describedby={fieldErrors.password ? 'auth-password-error' : undefined}
                  className={`${INPUT_CLASS} min-h-[44px] ${
                    fieldErrors.password ? 'border-cinnabar-500/70' : 'border-gold-300/20'
                  }`}
                />
                {fieldErrors.password ? (
                  <p id="auth-password-error" className="mt-0.5 text-[12px] leading-snug text-cinnabar-400">
                    {fieldErrors.password}
                  </p>
                ) : null}
              </div>
              </div>

              {tab === 'register' ? (
                <div>
                  <label htmlFor="auth-name" className="mb-1 block text-xs font-medium text-mist-100">
                    昵称（可选）
                  </label>
                  <div className="flex items-stretch gap-1.5">
                    <input
                      id="auth-name"
                      name="name"
                      type="text"
                      value={name}
                      maxLength={24}
                      onChange={(event) => {
                        setName(event.target.value);
                        if (fieldErrors.name) {
                          setFieldErrors((prev) => ({ ...prev, name: undefined }));
                        }
                      }}
                      autoComplete="nickname"
                      placeholder="1–24 个字符，留空由系统取名"
                      aria-invalid={fieldErrors.name ? true : undefined}
                      aria-describedby={fieldErrors.name ? 'auth-name-error' : undefined}
                      className={`${INPUT_CLASS} min-w-0 flex-1 ${
                        fieldErrors.name ? 'border-cinnabar-500/70' : 'border-gold-300/20'
                      }`}
                    />
                    <button
                      type="button"
                      disabled={busy || nameSuggestionLoading}
                      onClick={() => void drawRandomName('register')}
                      className={`inline-flex min-h-[48px] shrink-0 items-center justify-center gap-1 rounded-xl border border-gold-300/30 px-3 text-[12px] font-semibold text-gold-100 disabled:opacity-45 ${FOCUS_RING}`}
                    >
                      {nameSuggestionLoading ? (
                        <LoaderCircle size={14} aria-hidden="true" className="animate-spin" />
                      ) : (
                        <Dices size={14} aria-hidden="true" />
                      )}
                      随机起名
                    </button>
                  </div>
                  {fieldErrors.name ? (
                    <p id="auth-name-error" className="mt-1 text-[11px] leading-snug text-cinnabar-400">
                      {fieldErrors.name}
                    </p>
                  ) : null}
                </div>
              ) : null}

              {inlineError ? (
                <div
                  role="alert"
                  className="flex items-start gap-1.5 rounded-xl border border-cinnabar-500/40 bg-cinnabar-600/10 px-2.5 py-2 text-[11px] leading-snug text-cinnabar-400 sm:text-xs"
                >
                  <CircleExclamationPoint size={14} strokeWidth={2} aria-hidden="true" className="mt-0.5 shrink-0" />
                  <span className="min-w-0 break-words">{inlineError}</span>
                </div>
              ) : null}

              <button
                type="submit"
                disabled={busy}
                className={`inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full border border-gold-300/65 bg-[linear-gradient(90deg,rgba(199,70,54,0.88),rgba(176,56,42,0.86))] px-5 py-2 text-sm font-semibold tracking-wide text-[#fbf6e8] shadow-[0_6px_16px_rgba(120,28,20,0.34)] transition-[transform,filter] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:brightness-110 active:scale-[0.98] disabled:cursor-wait disabled:opacity-65 ${TOUCH_TARGET} ${FOCUS_RING}`}
              >
                {busy ? (
                  <LoaderCircle size={16} strokeWidth={2} aria-hidden="true" className="animate-spin" />
                ) : null}
                {busy
                  ? tab === 'login'
                    ? '登录中…'
                    : '注册中…'
                  : tab === 'login'
                    ? '登录云城'
                    : '注册并入籍'}
              </button>
            </form>
          </>
        )}

        <details className="mt-1.5 rounded-xl border border-gold-300/18 bg-ink-950/35 px-2.5 py-1">
          <summary className="flex min-h-[32px] cursor-pointer list-none items-center justify-between gap-2 text-[12px] font-medium text-mist-300 hover:text-gold-200 lg:min-h-[36px]">
            <span className="inline-flex items-center gap-1.5">
              <Server size={13} strokeWidth={2} aria-hidden="true" className="text-gold-300" />
              切换区服
            </span>
            <span className="text-[11px] text-mist-400">
              {serverUrl ? '已选自定义区服' : '默认云城区服'}
            </span>
          </summary>
          <form onSubmit={handleServerSubmit} className="mt-2 space-y-1.5 border-t border-gold-300/12 pt-2">
            <label htmlFor="auth-server-url" className="sr-only">
              服务器地址
            </label>
            <div className="flex items-stretch gap-1.5">
              <input
                id="auth-server-url"
                name="serverUrl"
                type="text"
                inputMode="url"
                value={serverInput}
                onChange={(event) => setServerInput(event.target.value)}
                autoComplete="url"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                placeholder="http://localhost:3001"
                aria-describedby="auth-server-hint"
                disabled={busy}
                className={`${INPUT_CLASS} min-w-0 flex-1 border-gold-300/20 disabled:cursor-wait disabled:opacity-60`}
              />
              <button
                type="submit"
                disabled={busy}
                className={`ghost-button inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl px-3 text-[12px] font-semibold disabled:cursor-wait disabled:opacity-60 ${TOUCH_TARGET} ${FOCUS_RING} transition-[transform,background-color] duration-150 active:scale-[0.97]`}
              >
                <Save size={14} strokeWidth={2} aria-hidden="true" />
                保存并应用
              </button>
            </div>
            <p id="auth-server-hint" className="text-[12px] leading-snug text-mist-400">
              留空使用当前站点代理（开发环境默认转发到 3001）。
            </p>
            {serverMessage ? (
              <p
                role={serverMessage.tone === 'error' ? 'alert' : 'status'}
                className={`text-[12px] leading-snug ${
                  serverMessage.tone === 'error'
                    ? 'text-cinnabar-400'
                    : serverMessage.tone === 'success'
                      ? 'text-jade-300'
                      : 'text-gold-200'
                }`}
              >
                {serverMessage.text}
              </p>
            ) : null}
          </form>
        </details>
      </div>
      </div>
    </div>
  );
}
