import { beforeEach, describe, expect, it, vi } from 'vitest';
const mock = vi.hoisted(() => ({
  openSidebar: vi.fn(async (_id: string, _params: Record<string, unknown>) => undefined),
  publishSidebar: vi.fn(async (_id: string, _params: Record<string, unknown>) => undefined),
  openWorkspace: vi.fn(async (_route: unknown) => undefined),
  navigate: vi.fn((_route: unknown) => undefined),
}));
vi.mock('../src/platform/browser', () => ({
  openSidebarView: mock.openSidebar,
  publishSidebarView: mock.publishSidebar,
}));
vi.mock('../src/platform/workspace', () => ({ openWorkspace: mock.openWorkspace }));
vi.mock('../src/workspace/navigation', () => ({ navigateWorkspace: mock.navigate }));
import {
  openWorkspaceNote,
  openWorkspaceNoteDraft,
  openWorkspaceNoteFromWidget,
} from '../src/widgets/notes/navigation';

beforeEach(() => {
  vi.clearAllMocks();
  mock.publishSidebar.mockResolvedValue(undefined);
});

describe('notes workspace entry points', () => {
  it('requests the native panel directly in the card click and enters a blank linked draft in the same tab', async () => {
    const opening = openWorkspaceNoteFromWidget('default-notes');
    expect(mock.openSidebar).toHaveBeenCalledOnce();
    expect(mock.navigate).toHaveBeenCalledOnce();
    expect(mock.openSidebar.mock.invocationCallOrder[0]!).toBeLessThan(
      mock.navigate.mock.invocationCallOrder[0]!,
    );
    const route = mock.navigate.mock.calls[0]![0];
    expect(route).toMatchObject({
      kind: 'new-component',
      componentType: 'notes',
      sidebarLink: { sourceInstanceId: 'default-notes' },
    });
    expect(mock.openSidebar).toHaveBeenCalledWith(
      'notes',
      expect.objectContaining({ widget: { version: 1, sourceInstanceId: 'default-notes' } }),
    );
    expect(mock.openWorkspace).not.toHaveBeenCalled();
    await opening;
  });
  it('selects existing notes from the sidebar with their link and source intact', async () => {
    await openWorkspaceNote('note-a', { token: 'same-link', sourceInstanceId: 'source' });
    expect(mock.publishSidebar).toHaveBeenCalledWith(
      'notes',
      expect.objectContaining({
        widget: { version: 1, sourceInstanceId: 'source', selectedItemId: 'note-a' },
      }),
    );
    expect(mock.openWorkspace).toHaveBeenCalledWith({
      kind: 'component',
      componentType: 'notes',
      itemId: 'note-a',
      sidebarLink: { token: 'same-link', sourceInstanceId: 'source' },
    });
    expect(mock.openSidebar).not.toHaveBeenCalled();
  });
  it('opens a global list note with a fresh link before activating the workspace', async () => {
    await openWorkspaceNote('note-a');
    expect(mock.openWorkspace).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'component',
        itemId: 'note-a',
        sidebarLink: expect.objectContaining({
          token: expect.any(String),
        }),
      }),
    );
    expect(mock.publishSidebar.mock.calls[0]![1]).not.toHaveProperty('widget');
    expect(mock.publishSidebar.mock.invocationCallOrder[0]!).toBeLessThan(
      mock.openWorkspace.mock.invocationCallOrder[0]!,
    );
    expect(mock.openSidebar).not.toHaveBeenCalled();
  });
  it('starts a fresh draft from the sidebar and keeps its source filter', async () => {
    await openWorkspaceNoteDraft({ token: 'current-note', sourceInstanceId: 'filtered-notes' });
    const first = mock.openWorkspace.mock.calls[0]![0];
    expect(first).toMatchObject({
      kind: 'new-component',
      componentType: 'notes',
      sidebarLink: { token: expect.any(String), sourceInstanceId: 'filtered-notes' },
    });
    expect(first).not.toHaveProperty('itemId');
    expect(first).not.toHaveProperty('sidebarLink.token', 'current-note');
    expect(mock.publishSidebar).toHaveBeenCalledWith(
      'notes',
      expect.objectContaining({
        workspaceLink: expect.objectContaining({ mode: 'attach' }),
        widget: { version: 1, sourceInstanceId: 'filtered-notes' },
      }),
    );
    expect(mock.publishSidebar.mock.invocationCallOrder[0]!).toBeLessThan(
      mock.openWorkspace.mock.invocationCallOrder[0]!,
    );
    await openWorkspaceNoteDraft({ token: 'current-note', sourceInstanceId: 'filtered-notes' });
    const second = mock.openWorkspace.mock.calls[1]![0];
    expect(second).not.toEqual(first);
    expect(mock.openSidebar).not.toHaveBeenCalled();
    expect(mock.navigate).not.toHaveBeenCalled();
  });
  it('starts an unfiltered draft from the global sidebar list', async () => {
    await openWorkspaceNoteDraft();
    expect(mock.openWorkspace).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'new-component', componentType: 'notes' }),
    );
    expect(mock.publishSidebar.mock.calls[0]![1]).not.toHaveProperty('widget');
    expect(mock.publishSidebar.mock.calls[0]![1]).not.toHaveProperty(
      'workspaceLink.selectedItemId',
    );
  });
  it('keeps the workspace unchanged if the new draft attachment fails', async () => {
    mock.publishSidebar.mockRejectedValueOnce(new Error('storage unavailable'));
    await expect(openWorkspaceNoteDraft()).rejects.toThrow('storage unavailable');
    expect(mock.openWorkspace).not.toHaveBeenCalled();
  });
  it('does not activate a different workspace if the sidebar attachment could not be published', async () => {
    mock.publishSidebar.mockRejectedValueOnce(new Error('storage unavailable'));
    await expect(openWorkspaceNote('note-a')).rejects.toThrow('storage unavailable');
    expect(mock.openWorkspace).not.toHaveBeenCalled();
  });
});
