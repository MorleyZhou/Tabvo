import { createRoot } from 'react-dom/client';
import type { ReactNode } from 'react';
import { ErrorBoundary, Toasts } from './primitives';
import { prepareBrowserContext } from '../platform/browser';
import { followSystemTheme, SYSTEM_THEME_QUERY } from './theme';
import '../styles/globals.css';
import './styles.css';
let stopTheme: (() => void) | undefined;
if (import.meta.hot) import.meta.hot.dispose(() => stopTheme?.());
export function renderApp(app: ReactNode) {
  stopTheme?.();
  stopTheme = followSystemTheme(document.documentElement, window.matchMedia(SYSTEM_THEME_QUERY));
  void prepareBrowserContext().catch(() => {
    /* API failure is shown when the user invokes an action. */
  });
  const element = document.getElementById('root');
  if (!element) throw new Error('Tabvo root missing');
  createRoot(element).render(
    <ErrorBoundary>
      {app}
      <Toasts />
    </ErrorBoundary>,
  );
}
