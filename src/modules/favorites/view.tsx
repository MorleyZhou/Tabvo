import { useState } from 'react';
import {
  CaretDown,
  CaretRight,
  FolderSimple,
  Globe,
  MagnifyingGlass,
  Plus,
  Notebook,
  ArrowUpRight,
} from '@phosphor-icons/react';
import { createReactView, type ViewProps } from '../../host/react-view';
import { useTabvo, useT, repository, act, notice, translate } from '../../ui/store';
import { Modal, Field, Menu, Empty } from '../../ui/primitives';
import { openUrl, getActivePage } from '../../platform/browser';
import type { Navigation, Space } from '../../data/repository';

const colors = ['#FF6A4D', '#D9C7A8', '#8EA998', '#8B9DC3', '#B395C5', '#D7AC62'];
const icons = ['●', '✦', '⌂', '◇', '☀', '◎'];
const collapsedBySpace = new Map<string, Set<string>>();
function Favorites({ ctx }: ViewProps) {
  const { snapshot } = useTabvo();
  const t = useT();
  const [query, setQuery] = useState('');
  const [spaceForm, setSpaceForm] = useState<Space | 'new' | null>(null);
  const [deleteSpace, setDeleteSpace] = useState<Space | null>(null);
  const [navigationForm, setNavigationForm] = useState<Partial<Navigation> | null>(null);
  const [, redraw] = useState(0);
  if (!snapshot) return null;
  const space =
    snapshot.spaces.find((s) => s.id === snapshot.settings.currentSpaceId) ?? snapshot.spaces[0]!;
  const items = snapshot.navigation
    .filter((item) => item.spaceId === space.id)
    .sort((a, b) => a.order - b.order);
  const folders = items.filter((item) => item.type === 'folder');
  const sites = items.filter((item) => item.type === 'site');
  const collapsed = collapsedBySpace.get(space.id) ?? new Set<string>();
  function toggle(id: string) {
    collapsed.has(id) ? collapsed.delete(id) : collapsed.add(id);
    collapsedBySpace.set(space.id, collapsed);
    redraw((n) => n + 1);
  }
  function row(site: Navigation) {
    return (
      <div className="favorite-row" key={site.id}>
        <button className="favorite-open" onClick={() => act(openUrl(site.url!))} title={site.url}>
          <span className="site-icon">{site.icon || <Globe size={18} />}</span>
          <span className="site-copy">
            <strong>{site.title}</strong>
            <small>{new URL(site.url!).hostname}</small>
          </span>
          <ArrowUpRight className="open-indicator" size={13} />
        </button>
        <Menu
          label={t(`管理 ${site.title}`, `Manage ${site.title}`)}
          actions={[
            { label: t('编辑收藏', 'Edit favorite'), onSelect: () => setNavigationForm(site) },
            {
              label: t('向上移动', 'Move up'),
              onSelect: () => {
                const siblings = sites.filter((s) => s.folderId === site.folderId);
                const i = siblings.findIndex((s) => s.id === site.id);
                const previous = siblings[i - 1];
                if (previous)
                  act(repository.updateNavigation(site.id, { order: previous.order - 0.5 }));
              },
            },
            {
              label: t('删除收藏', 'Delete favorite'),
              danger: true,
              onSelect: () => act(repository.deleteNavigation(site.id)),
            },
          ]}
        />
      </div>
    );
  }
  const match = (item: Navigation) =>
    `${item.title} ${item.url ?? ''}`.toLowerCase().includes(query.toLowerCase());
  return (
    <div className="favorites-view">
      <div className="space-bar">
        <span className="space-dot" style={{ background: space.color }} />
        <select
          aria-label={t('切换 Space', 'Switch Space')}
          value={space.id}
          onChange={(event) => {
            setQuery('');
            act(repository.updateSettings({ currentSpaceId: event.target.value }));
          }}
        >
          {snapshot.spaces.map((s) => (
            <option key={s.id} value={s.id}>
              {s.icon} {s.name}
            </option>
          ))}
        </select>
        <Menu
          label={t('管理 Space', 'Manage Space')}
          actions={[
            { label: t('新建 Space', 'New Space'), onSelect: () => setSpaceForm('new') },
            { label: t('编辑 Space', 'Edit Space'), onSelect: () => setSpaceForm(space) },
            {
              label: t('删除 Space', 'Delete Space'),
              disabled: snapshot.spaces.length <= 1,
              danger: true,
              onSelect: () => setDeleteSpace(space),
            },
          ]}
        />
      </div>
      <label className="sidebar-search">
        <MagnifyingGlass size={16} />
        <input
          aria-label={t('搜索收藏', 'Search favorites')}
          placeholder={t('搜索收藏', 'Search favorites')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      <div className="favorites-list">
        {query ? (
          sites.filter(match).map(row)
        ) : (
          <>
            {sites.filter((site) => !site.folderId).map(row)}
            {folders.map((folder) => (
              <section className="favorite-folder" key={folder.id}>
                <div className="folder-heading">
                  <button
                    onClick={() => toggle(folder.id)}
                    aria-expanded={!collapsed.has(folder.id)}
                  >
                    {collapsed.has(folder.id) ? <CaretRight size={12} /> : <CaretDown size={12} />}
                    <FolderSimple size={15} />
                    <span>{folder.title}</span>
                    <small>{sites.filter((s) => s.folderId === folder.id).length}</small>
                  </button>
                  <Menu
                    label={t(`管理 ${folder.title}`, `Manage ${folder.title}`)}
                    actions={[
                      {
                        label: t('添加收藏', 'Add favorite'),
                        onSelect: () => setNavigationForm({ type: 'site', folderId: folder.id }),
                      },
                      { label: t('重命名', 'Rename'), onSelect: () => setNavigationForm(folder) },
                      {
                        label: t(
                          '删除文件夹，将收藏移到根目录',
                          'Delete folder; move favorites to root',
                        ),
                        danger: true,
                        onSelect: () =>
                          act(repository.deleteNavigation(folder.id, { moveToFolderId: null })),
                      },
                    ]}
                  />
                </div>
                {!collapsed.has(folder.id) && (
                  <div className="folder-children">
                    {sites.filter((site) => site.folderId === folder.id).map(row)}
                  </div>
                )}
              </section>
            ))}
          </>
        )}
        {sites.length === 0 && folders.length === 0 && (
          <Empty
            icon={<Globe size={27} weight="light" />}
            title={t('给这个 Space 一个起点', 'A place for your favorites')}
          >
            {t('收藏常用网页，用文件夹整理。', 'Save the pages you return to.')}
          </Empty>
        )}
        {query && !sites.some(match) && <Empty title={t('没有找到收藏', 'No favorites found')} />}
      </div>
      <div className="favorites-actions">
        <button className="subtle-button" onClick={() => setNavigationForm({ type: 'site' })}>
          <Plus size={16} />
          {t('添加收藏', 'Add favorite')}
        </button>
        <button
          className="icon-button"
          aria-label={t('新建文件夹', 'New folder')}
          onClick={() => setNavigationForm({ type: 'folder' })}
        >
          <FolderSimple size={18} />
        </button>
      </div>
      <div className="favorites-bottom">
        <div className="space-dots">
          {snapshot.spaces.map((s) => (
            <button
              key={s.id}
              className={s.id === space.id ? 'selected' : ''}
              title={s.name}
              aria-label={s.name}
              onClick={() => act(repository.updateSettings({ currentSpaceId: s.id }))}
            >
              <span style={{ background: s.color }} />
            </button>
          ))}
        </div>
        <button
          className="icon-button"
          title={t('便笺', 'Notes')}
          aria-label={t('打开便笺视图', 'Open notes view')}
          onClick={() => ctx.openView('notes')}
        >
          <Notebook size={20} />
        </button>
        <button
          className="primary compact"
          onClick={() => {
            void getActivePage()
              .then((page) => {
                if (!page) {
                  notice(
                    t(
                      '请点击浏览器工具栏的 Tabvo 图标来收藏当前页，或手动输入网址。',
                      'Use the Tabvo toolbar icon to save this page, or enter its URL manually.',
                    ),
                  );
                  return;
                }
                setNavigationForm({ type: 'site', title: page.title, url: page.url });
              })
              .catch(notice);
          }}
        >
          <Plus size={14} />
          {t('当前页', 'This page')}
        </button>
      </div>
      {spaceForm && <SpaceForm space={spaceForm} close={() => setSpaceForm(null)} />}
      {deleteSpace && <DeleteSpace space={deleteSpace} close={() => setDeleteSpace(null)} />}
      {navigationForm && (
        <NavigationForm
          item={navigationForm}
          spaceId={space.id}
          folders={folders}
          close={() => setNavigationForm(null)}
        />
      )}
    </div>
  );
}
export function SpaceForm({ space, close }: { space: Space | 'new'; close: () => void }) {
  const t = useT();
  const existing = space !== 'new';
  const [name, setName] = useState(existing ? space.name : '');
  const [color, setColor] = useState(existing ? space.color : colors[0]!);
  const [icon, setIcon] = useState(existing ? space.icon : icons[0]!);
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
      title={existing ? t('编辑 Space', 'Edit Space') : t('新建 Space', 'New Space')}
      description={t(
        'Space 只区分收藏。便笺和其他组件保持全局。',
        'Spaces organize favorites. Notes and other components are global.',
      )}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (existing) {
            close();
            return;
          }
          setBusy(true);
          void repository
            .createSpace({ name: name.trim() || undefined, color, icon })
            .then(close)
            .catch(notice)
            .finally(() => setBusy(false));
        }}
      >
        <Field label={t('名称', 'Name')}>
          <input
            maxLength={80}
            placeholder="Space N"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => {
              if (existing && name.trim() && name !== space.name)
                act(repository.updateSpace(space.id, { name: name.trim() }));
            }}
          />
        </Field>
        <Field label={t('主题色', 'Accent color')}>
          <div className="color-options">
            {colors.map((value) => (
              <button
                type="button"
                aria-label={value}
                aria-pressed={color === value}
                key={value}
                style={{ background: value }}
                className={color === value ? 'chosen' : ''}
                onClick={() => {
                  setColor(value);
                  if (existing) act(repository.updateSpace(space.id, { color: value }));
                }}
              />
            ))}
          </div>
        </Field>
        <Field label={t('图标', 'Icon')}>
          <div className="icon-options">
            {icons.map((value) => (
              <button
                type="button"
                className={icon === value ? 'chosen' : ''}
                aria-pressed={icon === value}
                key={value}
                onClick={() => {
                  setIcon(value);
                  if (existing) act(repository.updateSpace(space.id, { icon: value }));
                }}
              >
                {value}
              </button>
            ))}
          </div>
        </Field>
        {existing && <p className="hint">{t('修改后自动保存。', 'Changes save automatically.')}</p>}
        <div className="dialog-actions">
          <button type="submit" className="primary" disabled={busy}>
            {existing ? t('完成', 'Done') : t('创建 Space', 'Create Space')}
          </button>
        </div>
      </form>
    </Modal>
  );
}
function DeleteSpace({ space, close }: { space: Space; close: () => void }) {
  const { snapshot } = useTabvo();
  const t = useT();
  const targets = snapshot!.spaces.filter((s) => s.id !== space.id);
  const [action, setAction] = useState<'move' | 'delete'>('move');
  const [target, setTarget] = useState(targets[0]!.id);
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
      title={t(`删除「${space.name}」？`, `Delete “${space.name}”?`)}
      description={t(
        '先决定如何处理其中的收藏与文件夹。',
        'Choose what happens to its favorites and folders.',
      )}
    >
      <Field label={t('处理方式', 'Favorites and folders')}>
        <select value={action} onChange={(e) => setAction(e.target.value as 'move' | 'delete')}>
          <option value="move">
            {t('移动到其他 Space（默认）', 'Move to another Space (default)')}
          </option>
          <option value="delete">{t('随 Space 一起删除', 'Delete with this Space')}</option>
        </select>
      </Field>
      {action === 'move' && (
        <Field label={t('移入 Space', 'Destination Space')}>
          <select value={target} onChange={(e) => setTarget(e.target.value)}>
            {targets.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </Field>
      )}
      <div className="dialog-actions">
        <button className="secondary" onClick={close}>
          {t('取消', 'Cancel')}
        </button>
        <button
          className="danger-button"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void repository
              .deleteSpace(space.id, { action, targetSpaceId: target })
              .then(close)
              .catch(notice)
              .finally(() => setBusy(false));
          }}
        >
          {t('删除 Space', 'Delete Space')}
        </button>
      </div>
    </Modal>
  );
}
export function NavigationForm({
  item,
  spaceId,
  folders,
  close,
}: {
  item: Partial<Navigation>;
  spaceId: string;
  folders: Navigation[];
  close: () => void;
}) {
  const t = useT();
  const [title, setTitle] = useState(item.title ?? '');
  const [url, setUrl] = useState(item.url ?? '');
  const [folderId, setFolderId] = useState(item.folderId ?? '');
  const [icon, setIcon] = useState(item.icon ?? '');
  const [busy, setBusy] = useState(false);
  const folder = item.type === 'folder';
  return (
    <Modal
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
      title={folder ? t('文件夹', 'Folder') : t('收藏网页', 'Favorite page')}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setBusy(true);
          const values = {
            title: title.trim(),
            ...(folder ? {} : { url: url.trim(), folderId: folderId || null, icon }),
          };
          const task = item.id
            ? repository.updateNavigation(item.id, values)
            : repository.createNavigation({
                type: folder ? 'folder' : 'site',
                spaceId,
                folderId: null,
                ...values,
              });
          void task
            .then(close)
            .catch(notice)
            .finally(() => setBusy(false));
        }}
      >
        <Field label={t('标题', 'Title')}>
          <input
            autoFocus
            required
            maxLength={200}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </Field>
        {!folder && (
          <>
            <Field label={t('网址', 'URL')}>
              <input
                type="url"
                required
                placeholder="https://"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
              />
            </Field>
            <Field label={t('图标（文字或 emoji，可选）', 'Icon (text or emoji, optional)')}>
              <input maxLength={4} value={icon} onChange={(e) => setIcon(e.target.value)} />
            </Field>
            <Field label={t('文件夹', 'Folder')}>
              <select value={folderId} onChange={(e) => setFolderId(e.target.value)}>
                <option value="">{t('根目录', 'Root')}</option>
                {folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.title}
                  </option>
                ))}
              </select>
            </Field>
          </>
        )}
        <div className="dialog-actions">
          <button className="secondary" type="button" onClick={close}>
            {t('取消', 'Cancel')}
          </button>
          <button className="primary" disabled={busy} type="submit">
            {t('保存', 'Save')}
          </button>
        </div>
      </form>
    </Modal>
  );
}
export default createReactView(
  {
    id: 'favorites',
    get title() {
      return translate('收藏', 'Favorites');
    },
    icon: 'star',
  },
  Favorites,
);
