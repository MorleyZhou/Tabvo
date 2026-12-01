import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createManifest } from '../src/platform/manifest';

const mock = vi.hoisted(() => {
  const data: Record<string, unknown> = {};
  const changeListeners = new Set<
    (changes: Record<string, { newValue?: unknown }>, area: string) => void
  >();
  const browser = {
    windows: { getCurrent: vi.fn(async () => ({ id: 7 })) },
    sidePanel: { open: vi.fn(async () => undefined) },
    sidebarAction: undefined as undefined | { open: ReturnType<typeof vi.fn> },
    storage: {
      session: {
        set: vi.fn(async (items: Record<string, unknown>) => {
          Object.assign(data, items);
          const changes = Object.fromEntries(
            Object.entries(items).map(([key, value]) => [key, { newValue: value }]),
          );
          changeListeners.forEach((listener) => listener(changes, 'session'));
        }),
        get: vi.fn(async (key: string) => ({ [key]: data[key] })),
        remove: vi.fn(async (key: string) => {
          delete data[key];
        }),
      },
      onChanged: {
        addListener: vi.fn(
          (listener: (changes: Record<string, { newValue?: unknown }>, area: string) => void) =>
            changeListeners.add(listener),
        ),
        removeListener: vi.fn(
          (listener: (changes: Record<string, { newValue?: unknown }>, area: string) => void) =>
            changeListeners.delete(listener),
        ),
      },
    },
    tabs: {
      query: vi.fn(async (): Promise<{ id: number; url?: string; title?: string }[]> => [
        { id: 12, url: 'https://example.com', title: 'Example' },
      ]),
      create: vi.fn(async () => ({ id: 13 })),
      update: vi.fn(async () => undefined),
    },
    permissions: {
      getAll: vi.fn(async () => ({ permissions: ['storage'], origins: [] })),
      request: vi.fn(async () => true),
    },
    search: { query: vi.fn(async () => undefined) },
    runtime: {
      getBrowserInfo: undefined as undefined | ReturnType<typeof vi.fn>,
      onMessage: { addListener: vi.fn(), removeListener: vi.fn() },
    },
  };
  return { browser, data, changeListeners };
});

vi.mock('wxt/browser', () => ({ browser: mock.browser }));

beforeEach(() => {
  vi.clearAllMocks();
  vi.resetModules();
  Object.keys(mock.data).forEach((key) => delete mock.data[key]);
  mock.changeListeners.clear();
  mock.browser.sidePanel.open.mockResolvedValue(undefined);
  mock.browser.sidebarAction = undefined;
  mock.browser.runtime.getBrowserInfo = undefined;
  mock.browser.permissions.request.mockReset().mockResolvedValue(true);
  mock.browser.tabs.query
    .mockReset()
    .mockResolvedValue([{ id: 12, url: 'https://example.com', title: 'Example' }]);
});

describe('per-browser manifest', () => {
  it('keeps the toolbar action dedicated to the sidebar without a popup or extra tab permission', () => {
    for (const target of ['chrome', 'edge', 'firefox']) {
      const manifest = createManifest(target);
      expect(manifest.action).not.toHaveProperty('default_popup');
      expect(manifest.action.default_title).toBe('Tabvo · Sidebar');
      expect(manifest.permissions).toContain('activeTab');
      expect(manifest.permissions).not.toContain('tabs');
    }
  });
  it('keeps Chromium sidePanel and Firefox-only keys in separate builds', () => {
    for (const target of ['chrome', 'edge']) {
      const manifest = createManifest(target);
      expect(manifest.permissions).toContain('sidePanel');
      expect(manifest.permissions).toContain('favicon');
      expect(manifest).not.toHaveProperty('browser_specific_settings');
      expect(manifest).not.toHaveProperty('sidebar_action');
      expect(manifest).toHaveProperty('minimum_chrome_version', '116');
    }
    const firefox = createManifest('firefox');
    expect(firefox.permissions).not.toContain('sidePanel');
    expect(firefox.permissions).not.toContain('favicon');
    expect(firefox).not.toHaveProperty('side_panel');
    expect(firefox).toHaveProperty('browser_specific_settings.gecko.id', 'tabvo@tabvo.local');
    expect(firefox).toHaveProperty('browser_specific_settings.gecko.strict_min_version', '128.0');
    expect(firefox).toHaveProperty('sidebar_action.default_panel', 'sidepanel.html');
  });

  it('has no required tabs, tabGroups, scripting, history, hosts or remote execution', () => {
    for (const target of ['chrome', 'edge', 'firefox']) {
      const manifest = createManifest(target);
      for (const permission of [
        'tabs',
        'tabGroups',
        'scripting',
        'history',
        'bookmarks',
        'alarms',
        'unlimitedStorage',
      ])
        expect(manifest.permissions).not.toContain(permission);
      expect(manifest.optional_permissions).toEqual(['tabs']);
      expect(manifest.host_permissions).toEqual([]);
      expect(manifest.content_security_policy.extension_pages).toContain("script-src 'self'");
      expect(Object.keys(manifest.commands)).toHaveLength(1);
    }
  });
});

describe('sidebar routing', () => {
  it('reads the toolbar-authorized current page for the sidebar star without opening or saving it', async () => {
    const platform = await import('../src/platform/browser');
    await expect(platform.getActivePage()).resolves.toEqual({
      url: 'https://example.com/',
      title: 'Example',
    });
    expect(mock.browser.tabs.query).toHaveBeenCalledWith({ active: true, currentWindow: true });
    expect(mock.browser.permissions.request).not.toHaveBeenCalled();
    expect(mock.browser.tabs.create).not.toHaveBeenCalled();
    expect(mock.browser.tabs.update).not.toHaveBeenCalled();
    expect(mock.browser.storage.session.set).not.toHaveBeenCalled();
  });
  it('requests optional tab access in the click stack and reads the page only after authorization', async () => {
    const platform = await import('../src/platform/browser');
    let authorize!: (granted: boolean) => void;
    mock.browser.permissions.request.mockReturnValueOnce(
      new Promise<boolean>((resolve) => {
        authorize = resolve;
      }),
    );
    const reading = platform.getActivePage({ requestAccess: true });
    expect(mock.browser.permissions.request).toHaveBeenCalledWith({ permissions: ['tabs'] });
    expect(mock.browser.tabs.query).not.toHaveBeenCalled();
    authorize(true);
    await expect(reading).resolves.toEqual({ url: 'https://example.com/', title: 'Example' });
    expect(mock.browser.tabs.create).not.toHaveBeenCalled();
    expect(mock.browser.tabs.update).not.toHaveBeenCalled();
    expect(mock.browser.storage.session.set).not.toHaveBeenCalled();
  });
  it('reads the newly active tab on every click instead of retaining the previous page', async () => {
    const platform = await import('../src/platform/browser');
    await platform.getActivePage({ requestAccess: true });
    mock.browser.tabs.query.mockResolvedValueOnce([
      { id: 31, url: 'https://second.example/article', title: 'Second page' },
    ]);
    await expect(platform.getActivePage({ requestAccess: true })).resolves.toEqual({
      url: 'https://second.example/article',
      title: 'Second page',
    });
    expect(mock.browser.permissions.request).toHaveBeenCalledTimes(2);
    expect(mock.browser.tabs.query).toHaveBeenCalledTimes(2);
  });
  it.each(['denied', 'failed'])(
    'still uses an activeTab grant when optional access is %s',
    async (reason) => {
      const platform = await import('../src/platform/browser');
      if (reason === 'denied') mock.browser.permissions.request.mockResolvedValueOnce(false);
      else mock.browser.permissions.request.mockRejectedValueOnce(new Error('Request unavailable'));
      await expect(platform.getActivePage({ requestAccess: true })).resolves.toEqual({
        url: 'https://example.com/',
        title: 'Example',
      });
    },
  );
  it('allows manual entry when denied access leaves no readable URL', async () => {
    const platform = await import('../src/platform/browser');
    mock.browser.permissions.request.mockResolvedValueOnce(false);
    mock.browser.tabs.query.mockResolvedValueOnce([{ id: 12 }]);
    await expect(platform.getActivePage({ requestAccess: true })).resolves.toBeNull();
  });
  it('allows manual entry when tab lookup fails', async () => {
    const platform = await import('../src/platform/browser');
    mock.browser.tabs.query.mockRejectedValueOnce(new Error('Window closed'));
    await expect(platform.getActivePage({ requestAccess: true })).resolves.toBeNull();
  });
  it.each(['chrome://extensions/', 'javascript:alert(1)', 'https://user:secret@example.com'])(
    'does not autofill unsupported page %s',
    async (url) => {
      const platform = await import('../src/platform/browser');
      mock.browser.tabs.query.mockResolvedValueOnce([{ id: 12, url, title: 'Restricted' }]);
      await expect(platform.getActivePage({ requestAccess: true })).resolves.toBeNull();
    },
  );
  it('opens natively in the same synchronous click stack, before writing routing state', async () => {
    const platform = await import('../src/platform/browser');
    await platform.prepareBrowserContext();
    const opening = platform.openSidebarView('notes', { noteId: 'note-123' });
    expect(mock.browser.sidePanel.open).toHaveBeenCalledWith({ windowId: 7 });
    await opening;
    expect(mock.browser.sidePanel.open.mock.invocationCallOrder[0]!).toBeLessThan(
      mock.browser.storage.session.set.mock.invocationCallOrder[0]!,
    );
    const request = mock.data['tabvo:sidebar-request:7'];
    expect(request).toMatchObject({ id: 'notes', params: { noteId: 'note-123' }, windowId: 7 });
  });

  it('publishes route changes without opening the native panel or navigating browser tabs', async () => {
    const platform = await import('../src/platform/browser');
    await platform.publishSidebarView('notes', { workspaceLink: { token: 'one' } });
    expect(mock.data['tabvo:sidebar-request:7']).toMatchObject({
      id: 'notes',
      params: { workspaceLink: { token: 'one' } },
      windowId: 7,
    });
    expect(mock.browser.sidePanel.open).not.toHaveBeenCalled();
    expect(mock.browser.tabs.update).not.toHaveBeenCalled();
    expect(mock.browser.tabs.create).not.toHaveBeenCalled();
  });

  it('uses the destination window after a workspace tab attachment without waiting in the click stack', async () => {
    const platform = await import('../src/platform/browser');
    await platform.prepareBrowserContext();
    platform.updateBrowserContextWindow(9);
    const opening = platform.openSidebarView('notes');
    expect(mock.browser.sidePanel.open).toHaveBeenCalledWith({ windowId: 9 });
    await opening;
    expect(mock.data['tabvo:sidebar-request:9']).toMatchObject({ windowId: 9 });
    expect(mock.data['tabvo:sidebar-request:7']).toBeUndefined();
  });

  it('serializes an initial open and a quick route update so a pending panel receives the latest route', async () => {
    const platform = await import('../src/platform/browser');
    await platform.prepareBrowserContext();
    const first = platform.openSidebarView('notes', { selected: 'first' });
    const next = platform.publishSidebarView('notes', { selected: 'second' });
    await Promise.all([first, next]);
    expect(
      mock.browser.storage.session.set.mock.calls.map(
        ([value]) => (value['tabvo:sidebar-request:7'] as { params: unknown }).params,
      ),
    ).toEqual([{ selected: 'first' }, { selected: 'second' }]);
    expect(mock.data['tabvo:sidebar-request:7']).toMatchObject({ params: { selected: 'second' } });
    expect(mock.browser.sidePanel.open).toHaveBeenCalledOnce();
  });

  it('uses Firefox sidebarAction directly when available', async () => {
    mock.browser.sidebarAction = { open: vi.fn(async () => undefined) };
    const platform = await import('../src/platform/browser');
    await platform.prepareBrowserContext();
    await platform.openSidebarView('favorites');
    expect(mock.browser.sidebarAction.open).toHaveBeenCalledOnce();
    expect(mock.browser.sidePanel.open).not.toHaveBeenCalled();
  });

  it('delivers a cold-start request once and acknowledges only the matching request', async () => {
    const platform = await import('../src/platform/browser');
    await platform.prepareBrowserContext();
    await platform.openSidebarView('notes', { noteId: 'note-123' });
    const listener = vi.fn();
    const stop = platform.subscribeSidebarRequests(listener);
    await vi.waitFor(() => expect(listener).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(mock.data['tabvo:sidebar-request:7']).toBeUndefined());
    stop();
    expect(mock.changeListeners.size).toBe(0);
  });

  it('rejects expired and other-window messages', async () => {
    const platform = await import('../src/platform/browser');
    const request = { requestId: 'abc', id: 'notes', params: {}, windowId: 7, createdAt: 100_000 };
    expect(platform.validSidebarRequest(request, 8, 100_001)).toBe(false);
    expect(platform.validSidebarRequest(request, 7, 116_000)).toBe(false);
    expect(platform.validSidebarRequest(request, 7, 100_001)).toBe(true);
    expect(platform.validSidebarRequest(null, 7)).toBe(false);
  });

  it('cleans a failed opening without leaving a request to replay on later reopen', async () => {
    const platform = await import('../src/platform/browser');
    await platform.prepareBrowserContext();
    mock.browser.sidePanel.open.mockRejectedValueOnce(new Error('No gesture'));
    await expect(platform.openSidebarView('notes', { noteId: 'note-123' })).rejects.toThrow(
      'No gesture',
    );
    expect(mock.data['tabvo:sidebar-request:7']).toBeUndefined();
  });

  it('rejects executable and credential-bearing URLs before calling browser.tabs', async () => {
    const platform = await import('../src/platform/browser');
    await expect(platform.openUrl('javascript:alert(1)')).rejects.toThrow();
    await expect(platform.openUrl('https://user:secret@example.com')).rejects.toThrow();
    expect(mock.browser.tabs.create).not.toHaveBeenCalled();
    await platform.openUrl('https://example.com');
    expect(mock.browser.tabs.create).toHaveBeenCalledWith({
      url: 'https://example.com/',
      active: true,
    });
  });
});
