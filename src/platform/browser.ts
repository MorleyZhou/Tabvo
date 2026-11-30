import { browser } from 'wxt/browser';
import { searchWithEngine, type SearchEngineId } from './search';

export interface SidebarRequest {
  requestId: string;
  id: string;
  params: Record<string, unknown>;
  windowId: number;
  createdAt: number;
}

export interface SidePanelInfo {
  windowId: number;
}
export interface OptionalPanelApis {
  sidePanel?: {
    open(options: { windowId: number }): Promise<void>;
    close?(options: { windowId: number }): Promise<void>;
    onClosed?: { addListener(listener: (info: SidePanelInfo) => void): void };
  };
  sidebarAction?: {
    open(): Promise<void>;
    close(): Promise<void>;
  };
}

export const SIDEBAR_REQUEST_PREFIX = 'tabvo:sidebar-request:';
export const SIDEBAR_REQUEST_TTL = 15_000;
let contextWindowId: number | undefined;
let contextPromise: Promise<void> | undefined;
let lastActivatedAt = 0;
let nativeGroupsSupported: boolean | undefined;

function panelApis(): OptionalPanelApis {
  return browser as unknown as OptionalPanelApis;
}

/** Call at UI mount, so no await is needed between a click and sidePanel.open. */
export function prepareBrowserContext(): Promise<void> {
  if (contextWindowId !== undefined) return Promise.resolve();
  if (!contextPromise) {
    const runtime = browser.runtime as unknown as {
      getBrowserInfo?: () => Promise<{ version: string }>;
    };
    const groupsSupport = runtime.getBrowserInfo
      ? runtime.getBrowserInfo().then((info) => Number.parseInt(info.version, 10) >= 139)
      : Promise.resolve(true); // Chromium/Edge baseline already supports groups.
    contextPromise = Promise.all([browser.windows.getCurrent(), groupsSupport])
      .then(([window, supportsGroups]) => {
        if (window.id === undefined) throw new Error('Cannot determine this browser window.');
        contextWindowId = window.id;
        nativeGroupsSupported = supportsGroups;
        // Register before the database/UI finishes loading. A rapid close must not
        // leave an unconsumed route to replay when the user reopens the panel.
        if (
          typeof globalThis.window !== 'undefined' &&
          globalThis.window.location.pathname.endsWith('/sidepanel.html')
        ) {
          globalThis.window.addEventListener(
            'pagehide',
            () => {
              void browser.storage.session
                .remove(`${SIDEBAR_REQUEST_PREFIX}${contextWindowId}`)
                .catch(() => undefined);
            },
            { once: true },
          );
        }
      })
      .catch((error) => {
        contextPromise = undefined;
        throw error;
      });
  }
  return contextPromise;
}

/** Capability, not cached authorization. Optional API namespaces may be absent until granted. */
export function supportsNativeGroups(): boolean | undefined {
  if (nativeGroupsSupported !== undefined) return nativeGroupsSupported;
  const runtime = browser.runtime as unknown as { getBrowserInfo?: unknown };
  return runtime.getBrowserInfo ? undefined : true;
}

export function validSidebarRequest(
  value: unknown,
  windowId: number,
  now = Date.now(),
): value is SidebarRequest {
  if (!value || typeof value !== 'object') return false;
  const request = value as SidebarRequest;
  return (
    typeof request.requestId === 'string' &&
    typeof request.id === 'string' &&
    request.id.length > 0 &&
    request.id.length <= 64 &&
    typeof request.params === 'object' &&
    request.params !== null &&
    request.windowId === windowId &&
    Number.isFinite(request.createdAt) &&
    request.createdAt <= now + 1_000 &&
    now - request.createdAt <= SIDEBAR_REQUEST_TTL
  );
}

/** Must be invoked directly in the click handler, before any awaited operation. */
export function openSidebarView(id: string, params: Record<string, unknown> = {}): Promise<void> {
  if (contextWindowId === undefined) {
    return Promise.reject(new Error('Tabvo is still preparing this window. Please try again.'));
  }
  if (!/^[a-z][a-z0-9-]{0,63}$/.test(id)) {
    return Promise.reject(new Error('Invalid sidebar view.'));
  }
  // Transport only small routing parameters, never document bodies or snapshots.
  if (JSON.stringify(params).length > 2_048) {
    return Promise.reject(new Error('Sidebar routing parameters are too large.'));
  }
  const request: SidebarRequest = {
    requestId: crypto.randomUUID(),
    id,
    params,
    windowId: contextWindowId,
    createdAt: Date.now(),
  };
  const apis = panelApis();
  let opening: Promise<void>;
  try {
    // Intentionally before storage, messaging or any await: preserve the gesture.
    if (apis.sidebarAction?.open) opening = apis.sidebarAction.open();
    else if (apis.sidePanel?.open) opening = apis.sidePanel.open({ windowId: contextWindowId });
    else
      return Promise.reject(
        new Error(
          'This browser does not support Tabvo’s sidebar. Use Chrome 116+ or a supported Firefox/Edge version.',
        ),
      );
  } catch (error) {
    return Promise.reject(error);
  }
  const key = `${SIDEBAR_REQUEST_PREFIX}${contextWindowId}`;
  return Promise.all([opening, browser.storage.session.set({ [key]: request })])
    .then(() => undefined)
    .catch(async (error) => {
      const current = (await browser.storage.session.get(key))[key] as SidebarRequest | undefined;
      if (current?.requestId === request.requestId) await browser.storage.session.remove(key);
      throw error;
    });
}

/** Storage-backed, per-window inbox avoids losing a request while the panel loads. */
export function subscribeSidebarRequests(
  listener: (request: SidebarRequest) => void | Promise<void>,
): () => void {
  let stopped = false;
  const seen = new Set<string>();
  let windowId: number | undefined;
  const deliver = async (value: unknown) => {
    if (
      stopped ||
      windowId === undefined ||
      !validSidebarRequest(value, windowId) ||
      seen.has(value.requestId)
    )
      return;
    seen.add(value.requestId);
    lastActivatedAt = value.createdAt;
    await listener(value);
    const key = `${SIDEBAR_REQUEST_PREFIX}${windowId}`;
    const current = (await browser.storage.session.get(key))[key] as SidebarRequest | undefined;
    // Acknowledge this request only; a newer click may already be in the inbox.
    if (current?.requestId === value.requestId) await browser.storage.session.remove(key);
  };
  const onChanged = (changes: Record<string, { newValue?: unknown }>, areaName: string) => {
    if (areaName !== 'session' || windowId === undefined) return;
    const entry = changes[`${SIDEBAR_REQUEST_PREFIX}${windowId}`];
    if (entry?.newValue)
      void deliver(entry.newValue).catch(() => {
        /* Host renders activation failures. */
      });
  };
  browser.storage.onChanged.addListener(onChanged);
  void prepareBrowserContext()
    .then(async () => {
      if (stopped) return;
      windowId = contextWindowId;
      const key = `${SIDEBAR_REQUEST_PREFIX}${windowId}`;
      await deliver((await browser.storage.session.get(key))[key]);
    })
    .catch(() => {
      /* Context preparation is surfaced by the UI. */
    });
  return () => {
    stopped = true;
    browser.storage.onChanged.removeListener(onChanged);
  };
}

/** A closed panel never stores its current component view. */
export function subscribeSidebarResets(listener: () => void): () => void {
  const onMessage = (message: unknown) => {
    if (!message || typeof message !== 'object') return;
    const reset = message as { type?: string; windowId?: number; createdAt?: number };
    if (
      reset.type === 'tabvo:sidebar-reset' &&
      reset.windowId === contextWindowId &&
      (reset.createdAt ?? 0) > lastActivatedAt
    )
      listener();
  };
  const onPageHide = () => listener();
  browser.runtime.onMessage.addListener(onMessage);
  window.addEventListener('pagehide', onPageHide);
  return () => {
    browser.runtime.onMessage.removeListener(onMessage);
    window.removeEventListener('pagehide', onPageHide);
  };
}

export function safeWebUrl(input: string): string {
  const url = new URL(input);
  if (url.protocol !== 'http:' && url.protocol !== 'https:')
    throw new Error('Only HTTP and HTTPS pages are supported.');
  if (url.username || url.password)
    throw new Error('URLs containing access credentials cannot be saved or opened.');
  return url.href;
}

export async function openUrl(
  input: string,
  options: { active?: boolean; currentTab?: boolean } = {},
): Promise<void> {
  const url = safeWebUrl(input);
  if (options.currentTab) {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    if (tab?.id !== undefined) {
      await browser.tabs.update(tab.id, { url });
      return;
    }
  }
  await browser.tabs.create({ url, active: options.active ?? true });
}

export async function getActivePage(): Promise<{ url: string; title: string } | null> {
  // activeTab is granted by opening the toolbar popup; no permanent tabs access.
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  if (!tab?.url) return null;
  try {
    return { url: safeWebUrl(tab.url), title: tab.title || new URL(tab.url).hostname };
  } catch {
    return null;
  }
}

export async function searchWeb(query: string, engine?: SearchEngineId): Promise<void> {
  const text = query.trim();
  if (!text) return;
  if (engine !== undefined) {
    searchWithEngine(text, engine);
    return;
  }
  // Firefox's API uses search({query}), Chromium uses query({text}).
  const search = browser.search as unknown as {
    query?: (options: { text: string; disposition: 'CURRENT_TAB' }) => Promise<void>;
    search?: (options: { query: string; disposition: 'CURRENT_TAB' }) => Promise<void>;
  };
  if (search.query) await search.query({ text, disposition: 'CURRENT_TAB' });
  else if (search.search) await search.search({ query: text, disposition: 'CURRENT_TAB' });
  else throw new Error('Default search is unavailable in this browser.');
}

export async function getPrivacyStatus(): Promise<{ permissions: string[]; origins: string[] }> {
  const granted = await browser.permissions.getAll();
  return { permissions: granted.permissions ?? [], origins: granted.origins ?? [] };
}
