import { lazy, Suspense, useEffect, useState } from 'react';
import {
  ArrowUpRight,
  Command,
  GearSix,
  LockSimple,
  MagnifyingGlass,
  Notebook,
  Plus,
  SidebarSimple,
  ClockCounterClockwise,
  ArrowRight,
} from '@phosphor-icons/react';
import { renderApp } from '../../src/ui/bootstrap';
import { useTabvo, useT, act } from '../../src/ui/store';
import { openSidebarView, searchWeb } from '../../src/platform/browser';
import { registerWorkspacePage } from '../../src/platform/workspace';
import { navigateWorkspace, useWorkspaceRoute } from '../../src/workspace/navigation';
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
  useEffect(() => registerWorkspacePage(), []);
  useEffect(() => {
    if (route.kind === 'settings') setSettings(true);
  }, [route.kind]);
  const [time, setTime] = useState(new Date());
  const [query, setQuery] = useState('');
  const [settings, setSettings] = useState(false);
  const [sessions, setSessions] = useState(false);
  const [command, setCommand] = useState(false);
  useEffect(() => {
    const timer = setInterval(() => setTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setCommand((value) => !value);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
  useEffect(() => {
    document.documentElement.lang = snapshot?.settings.language ?? 'zh-CN';
  }, [snapshot?.settings.language]);
  const space = snapshot?.spaces.find((s) => s.id === snapshot.settings.currentSpaceId);
  const notes = [...(snapshot?.notes ?? [])].sort((a, b) => b.updatedAt - a.updatedAt);
  return (
    <main
      className={`newtab-app ${noteRoute ? 'note-route' : ''}`}
      style={{ '--space-color': space?.color ?? '#FF6A4D' } as React.CSSProperties}
    >
      <header className="workbench-header">
        <button
          className="brand-button"
          onClick={() => act(openSidebarView('favorites'))}
          aria-label={t('打开收藏侧栏', 'Open favorites sidebar')}
        >
          <img src="/brand/tabvo-symbol.svg" width="24" height="24" alt="" />
          <span>Tabvo</span>
        </button>
        <div className="header-actions">
          {noteRoute && (
            <button
              className="secondary open-sidebar-button"
              onClick={() =>
                act(openSidebarView('notes', route.kind === 'note' ? { noteId: route.noteId } : {}))
              }
            >
              <SidebarSimple size={16} />
              {t('打开侧栏', 'Open sidebar')}
            </button>
          )}

          <button className="text-button" onClick={() => act(openSidebarView('favorites'))}>
            <span className="space-dot" />
            {space?.name ?? 'Space'}
            <SidebarSimple size={15} />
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
      {noteRoute ? (
        <Suspense fallback={<p className="loading">{t('正在打开便笺…', 'Opening your note…')}</p>}>
          <NotePage route={route} />
        </Suspense>
      ) : (
        <div className="workbench-grid">
          <section className="clock-widget" aria-label={t('时间', 'Time')}>
            <time>{time.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</time>
            <p>
              {time.toLocaleDateString(snapshot?.settings.language === 'en' ? 'en-US' : 'zh-CN', {
                month: 'long',
                day: 'numeric',
                weekday: 'long',
              })}
            </p>
          </section>
          <form
            className="search-widget"
            onSubmit={(event) => {
              event.preventDefault();
              act(searchWeb(query));
            }}
          >
            <MagnifyingGlass size={19} />
            <input
              aria-label={t('搜索网页', 'Search the web')}
              placeholder={t('搜索，或从一个想法开始', 'Search, or start with a thought')}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <button className="icon-button" type="submit" aria-label={t('搜索', 'Search')}>
              <ArrowRight size={17} />
            </button>
          </form>
          <section className="widget-card notes-card">
            <div className="card-heading">
              <span>
                <Notebook size={16} />
                {t('便笺', 'Notes')}
              </span>
              <button
                className="icon-button"
                aria-label={t('新建便笺', 'New note')}
                onClick={() => navigateWorkspace({ kind: 'new-note' })}
              >
                <Plus size={16} />
              </button>
            </div>
            {notes.length ? (
              <div className="card-note-list">
                {notes.slice(0, 3).map((note) => (
                  <button
                    key={note.id}
                    onClick={() => navigateWorkspace({ kind: 'note', noteId: note.id })}
                  >
                    <span>{note.title}</span>
                    <ArrowUpRight size={13} />
                  </button>
                ))}
              </div>
            ) : (
              <button
                className="empty-note-button"
                onClick={() => navigateWorkspace({ kind: 'new-note' })}
              >
                <span>{t('留住一闪而过的想法。', 'Catch a passing thought.')}</span>
                <small>
                  {t('写下第一篇便笺', 'Write your first note')}
                  <ArrowUpRight size={12} />
                </small>
              </button>
            )}
          </section>
          <section className="widget-card sessions-card">
            <div className="card-heading">
              <span>
                <ClockCounterClockwise size={16} />
                {t('本机会话', 'Local sessions')}
              </span>
              <span className="count">{snapshot?.sessions.length ?? 0}</span>
            </div>
            <p>{t('把现在留好，稍后继续。', 'Keep your place. Come back later.')}</p>
            <button className="card-link" onClick={() => setSessions(true)}>
              {t('查看与保存会话', 'View and save sessions')}
              <ArrowUpRight size={14} />
            </button>
          </section>
          <button className="widget-card command-card" onClick={() => setCommand(true)}>
            <Command size={21} weight="light" />
            <strong>{t('快速命令', 'Quick commands')}</strong>
            <kbd>⌘ / Ctrl K</kbd>
          </button>
        </div>
      )}
      {error && (
        <div className="workbench-error" role="alert">
          {error}
        </div>
      )}
      <footer className="workbench-footer">
        <span>
          <LockSimple size={12} />
          {t('你的空间，只属于你。', 'Your space. Yours alone.')}
        </span>
        <button className="text-button" onClick={() => setCommand(true)}>
          <Command size={13} />
          {t('命令', 'Commands')}
        </button>
      </footer>
      <Suspense fallback={null}>
        {settings && (
          <Settings
            open
            onOpenChange={(open) => {
              setSettings(open);
              if (!open && route.kind === 'settings') navigateWorkspace({ kind: 'home' }, true);
            }}
          />
        )}{' '}
        {sessions && <Sessions open onOpenChange={setSessions} />}{' '}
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
