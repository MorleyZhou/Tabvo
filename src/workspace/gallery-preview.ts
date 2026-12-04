import type { WidgetSize } from '../widget-system/contract';

/** A compact preview is one small cell; larger previews retain their declared aspect ratio. */
export function galleryPreviewGeometry(
  size: Pick<WidgetSize, 'columns' | 'rows'>,
  maxWidth = 216,
  maxHeight = 112,
  maxScale = 1,
) {
  if (
    !Number.isSafeInteger(size.columns) ||
    size.columns < 1 ||
    !Number.isSafeInteger(size.rows) ||
    size.rows < 1 ||
    !Number.isFinite(maxWidth) ||
    maxWidth <= 0 ||
    !Number.isFinite(maxHeight) ||
    maxHeight <= 0 ||
    !Number.isFinite(maxScale) ||
    maxScale <= 0
  )
    throw new RangeError('Invalid gallery preview bounds.');
  const base = size.columns === 1 && size.rows === 1;
  const nativeHeight = base ? 56 : 112;
  const nativeWidth = (nativeHeight * size.columns) / size.rows;
  const scale = Math.min(maxScale, maxWidth / nativeWidth, maxHeight / nativeHeight);
  return {
    base,
    nativeWidth,
    nativeHeight,
    scale,
    width: nativeWidth * scale,
    height: nativeHeight * scale,
  };
}
