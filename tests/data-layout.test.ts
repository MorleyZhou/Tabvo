import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { TabvoRepository } from '../src/data/repository';
import type { WorkbenchLayoutItem } from '../src/data/types';

const repositories: TabvoRepository[] = [];
const initialLayout: WorkbenchLayoutItem[] = [
  { id: 'clock', x: 2, y: 0, width: 3, height: 1 },
  { id: 'search', x: 2, y: 1, width: 3, height: 1 },
  { id: 'notes', x: 5, y: 1, width: 2, height: 1 },
];
function createRepository(databaseName = `tabvo-layout-${crypto.randomUUID()}`) {
  const repository = new TabvoRepository({ databaseName, broadcast: false });
  repositories.push(repository);
  return repository;
}
async function storedState(
  databaseName: string,
): Promise<{ records: unknown[]; revision: unknown }> {
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open(databaseName);
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  try {
    const transaction = database.transaction(['records', 'meta'], 'readonly');
    const completed = new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
    });
    const [records, revision] = await Promise.all([
      new Promise<unknown[]>((resolve) => {
        const request = transaction.objectStore('records').getAll();
        request.onsuccess = () => resolve(request.result);
      }),
      new Promise<unknown>((resolve) => {
        const request = transaction.objectStore('meta').get('revision');
        request.onsuccess = () => resolve(request.result);
      }),
    ]);
    await completed;
    return { records, revision };
  } finally {
    database.close();
  }
}
afterEach(async () => {
  await Promise.all(repositories.splice(0).map((repository) => repository.close()));
});

describe('optional encrypted workbench layout settings', () => {
  it('leaves old/default settings without a layout field until the user changes it', async () => {
    const repository = createRepository();
    expect(Object.hasOwn((await repository.initialize()).settings, 'workbenchLayout')).toBe(false);
    await repository.updateSettings({ language: 'en', workbenchLayout: undefined });
    expect(Object.hasOwn((await repository.readSnapshot()).settings, 'workbenchLayout')).toBe(
      false,
    );
  });

  it('persists canonical cells and explicitly empty layouts across reopening', async () => {
    const name = `tabvo-layout-reopen-${crypto.randomUUID()}`;
    const repository = createRepository(name);
    const input = structuredClone(initialLayout);
    await repository.updateSettings({ workbenchLayout: input });
    input[0]!.x = 0;
    expect((await repository.readSnapshot()).settings.workbenchLayout).toEqual(initialLayout);
    await repository.close();
    const reopened = createRepository(name);
    expect((await reopened.readSnapshot()).settings.workbenchLayout).toEqual(initialLayout);
    await reopened.updateSettings({ workbenchLayout: [] });
    await reopened.close();
    expect((await createRepository(name).readSnapshot()).settings.workbenchLayout).toEqual([]);
  });

  it('accepts boundary-touching rectangles and strips unrelated item properties', async () => {
    const repository = createRepository();
    const layout = [
      { id: 'clock', x: 0, y: 0, width: 3, height: 1, unrelated: 'must not persist' },
      { id: 'search', x: 3, y: 0, width: 3, height: 1 },
      { id: 'notes', x: 5, y: 3, width: 2, height: 2 },
    ] as WorkbenchLayoutItem[];
    await repository.updateSettings({ workbenchLayout: layout });
    expect((await repository.readSnapshot()).settings.workbenchLayout).toEqual([
      { id: 'clock', x: 0, y: 0, width: 3, height: 1 },
      { id: 'search', x: 3, y: 0, width: 3, height: 1 },
      { id: 'notes', x: 5, y: 3, width: 2, height: 2 },
    ]);
  });

  const invalidLayouts: [string, unknown][] = [
    ['not an array', {}],
    ['null item', [null]],
    ['unknown component', [{ id: 'rss', x: 0, y: 0, width: 1, height: 1 }]],
    ['duplicate IDs', [initialLayout[0], { id: 'clock', x: 0, y: 2, width: 1, height: 1 }]],
    ['fractional x', [{ ...initialLayout[0], x: 0.5 }]],
    ['negative y', [{ ...initialLayout[0], y: -1 }]],
    ['NaN coordinate', [{ ...initialLayout[0], x: NaN }]],
    ['infinite height', [{ ...initialLayout[0], height: Infinity }]],
    ['string coordinate', [{ ...initialLayout[0], x: '2' }]],
    ['zero width', [{ ...initialLayout[0], width: 0 }]],
    ['negative height', [{ ...initialLayout[0], height: -1 }]],
    ['resized clock', [{ ...initialLayout[0], width: 1 }]],
    ['resized search', [{ ...initialLayout[1], height: 2 }]],
    ['unsupported note size', [{ ...initialLayout[2], width: 1, height: 2 }]],
    ['beyond right boundary', [{ ...initialLayout[0], x: 6, width: 2 }]],
    ['beyond bottom boundary', [{ ...initialLayout[0], y: 4, height: 2 }]],
    [
      'overlapping rectangles',
      [initialLayout[0], { id: 'notes', x: 3, y: 0, width: 2, height: 2 }],
    ],
  ];
  it.each(invalidLayouts)(
    'rejects %s atomically with other settings and ciphertext unchanged',
    async (_label, value) => {
      const name = `tabvo-layout-invalid-${crypto.randomUUID()}`;
      const repository = createRepository(name);
      await repository.updateSettings({ workbenchLayout: initialLayout });
      const beforeSnapshot = await repository.readSnapshot();
      const beforeStorage = await storedState(name);
      await expect(
        repository.updateSettings({
          language: 'en',
          searchEngine: 'bing',
          workbenchLayout: value as WorkbenchLayoutItem[],
        }),
      ).rejects.toMatchObject({ code: 'WORKBENCH_LAYOUT' });
      expect(await repository.readSnapshot()).toEqual(beforeSnapshot);
      expect(await storedState(name)).toEqual(beforeStorage);
    },
  );
});
