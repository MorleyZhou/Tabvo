import { Button } from '../../components/ui/button';
import { eventRangeLabel, type EventRange, type CalendarLanguage } from './dates';
export function EventRow({
  event,
  zone,
  language,
  color,
  disabled = false,
  selected = false,
  open,
}: {
  event: EventRange & { readonly id: string; readonly title: string };
  zone: string;
  language: CalendarLanguage;
  color?: string;
  disabled?: boolean;
  selected?: boolean;
  open: () => void;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      className="calendar-event-row"
      disabled={disabled}
      data-selected={selected || undefined}
      aria-current={selected ? 'page' : undefined}
      onClick={open}
    >
      <span
        className="calendar-event-color"
        style={{ background: color ?? 'var(--primary)' }}
        aria-hidden="true"
      />
      <span className="calendar-event-copy">
        <strong>{event.title}</strong>
        <small>{eventRangeLabel(event, zone, language)}</small>
      </span>
    </Button>
  );
}
