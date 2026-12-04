import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TabvoRepository } from '../src/data/repository';
import { ComponentRegistry } from '../src/widget-system/registry';
import type { WidgetInstance } from '../src/widget-system/contract';
import clock from '../src/widgets/clock';
import search from '../src/widgets/search';
import notes from '../src/widgets/notes';
import favorites from '../src/widgets/favorites';
import todos from '../src/widgets/todos';
import focus from '../src/widgets/focus';
import countdown from '../src/widgets/countdown';
import { createWidgetSidebarRequest } from '../src/widget-system/sidebar';

vi.mock('wxt/browser', () => ({
  browser: {
    runtime: {
      id: 'tabvo',
      getURL: (path: string) => `chrome-extension://tabvo/${path.replace(/^\//, '')}`,
    },
  },
}));

const modules = [clock, search, notes, favorites, todos, focus, countdown];
const repositories: TabvoRepository[] = [];
function registry() {
  const value = new ComponentRegistry();
  modules.forEach((module) => value.register(module));
  return value;
}
function open(
  catalog: ComponentRegistry,
  databaseName = `tabvo-first-batch-${crypto.randomUUID()}`,
) {
  const value = new TabvoRepository({
    databaseName,
    broadcast: false,
    defaultWorkbench: catalog.getDefaultWorkbench,
    validateWorkbench: catalog.validateWorkbench,
  });
  repositories.push(value);
  return value;
}
function instance(
  catalog: ComponentRegistry,
  type: string,
  id: string,
  config?: unknown,
): WidgetInstance {
  const definition = catalog.getWidget(type)!;
  return {
    instanceId: id,
    componentType: type,
    sizeId: definition.defaultSizeId,
    configVersion: definition.config.version,
    revision: 0,
    config: definition.config.parse(config ?? definition.config.createDefault()),
  };
}
afterEach(async () => {
  await Promise.all(repositories.splice(0).map((value) => value.close()));
});

describe('first batch components through the real catalog and encrypted repository', () => {
  it('loads each real implementation and the to-do document, sidebar and projection through generic registrations', async () => {
    const catalog = registry();
    for (const type of ['todos', 'focus', 'countdown']) {
      const loaded = await catalog.loadWidget(type);
      expect(typeof loaded.View).toBe('function');
      expect(typeof loaded.Settings).toBe('function');
      expect(typeof loaded.Preview).toBe('function');
    }
    expect(typeof (await catalog.loadDocument('todos')).View).toBe('function');
    const module = catalog.get('todos')!;
    expect((await module.sidebar!.load()).id).toBe(module.sidebar!.id);
    const projection = await catalog.loadProjection('todos.list');
    expect(projection.createScope(instance(catalog, 'todos', 'task-source'))).toEqual({
      listId: null,
      filter: 'active',
      view: 'my-day',
      sort: 'due-date',
    });
  });
  it('makes all new widgets available without inserting them into an existing or first-use layout', async () => {
    const catalog = registry();
    expect(catalog.widgets().map((definition) => definition.type)).toEqual(
      expect.arrayContaining(['todos', 'focus', 'countdown']),
    );
    const value = open(catalog);
    const snapshot = await value.readSnapshot();
    expect(snapshot.settings.workbench!.instances.map((item) => item.componentType)).toEqual([
      'clock',
      'search',
      'notes',
    ]);
    expect(snapshot.todoLists).toEqual([]);
    expect(snapshot.todoTasks).toEqual([]);
    const definition = catalog.getWidget('focus')!;
    const two = definition.config.createDefault();
    two.label = 'Independent copy';
    expect(definition.config.createDefault().label).not.toBe('Independent copy');
  });

  it('persists new instances independently and retains list records while widgets are removed or unplugged', async () => {
    const catalog = registry();
    const name = `tabvo-first-batch-${crypto.randomUUID()}`;
    const value = open(catalog, name);
    const list = await value.createTodoList('Project');
    const task = await value.createTodoTask(list.id, { title: 'Kept after removing the card' });
    const definitions = ['todos', 'focus', 'countdown'];
    const locations = [
      { x: 10, y: 4 },
      { x: 0, y: 6 },
      { x: 4, y: 6 },
    ];
    for (const [index, type] of definitions.entries()) {
      const definition = catalog.getWidget(type)!;
      const config = definition.config.createDefault();
      if (type === 'todos') config.listId = list.id;
      const item = instance(catalog, type, `first-${type}`, config);
      const size = definition.sizes.find((entry) => entry.id === item.sizeId)!;
      await value.createWidget(item, {
        instanceId: item.instanceId,
        ...locations[index]!,
        width: size.columns,
        height: size.rows,
      });
    }
    const firstFocus = (await value.readSnapshot()).settings.workbench!.instances.find(
      (item) => item.instanceId === 'first-focus',
    )!;
    const other = instance(catalog, 'focus', 'second-focus');
    await value.createWidget(
      { ...other, sizeId: '1x1' },
      { instanceId: other.instanceId, x: 0, y: 8, width: 2, height: 2 },
    );
    await value.updateWidgetConfig(
      firstFocus.instanceId,
      { ...(firstFocus.config as object), label: 'Working' },
      firstFocus.revision,
    );
    const before = await value.readSnapshot();
    expect(
      before.settings.workbench!.instances.find((item) => item.instanceId === other.instanceId),
    ).toEqual({ ...other, sizeId: '1x1' });
    const request = createWidgetSidebarRequest(catalog, before.settings.workbench!, 'first-todos', {
      selectedItemId: task.id,
    });
    expect(request.params).toEqual({
      widget: { version: 1, sourceInstanceId: 'first-todos', selectedItemId: task.id },
    });
    expect(JSON.stringify(request)).not.toContain(task.title);
    catalog.unregister('todos');
    expect((await value.readSnapshot()).todoTasks).toEqual([task]);
    expect((await value.readSnapshot()).settings.workbench).toEqual(before.settings.workbench);
    catalog.register(todos);
    await value.removeWidget('first-todos', 0);
    expect((await value.readSnapshot()).todoTasks).toEqual([task]);
    await value.close();
    const reopened = await open(registry(), name).readSnapshot();
    expect(reopened.todoTasks).toEqual([task]);
    expect(reopened.settings.workbench!.instances.map((item) => item.instanceId)).not.toContain(
      'first-todos',
    );
    expect(
      reopened.settings.workbench!.instances.find((item) => item.instanceId === 'first-focus')!
        .config,
    ).toMatchObject({ label: 'Working' });
  });
});
