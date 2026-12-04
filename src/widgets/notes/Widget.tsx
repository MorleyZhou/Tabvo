import type { WidgetViewProps } from '../../widget-system/contract';
import { useTabvo, useT } from '../../ui/store';
import { selectNotes, type NotesConfig } from './config';
import { openWorkspaceNoteFromWidget } from './navigation';
import { noteContentText } from './content';
import './widget.css';

export function NotesWidget({ instance, size, ctx }: WidgetViewProps<NotesConfig>) {
  const { snapshot } = useTabvo();
  const t = useT();
  const notes = selectNotes(snapshot?.notes ?? [], instance.config);
  const compact = size.id === '1x1';
  const detailed = size.id === '2x2';
  const count = compact ? 1 : detailed ? 4 : 3;
  const locale = ctx.language === 'en' ? 'en-US' : 'zh-CN';
  const disabled = ctx.editing || ctx.visibility !== 'active' || ctx.signal.aborted;
  function openNote() {
    if (disabled || ctx.signal.aborted) return;
    try {
      void openWorkspaceNoteFromWidget(instance.instanceId).catch(ctx.reportError);
    } catch (error) {
      ctx.reportError(error);
    }
  }
  if (size.id === 'compact') {
    const latest = notes[0];
    const missing = !!snapshot && instance.config.noteIds.length > 0 && !notes.length;
    const detail = !snapshot
      ? t('正在读取便笺', 'Loading notes')
      : latest
        ? t('最近更新：', 'Last updated: ') + new Date(latest.updatedAt).toLocaleString(locale)
        : missing
          ? t('所选便笺已不存在。', 'The selected notes are no longer available.')
          : t('还没有便笺。', 'No notes yet.');
    return (
      <button
        type="button"
        data-widget-drag-surface
        className="notes-widget-compact"
        data-state={!snapshot ? 'loading' : missing ? 'missing' : 'ready'}
        data-count-wide={notes.length >= 1000 || undefined}
        disabled={disabled}
        title={detail}
        aria-label={
          snapshot
            ? t(
                `${notes.length} 条便笺，打开未保存的空白新稿`,
                `${notes.length} notes, open a new unsaved note`,
              )
            : t('正在读取便笺，打开未保存的空白新稿', 'Loading notes, open a new unsaved note')
        }
        onClick={openNote}
      >
        <strong>{snapshot ? notes.length : '—'}</strong>
        <span>
          {missing ? t('所选已移除', 'Selection removed') : t('便笺 · 新稿', 'Notes · New')}
        </span>
      </button>
    );
  }
  return (
    <section
      className="notes-widget"
      data-size={size.id}
      data-editing={ctx.editing || undefined}
      aria-label={t('便笺卡片', 'Notes card')}
    >
      <button
        data-widget-drag-surface
        className="notes-widget-open"
        type="button"
        disabled={disabled}
        aria-label={t('打开便笺工作台', 'Open notes workspace')}
        onClick={openNote}
      />
      <div className="notes-widget-heading">
        <span>{t('便笺', 'Notes')}</span>
      </div>
      {notes.length ? (
        <div className="notes-widget-list">
          {notes.slice(0, count).map((note) => {
            const updatedAt = new Date(note.updatedAt);
            return (
              <button
                key={note.id}
                type="button"
                data-widget-drag-surface
                aria-label={t(
                  `${note.title} · 打开便笺工作台`,
                  `${note.title} · Open notes workspace`,
                )}
                disabled={disabled}
                onClick={openNote}
              >
                <span className="notes-widget-copy">
                  <strong>{note.title}</strong>
                  {detailed && (
                    <small>
                      {noteContentText(note.body, t('正文暂时无法读取', 'Content unavailable')) ||
                        t('还没有正文', 'No text yet')}
                    </small>
                  )}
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
        </div>
      )}
    </section>
  );
}
