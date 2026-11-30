/** Fixed sidebar extension contract. Business services are private to each component. */
export interface ViewContext {
  readonly currentSpaceId: string;
  openView(id: string, params?: ViewParams): void;
  goBack(): void;
}
export type ViewParams = Readonly<Record<string, unknown>>;
export interface SidebarComponent {
  id: string;
  title: string;
  icon: string;
  mount(container: HTMLElement, ctx: ViewContext): void | Promise<void>;
  unmount(): void | Promise<void>;
  onActivate(params?: ViewParams): void | Promise<void>;
  onDeactivate(): void | Promise<void>;
}
export type ViewLoader = () => Promise<SidebarComponent>;
