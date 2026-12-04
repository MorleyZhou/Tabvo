import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { TabvoRepository } from '../src/data/repository';
import { ComponentRegistry } from '../src/widget-system/registry';
import clockModule, { clockDefinition } from '../src/widgets/clock';
import { createClockConfig, parseClockConfig } from '../src/widgets/clock/config';
import { getClockDisplay } from '../src/widgets/clock/format';

const repositories: TabvoRepository[] = [];
function open(databaseName: string) {
  const registry = new ComponentRegistry();
  registry.register(clockModule);
  const repository = new TabvoRepository({
    databaseName,
    broadcast: false,
    defaultWorkbench: registry.getDefaultWorkbench,
    validateWorkbench: registry.validateWorkbench,
  });
  repositories.push(repository);
  return repository;
}

afterEach(async () => {
  await Promise.all(repositories.splice(0).map((repository) => repository.close()));
});

describe('independent persisted world clocks', () => {
  it('keeps each instance config and revision independent, including after reopening the database', async () => {
    const name = `tabvo-world-clocks-${crypto.randomUUID()}`;
    const repository = open(name);
    await repository.initialize();
    const tokyo = { timeZone: 'Asia/Tokyo', hourCycle: 'h23', label: 'Office' } as const;
    const newYork = { timeZone: 'America/New_York', hourCycle: 'h12', label: 'Office' } as const;
    await repository.updateWidgetConfig('default-clock', tokyo, 0);
    await repository.createWidget(
      {
        instanceId: 'new-york-clock',
        componentType: 'clock',
        sizeId: '1x2',
        configVersion: clockDefinition.config.version,
        config: newYork,
        revision: 0,
      },
      { instanceId: 'new-york-clock', x: 0, y: 2, width: 2, height: 4 },
    );
    await repository.updateWidgetConfig('default-clock', { ...tokyo, label: 'Tokyo office' }, 1);
    const before = (await repository.readSnapshot()).settings.workbench!;
    expect(before.instances).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          instanceId: 'default-clock',
          revision: 2,
          config: { ...tokyo, label: 'Tokyo office' },
        }),
        expect.objectContaining({
          instanceId: 'new-york-clock',
          sizeId: '1x2',
          revision: 0,
          config: newYork,
        }),
      ]),
    );
    expect(createClockConfig()).toEqual({ timeZone: 'local', hourCycle: 'h23', label: '' });
    await repository.close();
    const reopened = (await open(name).readSnapshot()).settings.workbench!;
    expect(reopened).toEqual(before);
    expect(reopened.layout.find((placement) => placement.instanceId === 'new-york-clock')).toEqual({
      instanceId: 'new-york-clock',
      x: 0,
      y: 2,
      width: 2,
      height: 4,
    });
    const instant = new Date('2026-01-01T02:00:00Z');
    const displays = Object.fromEntries(
      reopened.instances.map((instance) => [
        instance.instanceId,
        getClockDisplay(instant, parseClockConfig(instance.config), 'en'),
      ]),
    );
    expect(displays['default-clock']).toMatchObject({ time: '11:00', date: 'January 1' });
    expect(displays['new-york-clock']).toMatchObject({
      time: '09:00',
      dayPeriod: 'PM',
      date: 'December 31',
    });
  });
});
