import { publishSidebarView } from '../platform/browser';
import { readWorkspaceRoute } from '../platform/workspace';
import { WorkspaceSidebarLinkController } from '../platform/workspace-link';
import { registerWorkspaceReturn } from '../platform/workspace-return';
import type { ComponentRegistry } from '../widget-system/registry';

export function registerWorkspaceSidebarLinks(
  page: Window,
  registry: ComponentRegistry,
  onError: (error: unknown) => void,
): () => void {
  const unsubscribeReturns = registerWorkspaceReturn(page, onError);
  const controller = new WorkspaceSidebarLinkController(
    (type) => registry.get(type)?.sidebar?.id,
    publishSidebarView,
  );
  const sync = () => {
    if (!page.document.hidden)
      void controller.navigate(readWorkspaceRoute(page.location.hash)).catch(onError);
  };
  const release = () => {
    void controller.release().catch(onError);
  };
  page.addEventListener('hashchange', sync);
  page.addEventListener('popstate', sync);
  page.addEventListener('pagehide', release);
  page.document.addEventListener('visibilitychange', sync);
  const unsubscribe = registry.subscribe(sync);
  sync();
  return () => {
    unsubscribeReturns();
    unsubscribe();
    page.removeEventListener('hashchange', sync);
    page.removeEventListener('popstate', sync);
    page.removeEventListener('pagehide', release);
    page.document.removeEventListener('visibilitychange', sync);
    release();
  };
}
