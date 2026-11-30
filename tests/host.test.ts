import { describe, expect, it, vi } from 'vitest';
import { SidebarController, ViewRegistry } from '../src/host/controller';
import { registry as productionRegistry } from '../src/host/registry';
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
function fixture() {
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
  const controller = new SidebarController(registry, container, ctx, onChange, onError);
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

  it('mounts and unmounts the production empty component through the unchanged host', async () => {
    const f = fixture();
    f.register('favorites');
    // The production registry integrates this empty component with a registration only.
    f.registry.register('empty', () => productionRegistry.load('empty'));
    await f.controller.openView('favorites');
    await f.controller.openView('empty', { arbitraryFutureParameter: true });
    expect(f.onChange.mock.calls.at(-1)?.[0]).toMatchObject({ id: 'empty', icon: 'square' });
    await f.controller.goBack();
    expect(f.container.visibleView).toBe('favorites');
    expect(f.onError).not.toHaveBeenCalled();
    await f.controller.dispose();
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

  it('returns to the previous view with its params, then falls back to favorites', async () => {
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
