import type { WidgetPreviewProps } from '../../widget-system/contract';
import { calendarDate } from './dates';
import type { CalendarConfig } from './config';
import './styles.css';
export function CalendarPreview({ size, language }: WidgetPreviewProps<CalendarConfig>) {
  if (size.id === 'compact')
    return (
      <div
        className="calendar-card calendar-card-compact calendar-preview"
        data-size={size.id}
        aria-hidden="true"
      >
        <span className="calendar-summary-date">
          <small>{language === 'en' ? 'Fri' : '周五'}</small>
          <strong>4</strong>
        </span>
        <span className="calendar-compact-count">{language === 'en' ? '2 events' : '2 项'}</span>
      </div>
    );
  const today = calendarDate(new Date(), 'local');
  return (
    <div className="calendar-card calendar-preview" data-size={size.id}>
      <span className="calendar-summary-date">
        <small>{language === 'en' ? 'Today' : '今天'}</small>
        <strong>{Number(today.slice(8))}</strong>
      </span>
      <span className="calendar-preview-label">
        {language === 'en' ? 'Calendar & upcoming events' : '日历与近期日程'}
      </span>
    </div>
  );
}
