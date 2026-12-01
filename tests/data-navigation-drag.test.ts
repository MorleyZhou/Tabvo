import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DataError, TabvoRepository } from '../src/data/repository';
import type { NavigationItem, Snapshot } from '../src/data/types';

const repositories: TabvoRepository[] = [];
function createRepository(databaseName = `tabvo-navigation-drag-${crypto.randomUUID()}`) {
  const repository = new TabvoRepository({ databaseName, broadcast: false });
  repositories.push(repository);
  return repository;
}
async function setup(databaseName?: string) {
  const repository = createRepository(databaseName);
  const spaceId = (await repository.initialize()).settings.defaultSpaceId;
  const site = (title: string, folderId: string | null = null, order?: number) =>
    repository.createNavigation({
      type: 'site',
      title,
      url: `https://example.com/${encodeURIComponent(title)}`,
      spaceId,
      folderId,
      order,
    });
  const folder = (title = 'Folder', order?: number) =>
    repository.createNavigation({ type: 'folder', title, spaceId, order });
  return { repository, spaceId, site, folder };
}
function siblings(snapshot: Snapshot, spaceId: string, folderId: string | null) {
  return snapshot.navigation
    .filter((item) => item.spaceId === spaceId && item.folderId === folderId)
    .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}
function expectSiblings(
  snapshot: Snapshot,
  spaceId: string,
  folderId: string | null,
  expected: NavigationItem[],
) {
  const actual = siblings(snapshot, spaceId, folderId);
  expect(actual.map((item) => item.id)).toEqual(expected.map((item) => item.id));
  expect(actual.map((item) => item.order)).toEqual(expected.map((_, index) => index));
}
async function storedState(databaseName: string) {
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    const opening = indexedDB.open(databaseName);
    opening.onsuccess = () => resolve(opening.result);
    opening.onerror = () => reject(opening.error);
  });
  try {
    const transaction = database.transaction(['records', 'meta'], 'readonly');
    const completed = new Promise<void>((resolve, reject) => {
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
    await completed;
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

describe('atomic favorite drag operations', () => {
  it('reorders root siblings before a site or folder and appends without fractional orders', async () => {
    const { repository, spaceId, site, folder } = await setup();
    const first = await site('First', null, 10);
    const divider = await folder('Root folder', 20);
    const second = await site('Second', null, 30);
    const third = await site('Third', null, 40);
    await repository.moveNavigation(third.id, { folderId: null, beforeId: second.id });
    expectSiblings(await repository.readSnapshot(), spaceId, null, [first, divider, third, second]);
    await repository.moveNavigation(first.id, { folderId: null, beforeId: null });
    expectSiblings(await repository.readSnapshot(), spaceId, null, [divider, third, second, first]);
    await repository.moveNavigation(first.id, { folderId: null, beforeId: divider.id });
    const beforeSelfDrop = await repository.readSnapshot();
    expectSiblings(beforeSelfDrop, spaceId, null, [first, divider, third, second]);
    await repository.moveNavigation(first.id, { folderId: null, beforeId: first.id });
    expect((await repository.readSnapshot()).navigation).toEqual(beforeSelfDrop.navigation);
  });

  it('moves between folders, into a folder, and back to root while ordering both affected groups', async () => {
    const { repository, spaceId, site, folder } = await setup();
    const left = await folder('Left', 10);
    const right = await folder('Right', 20);
    const kept = await site('Kept', left.id, 30);
    const moved = await site('Moved', left.id, 40);
    const before = await site('Before', right.id, 50);
    const after = await site('After', right.id, 60);
    const root = await site('Root', null, 70);
    await repository.moveNavigation(moved.id, { folderId: right.id, beforeId: after.id });
    let snapshot = await repository.readSnapshot();
    expectSiblings(snapshot, spaceId, left.id, [kept]);
    expectSiblings(snapshot, spaceId, right.id, [before, moved, after]);
    await repository.moveNavigation(root.id, { folderId: right.id });
    snapshot = await repository.readSnapshot();
    expectSiblings(snapshot, spaceId, null, [left, right]);
    expectSiblings(snapshot, spaceId, right.id, [before, moved, after, root]);
    await repository.moveNavigation(moved.id, { folderId: null, beforeId: right.id });
    snapshot = await repository.readSnapshot();
    expectSiblings(snapshot, spaceId, null, [left, moved, right]);
    expectSiblings(snapshot, spaceId, left.id, [kept]);
    expectSiblings(snapshot, spaceId, right.id, [before, after, root]);
  });

  it('groups root sites at the target position and persists grouping plus later moves after reopening', async () => {
    const databaseName = `tabvo-navigation-reopen-${crypto.randomUUID()}`;
    const { repository, spaceId, site } = await setup(databaseName);
    const lead = await site('Lead');
    const source = await site('Source');
    const target = await site('Target');
    const tail = await site('Tail');
    const grouped = await repository.groupNavigation(source.id, target.id);
    expect(grouped).toMatchObject({ type: 'folder', title: '新建文件夹', spaceId, folderId: null });
    let snapshot = await repository.readSnapshot();
    expectSiblings(snapshot, spaceId, null, [lead, grouped, tail]);
    expectSiblings(snapshot, spaceId, grouped.id, [target, source]);
    await repository.moveNavigation(source.id, { folderId: null, beforeId: tail.id });
    snapshot = await repository.readSnapshot();
    expectSiblings(snapshot, spaceId, null, [lead, grouped, source, tail]);
    expectSiblings(snapshot, spaceId, grouped.id, [target]);
    await repository.close();
    expect(await createRepository(databaseName).readSnapshot()).toEqual(snapshot);
  });

  it('groups a site from another folder with a root target without losing its old siblings', async () => {
    const { repository, spaceId, site, folder } = await setup();
    const previous = await folder('Previous');
    const source = await site('Source', previous.id);
    const kept = await site('Kept', previous.id);
    const target = await site('Target');
    const grouped = await repository.groupNavigation(source.id, target.id, '  Research  ');
    const snapshot = await repository.readSnapshot();
    expect(grouped.title).toBe('Research');
    expectSiblings(snapshot, spaceId, null, [previous, grouped]);
    expectSiblings(snapshot, spaceId, previous.id, [kept]);
    expectSiblings(snapshot, spaceId, grouped.id, [target, source]);
  });

  it('joins an existing folder immediately after its target, including a source already in that folder', async () => {
    const { repository, spaceId, site, folder } = await setup();
    const existing = await folder('Existing');
    const before = await site('Before', existing.id);
    const target = await site('Target', existing.id);
    const after = await site('After', existing.id);
    const source = await site('Source');
    expect(await repository.groupNavigation(source.id, target.id, 'Ignored')).toMatchObject({
      id: existing.id,
      title: 'Existing',
      folderId: null,
    });
    let snapshot = await repository.readSnapshot();
    expectSiblings(snapshot, spaceId, null, [existing]);
    expectSiblings(snapshot, spaceId, existing.id, [before, target, source, after]);
    await repository.groupNavigation(before.id, target.id);
    snapshot = await repository.readSnapshot();
    expectSiblings(snapshot, spaceId, existing.id, [target, before, source, after]);
    expect(snapshot.navigation.filter((item) => item.type === 'folder')).toHaveLength(1);
  });

  it('chooses distinct default or trimmed custom folder names within the same Space', async () => {
    const { repository, site, folder } = await setup();
    await folder('新建文件夹');
    const first = await site('First');
    const second = await site('Second');
    const third = await site('Third');
    const fourth = await site('Fourth');
    expect((await repository.groupNavigation(first.id, second.id)).title).toBe('新建文件夹 2');
    expect((await repository.groupNavigation(third.id, fourth.id, ' 新建文件夹 ')).title).toBe(
      '新建文件夹 3',
    );
  });

  it('rejects missing, non-site, cross-Space, and wrong-sibling targets without changing ciphertext or revision', async () => {
    const databaseName = `tabvo-navigation-invalid-${crypto.randomUUID()}`;
    const { repository, site, folder } = await setup(databaseName);
    const source = await site('Source');
    const target = await site('Target');
    const left = await folder('Left');
    const right = await folder('Right');
    const leftChild = await site('Left child', left.id);
    const otherSpace = await repository.createSpace({ name: 'Other' });
    const foreignFolder = await repository.createNavigation({
      type: 'folder',
      title: 'Foreign',
      spaceId: otherSpace.id,
    });
    const foreignSite = await repository.createNavigation({
      type: 'site',
      title: 'Foreign site',
      url: 'https://other.example/',
      spaceId: otherSpace.id,
    });
    const before = await repository.readSnapshot();
    const stored = await storedState(databaseName);
    const invalid: [string, () => Promise<unknown>][] = [
      ['missing source', () => repository.moveNavigation('missing', { folderId: null })],
      ['folder source', () => repository.moveNavigation(left.id, { folderId: null })],
      ['missing folder', () => repository.moveNavigation(source.id, { folderId: 'missing' })],
      ['site as folder', () => repository.moveNavigation(source.id, { folderId: target.id })],
      [
        'foreign folder',
        () => repository.moveNavigation(source.id, { folderId: foreignFolder.id }),
      ],
      ['empty folder ID', () => repository.moveNavigation(source.id, { folderId: '' })],
      [
        'missing anchor',
        () => repository.moveNavigation(source.id, { folderId: null, beforeId: 'missing' }),
      ],
      [
        'wrong sibling',
        () => repository.moveNavigation(source.id, { folderId: right.id, beforeId: leftChild.id }),
      ],
      [
        'foreign anchor',
        () => repository.moveNavigation(source.id, { folderId: null, beforeId: foreignSite.id }),
      ],
      ['group missing source', () => repository.groupNavigation('missing', target.id)],
      ['group missing target', () => repository.groupNavigation(source.id, 'missing')],
      ['group self', () => repository.groupNavigation(source.id, source.id)],
      ['group folder source', () => repository.groupNavigation(left.id, target.id)],
      ['group folder target', () => repository.groupNavigation(source.id, right.id)],
      ['group foreign site', () => repository.groupNavigation(source.id, foreignSite.id)],
    ];
    for (const [label, operation] of invalid) {
      await expect(operation(), label).rejects.toBeInstanceOf(DataError);
      expect(await repository.readSnapshot(), label).toEqual(before);
      expect(await storedState(databaseName), label).toEqual(stored);
    }
  });

  it('rejects a stale root drop after another page moves the source to a different Space', async () => {
    const databaseName = `tabvo-navigation-stale-space-${crypto.randomUUID()}`;
    const { repository, spaceId, site } = await setup(databaseName);
    const source = await site('Source', null, 0);
    const otherSpace = await repository.createSpace({ name: 'Other' });
    const otherPage = createRepository(databaseName);
    await otherPage.updateNavigation(source.id, { spaceId: otherSpace.id });
    await otherPage.createNavigation({
      type: 'site',
      title: 'Keep after source',
      url: 'https://other.example/keep',
      spaceId: otherSpace.id,
    });
    const before = await otherPage.readSnapshot();
    const stored = await storedState(databaseName);
    await expect(
      repository.moveNavigation(source.id, {
        folderId: null,
        beforeId: null,
        expectedSpaceId: spaceId,
      }),
    ).rejects.toMatchObject({ code: 'NAVIGATION_SPACE' });
    expect(await repository.readSnapshot()).toEqual(before);
    expect(await storedState(databaseName)).toEqual(stored);
  });

  it('rejects stale grouping even when another page moved both sites into the same different Space', async () => {
    const databaseName = `tabvo-navigation-stale-group-${crypto.randomUUID()}`;
    const { repository, spaceId, site } = await setup(databaseName);
    const source = await site('Source');
    const target = await site('Target');
    const otherSpace = await repository.createSpace({ name: 'Other' });
    const otherPage = createRepository(databaseName);
    await otherPage.updateNavigation(source.id, { spaceId: otherSpace.id });
    await otherPage.updateNavigation(target.id, { spaceId: otherSpace.id });
    const before = await otherPage.readSnapshot();
    const stored = await storedState(databaseName);
    await expect(
      repository.groupNavigation(source.id, target.id, 'Stale folder', spaceId),
    ).rejects.toMatchObject({ code: 'NAVIGATION_SPACE' });
    expect(await repository.readSnapshot()).toEqual(before);
    expect(await storedState(databaseName)).toEqual(stored);
  });

  it.each(['move', 'group'] as const)(
    'does not commit any %s records when encryption fails',
    async (operation) => {
      const databaseName = `tabvo-navigation-crypto-${crypto.randomUUID()}`;
      const { repository, site, folder } = await setup(databaseName);
      const source = await site('Source');
      const target = await site('Target');
      const destination = await folder('Destination');
      const before = await repository.readSnapshot();
      const stored = await storedState(databaseName);
      vi.spyOn(crypto.subtle, 'encrypt').mockRejectedValueOnce(
        new Error('drag encryption failure'),
      );
      await expect(
        operation === 'move'
          ? repository.moveNavigation(source.id, { folderId: destination.id })
          : repository.groupNavigation(source.id, target.id),
      ).rejects.toThrow('drag encryption failure');
      expect(await repository.readSnapshot()).toEqual(before);
      expect(await storedState(databaseName)).toEqual(stored);
    },
  );

  it('rolls back queued group writes when a later IndexedDB put fails', async () => {
    const databaseName = `tabvo-navigation-rollback-${crypto.randomUUID()}`;
    const { repository, site } = await setup(databaseName);
    const source = await site('Source');
    const target = await site('Target');
    const before = await repository.readSnapshot();
    const stored = await storedState(databaseName);
    const originalPut = IDBObjectStore.prototype.put;
    let calls = 0;
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (
      this: IDBObjectStore,
      ...args: Parameters<IDBObjectStore['put']>
    ) {
      if (++calls === 2) throw new DOMException('drag quota failure', 'QuotaExceededError');
      return originalPut.apply(this, args);
    });
    await expect(repository.groupNavigation(source.id, target.id)).rejects.toThrow(
      'drag quota failure',
    );
    expect(calls).toBeGreaterThanOrEqual(2);
    expect(await repository.readSnapshot()).toEqual(before);
    expect(await storedState(databaseName)).toEqual(stored);
  });

  it('retries grouping against a concurrently moved target and preserves unrelated writes', async () => {
    const databaseName = `tabvo-navigation-concurrent-${crypto.randomUUID()}`;
    const { repository, spaceId, site, folder } = await setup(databaseName);
    const source = await site('Source');
    const target = await site('Target');
    const unrelated = await site('Unrelated');
    const existing = await folder('Existing');
    const child = await site('Existing child', existing.id);
    const initialIds = (await repository.readSnapshot()).navigation.map((item) => item.id).sort();
    const otherPage = createRepository(databaseName);
    await otherPage.initialize();
    const entered = deferred(),
      released = deferred();
    const originalEncrypt = crypto.subtle.encrypt.bind(crypto.subtle);
    let held = false;
    vi.spyOn(crypto.subtle, 'encrypt').mockImplementation((algorithm, key, data) => {
      const record = JSON.parse(new TextDecoder().decode(data));
      if (!held && record.namespace === 'navigation' && record.id === source.id) {
        held = true;
        entered.resolve();
        return released.promise.then(() => originalEncrypt(algorithm, key, data));
      }
      return originalEncrypt(algorithm, key, data);
    });
    const grouping = repository.groupNavigation(source.id, target.id);
    await entered.promise;
    try {
      await otherPage.moveNavigation(target.id, { folderId: existing.id });
      await otherPage.updateNavigation(unrelated.id, { title: 'Changed by another page' });
      await otherPage.createNote({ title: 'Concurrent note', body: 'Must survive the drag' });
    } finally {
      released.resolve();
    }
    expect((await grouping).id).toBe(existing.id);
    const snapshot = await repository.readSnapshot();
    expect(snapshot.navigation.map((item) => item.id).sort()).toEqual(initialIds);
    expect(snapshot.navigation.filter((item) => item.type === 'folder')).toHaveLength(1);
    expectSiblings(snapshot, spaceId, null, [unrelated, existing]);
    expectSiblings(snapshot, spaceId, existing.id, [child, target, source]);
    expect(snapshot.navigation.find((item) => item.id === unrelated.id)?.title).toBe(
      'Changed by another page',
    );
    expect(snapshot.notes).toMatchObject([
      { title: 'Concurrent note', body: 'Must survive the drag' },
    ]);
  });

  it('rechecks the source Space on a CAS retry after another page moves it during encryption', async () => {
    const databaseName = `tabvo-navigation-space-retry-${crypto.randomUUID()}`;
    const { repository, spaceId, site } = await setup(databaseName);
    const source = await site('Source', null, 10);
    await site('Target', null, 20);
    await site('Tail', null, 30);
    const otherSpace = await repository.createSpace({ name: 'Other' });
    const otherPage = createRepository(databaseName);
    await otherPage.initialize();
    const entered = deferred(),
      released = deferred();
    const originalEncrypt = crypto.subtle.encrypt.bind(crypto.subtle);
    let held = false;
    vi.spyOn(crypto.subtle, 'encrypt').mockImplementation((algorithm, key, data) => {
      const record = JSON.parse(new TextDecoder().decode(data));
      if (!held && record.namespace === 'navigation' && record.id === source.id) {
        held = true;
        entered.resolve();
        return released.promise.then(() => originalEncrypt(algorithm, key, data));
      }
      return originalEncrypt(algorithm, key, data);
    });
    const moving = repository.moveNavigation(source.id, {
      folderId: null,
      expectedSpaceId: spaceId,
    });
    await entered.promise;
    let before!: Snapshot;
    let stored!: Awaited<ReturnType<typeof storedState>>;
    try {
      await otherPage.updateNavigation(source.id, { spaceId: otherSpace.id, order: 0 });
      await otherPage.createNote({ title: 'Concurrent note', body: 'Keep this write' });
      before = await otherPage.readSnapshot();
      stored = await storedState(databaseName);
    } finally {
      released.resolve();
    }
    await expect(moving).rejects.toMatchObject({ code: 'NAVIGATION_SPACE' });
    expect(await repository.readSnapshot()).toEqual(before);
    expect(await storedState(databaseName)).toEqual(stored);
  });
});
