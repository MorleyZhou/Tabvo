import { lazy, Suspense, useEffect, useState } from 'react';
import { renderApp } from '../../src/ui/bootstrap';
import { useTabvo, useT, notice } from '../../src/ui/store';
import { componentRegistry } from '../../src/widget-system/builtins';
import { registerWorkspaceSidebarLinks } from '../../src/workspace/sidebar-link';
import { registerWorkspacePage } from '../../src/platform/workspace';
import { navigateWorkspace, useWorkspaceRoute } from '../../src/workspace/navigation';
import { WorkbenchGrid } from '../../src/workspace/WorkbenchGrid';
import { ComponentDocumentHost } from '../../src/workspace/ComponentDocumentHost';

const Settings = lazy(() =>
  import('../../src/components/dialogs/Settings').then((m) => ({ default: m.Settings })),
);

function Newtab() {
  const { snapshot, error } = useTabvo();
  const t = useT();
  const route = useWorkspaceRoute();
  const documentRoute = route.kind === 'component' || route.kind === 'new-component';
  const [settings, setSettings] = useState(false);
  useEffect(() => registerWorkspacePage(), []);
  useEffect(() => registerWorkspaceSidebarLinks(window, componentRegistry, notice), []);
  useEffect(() => {
    if (route.kind === 'settings') setSettings(true);
  }, [route.kind]);
  useEffect(() => {
    document.documentElement.lang = snapshot?.settings.language ?? 'zh-CN';
  }, [snapshot?.settings.language]);
  return (
    <main className={'newtab-app ' + (documentRoute ? 'document-route' : 'workbench-home')}>
      {documentRoute ? (
        <ComponentDocumentHost route={route} />
      ) : (
        <WorkbenchGrid onSettings={() => setSettings(true)} />
      )}
      {error && (
        <div className="workbench-error" role="alert">
          {error}
        </div>
      )}
      <Suspense fallback={null}>
        {settings && (
          <Settings
            open
            onOpenChange={(open) => {
              setSettings(open);
              if (!open && route.kind === 'settings') navigateWorkspace({ kind: 'home' }, true);
            }}
          />
        )}
      </Suspense>
      {!snapshot && !error && (
        <span className="sr-only">{t('正在打开工作台', 'Opening workspace')}</span>
      )}
    </main>
  );
}
renderApp(<Newtab />);
