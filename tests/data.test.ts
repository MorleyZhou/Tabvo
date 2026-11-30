import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  additionalData,
  decryptRecord,
  encryptRecord,
  generateDeviceKey,
} from '../src/data/crypto';
import { LIMITS, TabvoRepository } from '../src/data/repository';
import type { EncryptedRecord } from '../src/data/crypto';

const repositories: TabvoRepository[] = [];
function makeRepository(databaseName = `tabvo-test-${crypto.randomUUID()}`): TabvoRepository {
  const repository = new TabvoRepository({ databaseName, broadcast: false });
  repositories.push(repository);
  return repository;
}
function openDatabase(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
function readStore<T>(database: IDBDatabase, store: string): Promise<T[]> {
  return new Promise((resolve, reject) => {
    const req = database.transaction(store).objectStore(store).getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(repositories.splice(0).map((repository) => repository.close()));
});

describe('device encryption', () => {
  it('uses a non-extractable AES-256 key, distinct IVs, and authenticates space and id', async () => {
    const key = await generateDeviceKey();
    expect(key.extractable).toBe(false);
    expect((key.algorithm as AesKeyAlgorithm).length).toBe(256);
    await expect(crypto.subtle.exportKey('raw', key)).rejects.toThrow();
    const record = await encryptRecord(key, 'tabvo-vault', 'notes', 'note-1', 'global', {
      body: '秘密正文',
    });
    const second = await encryptRecord(key, 'tabvo-vault', 'notes', 'note-1', 'global', {
      body: '秘密正文',
    });
    expect(record.iv).toHaveLength(12);
    expect(record.iv).not.toEqual(second.iv);
    expect(new TextDecoder().decode(additionalData('tabvo-vault', 'global', 'note-1'))).toBe(
      'tabvo-vault:1:global:note-1',
    );
    expect(await decryptRecord(key, 'tabvo-vault', record)).toEqual({ body: '秘密正文' });
    await expect(
      decryptRecord(key, 'tabvo-vault', { ...record, space: 'other-space' }),
    ).rejects.toThrow();
    await expect(
      decryptRecord(key, 'tabvo-vault', { ...record, namespace: 'navigation' }),
    ).rejects.toThrow();
    const damaged = record.ciphertext.slice(0);
    const damagedBytes = new Uint8Array(damaged);
    damagedBytes[0] = damagedBytes[0]! ^ 1;
    await expect(
      decryptRecord(key, 'tabvo-vault', { ...record, ciphertext: damaged }),
    ).rejects.toThrow();
  });

  it('stores only encrypted business records and can reopen on the same device', async () => {
    const name = `tabvo-test-${crypto.randomUUID()}`;
    const repository = makeRepository(name);
    await repository.initialize();
    const note = await repository.createNote({
      title: 'private-title-unique',
      body: 'private-body-unique',
    });
    const database = await openDatabase(name);
    const records = await readStore<EncryptedRecord>(database, 'records');
    expect(records.length).toBeGreaterThan(0);
    for (const record of records) {
      expect(Object.keys(record).sort()).toEqual([
        'ciphertext',
        'id',
        'iv',
        'key',
        'namespace',
        'space',
      ]);
      expect(new TextDecoder().decode(record.ciphertext)).not.toContain('private-body-unique');
    }
    const keys = await readStore<CryptoKey>(database, 'keys');
    expect(keys).toHaveLength(1);
    expect(keys[0]!.extractable).toBe(false);
    database.close();
    await repository.close();
    const reopened = makeRepository(name);
    expect((await reopened.readSnapshot()).notes.find((item) => item.id === note.id)?.body).toBe(
      'private-body-unique',
    );
  });

  it('aborts already queued puts when a later IndexedDB put fails synchronously', async () => {
    const repository = makeRepository();
    await repository.initialize();
    await repository.createNote({ body: 'must survive an IDB failure' });
    const before = await repository.readSnapshot();
    const originalPut = IDBObjectStore.prototype.put;
    let calls = 0;
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (
      this: IDBObjectStore,
      ...args: Parameters<IDBObjectStore['put']>
    ) {
      if (++calls === 2) throw new DOMException('simulated quota failure', 'QuotaExceededError');
      return originalPut.apply(this, args);
    });
    await expect(repository.updateNote(before.notes[0]!.id, { body: 'will fail' })).rejects.toThrow(
      'simulated quota failure',
    );
    expect(await repository.readSnapshot()).toEqual(before);
  });

  it('aborts queued deletes when writing related settings fails', async () => {
    const repository = makeRepository();
    const space = await repository.createSpace({ name: 'Keep on failure' });
    await repository.createNavigation({
      type: 'site',
      title: 'Keep',
      url: 'https://example.com/',
      spaceId: space.id,
    });
    const before = await repository.readSnapshot();
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(() => {
      throw new DOMException('simulated settings failure', 'QuotaExceededError');
    });
    await expect(repository.deleteSpace(space.id, { action: 'delete' })).rejects.toThrow(
      'simulated settings failure',
    );
    expect(await repository.readSnapshot()).toEqual(before);
  });

  it('encrypts and writes only changed records while preserving all unrelated ciphertext', async () => {
    const name = `tabvo-diff-${crypto.randomUUID()}`;
    const repository = makeRepository(name);
    const edited = await repository.createNote({ title: 'Edit this', body: 'before' });
    await repository.createNote({ title: 'Leave this', body: 'unchanged' });
    const database = await openDatabase(name);
    const before = await readStore<EncryptedRecord>(database, 'records');
    const encryption = vi.spyOn(crypto.subtle, 'encrypt');
    await repository.updateNote(edited.id, { body: 'after' });
    expect(encryption).toHaveBeenCalledTimes(2); // Updated note plus its new history; no other re-encryption.
    const after = await readStore<EncryptedRecord>(database, 'records');
    expect(after).toHaveLength(before.length + 1);
    for (const record of before) {
      const written = after.find((value) => value.key === record.key);
      if (record.key === `notes:${edited.id}`) expect(written?.iv).not.toEqual(record.iv);
      else expect(written).toEqual(record);
    }
    encryption.mockClear();
    await repository.updateNote(edited.id, { body: 'after' });
    expect(encryption).not.toHaveBeenCalled();
    await repository.deleteNote(edited.id);
    const deleted = await readStore<EncryptedRecord>(database, 'records');
    expect(
      deleted.some(
        (record) => record.key === `notes:${edited.id}` || record.namespace === 'note_history',
      ),
    ).toBe(false);
    expect((await repository.readSnapshot()).notes).toHaveLength(1);
    database.close();
  });

  it('preserves ciphertext instead of silently generating a replacement for a missing device key', async () => {
    const name = `tabvo-missing-key-${crypto.randomUUID()}`;
    const repository = makeRepository(name);
    await repository.createNote({ body: 'unrecoverable without the original key' });
    const database = await openDatabase(name);
    const before = await readStore<EncryptedRecord>(database, 'records');
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction('keys', 'readwrite');
      transaction.objectStore('keys').clear();
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    });
    await repository.close();
    await expect(makeRepository(name).readSnapshot()).rejects.toMatchObject({
      code: 'KEY_MISSING',
    });
    expect(await readStore<EncryptedRecord>(database, 'records')).toEqual(before);
    expect(await readStore<CryptoKey>(database, 'keys')).toHaveLength(0);
    database.close();
  });

  it('does not partially commit when encryption fails', async () => {
    const repository = makeRepository();
    await repository.initialize();
    await repository.createNote({ title: 'old', body: 'preserved' });
    const before = await repository.readSnapshot();
    vi.spyOn(crypto.subtle, 'encrypt').mockRejectedValueOnce(new Error('simulated crypto failure'));
    await expect(repository.createNote({ title: 'must not appear' })).rejects.toThrow(
      'simulated crypto failure',
    );
    expect(await repository.readSnapshot()).toEqual(before);
  });
});

describe('spaces and favorites', () => {
  it('keeps notes global, migrates favorites by default, and refuses deleting the final space', async () => {
    const repository = makeRepository();
    const initial = await repository.initialize();
    const defaultId = initial.settings.defaultSpaceId;
    expect(initial.spaces[0]).toMatchObject({ icon: '●', color: '#D9C7A8' });
    const note = await repository.createNote({ title: 'global' });
    const space = await repository.createSpace();
    expect(space).toMatchObject({ icon: '●', color: '#D9C7A8' });
    const folder = await repository.createNavigation({
      type: 'folder',
      title: 'Design',
      spaceId: space.id,
    });
    const site = await repository.createNavigation({
      type: 'site',
      title: 'Example',
      url: 'https://example.com',
      spaceId: space.id,
      folderId: folder.id,
    });
    expect((await repository.readSnapshot()).settings.currentSpaceId).toBe(space.id);
    await repository.deleteSpace(space.id);
    const state = await repository.readSnapshot();
    expect(state.settings.currentSpaceId).toBe(defaultId);
    expect(state.navigation.find((item) => item.id === site.id)).toMatchObject({
      spaceId: defaultId,
      folderId: folder.id,
    });
    expect(state.notes).toContainEqual(note);
    await expect(repository.deleteSpace(defaultId)).rejects.toMatchObject({ code: 'LAST_SPACE' });
    const newSpace = await repository.createSpace();
    const next = await repository.createSpace();
    expect(newSpace.name).toBe('Space 1');
    expect(next.name).toBe('Space 2');
    await expect(repository.updateSpace(next.id, { name: newSpace.name })).rejects.toMatchObject({
      code: 'DUPLICATE_SPACE',
    });
  });

  it('enforces non-nested same-space folders and preserves sites when a folder is deleted', async () => {
    const repository = makeRepository();
    const { settings } = await repository.initialize();
    const spaceId = settings.defaultSpaceId;
    const folder = await repository.createNavigation({ type: 'folder', title: 'One', spaceId });
    const other = await repository.createSpace();
    await expect(
      repository.createNavigation({
        type: 'site',
        title: 'Wrong',
        url: 'https://example.com',
        folderId: folder.id,
        spaceId: other.id,
      }),
    ).rejects.toMatchObject({ code: 'FOLDER' });
    await expect(
      repository.createNavigation({
        type: 'folder',
        title: 'Nested',
        folderId: folder.id,
        spaceId,
      }),
    ).rejects.toMatchObject({ code: 'FOLDER' });
    await expect(
      repository.createNavigation({
        type: 'folder',
        title: 'URL folder',
        url: 'https://example.com',
        spaceId,
      }),
    ).rejects.toMatchObject({ code: 'FOLDER' });
    await expect(
      repository.createNavigation({
        type: 'site',
        title: 'Script',
        url: 'javascript:alert(1)',
        spaceId,
      }),
    ).rejects.toMatchObject({ code: 'URL' });
    await expect(
      repository.createNavigation({
        type: 'site',
        title: 'Credentials',
        url: 'https://user:secret@example.com',
        spaceId,
      }),
    ).rejects.toMatchObject({ code: 'URL' });
    const site = await repository.createNavigation({
      type: 'site',
      title: 'Safe',
      url: 'https://example.com',
      folderId: folder.id,
      spaceId,
    });
    await repository.deleteNavigation(folder.id);
    expect(
      (await repository.readSnapshot()).navigation.find((item) => item.id === site.id),
    ).toMatchObject({ folderId: null });
  });

  it('atomically merges concurrent writes from independent extension pages, including first-run key creation', async () => {
    const databaseName = `tabvo-concurrent-${crypto.randomUUID()}`;
    const first = makeRepository(databaseName);
    const second = makeRepository(databaseName);
    await Promise.all([first.initialize(), second.initialize()]);
    expect((await first.readSnapshot()).spaces).toHaveLength(1);
    await Promise.all([
      first.createNote({ title: 'first page' }),
      second.createNote({ title: 'second page' }),
      first.createSpace({ name: 'Work' }),
      second.createSpace({ name: 'Life' }),
    ]);
    const state = await second.readSnapshot();
    expect(state.notes.map((item) => item.title).sort()).toEqual(['first page', 'second page']);
    expect(state.spaces.map((item) => item.name)).toEqual(expect.arrayContaining(['Work', 'Life']));
    expect(state.spaces).toHaveLength(3);
  });
});

describe('bounded note history', () => {
  it('retains the last 20 versions and saves current text before restoring', async () => {
    const repository = makeRepository();
    const note = await repository.createNote({ title: 'A', body: 'version 0' });
    for (let index = 1; index <= 23; index += 1)
      await repository.updateNote(note.id, { body: `version ${index}` });
    const before = await repository.readSnapshot();
    const versions = before.noteHistory.filter((item) => item.noteId === note.id);
    expect(versions).toHaveLength(20);
    expect(versions[0]!.body).toBe('version 22');
    expect(versions.at(-1)?.body).toBe('version 3');
    await repository.restoreNoteHistory(note.id, versions.at(-1)!.id);
    const after = await repository.readSnapshot();
    expect(after.notes[0]!.body).toBe('version 3');
    expect(after.noteHistory[0]!.body).toBe('version 23');
    expect(after.noteHistory).toHaveLength(20);
  });

  it('rejects oversized UTF-8 versions without changing the note or history', async () => {
    const repository = makeRepository();
    const note = await repository.createNote({ body: 'keep me' });
    const before = await repository.readSnapshot();
    await expect(
      repository.updateNote(note.id, { body: '界'.repeat(LIMITS.noteVersionBytes / 3) }),
    ).rejects.toMatchObject({ code: 'NOTE_VERSION_LIMIT' });
    expect(await repository.readSnapshot()).toEqual(before);
  });

  it('enforces the aggregate 16 MiB note budget before committing', async () => {
    const repository = makeRepository();
    for (let index = 0; index < 23; index += 1)
      await repository.createNote({ title: `Note ${index}`, body: 'a'.repeat(700 * 1024) });
    await expect(repository.createNote({ body: 'a'.repeat(700 * 1024) })).rejects.toMatchObject({
      code: 'NOTES_LIMIT',
    });
    expect((await repository.readSnapshot()).notes).toHaveLength(23);
  });

  it('enforces per-note history bytes without dropping older versions to make room', async () => {
    const repository = makeRepository();
    const note = await repository.createNote({ body: 'a'.repeat(700 * 1024) });
    for (let index = 1; index <= 4; index += 1)
      await repository.updateNote(note.id, { title: `revision ${index}` });
    const before = await repository.readSnapshot();
    await expect(
      repository.updateNote(note.id, { title: 'will exceed four MiB' }),
    ).rejects.toMatchObject({ code: 'NOTE_LIMIT' });
    expect(await repository.readSnapshot()).toEqual(before);
  });
});

describe('local-only sessions', () => {
  it('preserves user group IDs and pinned order while stripping browser IDs', async () => {
    const repository = makeRepository();
    const session = await repository.saveSession({
      title: 'Research',
      groups: [{ id: 'tabvo-group-test', title: 'Read' }],
      tabs: [
        {
          url: 'https://example.com/one',
          title: 'One',
          pinned: true,
          order: 0,
          group: 'tabvo-group-test',
          tabId: 47,
          groupId: 88,
        },
        { url: 'https://example.com/two', title: 'Two', pinned: false, order: 1 },
      ] as never,
    });
    expect(session.tabs[0]).toEqual({
      url: 'https://example.com/one',
      title: 'One',
      pinned: true,
      order: 0,
      group: 'tabvo-group-test',
    });
    expect(JSON.stringify((await repository.readSnapshot()).sessions)).not.toContain('tabId');
    expect(JSON.stringify((await repository.readSnapshot()).sessions)).not.toContain('groupId');
  });

  it('rejects more than 500 tabs and leaves existing sessions untouched', async () => {
    const repository = makeRepository();
    await repository.saveSession({
      title: 'Existing',
      tabs: [{ url: 'https://example.com', title: 'one', pinned: false, order: 0 }],
    });
    const before = await repository.readSnapshot();
    await expect(
      repository.saveSession({
        title: 'Too many',
        tabs: Array.from({ length: 501 }, (_, order) => ({
          url: 'https://example.com',
          title: 'one',
          pinned: false,
          order,
        })),
      }),
    ).rejects.toMatchObject({ code: 'SESSION_TAB_LIMIT' });
    expect(await repository.readSnapshot()).toEqual(before);
  });

  it('enforces the 50-session quota without replacing an older session', async () => {
    const repository = makeRepository();
    const tabs = [{ url: 'https://example.com/', title: 'one', pinned: false, order: 0 }];
    for (let index = 0; index < 50; index += 1)
      await repository.saveSession({ title: `Session ${index}`, tabs });
    await expect(repository.saveSession({ title: '51st', tabs })).rejects.toMatchObject({
      code: 'SESSION_COUNT_LIMIT',
    });
    expect((await repository.readSnapshot()).sessions).toHaveLength(50);
  });

  it('rejects session payloads beyond four MiB before saving any part', async () => {
    const repository = makeRepository();
    const tabs = Array.from({ length: 500 }, (_, order) => ({
      url: `https://example.com/${'a'.repeat(9000)}`,
      title: 'long URL',
      pinned: false,
      order,
    }));
    await expect(repository.saveSession({ title: 'Large', tabs })).rejects.toMatchObject({
      code: 'SESSION_SIZE_LIMIT',
    });
    expect((await repository.readSnapshot()).sessions).toHaveLength(0);
  });

  it('rejects total tab quota and never silently removes old sessions', async () => {
    const repository = makeRepository();
    const tabs = Array.from({ length: 500 }, (_, order) => ({
      url: `https://example.com/${order}`,
      title: 'one',
      pinned: false,
      order,
    }));
    for (let index = 0; index < 4; index += 1)
      await repository.saveSession({ title: `Session ${index}`, tabs });
    await expect(
      repository.saveSession({ title: 'Overflow', tabs: tabs.slice(0, 1) }),
    ).rejects.toMatchObject({ code: 'SESSION_TOTAL_TAB_LIMIT' });
    expect((await repository.readSnapshot()).sessions).toHaveLength(4);
  });
});
