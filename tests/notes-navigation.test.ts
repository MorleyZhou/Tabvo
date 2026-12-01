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
import { openWorkspaceNote, openWorkspaceNoteFromWidget } from '../src/widgets/notes/navigation';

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
  it('starts a fresh blank draft from the link button and publishes attachment before activating the workspace', async () => {
    await openWorkspaceNote(undefined, { token: 'previous-draft', sourceInstanceId: 'source' });
    expect(mock.openWorkspace).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'new-component',
        sidebarLink: expect.objectContaining({
          sourceInstanceId: 'source',
          token: expect.not.stringMatching(/^previous-draft$/),
        }),
      }),
    );
    expect(mock.publishSidebar.mock.invocationCallOrder[0]!).toBeLessThan(
      mock.openWorkspace.mock.invocationCallOrder[0]!,
    );
    expect(mock.openSidebar).not.toHaveBeenCalled();
  });
  it('does not activate a different workspace if the sidebar attachment could not be published', async () => {
    mock.publishSidebar.mockRejectedValueOnce(new Error('storage unavailable'));
    await expect(openWorkspaceNote('note-a')).rejects.toThrow('storage unavailable');
    expect(mock.openWorkspace).not.toHaveBeenCalled();
  });
});
