import { lazy, Suspense, useEffect, useState } from 'react';
import { GearSix, SidebarSimple } from '@phosphor-icons/react';
import { renderApp } from '../../src/ui/bootstrap';
import { useTabvo, useT, act } from '../../src/ui/store';
import { openSidebarView } from '../../src/platform/browser';
import { registerWorkspacePage } from '../../src/platform/workspace';
import { navigateWorkspace, useWorkspaceRoute } from '../../src/workspace/navigation';
import { WorkbenchGrid } from '../../src/workspace/WorkbenchGrid';
const Settings = lazy(() =>
  import('../../src/components/Settings').then((m) => ({ default: m.Settings })),
);
const Sessions = lazy(() =>
  import('../../src/components/Sessions').then((m) => ({ default: m.Sessions })),
);
const CommandEntry = lazy(() =>
  import('../../src/components/CommandEntry').then((m) => ({ default: m.CommandEntry })),
);
const NotePage = lazy(() =>
  import('../../src/modules/notes/NotePage').then((m) => ({ default: m.NotePage })),
);
function Newtab() {
  const { snapshot, error } = useTabvo();
  const t = useT();
  const route = useWorkspaceRoute();
  const noteRoute = route.kind === 'note' || route.kind === 'new-note';
  const [settings, setSettings] = useState(false),
    [sessions, setSessions] = useState(false),
    [command, setCommand] = useState(false);
  useEffect(() => registerWorkspacePage(), []);
  useEffect(() => {
    if (route.kind === 'settings') setSettings(true);
  }, [route.kind]);
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setCommand((value) => !value);
      }
    };
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, []);
  useEffect(() => {
    document.documentElement.lang = snapshot?.settings.language ?? 'zh-CN';
  }, [snapshot?.settings.language]);
  const space = snapshot?.spaces.find((s) => s.id === snapshot.settings.currentSpaceId);
  const notes = [...(snapshot?.notes ?? [])].sort((a, b) => b.updatedAt - a.updatedAt);
  return (
    <main
      className={`newtab-app ${noteRoute ? 'note-route' : 'workbench-home'}`}
      style={{ '--space-color': space?.color ?? '#FF6A4D' } as React.CSSProperties}
    >
      {noteRoute && (
        <header className="workbench-header">
          <button
            className="brand-button"
            onClick={() => navigateWorkspace({ kind: 'home' })}
            aria-label={t('返回工作台首页', 'Back to workspace home')}
          >
            <img src="/brand/tabvo-symbol.svg" width="32" height="32" alt="" />
            <span>Tabvo</span>
          </button>
          <div className="header-actions">
            <button
              className="secondary open-sidebar-button"
              onClick={() =>
                act(openSidebarView('notes', route.kind === 'note' ? { noteId: route.noteId } : {}))
              }
            >
              <SidebarSimple size={16} />
              {t('打开侧栏', 'Open sidebar')}
            </button>
            <button
              className="icon-button"
              aria-label={t('设置', 'Settings')}
              onClick={() => setSettings(true)}
            >
              <GearSix size={19} />
            </button>
          </div>
        </header>
      )}
      {noteRoute ? (
        <Suspense fallback={<p className="loading">{t('正在打开便笺…', 'Opening your note…')}</p>}>
          <NotePage route={route} />
        </Suspense>
      ) : (
        <WorkbenchGrid
          onSettings={() => setSettings(true)}
          onSessions={() => setSessions(true)}
          onCommand={() => setCommand(true)}
        />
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
        {sessions && <Sessions open onOpenChange={setSessions} />}
        {command && (
          <CommandEntry
            open
            onOpenChange={setCommand}
            onNote={() =>
              navigateWorkspace(
                notes[0] ? { kind: 'note', noteId: notes[0].id } : { kind: 'new-note' },
              )
            }
            onNewNote={() => navigateWorkspace({ kind: 'new-note' })}
            onSettings={() => setSettings(true)}
            onSessions={() => setSessions(true)}
          />
        )}
      </Suspense>
    </main>
  );
}
renderApp(<Newtab />);
