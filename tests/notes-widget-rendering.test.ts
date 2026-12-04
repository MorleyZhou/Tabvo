import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Note } from '../src/data/types';
import type { WidgetHostContext, WidgetInstance } from '../src/widget-system/contract';
import type { NotesConfig } from '../src/widgets/notes/config';
const data = vi.hoisted(() => ({
  snapshot: { notes: [] as Note[] } as { notes: Note[] } | null,
  open: vi.fn(async (_source: string) => {}),
  text: vi.fn((_body: string) => ''),
}));
vi.mock('../src/ui/store', () => ({
  useTabvo: () => ({ snapshot: data.snapshot }),
  useT: () => (_zh: string, en: string) => en,
}));
vi.mock('../src/widgets/notes/navigation', () => ({ openWorkspaceNoteFromWidget: data.open }));
vi.mock('../src/widgets/notes/content', () => ({ noteContentText: data.text }));
import { NotesWidget } from '../src/widgets/notes/Widget';
import { NotesPreview } from '../src/widgets/notes/Preview';
const ctx: WidgetHostContext<NotesConfig> = {
  language: 'en',
  editing: false,
  visibility: 'active',
  signal: new AbortController().signal,
  updateConfig: vi.fn(async () => {}),
  requestSize: vi.fn(async () => {}),
  openSidebar: vi.fn(async () => {}),
  reportError: vi.fn(),
};
const size = { id: 'compact', columns: 1, rows: 1 };
const instance = (noteIds: string[] = []): WidgetInstance<NotesConfig> => ({
  instanceId: 'notes-source',
  componentType: 'notes',
  sizeId: 'compact',
  configVersion: 1,
  revision: 0,
  config: { noteIds },
});
const note = (id: string, updatedAt: number): Note => ({
  id,
  title: 'Private ' + id,
  body: 'Private body ' + id,
  updatedAt,
});
const render = (noteIds: string[] = []) =>
  renderToStaticMarkup(createElement(NotesWidget, { instance: instance(noteIds), size, ctx }));
beforeEach(() => {
  vi.clearAllMocks();
  data.snapshot = {
    notes: [
      note('one', Date.UTC(2026, 11, 1)),
      note('two', Date.UTC(2026, 11, 2)),
      note('outside', Date.UTC(2026, 11, 3)),
    ],
  };
});
describe('notes compact content and draft intent', () => {
  it('shows the live scoped count and explicitly opens a new draft rather than advertising an existing note', () => {
    const html = render(['one', 'two']);
    expect(html).toContain('>2</strong>');
    expect(html).toContain('Notes · New');
    expect(html).toContain('2 notes, open a new unsaved note');
    expect(html).toContain(new Date(Date.UTC(2026, 11, 2)).toLocaleString('en-US'));
    expect(html).not.toContain('Private');
    expect(data.text).not.toHaveBeenCalled();
    expect(html.match(/<button\b/g)).toHaveLength(1);
    expect(data.open).not.toHaveBeenCalled();
    expect(ctx.updateConfig).not.toHaveBeenCalled();
  });
  it('updates the selected count without widening a missing explicit selection to all notes', () => {
    expect(render(['one'])).toContain('>1</strong>');
    data.snapshot!.notes = data.snapshot!.notes.filter((note) => note.id !== 'one');
    const missing = render(['one']);
    expect(missing).toContain('>0</strong>');
    expect(missing).toContain('data-state="missing"');
    expect(missing).toContain('Selection removed');
    expect(missing).not.toContain('>2</strong>');
    data.snapshot = { notes: [] };
    const empty = render();
    expect(empty).toContain('data-state="ready"');
    expect(empty).toContain('Notes · New');
    expect(empty).not.toContain('Selection removed');
  });
  it('distinguishes loading from an actual empty library and keeps its gallery preview noninteractive', () => {
    data.snapshot = null;
    const loading = render();
    expect(loading).toContain('data-state="loading"');
    expect(loading).toContain('>—</strong>');
    const preview = renderToStaticMarkup(
      createElement(NotesPreview, { instance: instance(), size, language: 'en' }),
    );
    expect(preview).toContain('Notes · New');
    expect(preview).not.toMatch(/<(button|input|a)\b/);
    expect(data.open).not.toHaveBeenCalled();
  });
});
