import { describe, expect, it } from 'vitest';
import type { NavigationItem } from '../src/data/types';
import {
  getSiteDropPlacement,
  parseFavoriteDrag,
  resolveFavoriteDrop,
  type FavoriteDragPayload,
} from '../src/widgets/favorites/drag';

const drag: FavoriteDragPayload = {
  version: 1,
  id: 'source',
  spaceId: 'work',
  token: 'drag-session-1',
};

function site(id: string, order: number, folderId: string | null = null): NavigationItem {
  return {
    id,
    type: 'site',
    title: id,
    url: `https://${id}.example/`,
    spaceId: 'work',
    folderId,
    order,
  };
}

function folder(id: string, order: number): NavigationItem {
  return { id, type: 'folder', title: id, spaceId: 'work', folderId: null, order };
}

describe('favorite drag payload', () => {
  it('accepts only a bounded, versioned internal drag descriptor', () => {
    expect(parseFavoriteDrag(JSON.stringify(drag))).toEqual(drag);
    for (const value of [
      '',
      'not json',
      'null',
      '[]',
      JSON.stringify({ ...drag, version: '1' }),
      JSON.stringify({ ...drag, token: '' }),
      JSON.stringify({ ...drag, id: 'javascript:alert(1)' }),
      JSON.stringify({ ...drag, spaceId: '<script>' }),
      JSON.stringify({ ...drag, id: 'a'.repeat(201) }),
      JSON.stringify({ ...drag, id: ' source' }),
      JSON.stringify({ ...drag, url: 'https://outside.example/' }),
      `${' '.repeat(1025)}${JSON.stringify(drag)}`,
    ]) {
      expect(parseFavoriteDrag(value)).toBeNull();
    }
  });
});

describe('site drop zones', () => {
  it('keeps a broad middle stacking zone and uses only the row edges for ordering', () => {
    expect(getSiteDropPlacement(100, 100, 44)).toBe('before');
    expect(getSiteDropPlacement(110.9, 100, 44)).toBe('before');
    expect(getSiteDropPlacement(111, 100, 44)).toBe('group');
    expect(getSiteDropPlacement(122, 100, 44)).toBe('group');
    expect(getSiteDropPlacement(133, 100, 44)).toBe('group');
    expect(getSiteDropPlacement(133.1, 100, 44)).toBe('after');
    expect(getSiteDropPlacement(150, 100, 44)).toBe('after');
  });

  it('handles invalid geometry deterministically instead of producing a spurious ordering edge', () => {
    for (const [y, top, height] of [
      [NaN, 100, 44],
      [120, Infinity, 44],
      [120, 100, 0],
      [120, 100, -44],
    ]) {
      expect(getSiteDropPlacement(y!, top!, height!)).toBe('group');
    }
  });
});

describe('favorite drop resolution', () => {
  it('moves a nested page before the first root folder or after it without nesting folders', () => {
    const navigation = [
      folder('first', 0),
      folder('next', 1),
      folder('from', 2),
      site('source', 0, 'from'),
    ];
    expect(
      resolveFavoriteDrop(navigation, drag, { kind: 'folder', id: 'first', placement: 'before' }),
    ).toEqual({ kind: 'move', id: 'source', folderId: null, beforeId: 'first' });
    expect(
      resolveFavoriteDrop(navigation, drag, { kind: 'folder', id: 'first', placement: 'after' }),
    ).toEqual({ kind: 'move', id: 'source', folderId: null, beforeId: 'next' });
  });

  it('excludes the dragged item before locating an after anchor within the same folder', () => {
    const navigation = [
      folder('tools', 0),
      site('target', 0, 'tools'),
      site('source', 1, 'tools'),
      site('next', 2, 'tools'),
    ];
    expect(
      resolveFavoriteDrop(navigation, drag, { kind: 'site', id: 'target', placement: 'after' }),
    ).toEqual({
      kind: 'move',
      id: 'source',
      folderId: 'tools',
      beforeId: 'next',
    });
    expect(
      resolveFavoriteDrop(navigation, drag, { kind: 'site', id: 'next', placement: 'after' }),
    ).toEqual({
      kind: 'move',
      id: 'source',
      folderId: 'tools',
      beforeId: null,
    });
  });

  it('preserves root folder anchors and stable order when sibling order values tie', () => {
    const navigation = [
      site('source', -1),
      site('target', 0),
      folder('tools', 0),
      site('later', 0),
    ];
    expect(
      resolveFavoriteDrop(navigation, drag, { kind: 'site', id: 'target', placement: 'after' }),
    ).toEqual({
      kind: 'move',
      id: 'source',
      folderId: null,
      beforeId: 'tools',
    });
  });

  it('uses the complete destination sibling list when moving across folders', () => {
    const navigation = [
      folder('from', 0),
      folder('to', 1),
      site('source', 4, 'from'),
      site('target', 10, 'to'),
      site('anchor', 11, 'to'),
      site('unrelated', 10.5, 'from'),
      { ...site('other-space', 10.1, 'to'), spaceId: 'personal' },
    ];
    expect(
      resolveFavoriteDrop(navigation, drag, { kind: 'site', id: 'target', placement: 'after' }),
    ).toEqual({
      kind: 'move',
      id: 'source',
      folderId: 'to',
      beforeId: 'anchor',
    });
    expect(
      resolveFavoriteDrop(navigation, drag, { kind: 'site', id: 'target', placement: 'before' }),
    ).toEqual({
      kind: 'move',
      id: 'source',
      folderId: 'to',
      beforeId: 'target',
    });
  });

  it('distinguishes stacking from moving into a folder or out to the root', () => {
    const navigation = [folder('tools', 0), site('source', 0), site('target', 0, 'tools')];
    expect(
      resolveFavoriteDrop(navigation, drag, { kind: 'site', id: 'target', placement: 'group' }),
    ).toEqual({
      kind: 'group',
      sourceId: 'source',
      targetId: 'target',
    });
    expect(resolveFavoriteDrop(navigation, drag, { kind: 'folder', id: 'tools' })).toEqual({
      kind: 'move',
      id: 'source',
      folderId: 'tools',
      beforeId: null,
    });
    expect(resolveFavoriteDrop(navigation, drag, { kind: 'root' })).toEqual({
      kind: 'move',
      id: 'source',
      folderId: null,
      beforeId: null,
    });
  });

  it('rejects stale drags, self drops, folder sources, cross-space targets, and broken folders', () => {
    const navigation = [
      site('source', 0),
      site('target', 1),
      folder('tools', 2),
      { ...site('other-site', 0), spaceId: 'personal' },
      { ...folder('other-folder', 0), spaceId: 'personal' },
      site('orphan', 1, 'missing-folder'),
      site('wrong-parent', 2, 'other-folder'),
    ];
    expect(
      resolveFavoriteDrop(navigation, { ...drag, id: 'deleted' }, { kind: 'root' }),
    ).toBeNull();
    expect(resolveFavoriteDrop(navigation, { ...drag, id: 'tools' }, { kind: 'root' })).toBeNull();
    expect(
      resolveFavoriteDrop(navigation, { ...drag, spaceId: 'personal' }, { kind: 'root' }),
    ).toBeNull();
    for (const id of ['source', 'deleted', 'tools', 'other-site', 'orphan', 'wrong-parent']) {
      expect(
        resolveFavoriteDrop(navigation, drag, { kind: 'site', id, placement: 'group' }),
      ).toBeNull();
    }
    for (const id of ['target', 'deleted', 'other-folder']) {
      expect(resolveFavoriteDrop(navigation, drag, { kind: 'folder', id })).toBeNull();
    }
  });

  it('does not modify the snapshot while finding an anchor in an unsorted list', () => {
    const navigation = [
      site('next', 20),
      site('source', 5),
      site('target', 10),
      folder('tools', 15),
    ];
    const before = structuredClone(navigation);
    navigation.forEach(Object.freeze);
    Object.freeze(navigation);
    expect(
      resolveFavoriteDrop(navigation, drag, { kind: 'site', id: 'target', placement: 'after' }),
    ).toMatchObject({ beforeId: 'tools' });
    expect(navigation).toEqual(before);
  });
});
