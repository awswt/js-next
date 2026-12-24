import { useState, type FormEvent } from 'react';
import { KeyRound, Lock, ShieldAlert } from 'lucide-react';

export function AuthGate({
  loading,
  error,
  notice,
  onSubmit,
}: {
  loading: boolean;
  error: string | null;
  notice?: string | null;
  onSubmit: (key: string) => void;
}) {
  const [inputKey, setInputKey] = useState('');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = inputKey.trim();
    if (!trimmed || loading) return;
    onSubmit(trimmed);
  };

  return (
    <div className="flex h-full w-full items-center justify-center bg-[var(--color-canvas)] px-4">
      <div className="admin-card w-full max-w-md bg-[var(--color-surface)] p-6 shadow-2xl">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-blue-500/35 bg-blue-500/15 text-blue-300">
            <Lock className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-[20px] leading-6 font-semibold tracking-tight text-[var(--color-fg)]">
              将神 · 运营工作台
            </h1>
            <p className="text-[12px] text-[var(--color-fg-muted)]">
              LiveOps Studio · 仅限授权运维人员访问
            </p>
          </div>
        </div>

        {notice && (
          <div className="mt-4 flex items-start gap-2 rounded-md border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[12px] text-amber-200">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <span>{notice}</span>
          </div>
        )}

        {error && (
          <div className="mt-4 rounded-md border border-red-500/40 bg-red-500/12 px-3 py-2 text-[12px] text-red-200">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <label className="block space-y-1.5">
            <span className="flex items-center gap-1.5 text-[12px] font-medium text-[var(--color-fg-muted)]">
              <KeyRound className="h-3.5 w-3.5" />
              管理密钥（ADMIN_CONSOLE_KEY）
            </span>
            <input
              type="password"
              autoComplete="off"
              spellCheck={false}
              className="admin-input ui-trans min-h-[44px] w-full font-mono"
              placeholder="输入服务端配置的 ADMIN_CONSOLE_KEY"
              value={inputKey}
              onChange={(e) => setInputKey(e.target.value)}
              disabled={loading}
              autoFocus
            />
          </label>

          <button
            type="submit"
            disabled={loading || !inputKey.trim()}
            className="admin-btn-primary ui-trans min-h-[44px] w-full !py-2.5"
          >
            {loading ? '正在验证并加载工作台…' : '验证密钥并进入'}
          </button>
        </form>

        <div className="mt-5 border-t border-[var(--color-line)] pt-3 text-[12px] leading-5 text-[var(--color-fg-subtle)]">
          安全说明：密钥仅保存在当前标签页内存与 <code className="font-mono text-slate-400">sessionStorage</code>，绝不写入 <code className="font-mono text-slate-400">localStorage</code>；关闭标签页即自动清除，连续失败将触发 10 分钟 IP 限流保护。
        </div>
      </div>
    </div>
  );
}
