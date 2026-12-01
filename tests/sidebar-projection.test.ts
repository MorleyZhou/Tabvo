import { describe, expect, it, vi } from 'vitest';
import { ComponentRegistry } from '../src/widget-system/registry';
import { observeSidebarProjection } from '../src/widget-system/useSidebarProjection';
import type { SidebarProjectionState } from '../src/widget-system/useSidebarProjection';
import type { AnySidebarProjection, WidgetInstance } from '../src/widget-system/contract';

type Item = { id: string; title: string; updatedAt: number };
const first: Item = { id: 'first', title: 'First', updatedAt: 1 };
const second: Item = { id: 'second', title: 'Second', updatedAt: 2 };
const instance: WidgetInstance = {
  instanceId: 'source',
  componentType: 'notes',
  presetId: 'list-2x1',
  configVersion: 1,
  revision: 1,
  config: { noteIds: ['first'] },
};
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((yes) => {
    resolve = yes;
  });
  return { promise, resolve };
}
function fixture(overrides: Partial<AnySidebarProjection> = {}) {
  const registry = new ComponentRegistry();
  let notify = () => {};
  const unsubscribe = vi.fn();
  const projection: AnySidebarProjection = {
    id: 'notes.list',
    createScope: vi.fn((value) => ({ noteIds: value.config.noteIds })),
    parseScope: vi.fn((value) => value),
    read: vi.fn(async () => ({ revision: 1, items: [first] })),
    subscribe: vi.fn((_scope, changed) => {
      notify = changed;
      return unsubscribe;
    }),
    ...overrides,
  };
  const load = vi.fn(async () => projection);
  registry.register({ id: 'notes', projections: [{ id: 'notes.list', load }] });
  const changed = vi.fn<(state: SidebarProjectionState<Item>) => void>();
  const latest = () => changed.mock.lastCall?.[0];
  return { registry, projection, load, unsubscribe, changed, latest, notify: () => notify() };
}

describe('live sidebar projection consumption', () => {
  it('derives bound scope from the current instance and subscribes before reading DTOs', async () => {
    const f = fixture();
    const stop = observeSidebarProjection<Item>(f.registry, 'notes.list', { instance }, f.changed);
    expect(f.latest()).toEqual({ status: 'loading', items: [] });
    await vi.waitFor(() => expect(f.latest()).toEqual({ status: 'ready', items: [first] }));
    expect(f.projection.createScope).toHaveBeenCalledWith(instance);
    expect(f.projection.parseScope).toHaveBeenCalledWith({ noteIds: ['first'] });
    expect(f.projection.subscribe).toHaveBeenCalledWith(
      { noteIds: ['first'] },
      expect.any(Function),
    );
    expect(vi.mocked(f.projection.subscribe).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(f.projection.read).mock.invocationCallOrder[0]!,
    );
    const signal = vi.mocked(f.projection.read).mock.calls[0]![1];
    stop();
    stop();
    expect(signal.aborted).toBe(true);
    expect(f.unsubscribe).toHaveBeenCalledOnce();
    const calls = f.changed.mock.calls.length;
    f.notify();
    f.registry.unregister('notes');
    expect(f.changed).toHaveBeenCalledTimes(calls);
  });

  it('uses parseScope for the global entry without inventing a source instance', async () => {
    const f = fixture();
    const stop = observeSidebarProjection<Item>(
      f.registry,
      'notes.list',
      { scope: { noteIds: [] } },
      f.changed,
    );
    await vi.waitFor(() => expect(f.latest()?.status).toBe('ready'));
    expect(f.projection.createScope).not.toHaveBeenCalled();
    expect(f.projection.parseScope).toHaveBeenCalledWith({ noteIds: [] });
    stop();
  });

  it('keeps only the newest subscribed read when storage responses finish out of order', async () => {
    const old = deferred<{ revision: number; items: Item[] }>();
    const read = vi
      .fn()
      .mockReturnValueOnce(old.promise)
      .mockResolvedValue({ revision: 2, items: [second] });
    const f = fixture({ read });
    const stop = observeSidebarProjection<Item>(f.registry, 'notes.list', { instance }, f.changed);
    await vi.waitFor(() => expect(read).toHaveBeenCalledOnce());
    f.notify();
    await vi.waitFor(() => expect(f.latest()).toEqual({ status: 'ready', items: [second] }));
    old.resolve({ revision: 1, items: [first] });
    await old.promise;
    await Promise.resolve();
    expect(f.changed.mock.calls.some(([value]) => value.items.includes(first))).toBe(false);
    stop();
  });

  it('disposes a lazy load before it can create a scope or subscribe', async () => {
    const f = fixture();
    const code = deferred<AnySidebarProjection>();
    f.load.mockReturnValueOnce(code.promise);
    const stop = observeSidebarProjection<Item>(f.registry, 'notes.list', { instance }, f.changed);
    stop();
    code.resolve(f.projection);
    await code.promise;
    await Promise.resolve();
    expect(f.projection.createScope).not.toHaveBeenCalled();
    expect(f.projection.subscribe).not.toHaveBeenCalled();
    expect(f.projection.read).not.toHaveBeenCalled();
  });

  it('ignores unrelated registration changes and clears data on its own unplug', async () => {
    const f = fixture();
    const stop = observeSidebarProjection<Item>(f.registry, 'notes.list', { instance }, f.changed);
    await vi.waitFor(() => expect(f.latest()?.status).toBe('ready'));
    f.registry.register({ id: 'other' });
    expect(f.latest()).toEqual({ status: 'ready', items: [first] });
    expect(f.unsubscribe).not.toHaveBeenCalled();
    expect(f.projection.read).toHaveBeenCalledOnce();
    f.registry.unregister('notes');
    expect(f.latest()).toEqual({ status: 'unavailable', items: [] });
    expect(f.unsubscribe).toHaveBeenCalledOnce();
    expect(vi.mocked(f.projection.read).mock.calls[0]![1].aborted).toBe(true);
    stop();
  });

  it('never publishes an old scope after replacement, and derives the new config again', async () => {
    const old = deferred<{ revision: number; items: Item[] }>();
    const read = vi
      .fn()
      .mockReturnValueOnce(old.promise)
      .mockResolvedValue({ revision: 2, items: [second] });
    const f = fixture({ read });
    const stopOld = observeSidebarProjection<Item>(
      f.registry,
      'notes.list',
      { instance },
      f.changed,
    );
    await vi.waitFor(() => expect(read).toHaveBeenCalledOnce());
    stopOld();
    const updated = { ...instance, revision: 2, config: { noteIds: ['second'] } };
    const stopNew = observeSidebarProjection<Item>(
      f.registry,
      'notes.list',
      { instance: updated },
      f.changed,
    );
    expect(f.latest()).toEqual({ status: 'loading', items: [] });
    await vi.waitFor(() => expect(f.latest()).toEqual({ status: 'ready', items: [second] }));
    expect(f.projection.createScope).toHaveBeenLastCalledWith(updated);
    old.resolve({ revision: 1, items: [first] });
    await old.promise;
    await Promise.resolve();
    expect(f.changed.mock.calls.some(([value]) => value.items.includes(first))).toBe(false);
    stopNew();
  });

  it('clears failed reads and allows a new session to retry the cached projection', async () => {
    const error = new Error('read failed');
    const read = vi
      .fn()
      .mockImplementationOnce(() => {
        throw error;
      })
      .mockResolvedValue({ revision: 2, items: [second] });
    const f = fixture({ read });
    const stop = observeSidebarProjection<Item>(f.registry, 'notes.list', { instance }, f.changed);
    await vi.waitFor(() => expect(f.latest()).toEqual({ status: 'error', items: [], error }));
    stop();
    const retry = observeSidebarProjection<Item>(f.registry, 'notes.list', { instance }, f.changed);
    await vi.waitFor(() => expect(f.latest()).toEqual({ status: 'ready', items: [second] }));
    expect(f.load).toHaveBeenCalledOnce();
    expect(f.projection.subscribe).toHaveBeenCalledTimes(2);
    retry();
  });
});
