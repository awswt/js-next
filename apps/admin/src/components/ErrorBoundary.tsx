import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  scopeLabel?: string;
  resetKey?: string;
  children: ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

/** 独立运营后台错误边界：防止单个页面或配置页签异常拖垮整站。 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  override componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (prevProps.resetKey !== this.props.resetKey && this.state.error !== null) {
      this.setState({ error: null });
    }
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(`[Admin ErrorBoundary:${this.props.scopeLabel ?? 'root'}]`, error, info);
  }

  override render(): ReactNode {
    if (!this.state.error) {
      return this.props.children;
    }
    return (
      <div className="admin-card mx-auto my-6 max-w-xl border-red-500/40 bg-red-950/20 p-6">
        <div className="flex items-start gap-3">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-400" />
          <div className="min-w-0 flex-1 space-y-2">
            <h2 className="text-[15px] font-semibold text-red-200">
              {this.props.scopeLabel ? `${this.props.scopeLabel}渲染异常` : '页面渲染异常'}
            </h2>
            <p className="text-[13px] text-[var(--color-fg-muted)]">
              当前模块发生前端异常，已由隔离边界拦截，不会影响左侧导航及其他后台模块。
            </p>
            <pre className="overflow-x-auto rounded border border-red-500/30 bg-[#0d1118] p-2.5 font-mono text-[12px] text-red-200">
              {this.state.error.message || '未知运行时错误'}
            </pre>
            <button
              type="button"
              className="admin-btn-secondary ui-trans inline-flex items-center gap-1.5"
              onClick={() => this.setState({ error: null })}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              重新加载该模块
            </button>
          </div>
        </div>
      </div>
    );
  }
}
