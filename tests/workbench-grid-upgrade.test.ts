import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { TabvoRepository } from '../src/data/repository';
import { decryptRecord, encryptRecord, type EncryptedRecord } from '../src/data/crypto';
import { ComponentRegistry } from '../src/widget-system/registry';
import clock from '../src/widgets/clock';
import notes from '../src/widgets/notes';
import search from '../src/widgets/search';
import calculator from '../src/widgets/calculator';
import textTools from '../src/widgets/text-tools';
import type { Settings } from '../src/data/types';
import type { WorkbenchState } from '../src/widget-system/contract';

const repositories: TabvoRepository[] = [];
const request = <T>(value: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    value.onsuccess = () => resolve(value.result);
    value.onerror = () => reject(value.error);
  });
const complete = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
    tx.onerror = () => reject(tx.error);
  });
function catalog() {
  const registry = new ComponentRegistry();
  [clock, notes, search, calculator, textTools].forEach((module) => registry.register(module));
  return registry;
}
function open(name: string, registry = catalog()) {
  const repository = new TabvoRepository({
    databaseName: name,
    broadcast: false,
    defaultWorkbench: registry.getDefaultWorkbench,
    validateWorkbench: registry.validateWorkbench,
    reconcileWorkbenchSizes: registry.reconcileWorkbenchSizes,
  });
  repositories.push(repository);
  return repository;
}
async function stored(name: string, replacement?: WorkbenchState) {
  const db = await request(indexedDB.open(name));
  try {
    const tx = db.transaction(['records', 'keys', 'meta'], 'readonly');
    const done = complete(tx);
    const [key, records, revision] = await Promise.all([
      request(tx.objectStore('keys').get('device-key')) as Promise<CryptoKey>,
      request(tx.objectStore('records').getAll()) as Promise<EncryptedRecord[]>,
      request(tx.objectStore('meta').get('revision')) as Promise<number>,
    ]);
    await done;
    const settings = (await decryptRecord(
      key,
      name,
      records.find((record) => record.key === 'settings:settings')!,
    )) as Settings;
    if (replacement) {
      const encrypted = await encryptRecord(key, name, 'settings', 'settings', 'local', {
        ...settings,
        workbench: replacement,
      });
      const writing = db.transaction(['records', 'meta'], 'readwrite');
      const committed = complete(writing);
      writing.objectStore('records').put(encrypted);
      writing.objectStore('meta').put(revision + 1, 'revision');
      await committed;
    }
    return { settings, records, revision };
  } finally {
    db.close();
  }
}
afterEach(async () => {
  await Promise.all(repositories.splice(0).map((repository) => repository.close()));
});

describe('fine home-screen grid upgrade', () => {
  it('persists a retired size when its module is re-registered after repository initialization', async () => {
    const name = `tabvo-replug-sizes-${crypto.randomUUID()}`;
    const seed = open(name);
    const state = (await seed.initialize()).settings.workbench!;
    const retired = {
      instanceId: 'unplugged-calculator',
      componentType: 'calculator',
      sizeId: 'app',
      configVersion: 1,
      revision: 0,
      config: calculator.widget.config.createDefault(),
    };
    await seed.close();
    await stored(name, {
      ...state,
      instances: [...state.instances, retired],
      layout: [
        ...state.layout,
        { instanceId: retired.instanceId, x: 0, y: 4, width: 1, height: 1 },
      ],
    });
    const registry = catalog();
    registry.unregister('calculator');
    const repository = open(name, registry);
    expect((await repository.initialize()).settings.workbench!.instances).toContainEqual(retired);
    registry.register(calculator);
    const upgraded = (await repository.readSnapshot()).settings.workbench!;
    expect(upgraded.instances).toContainEqual({ ...retired, sizeId: 'compact', revision: 1 });
    expect((await stored(name)).settings.workbench).toEqual(upgraded);
    expect((await repository.readSnapshot()).settings.workbench).toEqual(upgraded);
  });
  it('reconciles retired sizes once without resetting instances or weakening new-write validation', async () => {
    const name = `tabvo-retired-sizes-${crypto.randomUUID()}`;
    const repository = open(name);
    const snapshot = await repository.initialize();
    const before = snapshot.settings.workbench!;
    const calc = {
      instanceId: 'retired-calculator',
      componentType: 'calculator',
      sizeId: '2x2',
      configVersion: 1,
      revision: 3,
      config: calculator.widget.config.createDefault(),
    };
    const text = {
      instanceId: 'retired-text',
      componentType: 'text-tools',
      sizeId: 'app',
      configVersion: 1,
      revision: 2,
      config: textTools.widget.config.createDefault(),
    };
    const retired: WorkbenchState = {
      ...before,
      revision: 9,
      instances: [...before.instances, calc, text],
      layout: [
        ...before.layout,
        { instanceId: calc.instanceId, x: 0, y: 4, width: 4, height: 4 },
        { instanceId: text.instanceId, x: 4, y: 4, width: 1, height: 1 },
      ],
    };
    await repository.close();
    await stored(name, retired);
    const currentPage = open(name);
    const current = (await currentPage.initialize()).settings.workbench!;
    expect(current.revision).toBe(10);
    expect(current.instances.slice(0, 3)).toEqual(before.instances);
    expect(current.instances.slice(3)).toEqual([
      { ...calc, sizeId: 'compact', revision: 4 },
      { ...text, sizeId: 'compact', revision: 3 },
    ]);
    expect(current.layout.slice(3)).toEqual([
      { instanceId: calc.instanceId, x: 0, y: 4, width: 1, height: 1 },
      { instanceId: text.instanceId, x: 4, y: 4, width: 1, height: 1 },
    ]);
    const accepted = await stored(name);
    expect(accepted.settings.workbench).toEqual(current);
    expect((await open(name).initialize()).settings.workbench).toEqual(current);
    expect(await stored(name)).toEqual(accepted);
    await expect(
      currentPage.saveWorkbench(
        {
          ...current,
          instances: current.instances.map((item) =>
            item.instanceId === calc.instanceId ? { ...item, sizeId: 'removed-size' } : item,
          ),
        },
        current.revision,
      ),
    ).rejects.toThrow(/尺寸/);
    expect(await stored(name)).toEqual(accepted);
  });
  it('subdivides legacy positions once, retains unknown placeholders and keeps business ciphertext intact', async () => {
    const name = `tabvo-grid-upgrade-${crypto.randomUUID()}`;
    const oldPage = open(name);
    const note = await oldPage.createNote({
      title: 'Keep me',
      body: 'Unchanged encrypted content',
    });
    const current = (await oldPage.readSnapshot()).settings.workbench!;
    const legacy: WorkbenchState = {
      revision: 7,
      instances: [
        ...current.instances,
        {
          instanceId: 'unplugged',
          componentType: 'future-tool',
          sizeId: 'square',
          configVersion: 1,
          revision: 3,
          config: { retained: true },
        },
      ],
      layout: [
        ...current.layout.map((item) => ({
          ...item,
          x: item.x / 2,
          y: item.y / 2,
          width: item.width / 2,
          height: item.height / 2,
        })),
        { instanceId: 'unplugged', x: 0, y: 4, width: 1, height: 1 },
      ],
    };
    await oldPage.close();
    await stored(name, legacy);
    const before = await stored(name);
    const upgraded = (await open(name).initialize()).settings.workbench!;
    expect(upgraded).toEqual({
      gridVersion: 2,
      revision: 8,
      instances: legacy.instances,
      layout: legacy.layout.map((item) => ({
        ...item,
        x: item.x * 2,
        y: item.y * 2,
        width: item.width * 2,
        height: item.height * 2,
      })),
    });
    const after = await stored(name);
    expect(after.settings.workbench).toEqual(upgraded);
    expect(after.revision).toBe(before.revision + 1);
    expect(after.records.find((record) => record.key === `notes:${note.id}`)).toEqual(
      before.records.find((record) => record.key === `notes:${note.id}`),
    );
    const second = open(name);
    expect((await second.initialize()).settings.workbench).toEqual(upgraded);
    expect((await stored(name)).revision).toBe(after.revision);
    expect((await second.readSnapshot()).notes).toContainEqual(note);
  });
  it('preserves deliberately empty legacy layouts without restoring default cards', async () => {
    const name = `tabvo-empty-grid-upgrade-${crypto.randomUUID()}`;
    const repository = open(name);
    await repository.initialize();
    await repository.close();
    await stored(name, { revision: 4, instances: [], layout: [] });
    expect((await open(name).initialize()).settings.workbench).toEqual({
      gridVersion: 2,
      revision: 5,
      instances: [],
      layout: [],
    });
  });
  it('rejects invalid old geometry without overwriting the encrypted source', async () => {
    const name = `tabvo-invalid-grid-upgrade-${crypto.randomUUID()}`;
    const repository = open(name);
    const state = (await repository.initialize()).settings.workbench!;
    await repository.close();
    await stored(name, {
      ...state,
      gridVersion: undefined,
      layout: state.layout.map((item) => ({ ...item, x: 7 })),
    });
    const before = await stored(name);
    await expect(open(name).initialize()).rejects.toMatchObject({ code: 'WORKBENCH_LAYOUT' });
    expect(await stored(name)).toEqual(before);
  });
});
