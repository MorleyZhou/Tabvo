import { describe, expect, it, vi } from 'vitest';
import type { WidgetSize, WorkbenchState } from '../src/widget-system/contract';
import { applyWidgetSizeChange, WidgetSizeChangeError } from '../src/workspace/resize';

type Host = Parameters<typeof applyWidgetSizeChange>[0];

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function initialState(): WorkbenchState {
  return {
    revision: 17,
    instances: [
      {
        instanceId: 'reader-1',
        componentType: 'custom.reader',
        sizeId: '1x1',
        configVersion: 1,
        revision: 4,
        config: { source: 'personal' },
      },
    ],
    layout: [{ instanceId: 'reader-1', x: 0, y: 0, width: 1, height: 1 }],
  };
}

function acceptedState(next: WorkbenchState, revision: number): WorkbenchState {
  return {
    ...next,
    revision,
    instances: next.instances.map((instance) => ({ ...instance, revision: instance.revision + 1 })),
  };
}

function createHost(overrides: Partial<Pick<Host, 'state' | 'blocked' | 'lock'>> = {}) {
  const sizes: WidgetSize[] = [
    { id: '1x1', columns: 1, rows: 1 },
    { id: '2x1', columns: 2, rows: 1 },
    { id: '2x2', columns: 2, rows: 2 },
  ];
  return {
    state: initialState(),
    blocked: false,
    lock: { current: false },
    ...overrides,
    getSize: vi.fn((componentType: string, sizeId: string) =>
      componentType === 'custom.reader' ? sizes.find((size) => size.id === sizeId) : undefined,
    ),
    save: vi.fn(async (next: WorkbenchState, expectedRevision: number) =>
      acceptedState(next, expectedRevision + 1),
    ),
    commit: vi.fn((_saved: WorkbenchState) => undefined),
    setSaving: vi.fn((_saving: boolean) => undefined),
  } satisfies Host;
}

function expectNoWrites(host: ReturnType<typeof createHost>) {
  expect(host.save).not.toHaveBeenCalled();
  expect(host.commit).not.toHaveBeenCalled();
  expect(host.setSaving).not.toHaveBeenCalled();
}

describe('widget size changes', () => {
  it('waits for a CAS save and commits the accepted snapshot using the original expected revision', async () => {
    const host = createHost();
    const before = structuredClone(host.state);
    const saving = deferred<WorkbenchState>();
    host.save.mockReturnValueOnce(saving.promise);

    const pending = applyWidgetSizeChange(host, 'reader-1', '2x2');
    expect(host.lock.current).toBe(true);
    expect(host.setSaving.mock.calls).toEqual([[true]]);
    expect(host.getSize).toHaveBeenCalledWith('custom.reader', '2x2');
    const next: WorkbenchState = {
      ...before,
      instances: [{ ...before.instances[0]!, sizeId: '2x2' }],
      layout: [{ instanceId: 'reader-1', x: 0, y: 0, width: 2, height: 2 }],
    };
    expect(host.save).toHaveBeenCalledExactlyOnceWith(next, 17);
    await Promise.resolve();
    expect(host.commit).not.toHaveBeenCalled();
    expect(host.state).toEqual(before);

    const accepted = acceptedState(next, 18);
    saving.resolve(accepted);
    await expect(pending).resolves.toBe('saved');
    expect(host.commit).toHaveBeenCalledExactlyOnceWith(accepted);
    expect(host.lock.current).toBe(false);
    expect(host.setSaving.mock.calls).toEqual([[true], [false]]);
    expect(host.state).toEqual(before);
  });

  it('returns unchanged without writes when the requested size is already selected', async () => {
    const host = createHost();
    const before = structuredClone(host.state);

    await expect(applyWidgetSizeChange(host, 'reader-1', '1x1')).resolves.toBe('unchanged');
    expectNoWrites(host);
    expect(host.lock.current).toBe(false);
    expect(host.state).toEqual(before);
  });

  it.each(['instance', 'size', 'component'] as const)(
    'rejects an unavailable %s without changing a draft or persisted state',
    async (unavailable) => {
      const host = createHost();
      if (unavailable === 'component') {
        host.state = {
          ...host.state,
          instances: [{ ...host.state.instances[0]!, componentType: 'uninstalled.reader' }],
        };
      }
      const before = structuredClone(host.state);
      const pending = applyWidgetSizeChange(
        host,
        unavailable === 'instance' ? 'missing-reader' : 'reader-1',
        unavailable === 'size' ? 'missing-size' : '2x2',
      );

      await expect(pending).rejects.toBeInstanceOf(WidgetSizeChangeError);
      await expect(pending).rejects.toMatchObject({ code: 'UNAVAILABLE' });
      expectNoWrites(host);
      expect(host.lock.current).toBe(false);
      expect(host.state).toEqual(before);
    },
  );

  it('rejects a size that cannot fit the remaining real grid cells without writing', async () => {
    const state = initialState();
    const host = createHost({
      state: {
        ...state,
        instances: [
          ...state.instances,
          {
            ...state.instances[0]!,
            instanceId: 'blocker',
            componentType: 'other',
            sizeId: '13x10',
          },
        ],
        layout: [
          { instanceId: 'reader-1', x: 13, y: 0, width: 1, height: 1 },
          { instanceId: 'blocker', x: 0, y: 0, width: 13, height: 10 },
        ],
      },
    });
    const before = structuredClone(host.state);

    await expect(applyWidgetSizeChange(host, 'reader-1', '2x2')).rejects.toMatchObject({
      code: 'NO_ROOM',
    });
    expectNoWrites(host);
    expect(host.lock.current).toBe(false);
    expect(host.state).toEqual(before);
  });

  it('rejects a rapid second request while the first save is still pending', async () => {
    const host = createHost();
    const saving = deferred<WorkbenchState>();
    host.save.mockReturnValueOnce(saving.promise);
    const first = applyWidgetSizeChange(host, 'reader-1', '2x2');
    try {
      await expect(applyWidgetSizeChange(host, 'reader-1', '2x1')).rejects.toMatchObject({
        code: 'BUSY',
      });
      expect(host.save).toHaveBeenCalledOnce();
      expect(host.commit).not.toHaveBeenCalled();
      expect(host.lock.current).toBe(true);
      expect(host.setSaving.mock.calls).toEqual([[true]]);
    } finally {
      saving.resolve(acceptedState(host.save.mock.calls[0]![0], 18));
    }
    await expect(first).resolves.toBe('saved');
    expect(host.commit).toHaveBeenCalledOnce();
    expect(host.lock.current).toBe(false);
  });

  it.each(['blocked', 'lock'] as const)(
    'rejects an existing %s without releasing its owner',
    async (busy) => {
      const host = createHost({ blocked: busy === 'blocked', lock: { current: busy === 'lock' } });
      const before = structuredClone(host.state);

      await expect(applyWidgetSizeChange(host, 'reader-1', '2x2')).rejects.toMatchObject({
        code: 'BUSY',
      });
      expectNoWrites(host);
      expect(host.lock.current).toBe(busy === 'lock');
      expect(host.state).toEqual(before);
    },
  );

  it('propagates save failure without commit or staging, releases the lock and permits retry', async () => {
    const host = createHost();
    const before = structuredClone(host.state);
    const failure = new Error('CAS revision changed');
    host.save.mockRejectedValueOnce(failure);

    await expect(applyWidgetSizeChange(host, 'reader-1', '2x2')).rejects.toBe(failure);
    expect(host.commit).not.toHaveBeenCalled();
    expect(host.lock.current).toBe(false);
    expect(host.setSaving.mock.calls).toEqual([[true], [false]]);
    expect(host.state).toEqual(before);

    await expect(applyWidgetSizeChange(host, 'reader-1', '2x2')).resolves.toBe('saved');
    expect(host.save.mock.calls.map(([, expectedRevision]) => expectedRevision)).toEqual([17, 17]);
    expect(host.commit).toHaveBeenCalledOnce();
    expect(host.lock.current).toBe(false);
    expect(host.setSaving.mock.calls).toEqual([[true], [false], [true], [false]]);
  });
});
