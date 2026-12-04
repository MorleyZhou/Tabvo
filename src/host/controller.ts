import type { SidebarComponent, ViewContext, ViewLoader, ViewParams } from './types';

export type SidebarEntry = { readonly id: string; readonly params?: ViewParams };
type Registration = { readonly generation: number; readonly load: ViewLoader };

export class ViewRegistry {
  private loaders = new Map<string, Registration>();
  private generation = 0;

  register(id: string, load: ViewLoader): () => void {
    if (!/^[a-z][a-z0-9-]{0,63}$/.test(id) || this.loaders.has(id))
      throw new Error(`Duplicate view or invalid id: ${id}`);
    const entry = { generation: ++this.generation, load };
    this.loaders.set(id, entry);
    return () => {
      if (this.loaders.get(id) === entry) this.unregister(id);
    };
  }
  unregister(id: string): void {
    this.loaders.delete(id);
  }
  has(id: string): boolean {
    return this.loaders.has(id);
  }
  ids(): string[] {
    return [...this.loaders.keys()];
  }
  versionOf(id: string): number {
    return this.loaders.get(id)?.generation ?? 0;
  }
  async load(id: string): Promise<SidebarComponent> {
    const entry = this.loaders.get(id);
    if (!entry) throw new Error(`Unknown view: ${id}`);
    const view = await entry.load();
    if (this.loaders.get(id) !== entry) throw new Error(`View was unplugged while loading: ${id}`);
    if (view.id !== id) throw new Error(`View id mismatch: ${id}`);
    return view;
  }
}

/** Loads serialize navigation; lifecycle work remains interruptible by clear/dispose. */
export class SidebarController {
  private stack: SidebarEntry[] = [];
  private active: SidebarComponent | null = null;
  private activeGeneration = 0;
  private current: SidebarEntry | null = null;
  private pending: SidebarEntry | null = null;
  private queue: Promise<void> = Promise.resolve();
  private lifecycle: Promise<void> = Promise.resolve();
  private epoch = 0;
  private disposed = false;

  constructor(
    private registry: ViewRegistry,
    private container: HTMLElement,
    private ctx: ViewContext,
    private onChange: (view: SidebarComponent) => void,
    private onError: (error: unknown) => void,
    private getDefault: () => string | undefined = () => registry.ids()[0],
  ) {}

  get currentEntry(): SidebarEntry | null {
    return this.current;
  }
  get pendingEntry(): SidebarEntry | null {
    return this.pending;
  }
  openView(id: string, params?: ViewParams): Promise<void> {
    return this.schedule({ id, params }, false);
  }
  goBack(): Promise<void> {
    return this.schedule(null, true);
  }
  reset(): Promise<void> {
    const id = this.getDefault();
    return id ? this.schedule({ id }, false, true) : this.clear();
  }

  /** Cancels pending navigation and releases this view without opening another one. */
  clear(): Promise<void> {
    this.epoch += 1;
    this.stack = [];
    this.current = null;
    this.pending = null;
    this.queue = this.inLifecycle(() => this.cleanup()).catch((error) => this.report(error));
    return this.queue;
  }

  private isCurrent(epoch: number): boolean {
    return !this.disposed && epoch === this.epoch;
  }
  private registered(id: string, generation: number): boolean {
    return generation !== 0 && this.registry.versionOf(id) === generation;
  }
  private report(error: unknown): void {
    this.onError(error);
  }
  private inLifecycle(operation: () => Promise<void>): Promise<void> {
    const pending = this.lifecycle.then(operation);
    this.lifecycle = pending.catch(() => undefined);
    return pending;
  }
  private schedule(entry: SidebarEntry | null, back: boolean, reset = false): Promise<void> {
    const epoch = this.epoch;
    let attempted: SidebarEntry | null = null;
    this.queue = this.queue
      .then(async () => {
        if (!this.isCurrent(epoch)) return;
        let backIndex = this.stack.length - 1;
        while (backIndex >= 0 && !this.registry.has(this.stack[backIndex]!.id)) backIndex -= 1;
        const fallback = this.getDefault();
        const target = back
          ? (this.stack[backIndex] ?? (fallback ? { id: fallback } : null))
          : entry;
        attempted = target;
        this.pending = target;
        if (!target) {
          this.stack = [];
          this.current = null;
          await this.inLifecycle(() => this.cleanup());
          return;
        }
        const generation = this.registry.versionOf(target.id);
        if (
          this.active &&
          this.current?.id === target.id &&
          this.activeGeneration === generation &&
          this.registered(target.id, generation)
        ) {
          await this.inLifecycle(async () => {
            if (!this.isCurrent(epoch)) return;
            if (!this.registered(target.id, generation)) {
              this.current = null;
              await this.cleanup();
              throw new Error(`View was unplugged before activation: ${target.id}`);
            }
            const view = this.active!;
            try {
              // Parameter navigation keeps the mounted root and its local UI state.
              await view.onActivate(target.params);
            } catch (error) {
              // A parameter error leaves the last successful entry available for retry.
              if (!this.isCurrent(epoch) || !this.registered(target.id, generation)) {
                this.current = null;
                await this.cleanup();
              }
              throw error;
            }
            if (!this.isCurrent(epoch) || !this.registered(target.id, generation)) {
              this.current = null;
              await this.cleanup();
              return;
            }
            if (reset) this.stack = [];
            else if (back) this.stack = this.stack.slice(0, Math.max(0, backIndex));
            this.current = target;
            this.onChange(view);
          });
          return;
        }
        // A failed loader keeps the current view and its return stack intact.
        const view = await this.registry.load(target.id);
        if (!this.isCurrent(epoch)) return;
        if (!this.registered(target.id, generation))
          throw new Error(`View was unplugged while loading: ${target.id}`);
        await this.inLifecycle(async () => {
          if (!this.isCurrent(epoch)) return;
          if (!this.registered(target.id, generation))
            throw new Error(`View was unplugged before mounting: ${target.id}`);
          if (reset) this.stack = [];
          else if (back) this.stack = this.stack.slice(0, Math.max(0, backIndex));
          else if (this.current && this.current.id !== target.id) this.stack.push(this.current);
          this.current = null;
          await this.cleanup();
          if (!this.isCurrent(epoch)) return;
          if (!this.registered(target.id, generation))
            throw new Error(`View was unplugged before mounting: ${target.id}`);
          this.active = view;
          this.activeGeneration = generation;
          try {
            await view.mount(this.container, this.ctx);
            if (!this.isCurrent(epoch) || !this.registered(target.id, generation)) {
              await this.cleanup();
              return;
            }
            await view.onActivate(target.params);
            if (!this.isCurrent(epoch) || !this.registered(target.id, generation)) {
              await this.cleanup();
              return;
            }
            this.current = target;
            this.onChange(view);
          } catch (error) {
            await this.cleanup();
            this.current = null;
            throw error;
          }
        });
      })
      .catch((error) => {
        if (this.isCurrent(epoch)) this.report(error);
      })
      .finally(() => {
        if (this.pending === attempted) this.pending = null;
      });
    return this.queue;
  }

  private async cleanup(): Promise<void> {
    const view = this.active;
    this.active = null;
    this.activeGeneration = 0;
    if (!view) return;
    try {
      await view.onDeactivate();
    } finally {
      try {
        await view.unmount();
      } finally {
        this.container.replaceChildren();
      }
    }
  }
  dispose(): Promise<void> {
    this.disposed = true;
    return this.clear();
  }
}
