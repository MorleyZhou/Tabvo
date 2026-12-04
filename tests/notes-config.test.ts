import { describe, expect, it } from 'vitest';
import type { WidgetInstance } from '../src/widget-system/contract';
import {
  notesConfig,
  notesSizes,
  parseNotesConfig,
  resolveNotesSidebarSource,
  selectNotes,
  type NotesConfig,
} from '../src/widgets/notes/config';

const note = (id: string, updatedAt: number) => ({ id, title: id, body: id, updatedAt });
const instance = (instanceId: string, noteIds: string[]): WidgetInstance<NotesConfig> => ({
  instanceId,
  componentType: 'notes',
  sizeId: '2x1',
  configVersion: 1,
  revision: 0,
  config: { noteIds },
});
const route = (sourceInstanceId: string, selectedItemId?: string) => ({
  widget: {
    version: 1,
    sourceInstanceId,
    ...(selectedItemId === undefined ? {} : { selectedItemId }),
  },
});

describe('notes instance configuration', () => {
  it('keeps default selections and parsed selections independently owned', () => {
    const first = notesConfig.createDefault();
    first.noteIds.push('one');
    expect(notesConfig.createDefault()).toEqual({ noteIds: [] });
    const source = { noteIds: ['one', 'one', 'two'] };
    const parsed = parseNotesConfig(source);
    source.noteIds.push('three');
    expect(parsed).toEqual({ noteIds: ['one', 'two'] });
  });

  it.each([
    null,
    [],
    {},
    { noteIds: 'one' },
    { noteIds: [42] },
    { noteIds: [''] },
    { noteIds: ['unsafe/id'] },
    { noteIds: [], body: 'business data does not belong in widget config' },
  ])('rejects malformed or expanded configuration: %j', (value) => {
    expect(() => parseNotesConfig(value)).toThrow();
  });

  it('shares a stable filtered order without changing the business array', () => {
    const source = [note('older', 1), note('latest-b', 3), note('latest-a', 3)];
    expect(selectNotes(source, { noteIds: [] }).map((item) => item.id)).toEqual([
      'latest-a',
      'latest-b',
      'older',
    ]);
    expect(selectNotes(source, { noteIds: ['older', 'latest-b'] }).map((item) => item.id)).toEqual([
      'latest-b',
      'older',
    ]);
    expect(source.map((item) => item.id)).toEqual(['older', 'latest-b', 'latest-a']);
  });

  it('does not broaden an explicit selection when its notes are deleted', () => {
    expect(selectNotes([note('other', 3)], { noteIds: ['deleted'] })).toEqual([]);
    expect(selectNotes([], { noteIds: ['deleted'] })).toEqual([]);
  });
});

describe('notes sidebar source isolation', () => {
  it('keeps a compact source bound to its existing selected notes', () => {
    expect(notesSizes.find((size) => size.id === 'compact')).toMatchObject({ columns: 1, rows: 1 });
    const source = { ...instance('compact-notes', ['one']), sizeId: 'compact' };
    expect(resolveNotesSidebarSource(route(source.instanceId), [source])).toEqual({
      status: 'bound',
      sourceInstanceId: source.instanceId,
      config: { noteIds: ['one'] },
    });
  });
  it('opens the global list only when no widget route is supplied', () => {
    expect(resolveNotesSidebarSource({}, undefined)).toEqual({
      status: 'global',
      config: { noteIds: [] },
    });
    expect(resolveNotesSidebarSource({ widget: undefined }, undefined)).toEqual({
      status: 'invalid',
      reason: 'route',
    });
  });

  it('resolves the exact persisted source and follows its latest configuration', () => {
    const sources = [instance('notes-a', ['a']), instance('notes-b', ['b'])];
    expect(resolveNotesSidebarSource(route('notes-b', 'b'), sources)).toEqual({
      status: 'bound',
      sourceInstanceId: 'notes-b',
      selectedItemId: 'b',
      config: { noteIds: ['b'] },
    });
    expect(
      resolveNotesSidebarSource(route('notes-b', 'b'), [
        sources[0]!,
        { ...sources[1]!, revision: 1, config: { noteIds: ['a'] } },
      ]),
    ).toEqual({ status: 'bound', sourceInstanceId: 'notes-b', config: { noteIds: ['a'] } });
  });

  it('does not fall back to another instance or all notes after source removal', () => {
    expect(resolveNotesSidebarSource(route('deleted'), [instance('another', [])])).toEqual({
      status: 'invalid',
      reason: 'missing',
    });
    expect(
      resolveNotesSidebarSource(route('wrong-type'), [
        { ...instance('wrong-type', []), componentType: 'clock' },
      ]),
    ).toEqual({ status: 'invalid', reason: 'missing' });
  });

  it.each([
    { ...instance('source', []), configVersion: 2 },
    { ...instance('source', []), sizeId: 'unknown-size' },
    { ...instance('source', []), config: { noteIds: 'broken' } },
  ])('rejects unavailable source configuration', (source) => {
    expect(resolveNotesSidebarSource(route('source'), [source])).toEqual({
      status: 'invalid',
      reason: 'config',
    });
  });

  it.each([
    null,
    [],
    { version: 2, sourceInstanceId: 'source' },
    { version: 1, sourceInstanceId: '' },
    { version: 1, sourceInstanceId: 'source', selectedItemId: 42 },
    { version: 1, sourceInstanceId: 'source', projectionId: 'untrusted.other' },
  ])('rejects malformed bindings instead of treating them as global: %j', (widget) => {
    expect(resolveNotesSidebarSource({ widget }, [instance('source', [])])).toEqual({
      status: 'invalid',
      reason: 'route',
    });
  });
});
