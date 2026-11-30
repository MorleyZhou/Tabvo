import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionTab } from '../src/data/types';

const mock = vi.hoisted(() => ({
  browser: {
    windows: { getCurrent: vi.fn(async () => ({ id: 7 })) },
    permissions: {
      contains: vi.fn(async () => true),
      request: vi.fn(async () => true),
    },
    tabs: {
      query: vi.fn(),
      create: vi.fn(),
      group: vi.fn(async () => 999),
    },
    tabGroups: {
      get: vi.fn(async () => ({ title: 'Research', color: 'blue' })),
      update: vi.fn(async () => undefined),
    },
    runtime: { getURL: vi.fn((path: string) => `chrome-extension://tabvo${path}`) },
  },
}));

vi.mock('wxt/browser', () => ({ browser: mock.browser }));

beforeEach(() => {
  vi.clearAllMocks();
  mock.browser.permissions.request.mockResolvedValue(true);
  mock.browser.permissions.contains.mockResolvedValue(true);
  let id = 1;
  mock.browser.tabs.create.mockImplementation(async () => ({ id: id++ }));
  mock.browser.tabs.query.mockResolvedValue([
    { id: 234, url: 'https://example.com', title: 'Example', pinned: true, index: 0, groupId: -1 },
    {
      id: 235,
      url: 'chrome-extension://tabvo/newtab.html',
      title: 'Tabvo',
      pinned: false,
      index: 1,
      groupId: 42,
    },
  ]);
});

describe('local session capture', () => {
  it('requests permission synchronously, then verifies the current grant before reading URLs', async () => {
    const { captureCurrentWindow } = await import('../src/platform/sessions');
    const pending = captureCurrentWindow();
    expect(mock.browser.permissions.request).toHaveBeenCalledOnce();
    expect(mock.browser.permissions.contains).not.toHaveBeenCalled();
    const snapshot = await pending;
    expect(mock.browser.permissions.contains.mock.invocationCallOrder[0]!).toBeLessThan(
      mock.browser.tabs.query.mock.invocationCallOrder[0]!,
    );
    expect(snapshot.tabs[1]!.url).toBe('about:newtab');
    expect(snapshot.groups[0]).toMatchObject({ title: 'Research', color: 'blue' });
    expect(snapshot.tabs[1]!.group).toBe(snapshot.groups[0]!.id);
    expect(JSON.stringify(snapshot)).not.toContain('groupId');
    expect(JSON.stringify(snapshot)).not.toContain('234');
    expect(snapshot.groups[0]!.id).not.toBe('42');
  });

  it('does not read any tabs if the user denies permission', async () => {
    mock.browser.permissions.request.mockResolvedValueOnce(false);
    const { captureCurrentWindow } = await import('../src/platform/sessions');
    await expect(captureCurrentWindow()).rejects.toThrow('Nothing was saved');
    expect(mock.browser.tabs.query).not.toHaveBeenCalled();
  });

  it('requests Chromium group access even when the optional namespace is still unavailable', async () => {
    const apis = mock.browser as { tabGroups?: typeof mock.browser.tabGroups };
    const original = apis.tabGroups;
    delete apis.tabGroups;
    try {
      const { captureCurrentWindow } = await import('../src/platform/sessions');
      await captureCurrentWindow();
      expect(mock.browser.permissions.request).toHaveBeenCalledWith({
        permissions: ['tabs', 'tabGroups'],
      });
    } finally {
      apis.tabGroups = original;
    }
  });

  it('does not trust a prior grant when permission has been revoked', async () => {
    mock.browser.permissions.contains.mockResolvedValueOnce(false);
    const { captureCurrentWindow } = await import('../src/platform/sessions');
    await expect(captureCurrentWindow()).rejects.toThrow('Nothing was saved');
    expect(mock.browser.tabs.query).not.toHaveBeenCalled();
  });

  it('rejects the whole snapshot if any protected or executable page cannot be restored', async () => {
    const { snapshotTabs } = await import('../src/platform/sessions');
    expect(() =>
      snapshotTabs([
        { url: 'https://example.com', pinned: false, index: 0 },
        { url: 'chrome://extensions/', title: 'Extensions', pinned: false, index: 1 },
      ]),
    ).toThrow('no partial session');
    expect(() =>
      snapshotTabs(new Array(501).fill({ url: 'https://example.com', pinned: false, index: 0 })),
    ).toThrow('500');
  });

  it('captures a Space as favorites with own folder groups and no browser permission calls', async () => {
    const { captureSpaceFavorites } = await import('../src/platform/sessions');
    const snapshot = captureSpaceFavorites([
      { id: 'folder', type: 'folder', title: 'Work', folderId: null, spaceId: 'space', order: 0 },
      {
        id: 'link',
        type: 'site',
        title: 'Example',
        url: 'https://example.com',
        folderId: 'folder',
        spaceId: 'space',
        order: 1,
      },
    ]);
    expect(snapshot.tabs).toHaveLength(1);
    expect(snapshot.tabs[0]!.group).toBe(snapshot.groups[0]!.id);
    expect(snapshot.groups[0]!.id).not.toBe('folder');
    expect(mock.browser.permissions.request).not.toHaveBeenCalled();
    expect(mock.browser.tabs.query).not.toHaveBeenCalled();
  });
});

describe('session restore', () => {
  const makeTabs = (count: number): SessionTab[] =>
    Array.from({ length: count }, (_, index) => ({
      url: `https://example.com/${index}`,
      title: `${index}`,
      pinned: index === 0,
      order: index,
    }));

  it('opens background tabs in order across more than two ten-tab batches', async () => {
    const { restoreSessionTabs } = await import('../src/platform/sessions');
    const original = makeTabs(23);
    expect(await restoreSessionTabs(original)).toEqual({ opened: 23, warnings: [] });
    expect(mock.browser.tabs.create).toHaveBeenCalledTimes(23);
    mock.browser.tabs.create.mock.calls.forEach(([options], index) => {
      expect(options).toMatchObject({
        active: false,
        url: `https://example.com/${index}`,
        pinned: index === 0,
        windowId: 7,
      });
    });
    expect(original).toHaveLength(23);
  });

  it('validates every URL before opening any tab', async () => {
    const { restoreSessionTabs } = await import('../src/platform/sessions');
    const tabs = makeTabs(2);
    tabs[1]!.url = 'javascript:alert(1)';
    await expect(restoreSessionTabs(tabs)).rejects.toThrow();
    expect(mock.browser.tabs.create).not.toHaveBeenCalled();
  });

  it('reports a partial browser failure and preserves the original snapshot', async () => {
    const { restoreSessionTabs } = await import('../src/platform/sessions');
    mock.browser.tabs.create
      .mockResolvedValueOnce({ id: 1 })
      .mockRejectedValueOnce(new Error('Window closed'));
    const tabs = makeTabs(3);
    await expect(restoreSessionTabs(tabs)).rejects.toMatchObject({
      opened: 1,
      name: 'SessionRestoreError',
    });
    expect(tabs).toHaveLength(3);
  });

  it('restores fresh group IDs rather than retaining old browser group IDs', async () => {
    const { restoreSessionTabs } = await import('../src/platform/sessions');
    const tabs = makeTabs(2).map((tab) => ({ ...tab, pinned: false, group: 'own-uuid' }));
    const restoring = restoreSessionTabs(tabs, [{ id: 'own-uuid', title: 'Work', color: 'blue' }]);
    expect(mock.browser.permissions.request).toHaveBeenCalledWith({ permissions: ['tabGroups'] });
    await restoring;
    expect(mock.browser.tabs.group).toHaveBeenCalledWith({ tabIds: [1, 2] });
    expect(mock.browser.tabGroups.update).toHaveBeenCalledWith(999, {
      title: 'Work',
      color: 'blue',
    });
    expect(tabs[0]!.group).toBe('own-uuid');
  });
});
