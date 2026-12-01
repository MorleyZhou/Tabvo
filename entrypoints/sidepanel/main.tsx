import { Button } from '../../src/components/ui/button';
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Settings as SettingsIcon, ShieldCheck } from 'lucide-react';
import { renderApp } from '../../src/ui/bootstrap';
import { useTabvo, useT, notice, act } from '../../src/ui/store';
import { SidebarController, type SidebarEntry } from '../../src/host/controller';
import {
  SidebarRegistryBridge,
  sidebarEntries,
  defaultSidebarId,
  type SidebarMetadata,
} from '../../src/host/registry';
import { useComponents } from '../../src/widget-system/react';
import { subscribeSidebarRequests, subscribeSidebarResets } from '../../src/platform/browser';
import { openWorkspace } from '../../src/platform/workspace';
import { SidebarLinkGate } from '../../src/platform/workspace-link';
import type { ViewContext, ViewParams } from '../../src/host/types';

interface SidebarActions {
  open(id: string, params?: ViewParams): Promise<void>;
  back(): Promise<void>;
  reset(): Promise<void>;
  retry(): Promise<void>;
}

function Sidebar() {
  const { snapshot, error } = useTabvo();
  const t = useT();
  const catalog = useComponents();
  const container = useRef<HTMLDivElement>(null);
  const actions = useRef<SidebarActions | null>(null);
  const currentSpace = useRef('');
  currentSpace.current = snapshot?.settings.currentSpaceId ?? '';
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [lastMetadata, setLastMetadata] = useState<SidebarMetadata | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [loading, setLoading] = useState(false);
  const ready = !!snapshot;

  useEffect(() => {
    if (!ready || !container.current) return;
    const bridge = new SidebarRegistryBridge(catalog);
    let stopped = false;
    let restart = 0;
    let desired: SidebarEntry | null = null;
    let desiredGeneration = 0;
    let active: SidebarMetadata | null = null;
    const linkGate = new SidebarLinkGate();
    const ctx: ViewContext = {
      get currentSpaceId() {
        return currentSpace.current;
      },
      openView(id, params) {
        void actions.current?.open(id, params);
      },
      goBack() {
        void actions.current?.back();
      },
    };
    const host: SidebarController = new SidebarController(
      bridge.registry,
      container.current,
      ctx,
      (component) => {
        if (stopped) return;
        active = bridge.get(component.id) ?? null;
        setCurrentId(component.id);
        setLastMetadata(active);
        setUnavailable(false);
        setLoading(false);
      },
      (reason) => {
        if (stopped) return;
        notice(reason);
        const current = host.currentEntry;
        if (current) {
          active = bridge.get(current.id) ?? null;
          setCurrentId(current.id);
          setUnavailable(false);
        } else {
          active = null;
          const pending = host.pendingEntry;
          const anotherRequest = pending && desired && desired.id !== pending.id;
          setUnavailable(!anotherRequest);
          setLoading(!!anotherRequest);
        }
        if (current) setLoading(false);
      },
      bridge.getDefault,
    );

    function open(id: string, params?: ViewParams, preserveLink = false): Promise<void> {
      if (stopped) return Promise.resolve();
      if (!preserveLink) linkGate.detach();
      const sequence = ++restart;
      desired = { id, params };
      desiredGeneration = bridge.get(id)?.generation ?? 0;
      setUnavailable(false);
      if (!host.currentEntry) {
        setCurrentId(id);
        setLoading(true);
      }
      return host.openView(id, params).then(() => settle(sequence));
    }
    function settle(sequence: number): void {
      if (stopped || sequence !== restart) return;
      const current = host.currentEntry;
      if (current) {
        desired = current;
        desiredGeneration = bridge.get(current.id)?.generation ?? 0;
      }
    }
    function reset(): Promise<void> {
      if (stopped) return Promise.resolve();
      linkGate.detach();
      const sequence = ++restart;
      const id = bridge.getDefault();
      desired = id ? { id } : null;
      desiredGeneration = id ? (bridge.get(id)?.generation ?? 0) : 0;
      setCurrentId(id ?? null);
      setUnavailable(!id);
      setLoading(!!id && !host.currentEntry);
      return host.reset().then(() => settle(sequence));
    }
    actions.current = {
      open,
      reset,
      back() {
        if (linkGate.linked) return reset();
        linkGate.detach();
        const sequence = ++restart;
        desired = null;
        desiredGeneration = 0;
        return host.goBack().then(() => settle(sequence));
      },
      retry: () => (desired ? open(desired.id, desired.params) : reset()),
    };

    const unsubscribeCatalog = catalog.subscribe(() => {
      const wanted = desired ?? host.pendingEntry ?? host.currentEntry;
      const wantedGeneration = desired
        ? desiredGeneration
        : wanted
          ? (bridge.get(wanted.id)?.generation ?? 0)
          : 0;
      bridge.sync();
      const desiredEntry = wanted ? bridge.get(wanted.id) : undefined;
      const activeEntry = active ? bridge.get(active.id) : undefined;
      const desiredChanged = wanted && (desiredEntry?.generation ?? 0) !== wantedGeneration;
      const activeChanged = active && activeEntry?.generation !== active.generation;
      if (!wanted && !active) {
        if (bridge.getDefault()) void reset();
        return;
      }
      if (!desiredChanged && !activeChanged) return;
      const previous = wanted ?? (active ? { id: active.id } : null);
      const sequence = ++restart;
      active = null;
      desired = previous;
      desiredGeneration = previous ? (bridge.get(previous.id)?.generation ?? 0) : 0;
      setCurrentId(previous?.id ?? null);
      setUnavailable(true);
      setLoading(false);
      // clear cancels unresolved old loads before releasing the mounted view.
      void host.clear().then(() => {
        if (stopped || sequence !== restart || !previous || !bridge.registry.has(previous.id))
          return;
        void open(previous.id, previous.params, true);
      });
    });
    const unsubscribeRequests = subscribeSidebarRequests((request) => {
      const decision = linkGate.accept(request.params, request.createdAt);
      if (decision === 'ignore') return;
      if (decision === 'return') return reset();
      return open(request.id, request.params, true);
    });
    const unsubscribeResets = subscribeSidebarResets(() => {
      void reset();
    });
    void reset();
    return () => {
      stopped = true;
      restart += 1;
      unsubscribeCatalog();
      unsubscribeRequests();
      unsubscribeResets();
      actions.current = null;
      bridge.clear();
      void host.dispose();
    };
  }, [ready, catalog]);

  const entries = sidebarEntries(catalog);
  const current = entries.find((entry) => entry.id === currentId);
  const minimal = !unavailable && current?.chrome === 'minimal';
  const language = snapshot?.settings.language ?? 'zh-CN';
  const title = (current ?? lastMetadata)?.title[language] ?? t('侧栏组件', 'Sidebar component');
  const defaultId = defaultSidebarId(catalog);
  const space = snapshot?.spaces.find((entry) => entry.id === snapshot.settings.currentSpaceId);
  return (
    <main
      className="sidebar-app"
      data-view={!unavailable ? current?.id : undefined}
      style={{ '--space-color': space?.color ?? '#FF6A4D' } as React.CSSProperties}
    >
      {!minimal && (
        <header className="sidebar-brand">
          <picture>
            <source
              media="(prefers-color-scheme: dark)"
              srcSet="/brand/tabvo-symbol-reversed.svg"
            />
            <img src="/brand/tabvo-symbol.svg" width="29" height="29" alt="" />
          </picture>
          <span>Tabvo</span>
          <span className="local-badge">{t('本机', 'LOCAL')}</span>
        </header>
      )}
      {!minimal && currentId && (
        <div className="view-heading">
          <Button
            variant="ghost"
            size="icon-sm"
            className="icon-button"
            aria-label={t('返回收藏', 'Back to favorites')}
            title={t('返回收藏', 'Back to favorites')}
            onClick={() => void actions.current?.back()}
            disabled={!entries.length}
          >
            <ArrowLeft size={18} />
          </Button>
          <h1>{title}</h1>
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
      <div className="view-container">
        <div
          ref={container}
          style={{
            display: unavailable ? 'none' : 'flex',
            flex: 1,
            flexDirection: 'column',
            minHeight: 0,
            overflow: 'hidden',
          }}
        />
        {ready && unavailable && (
          <div className="empty-state" role="status" style={{ flex: 1 }}>
            <strong>
              {entries.length
                ? t('此侧栏组件暂不可用', 'This sidebar component is unavailable')
                : t('没有可用的侧栏组件', 'No sidebar components are available')}
            </strong>
            <p>
              {t('重新启用后会恢复此视图。', 'This view returns when its component is enabled.')}
            </p>
            <div className="button-row">
              {current && (
                <Button
                  variant="outline"
                  className="secondary"
                  onClick={() => void actions.current?.retry()}
                >
                  {t('重试', 'Retry')}
                </Button>
              )}
              <Button
                variant="outline"
                className="secondary"
                disabled={!defaultId}
                onClick={() => void actions.current?.reset()}
              >
                {t('返回默认侧栏', 'Open default sidebar')}
              </Button>
            </div>
          </div>
        )}
        {ready && loading && !unavailable && (
          <p className="loading" role="status">
            {t('正在打开侧栏…', 'Opening sidebar…')}
          </p>
        )}
      </div>
      {!minimal && (
        <footer className="sidebar-footer">
          <span>
            <ShieldCheck size={14} />
            {t('只在你的设备上', 'On your device')}
          </span>
          <Button
            variant="ghost"
            size="icon-sm"
            className="icon-button"
            aria-label={t('设置', 'Settings')}
            onClick={() => act(openWorkspace({ kind: 'settings' }))}
          >
            <SettingsIcon size={19} />
          </Button>
        </footer>
      )}
    </main>
  );
}
renderApp(<Sidebar />);
