import { openWorkspace } from '../../platform/workspace';
import { openSidebarView, publishSidebarView } from '../../platform/browser';
import { workspaceSidebarParams } from '../../platform/workspace-link';
import { navigateWorkspace } from '../../workspace/navigation';
import type {
  ComponentDocumentRoute,
  WidgetDocumentSidebarLink,
} from '../../widget-system/contract';
import { TODOS_TYPE, TODOS_VIEW_ID } from './config';

let latestOpening = 0;
/** Retire older pending publishes; an already accepted workspace open is not interrupted. */
export function cancelPendingTodosNavigation(): void {
  latestOpening += 1;
}

export function todosRoute(
  itemId?: string,
  previous?: WidgetDocumentSidebarLink,
): ComponentDocumentRoute {
  return {
    ...(itemId ? { kind: 'component' as const, itemId } : { kind: 'new-component' as const }),
    componentType: TODOS_TYPE,
    sidebarLink: {
      token: previous?.token ?? crypto.randomUUID(),
      ...(previous?.sourceInstanceId ? { sourceInstanceId: previous.sourceInstanceId } : {}),
    },
  };
}
export function openTodosWorkspace(
  itemId?: string,
  link?: WidgetDocumentSidebarLink,
): Promise<void> {
  const route = todosRoute(itemId, link);
  const sequence = ++latestOpening;
  return publishSidebarView(TODOS_VIEW_ID, workspaceSidebarParams(route, 'attach')).then(() =>
    sequence === latestOpening ? openWorkspace(route) : undefined,
  );
}
export function openTodosFromWidget(sourceInstanceId: string, itemId?: string): Promise<void> {
  cancelPendingTodosNavigation();
  const route = todosRoute(itemId, { token: crypto.randomUUID(), sourceInstanceId });
  const opening = openSidebarView(TODOS_VIEW_ID, workspaceSidebarParams(route, 'attach'));
  navigateWorkspace(route);
  return opening;
}
export function navigateTodos(itemId?: string, link?: WidgetDocumentSidebarLink) {
  cancelPendingTodosNavigation();
  navigateWorkspace(todosRoute(itemId, link));
}
/** Reopen the native sidebar from a direct workspace gesture, without duplicating it in-page. */
export function openTodosSidebar(itemId?: string, link?: WidgetDocumentSidebarLink): Promise<void> {
  cancelPendingTodosNavigation();
  return openSidebarView(TODOS_VIEW_ID, workspaceSidebarParams(todosRoute(itemId, link), 'attach'));
}
