import { describe, expect, it, vi } from 'vitest';
import { SidebarController, ViewRegistry } from '../src/host/controller';
import { SidebarRegistryBridge, defaultSidebarId, sidebarEntries } from '../src/host/registry';
import { ComponentRegistry } from '../src/widget-system/registry';
import type { SidebarComponent, ViewContext, ViewParams } from '../src/host/types';

type FakeContainer = HTMLElement & { visibleView: string | null };
function deferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
function fixture(getDefault?: () => string | undefined) {
  const events: string[] = [];
  const container = {
    visibleView: null,
    replaceChildren: vi.fn(() => {
      events.push('clear');
      container.visibleView = null;
    }),
  } as unknown as FakeContainer;
  let spaceId = 'space-a';
  const ctx: ViewContext = {
    get currentSpaceId() {
      return spaceId;
    },
    openView: vi.fn(),
    goBack: vi.fn(),
  };
  const registry = new ViewRegistry();
  const onChange = vi.fn();
  const onError = vi.fn();
  const controller = new SidebarController(registry, container, ctx, onChange, onError, getDefault);
  function component(id: string, overrides: Partial<SidebarComponent> = {}): SidebarComponent {
    return {
      id,
      title: `${id} title`,
      icon: 'square',
      mount: vi.fn((target: HTMLElement, received: ViewContext) => {
        expect(target).toBe(container);
        expect(received).toBe(ctx);
        events.push(`${id}:mount`);
        container.visibleView = id;
      }),
      onActivate: vi.fn(() => {
        events.push(`${id}:activate`);
      }),
      onDeactivate: vi.fn(() => {
        events.push(`${id}:deactivate`);
      }),
      unmount: vi.fn(() => {
        events.push(`${id}:unmount`);
      }),
      ...overrides,
    };
  }
  function register(id: string, overrides: Partial<SidebarComponent> = {}) {
    const view = component(id, overrides);
    const loader = vi.fn(async () => view);
    registry.register(id, loader);
    return { view, loader };
  }
  return {
    registry,
    controller,
    container,
    ctx,
    events,
    onChange,
    onError,
    register,
    component,
    setSpace: (id: string) => {
      spaceId = id;
    },
  };
}

describe('generic sidebar view registry', () => {
  it('registers factories without loading business code and loads only the requested view', async () => {
    const f = fixture();
    const favorites = f.register('favorites');
    const notes = f.register('notes');
    const future = f.register('future-component');
    expect(favorites.loader).not.toHaveBeenCalled();
    expect(notes.loader).not.toHaveBeenCalled();
    await f.controller.openView('favorites');
    expect(favorites.loader).toHaveBeenCalledTimes(1);
    expect(notes.loader).not.toHaveBeenCalled();
    expect(future.loader).not.toHaveBeenCalled();
    await f.controller.dispose();
  });

  it('rejects empty, duplicate, unknown, and mismatched IDs', async () => {
    const f = fixture();
    const view = f.component('favorites');
    expect(() => f.registry.register('', async () => view)).toThrow();
    f.registry.register('favorites', async () => view);
    expect(() => f.registry.register('favorites', async () => view)).toThrow('Duplicate view');
    await expect(f.registry.load('unknown')).rejects.toThrow('Unknown view');
    f.registry.register('wrong', async () => view);
    await expect(f.registry.load('wrong')).rejects.toThrow('View id mismatch');
  });

  it('rejects a lazy result from an earlier registration, even when its loader is reused', async () => {
    const f = fixture();
    const pending = deferred<SidebarComponent>();
    const load = vi.fn(() => pending.promise);
    const staleDispose = f.registry.register('sample', load);
    const stale = f.registry.load('sample');
    const rejected = expect(stale).rejects.toThrow('unplugged');
    f.registry.unregister('sample');
    f.registry.register('sample', load);
    staleDispose();
    expect(f.registry.has('sample')).toBe(true);
    expect(f.registry.ids()).toEqual(['sample']);
    pending.resolve(f.component('sample'));
    await rejected;
  });
});

describe('component metadata to sidebar registration bridge', () => {
  it('builds lazy sidebar registrations and defaults from metadata without business imports', async () => {
    const catalog = new ComponentRegistry();
    const f = fixture();
    const secondary = vi.fn(async () => f.component('secondary'));
    const primary = vi.fn(async () => f.component('primary'));
    catalog.register({
      id: 'module-secondary',
      sidebar: {
        id: 'secondary',
        title: { 'zh-CN': '次级', en: 'Secondary' },
        icon: 'square',
        load: secondary,
      },
    });
    catalog.register({ id: 'background-only' });
    catalog.register({
      id: 'module-primary',
      sidebar: {
        id: 'primary',
        title: { 'zh-CN': '主视图', en: 'Primary' },
        icon: 'square',
        default: true,
        chrome: 'minimal',
        load: primary,
      },
    });
    const bridge = new SidebarRegistryBridge(catalog);
    expect(bridge.registry.ids()).toEqual(['secondary', 'primary']);
    expect(defaultSidebarId(catalog)).toBe('primary');
    expect(bridge.getDefault()).toBe('primary');
    expect(sidebarEntries(catalog).map((entry) => [entry.id, entry.title.en])).toEqual([
      ['secondary', 'Secondary'],
      ['primary', 'Primary'],
    ]);
    expect(bridge.get('primary')).toMatchObject({ moduleId: 'module-primary', chrome: 'minimal' });
    expect(secondary).not.toHaveBeenCalled();
    expect(primary).not.toHaveBeenCalled();
    await bridge.registry.load('primary');
    expect(primary).toHaveBeenCalledOnce();
    expect(secondary).not.toHaveBeenCalled();
    bridge.clear();
    expect(bridge.registry.ids()).toEqual([]);
  });

  it('updates only the sidebar whose module registration changed', () => {
    const catalog = new ComponentRegistry();
    const f = fixture();
    const first = {
      id: 'first-module',
      sidebar: {
        id: 'first',
        title: { 'zh-CN': '一', en: 'First' },
        icon: 'square',
        load: async () => f.component('first'),
      },
    };
    catalog.register(first);
    const bridge = new SidebarRegistryBridge(catalog);
    const version = bridge.registry.versionOf('first');
    const stop = catalog.subscribe(() => bridge.sync());
    const removeOther = catalog.register({
      id: 'other-module',
      sidebar: {
        id: 'other',
        title: { 'zh-CN': '二', en: 'Other' },
        icon: 'square',
        load: async () => f.component('other'),
      },
    });
    expect(bridge.registry.versionOf('first')).toBe(version);
    removeOther();
    expect(bridge.registry.versionOf('first')).toBe(version);
    catalog.unregister(first.id);
    expect(bridge.registry.has('first')).toBe(false);
    catalog.register(first);
    expect(bridge.registry.versionOf('first')).toBeGreaterThan(version);
    expect(bridge.getDefault()).toBe('first');
    stop();
    bridge.clear();
  });
});

describe('sidebar lifecycle and navigation', () => {
  it('deactivates and unmounts before the next mount, passing params and a live Space context', async () => {
    const f = fixture();
    const favorites = f.register('favorites');
    const notes = f.register('notes');
    const params: ViewParams = { noteId: 'note-1' };
    await f.controller.openView('favorites');
    f.setSpace('space-b');
    expect(f.ctx.currentSpaceId).toBe('space-b');
    await f.controller.openView('notes', params);
    expect(f.events).toEqual([
      'favorites:mount',
      'favorites:activate',
      'favorites:deactivate',
      'favorites:unmount',
      'clear',
      'notes:mount',
      'notes:activate',
    ]);
    expect(notes.view.onActivate).toHaveBeenCalledWith(params);
    expect(favorites.view.mount).toHaveBeenCalledWith(f.container, f.ctx);
    expect(f.onChange.mock.calls.map(([view]) => view.id)).toEqual(['favorites', 'notes']);
    await f.controller.dispose();
    expect(notes.view.onDeactivate).toHaveBeenCalledTimes(1);
    expect(notes.view.unmount).toHaveBeenCalledTimes(1);
    expect(f.container.visibleView).toBeNull();
  });

  it('returns to the previous view with its params, then falls back to the first registered view', async () => {
    const f = fixture();
    f.register('favorites');
    const notes = f.register('notes');
    f.register('empty');
    await f.controller.openView('favorites');
    await f.controller.openView('notes', { noteId: 'persist-selection' });
    await f.controller.openView('empty');
    await f.controller.goBack();
    expect(notes.view.onActivate).toHaveBeenLastCalledWith({ noteId: 'persist-selection' });
    await f.controller.goBack();
    await f.controller.goBack();
    expect(f.onChange.mock.calls.map(([view]) => view.id)).toEqual([
      'favorites',
      'notes',
      'empty',
      'notes',
      'favorites',
      'favorites',
    ]);
    await f.controller.dispose();
  });

  it('does not add duplicate stack entries when selecting another item in the same component', async () => {
    const f = fixture();
    f.register('favorites');
    const notes = f.register('notes');
    await f.controller.openView('favorites');
    await f.controller.openView('notes', { noteId: 'one' });
    await f.controller.openView('notes', { noteId: 'two' });
    expect(notes.view.onActivate).toHaveBeenLastCalledWith({ noteId: 'two' });
    expect(notes.loader).toHaveBeenCalledOnce();
    expect(notes.view.mount).toHaveBeenCalledOnce();
    expect(notes.view.onDeactivate).not.toHaveBeenCalled();
    expect(notes.view.unmount).not.toHaveBeenCalled();
    await f.controller.goBack();
    expect(f.container.visibleView).toBe('favorites');
    await f.controller.dispose();
  });

  it('serializes rapid transitions while leaving the current view mounted during lazy loading', async () => {
    const f = fixture();
    const favorites = f.register('favorites');
    const pending = deferred<SidebarComponent>();
    const started = deferred();
    const notes = f.component('notes');
    f.registry.register('notes', () => {
      started.resolve();
      return pending.promise;
    });
    f.register('empty');
    await f.controller.openView('favorites');
    const openNotes = f.controller.openView('notes');
    const openEmpty = f.controller.openView('empty');
    const back = f.controller.goBack();
    await started.promise;
    expect(f.container.visibleView).toBe('favorites');
    expect(favorites.view.unmount).not.toHaveBeenCalled();
    pending.resolve(notes);
    await Promise.all([openNotes, openEmpty, back]);
    expect(f.onChange.mock.calls.map(([view]) => view.id)).toEqual([
      'favorites',
      'notes',
      'empty',
      'notes',
    ]);
    expect(f.container.visibleView).toBe('notes');
    expect(f.onError).not.toHaveBeenCalled();
    await f.controller.dispose();
  });
});

describe('mounted sidebar parameter navigation', () => {
  it('updates selection without replacing the mounted view or its query and scroll state', async () => {
    const f = fixture();
    const local = { query: '', selectedItemId: '' };
    const notes = f.register('notes', {
      mount: vi.fn(() => {
        f.container.visibleView = 'notes';
        f.container.scrollTop = 0;
        local.query = '';
      }),
      onActivate: vi.fn((params) => {
        local.selectedItemId = String(params?.selectedItemId ?? '');
      }),
    });
    await f.controller.openView('notes', { selectedItemId: 'one' });
    local.query = 'meeting';
    f.container.scrollTop = 168;
    await f.controller.openView('notes', { selectedItemId: 'two' });
    expect(local).toEqual({ query: 'meeting', selectedItemId: 'two' });
    expect(f.container.scrollTop).toBe(168);
    expect(f.controller.currentEntry).toEqual({ id: 'notes', params: { selectedItemId: 'two' } });
    expect(notes.loader).toHaveBeenCalledOnce();
    expect(notes.view.mount).toHaveBeenCalledOnce();
    expect(f.container.replaceChildren).not.toHaveBeenCalled();
    expect(f.onChange).toHaveBeenCalledTimes(2);
    await f.controller.dispose();
  });

  it('reloads a new registration even when its loader returns the same component object', async () => {
    const f = fixture();
    const notes = f.register('notes');
    await f.controller.openView('notes', { selectedItemId: 'one' });
    f.registry.unregister('notes');
    f.registry.register('notes', notes.loader);
    await f.controller.openView('notes', { selectedItemId: 'two' });
    expect(notes.loader).toHaveBeenCalledTimes(2);
    expect(notes.view.mount).toHaveBeenCalledTimes(2);
    expect(notes.view.onDeactivate).toHaveBeenCalledOnce();
    expect(notes.view.unmount).toHaveBeenCalledOnce();
    expect(notes.view.onActivate).toHaveBeenLastCalledWith({ selectedItemId: 'two' });
    await f.controller.dispose();
  });

  it('retains the last successful entry and return stack after an activation error, then retries', async () => {
    const f = fixture();
    f.register('favorites');
    const failure = new Error('Invalid selected item');
    const notes = f.register('notes', {
      onActivate: vi.fn((params) => {
        if (params?.selectedItemId === 'invalid') throw failure;
      }),
    });
    await f.controller.openView('favorites');
    await f.controller.openView('notes', { selectedItemId: 'one' });
    await f.controller.openView('notes', { selectedItemId: 'invalid' });
    expect(f.onError).toHaveBeenCalledWith(failure);
    expect(f.controller.currentEntry).toEqual({ id: 'notes', params: { selectedItemId: 'one' } });
    expect(f.container.visibleView).toBe('notes');
    expect(notes.view.unmount).not.toHaveBeenCalled();
    expect(f.controller.pendingEntry).toBeNull();
    await f.controller.openView('notes', { selectedItemId: 'two' });
    expect(f.controller.currentEntry).toEqual({ id: 'notes', params: { selectedItemId: 'two' } });
    expect(notes.view.mount).toHaveBeenCalledOnce();
    await f.controller.goBack();
    expect(f.container.visibleView).toBe('favorites');
    await f.controller.dispose();
  });

  it.each(['clear', 'dispose'] as const)(
    'does not publish a parameter update after %s and releases its mounted root once',
    async (operation) => {
      const f = fixture();
      const started = deferred();
      const activated = deferred();
      const notes = f.register('notes', {
        onActivate: vi.fn(async (params) => {
          if (params?.selectedItemId === 'two') {
            started.resolve();
            await activated.promise;
          }
        }),
      });
      await f.controller.openView('notes', { selectedItemId: 'one' });
      const open = f.controller.openView('notes', { selectedItemId: 'two' });
      await started.promise;
      const clear = f.controller[operation]();
      activated.resolve();
      await Promise.all([open, clear]);
      expect(notes.view.mount).toHaveBeenCalledOnce();
      expect(notes.view.onDeactivate).toHaveBeenCalledOnce();
      expect(notes.view.unmount).toHaveBeenCalledOnce();
      expect(f.container.visibleView).toBeNull();
      expect(f.controller.currentEntry).toBeNull();
      expect(f.onChange).toHaveBeenCalledOnce();
      expect(f.onError).not.toHaveBeenCalled();
      await f.controller.openView('notes', { selectedItemId: 'three' });
      expect(notes.view.mount).toHaveBeenCalledTimes(operation === 'clear' ? 2 : 1);
      await f.controller.dispose();
    },
  );

  it('releases an active view unplugged during parameter activation before loading its replacement', async () => {
    const f = fixture();
    const started = deferred();
    const activated = deferred();
    const old = f.register('notes', {
      onActivate: vi.fn(async (params) => {
        if (params?.selectedItemId === 'two') {
          started.resolve();
          await activated.promise;
        }
      }),
    });
    await f.controller.openView('notes', { selectedItemId: 'one' });
    const open = f.controller.openView('notes', { selectedItemId: 'two' });
    await started.promise;
    f.registry.unregister('notes');
    const replacement = f.register('notes');
    activated.resolve();
    await open;
    expect(old.view.unmount).toHaveBeenCalledOnce();
    expect(f.controller.currentEntry).toBeNull();
    expect(f.onChange).toHaveBeenCalledOnce();
    expect(replacement.view.mount).not.toHaveBeenCalled();
    await f.controller.openView('notes', { selectedItemId: 'three' });
    expect(replacement.view.mount).toHaveBeenCalledOnce();
    expect(replacement.view.onActivate).toHaveBeenCalledWith({ selectedItemId: 'three' });
    await f.controller.dispose();
  });

  it('resets the return stack while keeping an already mounted default view', async () => {
    const f = fixture(() => 'notes');
    const notes = f.register('notes');
    f.register('favorites');
    await f.controller.openView('notes', { selectedItemId: 'one' });
    await f.controller.openView('favorites');
    await f.controller.openView('notes', { selectedItemId: 'two' });
    await f.controller.reset();
    await f.controller.goBack();
    expect(f.container.visibleView).toBe('notes');
    expect(notes.view.onActivate).toHaveBeenLastCalledWith(undefined);
    expect(notes.loader).toHaveBeenCalledTimes(2);
    expect(notes.view.mount).toHaveBeenCalledTimes(2);
    expect(notes.view.unmount).toHaveBeenCalledOnce();
    await f.controller.dispose();
  });
});

describe('generic defaults and hot unplug cancellation', () => {
  it('uses an injected default rather than a business-specific view ID', async () => {
    const f = fixture(() => 'second');
    f.register('first');
    f.register('second');
    await f.controller.reset();
    expect(f.container.visibleView).toBe('second');
    await f.controller.goBack();
    expect(f.container.visibleView).toBe('second');
    await f.controller.dispose();
  });

  it('handles an empty registry without attempting a nonexistent default', async () => {
    const f = fixture();
    await f.controller.reset();
    await f.controller.goBack();
    expect(f.container.visibleView).toBeNull();
    expect(f.onChange).not.toHaveBeenCalled();
    expect(f.onError).not.toHaveBeenCalled();
    await f.controller.dispose();
  });

  it('clears the mounted view without waiting for an unresolved lazy load, then accepts new navigation', async () => {
    const f = fixture();
    const first = f.register('first');
    const started = deferred();
    const pending = deferred<SidebarComponent>();
    const old = f.component('pending');
    f.registry.register('pending', () => {
      started.resolve();
      return pending.promise;
    });
    f.register('current');
    await f.controller.openView('first');
    const stale = f.controller.openView('pending');
    await started.promise;
    await f.controller.clear();
    expect(first.view.onDeactivate).toHaveBeenCalledOnce();
    expect(first.view.unmount).toHaveBeenCalledOnce();
    expect(f.controller.currentEntry).toBeNull();
    await f.controller.openView('current');
    expect(f.container.visibleView).toBe('current');
    pending.resolve(old);
    await stale;
    expect(old.mount).not.toHaveBeenCalled();
    expect(f.container.visibleView).toBe('current');
    expect(f.onError).not.toHaveBeenCalled();
    await f.controller.dispose();
  });

  it('does not mount a lazily loaded view after its registration was unplugged', async () => {
    const f = fixture();
    const first = f.register('first');
    const pending = deferred<SidebarComponent>();
    const started = deferred();
    const removed = f.component('removed');
    f.registry.register('removed', () => {
      started.resolve();
      return pending.promise;
    });
    await f.controller.openView('first');
    const open = f.controller.openView('removed');
    await started.promise;
    f.registry.unregister('removed');
    pending.resolve(removed);
    await open;
    expect(removed.mount).not.toHaveBeenCalled();
    expect(first.view.unmount).not.toHaveBeenCalled();
    expect(f.container.visibleView).toBe('first');
    expect(f.onError).toHaveBeenCalledOnce();
    const restored = f.register('removed');
    await f.controller.openView('removed');
    expect(restored.view.mount).toHaveBeenCalledOnce();
    await f.controller.dispose();
  });

  it('rechecks registration after the previous asynchronous deactivation', async () => {
    const f = fixture();
    const started = deferred();
    const deactivate = deferred();
    f.register('first', {
      onDeactivate: vi.fn(async () => {
        started.resolve();
        await deactivate.promise;
      }),
    });
    const old = f.register('target');
    await f.controller.openView('first');
    const open = f.controller.openView('target');
    await started.promise;
    f.registry.unregister('target');
    const restored = f.register('target');
    deactivate.resolve();
    await open;
    expect(old.view.mount).not.toHaveBeenCalled();
    expect(restored.view.mount).not.toHaveBeenCalled();
    expect(f.container.visibleView).toBeNull();
    await f.controller.openView('target');
    expect(restored.view.mount).toHaveBeenCalledOnce();
    await f.controller.dispose();
  });

  it('cleans an in-progress mount when clear invalidates it, without disposing the controller', async () => {
    const f = fixture();
    const started = deferred();
    const mounted = deferred();
    const old = f.register('old', {
      mount: vi.fn(async () => {
        started.resolve();
        await mounted.promise;
        f.container.visibleView = 'old';
      }),
    });
    f.register('new');
    const open = f.controller.openView('old');
    await started.promise;
    const clear = f.controller.clear();
    mounted.resolve();
    await Promise.all([open, clear]);
    expect(old.view.onActivate).not.toHaveBeenCalled();
    expect(old.view.unmount).toHaveBeenCalledOnce();
    expect(f.container.visibleView).toBeNull();
    await f.controller.openView('new');
    expect(f.container.visibleView).toBe('new');
    await f.controller.dispose();
  });

  it('drops unplugged return-stack entries and clears old navigation history', async () => {
    const f = fixture();
    f.register('first');
    f.register('second');
    f.register('third');
    await f.controller.openView('first');
    await f.controller.openView('second');
    await f.controller.openView('third');
    f.registry.unregister('second');
    await f.controller.goBack();
    expect(f.container.visibleView).toBe('first');
    await f.controller.openView('third');
    await f.controller.clear();
    await f.controller.reset();
    await f.controller.goBack();
    expect(f.container.visibleView).toBe('first');
    await f.controller.dispose();
  });
});

describe('sidebar failure recovery', () => {
  it('keeps the current view and navigation history when a requested loader fails', async () => {
    const f = fixture();
    const favorites = f.register('favorites');
    f.register('notes');
    await f.controller.openView('favorites');
    await f.controller.openView('not-registered');
    expect(f.container.visibleView).toBe('favorites');
    expect(favorites.view.unmount).not.toHaveBeenCalled();
    expect(f.onError).toHaveBeenCalledOnce();
    await f.controller.openView('notes');
    await f.controller.goBack();
    expect(f.container.visibleView).toBe('favorites');
    await f.controller.dispose();
  });

  it('does not consume the previous view when its lazy loader temporarily fails on Back', async () => {
    const f = fixture();
    f.register('favorites');
    f.register('empty');
    const notes = f.component('notes');
    let loads = 0;
    f.registry.register('notes', async () => {
      if (++loads === 2) throw new Error('temporary load failure');
      return notes;
    });
    await f.controller.openView('favorites');
    await f.controller.openView('notes', { noteId: 'one' });
    await f.controller.openView('empty');
    await f.controller.goBack();
    expect(f.container.visibleView).toBe('empty');
    expect(f.onError).toHaveBeenCalledOnce();
    await f.controller.goBack();
    expect(f.container.visibleView).toBe('notes');
    expect(notes.onActivate).toHaveBeenLastCalledWith({ noteId: 'one' });
    await f.controller.dispose();
  });

  it.each(['mount', 'onActivate'] as const)(
    'cleans up a %s failure and allows subsequent navigation',
    async (method) => {
      const f = fixture();
      f.register('favorites');
      const failure = new Error(`failed ${method}`);
      const broken = f.register('broken', {
        [method]: vi.fn(() => {
          throw failure;
        }),
      });
      await f.controller.openView('favorites');
      await f.controller.openView('broken');
      expect(broken.view.onDeactivate).toHaveBeenCalledOnce();
      expect(broken.view.unmount).toHaveBeenCalledOnce();
      expect(f.container.visibleView).toBeNull();
      expect(f.onError).toHaveBeenCalledWith(failure);
      await f.controller.goBack();
      expect(f.container.visibleView).toBe('favorites');
      await f.controller.dispose();
    },
  );

  it('still unmounts and clears the container when deactivation throws', async () => {
    const f = fixture();
    const favorites = f.register('favorites', {
      onDeactivate: vi.fn(() => {
        throw new Error('failed deactivate');
      }),
    });
    f.register('notes');
    await f.controller.openView('favorites');
    await f.controller.openView('notes');
    expect(favorites.view.unmount).toHaveBeenCalledOnce();
    expect(f.container.visibleView).toBeNull();
    expect(f.onError).toHaveBeenCalledOnce();
    await f.controller.openView('notes');
    expect(f.container.visibleView).toBe('notes');
    await f.controller.dispose();
  });
});

describe('sidebar disposal races', () => {
  it('does not mount a lazy component that resolves after the host is disposed', async () => {
    const f = fixture();
    const pending = deferred<SidebarComponent>();
    const started = deferred();
    const view = f.component('notes');
    f.registry.register('notes', () => {
      started.resolve();
      return pending.promise;
    });
    const open = f.controller.openView('notes');
    await started.promise;
    const dispose = f.controller.dispose();
    pending.resolve(view);
    await Promise.all([open, dispose]);
    expect(view.mount).not.toHaveBeenCalled();
    expect(view.onActivate).not.toHaveBeenCalled();
    expect(f.onChange).not.toHaveBeenCalled();
    expect(f.onError).not.toHaveBeenCalled();
  });

  it('does not mount the next component if disposal occurs during previous async deactivation', async () => {
    const f = fixture();
    const started = deferred();
    const deactivated = deferred();
    const favorites = f.register('favorites', {
      onDeactivate: vi.fn(async () => {
        started.resolve();
        await deactivated.promise;
      }),
    });
    const notes = f.register('notes');
    await f.controller.openView('favorites');
    const open = f.controller.openView('notes');
    await started.promise;
    const dispose = f.controller.dispose();
    deactivated.resolve();
    await Promise.all([open, dispose]);
    expect(favorites.view.unmount).toHaveBeenCalledOnce();
    expect(notes.view.mount).not.toHaveBeenCalled();
    expect(notes.view.onActivate).not.toHaveBeenCalled();
    expect(f.onChange.mock.calls.map(([view]) => view.id)).toEqual(['favorites']);
    expect(f.container.visibleView).toBeNull();
  });

  it('does not activate or publish a component if disposal occurs during async mount', async () => {
    const f = fixture();
    const started = deferred();
    const mounted = deferred();
    const notes = f.register('notes', {
      mount: vi.fn(async () => {
        started.resolve();
        await mounted.promise;
        f.container.visibleView = 'notes';
      }),
    });
    const open = f.controller.openView('notes');
    await started.promise;
    const dispose = f.controller.dispose();
    mounted.resolve();
    await Promise.all([open, dispose]);
    expect(notes.view.onActivate).not.toHaveBeenCalled();
    expect(f.onChange).not.toHaveBeenCalled();
    expect(notes.view.unmount).toHaveBeenCalledOnce();
    expect(f.container.visibleView).toBeNull();
  });

  it('does not publish a component if disposal occurs during async activation', async () => {
    const f = fixture();
    const started = deferred();
    const activated = deferred();
    const notes = f.register('notes', {
      onActivate: vi.fn(async () => {
        started.resolve();
        await activated.promise;
      }),
    });
    const open = f.controller.openView('notes');
    await started.promise;
    const dispose = f.controller.dispose();
    activated.resolve();
    await Promise.all([open, dispose]);
    expect(f.onChange).not.toHaveBeenCalled();
    expect(notes.view.unmount).toHaveBeenCalledOnce();
    expect(f.container.visibleView).toBeNull();
    await f.controller.openView('notes');
    expect(notes.view.mount).toHaveBeenCalledOnce();
  });
});
