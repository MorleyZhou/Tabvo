import { Button } from '../../components/ui/button';
import type { WidgetViewProps } from '../../widget-system/contract';
import { useTabvo, useT } from '../../ui/store';
import { selectNotes, type NotesConfig } from './config';
import { openWorkspaceNoteFromWidget } from './navigation';
import './widget.css';

export function NotesWidget({ instance, preset, ctx }: WidgetViewProps<NotesConfig>) {
  const { snapshot } = useTabvo();
  const t = useT();
  const notes = selectNotes(snapshot?.notes ?? [], instance.config);
  const compact = preset.id === 'compact-1x1';
  const detailed = preset.id === 'detail-2x2';
  const count = compact ? 1 : detailed ? 4 : 3;
  const locale = ctx.language === 'en' ? 'en-US' : 'zh-CN';
  function openNote() {
    if (ctx.editing) return;
    try {
      void openWorkspaceNoteFromWidget(instance.instanceId).catch(ctx.reportError);
    } catch (error) {
      ctx.reportError(error);
    }
  }
  return (
    <section
      className="notes-widget"
      data-preset={preset.id}
      data-editing={ctx.editing || undefined}
      aria-label={t('便笺卡片', 'Notes card')}
    >
      <button
        className="notes-widget-open"
        type="button"
        disabled={ctx.editing}
        aria-label={t('打开便笺工作台', 'Open notes workspace')}
        onClick={openNote}
      />
      <div className="notes-widget-heading">
        <span>{t('便笺', 'Notes')}</span>
        <span className="notes-widget-heading-rule" aria-hidden="true" />
        <Button
          className="notes-widget-create"
          variant="ghost"
          size="xs"
          type="button"
          aria-label={t('新建便笺', 'New note')}
          disabled={ctx.editing}
          onClick={() => openNote()}
        >
          {t('新建', 'New')}
        </Button>
      </div>
      {notes.length ? (
        <div className="notes-widget-list">
          {notes.slice(0, count).map((note) => {
            const updatedAt = new Date(note.updatedAt);
            return (
              <button
                key={note.id}
                type="button"
                aria-label={t(
                  `${note.title} · 打开便笺工作台`,
                  `${note.title} · Open notes workspace`,
                )}
                disabled={ctx.editing}
                onClick={openNote}
              >
                <span className="notes-widget-copy">
                  <strong>{note.title}</strong>
                  {detailed && <small>{note.body || t('还没有正文', 'No text yet')}</small>}
                </span>
                {!compact && (
                  <time dateTime={updatedAt.toISOString()} title={updatedAt.toLocaleString(locale)}>
                    {updatedAt.toDateString() === new Date().toDateString()
                      ? t('今天', 'Today')
                      : updatedAt.toLocaleDateString(locale, {
                          month: 'numeric',
                          day: 'numeric',
                        })}{' '}
                    {updatedAt.toLocaleTimeString(locale, {
                      hour: '2-digit',
                      minute: '2-digit',
                      hour12: false,
                    })}
                  </time>
                )}
              </button>
            );
          })}
        </div>
      ) : (
        <div className="notes-widget-empty">
          <span>
            {instance.config.noteIds.length
              ? t('所选便笺已不存在。', 'The selected notes are no longer available.')
              : t('留住一闪而过的想法。', 'Catch a passing thought.')}
          </span>
          <small>{t('新建便笺', 'Create a note')}</small>
        </div>
      )}
    </section>
  );
}
