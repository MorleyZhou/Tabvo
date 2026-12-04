import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import {
  createEmptyFolioDocument,
  type FolioDocument,
  type FolioJSONContent,
} from '@futelab/folio/core';
import {
  isNoteContentEmpty,
  noteContentText,
  readNoteContent,
  writeNoteContent,
} from '../src/widgets/notes/content';
import { TabvoRepository } from '../src/data/repository';
import type { EncryptedRecord } from '../src/data/crypto';

const text = (value: string) => ({ type: 'text', text: value });
const paragraph = (value = '') => ({
  type: 'paragraph',
  ...(value ? { content: [text(value)] } : {}),
});
const document = (...content: FolioJSONContent[]): FolioDocument => ({ type: 'doc', content });
const prefix = 'tabvo:folio:1\n';
const pixel =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=';

describe('note content persistence', () => {
  it('keeps old text, blank lines and literal JSON as paragraphs without treating them as a snapshot', () => {
    const literal = '{"format":"folio","version":1,"document":{"type":"doc"}}';
    const original = `First line\r\n\r\n${literal}\n<p>literal HTML</p>\n`;
    const parsed = readNoteContent(original);
    expect(parsed).toEqual(
      document(
        paragraph('First line'),
        paragraph(),
        paragraph(literal),
        paragraph('<p>literal HTML</p>'),
        paragraph(),
      ),
    );
    expect(noteContentText(original)).toBe(original);
    expect(readNoteContent(writeNoteContent(parsed))).toEqual(parsed);
  });

  it('round-trips rich blocks and marks without flattening or changing its input', () => {
    const rich = document(
      { type: 'heading', attrs: { level: 2 }, content: [text('Planning')] },
      {
        type: 'paragraph',
        content: [
          {
            ...text('Bold link'),
            marks: [{ type: 'bold' }, { type: 'link', attrs: { href: 'https://example.com/' } }],
          },
          { type: 'hardBreak' },
          { type: 'mention', attrs: { id: 'alice', label: 'Alice' } },
        ],
      },
      {
        type: 'orderedList',
        attrs: { start: 3 },
        content: [{ type: 'listItem', content: [paragraph('Third')] }],
      },
      {
        type: 'taskList',
        content: [{ type: 'taskItem', attrs: { checked: true }, content: [paragraph('Done')] }],
      },
      {
        type: 'codeBlock',
        attrs: { language: 'typescript' },
        content: [text('const answer = 42;')],
      },
      {
        type: 'table',
        content: [
          {
            type: 'tableRow',
            content: [
              { type: 'tableCell', content: [paragraph('A')] },
              { type: 'tableCell', content: [paragraph('B')] },
            ],
          },
        ],
      },
      {
        type: 'image',
        attrs: { src: 'https://example.com/picture.png', alt: 'Diagram', caption: 'Architecture' },
      },
    );
    const original = structuredClone(rich);
    const stored = writeNoteContent(rich);
    expect(stored.startsWith(prefix)).toBe(true);
    expect(JSON.parse(stored.slice(prefix.length))).toMatchObject({ format: 'folio', version: 1 });
    expect(readNoteContent(stored)).toEqual(original);
    expect(rich).toEqual(original);
    expect(noteContentText(stored)).toBe(
      'Planning\nBold link\nAlice\nThird\nDone\nconst answer = 42;\nA\tB\nArchitecture',
    );
  });

  it('accepts a local raster PNG data URL through the same validation used for saved content', () => {
    const image = document({ type: 'image', attrs: { src: pixel } });
    expect(readNoteContent(writeNoteContent(image))).toEqual(image);
    expect(noteContentText(writeNoteContent(image))).toBe('图片');
    expect(isNoteContentEmpty(writeNoteContent(image))).toBe(false);
  });

  it.each([
    prefix + '{not JSON',
    prefix + JSON.stringify({ type: 'doc', content: [paragraph('Unwrapped')] }),
    prefix + JSON.stringify({ format: 'folio', version: 2, document: createEmptyFolioDocument() }),
    prefix +
      JSON.stringify({
        format: 'folio',
        version: 1,
        document: { type: 'doc', content: [{ type: 'unknownBlock' }] },
      }),
    'tabvo:folio:2\n' +
      JSON.stringify({ format: 'folio', version: 1, document: createEmptyFolioDocument() }),
  ])('preserves malformed or unsupported saved content instead of repairing it: %s', (body) => {
    expect(() => readNoteContent(body)).toThrow();
    expect(noteContentText(body)).toBe('正文暂时无法读取');
    expect(noteContentText(body, 'Content unavailable')).toBe('Content unavailable');
    expect(isNoteContentEmpty(body)).toBe(false);
  });

  it('rejects unsafe URLs both on write and when reading a saved snapshot', () => {
    const unsafe = document({ type: 'image', attrs: { src: 'javascript:alert(1)' } });
    expect(() => writeNoteContent(unsafe)).toThrow();
    expect(() =>
      readNoteContent(prefix + JSON.stringify({ format: 'folio', version: 1, document: unsafe })),
    ).toThrow();
    expect(() =>
      writeNoteContent(
        document({
          type: 'paragraph',
          content: [
            { ...text('link'), marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }] },
          ],
        }),
      ),
    ).toThrow();
  });

  it('rejects invalid rich structures before they can be persisted', () => {
    expect(() =>
      writeNoteContent(document({ type: 'table', content: [paragraph('Not a row')] })),
    ).toThrow();
  });
});

describe('note content summaries', () => {
  it('extracts nested blocks, bookmark metadata and mentions as readable text', () => {
    const rich = document(
      { type: 'blockquote', content: [paragraph('Quoted')] },
      { type: 'callout', content: [paragraph('Remember')] },
      {
        type: 'details',
        content: [
          { type: 'detailsSummary', content: [text('More')] },
          { type: 'detailsContent', content: [paragraph('Details')] },
        ],
      },
      {
        type: 'bookmark',
        attrs: { url: 'https://example.com/', title: 'Guide', description: 'Read this' },
      },
      { type: 'paragraph', content: [{ type: 'mention', attrs: { id: 'person-7' } }] },
    );
    expect(noteContentText(writeNoteContent(rich))).toBe(
      'Quoted\nRemember\nMore\nDetails\nGuide\nRead this\nperson-7',
    );
  });

  it.each(['', ' \t\n\r\n'])(
    'recognizes blank plain and rich text without writing anything: %j',
    (body) => {
      expect(isNoteContentEmpty(body)).toBe(true);
      expect(isNoteContentEmpty(writeNoteContent(readNoteContent(body)))).toBe(true);
    },
  );

  it('keeps visible text and intentionally inserted structures nonempty', () => {
    for (const content of [
      document(paragraph('Something')),
      document({ type: 'horizontalRule' }),
      document({
        type: 'taskList',
        content: [{ type: 'taskItem', attrs: { checked: false }, content: [paragraph()] }],
      }),
      document({
        type: 'table',
        content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [paragraph()] }] }],
      }),
    ])
      expect(isNoteContentEmpty(writeNoteContent(content))).toBe(false);
  });
});

describe('encrypted rich note storage', () => {
  it('preserves embedded images and structure across reopening, history creation and restoration', async () => {
    const databaseName = `tabvo-rich-note-${crypto.randomUUID()}`;
    const repositories: TabvoRepository[] = [];
    const open = () => {
      const repository = new TabvoRepository({ databaseName, broadcast: false });
      repositories.push(repository);
      return repository;
    };
    const privateText = 'private-rich-note-text-unique';
    const original = document(
      { type: 'heading', attrs: { level: 2 }, content: [text('Private heading')] },
      { type: 'paragraph', content: [{ ...text(privateText), marks: [{ type: 'bold' }] }] },
      { type: 'image', attrs: { src: pixel, caption: 'Local raster' } },
      {
        type: 'table',
        content: [
          {
            type: 'tableRow',
            content: [
              { type: 'tableHeader', content: [paragraph('Name')] },
              { type: 'tableCell', content: [paragraph('Alice')] },
            ],
          },
        ],
      },
    );
    const originalBody = writeNoteContent(original);
    const updated = document(...original.content!, paragraph('Second version'));
    const updatedBody = writeNoteContent(updated);
    try {
      const first = open();
      const created = await first.createNote({ title: 'Private title', body: originalBody });
      await first.close();

      const reopened = open();
      const loaded = (await reopened.readSnapshot()).notes.find((note) => note.id === created.id)!;
      expect(loaded.body).toBe(originalBody);
      expect(readNoteContent(loaded.body)).toEqual(original);
      await reopened.updateNote(created.id, { title: 'Revised title', body: updatedBody });
      const edited = await reopened.readSnapshot();
      const history = edited.noteHistory.filter((version) => version.noteId === created.id);
      expect(history).toHaveLength(1);
      expect(history[0]!.body).toBe(originalBody);
      expect(readNoteContent(history[0]!.body)).toEqual(original);
      expect(readNoteContent(edited.notes.find((note) => note.id === created.id)!.body)).toEqual(
        updated,
      );

      await reopened.restoreNoteHistory(created.id, history[0]!.id);
      await reopened.close();
      const restored = await open().readSnapshot();
      expect(restored.notes.find((note) => note.id === created.id)).toMatchObject({
        title: 'Private title',
        body: originalBody,
      });
      expect(readNoteContent(restored.notes.find((note) => note.id === created.id)!.body)).toEqual(
        original,
      );
      expect(restored.noteHistory.filter((version) => version.noteId === created.id)).toEqual(
        expect.arrayContaining([expect.objectContaining({ body: updatedBody })]),
      );

      const database = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(databaseName);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      try {
        const records = await new Promise<EncryptedRecord[]>((resolve, reject) => {
          const transaction = database.transaction('records', 'readonly');
          const request = transaction.objectStore('records').getAll();
          transaction.oncomplete = () => resolve(request.result as EncryptedRecord[]);
          transaction.onabort = () => reject(transaction.error);
          request.onerror = () => reject(request.error);
        });
        const noteRecords = records.filter((record) =>
          ['notes', 'note_history'].includes(record.namespace),
        );
        expect(noteRecords).toHaveLength(3);
        for (const record of noteRecords) {
          expect(record).not.toHaveProperty('body');
          expect(record).not.toHaveProperty('title');
          expect(record.ciphertext).toBeInstanceOf(ArrayBuffer);
          expect(record.ciphertext.byteLength).toBeGreaterThan(0);
          const stored = JSON.stringify(record) + new TextDecoder().decode(record.ciphertext);
          for (const sensitive of [privateText, pixel, originalBody, updatedBody, prefix])
            expect(stored).not.toContain(sensitive);
        }
      } finally {
        database.close();
      }
    } finally {
      await Promise.all(repositories.map((repository) => repository.close()));
    }
  });
});
