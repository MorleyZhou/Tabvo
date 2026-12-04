import type { WidgetPreviewProps } from '../../widget-system/contract';
import type { NotesConfig } from './config';
import './widget.css';

/** A small, component-owned visual sample; no business notes are copied into it. */
export function NotesPreview({ size, language }: WidgetPreviewProps<NotesConfig>) {
  const t = (zh: string, en: string) => (language === 'en' ? en : zh);
  const compact = size.id === '1x1';
  const detailed = size.id === '2x2';
  if (size.id === 'compact') {
    return (
      <div className="notes-widget-compact" aria-hidden="true">
        <strong>0</strong>
        <span>{t('便笺 · 新稿', 'Notes · New')}</span>
      </div>
    );
  }
  return (
    <div className="notes-widget-preview" data-size={size.id} aria-hidden="true">
      <strong>{t('便笺', 'Notes')}</strong>
      <div>
        <span>{t('Tabvo 想法', 'Tabvo ideas')}</span>
        {!compact && <small>{t('今天 09:42', 'Today 09:42')}</small>}
      </div>
      {detailed && <p>{t('留住一闪而过的想法。', 'Catch a passing thought.')}</p>}
      {!compact && (
        <div>
          <span>{t('本周待办', 'This week')}</span>
          <small>{t('昨天 18:10', 'Yesterday 18:10')}</small>
        </div>
      )}
    </div>
  );
}
