import { GRID_COLUMNS, GRID_ROWS, GRID_VERSION } from './grid';
import type {
  AnySidebarProjection,
  AnyWidgetDefinition,
  AnyWidgetImplementation,
  ComponentModule,
  WidgetCatalogAccent,
  WidgetInstance,
  WidgetSize,
  WorkbenchState,
} from './contract';

const identifier = /^[a-z][a-z0-9.-]{0,63}$/;
const sizeIdentifier = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const catalogAccents = new Set<WidgetCatalogAccent>([
  'blue',
  'indigo',
  'violet',
  'pink',
  'orange',
  'yellow',
  'green',
  'teal',
  'slate',
]);

export function assertJson(value: unknown, depth = 0): void {
  if (depth > 20) throw new Error('Component data is nested too deeply.');
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return;
  if (typeof value === 'number' && Number.isFinite(value)) return;
  if (Array.isArray(value)) {
    value.forEach((entry) => assertJson(entry, depth + 1));
    return;
  }
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    Object.values(value).forEach((entry) => assertJson(entry, depth + 1));
    return;
  }
  throw new Error('Component data must be JSON.');
}

function parseConfig(definition: AnyWidgetDefinition, value: unknown): unknown {
  assertJson(value);
  if (new TextEncoder().encode(JSON.stringify(value)).length > 32_768)
    throw new Error('Component configuration is too large.');
  const parsed = definition.config.parse(structuredClone(value));
  assertJson(parsed);
  return parsed;
}

/** Keep synchronous loader failures inside the same rejection path as import failures. */
function invokeLoader<T>(load: () => Promise<T>): Promise<T> {
  try {
    return Promise.resolve(load());
  } catch (error) {
    return Promise.reject(error);
  }
}

export type ResolvedWidget =
  | {
      status: 'ready';
      definition: AnyWidgetDefinition;
      size: WidgetSize;
      instance: WidgetInstance;
    }
  | { status: 'unavailable'; reason: string };

/** Owns code registration and load lifetimes, never business records or layout. */
export class ComponentRegistry {
  private modules = new Map<string, ComponentModule>();
  private listeners = new Set<() => void>();
  private version = 0;
  private generations = new Map<string, number>();
  private widgetLoads = new Map<string, Promise<AnyWidgetImplementation>>();
  private documentLoads = new Map<
    string,
    ReturnType<NonNullable<ComponentModule['document']>['load']>
  >();
  private projectionLoads = new Map<string, Promise<AnySidebarProjection>>();

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  getVersion = () => this.version;
  versionOf = (id: string) => this.generations.get(id) ?? 0;
  private changed() {
    this.version += 1;
    this.listeners.forEach((listener) => {
      try {
        listener();
      } catch (error) {
        console.error('Component subscriber failed', error);
      }
    });
  }
  list() {
    return [...this.modules.values()];
  }
  get(id: string) {
    return this.modules.get(id);
  }
  widgets() {
    return this.list().flatMap((module) => (module.widget ? [module.widget] : []));
  }
  getWidget(type: string) {
    return this.get(type)?.widget;
  }

  register(module: ComponentModule): () => void {
    if (!identifier.test(module.id) || this.modules.has(module.id))
      throw new Error(`Duplicate or invalid component: ${module.id}`);
    if (module.widget) {
      const definition = module.widget;
      if (definition.type !== module.id || definition.apiVersion !== 1 || !definition.sizes.length)
        throw new Error('Invalid widget definition.');
      if (definition.catalog !== undefined) {
        const catalog = definition.catalog;
        const description = catalog?.description;
        if (
          !catalog ||
          typeof catalog !== 'object' ||
          Array.isArray(catalog) ||
          !description ||
          typeof description !== 'object' ||
          Array.isArray(description) ||
          typeof description['zh-CN'] !== 'string' ||
          !description['zh-CN'].trim() ||
          typeof description.en !== 'string' ||
          !description.en.trim() ||
          !catalogAccents.has(catalog.accent)
        )
          throw new Error('Invalid widget catalog metadata.');
      }
      const seen = new Set<string>();
      const geometries = new Set<string>();
      for (const size of definition.sizes) {
        const geometry = `${size.columns}x${size.rows}`;
        if (
          !sizeIdentifier.test(size.id) ||
          seen.has(size.id) ||
          geometries.has(geometry) ||
          !Number.isInteger(size.columns) ||
          !Number.isInteger(size.rows) ||
          size.columns < 1 ||
          size.columns > GRID_COLUMNS ||
          size.rows < 1 ||
          size.rows > GRID_ROWS
        )
          throw new Error('Invalid component size.');
        seen.add(size.id);
        geometries.add(geometry);
      }
      if (!definition.sizes.some((size) => size.columns === 1 && size.rows === 1))
        throw new Error('A widget must provide a 1×1 base size.');
      if (
        !seen.has(definition.defaultSizeId) ||
        !Number.isSafeInteger(definition.config.version) ||
        definition.config.version < 1
      )
        throw new Error('Invalid default size or config version.');
      if (
        definition.multiplicity.mode === 'multiple' &&
        definition.multiplicity.maxInstances !== undefined &&
        (!Number.isSafeInteger(definition.multiplicity.maxInstances) ||
          definition.multiplicity.maxInstances < 1)
      )
        throw new Error('Invalid component instance limit.');
      parseConfig(definition, definition.config.createDefault());
      const binding = definition.sidebar;
      if (binding.mode === 'view' && (!module.sidebar || module.sidebar.id !== binding.viewId))
        throw new Error('A linked widget must provide its interactive sidebar view.');
      if (
        binding.mode === 'list' &&
        (!module.sidebar ||
          module.sidebar.id !== binding.viewId ||
          !module.projections?.some((projection) => projection.id === binding.projectionId))
      )
        throw new Error('A linked widget must provide its sidebar and list projection.');
    }
    if (
      module.sidebar &&
      (!/^[a-z][a-z0-9-]{0,63}$/.test(module.sidebar.id) ||
        this.list().some((entry) => entry.sidebar?.id === module.sidebar!.id))
    )
      throw new Error('Duplicate or invalid sidebar view.');
    const projectionIds = new Set<string>();
    for (const projection of module.projections ?? []) {
      if (
        !identifier.test(projection.id) ||
        projectionIds.has(projection.id) ||
        this.list().some((entry) => entry.projections?.some((value) => value.id === projection.id))
      )
        throw new Error('Duplicate or invalid sidebar projection.');
      projectionIds.add(projection.id);
    }
    this.modules.set(module.id, module);
    const generation = this.version + 1;
    this.generations.set(module.id, generation);
    this.changed();
    return () => {
      if (this.versionOf(module.id) === generation) this.unregister(module.id);
    };
  }

  unregister(id: string): void {
    const module = this.modules.get(id);
    if (!module) return;
    this.modules.delete(id);
    this.generations.delete(id);
    this.widgetLoads.delete(id);
    this.documentLoads.delete(id);
    module.projections?.forEach((projection) => this.projectionLoads.delete(projection.id));
    this.changed();
  }

  resolve(instance: WidgetInstance): ResolvedWidget {
    const definition = this.getWidget(instance.componentType);
    if (!definition)
      return { status: 'unavailable', reason: '组件未注册或已停用 / Component unavailable' };
    const size = definition.sizes.find((entry) => entry.id === instance.sizeId);
    if (!size) return { status: 'unavailable', reason: '组件尺寸不可用 / Size unavailable' };
    if (instance.configVersion !== definition.config.version)
      return {
        status: 'unavailable',
        reason: '组件配置版本不受支持 / Unsupported configuration version',
      };
    try {
      return {
        status: 'ready',
        definition,
        size,
        instance: { ...instance, config: parseConfig(definition, instance.config) },
      };
    } catch (error) {
      return {
        status: 'unavailable',
        reason: error instanceof Error ? error.message : 'Invalid configuration',
      };
    }
  }

  validateWorkbench = (state: WorkbenchState): WorkbenchState => {
    const counts = new Map<string, number>();
    const layout = new Map(state.layout.map((placement) => [placement.instanceId, placement]));
    const instances = state.instances.map((instance) => {
      const definition = this.getWidget(instance.componentType);
      if (!definition) return structuredClone(instance);
      const count = (counts.get(instance.componentType) ?? 0) + 1;
      counts.set(instance.componentType, count);
      const limit =
        definition.multiplicity.mode === 'single' ? 1 : definition.multiplicity.maxInstances;
      if (limit !== undefined && count > limit) throw new Error('此组件已达到实例数量上限。');
      const resolved = this.resolve(instance);
      if (resolved.status !== 'ready') throw new Error(resolved.reason);
      const placement = layout.get(instance.instanceId);
      if (
        !placement ||
        placement.width !== resolved.size.columns ||
        placement.height !== resolved.size.rows
      )
        throw new Error('组件占位与所选尺寸不一致。');
      return structuredClone(resolved.instance);
    });
    return {
      gridVersion: GRID_VERSION,
      revision: state.revision,
      instances,
      layout: structuredClone(state.layout),
    };
  };

  /** Retired size IDs retain matching geometry, or shrink safely to the required 1×1 size. */
  reconcileWorkbenchSizes = (state: WorkbenchState): WorkbenchState => {
    const placements = new Map(state.layout.map((item) => [item.instanceId, item]));
    let changed = false;
    const instances = state.instances.map((instance) => {
      const definition = this.getWidget(instance.componentType);
      if (
        !definition ||
        instance.configVersion !== definition.config.version ||
        definition.sizes.some((size) => size.id === instance.sizeId)
      )
        return instance;
      const previous = placements.get(instance.instanceId);
      if (!previous) return instance;
      const size =
        definition.sizes.find(
          (size) => size.columns === previous.width && size.rows === previous.height,
        ) ?? definition.sizes.find((size) => size.columns === 1 && size.rows === 1)!;
      placements.set(instance.instanceId, { ...previous, width: size.columns, height: size.rows });
      changed = true;
      return { ...instance, sizeId: size.id, revision: instance.revision + 1 };
    });
    return changed
      ? {
          ...state,
          revision: state.revision + 1,
          instances,
          layout: state.layout.map((item) => placements.get(item.instanceId)!),
        }
      : state;
  };

  getDefaultWorkbench = (): WorkbenchState => {
    const instances: WidgetInstance[] = [],
      layout: WorkbenchState['layout'][number][] = [];
    for (const definition of this.widgets()) {
      if (!definition.defaultPlacement) continue;
      const size = definition.sizes.find((entry) => entry.id === definition.defaultSizeId)!;
      const instanceId = `default-${definition.type}`;
      instances.push({
        instanceId,
        componentType: definition.type,
        sizeId: size.id,
        configVersion: definition.config.version,
        revision: 0,
        config: parseConfig(definition, definition.config.createDefault()),
      });
      layout.push({
        instanceId,
        ...definition.defaultPlacement,
        width: size.columns,
        height: size.rows,
      });
    }
    return { gridVersion: GRID_VERSION, revision: 0, instances, layout };
  };

  loadWidget(type: string): Promise<AnyWidgetImplementation> {
    const module = this.get(type);
    if (!module?.widget) return Promise.reject(new Error('Component unavailable.'));
    let pending = this.widgetLoads.get(type);
    if (!pending) {
      const generation = this.versionOf(type);
      pending = invokeLoader(() => module.widget!.load())
        .then((implementation) => {
          if (this.versionOf(type) !== generation)
            throw new Error('Component was unplugged while loading.');
          return implementation;
        })
        .catch((error) => {
          if (this.widgetLoads.get(type) === pending) this.widgetLoads.delete(type);
          throw error;
        });
      this.widgetLoads.set(type, pending);
    }
    return pending;
  }

  loadDocument(type: string) {
    const module = this.get(type);
    if (!module?.document) return Promise.reject(new Error('Component document unavailable.'));
    let pending = this.documentLoads.get(type);
    if (!pending) {
      const generation = this.versionOf(type);
      pending = invokeLoader(() => module.document!.load())
        .then((implementation) => {
          if (this.versionOf(type) !== generation)
            throw new Error('Component document was unplugged.');
          return implementation;
        })
        .catch((error) => {
          if (this.documentLoads.get(type) === pending) this.documentLoads.delete(type);
          throw error;
        });
      this.documentLoads.set(type, pending);
    }
    return pending;
  }

  loadProjection(id: string): Promise<AnySidebarProjection> {
    const module = this.list().find((entry) =>
      entry.projections?.some((projection) => projection.id === id),
    );
    const projection = module?.projections?.find((entry) => entry.id === id);
    if (!module || !projection)
      return Promise.reject(new Error('Component projection unavailable.'));
    let pending = this.projectionLoads.get(id);
    if (!pending) {
      const generation = this.versionOf(module.id);
      pending = invokeLoader(() => projection.load())
        .then((value) => {
          if (this.versionOf(module.id) !== generation || value.id !== id)
            throw new Error('Component projection changed.');
          return value;
        })
        .catch((error) => {
          if (this.projectionLoads.get(id) === pending) this.projectionLoads.delete(id);
          throw error;
        });
      this.projectionLoads.set(id, pending);
    }
    return pending;
  }
}
