import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, GearSix, ShieldCheck } from '@phosphor-icons/react';
import { renderApp } from '../../src/ui/bootstrap';
import { useTabvo, useT, notice } from '../../src/ui/store';
import { SidebarController } from '../../src/host/controller';
import { registry } from '../../src/host/registry';
import { subscribeSidebarRequests, subscribeSidebarResets } from '../../src/platform/browser';
import { Settings } from '../../src/components/Settings';
import type { ViewContext } from '../../src/host/types';

function Sidebar() {
  const { snapshot, error } = useTabvo();
  const t = useT();
  const container = useRef<HTMLDivElement>(null);
  const controller = useRef<SidebarController | null>(null);
  const currentSpace = useRef('');
  currentSpace.current = snapshot?.settings.currentSpaceId ?? '';
  const [view, setView] = useState({ id: 'favorites', title: '' });
  const [settings, setSettings] = useState(false);
  const ready = !!snapshot;
  useEffect(() => {
    if (!ready || !container.current) return;
    const ctx: ViewContext = {
      get currentSpaceId() {
        return currentSpace.current;
      },
      openView(id, params) {
        void controller.current?.openView(id, params);
      },
      goBack() {
        void controller.current?.goBack();
      },
    };
    const host = new SidebarController(
      registry,
      container.current,
      ctx,
      (component) => setView(component),
      notice,
    );
    controller.current = host;
    void host.openView('favorites');
    const unsubscribe = subscribeSidebarRequests((request) =>
      host.openView(request.id, request.params),
    );
    const unsubscribeResets = subscribeSidebarResets(() => {
      void host.reset();
    });
    return () => {
      unsubscribe();
      unsubscribeResets();
      controller.current = null;
      void host.dispose();
    };
  }, [ready]);
  const space = snapshot?.spaces.find((s) => s.id === snapshot.settings.currentSpaceId);
  return (
    <main
      className="sidebar-app"
      style={{ '--space-color': space?.color ?? '#FF6A4D' } as React.CSSProperties}
    >
      <header className="sidebar-brand">
        <img src="/brand/tabvo-symbol-reversed.svg" width="29" height="29" alt="" />
        <span>Tabvo</span>
        <span className="local-badge">{t('本机', 'LOCAL')}</span>
      </header>
      {view.id !== 'favorites' && (
        <div className="view-heading">
          <button
            className="icon-button"
            aria-label={t('返回', 'Back')}
            onClick={() => void controller.current?.goBack()}
          >
            <ArrowLeft size={18} />
          </button>
          <h1>{view.title}</h1>
        </div>
      )}
      {error && (
        <p className="inline-error" role="alert">
          {error}
        </p>
      )}
      {!snapshot && !error && (
        <p className="loading">{t('正在打开本地工作台…', 'Opening your local workspace…')}</p>
      )}
      <div className="view-container" ref={container} />
      <footer className="sidebar-footer">
        <span>
          <ShieldCheck size={14} />
          {t('只在你的设备上', 'On your device')}
        </span>
        <button
          className="icon-button"
          aria-label={t('设置', 'Settings')}
          onClick={() => setSettings(true)}
        >
          <GearSix size={19} />
        </button>
      </footer>
      {settings && (
        <Settings
          open={settings}
          onOpenChange={setSettings}
          onEmpty={() => {
            setSettings(false);
            void controller.current?.openView('empty');
          }}
        />
      )}
    </main>
  );
}
renderApp(<Sidebar />);
