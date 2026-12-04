import { browser } from 'wxt/browser';
import { buildWorkspaceHash, readWorkspaceRoute, type WorkspaceApi } from './workspace';
import { readWorkspaceSidebarCommand, type WorkspaceSidebarTarget } from './workspace-link';

interface WorkspaceReturnRequest extends WorkspaceSidebarTarget {
  readonly type: 'tabvo:workspace-return';
  readonly windowId: number;
}

export interface WorkspaceReturnApi {
  runtime: Pick<WorkspaceApi['runtime'], 'id' | 'getURL' | 'sendMessage' | 'onMessage'>;
  tabs: Pick<WorkspaceApi['tabs'], 'getCurrent'>;
  windows: Pick<WorkspaceApi['windows'], 'getCurrent'>;
}

const nativeApi = () => browser as unknown as WorkspaceReturnApi;

function readReturnRequest(value: unknown): WorkspaceReturnRequest | undefined {
  if (!value || typeof value !== 'object') return;
  const request = value as WorkspaceReturnRequest;
  if (
    request.type !== 'tabvo:workspace-return' ||
    !Number.isInteger(request.windowId) ||
    request.windowId < 0 ||
    !readWorkspaceSidebarCommand({
      workspaceLink: {
        version: 1,
        mode: 'return',
        token: request.token,
        componentType: request.componentType,
        sourceInstanceId: request.sourceInstanceId,
        selectedItemId: request.selectedItemId,
      },
    })
  )
    return;
  return request;
}

/** Returns an existing linked document only; never creates or activates a tab. */
export async function returnLinkedWorkspace(
  target: WorkspaceSidebarTarget,
  api: WorkspaceReturnApi = nativeApi(),
): Promise<void> {
  const destination = { ...target };
  const { id: windowId } = await api.windows.getCurrent();
  const request = readReturnRequest({ type: 'tabvo:workspace-return', windowId, ...destination });
  if (!request) return;
  // No receiver is expected when the linked workbench was already closed.
  await api.runtime.sendMessage(request).catch(() => undefined);
}

export function registerWorkspaceReturn(
  page: Window,
  onError: (error: unknown) => void,
  api: WorkspaceReturnApi = nativeApi(),
): () => void {
  let stopped = false;
  const matches = (request: WorkspaceReturnRequest) => {
    const route = readWorkspaceRoute(page.location.hash);
    return (
      (route.kind === 'component' || route.kind === 'new-component') &&
      route.componentType === request.componentType &&
      route.sidebarLink?.token === request.token &&
      route.sidebarLink?.sourceInstanceId === request.sourceInstanceId &&
      (route.kind === 'component'
        ? route.itemId === request.selectedItemId
        : request.selectedItemId === undefined)
    );
  };
  const listener: Parameters<WorkspaceApi['runtime']['onMessage']['addListener']>[0] = (
    message,
    sender,
    sendResponse,
  ) => {
    if (
      stopped ||
      sender.id !== api.runtime.id ||
      sender.url !== api.runtime.getURL('/sidepanel.html')
    )
      return;
    const request = readReturnRequest(message);
    if (!request || !matches(request)) return;
    const requestedHash = page.location.hash;
    void api.tabs
      .getCurrent()
      .then((tab) => {
        // Recheck after the browser lookup so late requests cannot exit a new document.
        if (
          !stopped &&
          tab?.windowId === request.windowId &&
          page.location.hash === requestedHash &&
          matches(request)
        )
          page.location.hash = buildWorkspaceHash({ kind: 'home' });
      })
      .catch(onError)
      .finally(() => {
        try {
          sendResponse(undefined);
        } catch {
          // The initiating sidebar may have been closed.
        }
      });
    return true;
  };
  api.runtime.onMessage.addListener(listener);
  return () => {
    stopped = true;
    api.runtime.onMessage.removeListener(listener);
  };
}
