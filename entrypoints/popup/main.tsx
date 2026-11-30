import { useEffect, useState } from 'react';
import { Plus, Notebook, Star, SidebarSimple, Check } from '@phosphor-icons/react';
import { renderApp } from '../../src/ui/bootstrap';
import { Field } from '../../src/ui/primitives';
import { useTabvo, useT, repository, notice, act } from '../../src/ui/store';
import { getActivePage, openSidebarView } from '../../src/platform/browser';
function Popup() {
  const { snapshot, error } = useTabvo();
  const t = useT();
  const [mode, setMode] = useState<'site' | 'note'>('site');
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [folder, setFolder] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    void getActivePage()
      .then((page) => {
        if (page) {
          setUrl(page.url);
          setTitle(page.title);
        }
      })
      .catch(notice);
  }, []);
  const folders =
    snapshot?.navigation.filter(
      (item) => item.type === 'folder' && item.spaceId === snapshot.settings.currentSpaceId,
    ) ?? [];
  return (
    <main className="popup-app">
      <header className="popup-header">
        <span>
          <img src="/brand/tabvo-symbol.svg" width="25" height="25" alt="" />
          Tabvo
        </span>
        <button
          className="icon-button"
          aria-label={t('打开侧栏', 'Open sidebar')}
          onClick={() => act(openSidebarView('favorites'))}
        >
          <SidebarSimple size={19} />
        </button>
      </header>
      <div className="popup-tabs">
        <button
          className={mode === 'site' ? 'active' : ''}
          onClick={() => {
            setMode('site');
            setSaved(false);
          }}
        >
          <Star size={15} />
          {t('加收藏', 'Favorite')}
        </button>
        <button
          className={mode === 'note' ? 'active' : ''}
          onClick={() => {
            setMode('note');
            setSaved(false);
          }}
        >
          <Notebook size={15} />
          {t('速记便笺', 'Quick note')}
        </button>
      </div>
      {error && <p className="inline-error">{error}</p>}
      {saved ? (
        <div className="popup-success" role="status">
          <Check size={32} />
          <strong>{t('已加密保存到本机', 'Saved encrypted on this device')}</strong>
          <button
            className="text-button"
            onClick={() => {
              setSaved(false);
              setBody('');
            }}
          >
            {t('再添加一条', 'Add another')}
          </button>
        </div>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!snapshot) return;
            setBusy(true);
            const task =
              mode === 'site'
                ? repository.createNavigation({
                    type: 'site',
                    title,
                    url,
                    spaceId: snapshot.settings.currentSpaceId,
                    folderId: folder || null,
                  })
                : repository.createNote({
                    title: body.split('\n')[0]?.slice(0, 80) || t('速记便笺', 'Quick note'),
                    body,
                  });
            void task
              .then(() => setSaved(true))
              .catch(notice)
              .finally(() => setBusy(false));
          }}
        >
          {mode === 'site' ? (
            <>
              <Field label={t('标题', 'Title')}>
                <input required value={title} onChange={(e) => setTitle(e.target.value)} />
              </Field>
              <Field label={t('网址', 'URL')}>
                <input
                  type="url"
                  required
                  value={url}
                  placeholder="https://"
                  onChange={(e) => setUrl(e.target.value)}
                />
              </Field>
              <Field label="Space">
                <select
                  value={snapshot?.settings.currentSpaceId ?? ''}
                  onChange={(e) => {
                    setFolder('');
                    act(repository.updateSettings({ currentSpaceId: e.target.value }));
                  }}
                >
                  {snapshot?.spaces.map((space) => (
                    <option value={space.id} key={space.id}>
                      {space.icon} {space.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={t('文件夹', 'Folder')}>
                <select value={folder} onChange={(e) => setFolder(e.target.value)}>
                  <option value="">{t('根目录', 'Root')}</option>
                  {folders.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.title}
                    </option>
                  ))}
                </select>
              </Field>
            </>
          ) : (
            <Field label={t('便笺正文', 'Note')}>
              <textarea
                autoFocus
                required
                rows={7}
                placeholder={t('快速记下来…', 'Jot it down…')}
                value={body}
                onChange={(e) => setBody(e.target.value)}
              />
            </Field>
          )}
          <button className="primary popup-save" type="submit" disabled={busy || !snapshot}>
            <Plus size={16} />
            {busy ? t('保存中…', 'Saving…') : t('保存到本机', 'Save on this device')}
          </button>
          <p className="hint">{t('先保存，再关闭此窗口。', 'Save before closing this popup.')}</p>
        </form>
      )}
    </main>
  );
}
renderApp(<Popup />);
