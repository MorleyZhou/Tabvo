import { describe, expect, it } from 'vitest';
import { ComponentRegistry } from '../src/widget-system/registry';
import module from '../src/widgets/calendar';
import {
  calendarConfig,
  parseCalendarConfig,
  resolveCalendarSource,
} from '../src/widgets/calendar/config';
import type { WidgetInstance } from '../src/widget-system/contract';
describe('independent calendar widgets and live sources', () => {
  it('declares multiple instances without default placement or business seed data', () => {
    const registry = new ComponentRegistry();
    registry.register(module);
    expect(registry.getDefaultWorkbench().instances).toEqual([]);
    const first = calendarConfig.createDefault();
    first.timeZone = 'UTC';
    expect(calendarConfig.createDefault()).toEqual({
      calendarId: null,
      timeZone: 'local',
      view: 'month',
    });
    expect(registry.getWidget('calendar')?.multiplicity).toEqual({ mode: 'multiple' });
  });
  it.each([
    null,
    {},
    [],
    { calendarId: null, timeZone: '+08:00', view: 'month' },
    { calendarId: '../bad', timeZone: 'local', view: 'month' },
    { calendarId: null, timeZone: 'UTC', view: 'other' },
    { calendarId: null, timeZone: 'UTC', view: 'month', events: [] },
  ])('rejects malformed config %j', (value) => expect(() => parseCalendarConfig(value)).toThrow());
  it('resolves live instance changes and never widens deleted calendar scopes', () => {
    const instance: WidgetInstance = {
      instanceId: 'source',
      componentType: 'calendar',
      sizeId: '2x2',
      configVersion: 1,
      revision: 0,
      config: { calendarId: 'work', timeZone: 'Asia/Tokyo', view: 'agenda' },
    };
    const params = { widget: { version: 1, sourceInstanceId: 'source' } };
    expect(
      resolveCalendarSource(params, [{ ...instance, sizeId: 'compact' }], [{ id: 'work' }]),
    ).toMatchObject({
      status: 'bound',
      sourceInstanceId: 'source',
      config: { calendarId: 'work' },
    });
    expect(resolveCalendarSource(params, [instance], [{ id: 'work' }])).toMatchObject({
      status: 'bound',
      config: { calendarId: 'work', timeZone: 'local' },
    });
    expect(resolveCalendarSource(params, [instance], [])).toEqual({
      status: 'invalid',
      reason: 'calendar',
    });
    expect(resolveCalendarSource(params, [], [])).toEqual({ status: 'invalid', reason: 'source' });
    expect(resolveCalendarSource({}, [], []).status).toBe('global');
  });
  it('uses device local time for valid saved zones without changing the selected scope or view', () => {
    expect(
      parseCalendarConfig({ calendarId: 'work', timeZone: 'America/New_York', view: 'week' }),
    ).toEqual({ calendarId: 'work', timeZone: 'local', view: 'week' });
  });
});
