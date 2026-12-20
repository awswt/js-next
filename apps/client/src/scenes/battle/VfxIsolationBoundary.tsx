import { Component, type ErrorInfo, type ReactNode } from 'react';

interface VfxIsolationBoundaryProps {
  children: ReactNode;
}

interface VfxIsolationBoundaryState {
  failed: boolean;
}

/**
 * 仅隔离战斗特效子树：粒子/Shader 初始化或渲染抛错时卸载该子树，
 * 战斗单位、动作节拍、HUD 与权威结算链路保持运行。
 */
export class VfxIsolationBoundary extends Component<
  VfxIsolationBoundaryProps,
  VfxIsolationBoundaryState
> {
  override state: VfxIsolationBoundaryState = { failed: false };

  static getDerivedStateFromError(): VfxIsolationBoundaryState {
    return { failed: true };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.warn('[VfxIsolationBoundary] 战斗特效层异常，已仅停用特效，不影响战斗流程与结算：', error.message, info.componentStack);
  }

  override render(): ReactNode {
    return this.state.failed ? null : this.props.children;
  }
}
