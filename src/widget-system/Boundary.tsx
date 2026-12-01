import { Component, type ReactNode } from 'react';

export class WidgetBoundary extends Component<{ children: ReactNode }, { error: boolean }> {
  override state = { error: false };
  static getDerivedStateFromError() {
    return { error: true };
  }
  override render() {
    return this.state.error ? (
      <div className="widget-unavailable" role="alert">
        <span>组件暂不可用 / Component unavailable</span>
        <button className="text-button" onClick={() => this.setState({ error: false })}>
          重试 / Retry
        </button>
      </div>
    ) : (
      this.props.children
    );
  }
}
