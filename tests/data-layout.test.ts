import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DataError, TabvoRepository, type RepositoryOptions } from '../src/data/repository';
import type {
  WidgetInstance,
  WidgetPlacement,
  WorkbenchState,
} from '../src/widget-system/contract';

const repositories: TabvoRepository[] = [];
const widget = (
  instanceId: string,
  componentType = 'clock',
  config: unknown = { timeZone: 'local' },
): WidgetInstance => ({
  instanceId,
  componentType,
  sizeId: '3x1',
  configVersion: 1,
  revision: 0,
  config,
});
const placement = (instanceId: string, x = 0, y = 0, width = 3, height = 1): WidgetPlacement => ({
  instanceId,
  x,
  y,
  width,
  height,
});
const defaults = (): WorkbenchState => ({
  gridVersion: 2,
  revision: 0,
  instances: [widget('default-clock')],
  layout: [placement('default-clock', 2)],
});

// Repository injection seam: the real component registry has its own contract tests.
function validateCatalog(state: WorkbenchState): WorkbenchState {
  if (state.instances.filter((item) => item.componentType === 'notes').length > 1)
    throw new DataError('notes permits one instance', 'WIDGET_MULTIPLICITY');
  for (const item of state.instances) {
    if (item.componentType !== 'clock' && item.componentType !== 'notes') continue;
    const cells = state.layout.find((value) => value.instanceId === item.instanceId)!;
    if (
      !['3x1', '2x2'].includes(item.sizeId) ||
      cells.width !== (item.sizeId === '3x1' ? 3 : 2) ||
      cells.height !== (item.sizeId === '3x1' ? 1 : 2)
    )
      throw new DataError('size dimensions do not match', 'WIDGET_SIZE');
    if (
      item.componentType === 'clock' &&
      typeof (item.config as { timeZone?: unknown })?.timeZone !== 'string'
    )
      throw new DataError('clock timeZone is required', 'WIDGET_CONFIG');
  }
  return state;
}
function createRepository(
  databaseName = `tabvo-workbench-${crypto.randomUUID()}`,
  options: RepositoryOptions = {},
) {
  const repository = new TabvoRepository({
    databaseName,
    broadcast: false,
    defaultWorkbench: defaults,
    validateWorkbench: validateCatalog,
    ...options,
  });
  repositories.push(repository);
  return repository;
}
const workbench = async (repository: TabvoRepository) =>
  (await repository.readSnapshot()).settings.workbench!;
async function storedState(databaseName: string) {
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    const opening = indexedDB.open(databaseName);
    opening.onsuccess = () => resolve(opening.result);
    opening.onerror = () => reject(opening.error);
  });
  try {
    const transaction = database.transaction(['records', 'meta'], 'readonly');
    const done = new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
    });
    const read = <T>(request: IDBRequest<T>) =>
      new Promise<T>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    const [records, revision] = await Promise.all([
      read(transaction.objectStore('records').getAll()),
      read(transaction.objectStore('meta').get('revision')),
    ]);
    await done;
    return { records, revision };
  } finally {
    database.close();
  }
}
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
function holdNextSettingsEncryption() {
  const entered = deferred(),
    released = deferred();
  const encrypt = crypto.subtle.encrypt.bind(crypto.subtle);
  let held = false;
  vi.spyOn(crypto.subtle, 'encrypt').mockImplementation((algorithm, key, data) => {
    const record = JSON.parse(new TextDecoder().decode(data));
    if (!held && record.namespace === 'settings') {
      held = true;
      entered.resolve();
      return released.promise.then(() => encrypt(algorithm, key, data));
    }
    return encrypt(algorithm, key, data);
  });
  return { entered, released };
}
afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(repositories.splice(0).map((repository) => repository.close()));
});

describe('encrypted component instances and placements', () => {
  it('initializes catalog defaults once and preserves a deliberately empty workbench on reopen', async () => {
    const name = `tabvo-empty-${crypto.randomUUID()}`;
    const factory = vi.fn(defaults);
    const repository = createRepository(name, { defaultWorkbench: factory });
    expect((await repository.initialize()).settings.workbench).toEqual(defaults());
    await repository.removeWidget('default-clock', 0);
    expect(await workbench(repository)).toEqual({
      gridVersion: 2,
      revision: 1,
      instances: [],
      layout: [],
    });
    await repository.close();
    const reopened = createRepository(name, { defaultWorkbench: factory });
    expect(await workbench(reopened)).toEqual({
      gridVersion: 2,
      revision: 1,
      instances: [],
      layout: [],
    });
    expect(factory).toHaveBeenCalledTimes(1);
    expect(Object.hasOwn((await reopened.readSnapshot()).settings, 'workbenchLayout')).toBe(false);
  });

  it('persists two clocks with independent configs and preserves unavailable components', async () => {
    const name = `tabvo-instances-${crypto.randomUUID()}`;
    const repository = createRepository(name);
    const input = widget('clock-tokyo', 'clock', { timeZone: 'Asia/Tokyo' });
    await repository.createWidget(input, placement(input.instanceId, 0, 2));
    await repository.createWidget(
      widget('missing-1', 'uninstalled.reader', { source: 'saved', values: [1, null] }),
      placement('missing-1', 6, 4, 1),
    );
    (input.config as { timeZone: string }).timeZone = 'mutated outside repository';
    await repository.updateWidgetConfig('default-clock', { timeZone: 'Europe/London' }, 0);
    await repository.close();
    const state = await workbench(createRepository(name));
    expect(state.revision).toBe(3);
    expect(state.instances.map((item) => item.config)).toEqual([
      { timeZone: 'Europe/London' },
      { timeZone: 'Asia/Tokyo' },
      { source: 'saved', values: [1, null] },
    ]);
    expect(state.layout[2]).toEqual(placement('missing-1', 6, 4, 1));
  });

  it('uses injected multiplicity/config/size validation and never partially writes a rejected creation', async () => {
    const name = `tabvo-invalid-create-${crypto.randomUUID()}`;
    const repository = createRepository(name);
    await repository.createWidget(widget('notes-1', 'notes', {}), placement('notes-1', 0, 2));
    const before = await workbench(repository),
      stored = await storedState(name);
    await expect(
      repository.createWidget(widget('notes-2', 'notes', {}), placement('notes-2', 3, 2)),
    ).rejects.toMatchObject({ code: 'WIDGET_MULTIPLICITY' });
    await expect(
      repository.createWidget(widget('bad-clock', 'clock', {}), placement('bad-clock', 0, 3)),
    ).rejects.toMatchObject({ code: 'WIDGET_CONFIG' });
    await expect(
      repository.createWidget(widget('default-clock'), placement('default-clock', 0, 3)),
    ).rejects.toMatchObject({ code: 'WIDGET_EXISTS' });
    await expect(
      repository.createWidget({ ...widget('forged'), revision: 88 }, placement('forged', 0, 3)),
    ).rejects.toMatchObject({ code: 'WORKBENCH_LAYOUT' });
    expect(await workbench(repository)).toEqual(before);
    expect(await storedState(name)).toEqual(stored);
  });

  it('checks instance revisions for config, size and removal and changes size/cells atomically', async () => {
    const repository = createRepository();
    expect(
      await repository.updateWidgetConfig('default-clock', { timeZone: 'UTC' }, 0),
    ).toMatchObject({ revision: 1 });
    const state = await workbench(repository);
    await expect(repository.removeWidget('default-clock', 0)).rejects.toMatchObject({
      code: 'WIDGET_REVISION',
    });
    await expect(
      repository.changeWidgetSize(
        'default-clock',
        '2x2',
        placement('default-clock', 0, 2, 2, 2),
        0,
      ),
    ).rejects.toMatchObject({ code: 'WIDGET_REVISION' });
    await expect(
      repository.updateWidgetConfig('default-clock', { timeZone: 'Asia/Tokyo' }, 0),
    ).rejects.toMatchObject({ code: 'WIDGET_REVISION' });
    await expect(
      repository.changeWidgetSize('default-clock', '2x2', placement('default-clock', 0, 2), 1),
    ).rejects.toMatchObject({ code: 'WIDGET_SIZE' });
    expect(await workbench(repository)).toEqual(state);
    expect(
      await repository.changeWidgetSize(
        'default-clock',
        '2x2',
        placement('default-clock', 0, 2, 2, 2),
        1,
      ),
    ).toMatchObject({ revision: 2, sizeId: '2x2', config: { timeZone: 'UTC' } });
    expect((await workbench(repository)).layout).toEqual([placement('default-clock', 0, 2, 2, 2)]);
    await repository.removeWidget('default-clock', 2);
    expect(await workbench(repository)).toEqual({
      gridVersion: 2,
      revision: 3,
      instances: [],
      layout: [],
    });
  });

  it('finishes a complete draft atomically and derives all revisions instead of trusting caller values', async () => {
    const repository = createRepository();
    await repository.createWidget(widget('to-remove'), placement('to-remove', 0, 2));
    const before = await workbench(repository);
    const draft: WorkbenchState = {
      revision: 999,
      instances: [
        { ...before.instances[0]!, sizeId: '2x2', config: { timeZone: 'UTC' }, revision: 888 },
        { ...widget('new-clock'), revision: 777 },
      ],
      layout: [placement('default-clock', 0, 0, 2, 2), placement('new-clock', 3, 0)],
    };
    const saved = await repository.saveWorkbench(draft, before.revision);
    expect(saved.revision).toBe(2);
    expect(saved.instances.map((item) => [item.instanceId, item.revision])).toEqual([
      ['default-clock', 1],
      ['new-clock', 0],
    ]);
    expect(saved.layout).toEqual(draft.layout);
    await expect(repository.saveWorkbench(before, before.revision)).rejects.toMatchObject({
      code: 'WORKBENCH_REVISION',
    });
    expect(await workbench(repository)).toEqual(saved);
    const moved: WorkbenchState = {
      ...saved,
      instances: saved.instances.map((item) => ({ ...item, revision: 123 })),
      layout: saved.layout.map((item) => ({ ...item, y: 2 })),
    };
    expect(
      (await repository.saveWorkbench(moved, saved.revision)).instances.map(
        (item) => item.revision,
      ),
    ).toEqual([1, 0]);
  });

  const invalidLayouts: [string, (state: WorkbenchState) => WorkbenchState][] = [
    ['orphan cells', (state) => ({ ...state, layout: [placement('missing')] })],
    ['missing cells', (state) => ({ ...state, layout: [] })],
    ['fractional cells', (state) => ({ ...state, layout: [placement('default-clock', 0.5)] })],
    ['outside grid', (state) => ({ ...state, layout: [placement('default-clock', 13)] })],
    ['non-finite cells', (state) => ({ ...state, layout: [placement('default-clock', NaN)] })],
    [
      'duplicate instances',
      (state) => ({
        ...state,
        instances: [...state.instances, state.instances[0]!],
        layout: [...state.layout, placement('default-clock', 0, 2)],
      }),
    ],
    [
      'overlap',
      (state) => ({
        ...state,
        instances: [...state.instances, widget('other')],
        layout: [...state.layout, placement('other', 3, 0)],
      }),
    ],
  ];
  it.each(invalidLayouts)(
    'rejects %s while retaining the previous ciphertext',
    async (_label, makeInvalid) => {
      const name = `tabvo-invalid-${crypto.randomUUID()}`;
      const repository = createRepository(name);
      const before = await workbench(repository),
        stored = await storedState(name);
      await expect(
        repository.saveWorkbench(makeInvalid(before), before.revision),
      ).rejects.toMatchObject({ code: 'WORKBENCH_LAYOUT' });
      expect(await workbench(repository)).toEqual(before);
      expect(await storedState(name)).toEqual(stored);
    },
  );

  it.each([NaN, undefined, new Date(), { value: Infinity }, [undefined]])(
    'rejects non-JSON config %s without dropping or coercing it',
    async (config) => {
      const repository = createRepository();
      const before = await workbench(repository);
      await expect(repository.updateWidgetConfig('default-clock', config, 0)).rejects.toMatchObject(
        { code: 'WIDGET_CONFIG' },
      );
      expect(await workbench(repository)).toEqual(before);
    },
  );
});

describe('workbench cross-page concurrency', () => {
  it('leaves both the draft and stored ciphertext untouched when encryption fails', async () => {
    const name = `tabvo-workbench-crypto-${crypto.randomUUID()}`;
    const repository = createRepository(name);
    const before = await workbench(repository),
      stored = await storedState(name);
    const draft: WorkbenchState = {
      ...before,
      instances: [...before.instances, widget('added')],
      layout: [...before.layout, placement('added', 0, 3)],
    };
    const originalDraft = structuredClone(draft);
    vi.spyOn(crypto.subtle, 'encrypt').mockRejectedValueOnce(new Error('encryption unavailable'));
    await expect(repository.saveWorkbench(draft, before.revision)).rejects.toThrow(
      'encryption unavailable',
    );
    expect(draft).toEqual(originalDraft);
    expect(await workbench(repository)).toEqual(before);
    expect(await storedState(name)).toEqual(stored);
  });

  it('does not restore cells for an instance deleted while a layout save is encrypting', async () => {
    const name = `tabvo-layout-delete-race-${crypto.randomUUID()}`;
    const repository = createRepository(name),
      other = createRepository(name);
    await repository.initialize();
    await other.initialize();
    const { entered, released } = holdNextSettingsEncryption();
    const saving = repository.saveWorkbenchLayout([placement('default-clock', 0, 3)]);
    await entered.promise;
    let stored!: Awaited<ReturnType<typeof storedState>>;
    try {
      await other.removeWidget('default-clock', 0);
      stored = await storedState(name);
    } finally {
      released.resolve();
    }
    await expect(saving).rejects.toMatchObject({ code: 'WORKBENCH_LAYOUT' });
    expect(await workbench(repository)).toEqual({
      gridVersion: 2,
      revision: 1,
      instances: [],
      layout: [],
    });
    expect(await storedState(name)).toEqual(stored);
  });

  it('retries a layout-only save against the newest configs without overwriting either instance revision', async () => {
    const name = `tabvo-layout-race-${crypto.randomUUID()}`;
    const repository = createRepository(name),
      other = createRepository(name);
    const state = await workbench(repository);
    await other.initialize();
    const { entered, released } = holdNextSettingsEncryption();
    const saving = repository.saveWorkbenchLayout([placement('default-clock', 0, 3)]);
    await entered.promise;
    try {
      await other.updateWidgetConfig('default-clock', { timeZone: 'Asia/Tokyo' }, 0);
      await other.updateSettings({ language: 'en' });
    } finally {
      released.resolve();
    }
    await saving;
    const snapshot = await repository.readSnapshot();
    expect(snapshot.settings.language).toBe('en');
    expect(snapshot.settings.workbench).toMatchObject({
      revision: state.revision + 2,
      instances: [{ revision: 1, config: { timeZone: 'Asia/Tokyo' } }],
      layout: [placement('default-clock', 0, 3)],
    });
  });

  it.each(['config', 'draft'] as const)(
    'rechecks the %s revision after encryption loses a CAS race',
    async (mode) => {
      const name = `tabvo-revision-race-${crypto.randomUUID()}`;
      const repository = createRepository(name),
        other = createRepository(name);
      const state = await workbench(repository);
      await other.initialize();
      const { entered, released } = holdNextSettingsEncryption();
      const pending =
        mode === 'config'
          ? repository.updateWidgetConfig('default-clock', { timeZone: 'Europe/London' }, 0)
          : repository.saveWorkbench(
              { ...state, layout: [placement('default-clock', 0, 3)] },
              state.revision,
            );
      await entered.promise;
      let before!: WorkbenchState, stored!: Awaited<ReturnType<typeof storedState>>;
      try {
        await other.updateWidgetConfig('default-clock', { timeZone: 'Asia/Tokyo' }, 0);
        before = await workbench(other);
        stored = await storedState(name);
      } finally {
        released.resolve();
      }
      await expect(pending).rejects.toMatchObject({
        code: mode === 'config' ? 'WIDGET_REVISION' : 'WORKBENCH_REVISION',
      });
      expect(await workbench(repository)).toEqual(before);
      expect(await storedState(name)).toEqual(stored);
    },
  );
});
