import { Component, type ReactNode } from 'react';

type VhsErrorBoundaryProps = {
  children: ReactNode;
  /** 切换影片或状态变化时自动重置错误态。 */
  resetKey?: string | number | null;
  /** 发生异常时展示的兜底内容；默认不渲染，让 Preview 保持普通海报模式。 */
  fallback?: ReactNode;
  /** 捕获到异常后的回调（例如退出 3D 舞台回到普通 Preview）。 */
  onError?: (error: Error) => void;
};

type VhsErrorBoundaryState = {
  hasError: boolean;
};

/**
 * 隔离所有 VHS 3D 渲染与懒加载异常（WebGL 创建失败、chunk 加载失败、运行时报错），
 * 防止异常向上冒泡导致整页黑屏。
 */
export class VhsErrorBoundary extends Component<VhsErrorBoundaryProps, VhsErrorBoundaryState> {
  declare props: Readonly<VhsErrorBoundaryProps>;
  declare state: VhsErrorBoundaryState;
  declare setState: (next: Partial<VhsErrorBoundaryState>) => void;

  constructor(props: VhsErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): VhsErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error): void {
    this.props.onError?.(error);
  }

  componentDidUpdate(prevProps: VhsErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false });
    }
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return this.props.fallback ?? null;
    }
    return this.props.children;
  }
}
