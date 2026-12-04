import { beforeEach, describe, expect, it, vi } from 'vitest';
const calls = vi.hoisted(() => ({
  panel: vi.fn(async (_id: string, _params: Record<string, unknown>) => {}),
  publish: vi.fn(async (_id: string, _params: Record<string, unknown>) => {}),
  workspace: vi.fn(async (_route: unknown) => {}),
  navigate: vi.fn((_route: unknown) => {}),
}));
vi.mock('../src/platform/browser', () => ({
  openSidebarView: calls.panel,
  publishSidebarView: calls.publish,
}));
vi.mock('../src/platform/workspace', () => ({ openWorkspace: calls.workspace }));
vi.mock('../src/workspace/navigation', () => ({ navigateWorkspace: calls.navigate }));
import {
  cancelPendingTodosNavigation,
  navigateTodos,
  openTodosFromWidget,
  openTodosWorkspace,
  openTodosSidebar,
  todosRoute,
} from '../src/widgets/todos/navigation';
beforeEach(() => {
  vi.clearAllMocks();
  cancelPendingTodosNavigation();
  calls.publish.mockResolvedValue(undefined);
});
function deferred() {
  let resolve!: () => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<void>((accept, fail) => {
    resolve = accept;
    reject = fail;
  });
  return { promise, resolve, reject };
}
describe('todo routes carry scope references rather than task data', () => {
  it('opens the native sidebar inside the card gesture before same-tab navigation', async () => {
    const pending = openTodosFromWidget('source', 'task-a');
    expect(calls.panel).toHaveBeenCalledOnce();
    expect(calls.navigate).toHaveBeenCalledOnce();
    expect(calls.panel.mock.invocationCallOrder[0]!).toBeLessThan(
      calls.navigate.mock.invocationCallOrder[0]!,
    );
    expect(calls.panel).toHaveBeenCalledWith(
      'todos',
      expect.objectContaining({
        widget: { version: 1, sourceInstanceId: 'source', selectedItemId: 'task-a' },
      }),
    );
    expect(calls.navigate).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'component', componentType: 'todos', itemId: 'task-a' }),
    );
    await pending;
  });
  it('preserves a sidebar token and source for task selection, and opens creation without a task ID', async () => {
    await openTodosWorkspace('task-b', { token: 'link-token', sourceInstanceId: 'source' });
    expect(calls.workspace).toHaveBeenCalledWith({
      kind: 'component',
      componentType: 'todos',
      itemId: 'task-b',
      sidebarLink: { token: 'link-token', sourceInstanceId: 'source' },
    });
    await openTodosWorkspace();
    expect(calls.workspace.mock.calls.at(-1)![0]).toMatchObject({
      kind: 'new-component',
      componentType: 'todos',
    });
    expect(calls.publish.mock.calls.at(-1)![1]).not.toHaveProperty('widget');
    expect(JSON.stringify(calls.publish.mock.calls)).not.toContain('description');
  });
  it('routes smart views and lists with stable references while preserving their source and token', () => {
    const link = { token: 'session-token', sourceInstanceId: 'source' };
    for (const itemId of [
      'view-my-day',
      'view-important',
      'view-planned',
      'view-all',
      'view-completed',
      'list-list-uuid',
    ]) {
      expect(todosRoute(itemId, link)).toEqual({
        kind: 'component',
        componentType: 'todos',
        itemId,
        sidebarLink: link,
      });
    }
    expect(todosRoute('task-moved', { token: 'new-session' }).sidebarLink).toEqual({
      token: 'new-session',
    });
  });
  it('reopens only the real native sidebar from a workspace gesture', async () => {
    await openTodosSidebar('view-my-day', { token: 'session', sourceInstanceId: 'source' });
    expect(calls.panel).toHaveBeenCalledWith(
      'todos',
      expect.objectContaining({
        widget: { version: 1, sourceInstanceId: 'source', selectedItemId: 'view-my-day' },
      }),
    );
    expect(calls.workspace).not.toHaveBeenCalled();
    expect(calls.navigate).not.toHaveBeenCalled();
  });
});

describe('todo pending navigation ownership', () => {
  it.each(['older-first', 'newer-first'])(
    'only opens the latest request when publishes finish %s',
    async (order) => {
      const first = deferred(),
        second = deferred();
      calls.publish.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
      const oldOpening = openTodosWorkspace('view-important', { token: 'sidebar-session' });
      const currentOpening = openTodosWorkspace('view-planned', { token: 'sidebar-session' });
      if (order === 'older-first') {
        first.resolve();
        await oldOpening;
        expect(calls.workspace).not.toHaveBeenCalled();
        second.resolve();
        await currentOpening;
      } else {
        second.resolve();
        await currentOpening;
        first.resolve();
        await oldOpening;
      }
      expect(calls.workspace).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ itemId: 'view-planned' }),
      );
    },
  );

  it('does not reopen an older request if the latest publish fails', async () => {
    const first = deferred(),
      second = deferred();
    calls.publish.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const oldOpening = openTodosWorkspace('task-old');
    const currentOpening = openTodosWorkspace('task-current');
    second.reject(new Error('publish failed'));
    await expect(currentOpening).rejects.toThrow('publish failed');
    first.resolve();
    await oldOpening;
    expect(calls.workspace).not.toHaveBeenCalled();
  });

  it('lets a local back-to-list navigation retire an older cross-page open', async () => {
    const publish = deferred();
    calls.publish.mockReturnValueOnce(publish.promise);
    const oldOpening = openTodosWorkspace('task-old', { token: 'session' });
    navigateTodos('view-my-day', { token: 'session' });
    publish.resolve();
    await oldOpening;
    expect(calls.navigate).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ itemId: 'view-my-day' }),
    );
    expect(calls.workspace).not.toHaveBeenCalled();
  });

  it.each(['widget', 'sidebar'] as const)(
    'does not let an older publish override a direct %s action',
    async (action) => {
      const publish = deferred();
      calls.publish.mockReturnValueOnce(publish.promise);
      const oldOpening = openTodosWorkspace('task-old');
      if (action === 'widget') await openTodosFromWidget('new-source', 'task-current');
      else await openTodosSidebar('view-all', { token: 'new-session' });
      publish.resolve();
      await oldOpening;
      expect(calls.panel).toHaveBeenCalledOnce();
      expect(calls.workspace).not.toHaveBeenCalled();
    },
  );

  it('retires pending work on sidebar context cleanup while allowing a later new activation', async () => {
    const publish = deferred();
    calls.publish.mockReturnValueOnce(publish.promise);
    const oldOpening = openTodosWorkspace('task-old', { token: 'old-source' });
    cancelPendingTodosNavigation();
    publish.resolve();
    await oldOpening;
    expect(calls.workspace).not.toHaveBeenCalled();
    await openTodosWorkspace('view-all', { token: 'new-source' });
    expect(calls.workspace).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ itemId: 'view-all' }),
    );
  });
});
