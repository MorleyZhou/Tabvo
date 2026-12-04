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
  CalendarSidebarNavigationGate,
  openCalendarFromWidget,
  openCalendarWorkspace,
} from '../src/widgets/calendar/navigation';
beforeEach(() => {
  vi.clearAllMocks();
  calls.publish.mockResolvedValue(undefined);
});
describe('calendar generic linked navigation', () => {
  it('opens the full calendar and its native sidebar with the same source and token', async () => {
    const pending = openCalendarFromWidget('source', 'day-2026-12-04');
    expect(calls.panel).toHaveBeenCalledWith(
      'calendar',
      expect.objectContaining({
        widget: { version: 1, sourceInstanceId: 'source', selectedItemId: 'day-2026-12-04' },
      }),
    );
    const route = calls.navigate.mock.calls[0]![0];
    expect(route).toMatchObject({
      kind: 'component',
      componentType: 'calendar',
      itemId: 'day-2026-12-04',
      sidebarLink: { sourceInstanceId: 'source', token: expect.any(String) },
    });
    expect(calls.panel.mock.calls[0]![1]).toMatchObject({
      workspaceLink: { token: (route as { sidebarLink: { token: string } }).sidebarLink.token },
    });
    expect(calls.panel.mock.invocationCallOrder[0]).toBeLessThan(
      calls.navigate.mock.invocationCallOrder[0]!,
    );
    expect(calls.workspace).not.toHaveBeenCalled();
    await pending;
  });
  it('keeps event ID, source and token when the sidebar opens an event', async () => {
    await openCalendarWorkspace('event-a', { token: 'same-token', sourceInstanceId: 'source' });
    expect(calls.workspace).toHaveBeenCalledWith({
      kind: 'component',
      componentType: 'calendar',
      itemId: 'event-a',
      sidebarLink: { token: 'same-token', sourceInstanceId: 'source' },
    });
    expect(JSON.stringify(calls.publish.mock.calls)).not.toContain('description');
    await openCalendarWorkspace();
    expect(calls.workspace.mock.calls.at(-1)![0]).toMatchObject({
      kind: 'new-component',
      componentType: 'calendar',
    });
  });
  it('does not open an older destination after a later sidebar action has completed', async () => {
    let release!: () => void;
    calls.publish.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    const older = openCalendarWorkspace('old-event', {
      token: 'older',
      sourceInstanceId: 'source',
    });
    await openCalendarWorkspace('new-event', { token: 'newer', sourceInstanceId: 'source' });
    release();
    await older;
    expect(calls.workspace).toHaveBeenCalledOnce();
    expect(calls.workspace).toHaveBeenCalledWith(
      expect.objectContaining({
        itemId: 'new-event',
        sidebarLink: { token: 'newer', sourceInstanceId: 'source' },
      }),
    );
  });
  it('ignores a pending opening after its source has changed or been disposed', async () => {
    let release!: () => void;
    let current = true;
    calls.publish.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    const pending = openCalendarWorkspace(
      'event-a',
      { token: 'source-a', sourceInstanceId: 'a' },
      () => () => current,
    );
    current = false;
    release();
    await pending;
    expect(calls.workspace).not.toHaveBeenCalled();
  });
  it('rejects a late publish after Back or Forward selects another token on the same source', async () => {
    const gate = new CalendarSidebarNavigationGate();
    gate.update('source-a', 'origin');
    let release!: () => void;
    calls.publish.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    const pending = openCalendarWorkspace(
      'event-old',
      { token: 'origin', sourceInstanceId: 'a' },
      (target) => gate.begin('source-a', 'origin', target.token),
    );
    gate.update('source-a', 'back-forward-session');
    release();
    await pending;
    expect(calls.workspace).not.toHaveBeenCalled();
  });
  it('allows a fresh draft to replace its own origin token while its publish is pending', async () => {
    const gate = new CalendarSidebarNavigationGate();
    gate.update('source-a', 'origin');
    let release!: () => void;
    calls.publish.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    const pending = openCalendarWorkspace(
      'draft-day-2026-12-04-all',
      { token: 'fresh-draft', sourceInstanceId: 'a' },
      (target) => gate.begin('source-a', 'origin', target.token),
    );
    gate.update('source-a', 'fresh-draft');
    release();
    await pending;
    expect(calls.workspace).toHaveBeenCalledOnce();
    expect(calls.workspace).toHaveBeenCalledWith(
      expect.objectContaining({ sidebarLink: { token: 'fresh-draft', sourceInstanceId: 'a' } }),
    );
  });
  it('never revives an old request after leaving its session, even if its target later becomes active', async () => {
    const gate = new CalendarSidebarNavigationGate();
    gate.update('source-a', 'origin');
    let release!: () => void;
    calls.publish.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    const pending = openCalendarWorkspace(
      'event-old',
      { token: 'target', sourceInstanceId: 'a' },
      (target) => gate.begin('source-a', 'origin', target.token),
    );
    gate.update('source-a', 'other-session');
    gate.update('source-a', 'target');
    release();
    await pending;
    expect(calls.workspace).not.toHaveBeenCalled();
  });
  it('rejects stale origin callbacks before publishing and invalidates pending tickets on disposal', async () => {
    const gate = new CalendarSidebarNavigationGate();
    gate.update('source-a', 'current-session');
    await openCalendarWorkspace('event-old', { token: 'target', sourceInstanceId: 'a' }, (target) =>
      gate.begin('source-a', 'old-session', target.token),
    );
    expect(calls.publish).not.toHaveBeenCalled();
    const ticket = gate.begin('source-a', 'current-session', 'target');
    expect(ticket()).toBe(true);
    gate.clear();
    gate.update('source-a', 'target');
    expect(ticket()).toBe(false);
  });
});
