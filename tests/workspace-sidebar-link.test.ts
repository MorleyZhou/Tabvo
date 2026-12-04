import { describe, expect, it, vi } from 'vitest';
vi.mock('wxt/browser', () => ({ browser: {} }));
import { buildWorkspaceHash, readWorkspaceRoute } from '../src/platform/workspace';
import {
  SidebarLinkGate,
  WorkspaceSidebarLinkController,
  workspaceSidebarParams,
  readWorkspaceSidebarCommand,
} from '../src/platform/workspace-link';
import type { ComponentDocumentRoute } from '../src/widget-system/contract';

const draft = (token = 'link-one'): ComponentDocumentRoute => ({
  kind: 'new-component',
  componentType: 'notes',
  sidebarLink: { token, sourceInstanceId: 'default-notes' },
});
const document = (itemId: string, token = 'link-one'): ComponentDocumentRoute => ({
  kind: 'component',
  componentType: 'notes',
  itemId,
  sidebarLink: draft(token).sidebarLink!,
});

describe('linked workspace routes', () => {
  it('round trips draft and existing document destinations without business data', () => {
    for (const route of [
      draft(),
      document('note-a'),
      { ...draft(), sidebarLink: { token: 'global' } },
    ]) {
      expect(readWorkspaceRoute(buildWorkspaceHash(route))).toEqual(route);
      expect(buildWorkspaceHash(route)).not.toContain('body');
    }
  });
  it.each([
    '?source=default-notes',
    '?link=one&link=two',
    '?link=one&source=bad%2Fid',
    '?link=one&body=secret',
    '?link=',
  ])('rejects malformed linkage suffix %s', (suffix) => {
    expect(readWorkspaceRoute(`#components/notes/new${suffix}`)).toEqual({ kind: 'home' });
  });
  it('rejects malformed metadata before constructing a destination', () => {
    expect(() => buildWorkspaceHash({ ...draft(), sidebarLink: { token: '../bad' } })).toThrow();
    expect(() =>
      buildWorkspaceHash({ ...draft(), sidebarLink: { token: 'one', sourceInstanceId: '../bad' } }),
    ).toThrow();
  });
});

describe('workspace and sidebar linkage', () => {
  it('attaches the list for the blank draft, updates selection after save, then returns on home', async () => {
    const publish = vi.fn(async (_id: string, _params: Record<string, unknown>) => undefined);
    const controller = new WorkspaceSidebarLinkController(() => 'notes', publish);
    await controller.navigate(draft());
    expect(publish).toHaveBeenLastCalledWith(
      'notes',
      expect.objectContaining({
        workspaceLink: expect.objectContaining({ mode: 'attach' }),
        widget: { version: 1, sourceInstanceId: 'default-notes' },
      }),
    );
    await controller.navigate(document('saved-note'));
    expect(publish).toHaveBeenLastCalledWith(
      'notes',
      expect.objectContaining({
        workspaceLink: expect.objectContaining({ mode: 'update', selectedItemId: 'saved-note' }),
      }),
    );
    await controller.navigate({ kind: 'home' });
    expect(publish).toHaveBeenLastCalledWith(
      'notes',
      expect.objectContaining({ workspaceLink: expect.objectContaining({ mode: 'return' }) }),
    );
    await controller.release();
    expect(publish).toHaveBeenCalledTimes(3);
  });
  it('does not repeat requests when unrelated renders keep the same document', async () => {
    const publish = vi.fn(async (_id: string, _params: Record<string, unknown>) => undefined);
    const controller = new WorkspaceSidebarLinkController(() => 'notes', publish);
    await controller.navigate(draft());
    await controller.navigate(structuredClone(draft()));
    expect(publish).toHaveBeenCalledOnce();
  });
  it('exposes the current return target and retires it when the sidebar goes back', () => {
    const gate = new SidebarLinkGate();
    expect(gate.accept(workspaceSidebarParams(draft(), 'attach'))).toBe('open');
    expect(gate.target).toEqual({
      token: 'link-one',
      componentType: 'notes',
      sourceInstanceId: 'default-notes',
    });
    gate.accept(workspaceSidebarParams(document('note-a'), 'update'));
    expect(gate.target).toEqual({
      token: 'link-one',
      componentType: 'notes',
      sourceInstanceId: 'default-notes',
      selectedItemId: 'note-a',
    });
    gate.detach();
    expect(gate.target).toBeUndefined();
    expect(gate.accept(workspaceSidebarParams(document('note-a'), 'update'))).toBe('ignore');
    expect(gate.accept(workspaceSidebarParams(draft(), 'return'))).toBe('ignore');
    expect(gate.accept(workspaceSidebarParams(draft('again'), 'attach'))).toBe('open');
    expect(gate.linked).toBe(true);
    expect(gate.target).toEqual({
      token: 'again',
      componentType: 'notes',
      sourceInstanceId: 'default-notes',
    });
  });
  it('does not let an older tab return or selection overwrite the current linked tab', () => {
    const gate = new SidebarLinkGate();
    gate.accept(workspaceSidebarParams(draft('old-tab'), 'attach'));
    gate.accept(workspaceSidebarParams(draft('current-tab'), 'attach'));
    expect(gate.accept(workspaceSidebarParams(document('old-note', 'old-tab'), 'update'))).toBe(
      'ignore',
    );
    expect(gate.accept(workspaceSidebarParams(draft('old-tab'), 'return'))).toBe('ignore');
    expect(
      gate.accept(workspaceSidebarParams(document('current-note', 'current-tab'), 'update')),
    ).toBe('open');
    expect(gate.accept(workspaceSidebarParams(draft('current-tab'), 'return'))).toBe('return');
    expect(gate.linked).toBe(false);
  });
  it('normal sidebar navigation detaches without navigating any workspace', () => {
    const gate = new SidebarLinkGate();
    gate.accept(workspaceSidebarParams(draft(), 'attach'));
    expect(gate.accept({})).toBe('open');
    expect(gate.linked).toBe(false);
    expect(gate.accept({ workspaceLink: { token: 'bad' } })).toBe('ignore');
  });
  it('releases unavailable modules and replaces the old link before attaching a new one', async () => {
    const publish = vi.fn(async (_id: string, _params: Record<string, unknown>) => undefined);
    let available = true;
    const controller = new WorkspaceSidebarLinkController(
      () => (available ? 'notes' : undefined),
      publish,
    );
    await controller.navigate(draft('one'));
    await controller.navigate(draft('two'));
    expect(
      publish.mock.calls.slice(1).map(([, params]) => readWorkspaceSidebarCommand(params)?.mode),
    ).toEqual(['return', 'attach']);
    available = false;
    await controller.navigate(draft('two'));
    expect(readWorkspaceSidebarCommand(publish.mock.calls.at(-1)![1])?.mode).toBe('return');
  });
  it('rejects delayed old attachments while allowing a later deliberate navigation to an older URL', () => {
    const gate = new SidebarLinkGate();
    const old = workspaceSidebarParams(draft('old'), 'attach');
    expect(gate.accept(old, 10)).toBe('open');
    expect(gate.accept(workspaceSidebarParams(draft('new'), 'attach'), 20)).toBe('open');
    expect(gate.accept(old, 10)).toBe('ignore');
    expect(gate.accept(old, 20)).toBe('ignore');
    expect(gate.accept(old, 30)).toBe('open');
    gate.detach();
    expect(gate.accept(old, 30)).toBe('ignore');
    expect(gate.accept(old, 40)).toBe('open');
  });
});
