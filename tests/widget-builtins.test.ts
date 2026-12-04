import 'fake-indexeddb/auto';
import { afterAll, describe, expect, it, vi } from 'vitest';

vi.mock('wxt/browser', () => ({ browser: {} }));

import { componentRegistry } from '../src/widget-system/builtins';
import { repository } from '../src/data';

afterAll(async () => {
  await repository.close();
});

describe('automatic widget module discovery', () => {
  it('finds independent module folders and persists their declared defaults', async () => {
    expect(
      componentRegistry
        .list()
        .map((module) => module.id)
        .sort(),
    ).toEqual([
      'calculator',
      'calendar',
      'clock',
      'countdown',
      'favorites',
      'focus',
      'notes',
      'search',
      'text-tools',
      'todos',
    ]);
    const state = (await repository.initialize()).settings.workbench!;
    expect(state.instances.map((instance) => instance.componentType).sort()).toEqual([
      'clock',
      'notes',
      'search',
    ]);
    expect(state.layout).toHaveLength(3);
    expect(
      state.instances.every((instance) => componentRegistry.resolve(instance).status === 'ready'),
    ).toBe(true);
  });

  it('loads registered widget, sidebar, document and list projection entrypoints', async () => {
    for (const module of componentRegistry.list()) {
      if (module.widget) {
        expect(
          module.widget.sizes.some((size) => size.columns === 1 && size.rows === 1),
          module.id,
        ).toBe(true);
        const code = await componentRegistry.loadWidget(module.id);
        expect(code.View).toBeDefined();
        expect(code.Preview).toBeDefined();
      }
      if (module.sidebar) expect((await module.sidebar.load()).id).toBe(module.sidebar.id);
      if (module.document)
        expect((await componentRegistry.loadDocument(module.id)).View).toBeDefined();
      for (const projection of module.projections ?? [])
        expect((await componentRegistry.loadProjection(projection.id)).id).toBe(projection.id);
    }
  }, 20_000);
});
