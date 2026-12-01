import type { ComponentRegistry } from '../widget-system/registry';
import type { ComponentModule } from '../widget-system/contract';
import { ViewRegistry } from './controller';

export type SidebarMetadata = NonNullable<ComponentModule['sidebar']> & {
  readonly moduleId: string;
  readonly generation: number;
};

export function sidebarEntries(catalog: ComponentRegistry): SidebarMetadata[] {
  return catalog
    .list()
    .flatMap((module) =>
      module.sidebar
        ? [{ ...module.sidebar, moduleId: module.id, generation: catalog.versionOf(module.id) }]
        : [],
    );
}

export function defaultSidebarId(catalog: ComponentRegistry): string | undefined {
  const entries = sidebarEntries(catalog);
  return (entries.find((entry) => entry.default) ?? entries[0])?.id;
}

/** Mirrors only sidebar registrations; it neither imports nor eagerly loads widget business UI. */
export class SidebarRegistryBridge {
  readonly registry = new ViewRegistry();
  private entries = new Map<string, SidebarMetadata>();

  constructor(private catalog: ComponentRegistry) {
    this.sync();
  }

  sync(): void {
    const next = new Map(sidebarEntries(this.catalog).map((entry) => [entry.id, entry]));
    for (const [id, previous] of this.entries) {
      const current = next.get(id);
      if (
        !current ||
        current.moduleId !== previous.moduleId ||
        current.generation !== previous.generation
      ) {
        this.registry.unregister(id);
        this.entries.delete(id);
      }
    }
    for (const [id, entry] of next) {
      if (this.entries.has(id)) continue;
      this.registry.register(id, entry.load);
      this.entries.set(id, entry);
    }
  }

  get(id: string): SidebarMetadata | undefined {
    return this.entries.get(id);
  }
  getDefault = (): string | undefined => defaultSidebarId(this.catalog);

  clear(): void {
    for (const id of this.entries.keys()) this.registry.unregister(id);
    this.entries.clear();
  }
}
