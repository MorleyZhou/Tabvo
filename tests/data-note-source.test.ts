import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TabvoRepository } from '../src/data/repository';
import { ComponentRegistry } from '../src/widget-system/registry';
import notesModule from '../src/widgets/notes';
import { parseNotesConfig } from '../src/widgets/notes/config';

const sourceId = 'default-notes';
const repositories: TabvoRepository[] = [];

function createRepository(databaseName = `tabvo-note-source-${crypto.randomUUID()}`) {
  const registry = new ComponentRegistry();
  registry.register(notesModule);
  const repository = new TabvoRepository({
    databaseName,
    broadcast: false,
    defaultWorkbench: registry.getDefaultWorkbench,
    validateWorkbench: registry.validateWorkbench,
  });
  repositories.push(repository);
  return repository;
}

function appendSelected(current: unknown, noteId: string) {
  const config = parseNotesConfig(current);
  return parseNotesConfig({ noteIds: config.noteIds.length ? [...config.noteIds, noteId] : [] });
}

async function selectedSource(databaseName?: string) {
  const repository = createRepository(databaseName);
  const existing = await repository.createNote({ title: 'Existing', body: 'Keep this note.' });
  await repository.updateWidgetConfig(sourceId, { noteIds: [existing.id] }, 0);
  return { repository, existing };
}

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

describe('atomic note creation from a widget source', () => {
  it('commits one note and its canonical source selection together, retaining both after reopen', async () => {
    const name = `tabvo-linked-note-${crypto.randomUUID()}`;
    const { repository, existing } = await selectedSource(name);
    const before = await repository.readSnapshot();
    const changed = vi.fn();
    repository.subscribe(changed);
    const note = await repository.createNote(
      { title: 'New draft', body: 'Written only on explicit Save.' },
      {
        instanceId: sourceId,
        updateConfig: (_current, noteId) => ({ noteIds: [existing.id, existing.id, noteId] }),
      },
    );
    const after = await repository.readSnapshot();
    expect(after.notes).toHaveLength(2);
    expect(after.notes).toContainEqual(note);
    expect(after.settings.workbench).toEqual({
      gridVersion: 2,
      revision: before.settings.workbench!.revision + 1,
      layout: before.settings.workbench!.layout,
      instances: [
        {
          ...before.settings.workbench!.instances[0],
          revision: 2,
          config: { noteIds: [existing.id, note.id] },
        },
      ],
    });
    expect(changed).toHaveBeenCalledOnce();
    await repository.close();
    expect(await createRepository(name).readSnapshot()).toEqual(after);
  });

  it('keeps the all-notes scope empty instead of turning it into a one-note selection', async () => {
    const repository = createRepository();
    const before = await repository.readSnapshot();
    const note = await repository.createNote(
      { body: 'Visible in the all-notes source.' },
      { instanceId: sourceId, updateConfig: appendSelected },
    );
    const snapshot = await repository.readSnapshot();
    expect(snapshot.notes).toEqual([note]);
    expect(snapshot.settings.workbench!.instances[0]!.config).toEqual({ noteIds: [] });
    expect(snapshot.settings.workbench).toEqual(before.settings.workbench);
  });

  it.each(['missing', 'invalid output', 'throwing updater'] as const)(
    'rejects %s sources without creating an orphan note or changing ciphertext',
    async (failure) => {
      const name = `tabvo-rejected-note-${crypto.randomUUID()}`;
      const { repository } = await selectedSource(name);
      const before = await repository.readSnapshot();
      const stored = await storedState(name);
      await expect(
        repository.createNote(
          { title: 'Must not exist' },
          {
            instanceId: failure === 'missing' ? 'removed-source' : sourceId,
            updateConfig:
              failure === 'invalid output'
                ? () => ({ noteIds: 'not an array' })
                : failure === 'throwing updater'
                  ? () => {
                      throw new Error('Source update failed');
                    }
                  : appendSelected,
          },
        ),
      ).rejects.toThrow();
      expect(await repository.readSnapshot()).toEqual(before);
      expect(await storedState(name)).toEqual(stored);
    },
  );

  it('rolls back both records when source settings encryption fails, so retry creates exactly one note', async () => {
    const name = `tabvo-note-encryption-${crypto.randomUUID()}`;
    const { repository, existing } = await selectedSource(name);
    const before = await repository.readSnapshot();
    const stored = await storedState(name);
    const encrypt = crypto.subtle.encrypt.bind(crypto.subtle);
    const encryption = vi
      .spyOn(crypto.subtle, 'encrypt')
      .mockImplementation((algorithm, key, data) => {
        const record = JSON.parse(new TextDecoder().decode(data));
        return record.namespace === 'settings'
          ? Promise.reject(new Error('Settings encryption failed'))
          : encrypt(algorithm, key, data);
      });
    await expect(
      repository.createNote(
        { title: 'Retry me' },
        {
          instanceId: sourceId,
          updateConfig: appendSelected,
        },
      ),
    ).rejects.toThrow('Settings encryption failed');
    expect(await repository.readSnapshot()).toEqual(before);
    expect(await storedState(name)).toEqual(stored);
    encryption.mockRestore();
    const note = await repository.createNote(
      { title: 'Retry me' },
      {
        instanceId: sourceId,
        updateConfig: appendSelected,
      },
    );
    const after = await repository.readSnapshot();
    expect(after.notes).toHaveLength(2);
    expect(after.notes.filter((value) => value.title === 'Retry me')).toEqual([note]);
    expect(after.settings.workbench!.instances[0]!.config).toEqual({
      noteIds: [existing.id, note.id],
    });
  });

  it.each(['selected', 'all'] as const)(
    'replays against the newest %s scope after a CAS conflict and preserves unrelated writes',
    async (scope) => {
      const name = `tabvo-note-race-${crypto.randomUUID()}`;
      const { repository } = await selectedSource(name);
      const newer = await repository.createNote({ title: 'Newer selection' });
      const otherPage = createRepository(name);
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
      const updateConfig = vi.fn(appendSelected);
      const creating = repository.createNote(
        { title: 'Concurrent draft' },
        {
          instanceId: sourceId,
          updateConfig,
        },
      );
      await entered.promise;
      try {
        await otherPage.updateWidgetConfig(
          sourceId,
          { noteIds: scope === 'all' ? [] : [newer.id] },
          1,
        );
        await otherPage.updateSettings({ language: 'en' });
      } finally {
        released.resolve();
      }
      const note = await creating;
      const after = await repository.readSnapshot();
      expect(after.notes).toHaveLength(3);
      expect(after.notes.filter((value) => value.title === 'Concurrent draft')).toEqual([note]);
      expect(after.settings.language).toBe('en');
      expect(after.settings.workbench!.revision).toBe(scope === 'all' ? 2 : 3);
      expect(after.settings.workbench!.instances[0]).toMatchObject({
        revision: scope === 'all' ? 2 : 3,
        config: { noteIds: scope === 'all' ? [] : [newer.id, note.id] },
      });
      expect(updateConfig).toHaveBeenLastCalledWith(
        { noteIds: scope === 'all' ? [] : [newer.id] },
        note.id,
      );
      expect(updateConfig).toHaveBeenCalledTimes(2);
    },
  );
});
