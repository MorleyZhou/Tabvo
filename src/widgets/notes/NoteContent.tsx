import { useMemo, useState } from 'react';
import { FolioEditor } from '@futelab/folio/react';
import { FolioReader } from '@futelab/folio/reader';
import '@futelab/folio/styles.css';
import { useTabvo, useT } from '../../ui/store';
import { isNoteContentEmpty, readNoteContent, writeNoteContent } from './content';
import './folio.css';

// Images remain in the encrypted note rather than being uploaded to a service.
// Leave room for base64, document metadata, and the repository's bounded history.
const imageByteLimit = 192 * 1024;
async function uploadLocalImage(file: File, english: boolean): Promise<string> {
  if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type))
    throw new Error(
      english ? 'Choose a PNG, JPEG, WebP, or GIF image.' : '请选择 PNG、JPEG、WebP 或 GIF 图片。',
    );
  if (file.size > imageByteLimit)
    throw new Error(english ? 'Images must be no larger than 192 KB.' : '图片不能超过 192 KB。');
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () =>
      reject(new Error(english ? 'Could not read the image.' : '无法读取图片。'));
    reader.onabort = () =>
      reject(new Error(english ? 'Image loading was cancelled.' : '图片读取已取消。'));
    reader.readAsDataURL(file);
  });
}

/** The document ID changes only when navigating to another note or a fresh draft. */
export function NoteContent({
  documentId,
  value,
  onChange,
  editable = false,
  disabled = false,
  onSave,
  onValidityChange,
}: {
  documentId: string;
  value: string;
  onChange?: (value: string) => void;
  editable?: boolean;
  disabled?: boolean;
  onSave?: () => void;
  onValidityChange?: (valid: boolean) => void;
}) {
  const t = useT();
  const { snapshot } = useTabvo();
  const [error, setError] = useState('');
  const content = useMemo(() => {
    try {
      return { document: readNoteContent(value) };
    } catch {
      // Never substitute a blank editable document for unreadable stored data.
      return { document: null };
    }
  }, [value]);
  const locale = snapshot?.settings.language === 'en' ? 'en' : 'zh-CN';
  const unreadable = t(
    '暂时无法读取正文。原始内容已保留，可从版本历史恢复。',
    'This content could not be read. It is kept unchanged; you can restore a version from history.',
  );
  return (
    <div
      className="note-folio-surface"
      role="group"
      aria-label={t('便笺正文', 'Note body')}
      onContextMenuCapture={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
          event.preventDefault();
          onSave?.();
        }
      }}
    >
      {!content.document ? (
        <p className="note-content-error" role="alert">
          {unreadable}
        </p>
      ) : editable ? (
        <FolioEditor
          documentId={documentId}
          value={content.document}
          editable={!disabled}
          locale={locale}
          placeholder={t(
            '从一个想法开始，输入 / 添加内容…',
            'Start with a thought. Type / to add blocks…',
          )}
          ui={{
            toolbar: false,
            bubbleToolbar: false,
            blockControls: false,
            tableControls: false,
            search: false,
            slashMenu: true,
          }}
          uploadImage={(file) => uploadLocalImage(file, locale === 'en')}
          onChange={(document) => {
            try {
              const next = writeNoteContent(document);
              if (next !== value) onChange?.(next);
              onValidityChange?.(true);
              setError('');
            } catch {
              onValidityChange?.(false);
              setError(
                t(
                  '正文未能保存，请检查内容后重试。',
                  'The content could not be saved. Check it and try again.',
                ),
              );
            }
          }}
          onError={(reason) => setError(reason.message)}
        />
      ) : isNoteContentEmpty(value) ? (
        <p className="note-content-empty">
          {t(
            '还没有正文。点击「编辑便笺」开始书写。',
            'No text yet. Choose Edit note to start writing.',
          )}
        </p>
      ) : (
        <FolioReader
          value={content.document}
          renderError={() => <span className="note-content-error">{unreadable}</span>}
        />
      )}
      {!!error && (
        <p className="note-content-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
