import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TabvoRepository } from '../src/data/repository';
import { ComponentRegistry } from '../src/widget-system/registry';
import type { WorkbenchState } from '../src/widget-system/contract';
import searchModule from '../src/widgets/search';

const repositories: TabvoRepository[] = [];
function createRepository(databaseName = `tabvo-search-instance-${crypto.randomUUID()}`) {
  const registry = new ComponentRegistry();
  registry.register(searchModule);
  const repository = new TabvoRepository({
    databaseName,
    broadcast: false,
    defaultWorkbench: registry.getDefaultWorkbench,
    validateWorkbench: registry.validateWorkbench,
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

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(repositories.splice(0).map((repository) => repository.close()));
});

describe('search instance configuration persistence', () => {
  it('creates the browser-default preference on the search instance and persists returning to it', async () => {
    const name = `tabvo-search-default-${crypto.randomUUID()}`;
    const repository = createRepository(name);
    const initial = await repository.initialize();
    expect(Object.keys(initial.settings).sort()).toEqual([
      'currentSpaceId',
      'defaultSpaceId',
      'language',
      'workbench',
    ]);
    expect(initial.settings.workbench!.instances).toMatchObject([
      { instanceId: 'default-search', config: { engine: 'default' }, revision: 0 },
    ]);
    await repository.updateWidgetConfig('default-search', { engine: 'google' }, 0);
    await repository.updateWidgetConfig('default-search', { engine: 'default' }, 1);
    await repository.close();
    expect((await workbench(createRepository(name))).instances).toMatchObject([
      { config: { engine: 'default' }, revision: 2 },
    ]);
  });

  it.each(['google', 'bing', 'duckduckgo'] as const)(
    'preserves the instance %s choice after reopening and unrelated writes',
    async (engine) => {
      const name = `tabvo-search-saved-${crypto.randomUUID()}`;
      const repository = createRepository(name);
      await repository.initialize();
      await repository.updateWidgetConfig('default-search', { engine }, 0);
      const before = await workbench(repository);
      await repository.close();
      const reopened = createRepository(name);
      expect(await workbench(reopened)).toEqual(before);
      await reopened.createNote({ title: 'Unrelated data' });
      await reopened.updateSettings({ language: 'en' });
      expect(await workbench(reopened)).toEqual(before);
    },
  );

  it('commits a valid preference and layout together through the workbench draft API', async () => {
    const repository = createRepository();
    const before = await workbench(repository);
    const draft: WorkbenchState = {
      ...before,
      instances: before.instances.map((item) => ({ ...item, config: { engine: 'bing' } })),
      layout: before.layout.map((item) => ({ ...item, x: 0, y: 3 })),
    };
    const saved = await repository.saveWorkbench(draft, before.revision);
    expect(saved).toMatchObject({
      revision: 1,
      instances: [{ revision: 1, config: { engine: 'bing' } }],
      layout: [{ x: 0, y: 3, width: 6, height: 2 }],
    });
    expect(await workbench(repository)).toEqual(saved);
    expect(draft.instances[0]!.revision).toBe(0);
  });

  it.each([
    { engine: 'https://outside.example/' },
    { engine: 'google', destination: 'javascript:alert(1)' },
    { engine: 'invalid' },
  ])(
    'rejects invalid instance preference %j with draft cells and ciphertext unchanged',
    async (config) => {
      const name = `tabvo-search-reject-${crypto.randomUUID()}`;
      const repository = createRepository(name);
      const before = await workbench(repository),
        stored = await storedState(name);
      await expect(repository.updateWidgetConfig('default-search', config, 0)).rejects.toThrow(
        'Invalid search engine',
      );
      await expect(
        repository.saveWorkbench(
          {
            ...before,
            instances: before.instances.map((item) => ({ ...item, config })),
            layout: before.layout.map((item) => ({ ...item, x: 0, y: 3 })),
          },
          before.revision,
        ),
      ).rejects.toThrow('Invalid search engine');
      expect(await workbench(repository)).toEqual(before);
      expect(await storedState(name)).toEqual(stored);
    },
  );

  it('rejects a stale provider change after a concurrent extension page wins the encryption CAS race', async () => {
    const name = `tabvo-search-race-${crypto.randomUUID()}`;
    const first = createRepository(name),
      second = createRepository(name);
    await first.initialize();
    await second.initialize();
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
    const pending = first.updateWidgetConfig('default-search', { engine: 'google' }, 0);
    await entered.promise;
    let before!: WorkbenchState, stored!: Awaited<ReturnType<typeof storedState>>;
    try {
      await second.updateWidgetConfig('default-search', { engine: 'duckduckgo' }, 0);
      before = await workbench(second);
      stored = await storedState(name);
    } finally {
      released.resolve();
    }
    await expect(pending).rejects.toMatchObject({ code: 'WIDGET_REVISION' });
    expect(await workbench(first)).toEqual(before);
    expect(await storedState(name)).toEqual(stored);
  });
});
