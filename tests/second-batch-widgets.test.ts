import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TabvoRepository } from '../src/data/repository';
import { ComponentRegistry } from '../src/widget-system/registry';
import { createWidgetSidebarRequest } from '../src/widget-system/sidebar';
import type { WidgetInstance } from '../src/widget-system/contract';
import clock from '../src/widgets/clock';
import search from '../src/widgets/search';
import notes from '../src/widgets/notes';
import calendar from '../src/widgets/calendar';
import calculator from '../src/widgets/calculator';
import textTools from '../src/widgets/text-tools';

vi.mock('wxt/browser', () => ({ browser: {} }));
const repositories: TabvoRepository[] = [];
function registry() {
  const value = new ComponentRegistry();
  [clock, search, notes, calendar, calculator, textTools].forEach((module) =>
    value.register(module),
  );
  return value;
}
function open(
  catalog: ComponentRegistry,
  databaseName = `tabvo-second-batch-${crypto.randomUUID()}`,
) {
  const value = new TabvoRepository({
    databaseName,
    broadcast: false,
    defaultWorkbench: catalog.getDefaultWorkbench,
    validateWorkbench: catalog.validateWorkbench,
  });
  repositories.push(value);
  return value;
}
function instance(
  catalog: ComponentRegistry,
  type: string,
  id: string,
  config?: unknown,
): WidgetInstance {
  const definition = catalog.getWidget(type)!;
  return {
    instanceId: id,
    componentType: type,
    sizeId: definition.defaultSizeId,
    configVersion: definition.config.version,
    revision: 0,
    config: definition.config.parse(config ?? definition.config.createDefault()),
  };
}
afterEach(async () => {
  await Promise.all(repositories.splice(0).map((value) => value.close()));
});

describe('second batch through the generic catalog and encrypted repository', () => {
  it('keeps the default three cards, creates no example events, and loads the real independent modules', async () => {
    const catalog = registry(),
      value = open(catalog);
    const snapshot = await value.readSnapshot();
    expect(snapshot.settings.workbench!.instances.map((item) => item.componentType)).toEqual([
      'clock',
      'search',
      'notes',
    ]);
    expect(snapshot.calendars).toEqual([]);
    expect(snapshot.calendarEvents).toEqual([]);
    for (const type of ['calculator', 'calendar', 'text-tools']) {
      const loaded = await catalog.loadWidget(type);
      expect(typeof loaded.View).toBe('function');
      expect(typeof loaded.Settings).toBe('function');
      expect(typeof loaded.Preview).toBe('function');
    }
    expect(typeof (await catalog.loadDocument('calendar')).View).toBe('function');
    expect(typeof (await catalog.loadDocument('text-tools')).View).toBe('function');
    expect((await catalog.get('calendar')!.sidebar!.load()).id).toBe('calendar');
    expect((await catalog.loadProjection('calendar.events')).id).toBe('calendar.events');
  });

  it('isolates calendar scopes, retains events, and places base and expanded widget sizes together', async () => {
    const catalog = registry(),
      name = `tabvo-second-batch-${crypto.randomUUID()}`,
      value = open(catalog, name);
    const first = await value.createCalendar('Work'),
      second = await value.createCalendar('Personal');
    const event = await value.createCalendarEvent(first.id, {
      title: 'Private meeting',
      description: 'Do not put this in routes',
      allDay: true,
      start: '2026-12-04',
      end: '2026-12-05',
      timeZone: 'UTC',
    });
    const base = catalog.getWidget('calendar')!.config.createDefault();
    const work = instance(catalog, 'calendar', 'work-calendar', { ...base, calendarId: first.id });
    const personal = instance(catalog, 'calendar', 'personal-calendar', {
      ...base,
      calendarId: second.id,
    });
    await value.createWidget(work, {
      instanceId: work.instanceId,
      x: 0,
      y: 4,
      width: 4,
      height: 2,
    });
    await value.createWidget(personal, {
      instanceId: personal.instanceId,
      x: 4,
      y: 4,
      width: 4,
      height: 2,
    });
    const calc = instance(catalog, 'calculator', 'calculator-one'),
      text = instance(catalog, 'text-tools', 'text-one');
    await value.createWidget(calc, {
      instanceId: calc.instanceId,
      x: 8,
      y: 4,
      width: 1,
      height: 1,
    });
    await value.createWidget(text, {
      instanceId: text.instanceId,
      x: 8,
      y: 6,
      width: 1,
      height: 1,
    });
    const projection = await catalog.loadProjection('calendar.events');
    expect(projection.createScope(work)).toMatchObject({ calendarId: first.id });
    expect(projection.createScope(personal)).toMatchObject({ calendarId: second.id });
    const state = (await value.readSnapshot()).settings.workbench!;
    const request = createWidgetSidebarRequest(catalog, state, work.instanceId, {
      selectedItemId: event.id,
    });
    expect(request.params).toEqual({
      widget: { version: 1, sourceInstanceId: work.instanceId, selectedItemId: event.id },
    });
    expect(JSON.stringify(request)).not.toContain(event.title);
    expect(JSON.stringify(request)).not.toContain(event.description);
    for (const [index, type] of ['calculator', 'text-tools'].entries()) {
      const widget = {
        ...instance(catalog, type, `second-${type}`),
        sizeId: type === 'calculator' ? 'expanded' : 'compact',
      };
      const size = catalog.getWidget(type)!.sizes.find((size) => size.id === widget.sizeId)!;
      await value.createWidget(widget, {
        instanceId: widget.instanceId,
        x: index === 0 ? 10 : 0,
        y: index === 0 ? 4 : 0,
        width: size.columns,
        height: size.rows,
      });
      expect((await value.readSnapshot()).settings.workbench!.instances).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ componentType: type, sizeId: 'compact' }),
          expect.objectContaining({ componentType: type, sizeId: widget.sizeId }),
        ]),
      );
    }
    await value.removeWidget(work.instanceId, 0);
    catalog.unregister('calendar');
    expect((await value.readSnapshot()).calendarEvents).toEqual([event]);
    await value.close();
    const reopened = await open(registry(), name).readSnapshot();
    expect(reopened.calendarEvents).toEqual([event]);
    expect(
      reopened.settings.workbench!.instances.find(
        (item) => item.instanceId === personal.instanceId,
      ),
    ).toEqual(personal);
    expect(
      reopened.settings.workbench!.instances.find((item) => item.instanceId === calc.instanceId)!
        .config,
    ).toEqual(calc.config);
    expect(
      reopened.settings.workbench!.instances.find((item) => item.instanceId === text.instanceId)!
        .config,
    ).toEqual(text.config);
  });
});
