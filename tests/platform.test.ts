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
      query: vi.fn(async () => [{ id: 12, url: 'https://example.com', title: 'Example' }]),
      create: vi.fn(async () => ({ id: 13 })),
      update: vi.fn(async () => undefined),
    },
    permissions: { getAll: vi.fn(async () => ({ permissions: ['storage'], origins: [] })) },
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
});

describe('per-browser manifest', () => {
  it('keeps Chromium sidePanel and Firefox-only keys in separate builds', () => {
    for (const target of ['chrome', 'edge']) {
      const manifest = createManifest(target);
      expect(manifest.permissions).toContain('sidePanel');
      expect(manifest).not.toHaveProperty('browser_specific_settings');
      expect(manifest).not.toHaveProperty('sidebar_action');
      expect(manifest).toHaveProperty('minimum_chrome_version', '116');
    }
    const firefox = createManifest('firefox');
    expect(firefox.permissions).not.toContain('sidePanel');
    expect(firefox).not.toHaveProperty('side_panel');
    expect(firefox).toHaveProperty('browser_specific_settings.gecko.id', 'tabvo@tabvo.local');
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
      expect(manifest.optional_permissions).toEqual(['tabs', 'tabGroups']);
      expect(manifest.host_permissions).toEqual([]);
      expect(manifest.content_security_policy.extension_pages).toContain("script-src 'self'");
      expect(Object.keys(manifest.commands)).toHaveLength(1);
    }
  });
});

describe('sidebar routing', () => {
  it.each([
    ['138.0', false],
    ['139.0', true],
  ])(
    'preloads Firefox %s group capability independently of its optional grant',
    async (version, supported) => {
      mock.browser.runtime.getBrowserInfo = vi.fn(async () => ({ version }));
      const platform = await import('../src/platform/browser');
      expect(platform.supportsNativeGroups()).toBeUndefined();
      await platform.prepareBrowserContext();
      expect(platform.supportsNativeGroups()).toBe(supported);
    },
  );

  it('opens natively in the same synchronous click stack, before writing routing state', async () => {
    const platform = await import('../src/platform/browser');
    await platform.prepareBrowserContext();
    const opening = platform.openSidebarView('notes', { noteId: 'note-123' });
    expect(mock.browser.sidePanel.open).toHaveBeenCalledWith({ windowId: 7 });
    expect(mock.browser.sidePanel.open.mock.invocationCallOrder[0]!).toBeLessThan(
      mock.browser.storage.session.set.mock.invocationCallOrder[0]!,
    );
    await opening;
    const request = mock.data['tabvo:sidebar-request:7'];
    expect(request).toMatchObject({ id: 'notes', params: { noteId: 'note-123' }, windowId: 7 });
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
