import { describe, expect, it, vi } from 'vitest';
import { Clock } from 'lucide-react';
import { ComponentRegistry } from '../src/widget-system/registry';
import { createWidgetSidebarRequest } from '../src/widget-system/sidebar';
import type {
  AnySidebarProjection,
  ComponentModule,
  WidgetDefinition,
  WidgetInstance,
  WorkbenchState,
} from '../src/widget-system/contract';

const View = () => null;
const NewView = () => null;
type Config = { zone: string };

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

function definition(type = 'clock'): WidgetDefinition<Config> {
  return {
    type,
    apiVersion: 1,
    title: { 'zh-CN': type, en: type },
    icon: Clock,
    category: 'tools',
    sizes: [
      {
        id: '3x1',
        columns: 3,
        rows: 1,
      },
      {
        id: '4x1',
        columns: 4,
        rows: 1,
      },
      { id: 'compact', columns: 1, rows: 1 },
    ],
    defaultSizeId: '3x1',
    defaultPlacement: { x: 2, y: 0 },
    multiplicity: { mode: 'multiple' },
    sidebar: { mode: 'none' },
    config: {
      version: 1,
      createDefault: () => ({ zone: 'local' }),
      parse(value) {
        if (
          !value ||
          typeof value !== 'object' ||
          Array.isArray(value) ||
          typeof (value as { zone?: unknown }).zone !== 'string'
        )
          throw new Error('Invalid zone.');
        return { zone: (value as Config).zone };
      },
    },
    load: async () => ({ View }),
  };
}

function moduleFor(widget = definition()): ComponentModule {
  return { id: widget.type, widget };
}

function instance(instanceId: string, componentType = 'clock', zone = 'local'): WidgetInstance {
  return {
    instanceId,
    componentType,
    sizeId: '3x1',
    configVersion: 1,
    revision: 0,
    config: { zone },
  };
}

function state(instances: readonly WidgetInstance[]): WorkbenchState {
  return {
    gridVersion: 2,
    revision: 3,
    instances,
    layout: instances.map((value, index) => ({
      instanceId: value.instanceId,
      x: index * 3,
      y: 0,
      width: 3,
      height: 1,
    })),
  };
}

function projection(): AnySidebarProjection {
  return {
    id: 'notes.list',
    createScope: () => ({}),
    parseScope: () => ({}),
    read: async () => ({ revision: 1, items: [] }),
    subscribe: () => () => undefined,
  };
}

describe('component registry registration lifetimes', () => {
  it('registers an interactive panel without a fake list projection and routes only the source reference', () => {
    const registry = new ComponentRegistry();
    const widget: WidgetDefinition<Config> = {
      ...definition('math-panel'),
      sidebar: { mode: 'view', viewId: 'math-panel' },
    };
    expect(() => registry.register({ id: 'math-panel', widget })).toThrow(/interactive sidebar/);
    registry.register({
      id: 'math-panel',
      widget,
      sidebar: {
        id: 'math-panel',
        title: widget.title,
        icon: 'calculator',
        load: async () => ({
          id: 'math-panel',
          title: 'Math',
          icon: 'calculator',
          mount() {},
          unmount() {},
          onActivate() {},
          onDeactivate() {},
        }),
      },
    });
    expect(
      createWidgetSidebarRequest(
        registry,
        state([instance('calculator-one', 'math-panel')]),
        'calculator-one',
      ),
    ).toEqual({
      viewId: 'math-panel',
      params: { widget: { version: 1, sourceInstanceId: 'calculator-one' } },
    });
    expect(registry.get('math-panel')?.projections).toBeUndefined();
  });
  it('notifies only actual registration changes and removes subscriptions', () => {
    const registry = new ComponentRegistry();
    const changed = vi.fn();
    const unsubscribe = registry.subscribe(changed);
    registry.unregister('missing');
    expect(registry.getVersion()).toBe(0);
    const stopClock = registry.register(moduleFor());
    registry.register(moduleFor(definition('search')));
    expect(registry.list().map((entry) => entry.id)).toEqual(['clock', 'search']);
    stopClock();
    stopClock();
    expect(changed).toHaveBeenCalledTimes(3);
    expect(registry.getVersion()).toBe(3);
    unsubscribe();
    registry.unregister('search');
    expect(changed).toHaveBeenCalledTimes(3);
    expect(registry.getVersion()).toBe(4);
  });

  it('does not let a disposer from an earlier registration unplug a restored module', () => {
    const registry = new ComponentRegistry();
    const module = moduleFor();
    const staleDispose = registry.register(module);
    registry.unregister(module.id);
    registry.register(module);
    staleDispose();
    expect(registry.get(module.id)).toBe(module);
  });

  it('caches an implementation for its registration and reloads after restoration', async () => {
    const registry = new ComponentRegistry();
    const load = vi.fn(async () => ({ View }));
    const module = moduleFor({ ...definition(), load });
    registry.register(module);
    const first = registry.loadWidget('clock');
    expect(registry.loadWidget('clock')).toBe(first);
    expect(await first).toEqual({ View });
    expect(registry.loadWidget('clock')).toBe(first);
    expect(load).toHaveBeenCalledOnce();
    registry.unregister('clock');
    await expect(registry.loadWidget('clock')).rejects.toThrow('unavailable');
    registry.register(module);
    expect(await registry.loadWidget('clock')).toEqual({ View });
    expect(load).toHaveBeenCalledTimes(2);
  });

  it.each(['widget', 'document', 'projection'] as const)(
    'rejects a synchronous %s loader failure and permits a cached retry',
    async (kind) => {
      const registry = new ComponentRegistry();
      const failure = new Error(`${kind} loader failed synchronously`);
      const implementation = kind === 'projection' ? projection() : { View };
      const load = vi
        .fn()
        .mockImplementationOnce(() => {
          throw failure;
        })
        .mockResolvedValue(implementation);
      if (kind === 'widget') registry.register(moduleFor({ ...definition(), load }));
      else if (kind === 'document') registry.register({ id: 'notes', document: { load } });
      else registry.register({ id: 'notes', projections: [{ id: 'notes.list', load }] });
      const request = () =>
        kind === 'widget'
          ? registry.loadWidget('clock')
          : kind === 'document'
            ? registry.loadDocument('notes')
            : registry.loadProjection('notes.list');

      let failed: Promise<unknown> | undefined;
      expect(() => {
        failed = request();
      }).not.toThrow();
      expect(failed).toBeInstanceOf(Promise);
      expect(request()).toBe(failed);
      expect(load).toHaveBeenCalledOnce();
      await expect(failed).rejects.toBe(failure);

      const retried = request();
      expect(retried).not.toBe(failed);
      expect(request()).toBe(retried);
      await expect(retried).resolves.toBe(implementation);
      expect(request()).toBe(retried);
      expect(load).toHaveBeenCalledTimes(2);
    },
  );

  it('rejects a pending view from an unplugged registration even if the same object is restored', async () => {
    const registry = new ComponentRegistry();
    const old = deferred<{ View: typeof View }>();
    const load = vi.fn().mockReturnValueOnce(old.promise).mockResolvedValue({ View: NewView });
    const module = moduleFor({ ...definition(), load });
    registry.register(module);
    const stale = registry.loadWidget('clock');
    const rejected = expect(stale).rejects.toThrow(/unplugged|changed/i);
    registry.unregister('clock');
    registry.register(module);
    const current = registry.loadWidget('clock');
    old.resolve({ View });
    await rejected;
    expect(await current).toEqual({ View: NewView });
    expect(registry.loadWidget('clock')).toBe(current);
  });

  it('does not clear a new document cache when an older registration finishes late', async () => {
    const registry = new ComponentRegistry();
    const old = deferred<{ View: typeof View }>();
    const next = deferred<{ View: typeof View }>();
    const newLoad = vi.fn(() => next.promise);
    registry.register({ id: 'notes', document: { load: () => old.promise } });
    const stale = registry.loadDocument('notes');
    const rejected = expect(stale).rejects.toThrow(/unplugged|changed/i);
    registry.unregister('notes');
    registry.register({ id: 'notes', document: { load: newLoad } });
    const current = registry.loadDocument('notes');
    old.resolve({ View });
    await rejected;
    try {
      expect(registry.loadDocument('notes')).toBe(current);
      expect(newLoad).toHaveBeenCalledOnce();
    } finally {
      next.resolve({ View: NewView });
    }
    expect(await current).toEqual({ View: NewView });
  });

  it('does not clear a new projection cache when an older registration finishes late', async () => {
    const registry = new ComponentRegistry();
    const old = deferred<AnySidebarProjection>();
    const next = deferred<AnySidebarProjection>();
    const newLoad = vi.fn(() => next.promise);
    registry.register({
      id: 'notes',
      projections: [{ id: 'notes.list', load: () => old.promise }],
    });
    const stale = registry.loadProjection('notes.list');
    const rejected = expect(stale).rejects.toThrow(/unplugged|changed/i);
    registry.unregister('notes');
    registry.register({ id: 'notes', projections: [{ id: 'notes.list', load: newLoad }] });
    const current = registry.loadProjection('notes.list');
    old.resolve(projection());
    await rejected;
    try {
      expect(registry.loadProjection('notes.list')).toBe(current);
      expect(newLoad).toHaveBeenCalledOnce();
    } finally {
      next.resolve(projection());
    }
    expect(await current).toMatchObject({ id: 'notes.list' });
  });
});

describe('component registry size declarations', () => {
  it('uses one View implementation for the base size and component-owned larger sizes', async () => {
    const registry = new ComponentRegistry();
    const sizes = [
      { id: 'compact', columns: 1, rows: 1 },
      { id: 'panel', columns: 4, rows: 5 },
    ] as const;
    registry.register(
      moduleFor({
        ...definition(),
        sizes,
        defaultSizeId: 'compact',
        load: async () => ({ View }),
      }),
    );
    expect(registry.resolve({ ...instance('icon'), sizeId: 'compact' })).toMatchObject({
      status: 'ready',
      size: sizes[0],
    });
    expect(registry.resolve({ ...instance('panel'), sizeId: 'panel' })).toMatchObject({
      status: 'ready',
      size: sizes[1],
    });
    expect(await registry.loadWidget('clock')).toEqual({ View });
    for (const size of [{ id: 'too-wide', columns: 15, rows: 1 }]) {
      expect(() =>
        new ComponentRegistry().register(
          moduleFor({ ...definition(), sizes: [size], defaultSizeId: size.id }),
        ),
      ).toThrow('Invalid component size');
    }
  });
  it('requires the 1×1 base size without adding a second rendering contract', async () => {
    const registry = new ComponentRegistry();
    expect(() =>
      registry.register(
        moduleFor({
          ...definition(),
          sizes: [{ id: 'large', columns: 4, rows: 5 }],
          defaultSizeId: 'large',
        }),
      ),
    ).toThrow('1×1 base size');
    registry.register(
      moduleFor({
        ...definition(),
        sizes: [{ id: 'compact', columns: 1, rows: 1 }],
        defaultSizeId: 'compact',
      }),
    );
    expect(await registry.loadWidget('clock')).toEqual({ View });
  });
  it('rejects different size IDs with the same geometry within one component', () => {
    const registry = new ComponentRegistry();
    const widget = definition();
    const size = widget.sizes[0];
    expect(() =>
      registry.register(moduleFor({ ...widget, sizes: [size, { ...size, id: 'another-size' }] })),
    ).toThrow('Invalid component size');
    expect(registry.get(widget.type)).toBeUndefined();
  });

  it.each([
    [1, 2],
    [3, 2],
  ])('accepts a component-defined %i × %i size without a taxonomy or name', (columns, rows) => {
    const registry = new ComponentRegistry();
    const size = { id: `${columns}x${rows}`, columns, rows };
    const widget: WidgetDefinition<Config> = {
      ...definition('custom.reader'),
      sizes: [{ id: 'compact', columns: 1, rows: 1 }, size],
      defaultSizeId: size.id,
    };
    registry.register(moduleFor(widget));

    const defaults = registry.getDefaultWorkbench();
    expect(defaults.instances).toEqual([
      {
        instanceId: 'default-custom.reader',
        componentType: widget.type,
        sizeId: size.id,
        configVersion: 1,
        revision: 0,
        config: { zone: 'local' },
      },
    ]);
    expect(defaults.layout).toEqual([
      { instanceId: 'default-custom.reader', x: 2, y: 0, width: columns, height: rows },
    ]);
    const validated = registry.validateWorkbench(defaults);
    expect(registry.resolve(validated.instances[0]!)).toMatchObject({
      status: 'ready',
      size,
      instance: { sizeId: size.id },
    });
  });

  it('allows different components to reuse the same size geometry', () => {
    const registry = new ComponentRegistry();
    for (const [index, type] of ['reader.alpha', 'reader.beta'].entries()) {
      registry.register(
        moduleFor({
          ...definition(type),
          sizes: [
            { id: 'compact', columns: 1, rows: 1 },
            { id: '3x2', columns: 3, rows: 2 },
          ],
          defaultSizeId: '3x2',
          defaultPlacement: { x: index * 3, y: 0 },
        }),
      );
    }

    const defaults = registry.validateWorkbench(registry.getDefaultWorkbench());
    expect(defaults.layout.map(({ width, height }) => [width, height])).toEqual([
      [3, 2],
      [3, 2],
    ]);
    expect(defaults.instances.map((value) => registry.resolve(value).status)).toEqual([
      'ready',
      'ready',
    ]);
  });
});

describe('component registry workbench validation', () => {
  it('keeps multiple clocks separately identified and their configurations independently owned', () => {
    const registry = new ComponentRegistry();
    registry.register(moduleFor());
    const source = state([
      instance('shanghai', 'clock', 'Asia/Shanghai'),
      instance('new-york', 'clock', 'America/New_York'),
    ]);
    const parsed = registry.validateWorkbench(source);
    expect(parsed.instances.map((value) => [value.instanceId, value.config])).toEqual([
      ['shanghai', { zone: 'Asia/Shanghai' }],
      ['new-york', { zone: 'America/New_York' }],
    ]);
    expect(parsed.instances[0]!.config).not.toBe(source.instances[0]!.config);
    expect(parsed.instances[0]!.config).not.toBe(parsed.instances[1]!.config);
    expect(parsed.layout).not.toBe(source.layout);
  });

  it('enforces singleton and declared multiple-instance limits across all stored instances', () => {
    const registry = new ComponentRegistry();
    registry.register(moduleFor({ ...definition('search'), multiplicity: { mode: 'single' } }));
    expect(() =>
      registry.validateWorkbench(state([instance('one', 'search'), instance('two', 'search')])),
    ).toThrow('上限');
    registry.register(
      moduleFor({ ...definition(), multiplicity: { mode: 'multiple', maxInstances: 2 } }),
    );
    expect(() =>
      registry.validateWorkbench(state([instance('a'), instance('b'), instance('c')])),
    ).toThrow('上限');
  });

  it('rejects an unsupported size, version, invalid configuration and mismatched canonical dimensions', () => {
    const registry = new ComponentRegistry();
    registry.register(moduleFor());
    expect(() =>
      registry.validateWorkbench(state([{ ...instance('one'), sizeId: 'unknown' }])),
    ).toThrow(/Size|尺寸/i);
    expect(() =>
      registry.validateWorkbench(state([{ ...instance('one'), configVersion: 2 }])),
    ).toThrow(/version|版本/);
    expect(() =>
      registry.validateWorkbench(state([{ ...instance('one'), config: { zone: 7 } }])),
    ).toThrow('zone');
    const mismatch = state([instance('one')]);
    expect(() =>
      registry.validateWorkbench({ ...mismatch, layout: [{ ...mismatch.layout[0]!, width: 4 }] }),
    ).toThrow('尺寸');
  });

  it('preserves unknown component configuration and placement for later restoration', () => {
    const registry = new ComponentRegistry();
    const source = state([
      { ...instance('future', 'future-widget'), config: { nested: ['keep', { value: 7 }] } },
    ]);
    const saved = registry.validateWorkbench(source);
    expect(saved).toEqual(source);
    expect(saved.instances[0]).not.toBe(source.instances[0]);
    expect(saved.layout[0]).not.toBe(source.layout[0]);
    expect(registry.resolve(saved.instances[0]!)).toMatchObject({ status: 'unavailable' });
  });

  it('restores a previously unavailable stored instance when its definition returns', () => {
    const registry = new ComponentRegistry();
    const stored = state([instance('kept')]);
    expect(registry.validateWorkbench(stored)).toEqual(stored);
    expect(registry.resolve(stored.instances[0]!)).toMatchObject({ status: 'unavailable' });
    registry.register(moduleFor());
    expect(registry.resolve(registry.validateWorkbench(stored).instances[0]!)).toMatchObject({
      status: 'ready',
    });
  });
});
