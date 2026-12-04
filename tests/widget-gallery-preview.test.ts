import { describe, expect, it } from 'vitest';
import { galleryPreviewGeometry } from '../src/workspace/gallery-preview';

describe('component-independent gallery preview geometry', () => {
  it('keeps a one-cell preview small instead of reserving a full expanded frame', () => {
    const compact = galleryPreviewGeometry({ columns: 1, rows: 1 });
    const expanded = galleryPreviewGeometry({ columns: 4, rows: 4 });
    expect(compact).toMatchObject({ base: true, width: 56, height: 56, scale: 1 });
    expect(expanded.height).toBe(112);
    expect(expanded.width).toBe(112);
    expect(compact.height).toBeLessThan(expanded.height);
  });
  it('fits every legal grid shape in a narrow gallery while retaining its declared ratio', () => {
    for (let columns = 1; columns <= 14; columns++) {
      for (let rows = 1; rows <= 10; rows++) {
        const result = galleryPreviewGeometry({ columns, rows }, 160, 96);
        expect(result.width).toBeGreaterThan(0);
        expect(result.height).toBeGreaterThan(0);
        expect(result.width).toBeLessThanOrEqual(160 + 1e-10);
        expect(result.height).toBeLessThanOrEqual(96 + 1e-10);
        expect(result.width / result.height).toBeCloseTo(columns / rows);
        expect(result.nativeWidth * result.scale).toBeCloseTo(result.width);
        expect(result.nativeHeight * result.scale).toBeCloseTo(result.height);
      }
    }
  });
  it('scales wide miniature content as a whole instead of clipping its fixed text heights', () => {
    const size = { id: 'future-wide', columns: 8, rows: 2 };
    const wide = galleryPreviewGeometry(size);
    expect(wide).toMatchObject({ width: 216, height: 54, nativeWidth: 448, nativeHeight: 112 });
    const small = galleryPreviewGeometry(size, 128);
    expect(small).toMatchObject({ width: 128, height: 32 });
    expect(small.scale).toBeLessThan(wide.scale);
  });
  it.each([
    { columns: 0, rows: 1 },
    { columns: 1, rows: -1 },
    { columns: 1.5, rows: 2 },
    { columns: Infinity, rows: 1 },
  ])('rejects invalid declared dimensions %j', (size) => {
    expect(() => galleryPreviewGeometry(size)).toThrow(RangeError);
  });
  it.each([0, -1, NaN, Infinity])('rejects invalid available space %i', (limit) => {
    expect(() => galleryPreviewGeometry({ columns: 1, rows: 1 }, limit)).toThrow(RangeError);
    expect(() => galleryPreviewGeometry({ columns: 1, rows: 1 }, 216, limit)).toThrow(RangeError);
  });
});
