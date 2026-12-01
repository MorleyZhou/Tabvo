import { browser } from 'wxt/browser';
import { DEFAULT_SEARCH_ENGINE, searchWithEngine, type SearchEngineId } from './search';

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
    setPanelBehavior?(behavior: { openPanelOnActionClick: boolean }): Promise<void>;
    close?(options: { windowId: number }): Promise<void>;
    onClosed?: { addListener(listener: (info: SidePanelInfo) => void): void };
  };
  sidebarAction?: {
    open(): Promise<void>;
    close(): Promise<void>;
    toggle?(): Promise<void>;
  };
}

export const SIDEBAR_REQUEST_PREFIX = 'tabvo:sidebar-request:';
export const SIDEBAR_REQUEST_TTL = 15_000;
let contextWindowId: number | undefined;
let contextPromise: Promise<void> | undefined;
let lastActivatedAt = 0;
let sidebarWrites: Promise<unknown> = Promise.resolve();

function panelApis(): OptionalPanelApis {
  return browser as unknown as OptionalPanelApis;
}

/** Workspace tab attachment events keep the gesture-safe cached window current. */
export function updateBrowserContextWindow(windowId: number): void {
  if (!Number.isInteger(windowId) || windowId < 0) throw new Error('Invalid browser window.');
  contextWindowId = windowId;
}

/** Call at UI mount, so no await is needed between a click and sidePanel.open. */
export function prepareBrowserContext(): Promise<void> {
  if (contextWindowId !== undefined) return Promise.resolve();
  if (!contextPromise) {
    contextPromise = browser.windows
      .getCurrent()
      .then((window) => {
        if (window.id === undefined) throw new Error('Cannot determine this browser window.');
        contextWindowId ??= window.id;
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

function createSidebarRequest(id: string, params: Record<string, unknown>): SidebarRequest {
  if (contextWindowId === undefined) {
    throw new Error('Tabvo is still preparing this window. Please try again.');
  }
  if (!/^[a-z][a-z0-9-]{0,63}$/.test(id)) {
    throw new Error('Invalid sidebar view.');
  }
  // Transport only small routing parameters, never document bodies or snapshots.
  if (JSON.stringify(params).length > 2_048) {
    throw new Error('Sidebar routing parameters are too large.');
  }
  return {
    requestId: crypto.randomUUID(),
    id,
    params,
    windowId: contextWindowId,
    createdAt: Date.now(),
  };
}

function writeSidebarRequest(request: SidebarRequest): Promise<void> {
  const result = sidebarWrites.then(() =>
    browser.storage.session.set({
      [`${SIDEBAR_REQUEST_PREFIX}${request.windowId}`]: request,
    }),
  );
  sidebarWrites = result.catch(() => undefined);
  return result;
}

/** Update an already-open sidebar without requesting native visibility or stealing focus. */
export function publishSidebarView(
  id: string,
  params: Record<string, unknown> = {},
): Promise<void> {
  if (contextWindowId === undefined)
    return prepareBrowserContext().then(() => publishSidebarView(id, params));
  try {
    return writeSidebarRequest(createSidebarRequest(id, params));
  } catch (error) {
    return Promise.reject(error);
  }
}

/** Must be invoked directly in the click handler, before any awaited operation. */
export function openSidebarView(id: string, params: Record<string, unknown> = {}): Promise<void> {
  let request: SidebarRequest;
  try {
    request = createSidebarRequest(id, params);
  } catch (error) {
    return Promise.reject(error);
  }
  const apis = panelApis();
  let opening: Promise<void>;
  try {
    // Intentionally before storage, messaging or any await: preserve the gesture.
    if (apis.sidebarAction?.open) opening = apis.sidebarAction.open();
    else if (apis.sidePanel?.open) opening = apis.sidePanel.open({ windowId: request.windowId });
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
  return Promise.all([opening, writeSidebarRequest(request)])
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
    lastActivatedAt = Math.max(lastActivatedAt, value.createdAt);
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

/** Call directly from a user click when requesting access. */
export async function getActivePage(
  options: { requestAccess?: boolean } = {},
): Promise<{ url: string; title: string } | null> {
  if (options.requestAccess) {
    try {
      // Request before any await to preserve Firefox's user gesture. An existing
      // grant is silent; tabs access also works after switching tabs in the sidebar.
      await browser.permissions.request({ permissions: ['tabs'] });
    } catch {
      // A toolbar activeTab grant may still allow reading after a failed request.
    }
  }
  try {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    if (!tab?.url) return null;
    return { url: safeWebUrl(tab.url), title: tab.title || new URL(tab.url).hostname };
  } catch {
    // Unavailable metadata or protected pages leave the form ready for manual entry.
    return null;
  }
}

export async function searchWeb(query: string, engine?: SearchEngineId): Promise<void> {
  const text = query.trim();
  if (!text) return;
  if (searchWithEngine(text, engine ?? DEFAULT_SEARCH_ENGINE)) return;
  // Firefox's API uses search({query}), Chromium uses query({text}).
  const search = (browser.search ?? {}) as unknown as {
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
