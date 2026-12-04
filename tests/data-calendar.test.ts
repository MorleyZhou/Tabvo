import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { TabvoRepository } from '../src/data/repository';
import type { EncryptedRecord } from '../src/data/crypto';
import type { NewCalendarEvent } from '../src/data/types';

const repositories: TabvoRepository[] = [];
function open(databaseName = `tabvo-calendar-${crypto.randomUUID()}`) {
  const value = new TabvoRepository({ databaseName, broadcast: false });
  repositories.push(value);
  return value;
}
const allDay = (patch: Partial<NewCalendarEvent> = {}): NewCalendarEvent => ({
  title: 'Project day',
  description: 'Private event description',
  allDay: true,
  start: '2028-02-29',
  end: '2028-03-01',
  timeZone: 'Asia/Shanghai',
  ...patch,
});
afterEach(async () => {
  await Promise.all(repositories.splice(0).map((value) => value.close()));
});

describe('local encrypted calendar data', () => {
  it('starts without example calendars, preserves all-day dates and UTC instants on reopen, and encrypts business fields', async () => {
    const name = `tabvo-calendar-${crypto.randomUUID()}`;
    const first = open(name);
    expect(await first.readSnapshot()).toMatchObject({ calendars: [], calendarEvents: [] });
    const calendar = await first.createCalendar(' Work ', '#4477aa');
    const day = await first.createCalendarEvent(calendar.id, allDay());
    const meeting = await first.createCalendarEvent(
      calendar.id,
      allDay({
        title: 'Meeting',
        allDay: false,
        start: '2026-12-04T09:00Z',
        end: '2026-12-04T10:30:00Z',
        timeZone: 'America/New_York',
      }),
    );
    expect(meeting).toMatchObject({
      start: '2026-12-04T09:00:00.000Z',
      end: '2026-12-04T10:30:00.000Z',
    });
    await first.close();
    const snapshot = await open(name).readSnapshot();
    expect(snapshot.calendarEvents).toEqual(expect.arrayContaining([day, meeting]));
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(name);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const rows = await new Promise<EncryptedRecord[]>((resolve, reject) => {
      const req = db.transaction('records').objectStore('records').getAll();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    db.close();
    const calendarRows = rows.filter((row) =>
      ['calendars', 'calendar_events'].includes(row.namespace),
    );
    expect(calendarRows).toHaveLength(3);
    for (const row of calendarRows) {
      expect(row.ciphertext.byteLength).toBeGreaterThan(0);
      expect(row).not.toHaveProperty('title');
      expect(row).not.toHaveProperty('description');
      expect(JSON.stringify(row)).not.toContain('Private event description');
    }
  });

  it('accepts exactly one concurrent editor and reports the stale revision without a partial overwrite', async () => {
    const name = `tabvo-calendar-${crypto.randomUUID()}`;
    const first = open(name),
      second = open(name);
    const calendar = await first.createCalendar('Work');
    const event = await first.createCalendarEvent(calendar.id, allDay());
    const results = await Promise.allSettled([
      first.updateCalendarEvent(event.id, { title: 'First editor' }, 0),
      second.updateCalendarEvent(event.id, { title: 'Second editor' }, 0),
    ]);
    const accepted = results.filter((result) => result.status === 'fulfilled');
    expect(accepted).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toEqual([
      expect.objectContaining({ reason: expect.objectContaining({ code: 'CALENDAR_REVISION' }) }),
    ]);
    const latest = (await first.readSnapshot()).calendarEvents[0]!;
    expect(latest).toEqual((accepted[0] as PromiseFulfilledResult<typeof event>).value);
    expect(latest.revision).toBe(1);
    const before = await first.readSnapshot();
    await expect(first.updateCalendarEvent(event.id, { allDay: false }, 1)).rejects.toThrow();
    expect(await first.readSnapshot()).toEqual(before);
  });

  it('keeps concurrent additions and only cascades deletion within the chosen calendar', async () => {
    const name = `tabvo-calendar-${crypto.randomUUID()}`;
    const first = open(name),
      second = open(name);
    const one = await first.createCalendar('One'),
      two = await first.createCalendar('Two');
    const note = await first.createNote({ title: 'Keep', body: 'Note data' });
    const list = await first.createTodoList('Tasks');
    const task = await first.createTodoTask(list.id, { title: 'Keep task' });
    const events = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        (i % 2 ? first : second).createCalendarEvent(
          i % 2 ? one.id : two.id,
          allDay({ title: `Event ${i}` }),
        ),
      ),
    );
    expect((await first.readSnapshot()).calendarEvents).toHaveLength(6);
    await first.deleteCalendar(one.id);
    const after = await second.readSnapshot();
    expect(after.calendarEvents).toEqual(
      expect.arrayContaining(events.filter((event) => event.calendarId === two.id)),
    );
    expect(after.calendarEvents).toHaveLength(3);
    expect(after.notes).toEqual([note]);
    expect(after.todoTasks).toEqual([task]);
    await expect(first.createCalendarEvent(one.id, allDay())).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(await first.readSnapshot()).toEqual(after);
  });

  it('renames calendars, edits event bounds atomically, and deletes an individual event', async () => {
    const value = open();
    const calendar = await value.createCalendar('Calendar');
    const renamed = await value.updateCalendar(calendar.id, { title: 'Renamed', color: '#112233' });
    expect(renamed).toMatchObject({ id: calendar.id, title: 'Renamed', color: '#112233' });
    await expect(
      value.updateCalendar(calendar.id, { color: 'url(https://example.com)' }),
    ).rejects.toThrow();
    const event = await value.createCalendarEvent(calendar.id, allDay());
    const updated = await value.updateCalendarEvent(
      event.id,
      {
        allDay: false,
        start: '2026-03-08T06:30:00Z',
        end: '2026-03-08T07:30:00Z',
        timeZone: 'America/New_York',
      },
      0,
    );
    expect(updated).toMatchObject({
      allDay: false,
      revision: 1,
      start: '2026-03-08T06:30:00.000Z',
      end: '2026-03-08T07:30:00.000Z',
    });
    await value.deleteCalendarEvent(event.id);
    expect((await value.readSnapshot()).calendarEvents).toEqual([]);
  });

  it.each([
    { title: '' },
    { title: 'x\ny' },
    { title: 'x'.repeat(501) },
    { description: 'x'.repeat(10_001) },
    { start: '2027-02-29' },
    { end: '2028-02-29' },
    { end: '2028-02-28' },
    { start: '0000-01-01' },
    { timeZone: 'Unknown/Zone' },
    { allDay: false, start: '2026-12-04T24:00:00Z', end: '2026-12-05T12:00:00Z' },
    { allDay: false, start: '2026-12-04T09:00:00+08:00', end: '2026-12-04T10:00:00+08:00' },
    { calendarId: 'other' },
  ])('rejects malformed events without creating any record: %j', async (patch) => {
    const value = open();
    const calendar = await value.createCalendar('Work');
    const before = await value.readSnapshot();
    await expect(
      value.createCalendarEvent(calendar.id, { ...allDay(), ...patch }),
    ).rejects.toThrow();
    expect(await value.readSnapshot()).toEqual(before);
  });
});
