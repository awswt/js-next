import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import { RefreshCw, ShieldAlert } from 'lucide-react';

interface SceneErrorBoundaryProps {
  children: ReactNode;
  onReset?: () => void;
  onError?: (kind: 'error' | 'context-lost', message: string) => void;
  className?: string;
  /** 兜底文案语境：主城或战斗舞台（默认主城，兼容既有用法） */
  variant?: 'capital' | 'battle';
}

interface SceneErrorBoundaryState {
  hasError: boolean;
  kind: 'error' | 'context-lost' | null;
  message: string | null;
  retryKey: number;
}

/**
 * 3D 场景容错边界：
 * 1) 捕获渲染树抛出的运行时错误；
 * 2) 捕获 WebGL context lost 事件，展示可恢复的新国潮占位面板，绝不白屏。
 */
export class SceneErrorBoundary extends Component<SceneErrorBoundaryProps, SceneErrorBoundaryState> {
  private container: HTMLDivElement | null = null;

  override state: SceneErrorBoundaryState = {
    hasError: false,
    kind: null,
    message: null,
    retryKey: 0,
  };

  static getDerivedStateFromError(error: unknown): Partial<SceneErrorBoundaryState> {
    return {
      hasError: true,
      kind: 'error',
      message: error instanceof Error ? error.message : '3D 场景渲染出现未知异常',
    };
  }

  override componentDidMount(): void {
    this.container?.addEventListener('webglcontextlost', this.handleContextLost, true);
  }

  override componentDidUpdate(): void {
    // 容器节点在重试后可能变化，重复绑定由浏览器去重；先移除再绑定保证只保留一个监听。
    this.container?.removeEventListener('webglcontextlost', this.handleContextLost, true);
    this.container?.addEventListener('webglcontextlost', this.handleContextLost, true);
  }

  override componentWillUnmount(): void {
    this.container?.removeEventListener('webglcontextlost', this.handleContextLost, true);
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    this.props.onError?.('error', error.message);
    if (import.meta.env.DEV) {
      console.warn('[SceneErrorBoundary] 已捕获场景错误：', error.message, info.componentStack);
    }
  }

  private readonly handleContextLost = (event: Event): void => {
    event.preventDefault();
    this.props.onError?.('context-lost', 'WebGL 渲染上下文已丢失');
    this.setState({
      hasError: true,
      kind: 'context-lost',
      message: 'WebGL 渲染上下文已丢失，可能是显存不足或页面切到后台时间较长。',
    });
  };

  private readonly handleRetry = (): void => {
    this.props.onReset?.();
    this.setState((state) => ({
      hasError: false,
      kind: null,
      message: null,
      retryKey: state.retryKey + 1,
    }));
  };

  private readonly handleReload = (): void => {
    window.location.reload();
  };

  override render(): ReactNode {
    if (!this.state.hasError) {
      return (
        <div
          ref={(node) => {
            this.container = node;
          }}
          className={this.props.className ?? 'relative h-full w-full'}
        >
          <div key={this.state.retryKey} className="h-full w-full">
            {this.props.children}
          </div>
        </div>
      );
    }

    const isContextLost = this.state.kind === 'context-lost';
    const isBattle = this.props.variant === 'battle';
    const title = isContextLost
      ? isBattle
        ? '战场灵光中断'
        : '灵境显化中断'
      : isBattle
        ? '战斗舞台暂时中断'
        : '主城暂时云雾遮蔽';
    const description = isContextLost
      ? 'WebGL 渲染上下文已丢失，可能是显存不足或页面切到后台时间较长。'
      : isBattle
        ? '战斗回放在渲染时遇到异常，战报与已结算数据仍安全保存在权威服务端。'
        : '场景在渲染时遇到异常，你的主城数据仍安全保存在权威服务端。';
    const retryLabel = isBattle ? '重新进入战场' : '重新显化主城';
    const fallbackNote = isBattle
      ? '若仍无法恢复，请刷新页面（将返回主城），或检查设备是否支持 WebGL2。'
      : '若仍无法恢复，请在画质菜单切换到「省电」后重试，或检查设备是否支持 WebGL2。';
    return (
      <div
        ref={(node) => {
          this.container = node;
        }}
        role="alert"
        style={{ pointerEvents: 'auto' }}
        className={`relative flex h-full w-full items-center justify-center overflow-hidden bg-[#071d24] ${this.props.className ?? ''}`}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-70"
          style={{
            background:
              'radial-gradient(circle at 50% 35%, rgba(63,165,142,0.28), transparent 48%), radial-gradient(circle at 80% 80%, rgba(196,71,51,0.16), transparent 42%), linear-gradient(160deg, #0b3035 0%, #061a1e 70%)',
          }}
        />
        <div className="glass-card-strong relative mx-4 flex w-full max-w-[460px] flex-col items-center gap-4 rounded-3xl px-6 py-7 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-[#f0d28f]/45 bg-[#c44733]/20 text-[#f0d28f]">
            {isContextLost ? <ShieldAlert size={28} /> : <RefreshCw size={28} />}
          </div>
          <div>
            <p className="font-display text-xl font-semibold tracking-[0.12em] text-[#f8e7be]">
              {title}
            </p>
            <p className="mt-2 text-sm leading-6 text-[#b8d2c9]">
              {this.state.message ?? description}
            </p>
          </div>
          <div className="flex w-full flex-col gap-2 sm:flex-row">
            <button
              type="button"
              onClick={this.handleRetry}
              className="jade-button min-h-[48px] min-w-[48px] flex-1 rounded-xl px-4 text-sm font-semibold tracking-wide transition-transform active:scale-[0.98]"
            >
              {retryLabel}
            </button>
            <button
              type="button"
              onClick={this.handleReload}
              className="ghost-button min-h-[48px] min-w-[48px] flex-1 rounded-xl px-4 text-sm font-semibold tracking-wide transition-transform active:scale-[0.98]"
            >
              刷新页面
            </button>
          </div>
          <p className="text-xs text-[#7b9d94]">
            {fallbackNote}
          </p>
        </div>
      </div>
    );
  }
}
