import { describe, expect, it, vi } from 'vitest';
vi.mock('wxt/browser', () => ({ browser: {} }));
import { buildWorkspaceHash } from '../src/platform/workspace';
import {
  registerWorkspaceReturn,
  returnLinkedWorkspace,
  type WorkspaceReturnApi,
} from '../src/platform/workspace-return';
import type { ComponentDocumentRoute } from '../src/widget-system/contract';

const route = (token = 'current-link', draft = false): ComponentDocumentRoute => ({
  ...(draft
    ? { kind: 'new-component', componentType: 'notes' }
    : { kind: 'component', componentType: 'notes', itemId: 'note-a' }),
  sidebarLink: { token, sourceInstanceId: 'notes-widget' },
});
const target = {
  token: 'current-link',
  componentType: 'notes',
  sourceInstanceId: 'notes-widget',
  selectedItemId: 'note-a',
};
const request = {
  type: 'tabvo:workspace-return',
  ...target,
  windowId: 7,
};
const sender = { id: 'tabvo', url: 'chrome-extension://tabvo/sidepanel.html' };

function fixture(initialRoute = route()) {
  const page = { location: { hash: buildWorkspaceHash(initialRoute) } } as Window;
  const listeners = new Set<
    Parameters<WorkspaceReturnApi['runtime']['onMessage']['addListener']>[0]
  >();
  const api = {
    runtime: {
      id: 'tabvo',
      getURL: (path: string) => `chrome-extension://tabvo${path}`,
      sendMessage: vi.fn(async (_message: unknown): Promise<unknown> => undefined),
      onMessage: {
        addListener: (listener: Parameters<typeof listeners.add>[0]) => listeners.add(listener),
        removeListener: (listener: Parameters<typeof listeners.delete>[0]) =>
          listeners.delete(listener),
      },
    },
    tabs: { getCurrent: vi.fn(async () => ({ id: 10, windowId: 7 })) },
    windows: { getCurrent: vi.fn(async () => ({ id: 7 })) },
  } satisfies WorkspaceReturnApi;
  const error = vi.fn();
  const dispose = registerWorkspaceReturn(page, error, api);
  function receive(message: unknown, from = sender): Promise<void> {
    return new Promise((resolve) => {
      const listener = [...listeners][0];
      if (!listener || listener(message, from, () => resolve()) !== true) resolve();
    });
  }
  return { page, api, error, dispose, receive, listeners };
}

describe('sidebar back returns only its linked workspace', () => {
  it.each([false, true])(
    'returns an existing document or unsaved draft (draft=%s)',
    async (draft) => {
      const f = fixture(route('current-link', draft));
      await f.receive(draft ? { ...request, selectedItemId: undefined } : request);
      expect(f.page.location.hash).toBe('#/');
      expect(f.error).not.toHaveBeenCalled();
    },
  );

  it('keeps unrelated, replaced, or already returned routes untouched', async () => {
    const f = fixture(route('new-link'));
    const original = f.page.location.hash;
    await f.receive(request);
    expect(f.page.location.hash).toBe(original);
    f.page.location.hash = '#/';
    await f.receive(request);
    expect(f.page.location.hash).toBe('#/');
    expect(f.api.tabs.getCurrent).not.toHaveBeenCalled();
  });

  it('ignores a return from a different browser window', async () => {
    const f = fixture();
    const original = f.page.location.hash;
    await f.receive({ ...request, windowId: 8 });
    expect(f.page.location.hash).toBe(original);
  });

  it.each([
    { ...request, sourceInstanceId: 'another-widget' },
    { ...request, selectedItemId: 'note-b' },
    { ...request, selectedItemId: undefined },
  ])('ignores returns targeting a different document: %j', async (message) => {
    const f = fixture();
    const original = f.page.location.hash;
    await f.receive(message);
    expect(f.page.location.hash).toBe(original);
    expect(f.api.tabs.getCurrent).not.toHaveBeenCalled();
  });

  it.each([
    { ...request, token: '../invalid' },
    { ...request, componentType: 'clock' },
    { ...request, windowId: -1 },
    { ...request, windowId: '7' },
    { ...request, type: 'tabvo:workspace-open' },
  ])('ignores malformed or mismatched requests: %j', async (message) => {
    const f = fixture();
    const original = f.page.location.hash;
    await f.receive(message);
    expect(f.page.location.hash).toBe(original);
    expect(f.api.tabs.getCurrent).not.toHaveBeenCalled();
  });

  it.each([
    { ...sender, id: 'another-extension' },
    { ...sender, url: 'https://example.com/' },
    { ...sender, url: 'chrome-extension://tabvo/newtab.html' },
  ])('accepts only this extension sidebar as sender: %j', async (from) => {
    const f = fixture();
    const original = f.page.location.hash;
    await f.receive(request, from);
    expect(f.page.location.hash).toBe(original);
    expect(f.api.tabs.getCurrent).not.toHaveBeenCalled();
  });

  it('rechecks the current link after the browser lookup', async () => {
    const f = fixture();
    let finish!: (value: { id: number; windowId: number }) => void;
    f.api.tabs.getCurrent.mockImplementationOnce(
      () => new Promise((resolve) => (finish = resolve)),
    );
    const returning = f.receive(request);
    f.page.location.hash = buildWorkspaceHash(route('new-link'));
    finish({ id: 10, windowId: 7 });
    await returning;
    expect(f.page.location.hash).toBe(buildWorkspaceHash(route('new-link')));
  });

  it.each([
    { ...route(), itemId: 'note-b' } as ComponentDocumentRoute,
    route('current-link', true),
  ])('does not exit a new route sharing the same link token: %j', async (nextRoute) => {
    const f = fixture();
    let finish!: (value: { id: number; windowId: number }) => void;
    f.api.tabs.getCurrent.mockImplementationOnce(
      () => new Promise((resolve) => (finish = resolve)),
    );
    const returning = f.receive(request);
    const nextHash = buildWorkspaceHash(nextRoute);
    f.page.location.hash = nextHash;
    finish({ id: 10, windowId: 7 });
    await returning;
    expect(f.page.location.hash).toBe(nextHash);
  });

  it('removes its listener and cancels pending return work on disposal', async () => {
    const f = fixture();
    let finish!: (value: { id: number; windowId: number }) => void;
    f.api.tabs.getCurrent.mockImplementationOnce(
      () => new Promise((resolve) => (finish = resolve)),
    );
    const returning = f.receive(request);
    f.dispose();
    finish({ id: 10, windowId: 7 });
    await returning;
    expect(f.page.location.hash).toBe(buildWorkspaceHash(route()));
    expect(f.listeners.size).toBe(0);
  });

  it('sends the current browser window and token without opening a tab', async () => {
    const f = fixture();
    await returnLinkedWorkspace(target, f.api);
    expect(f.api.runtime.sendMessage).toHaveBeenCalledWith(request);
    expect(f.api.tabs.getCurrent).not.toHaveBeenCalled();
  });

  it('does not return a new same-link document while the sender waits for its window', async () => {
    const f = fixture();
    let finish!: (value: { id: number }) => void;
    f.api.windows.getCurrent.mockImplementationOnce(
      () => new Promise((resolve) => (finish = resolve)),
    );
    f.api.runtime.sendMessage.mockImplementationOnce((message) => f.receive(message));
    const returning = returnLinkedWorkspace(target, f.api);
    const nextHash = buildWorkspaceHash({ ...route(), itemId: 'note-b' } as ComponentDocumentRoute);
    f.page.location.hash = nextHash;
    finish({ id: 7 });
    await returning;
    expect(f.page.location.hash).toBe(nextHash);
    expect(f.api.tabs.getCurrent).not.toHaveBeenCalled();
  });

  it('allows sidebar back when the linked workspace was already closed', async () => {
    const f = fixture();
    f.api.runtime.sendMessage.mockRejectedValueOnce(new Error('Receiving end does not exist.'));
    await expect(returnLinkedWorkspace(target, f.api)).resolves.toBeUndefined();
  });
});
