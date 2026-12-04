import type { ComponentDocumentRoute } from '../widget-system/contract';
import type { WorkspaceRoute } from './workspace';

export interface WorkspaceSidebarCommand {
  readonly version: 1;
  readonly token: string;
  readonly mode: 'attach' | 'update' | 'return';
  readonly componentType: string;
  readonly sourceInstanceId?: string;
  readonly selectedItemId?: string;
}

export type WorkspaceSidebarTarget = Pick<
  WorkspaceSidebarCommand,
  'token' | 'componentType' | 'sourceInstanceId' | 'selectedItemId'
>;

export function readWorkspaceSidebarCommand(
  params: Readonly<Record<string, unknown>>,
): WorkspaceSidebarCommand | undefined {
  const raw = params.workspaceLink;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;
  const value = raw as Record<string, unknown>;
  if (
    value.version !== 1 ||
    typeof value.token !== 'string' ||
    !/^[A-Za-z0-9_-]{1,100}$/.test(value.token) ||
    !['attach', 'update', 'return'].includes(value.mode as string) ||
    typeof value.componentType !== 'string' ||
    !/^[a-z][a-z0-9.-]{0,63}$/.test(value.componentType) ||
    (value.sourceInstanceId !== undefined &&
      (typeof value.sourceInstanceId !== 'string' ||
        !/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(value.sourceInstanceId))) ||
    (value.selectedItemId !== undefined &&
      (typeof value.selectedItemId !== 'string' ||
        !/^[A-Za-z0-9_-]{1,100}$/.test(value.selectedItemId))) ||
    Object.keys(value).some(
      (key) =>
        ![
          'version',
          'token',
          'mode',
          'componentType',
          'sourceInstanceId',
          'selectedItemId',
        ].includes(key),
    )
  )
    return;
  return value as unknown as WorkspaceSidebarCommand;
}

export function workspaceSidebarParams(
  route: ComponentDocumentRoute,
  mode: WorkspaceSidebarCommand['mode'],
): Record<string, unknown> {
  if (!route.sidebarLink) throw new Error('Missing workspace sidebar link.');
  const command: WorkspaceSidebarCommand = {
    version: 1,
    ...route.sidebarLink,
    mode,
    componentType: route.componentType,
    ...(route.kind === 'component' ? { selectedItemId: route.itemId } : {}),
  };
  const params: Record<string, unknown> = { workspaceLink: command };
  if (route.sidebarLink.sourceInstanceId)
    params.widget = {
      version: 1,
      sourceInstanceId: route.sidebarLink.sourceInstanceId,
      ...(route.kind === 'component' ? { selectedItemId: route.itemId } : {}),
    };
  if (!readWorkspaceSidebarCommand(params)) throw new Error('Invalid workspace sidebar link.');
  return params;
}

/** Guards list updates; the sidebar's back action can also return its linked document. */
export class SidebarLinkGate {
  private token: string | undefined;
  private componentType: string | undefined;
  private currentTarget: WorkspaceSidebarTarget | undefined;
  private latest = -Infinity;
  private retired = new Map<string, number>();
  get linked() {
    return this.token !== undefined;
  }
  get target(): WorkspaceSidebarTarget | undefined {
    return this.currentTarget ? { ...this.currentTarget } : undefined;
  }
  detach() {
    if (this.token) this.retired.set(this.token, this.latest);
    this.token = undefined;
    this.componentType = undefined;
    this.currentTarget = undefined;
  }
  accept(
    params: Readonly<Record<string, unknown>>,
    createdAt = Date.now(),
  ): 'open' | 'return' | 'ignore' {
    if (!Number.isFinite(createdAt) || createdAt < this.latest) return 'ignore';
    if (!Object.hasOwn(params, 'workspaceLink')) {
      this.latest = createdAt;
      this.detach();
      return 'open';
    }
    const command = readWorkspaceSidebarCommand(params);
    if (!command) return 'ignore';
    if (command.mode === 'attach') {
      if ((this.retired.get(command.token) ?? -Infinity) >= createdAt) return 'ignore';
      this.latest = createdAt;
      if (this.token !== command.token) this.detach();
      this.token = command.token;
      this.componentType = command.componentType;
      this.currentTarget = this.commandTarget(command);
      for (const [token, timestamp] of this.retired)
        if (timestamp < createdAt - 15_000) this.retired.delete(token);
      return 'open';
    }
    if (command.token !== this.token || command.componentType !== this.componentType)
      return 'ignore';
    this.latest = createdAt;
    if (command.mode === 'return') {
      this.detach();
      return 'return';
    }
    this.currentTarget = this.commandTarget(command);
    return 'open';
  }
  private commandTarget(command: WorkspaceSidebarCommand): WorkspaceSidebarTarget {
    return {
      token: command.token,
      componentType: command.componentType,
      ...(command.sourceInstanceId ? { sourceInstanceId: command.sourceInstanceId } : {}),
      ...(command.selectedItemId ? { selectedItemId: command.selectedItemId } : {}),
    };
  }
}

/** Synchronizes routes, never opens the native panel outside a user gesture. */
export class WorkspaceSidebarLinkController {
  private active: { route: ComponentDocumentRoute; viewId: string; signature: string } | undefined;
  constructor(
    private resolveView: (componentType: string) => string | undefined,
    private publish: (viewId: string, params: Record<string, unknown>) => Promise<void>,
  ) {}
  navigate(route: WorkspaceRoute): Promise<void> {
    const next =
      (route.kind === 'component' || route.kind === 'new-component') && route.sidebarLink
        ? { route, viewId: this.resolveView(route.componentType), signature: JSON.stringify(route) }
        : undefined;
    if (!next?.viewId) return this.release();
    if (this.active?.signature === next.signature) return Promise.resolve();
    const previous = this.active;
    this.active = { ...next, viewId: next.viewId };
    const tasks: Promise<void>[] = [];
    if (previous && previous.route.sidebarLink!.token !== next.route.sidebarLink!.token)
      tasks.push(this.publish(previous.viewId, workspaceSidebarParams(previous.route, 'return')));
    tasks.push(
      this.publish(
        next.viewId,
        workspaceSidebarParams(
          next.route,
          previous?.route.sidebarLink?.token === next.route.sidebarLink!.token
            ? 'update'
            : 'attach',
        ),
      ),
    );
    return Promise.all(tasks).then(() => undefined);
  }
  release(): Promise<void> {
    const previous = this.active;
    this.active = undefined;
    return previous
      ? this.publish(previous.viewId, workspaceSidebarParams(previous.route, 'return'))
      : Promise.resolve();
  }
}
