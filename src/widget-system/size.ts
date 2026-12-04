import type { WidgetSize } from './contract';

/** All sizes display their actual grid geometry; content is owned by the widget. */
export function formatWidgetSize(size: Pick<WidgetSize, 'columns' | 'rows'>): string {
  return `${size.columns}×${size.rows}`;
}
