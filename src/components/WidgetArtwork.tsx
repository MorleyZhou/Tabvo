import type { LucideIcon } from 'lucide-react';
import type { WidgetCatalogAccent } from '../widget-system/contract';
import { cn } from '../lib/utils';
import './widget-artwork.css';

/** Decorative catalog artwork; names and interactive behavior belong to the caller. */
export function WidgetArtwork({
  icon: Icon,
  accent = 'slate',
  className,
}: {
  icon: LucideIcon;
  accent?: WidgetCatalogAccent;
  className?: string;
}) {
  return (
    <span className={cn('widget-artwork', className)} data-accent={accent} aria-hidden="true">
      <Icon className="widget-artwork-glyph size-[54%]" strokeWidth={1.8} aria-hidden="true" />
    </span>
  );
}
