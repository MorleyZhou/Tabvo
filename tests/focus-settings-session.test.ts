import { describe, expect, it, vi } from 'vitest';
import type { WidgetViewProps } from '../src/widget-system/contract';
import { createFocusConfig, type FocusConfig } from '../src/widgets/focus/config';
import { FocusSettingsSessions } from '../src/widgets/focus/settings-session';

function props(write = vi.fn(async (_value: FocusConfig) => {})): WidgetViewProps<FocusConfig> {
  return {
    instance: {
      instanceId: 'source',
      componentType: 'focus',
      sizeId: 'compact',
      configVersion: 1,
      revision: 4,
      config: createFocusConfig(),
    },
    size: { id: 'compact', columns: 1, rows: 1 },
    ctx: {
      language: 'en',
      editing: false,
      visibility: 'active',
      signal: new AbortController().signal,
      updateConfig: write,
      requestSize: async () => {},
      openSidebar: async () => {},
      reportError: () => {},
    },
  };
}
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('focus compact settings sessions', () => {
  it('pins the entry snapshot and CAS writer instead of adopting a newer render writer', async () => {
    const baseline = vi.fn(async (_value: FocusConfig) => {}),
      replacement = vi.fn(async (_value: FocusConfig) => {});
    let latest = props(baseline);
    const guard = new FocusSettingsSessions();
    guard.sync('source', 'compact');
    const session = guard.begin(latest);
    latest = { ...latest, ctx: { ...latest.ctx, updateConfig: replacement } };
    const next = { ...session.value, label: 'Draft' };
    expect(await guard.save(session, next, () => latest)).toBe(true);
    expect(baseline).toHaveBeenCalledWith(next);
    expect(replacement).not.toHaveBeenCalled();
    expect(session.value.label).toBe('');
    const draft = guard.begin(latest);
    latest = {
      ...latest,
      instance: {
        ...latest.instance,
        revision: 5,
        config: { ...latest.instance.config, label: 'External' },
      },
    };
    await expect(
      guard.save(draft, { ...draft.value, label: 'Stale' }, () => latest),
    ).rejects.toMatchObject({ code: 'WIDGET_REVISION' });
    expect(replacement).not.toHaveBeenCalled();
    expect(latest.instance.config.label).toBe('External');
    expect(draft.value.label).toBe('');
  });
  it('finishes accepted writes without allowing an old acknowledgement to dismiss reopened settings', async () => {
    const first = deferred(),
      writer = vi.fn((_value: FocusConfig) => first.promise);
    let latest = props(writer);
    const guard = new FocusSettingsSessions();
    guard.sync('source', 'compact');
    const old = guard.begin(latest),
      next = { ...old.value, label: 'Accepted' };
    const pending = guard.save(old, next, () => latest);
    expect(writer).toHaveBeenCalledWith(next);
    guard.invalidate(); // Esc closes the original dialog.
    const newerWriter = vi.fn(async (_value: FocusConfig) => {});
    latest = {
      ...latest,
      instance: { ...latest.instance, revision: 5 },
      ctx: { ...latest.ctx, updateConfig: newerWriter },
    };
    guard.invalidate(); // Reopen the dialog.
    const reopened = guard.begin(latest);
    first.resolve();
    expect(await pending).toBe(false);
    expect(
      await guard.save(reopened, { ...reopened.value, label: 'New draft' }, () => latest),
    ).toBe(true);
    expect(newerWriter).toHaveBeenCalledOnce();
  });
  it('uses current interaction guards before writing even though the draft writer is pinned', async () => {
    for (const patch of [
      { editing: true },
      { visibility: 'suspended' as const },
      { signal: AbortSignal.abort() },
    ]) {
      let latest = props();
      const guard = new FocusSettingsSessions();
      guard.sync('source', 'compact');
      const session = guard.begin(latest),
        writer = latest.ctx.updateConfig;
      latest = { ...latest, ctx: { ...latest.ctx, ...patch } };
      await expect(guard.save(session, session.value, () => latest)).rejects.toThrow(
        'no longer available',
      );
      expect(writer).not.toHaveBeenCalled();
    }
  });
  it.each(['source', 'size', 'dispose'])(
    'invalidates a pending acknowledgement on %s changes and never revives it on return',
    async (change) => {
      const accepted = deferred();
      const current = props(vi.fn((_value: FocusConfig) => accepted.promise));
      const guard = new FocusSettingsSessions();
      guard.sync('source', 'compact');
      const session = guard.begin(current),
        pending = guard.save(session, session.value, () => current);
      if (change === 'dispose') guard.invalidate();
      else
        guard.sync(
          change === 'source' ? 'another-source' : 'source',
          change === 'size' ? '2x1' : 'compact',
        );
      guard.sync('source', 'compact');
      accepted.resolve();
      expect(await pending).toBe(false);
      await expect(guard.save(session, session.value, () => current)).rejects.toThrow(
        'no longer available',
      );
    },
  );
  it('keeps a failed draft retryable and prevents concurrent duplicate writes', async () => {
    const failure = new Error('Storage failed'),
      accepted = deferred();
    const writer = vi.fn((_value: FocusConfig): Promise<void> => Promise.reject(failure));
    const current = props(writer),
      guard = new FocusSettingsSessions();
    guard.sync('source', 'compact');
    const session = guard.begin(current);
    await expect(guard.save(session, session.value, () => current)).rejects.toBe(failure);
    writer.mockReturnValueOnce(accepted.promise);
    const pending = guard.save(session, session.value, () => current);
    await expect(guard.save(session, session.value, () => current)).rejects.toThrow(
      'Already saving',
    );
    expect(writer).toHaveBeenCalledTimes(2);
    accepted.resolve();
    expect(await pending).toBe(true);
  });
});
