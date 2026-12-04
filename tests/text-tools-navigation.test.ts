import { beforeEach, describe, expect, it, vi } from 'vitest';
const calls = vi.hoisted(() => ({
  navigate: vi.fn(),
  open: vi.fn(async (_route: unknown) => {}),
  panel: vi.fn(async (_view: string, _params: unknown) => {}),
  publish: vi.fn(async (_view: string, _params: unknown) => {}),
}));
vi.mock('../src/workspace/navigation', () => ({ navigateWorkspace: calls.navigate }));
vi.mock('../src/platform/workspace', () => ({ openWorkspace: calls.open }));
vi.mock('../src/platform/browser', () => ({
  openSidebarView: calls.panel,
  publishSidebarView: calls.publish,
}));
import {
  openTextToolFromWidget,
  openTextTool,
  cancelTextToolOpenings,
  returnToWorkbench,
  textToolRoute,
} from '../src/widgets/text-tools/navigation';

beforeEach(() => {
  vi.clearAllMocks();
  cancelTextToolOpenings();
});

describe('generic text-tool navigation', () => {
  it('opens the native sidebar in the click stack and routes to a tool using identifiers only', async () => {
    const opening = openTextToolFromWidget('tools-one', 'json');
    expect(calls.panel).toHaveBeenCalledOnce();
    expect(calls.navigate).toHaveBeenCalledOnce();
    expect(calls.panel.mock.invocationCallOrder[0]!).toBeLessThan(
      calls.navigate.mock.invocationCallOrder[0]!,
    );
    const route = calls.navigate.mock.calls[0]![0];
    expect(route).toMatchObject({
      kind: 'component',
      componentType: 'text-tools',
      itemId: 'json',
      sidebarLink: { sourceInstanceId: 'tools-one' },
    });
    expect(calls.panel).toHaveBeenCalledWith(
      'text-tools',
      expect.objectContaining({
        widget: { version: 1, sourceInstanceId: 'tools-one', selectedItemId: 'json' },
      }),
    );
    expect(calls.open).not.toHaveBeenCalled();
    await opening;
  });
  it('uses the current token when switching tools and rejects content passed as a tool id', async () => {
    const link = { token: crypto.randomUUID(), sourceInstanceId: 'tools-one' };
    await openTextTool('base64', link);
    expect(calls.open).toHaveBeenCalledWith({
      kind: 'component',
      componentType: 'text-tools',
      itemId: 'base64',
      sidebarLink: link,
    });
    expect(calls.publish).toHaveBeenCalledWith(
      'text-tools',
      expect.objectContaining({ widget: expect.objectContaining({ selectedItemId: 'base64' }) }),
    );
    expect(() => textToolRoute('private text' as never, link)).toThrow();
  });
  it('ignores an older tool activation when sidebar publication completes out of order', async () => {
    let resolveFirst!: () => void;
    calls.publish.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveFirst = resolve;
        }),
    );
    const first = openTextTool('json');
    await openTextTool('diff');
    resolveFirst();
    await first;
    expect(calls.open).toHaveBeenCalledOnce();
    expect(calls.open).toHaveBeenCalledWith(expect.objectContaining({ itemId: 'diff' }));
  });
  it('cannot reopen a tool after returning home or leaving its sidebar session', async () => {
    for (const cancel of [returnToWorkbench, cancelTextToolOpenings]) {
      let resolve!: () => void;
      calls.publish.mockImplementationOnce(
        () =>
          new Promise<void>((complete) => {
            resolve = complete;
          }),
      );
      const opening = openTextTool('base64');
      cancel();
      resolve();
      await opening;
    }
    expect(calls.open).not.toHaveBeenCalled();
  });
});
