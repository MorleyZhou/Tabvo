import { useSyncExternalStore } from 'react';
import { buildWorkspaceHash, readWorkspaceRoute, type WorkspaceRoute } from '../platform/workspace';
function subscribe(listener: () => void) {
  window.addEventListener('hashchange', listener);
  window.addEventListener('popstate', listener);
  return () => {
    window.removeEventListener('hashchange', listener);
    window.removeEventListener('popstate', listener);
  };
}
export function useWorkspaceRoute(): WorkspaceRoute {
  const hash = useSyncExternalStore(
    subscribe,
    () => window.location.hash,
    () => '#/',
  );
  return readWorkspaceRoute(hash);
}
export function navigateWorkspace(route: WorkspaceRoute, replace = false) {
  const hash = buildWorkspaceHash(route);
  if (replace) {
    const oldURL = window.location.href;
    history.replaceState(null, '', hash);
    window.dispatchEvent(
      new HashChangeEvent('hashchange', { oldURL, newURL: window.location.href }),
    );
  } else {
    window.location.hash = hash;
  }
}
