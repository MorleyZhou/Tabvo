import { openWorkspace } from '../../platform/workspace';
import { navigateWorkspace } from '../../workspace/navigation';
import { openSidebarView, publishSidebarView } from '../../platform/browser';
import { workspaceSidebarParams } from '../../platform/workspace-link';
import type {
  ComponentDocumentRoute,
  WidgetDocumentSidebarLink,
} from '../../widget-system/contract';
import { TEXT_TOOLS_TYPE, TEXT_TOOLS_VIEW_ID, isTextToolId, type TextToolId } from './config';

let latestOpening = 0;

export function cancelTextToolOpenings(): void {
  latestOpening += 1;
}

export function textToolRoute(
  tool: TextToolId,
  link?: WidgetDocumentSidebarLink,
): ComponentDocumentRoute {
  if (!isTextToolId(tool)) throw new Error('无效的文本工具。');
  return {
    kind: 'component',
    componentType: TEXT_TOOLS_TYPE,
    itemId: tool,
    sidebarLink: {
      token: link?.token ?? crypto.randomUUID(),
      ...(link?.sourceInstanceId ? { sourceInstanceId: link.sourceInstanceId } : {}),
    },
  };
}

export function openTextToolFromWidget(instanceId: string, tool: TextToolId): Promise<void> {
  const route = textToolRoute(tool, { token: crypto.randomUUID(), sourceInstanceId: instanceId });
  cancelTextToolOpenings();
  const opening = openSidebarView(TEXT_TOOLS_VIEW_ID, workspaceSidebarParams(route, 'attach'));
  navigateWorkspace(route);
  return opening;
}

export function openTextTool(tool: TextToolId, link?: WidgetDocumentSidebarLink): Promise<void> {
  const route = textToolRoute(tool, link);
  const opening = ++latestOpening;
  return publishSidebarView(TEXT_TOOLS_VIEW_ID, workspaceSidebarParams(route, 'attach')).then(() =>
    opening === latestOpening ? openWorkspace(route) : undefined,
  );
}

export function showTextToolsSidebar(
  tool: TextToolId,
  link?: WidgetDocumentSidebarLink,
): Promise<void> {
  const route = textToolRoute(tool, link);
  cancelTextToolOpenings();
  const opening = openSidebarView(TEXT_TOOLS_VIEW_ID, workspaceSidebarParams(route, 'attach'));
  navigateWorkspace(route);
  return opening;
}

export function returnToWorkbench(): void {
  cancelTextToolOpenings();
  navigateWorkspace({ kind: 'home' });
}
