import { createRoot } from 'react-dom/client';
import type { ReactNode } from 'react';
import { ErrorBoundary, Toasts } from './primitives';
import { prepareBrowserContext } from '../platform/browser';
import './styles.css';
export function renderApp(app: ReactNode) {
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
