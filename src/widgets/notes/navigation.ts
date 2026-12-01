import { openWorkspace } from '../../platform/workspace';
import type {
  ComponentDocumentRoute,
  WidgetDocumentSidebarLink,
} from '../../widget-system/contract';
import { openSidebarView, publishSidebarView } from '../../platform/browser';
import { workspaceSidebarParams } from '../../platform/workspace-link';
import { navigateWorkspace } from '../../workspace/navigation';
import { NOTES_TYPE, NOTES_VIEW_ID } from './config';

/** Note-specific destinations remain inside the notes component module. */
export function openWorkspaceNote(
  itemId?: string,
  previousLink?: WidgetDocumentSidebarLink,
): Promise<void> {
  const sidebarLink: WidgetDocumentSidebarLink = {
    token: itemId && previousLink ? previousLink.token : crypto.randomUUID(),
    ...(previousLink?.sourceInstanceId ? { sourceInstanceId: previousLink.sourceInstanceId } : {}),
  };
  const route: ComponentDocumentRoute =
    itemId === undefined
      ? { kind: 'new-component', componentType: NOTES_TYPE, sidebarLink }
      : { kind: 'component', componentType: NOTES_TYPE, itemId, sidebarLink };
  return publishSidebarView(NOTES_VIEW_ID, workspaceSidebarParams(route, 'attach')).then(() =>
    openWorkspace(route),
  );
}

/** Called directly by the card so native panel.open keeps the click's user gesture. */
export function openWorkspaceNoteFromWidget(sourceInstanceId: string): Promise<void> {
  const route: ComponentDocumentRoute = {
    kind: 'new-component',
    componentType: NOTES_TYPE,
    sidebarLink: { token: crypto.randomUUID(), sourceInstanceId },
  };
  const opening = openSidebarView(NOTES_VIEW_ID, workspaceSidebarParams(route, 'attach'));
  navigateWorkspace(route);
  return opening;
}
