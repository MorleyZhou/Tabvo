import type { WidgetPreviewProps } from '../../widget-system/contract';
import type { NotesConfig } from './config';
import './widget.css';

/** A small, component-owned visual sample; no business notes are copied into it. */
export function NotesPreview({ preset, language }: WidgetPreviewProps<NotesConfig>) {
  const t = (zh: string, en: string) => (language === 'en' ? en : zh);
  const compact = preset.id === 'compact-1x1';
  const detailed = preset.id === 'detail-2x2';
  return (
    <div className="notes-widget-preview" data-preset={preset.id} aria-hidden="true">
      <strong>
        {t('便笺', 'Notes')}
        <span>{t('新建', 'New')}</span>
      </strong>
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
