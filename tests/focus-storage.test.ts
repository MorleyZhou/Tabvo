import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { TabvoRepository } from '../src/data/repository';
import type { WidgetHostContext, WidgetInstance } from '../src/widget-system/contract';
import { ComponentRegistry } from '../src/widget-system/registry';
import focusModule from '../src/widgets/focus';
import { parseFocusConfig, resetFocusConfig, type FocusConfig } from '../src/widgets/focus/config';
import { FocusActionRunner, focusRemainingMs } from '../src/widgets/focus/timer';

describe('independent persisted focus sessions', () => {
  it('persists deadlines independently and rejects stale revision writes without changing either instance', async () => {
    const registry = new ComponentRegistry();
    registry.register(focusModule);
    const databaseName = `tabvo-focus-${crypto.randomUUID()}`;
    const options = {
      databaseName,
      broadcast: false,
      defaultWorkbench: registry.getDefaultWorkbench,
      validateWorkbench: registry.validateWorkbench,
    };
    const repository = new TabvoRepository(options);
    const reopened = new TabvoRepository(options);
    const first: WidgetInstance<FocusConfig> = {
      instanceId: 'writing',
      componentType: 'focus',
      sizeId: '1x1',
      configVersion: 1,
      revision: 0,
      config: resetFocusConfig(25, 'Writing'),
    };
    const second: WidgetInstance<FocusConfig> = {
      ...first,
      instanceId: 'reading',
      config: resetFocusConfig(40, 'Reading'),
    };
    const errors = vi.fn();
    const context = (instance: WidgetInstance<FocusConfig>): WidgetHostContext<FocusConfig> => ({
      language: 'en',
      editing: false,
      visibility: 'active',
      signal: new AbortController().signal,
      updateConfig: (next) =>
        repository
          .updateWidgetConfig(instance.instanceId, next, instance.revision)
          .then(() => undefined),
      requestSize: async () => {},
      openSidebar: async () => {},
      reportError: errors,
    });
    try {
      await repository.createWidget(first, {
        instanceId: first.instanceId,
        x: 0,
        y: 0,
        width: 2,
        height: 2,
      });
      await repository.createWidget(second, {
        instanceId: second.instanceId,
        x: 2,
        y: 0,
        width: 2,
        height: 2,
      });
      expect(await new FocusActionRunner().run('start', first, context(first), 1_000_000)).toBe(
        true,
      );
      const afterFirst = (await repository.readSnapshot()).settings.workbench!.instances;
      expect(afterFirst.find((item) => item.instanceId === second.instanceId)).toEqual(second);
      expect(await new FocusActionRunner().run('start', second, context(second), 1_005_000)).toBe(
        true,
      );
      const accepted = (await repository.readSnapshot()).settings.workbench!;
      expect(accepted.instances.map((item) => item.revision)).toEqual([1, 1]);

      expect(await new FocusActionRunner().run('start', first, context(first), 1_010_000)).toBe(
        false,
      );
      expect(errors).toHaveBeenCalledOnce();
      expect((await repository.readSnapshot()).settings.workbench).toEqual(accepted);
      await repository.close();

      const loaded = (await reopened.readSnapshot()).settings.workbench!;
      expect(loaded).toEqual(accepted);
      const writing = parseFocusConfig(
        loaded.instances.find((item) => item.instanceId === 'writing')!.config,
      );
      const reading = parseFocusConfig(
        loaded.instances.find((item) => item.instanceId === 'reading')!.config,
      );
      expect(focusRemainingMs(writing, 1_300_000)).toBe(20 * 60_000);
      expect(focusRemainingMs(reading, 1_300_000)).toBe(2_105_000);
      expect(writing.label).toBe('Writing');
      expect(reading.label).toBe('Reading');
    } finally {
      await Promise.all([repository.close(), reopened.close()]);
    }
  });
});
