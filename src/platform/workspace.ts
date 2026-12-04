import { browser } from 'wxt/browser';
import { updateBrowserContextWindow } from './browser';
import type { ComponentDocumentRoute } from '../widget-system/contract';

export type WorkspaceRoute = { kind: 'home' } | { kind: 'settings' } | ComponentDocumentRoute;

const ITEM_ID = /^[A-Za-z0-9_-]{1,100}$/;
const COMPONENT_ID = /^[a-z][a-z0-9.-]{0,63}$/;
const INSTANCE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
export const WORKSPACE_PAGE_PREFIX = 'tabvo:workspace-page:';
export const WORKSPACE_PAGE_TTL = 30 * 60 * 1_000;
const STARTING_TTL = 5_000;

function sidebarLinkSuffix(route: ComponentDocumentRoute): string {
  const link = route.sidebarLink;
  if (!link) return '';
  if (
    typeof link.token !== 'string' ||
    !ITEM_ID.test(link.token) ||
    (link.sourceInstanceId !== undefined &&
      (typeof link.sourceInstanceId !== 'string' || !INSTANCE_ID.test(link.sourceInstanceId)))
  )
    throw new Error('Invalid workspace sidebar link.');
  const params = new URLSearchParams({ link: link.token });
  if (link.sourceInstanceId) params.set('source', link.sourceInstanceId);
  return `?${params}`;
}

export function buildWorkspaceHash(route: WorkspaceRoute = { kind: 'home' }): string {
  switch (route.kind) {
    case 'home':
      return '#/';
    case 'settings':
      return '#settings';
    case 'new-component':
      if (!COMPONENT_ID.test(route.componentType)) throw new Error('Invalid component route.');
      return `#components/${route.componentType}/new${sidebarLinkSuffix(route)}`;
    case 'component':
      if (
        !COMPONENT_ID.test(route.componentType) ||
        typeof route.itemId !== 'string' ||
        !ITEM_ID.test(route.itemId) ||
        route.itemId === 'new'
      )
        throw new Error('Invalid component document route.');
      return `#components/${route.componentType}/${route.itemId}${sidebarLinkSuffix(route)}`;
    default:
      throw new Error('Invalid workspace route.');
  }
}

/** Unknown or malformed hashes always fall back to the local workbench home. */
export function readWorkspaceRoute(hash: string = globalThis.location?.hash ?? ''): WorkspaceRoute {
  if (hash === '#settings') return { kind: 'settings' };
  const match = /^#components\/([a-z][a-z0-9.-]{0,63})\/([A-Za-z0-9_-]{1,100})(?:\?([^#]*))?$/.exec(
    hash,
  );
  if (!match) return { kind: 'home' };
  const route: ComponentDocumentRoute =
    match[2] === 'new'
      ? { kind: 'new-component', componentType: match[1]! }
      : { kind: 'component', componentType: match[1]!, itemId: match[2]! };
  if (match[3] !== undefined) {
    const query = new URLSearchParams(match[3]);
    const token = query.get('link'),
      sourceInstanceId = query.get('source');
    if (
      !token ||
      !ITEM_ID.test(token) ||
      query.getAll('link').length !== 1 ||
      query.getAll('source').length > 1 ||
      [...query.keys()].some((key) => key !== 'link' && key !== 'source') ||
      (sourceInstanceId !== null && !INSTANCE_ID.test(sourceInstanceId))
    )
      return { kind: 'home' };
    return { ...route, sidebarLink: { token, ...(sourceInstanceId ? { sourceInstanceId } : {}) } };
  }
  return route;
}

interface WorkspaceTab {
  id?: number;
  windowId: number;
  active?: boolean;
}
interface WorkspaceContext {
  contextType: string;
  tabId: number;
  windowId: number;
  documentUrl?: string;
  frameId?: number;
}
interface WorkspacePage {
  tabId: number;
  windowId: number;
  pageToken: string;
  updatedAt: number;
  pending?: boolean;
}
interface WorkspaceProbe {
  type: 'tabvo:workspace-probe';
  nonce: string;
  windowId: number;
  targetTabId?: number;
}
interface WorkspaceReady extends WorkspacePage {
  type: 'tabvo:workspace-ready';
  nonce: string;
  documentUrl: string;
}
type WorkspaceSender = { id?: string; url?: string };
type MessageListener = (
  message: unknown,
  sender: WorkspaceSender,
  sendResponse: (response: unknown) => void,
) => true | undefined;

/** Small testable surface; no tabs/host permission or sensitive tab field is used. */
export interface WorkspaceApi {
  runtime: {
    id: string;
    getURL(path: string): string;
    sendMessage(message: unknown): Promise<unknown>;
    getContexts?(filter: {
      contextTypes: ['TAB'];
      windowIds: number[];
    }): Promise<WorkspaceContext[]>;
    onMessage: {
      addListener(listener: MessageListener): void;
      removeListener(listener: MessageListener): void;
    };
  };
  tabs: {
    getCurrent(): Promise<WorkspaceTab | undefined>;
    get(tabId: number): Promise<WorkspaceTab>;
    create(options: { url: string; active: boolean; windowId: number }): Promise<WorkspaceTab>;
    update(tabId: number, options: { url: string; active: boolean }): Promise<unknown>;
    onAttached: {
      addListener(listener: (tabId: number, info: { newWindowId: number }) => void): void;
      removeListener(listener: (tabId: number, info: { newWindowId: number }) => void): void;
    };
  };
  windows: {
    getCurrent(): Promise<{ id?: number }>;
    update(windowId: number, options: { focused: true }): Promise<unknown>;
  };
  storage: {
    session: {
      get(keys: string | null): Promise<Record<string, unknown>>;
      set(items: Record<string, unknown>): Promise<void>;
      remove(keys: string | string[]): Promise<void>;
    };
  };
}

const nativeApi = () => browser as unknown as WorkspaceApi;
const isId = (id: unknown): id is number => Number.isInteger(id) && (id as number) >= 0;
const pageKey = (tabId: number) => `${WORKSPACE_PAGE_PREFIX}${tabId}`;

export function isWorkspaceDocument(url: unknown, baseUrl: string): url is string {
  if (typeof url !== 'string') return false;
  try {
    const parsed = new URL(url);
    parsed.hash = '';
    // Do not compare URL.origin: custom extension schemes can report "null".
    return parsed.href === baseUrl;
  } catch {
    return false;
  }
}

function pageRecord(value: unknown): value is WorkspacePage {
  if (!value || typeof value !== 'object') return false;
  const page = value as WorkspacePage;
  return (
    isId(page.tabId) &&
    isId(page.windowId) &&
    typeof page.pageToken === 'string' &&
    page.pageToken.length <= 100 &&
    Number.isFinite(page.updatedAt)
  );
}

async function removeMatchingPage(api: WorkspaceApi, page: WorkspacePage): Promise<void> {
  const key = pageKey(page.tabId);
  const current = (await api.storage.session.get(key))[key];
  if (pageRecord(current) && current.pageToken === page.pageToken)
    await api.storage.session.remove(key);
}

/** Mount once on newtab.html. The registry contains only temporary own-page routing metadata. */
export function registerWorkspacePage(
  pageWindow: Window = window,
  api: WorkspaceApi = nativeApi(),
): () => void {
  const baseUrl = api.runtime.getURL('/newtab.html');
  if (!isWorkspaceDocument(pageWindow.location.href, baseUrl)) return () => undefined;
  const pageToken = crypto.randomUUID();
  let current: WorkspacePage | undefined;
  let stopped = false;
  const refresh = async () => {
    const tab = await api.tabs.getCurrent();
    if (
      stopped ||
      !isId(tab?.id) ||
      !isId(tab.windowId) ||
      !isWorkspaceDocument(pageWindow.location.href, baseUrl)
    )
      return;
    current = { tabId: tab.id, windowId: tab.windowId, pageToken, updatedAt: Date.now() };
    updateBrowserContextWindow(tab.windowId);
    await api.storage.session.set({ [pageKey(tab.id)]: current });
  };
  const refreshQuietly = () => {
    void refresh().catch(() => undefined);
  };
  const onMessage: MessageListener = (message, sender, sendResponse) => {
    if (
      stopped ||
      !current ||
      sender.id !== api.runtime.id ||
      !message ||
      typeof message !== 'object'
    )
      return;
    const probe = message as WorkspaceProbe;
    if (
      probe.type !== 'tabvo:workspace-probe' ||
      typeof probe.nonce !== 'string' ||
      probe.nonce.length > 100 ||
      probe.windowId !== current.windowId ||
      (probe.targetTabId !== undefined && probe.targetTabId !== current.tabId)
    )
      return;
    // Return no response from non-target pages. Only the live target verifies
    // itself with getCurrent, then answers the fresh challenge.
    const reply = (response: unknown) => {
      try {
        sendResponse(response);
      } catch {
        /* Sender closed. */
      }
    };
    void api.tabs
      .getCurrent()
      .then((tab) => {
        if (
          stopped ||
          !current ||
          !tab ||
          tab.id !== current.tabId ||
          tab.windowId !== probe.windowId ||
          !isWorkspaceDocument(pageWindow.location.href, baseUrl)
        ) {
          reply(undefined);
          return;
        }
        current = { ...current, windowId: tab.windowId, updatedAt: Date.now() };
        const response: WorkspaceReady = {
          ...current,
          type: 'tabvo:workspace-ready',
          nonce: probe.nonce,
          documentUrl: pageWindow.location.href,
        };
        reply(response);
      })
      .catch(() => reply(undefined));
    return true;
  };
  const onAttached = (tabId: number, info: { newWindowId: number }) => {
    if (current?.tabId === tabId) {
      current = { ...current, windowId: info.newWindowId };
      updateBrowserContextWindow(info.newWindowId);
      refreshQuietly();
    }
  };
  const onPageHide = () => {
    const previous = current;
    current = undefined;
    if (previous) void removeMatchingPage(api, previous).catch(() => undefined);
  };
  api.runtime.onMessage.addListener(onMessage);
  api.tabs.onAttached.addListener(onAttached);
  pageWindow.addEventListener('pageshow', refreshQuietly);
  pageWindow.addEventListener('focus', refreshQuietly);
  pageWindow.addEventListener('hashchange', refreshQuietly);
  pageWindow.addEventListener('pagehide', onPageHide);
  refreshQuietly();
  return () => {
    stopped = true;
    onPageHide();
    api.runtime.onMessage.removeListener(onMessage);
    api.tabs.onAttached.removeListener(onAttached);
    pageWindow.removeEventListener('pageshow', refreshQuietly);
    pageWindow.removeEventListener('focus', refreshQuietly);
    pageWindow.removeEventListener('hashchange', refreshQuietly);
    pageWindow.removeEventListener('pagehide', onPageHide);
  };
}

/** No user gesture API is involved; the caller's window is read afresh on each click. */
export async function openWorkspace(route: WorkspaceRoute = { kind: 'home' }): Promise<void> {
  const hash = buildWorkspaceHash(route);
  const current = await browser.windows.getCurrent();
  if (!isId(current.id)) throw new Error('Cannot determine this browser window.');
  const requestId = crypto.randomUUID();
  const response = (await browser.runtime.sendMessage({
    type: 'tabvo:workspace-open',
    requestId,
    windowId: current.id,
    hash,
  })) as { ok?: boolean; requestId?: string; error?: string } | undefined;
  if (!response || response.requestId !== requestId || response.ok !== true) {
    throw new Error(response?.error || 'The Tabvo workspace could not be opened.');
  }
}

/** Background-owned serialization. Reconstructed from native contexts/session after restart. */
export function createWorkspaceBroker(api: WorkspaceApi = nativeApi(), now = Date.now) {
  const baseUrl = api.runtime.getURL('/newtab.html');
  const extensionRoot = api.runtime.getURL('/');
  let tail: Promise<unknown> = Promise.resolve();
  const enqueue = <T>(task: () => Promise<T>): Promise<T> => {
    const result = tail.then(task);
    tail = result.catch(() => undefined);
    return result;
  };
  async function probe(
    windowId: number,
    target?: WorkspacePage,
  ): Promise<WorkspacePage | undefined> {
    const nonce = crypto.randomUUID();
    let timer: ReturnType<typeof setTimeout> | number | undefined;
    try {
      // This is a bounded request timeout, not a periodic background job.
      const response = (await Promise.race([
        api.runtime.sendMessage({
          type: 'tabvo:workspace-probe',
          nonce,
          windowId,
          ...(target ? { targetTabId: target.tabId } : {}),
        }),
        new Promise<undefined>((resolve) => {
          timer = setTimeout(resolve, 400);
        }),
      ])) as WorkspaceReady | undefined;
      if (
        !response ||
        response.type !== 'tabvo:workspace-ready' ||
        response.nonce !== nonce ||
        !pageRecord(response) ||
        response.windowId !== windowId ||
        !isWorkspaceDocument(response.documentUrl, baseUrl) ||
        (target &&
          (response.tabId !== target.tabId ||
            (!target.pending && response.pageToken !== target.pageToken)))
      )
        return;
      const tab = await api.tabs.get(response.tabId);
      if (tab.windowId !== windowId) return;
      const verified: WorkspacePage = {
        tabId: response.tabId,
        windowId,
        pageToken: response.pageToken,
        updatedAt: now(),
      };
      await api.storage.session.set({ [pageKey(verified.tabId)]: verified });
      return verified;
    } catch {
      return;
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }
  async function nativeContext(windowId: number): Promise<number | undefined> {
    if (!api.runtime.getContexts) return;
    try {
      const contexts = await api.runtime.getContexts({
        contextTypes: ['TAB'],
        windowIds: [windowId],
      });
      const registered = await api.storage.session.get(null);
      const candidates: { tabId: number; active: boolean; updatedAt: number }[] = [];
      for (const context of contexts) {
        if (
          context.contextType !== 'TAB' ||
          !isId(context.tabId) ||
          context.windowId !== windowId ||
          (context.frameId !== undefined && context.frameId !== 0) ||
          !isWorkspaceDocument(context.documentUrl, baseUrl)
        )
          continue;
        const tab = await api.tabs.get(context.tabId);
        if (tab.windowId === windowId) {
          const record = registered[pageKey(context.tabId)];
          candidates.push({
            tabId: context.tabId,
            active: Boolean(tab.active),
            updatedAt:
              pageRecord(record) &&
              record.windowId === windowId &&
              now() - record.updatedAt <= WORKSPACE_PAGE_TTL
                ? record.updatedAt
                : 0,
          });
        }
      }
      candidates.sort((a, b) => Number(b.active) - Number(a.active) || b.updatedAt - a.updatedAt);
      return candidates[0]?.tabId;
    } catch {
      /* Firefox/older implementations fall back to the page handshake. */
    }
  }
  async function openInWindow(route: WorkspaceRoute, windowId: number): Promise<number> {
    const url = `${baseUrl}${buildWorkspaceHash(route)}`;
    if (!isId(windowId)) throw new Error('Invalid workspace window.');
    let tabId = await nativeContext(windowId);
    let starting: WorkspacePage | undefined;
    if (tabId === undefined) {
      const records = await api.storage.session.get(null);
      const candidates: WorkspacePage[] = [];
      for (const [key, value] of Object.entries(records)) {
        if (!key.startsWith(WORKSPACE_PAGE_PREFIX)) continue;
        if (
          !pageRecord(value) ||
          now() - value.updatedAt > WORKSPACE_PAGE_TTL ||
          value.updatedAt > now() + 1_000
        ) {
          await api.storage.session.remove(key);
        } else if (value.windowId === windowId) candidates.push(value);
      }
      const activeIds = new Set<number>();
      await Promise.all(
        candidates.map(async (candidate) => {
          try {
            const tab = await api.tabs.get(candidate.tabId);
            if (tab.windowId === windowId && tab.active) activeIds.add(candidate.tabId);
          } catch {
            /* A closed routing hint will be removed after its probe. */
          }
        }),
      );
      for (const candidate of candidates.sort(
        (a, b) =>
          Number(activeIds.has(b.tabId)) - Number(activeIds.has(a.tabId)) ||
          b.updatedAt - a.updatedAt,
      )) {
        const verified = await probe(windowId, candidate);
        if (verified) {
          tabId = verified.tabId;
          break;
        }
        if (candidate.pending && now() - candidate.updatedAt < STARTING_TTL) starting = candidate;
        else await removeMatchingPage(api, candidate);
      }
      if (tabId === undefined) tabId = (await probe(windowId))?.tabId;
    }
    if (tabId !== undefined) {
      await api.tabs.update(tabId, { url, active: true });
      await api.windows.update(windowId, { focused: true });
      return tabId;
    }
    // Never navigate an unverified ID, and never make a second tab while a
    // workspace we just created is still starting in this browser window.
    if (starting) throw new Error('Tabvo 工作台正在打开，请稍后再试。');
    const created = await api.tabs.create({ url, active: true, windowId });
    if (!isId(created.id)) throw new Error('The workspace opened without an accessible tab ID.');
    const pending: WorkspacePage = {
      tabId: created.id,
      windowId,
      pageToken: crypto.randomUUID(),
      updatedAt: now(),
      pending: true,
    };
    await api.storage.session.set({ [pageKey(created.id)]: pending });
    // Let a newly created document register before another accepted request is
    // processed. A short timeout cannot create an unbounded event/task queue.
    for (let attempt = 0; attempt < 8; attempt += 1) {
      if (await probe(windowId, pending)) break;
      await new Promise<void>((resolve) => setTimeout(resolve, 40));
    }
    return created.id;
  }
  const open = (route: WorkspaceRoute, windowId: number) =>
    enqueue(() => openInWindow(route, windowId));
  const handleMessage: MessageListener = (message, sender, sendResponse) => {
    if (
      !message ||
      typeof message !== 'object' ||
      (message as { type?: string }).type !== 'tabvo:workspace-open'
    )
      return;
    const request = message as { requestId?: string; hash?: unknown; windowId?: number };
    const reply = (response: unknown) => {
      try {
        sendResponse(response);
      } catch {
        /* The initiating sidebar may already be closed. */
      }
    };
    try {
      if (
        sender.id !== api.runtime.id ||
        !sender.url?.startsWith(extensionRoot) ||
        typeof request.requestId !== 'string' ||
        !/^[\w-]{1,100}$/.test(request.requestId) ||
        !isId(request.windowId) ||
        typeof request.hash !== 'string' ||
        Object.keys(request).some((key) => !['type', 'requestId', 'windowId', 'hash'].includes(key))
      )
        throw new Error('Invalid workspace request.');
      // The URL codec is the sole wire format. Parsing constructs a fresh typed
      // route, and the round-trip rejects malformed, ambiguous or extra params.
      const route = readWorkspaceRoute(request.hash);
      if (request.hash.length > 512 || buildWorkspaceHash(route) !== request.hash)
        throw new Error('Invalid workspace route.');
      void open(route, request.windowId).then(
        () => reply({ ok: true, requestId: request.requestId }),
        (error: unknown) =>
          reply({
            ok: false,
            requestId: request.requestId,
            error: error instanceof Error ? error.message : 'Workspace open failed.',
          }),
      );
    } catch (error) {
      reply({
        ok: false,
        requestId: request.requestId,
        error: error instanceof Error ? error.message : 'Workspace open failed.',
      });
      return;
    }
    return true;
  };
  const removeTab = (tabId: number) => api.storage.session.remove(pageKey(tabId));
  const moveTab = async (tabId: number, windowId: number) => {
    const key = pageKey(tabId);
    const previous = (await api.storage.session.get(key))[key];
    if (pageRecord(previous))
      await api.storage.session.set({ [key]: { ...previous, windowId, updatedAt: now() } });
  };
  const removeWindow = async (windowId: number) => {
    const records = await api.storage.session.get(null);
    const keys = Object.entries(records)
      .filter(
        ([key, value]) =>
          key.startsWith(WORKSPACE_PAGE_PREFIX) && pageRecord(value) && value.windowId === windowId,
      )
      .map(([key]) => key);
    if (keys.length) await api.storage.session.remove(keys);
  };
  return { open, handleMessage, removeTab, moveTab, removeWindow };
}
