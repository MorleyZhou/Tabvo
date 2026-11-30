import { createRoot, type Root } from 'react-dom/client';
import { type ComponentType, useSyncExternalStore } from 'react';
import type { SidebarComponent, ViewContext, ViewParams } from './types';
import { ErrorBoundary } from '../ui/primitives';
export type ViewProps = { ctx: ViewContext; params: ViewParams };
export function createReactView(
  meta: { id: string; title: string; icon: string },
  Component: ComponentType<ViewProps>,
): SidebarComponent {
  let root: Root | undefined;
  let params: ViewParams = {};
  const listeners = new Set<() => void>();
  function Content({ ctx }: { ctx: ViewContext }) {
    const value = useSyncExternalStore(
      (listener) => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
      () => params,
    );
    return (
      <ErrorBoundary>
        <Component ctx={ctx} params={value} />
      </ErrorBoundary>
    );
  }
  return {
    id: meta.id,
    icon: meta.icon,
    get title() {
      return meta.title;
    },
    mount(container, ctx) {
      root = createRoot(container);
      root.render(<Content ctx={ctx} />);
    },
    onActivate(next) {
      params = next ?? {};
      for (const listener of listeners) listener();
    },
    onDeactivate() {},
    unmount() {
      root?.unmount();
      root = undefined;
      params = {};
      listeners.clear();
    },
  };
}
