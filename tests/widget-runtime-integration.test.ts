import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { TabvoRepository } from '../src/data/repository';
import type {
  AnyWidgetDefinition,
  WidgetInstance,
  WidgetPlacement,
  WorkbenchState,
} from '../src/widget-system/contract';
import { ComponentRegistry } from '../src/widget-system/registry';
import { createWidgetSidebarRequest } from '../src/widget-system/sidebar';
import clockModule, { clockDefinition } from '../src/widgets/clock';
import notesModule from '../src/widgets/notes';
import { resolveNotesSidebarSource } from '../src/widgets/notes/config';
import searchModule, { searchDefinition } from '../src/widgets/search';
import { addWidget, moveWidget, resizeWidget } from '../src/workspace/layout';

const modules = [clockModule, searchModule, notesModule];
const repositories: TabvoRepository[] = [];

function createRegistry() {
  const registry = new ComponentRegistry();
  modules.forEach((module) => registry.register(module));
  return registry;
}

function createRepository(
  registry: ComponentRegistry,
  databaseName = `tabvo-widget-integration-${crypto.randomUUID()}`,
) {
  const repository = new TabvoRepository({
    databaseName,
    broadcast: false,
    defaultWorkbench: registry.getDefaultWorkbench,
    validateWorkbench: registry.validateWorkbench,
  });
  repositories.push(repository);
  return repository;
}

const readWorkbench = async (repository: TabvoRepository) =>
  (await repository.readSnapshot()).settings.workbench!;
const instance = (state: WorkbenchState, id: string) =>
  state.instances.find((value) => value.instanceId === id)!;
const placement = (state: WorkbenchState, id: string) =>
  state.layout.find((value) => value.instanceId === id)!;

function newInstance(
  definition: AnyWidgetDefinition,
  instanceId: string,
  config = definition.config.createDefault(),
): WidgetInstance {
  return {
    instanceId,
    componentType: definition.type,
    presetId: definition.defaultPresetId,
    configVersion: definition.config.version,
    revision: 0,
    config: definition.config.parse(config),
  };
}

function freePlacement(
  state: WorkbenchState,
  definition: AnyWidgetDefinition,
  instanceId: string,
  x: number,
  y: number,
): WidgetPlacement {
  const preset = definition.presets.find((value) => value.id === definition.defaultPresetId)!;
  const layout = addWidget(state.layout, {
    instanceId,
    x,
    y,
    width: preset.columns,
    height: preset.rows,
  });
  expect(layout).not.toBeNull();
  return layout!.find((value) => value.instanceId === instanceId)!;
}

afterEach(async () => {
  await Promise.all(repositories.splice(0).map((repository) => repository.close()));
});

describe('real widget catalog, encrypted repository and host helpers', () => {
  it('persists exactly the three real default instances and their catalog placements on reopen', async () => {
    const registry = createRegistry();
    const name = `tabvo-default-widgets-${crypto.randomUUID()}`;
    const repository = createRepository(registry, name);
    const state = (await repository.initialize()).settings.workbench!;

    expect(state).toEqual(registry.getDefaultWorkbench());
    expect(state.instances.map((value) => value.componentType)).toEqual([
      'clock',
      'search',
      'notes',
    ]);
    expect(state.layout).toEqual([
      { instanceId: 'default-clock', x: 2, y: 0, width: 3, height: 1 },
      { instanceId: 'default-search', x: 2, y: 1, width: 3, height: 1 },
      { instanceId: 'default-notes', x: 5, y: 1, width: 2, height: 1 },
    ]);
    expect(state.instances.every((value) => registry.resolve(value).status === 'ready')).toBe(true);

    await repository.close();
    expect(await readWorkbench(createRepository(createRegistry(), name))).toEqual(state);
  });

  it('isolates clock configs, commits both wide preset dimensions atomically and enforces single search', async () => {
    const registry = createRegistry();
    const name = `tabvo-live-widgets-${crypto.randomUUID()}`;
    const repository = createRepository(registry, name);
    const initial = await readWorkbench(repository);
    const secondClock = newInstance(clockDefinition, 'clock-tokyo', {
      timeZone: 'Asia/Tokyo',
      hourCycle: 'h12',
      label: 'Tokyo',
    });
    await repository.createWidget(
      secondClock,
      freePlacement(initial, clockDefinition, secondClock.instanceId, 0, 2),
    );
    const updated = await repository.updateWidgetConfig(
      secondClock.instanceId,
      { timeZone: 'Europe/London', hourCycle: 'h23', label: 'London' },
      0,
    );
    const beforeResize = await readWorkbench(repository);
    expect(instance(beforeResize, 'default-clock')).toEqual(instance(initial, 'default-clock'));
    expect(updated).toMatchObject({
      revision: 1,
      config: { timeZone: 'Europe/London', hourCycle: 'h23', label: 'London' },
    });

    // A preset ID without its matching occupied cells must not partially persist.
    await expect(
      repository.changeWidgetPreset(
        secondClock.instanceId,
        'detail-4x1',
        placement(beforeResize, secondClock.instanceId),
        updated.revision,
      ),
    ).rejects.toThrow(/尺寸/);
    expect(await readWorkbench(repository)).toEqual(beforeResize);

    for (const preset of [...clockDefinition.presets].reverse()) {
      const before = await readWorkbench(repository);
      const layout = resizeWidget(before.layout, secondClock.instanceId, preset);
      expect(layout).not.toBeNull();
      const cells = layout!.find((value) => value.instanceId === secondClock.instanceId)!;
      await repository.changeWidgetPreset(
        secondClock.instanceId,
        preset.id,
        cells,
        instance(before, secondClock.instanceId).revision,
      );
      const after = await readWorkbench(repository);
      expect(instance(after, secondClock.instanceId)).toMatchObject({
        presetId: preset.id,
        revision: instance(before, secondClock.instanceId).revision + 1,
        config: updated.config,
      });
      expect(placement(after, secondClock.instanceId)).toEqual(cells);
      expect(cells).toMatchObject({ width: preset.columns, height: preset.rows });
      expect(instance(after, 'default-clock')).toEqual(instance(initial, 'default-clock'));
    }

    const beforeDuplicate = await readWorkbench(repository);
    await expect(
      repository.createWidget(
        newInstance(searchDefinition, 'second-search', { engine: 'bing' }),
        freePlacement(beforeDuplicate, searchDefinition, 'second-search', 0, 3),
      ),
    ).rejects.toThrow(/数量上限/);
    expect(await readWorkbench(repository)).toEqual(beforeDuplicate);
    await repository.close();
    expect(await readWorkbench(createRepository(createRegistry(), name))).toEqual(beforeDuplicate);
  });

  it('retains data and cells while every module is unplugged, then resolves them again after replug', async () => {
    const registry = createRegistry();
    const name = `tabvo-unplugged-widgets-${crypto.randomUUID()}`;
    const repository = createRepository(registry, name);
    await repository.updateWidgetConfig(
      'default-clock',
      { timeZone: 'America/New_York', hourCycle: 'h12', label: 'Home' },
      0,
    );
    const before = await readWorkbench(repository);
    registry.unregister('clock');
    expect(registry.resolve(instance(before, 'default-clock')).status).toBe('unavailable');
    registry.unregister('search');
    registry.unregister('notes');
    expect(registry.widgets()).toEqual([]);

    const saved = await repository.saveWorkbench(before, before.revision);
    expect(saved).toEqual({ ...before, revision: before.revision + 1 });
    await repository.close();
    const reopened = createRepository(registry, name);
    const unavailable = await readWorkbench(reopened);
    expect(unavailable).toEqual(saved);
    modules.forEach((module) => registry.register(module));

    const restored = await readWorkbench(reopened);
    expect(restored.instances).toEqual(before.instances);
    expect(restored.layout).toEqual(before.layout);
    expect(restored.instances.every((value) => registry.resolve(value).status === 'ready')).toBe(
      true,
    );
  });

  it('routes the real notes source by IDs, resolves live config and rejects missing or unlinked sources', async () => {
    const registry = createRegistry();
    const repository = createRepository(registry);
    const note = await repository.createNote({
      title: 'Private integration note',
      body: 'Sensitive body must stay in the repository.',
    });
    await repository.updateWidgetConfig('default-notes', { noteIds: [note.id] }, 0);
    const state = await readWorkbench(repository);
    const request = createWidgetSidebarRequest(registry, state, 'default-notes', {
      selectedItemId: note.id,
    });
    expect(request).toEqual({
      viewId: 'notes',
      params: {
        widget: { version: 1, sourceInstanceId: 'default-notes', selectedItemId: note.id },
      },
    });
    expect(JSON.stringify(request)).not.toContain(note.title);
    expect(JSON.stringify(request)).not.toContain(note.body);
    expect(resolveNotesSidebarSource(request.params, state.instances)).toMatchObject({
      status: 'bound',
      sourceInstanceId: 'default-notes',
      config: { noteIds: [note.id] },
    });
    await repository.updateWidgetConfig('default-notes', { noteIds: [] }, 1);
    expect(
      resolveNotesSidebarSource(request.params, (await readWorkbench(repository)).instances),
    ).toMatchObject({ status: 'bound', config: { noteIds: [] } });

    expect(() => createWidgetSidebarRequest(registry, state, 'default-clock')).toThrow(
      /没有侧栏列表/,
    );
    registry.unregister('notes');
    expect(() => createWidgetSidebarRequest(registry, state, 'default-notes')).toThrow(
      /未注册|停用/,
    );
    registry.register(notesModule);
    await repository.removeWidget('default-notes', 2);
    const removed = await readWorkbench(repository);
    expect(() => createWidgetSidebarRequest(registry, removed, 'default-notes')).toThrow(/不存在/);
    expect(resolveNotesSidebarSource(request.params, removed.instances)).toEqual({
      status: 'invalid',
      reason: 'missing',
    });
    expect((await repository.readSnapshot()).notes).toContainEqual(note);
  });

  it('rejects a stale complete draft after another repository changes a real widget config', async () => {
    const registry = createRegistry();
    const name = `tabvo-widget-conflict-${crypto.randomUUID()}`;
    const editor = createRepository(registry, name);
    const draft = await readWorkbench(editor);
    const draftLayout = moveWidget(draft.layout, 'default-clock', 0, 3);
    expect(draftLayout).not.toBeNull();
    const otherPage = createRepository(createRegistry(), name);
    await otherPage.updateWidgetConfig('default-search', { engine: 'duckduckgo' }, 0);
    const latest = await readWorkbench(otherPage);

    await expect(
      editor.saveWorkbench({ ...draft, layout: draftLayout! }, draft.revision),
    ).rejects.toMatchObject({ code: 'WORKBENCH_REVISION' });
    expect(latest.revision).toBe(draft.revision + 1);
    expect(instance(latest, 'default-search')).toMatchObject({
      revision: 1,
      config: { engine: 'duckduckgo' },
    });
    expect(await readWorkbench(editor)).toEqual(latest);
    expect(latest.layout).toEqual(draft.layout);
  });
});
