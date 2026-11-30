import { useState } from 'react';
import {
  ClockCounterClockwise,
  Plus,
  ArrowCounterClockwise,
  Trash,
  LockSimple,
  Browser,
} from '@phosphor-icons/react';
import { Modal, Empty, Field } from '../ui/primitives';
import { useTabvo, useT, repository, notice, act } from '../ui/store';
import {
  captureCurrentWindow,
  captureSpaceFavorites,
  restoreSessionTabs,
} from '../platform/sessions';
import type { Session } from '../data/repository';
export function Sessions({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (value: boolean) => void;
}) {
  const { snapshot } = useTabvo();
  const t = useT();
  const [preview, setPreview] = useState<Session | null>(null);
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [restore, setRestore] = useState<Session | null>(null);
  const [result, setResult] = useState('');
  if (!snapshot) return null;
  const space = snapshot.spaces.find((s) => s.id === snapshot.settings.currentSpaceId)!;
  const defaultTitle = `${t('会话', 'Session')} · ${new Date().toLocaleString()}`;
  function capture() {
    // Request permissions synchronously in this button's user gesture.
    const task = captureCurrentWindow();
    setBusy(true);
    void task
      .then((value) => repository.saveSession({ title: title.trim() || defaultTitle, ...value }))
      .then(() => {
        setTitle('');
        notice(t('会话已加密保存', 'Session saved encrypted'), 'success');
      })
      .catch(notice)
      .finally(() => setBusy(false));
  }
  return (
    <>
      <Modal
        open={open}
        onOpenChange={onOpenChange}
        title={t('本机会话', 'Local sessions')}
        description={t(
          '保存时才读取标签。仅存本机，不参与同步与完整备份。',
          'Tabs are read only when you save. Sessions stay on this device, outside sync and full backups.',
        )}
        wide
      >
        <div className="session-capture">
          <Field label={t('会话名称', 'Session name')}>
            <input
              value={title}
              placeholder={defaultTitle}
              maxLength={200}
              onChange={(e) => setTitle(e.target.value)}
            />
          </Field>
          <div className="button-row">
            <button className="primary" disabled={busy} onClick={capture}>
              <Plus size={16} />
              {t('保存当前窗口', 'Save current window')}
            </button>
            <button
              className="secondary"
              disabled={busy}
              onClick={() => {
                setBusy(true);
                void Promise.resolve()
                  .then(() =>
                    repository.saveSession({
                      title:
                        title.trim() || `${space.name} · ${t('收藏快照', 'Favorites snapshot')}`,
                      ...captureSpaceFavorites(
                        snapshot.navigation.filter((n) => n.spaceId === space.id),
                      ),
                    }),
                  )
                  .then(() => {
                    setTitle('');
                    notice(t('收藏快照已保存', 'Favorites snapshot saved'), 'success');
                  })
                  .catch(notice)
                  .finally(() => setBusy(false));
              }}
            >
              {t('保存当前 Space 收藏', 'Save Space favorites')}
            </button>
          </div>
          <p className="hint">
            {t(
              'Space 快照来自收藏网址；Space 不关联浏览器活动标签。',
              'A Space snapshot uses its favorite URLs; Spaces do not own live browser tabs.',
            )}
          </p>
        </div>
        {snapshot.sessions.length === 0 ? (
          <Empty
            icon={<ClockCounterClockwise size={28} />}
            title={t('稍后，从这里继续', 'Pick up where you left off')}
          >
            {t(
              '预览不会打开标签；恢复前需要确认。',
              'Preview opens no tabs. Restore asks for confirmation.',
            )}
          </Empty>
        ) : (
          <div className="session-list">
            {[...snapshot.sessions].reverse().map((session) => (
              <div className="session-row" key={session.id}>
                <button className="session-preview-button" onClick={() => setPreview(session)}>
                  <Browser size={20} />
                  <span>
                    <strong>{session.title}</strong>
                    <small>
                      {session.tabs.length} {t('个标签', 'tabs')} ·{' '}
                      {new Date(session.createdAt).toLocaleString()}
                    </small>
                  </span>
                </button>
                <button
                  className="icon-button"
                  aria-label={t('恢复会话', 'Restore session')}
                  onClick={() => setRestore(session)}
                  disabled={busy}
                >
                  <ArrowCounterClockwise size={17} />
                </button>
                <button
                  className="icon-button"
                  aria-label={t('删除会话', 'Delete session')}
                  onClick={() => {
                    if (confirm(t('删除这个本机会话？', 'Delete this local session?')))
                      act(repository.deleteSession(session.id));
                  }}
                >
                  <Trash size={17} />
                </button>
              </div>
            ))}
          </div>
        )}
        <div className="privacy-line">
          <LockSimple size={13} />
          <span>
            {snapshot.sessions.length}/50 ·{' '}
            {snapshot.sessions.reduce((sum, s) => sum + s.tabs.length, 0)}/2000 {t('标签', 'tabs')}
          </span>
        </div>
        {result && (
          <p role="status" className="hint">
            {result}
          </p>
        )}
      </Modal>
      <Modal
        open={!!preview}
        onOpenChange={(value) => {
          if (!value) setPreview(null);
        }}
        title={preview?.title ?? ''}
        description={t('只读预览，不会打开任何页面。', 'Read-only preview. No pages are opened.')}
        wide
      >
        <ol className="session-tabs">
          {preview?.tabs.map((tab, i) => (
            <li key={i}>
              <strong>
                {tab.pinned ? '● ' : ''}
                {tab.title}
              </strong>
              <span>{tab.url}</span>
              {tab.group && (
                <small>{preview.groups.find((group) => group.id === tab.group)?.title}</small>
              )}
            </li>
          ))}
        </ol>
      </Modal>
      <Modal
        open={!!restore}
        onOpenChange={(value) => {
          if (!value) setRestore(null);
        }}
        title={t('恢复这个会话？', 'Restore this session?')}
        description={t(
          `将按每批最多 10 个，打开 ${restore?.tabs.length ?? 0} 个后台标签。会话会保留。`,
          `Opens ${restore?.tabs.length ?? 0} background tabs in batches of up to 10. The saved session is kept.`,
        )}
      >
        <div className="dialog-actions">
          <button className="secondary" onClick={() => setRestore(null)}>
            {t('取消', 'Cancel')}
          </button>
          <button
            className="primary"
            disabled={busy}
            onClick={() => {
              if (!restore) return;
              setBusy(true);
              void restoreSessionTabs(restore.tabs, restore.groups)
                .then((value) => {
                  setResult(
                    `${t('已打开', 'Opened')} ${value.opened} ${t('个标签', 'tabs')}${value.warnings.length ? ` · ${value.warnings.join(' ')}` : ''}`,
                  );
                  setRestore(null);
                })
                .catch(notice)
                .finally(() => setBusy(false));
            }}
          >
            {t('恢复', 'Restore')}
          </button>
        </div>
      </Modal>
    </>
  );
}
