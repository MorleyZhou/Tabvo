import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  WORKSPACE_PAGE_PREFIX,
  WORKSPACE_PAGE_TTL,
  buildWorkspaceHash,
  readWorkspaceRoute,
  createWorkspaceBroker,
  isWorkspaceDocument,
  openWorkspace,
  registerWorkspacePage,
  type WorkspaceApi,
} from '../src/platform/workspace';

const native = vi.hoisted(() => ({
  runtime: { sendMessage: vi.fn() },
  windows: { getCurrent: vi.fn(async () => ({ id: 7 })) },
}));
vi.mock('wxt/browser', () => ({ browser: native }));

const BASE = 'chrome-extension://tabvo/newtab.html';
const NOW = 1_000_000;
type FixtureTab = { id: number; windowId: number; own: boolean; token: string; active?: boolean };
type Probe = { type: string; nonce: string; windowId: number; targetTabId?: number };

function fixture() {
  const data: Record<string, unknown> = {};
  const tabs = new Map<number, FixtureTab>();
  const listeners = new Set<Parameters<WorkspaceApi['runtime']['onMessage']['addListener']>[0]>();
  const attachListeners = new Set<
    Parameters<WorkspaceApi['tabs']['onAttached']['addListener']>[0]
  >();
  let nextTabId = 100;
  const replyToProbe = async (message: unknown) => {
    const probe = message as Probe;
    if (probe.type !== 'tabvo:workspace-probe') return;
    const target = [...tabs.values()].find(
      (tab) =>
        tab.own &&
        tab.windowId === probe.windowId &&
        (probe.targetTabId === undefined || probe.targetTabId === tab.id),
    );
    if (!target) return;
    return {
      type: 'tabvo:workspace-ready',
      nonce: probe.nonce,
      tabId: target.id,
      windowId: target.windowId,
      pageToken: target.token,
      updatedAt: NOW,
      documentUrl: BASE,
    };
  };
  const api = {
    runtime: {
      id: 'tabvo',
      getURL: (path: string) => `chrome-extension://tabvo${path}`,
      sendMessage: vi.fn(replyToProbe),
      getContexts: vi.fn(
        async (_filter: unknown) =>
          [] as {
            contextType: string;
            tabId: number;
            windowId: number;
            documentUrl: string;
            frameId?: number;
          }[],
      ),
      onMessage: {
        addListener: vi.fn(
          (listener: Parameters<WorkspaceApi['runtime']['onMessage']['addListener']>[0]) =>
            listeners.add(listener),
        ),
        removeListener: vi.fn(
          (listener: Parameters<WorkspaceApi['runtime']['onMessage']['addListener']>[0]) =>
            listeners.delete(listener),
        ),
      },
    },
    windows: { getCurrent: vi.fn(async () => ({ id: 7 })), update: vi.fn(async () => undefined) },
    tabs: {
      getCurrent: vi.fn(async () => tabs.get(1)),
      get: vi.fn(async (id: number) => {
        const tab = tabs.get(id);
        if (!tab) throw new Error('Tab closed');
        // Deliberately omit all URL/title fields; tests must work without tabs.
        return { id: tab.id, windowId: tab.windowId, active: tab.active };
      }),
      create: vi.fn(async (options: { url: string; active: boolean; windowId: number }) => {
        const tab = {
          id: nextTabId++,
          windowId: options.windowId,
          own: true,
          token: crypto.randomUUID(),
          active: true,
        };
        tabs.set(tab.id, tab);
        return { id: tab.id, windowId: tab.windowId };
      }),
      update: vi.fn(async (id: number, _options: { url: string; active: boolean }) => {
        if (!tabs.get(id)?.own) throw new Error('Attempted to navigate an unrelated tab');
      }),
      onAttached: {
        addListener: vi.fn(
          (listener: Parameters<WorkspaceApi['tabs']['onAttached']['addListener']>[0]) =>
            attachListeners.add(listener),
        ),
        removeListener: vi.fn(
          (listener: Parameters<WorkspaceApi['tabs']['onAttached']['addListener']>[0]) =>
            attachListeners.delete(listener),
        ),
      },
    },
    storage: {
      session: {
        get: vi.fn(async (key: string | null) =>
          key === null ? { ...data } : { [key]: data[key] },
        ),
        set: vi.fn(async (items: Record<string, unknown>) => {
          Object.assign(data, structuredClone(items));
        }),
        remove: vi.fn(async (keys: string | string[]) => {
          for (const key of Array.isArray(keys) ? keys : [keys]) delete data[key];
        }),
      },
    },
  };
  const addPage = (
    id: number,
    windowId = 7,
    options: { own?: boolean; active?: boolean; updatedAt?: number } = {},
  ) => {
    const tab: FixtureTab = {
      id,
      windowId,
      own: options.own ?? true,
      active: options.active,
      token: `page-${id}`,
    };
    tabs.set(id, tab);
    data[`${WORKSPACE_PAGE_PREFIX}${id}`] = {
      tabId: id,
      windowId,
      pageToken: tab.token,
      updatedAt: options.updatedAt ?? NOW,
    };
    return tab;
  };
  return { api, data, tabs, listeners, attachListeners, addPage, replyToProbe };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('workspace routes', () => {
  it.each([
    [{ kind: 'home' } as const, '#/'],
    [{ kind: 'new-component', componentType: 'notes' } as const, '#components/notes/new'],
    [
      { kind: 'component', componentType: 'notes', itemId: 'note-123' } as const,
      '#components/notes/note-123',
    ],
    [{ kind: 'settings' } as const, '#settings'],
    [
      { kind: 'component', componentType: 'reader.rss', itemId: 'entry-1' } as const,
      '#components/reader.rss/entry-1',
    ],
  ])('round-trips the fixed route %j', (route, hash) => {
    expect(buildWorkspaceHash(route)).toBe(hash);
    expect(readWorkspaceRoute(hash)).toEqual(route);
  });
  it('refuses executable, escaped, nested or ambiguous IDs', () => {
    for (const hash of [
      '#components/notes/../../settings',
      '#components/notes/%3Cscript%3E',
      '#components/notes/a/b',
      '#components/notes/new?script=1',
      '#https://example.com',
      '#notes/note-1',
      '#components/Notes/note-1',
      '#components/notes/note-1/extra',
    ])
      expect(readWorkspaceRoute(hash)).toEqual({ kind: 'home' });
    for (const itemId of ['javascript:alert(1)', '../x', 'a/b', 'new', 'a'.repeat(101)])
      expect(() =>
        buildWorkspaceHash({ kind: 'component', componentType: 'notes', itemId }),
      ).toThrow();
    for (const componentType of [
      'javascript:alert(1)',
      '../notes',
      'notes/extra',
      'Notes',
      'a'.repeat(65),
    ]) {
      expect(() =>
        buildWorkspaceHash({ kind: 'component', componentType, itemId: 'note-1' }),
      ).toThrow();
      expect(() => buildWorkspaceHash({ kind: 'new-component', componentType })).toThrow();
    }
    expect(isWorkspaceDocument('moz-extension://other/newtab.html', BASE)).toBe(false);
    expect(isWorkspaceDocument(`${BASE}.evil`, BASE)).toBe(false);
    expect(isWorkspaceDocument(`${BASE}?redirect=https://example.com`, BASE)).toBe(false);
    expect(isWorkspaceDocument(`${BASE}#components/notes/note-1`, BASE)).toBe(true);
  });
  it('asks the background to open a route in the freshly read caller window', async () => {
    native.runtime.sendMessage.mockImplementation(async (request: { requestId: string }) => ({
      ok: true,
      requestId: request.requestId,
    }));
    await openWorkspace({ kind: 'component', componentType: 'notes', itemId: 'note-1' });
    expect(native.runtime.sendMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({
        type: 'tabvo:workspace-open',
        windowId: 7,
        hash: '#components/notes/note-1',
      }),
    );
    native.windows.getCurrent.mockResolvedValueOnce({ id: 8 });
    await openWorkspace({ kind: 'new-component', componentType: 'notes' });
    expect(native.runtime.sendMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({
        windowId: 8,
        hash: '#components/notes/new',
      }),
    );
    await openWorkspace({ kind: 'settings' });
    expect(native.runtime.sendMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({ hash: '#settings' }),
    );
  });
  it.each([
    {
      kind: 'component' as const,
      componentType: 'notes',
      itemId: 'note-123',
      sidebarLink: { token: 'linked-note', sourceInstanceId: 'notes.instance-1' },
    },
    {
      kind: 'new-component' as const,
      componentType: 'notes',
      sidebarLink: { token: 'linked-draft', sourceInstanceId: 'notes.instance-1' },
    },
  ])(
    'opens a linked $kind through the real caller and background message boundary',
    async (route) => {
      const { api, addPage } = fixture();
      addPage(1);
      api.runtime.getContexts.mockResolvedValue([
        { contextType: 'TAB', tabId: 1, windowId: 7, documentUrl: BASE, frameId: 0 },
      ]);
      const broker = createWorkspaceBroker(api, () => NOW);
      native.runtime.sendMessage.mockImplementation(
        (request: unknown) =>
          new Promise((resolve) => {
            // Chrome runtime messages cross a JSON serialization boundary.
            const delivered: unknown = JSON.parse(JSON.stringify(request));
            expect(delivered).not.toHaveProperty('route');
            expect(delivered).toMatchObject({ hash: buildWorkspaceHash(route) });
            expect(
              broker.handleMessage(
                delivered,
                { id: 'tabvo', url: 'chrome-extension://tabvo/sidepanel.html' },
                resolve,
              ),
            ).toBe(true);
          }),
      );

      await expect(openWorkspace(route)).resolves.toBeUndefined();
      const url = api.tabs.update.mock.calls[0]![1].url;
      expect(url).toBe(`${BASE}${buildWorkspaceHash(route)}`);
      expect(readWorkspaceRoute(new URL(url).hash)).toEqual(route);
      expect(api.tabs.create).not.toHaveBeenCalled();
    },
  );
});

describe('same-window workspace reuse', () => {
  it('uses native own-extension TAB contexts without reading sensitive tab fields', async () => {
    const { api, addPage } = fixture();
    addPage(1);
    api.runtime.getContexts.mockResolvedValue([
      { contextType: 'TAB', tabId: 1, windowId: 7, documentUrl: BASE, frameId: 0 },
    ]);
    const broker = createWorkspaceBroker(api, () => NOW);
    expect(
      await broker.open({ kind: 'component', componentType: 'notes', itemId: 'note-1' }, 7),
    ).toBe(1);
    expect(api.tabs.update).toHaveBeenCalledWith(1, {
      url: `${BASE}#components/notes/note-1`,
      active: true,
    });
    expect(api.tabs.create).not.toHaveBeenCalled();
    expect(api.windows.update).toHaveBeenCalledWith(7, { focused: true });
  });
  it('prefers an active workspace over an earlier inactive context', async () => {
    const { api, addPage } = fixture();
    addPage(1, 7, { active: false });
    addPage(2, 7, { active: true });
    api.runtime.getContexts.mockResolvedValue(
      [1, 2].map((tabId) => ({ contextType: 'TAB', tabId, windowId: 7, documentUrl: BASE })),
    );
    expect(await createWorkspaceBroker(api, () => NOW).open({ kind: 'home' }, 7)).toBe(2);
  });
  it('prefers the most recently registered workspace when none is active', async () => {
    const { api, addPage } = fixture();
    addPage(1, 7, { active: false, updatedAt: NOW - 10 });
    addPage(2, 7, { active: false, updatedAt: NOW });
    api.runtime.getContexts.mockResolvedValue(
      [1, 2].map((tabId) => ({ contextType: 'TAB', tabId, windowId: 7, documentUrl: BASE })),
    );
    expect(await createWorkspaceBroker(api, () => NOW).open({ kind: 'home' }, 7)).toBe(2);
  });
  it('falls back to a fresh nonce handshake when getContexts is unavailable', async () => {
    const { api, addPage } = fixture();
    addPage(1);
    Reflect.deleteProperty(api.runtime, 'getContexts');
    expect(await createWorkspaceBroker(api, () => NOW).open({ kind: 'settings' }, 7)).toBe(1);
    expect(api.runtime.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'tabvo:workspace-probe', targetTabId: 1, windowId: 7 }),
    );
    expect(api.tabs.create).not.toHaveBeenCalled();
  });
  it('never trusts a stale session ID now belonging to an ordinary page', async () => {
    const { api, addPage, data } = fixture();
    addPage(9, 7, { own: false });
    const id = await createWorkspaceBroker(api, () => NOW).open({ kind: 'home' }, 7);
    expect(id).not.toBe(9);
    expect(api.tabs.update).not.toHaveBeenCalled();
    expect(data[`${WORKSPACE_PAGE_PREFIX}9`]).toBeUndefined();
    expect(api.tabs.create).toHaveBeenCalledOnce();
  });
  it('keeps other browser windows isolated', async () => {
    const { api, addPage } = fixture();
    addPage(1, 8);
    api.runtime.getContexts.mockResolvedValue([
      { contextType: 'TAB', tabId: 1, windowId: 8, documentUrl: BASE },
    ]);
    const id = await createWorkspaceBroker(api, () => NOW).open({ kind: 'home' }, 7);
    expect(id).not.toBe(1);
    expect(api.tabs.create).toHaveBeenCalledWith({ url: `${BASE}#/`, active: true, windowId: 7 });
    expect(api.tabs.update).not.toHaveBeenCalled();
  });
  it('does not accept a reply with a different nonce or document identity', async () => {
    const { api, addPage, replyToProbe } = fixture();
    addPage(9);
    api.runtime.sendMessage.mockImplementation(async (message) => {
      const response = await replyToProbe(message);
      return response?.tabId === 9
        ? { ...response, nonce: 'wrong-nonce', documentUrl: 'https://example.com/' }
        : response;
    });
    const id = await createWorkspaceBroker(api, () => NOW).open({ kind: 'home' }, 7);
    expect(id).not.toBe(9);
    expect(api.tabs.update).not.toHaveBeenCalledWith(9, expect.anything());
  });
  it('removes expired routing hints without navigating their tab', async () => {
    const { api, data, addPage } = fixture();
    addPage(9, 7, { own: false, updatedAt: NOW - WORKSPACE_PAGE_TTL - 1 });
    await createWorkspaceBroker(api, () => NOW).open({ kind: 'home' }, 7);
    expect(data[`${WORKSPACE_PAGE_PREFIX}9`]).toBeUndefined();
    expect(api.tabs.update).not.toHaveBeenCalled();
  });
  it('serializes concurrent opens and reconstructs reuse after a background restart', async () => {
    const { api } = fixture();
    Reflect.deleteProperty(api.runtime, 'getContexts');
    const broker = createWorkspaceBroker(api, () => NOW);
    const [first, second] = await Promise.all([
      broker.open({ kind: 'component', componentType: 'notes', itemId: 'first' }, 7),
      broker.open({ kind: 'component', componentType: 'notes', itemId: 'second' }, 7),
    ]);
    expect(first).toBe(second);
    expect(api.tabs.create).toHaveBeenCalledOnce();
    const restarted = createWorkspaceBroker(api, () => NOW);
    expect(await restarted.open({ kind: 'settings' }, 7)).toBe(first);
    expect(api.tabs.create).toHaveBeenCalledOnce();
  });
  it('does not create a duplicate while a just-created document has not registered yet', async () => {
    vi.useFakeTimers();
    try {
      const { api } = fixture();
      api.runtime.sendMessage.mockResolvedValue(undefined);
      const broker = createWorkspaceBroker(api, () => NOW);
      const first = broker.open({ kind: 'home' }, 7);
      await vi.advanceTimersByTimeAsync(1_000);
      await first;
      await expect(broker.open({ kind: 'settings' }, 7)).rejects.toThrow('正在打开');
      expect(api.tabs.create).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });
  it('prefers the active registered workspace in the fallback browser path too', async () => {
    const { api, addPage } = fixture();
    Reflect.deleteProperty(api.runtime, 'getContexts');
    addPage(1, 7, { active: false, updatedAt: NOW });
    addPage(2, 7, { active: true, updatedAt: NOW - 10 });
    expect(await createWorkspaceBroker(api, () => NOW).open({ kind: 'home' }, 7)).toBe(2);
  });
  it('cleans closed tabs/windows and updates hints when a workspace moves', async () => {
    const { api, data, addPage } = fixture();
    addPage(1);
    addPage(2, 8);
    const broker = createWorkspaceBroker(api, () => NOW);
    await broker.moveTab(1, 8);
    expect(data[`${WORKSPACE_PAGE_PREFIX}1`]).toMatchObject({ windowId: 8 });
    await broker.removeTab(1);
    expect(data[`${WORKSPACE_PAGE_PREFIX}1`]).toBeUndefined();
    await broker.removeWindow(8);
    expect(data[`${WORKSPACE_PAGE_PREFIX}2`]).toBeUndefined();
  });
  it('accepts only internal bounded routing requests and keeps the response event open', async () => {
    const { api, addPage } = fixture();
    addPage(1);
    const broker = createWorkspaceBroker(api, () => NOW);
    const reply = vi.fn();
    const request = {
      type: 'tabvo:workspace-open',
      requestId: 'request-1',
      windowId: 7,
      hash: '#settings',
    };
    expect(
      broker.handleMessage(request, { id: 'tabvo', url: 'https://example.com/' }, reply),
    ).toBeUndefined();
    expect(reply).toHaveBeenCalledWith(expect.objectContaining({ ok: false }));
    reply.mockClear();
    expect(
      broker.handleMessage(
        request,
        { id: 'tabvo', url: 'chrome-extension://tabvo/sidepanel.html' },
        reply,
      ),
    ).toBe(true);
    await vi.waitFor(() =>
      expect(reply).toHaveBeenCalledWith({ ok: true, requestId: 'request-1' }),
    );
  });
  it.each([
    '#notes/note-1',
    '#components/notes/../note-1',
    '#components/notes/note-1?link=one&link=two',
    '#components/notes/note-1?link=one&source=../bad',
    '#components/notes/note-1?link=one&body=private',
    '#components/notes/note-1?source=source-1',
    '#components/notes/note-1?source=source-1&link=one',
    '#components/notes/note-1?link=%6Fne',
    '#settings?link=one',
  ])('rejects invalid or noncanonical message hash %s without opening tabs', (hash) => {
    const { api } = fixture();
    const broker = createWorkspaceBroker(api, () => NOW);
    const reply = vi.fn();
    expect(
      broker.handleMessage(
        { type: 'tabvo:workspace-open', requestId: 'bad-route', windowId: 7, hash },
        { id: 'tabvo', url: 'chrome-extension://tabvo/sidepanel.html' },
        reply,
      ),
    ).toBeUndefined();
    expect(reply).toHaveBeenCalledWith({
      ok: false,
      requestId: 'bad-route',
      error: 'Invalid workspace route.',
    });
    expect(api.runtime.getContexts).not.toHaveBeenCalled();
    expect(api.tabs.update).not.toHaveBeenCalled();
    expect(api.tabs.create).not.toHaveBeenCalled();
  });
  it('rejects legacy route-object messages and payloads carrying both wire formats', () => {
    const { api } = fixture();
    const broker = createWorkspaceBroker(api, () => NOW);
    const reply = vi.fn();
    for (const payload of [
      { route: { kind: 'settings' } },
      { route: { kind: 'settings' }, hash: '#settings' },
    ]) {
      expect(
        broker.handleMessage(
          { type: 'tabvo:workspace-open', requestId: 'old-wire', windowId: 7, ...payload },
          { id: 'tabvo', url: 'chrome-extension://tabvo/sidepanel.html' },
          reply,
        ),
      ).toBeUndefined();
      expect(reply).toHaveBeenLastCalledWith({
        ok: false,
        requestId: 'old-wire',
        error: 'Invalid workspace request.',
      });
    }
    expect(api.tabs.update).not.toHaveBeenCalled();
    expect(api.tabs.create).not.toHaveBeenCalled();
  });
});

describe('workspace-page registration', () => {
  it('registers only its own tab and answers targeted probes after a fresh getCurrent check', async () => {
    const { api, data, tabs, listeners } = fixture();
    tabs.set(1, { id: 1, windowId: 7, own: true, token: 'unused' });
    const events = new EventTarget();
    const page = {
      location: { href: BASE },
      addEventListener: events.addEventListener.bind(events),
      removeEventListener: events.removeEventListener.bind(events),
    } as unknown as Window;
    const stop = registerWorkspacePage(page, api);
    await vi.waitFor(() =>
      expect(data[`${WORKSPACE_PAGE_PREFIX}1`]).toMatchObject({ tabId: 1, windowId: 7 }),
    );
    const listener = [...listeners][0]!;
    const reply = vi.fn();
    const probe = { type: 'tabvo:workspace-probe', nonce: 'nonce-1', windowId: 7, targetTabId: 1 };
    expect(listener(probe, { id: 'tabvo' }, reply)).toBe(true);
    await vi.waitFor(() =>
      expect(reply).toHaveBeenCalledWith(
        expect.objectContaining({ nonce: 'nonce-1', tabId: 1, documentUrl: BASE }),
      ),
    );
    expect(listener({ ...probe, targetTabId: 2 }, { id: 'tabvo' }, vi.fn())).toBeUndefined();
    stop();
    await vi.waitFor(() => expect(data[`${WORKSPACE_PAGE_PREFIX}1`]).toBeUndefined());
    expect(listeners.size).toBe(0);
  });
  it('does not register sidepanel/options documents as a workspace', () => {
    const { api } = fixture();
    const page = { location: { href: 'chrome-extension://tabvo/sidepanel.html' } } as Window;
    registerWorkspacePage(page, api)();
    expect(api.tabs.getCurrent).not.toHaveBeenCalled();
    expect(api.runtime.onMessage.addListener).not.toHaveBeenCalled();
  });
  it('refreshes the own-page window after moving and finishes rejected probe channels', async () => {
    const { api, data, tabs, listeners, attachListeners } = fixture();
    tabs.set(1, { id: 1, windowId: 7, own: true, token: 'unused' });
    const events = new EventTarget();
    const page = {
      location: { href: BASE },
      addEventListener: events.addEventListener.bind(events),
      removeEventListener: events.removeEventListener.bind(events),
    } as unknown as Window;
    const stop = registerWorkspacePage(page, api);
    await vi.waitFor(() => expect(data[`${WORKSPACE_PAGE_PREFIX}1`]).toBeDefined());
    tabs.get(1)!.windowId = 8;
    for (const listener of attachListeners) listener(1, { newWindowId: 8 });
    await vi.waitFor(() =>
      expect(data[`${WORKSPACE_PAGE_PREFIX}1`]).toMatchObject({ windowId: 8 }),
    );
    const listener = [...listeners][0]!;
    const reply = vi.fn();
    expect(
      listener(
        { type: 'tabvo:workspace-probe', nonce: 'moved', windowId: 8, targetTabId: 1 },
        { id: 'tabvo' },
        reply,
      ),
    ).toBe(true);
    await vi.waitFor(() =>
      expect(reply).toHaveBeenCalledWith(expect.objectContaining({ windowId: 8, tabId: 1 })),
    );
    reply.mockClear();
    page.location.href = 'https://example.com/';
    expect(
      listener(
        { type: 'tabvo:workspace-probe', nonce: 'gone', windowId: 8, targetTabId: 1 },
        { id: 'tabvo' },
        reply,
      ),
    ).toBe(true);
    await vi.waitFor(() => expect(reply).toHaveBeenCalledWith(undefined));
    stop();
  });
});
