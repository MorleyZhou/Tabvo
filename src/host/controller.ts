import type { SidebarComponent, ViewContext, ViewLoader, ViewParams } from './types';
type Entry = { id: string; params?: ViewParams };
export class ViewRegistry {
  private loaders = new Map<string, ViewLoader>();
  register(id: string, load: ViewLoader) {
    if (!id || this.loaders.has(id)) throw new Error(`Duplicate view: ${id}`);
    this.loaders.set(id, load);
  }
  async load(id: string) {
    const load = this.loaders.get(id);
    if (!load) throw new Error(`Unknown view: ${id}`);
    const view = await load();
    if (view.id !== id) throw new Error(`View id mismatch: ${id}`);
    return view;
  }
}
/** Serial transitions guarantee deactivate/unmount even when navigation is rapid. */
export class SidebarController {
  private stack: Entry[] = [];
  private active: SidebarComponent | null = null;
  private current: Entry | null = null;
  private queue = Promise.resolve();
  private disposed = false;
  constructor(
    private registry: ViewRegistry,
    private container: HTMLElement,
    private ctx: ViewContext,
    private onChange: (view: SidebarComponent) => void,
    private onError: (error: unknown) => void,
  ) {}
  openView(id: string, params?: ViewParams) {
    return this.schedule({ id, params }, false);
  }
  goBack() {
    return this.schedule(null, true);
  }
  reset() {
    return this.schedule({ id: 'favorites' }, false, true);
  }
  private schedule(entry: Entry | null, back: boolean, reset = false) {
    this.queue = this.queue
      .then(async () => {
        if (this.disposed) return;
        if (reset) {
          this.stack = [];
          this.current = null;
        }
        const target = back ? (this.stack[this.stack.length - 1] ?? { id: 'favorites' }) : entry!;
        // Load before unmount so a missing component leaves the current view intact.
        const view = await this.registry.load(target.id);
        if (this.disposed) return;
        if (back) this.stack.pop();
        if (!back && this.current && this.current.id !== target.id) this.stack.push(this.current);
        await this.cleanup();
        if (this.disposed) return;
        this.active = view;
        try {
          await view.mount(this.container, this.ctx);
          if (this.disposed) {
            await this.cleanup();
            return;
          }
          await view.onActivate(target.params);
          if (this.disposed) {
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
      })
      .catch(this.onError);
    return this.queue;
  }
  private async cleanup() {
    const view = this.active;
    this.active = null;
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
  dispose() {
    this.disposed = true;
    this.stack = [];
    this.queue = this.queue.then(() => this.cleanup()).catch(this.onError);
    return this.queue;
  }
}
