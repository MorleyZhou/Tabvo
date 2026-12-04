import type { LucideIcon } from 'lucide-react';
import './widget-icon.css';

/** Optional shared UI for a widget's compact view; navigation remains module-owned. */
export function WidgetIcon({
  icon: Icon,
  title,
  onClick,
  disabled = false,
}: {
  icon: LucideIcon;
  title: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className="workspace-widget-icon"
      data-widget-drag-surface
      disabled={disabled}
      onClick={onClick}
      aria-label={title}
    >
      <span className="workspace-widget-symbol">
        <Icon size={27} strokeWidth={1.8} aria-hidden="true" />
      </span>
      <span className="workspace-widget-label">{title}</span>
    </button>
  );
}
