import { useEffect, useId, useRef, useState } from 'react';
import { useForm } from '@tanstack/react-form';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { NativeSelect, NativeSelectOption } from '../../components/ui/native-select';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu';
import {
  ChevronDown,
  ChevronRight,
  Globe,
  Search,
  Ellipsis,
  FolderInput,
  Pencil,
  Plus,
  Settings,
  Star,
  Trash2,
} from 'lucide-react';
import { createReactView } from '../../host/react-view';
import { useTabvo, useT, repository, act, notice } from '../../ui/store';
import { SiteFavicon } from '../../components/SiteFavicon';
import { favoritesMeta } from './meta';
import { Modal, Menu, Empty } from '../../ui/primitives';
import { openUrl, getActivePage } from '../../platform/browser';
import { openWorkspace } from '../../platform/workspace';
import { normalizeWebUrl, type Navigation, type Space } from '../../data/repository';
import { useFavoriteDrag } from './useFavoriteDrag';
import './styles.css';

const colors = ['#FF6A4D', '#D9C7A8', '#8EA998', '#8B9DC3', '#B395C5', '#D7AC62'];
const collapsedBySpace = new Map<string, Set<string>>();

/** Keep a closing form only for its exit; old callbacks cannot clear a later session. */
function useModalSession<Value>() {
  const sequence = useRef(0);
  const [current, setCurrent] = useState<{
    sequence: number;
    value: Value;
    open: boolean;
  } | null>(null);
  return {
    current,
    show(value: Value) {
      setCurrent({ sequence: ++sequence.current, value, open: true });
    },
    close(session: number) {
      setCurrent((value) => (value?.sequence === session ? { ...value, open: false } : value));
    },
    complete(session: number, open: boolean) {
      if (!open) setCurrent((value) => (value?.sequence === session && !value.open ? null : value));
    },
  };
}

function Favorites() {
  const { snapshot } = useTabvo();
  const t = useT();
  const [query, setQuery] = useState('');
  const spaceDialog = useModalSession<Space | 'new'>();
  const deleteDialog = useModalSession<Space>();
  const folderDeleteDialog = useModalSession<Navigation>();
  const navigationDialog = useModalSession<{ item: Partial<Navigation>; spaceId: string }>();
  const [, redraw] = useState(0);
  const drag = useFavoriteDrag({
    navigation: snapshot?.navigation ?? [],
    spaceId: snapshot?.settings.currentSpaceId ?? '',
    query,
    onFolderReady(folder) {
      collapsedBySpace.get(folder.spaceId)?.delete(folder.id);
      redraw((value) => value + 1);
    },
  });
  if (!snapshot) return null;
  const space =
    snapshot.spaces.find((s) => s.id === snapshot.settings.currentSpaceId) ?? snapshot.spaces[0]!;
  function openNavigationForm(item: Partial<Navigation>) {
    navigationDialog.show({ item, spaceId: space.id });
  }
  const items = snapshot.navigation
    .filter((item) => item.spaceId === space.id)
    .sort((a, b) => a.order - b.order);
  const folders = items.filter((item) => item.type === 'folder');
  const sites = items.filter((item) => item.type === 'site');
  const currentSpaceIndex = snapshot.spaces.findIndex((item) => item.id === space.id);
  const rootSections: Array<Navigation | Navigation[]> = [];
  for (const item of items.filter((value) => value.folderId === null)) {
    const previous = rootSections.at(-1);
    if (item.type === 'site') {
      if (Array.isArray(previous)) previous.push(item);
      else rootSections.push([item]);
    } else rootSections.push(item);
  }
  const collapsed = collapsedBySpace.get(space.id) ?? new Set<string>();
  function toggle(id: string) {
    collapsed.has(id) ? collapsed.delete(id) : collapsed.add(id);
    collapsedBySpace.set(space.id, collapsed);
    redraw((n) => n + 1);
  }
  function row(site: Navigation) {
    return (
      <div
        className="favorite-row"
        key={site.id}
        data-dragging={drag.draggingId === site.id || undefined}
        data-drop={
          drag.target?.kind === 'site' && drag.target.id === site.id
            ? drag.target.placement
            : undefined
        }
        onDragOver={(event) => drag.overSite(event, site.id)}
        onDrop={(event) => drag.dropSite(event, site.id)}
      >
        <Button
          variant="ghost"
          type="button"
          className="favorite-open"
          onClick={(event) => {
            if (drag.suppressClick()) {
              event.preventDefault();
              return;
            }
            act(openUrl(site.url!));
          }}
          title={site.url}
          draggable={drag.canDrag}
          onDragStart={(event) => drag.start(event, site)}
          onDragEnd={drag.end}
        >
          <span className="site-icon">
            <SiteFavicon url={site.url!} />
          </span>
          <span className="site-copy">
            <span>{site.title}</span>
          </span>
        </Button>
        <Menu
          label={t(`管理 ${site.title}`, `Manage ${site.title}`)}
          contentClassName="favorites-menu"
          trigger={<Ellipsis size={16} />}
          actions={[
            { label: t('编辑收藏', 'Edit favorite'), onSelect: () => openNavigationForm(site) },
            {
              label: t('向上移动', 'Move up'),
              onSelect: () => {
                const siblings = items.filter((s) => s.folderId === site.folderId);
                const i = siblings.findIndex((s) => s.id === site.id);
                const previous = siblings[i - 1];
                if (previous)
                  act(
                    repository.moveNavigation(site.id, {
                      folderId: site.folderId,
                      beforeId: previous.id,
                    }),
                  );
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
  function folderSection(folder: Navigation) {
    return (
      <section
        className="favorite-folder"
        key={folder.id}
        data-drop={
          drag.target?.kind === 'folder' &&
          drag.target.id === folder.id &&
          drag.target.placement !== 'inside'
            ? drag.target.placement
            : undefined
        }
      >
        <div
          className="folder-heading"
          data-drop={
            drag.target?.kind === 'folder' &&
            drag.target.id === folder.id &&
            drag.target.placement === 'inside'
              ? 'folder'
              : undefined
          }
          onDragOver={(event) => drag.overFolder(event, folder.id)}
          onDrop={(event) => drag.dropFolder(event, folder.id)}
        >
          <FolderTitle
            folder={folder}
            expanded={!collapsed.has(folder.id)}
            toggle={() => toggle(folder.id)}
          />
          <DropdownMenu>
            <DropdownMenuTrigger
              render={<Button variant="ghost" size="icon-sm" className="icon-button" />}
              aria-label={t(`管理 ${folder.title}`, `Manage ${folder.title}`)}
            >
              <Ellipsis size={16} />
            </DropdownMenuTrigger>
            <DropdownMenuContent
              className="dropdown favorites-menu folder-menu"
              sideOffset={5}
              align="end"
              finalFocus={() => (folderDeleteDialog.current?.open ? false : true)}
            >
              <DropdownMenuItem
                className="dropdown-item danger folder-delete-action"
                variant="destructive"
                aria-label={t('删除文件夹', 'Delete folder')}
                title={t('删除文件夹', 'Delete folder')}
                onClick={() => folderDeleteDialog.show(folder)}
              >
                <Trash2 size={16} />
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        {!collapsed.has(folder.id) && (
          <div className="folder-children">
            {sites.filter((site) => site.folderId === folder.id).map(row)}
          </div>
        )}
      </section>
    );
  }
  const match = (item: Navigation) =>
    `${item.title} ${item.url ?? ''}`.toLowerCase().includes(query.toLowerCase());
  return (
    <div
      className="favorites-view"
      aria-busy={drag.saving}
      onDragOver={drag.unclaimed}
      onDrop={drag.cancelDrop}
      onDragLeave={drag.leave}
    >
      <div className="space-bar">
        <Menu
          label={t('切换 Space', 'Switch Space')}
          className="space-selector"
          contentClassName="favorites-menu space-selector-menu"
          trigger={
            <>
              <span className="space-dot" style={{ background: space.color }} />
              <span className="space-name">{space.name}</span>
              <ChevronDown className="size-3" size={12} />
            </>
          }
          actions={snapshot.spaces.map((item) => ({
            label: item.name,
            icon: <span className="space-dot" style={{ background: item.color }} />,
            selected: item.id === space.id,
            onSelect: () => {
              setQuery('');
              act(repository.updateSettings({ currentSpaceId: item.id }));
            },
          }))}
        />
        <div className="space-actions">
          <Button
            variant="ghost"
            type="button"
            className="icon-button"
            title={t('新增 Space', 'New Space')}
            aria-label={t('新增 Space', 'New Space')}
            onClick={() => spaceDialog.show('new')}
          >
            <Plus size={16} />
          </Button>
          <Button
            variant="ghost"
            type="button"
            className="icon-button"
            title={t('编辑 Space', 'Edit Space')}
            aria-label={t('编辑 Space', 'Edit Space')}
            onClick={() => spaceDialog.show(space)}
          >
            <Pencil size={16} />
          </Button>
          <Menu
            label={t('管理 Space', 'Manage Space')}
            trigger={<Ellipsis size={16} />}
            contentClassName="favorites-menu"
            actions={[
              {
                label: t('新建文件夹', 'New folder'),
                onSelect: () => openNavigationForm({ type: 'folder' }),
              },
              {
                label: t('删除 Space', 'Delete Space'),
                disabled: snapshot.spaces.length <= 1,
                danger: true,
                onSelect: () => deleteDialog.show(space),
              },
            ]}
          />
        </div>
      </div>
      <Label className="sidebar-search">
        <Search size={16} />
        <Input
          aria-label={t('搜索收藏', 'Search favorites')}
          placeholder={t('搜索收藏', 'Search favorites')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </Label>
      <div className="favorites-list">
        {query ? (
          <div className="favorite-sites">{sites.filter(match).map(row)}</div>
        ) : (
          rootSections.map((section) =>
            Array.isArray(section) ? (
              <div className="favorite-sites" key={section[0]!.id}>
                {section.map(row)}
              </div>
            ) : (
              folderSection(section)
            ),
          )
        )}
        {sites.length === 0 && folders.length === 0 && (
          <Empty
            icon={<Globe size={27} strokeWidth={1.5} />}
            title={t('给这个 Space 一个起点', 'A place for your favorites')}
          />
        )}
        {query && !sites.some(match) && <Empty title={t('没有找到收藏', 'No favorites found')} />}
      </div>
      <span className="sr-only" role="status" aria-live="polite">
        {drag.announcement}
      </span>
      <div className="favorites-bottom">
        {drag.draggingId ? (
          <div
            className="favorites-root-drop"
            data-drop={drag.target?.kind === 'root' || undefined}
            onDragOver={drag.overRoot}
            onDrop={drag.dropRoot}
          >
            <FolderInput size={18} />
            <span>
              {t('移到收藏根目录', 'Move to favorites root')}
              <small>{drag.announcement}</small>
            </span>
          </div>
        ) : (
          <>
            <div className="space-dots" role="group" aria-label={t('切换 Space', 'Switch Space')}>
              {[-2, -1, 0, 1, 2].map((offset) => {
                const item = snapshot.spaces[currentSpaceIndex + offset];
                return (
                  <div className="space-dot-slot" key={offset}>
                    {item && (
                      <Button
                        variant="ghost"
                        type="button"
                        title={item.name}
                        aria-label={item.name}
                        aria-pressed={offset === 0}
                        data-distance={Math.abs(offset)}
                        onClick={() => {
                          setQuery('');
                          act(repository.updateSettings({ currentSpaceId: item.id }));
                        }}
                      >
                        <span style={{ background: item.color }} />
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="favorites-toolbar">
              <Button
                variant="ghost"
                type="button"
                className="favorite-current-page"
                title={t('收藏当前页', 'Save current page')}
                aria-label={t('收藏当前页', 'Save current page')}
                onClick={() => {
                  void getActivePage({ requestAccess: true })
                    .then((page) => {
                      if (!page) {
                        openNavigationForm({ type: 'site' });
                        return;
                      }
                      openNavigationForm({ type: 'site', title: page.title, url: page.url });
                    })
                    .catch(notice);
                }}
              >
                <Star className="size-[18px]" size={18} strokeWidth={2} />
              </Button>
              <Button
                variant="ghost"
                type="button"
                className="favorites-settings"
                title={t('设置', 'Settings')}
                aria-label={t('设置', 'Settings')}
                onClick={() => act(openWorkspace({ kind: 'settings' }))}
              >
                <Settings className="size-[18px]" size={18} strokeWidth={2} />
              </Button>
            </div>
          </>
        )}
      </div>
      {spaceDialog.current && (
        <SpaceForm
          key={spaceDialog.current.sequence}
          space={spaceDialog.current.value}
          open={spaceDialog.current.open}
          close={() => spaceDialog.close(spaceDialog.current!.sequence)}
          onOpenChangeComplete={(open) => spaceDialog.complete(spaceDialog.current!.sequence, open)}
        />
      )}
      {deleteDialog.current && (
        <DeleteSpace
          key={deleteDialog.current.sequence}
          space={deleteDialog.current.value}
          open={deleteDialog.current.open}
          close={() => deleteDialog.close(deleteDialog.current!.sequence)}
          onOpenChangeComplete={(open) =>
            deleteDialog.complete(deleteDialog.current!.sequence, open)
          }
        />
      )}
      {folderDeleteDialog.current && (
        <DeleteFolder
          key={folderDeleteDialog.current.sequence}
          folder={folderDeleteDialog.current.value}
          open={folderDeleteDialog.current.open}
          close={() => folderDeleteDialog.close(folderDeleteDialog.current!.sequence)}
          onOpenChangeComplete={(open) =>
            folderDeleteDialog.complete(folderDeleteDialog.current!.sequence, open)
          }
        />
      )}
      {navigationDialog.current && (
        <NavigationForm
          key={navigationDialog.current.sequence}
          item={navigationDialog.current.value.item}
          spaceId={navigationDialog.current.value.spaceId}
          folders={snapshot.navigation.filter(
            (item) =>
              item.type === 'folder' && item.spaceId === navigationDialog.current!.value.spaceId,
          )}
          open={navigationDialog.current.open}
          close={() => navigationDialog.close(navigationDialog.current!.sequence)}
          onOpenChangeComplete={(open) =>
            navigationDialog.complete(navigationDialog.current!.sequence, open)
          }
        />
      )}
    </div>
  );
}

function FolderTitle({
  folder,
  expanded,
  toggle,
}: {
  folder: Navigation;
  expanded: boolean;
  toggle: () => void;
}) {
  const t = useT();
  const errorId = useId();
  const input = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const pending = useRef(false);
  const cancelled = useRef(false);
  const restoreFocus = useRef(false);
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(folder.title);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (editing) {
      input.current?.focus();
      input.current?.select();
    } else if (restoreFocus.current) {
      restoreFocus.current = false;
      trigger.current?.focus();
    }
  }, [editing]);

  function rename() {
    cancelled.current = false;
    setTitle(folder.title);
    setError('');
    setEditing(true);
  }
  async function save(focus: boolean) {
    if (!editing || pending.current || cancelled.current) return;
    const value = title.trim();
    if (!value || value.length > 200) {
      setError(
        !value
          ? t('请输入文件夹名称。', 'Enter a folder name.')
          : t('名称最多 200 个字符。', 'Use at most 200 characters.'),
      );
      return;
    }
    if (value === folder.title) {
      restoreFocus.current = focus;
      setEditing(false);
      return;
    }
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      await repository.updateNavigation(folder.id, { title: value });
      restoreFocus.current = focus;
      setEditing(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  const chevron = expanded ? (
    <ChevronDown className="size-3" size={12} />
  ) : (
    <ChevronRight className="size-3" size={12} />
  );
  return editing ? (
    <div className="folder-title-editor" aria-busy={busy}>
      {chevron}
      <Input
        ref={input}
        value={title}
        readOnly={busy}
        aria-label={t('文件夹名称', 'Folder name')}
        aria-invalid={!!error}
        aria-describedby={error ? errorId : undefined}
        onChange={(event) => {
          setTitle(event.target.value);
          setError('');
        }}
        onBlur={() => void save(false)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key !== 'Enter' && event.key !== 'Escape') return;
          event.preventDefault();
          event.stopPropagation();
          if (pending.current) return;
          if (event.key === 'Enter') {
            void save(true);
          } else {
            cancelled.current = true;
            restoreFocus.current = true;
            setEditing(false);
          }
        }}
      />
      {error && (
        <span className="folder-rename-error" id={errorId} role="alert">
          {error}
        </span>
      )}
    </div>
  ) : (
    <Button
      ref={trigger}
      variant="ghost"
      type="button"
      onClick={toggle}
      aria-expanded={expanded}
      aria-keyshortcuts="F2"
      onKeyDown={(event) => {
        if (event.key !== 'F2') return;
        event.preventDefault();
        rename();
      }}
    >
      {chevron}
      <span
        className="folder-name"
        title={t('双击重命名', 'Double-click to rename')}
        onClick={(event) => event.stopPropagation()}
        onDoubleClick={(event) => {
          event.stopPropagation();
          rename();
        }}
      >
        {folder.title}
      </span>
    </Button>
  );
}

function DeleteFolder({
  folder,
  open,
  close,
  onOpenChangeComplete,
}: {
  folder: Navigation;
  open: boolean;
  close: () => void;
  onOpenChangeComplete: (open: boolean) => void;
}) {
  const t = useT();
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function remove() {
    if (!open || pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      await repository.deleteNavigation(folder.id, { moveToFolderId: null });
      collapsedBySpace.get(folder.spaceId)?.delete(folder.id);
      close();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return (
    <Modal
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !pending.current) close();
      }}
      onOpenChangeComplete={onOpenChangeComplete}
      title={t(`删除「${folder.title}」？`, `Delete “${folder.title}”?`)}
      description={t(
        '其中的收藏会保留，并移到所属空间的根目录。',
        'Favorites inside will be kept at the root of their Space.',
      )}
    >
      {error && (
        <p className="text-destructive text-sm" role="alert">
          {error}
        </p>
      )}
      <div className="dialog-actions">
        <Button variant="outline" type="button" disabled={busy} onClick={close}>
          {t('取消', 'Cancel')}
        </Button>
        <Button variant="destructive" type="button" disabled={busy} onClick={() => void remove()}>
          {busy ? t('删除中…', 'Deleting…') : t('删除文件夹', 'Delete folder')}
        </Button>
      </div>
    </Modal>
  );
}

function FieldErrors({ id, errors }: { id: string; errors: readonly unknown[] }) {
  return errors.length ? (
    <p id={id} className="text-destructive text-xs" role="alert">
      {errors.map(String).join(' ')}
    </p>
  ) : null;
}

export function SpaceForm({
  space,
  open,
  close,
  onOpenChangeComplete,
}: {
  space: Space | 'new';
  open: boolean;
  close: () => void;
  onOpenChangeComplete: (open: boolean) => void;
}) {
  const { snapshot } = useTabvo();
  const t = useT(),
    id = useId();
  const existing = space !== 'new';
  const [initial] = useState(() => ({
    name: existing ? space.name : '',
    color: existing ? space.color : colors[0]!,
  }));
  const [error, setError] = useState('');
  const saved = useRef(initial);
  const pending = useRef<Promise<unknown>>(Promise.resolve());
  function validateName(value: string) {
    if (existing && !value.trim()) return t('Space 名称不能为空。', 'Enter a Space name.');
    if (value.trim().length > 80) return t('名称最多 80 个字符。', 'Use at most 80 characters.');
    if (
      value.trim() &&
      snapshot?.spaces.some(
        (item) => item.id !== (existing ? space.id : undefined) && item.name === value.trim(),
      )
    )
      return t('已有同名 Space，请换一个名称。', 'A Space with this name already exists.');
    return undefined;
  }
  // Keep the existing name-on-blur and color-on-click saves, serialized in input order.
  function saveImmediately(patch: Partial<typeof initial>) {
    if (!existing || !open) return;
    setError('');
    const task = pending.current
      .catch(() => undefined)
      .then(async () => {
        if (
          Object.entries(patch).every(
            ([key, value]) => saved.current[key as keyof typeof initial] === value,
          )
        ) {
          setError('');
          return;
        }
        await repository.updateSpace(space.id, patch);
        saved.current = { ...saved.current, ...patch };
        setError('');
      });
    pending.current = task;
    void task.catch((reason) =>
      setError(reason instanceof Error ? reason.message : String(reason)),
    );
  }
  const form = useForm({
    defaultValues: initial,
    onSubmit: async ({ value }) => {
      if (!open) return;
      setError('');
      try {
        if (existing) {
          await pending.current.catch(() => undefined);
          await repository.updateSpace(space.id, { name: value.name.trim(), color: value.color });
        } else {
          await repository.createSpace({
            name: value.name.trim() || undefined,
            color: value.color,
          });
        }
        close();
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : String(reason));
      }
    },
  });
  return (
    <Modal
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !form.state.isSubmitting) close();
      }}
      onOpenChangeComplete={onOpenChangeComplete}
      title={existing ? t('编辑 Space', 'Edit Space') : t('新建 Space', 'New Space')}
    >
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!form.state.isSubmitting) void form.handleSubmit();
        }}
      >
        <form.Subscribe selector={(state) => state.isSubmitting}>
          {(busy) => (
            <>
              <form.Field name="name" validators={{ onChange: ({ value }) => validateName(value) }}>
                {(field) => (
                  <div className="field">
                    <Label htmlFor={`${id}-name`}>{t('名称', 'Name')}</Label>
                    <Input
                      id={`${id}-name`}
                      maxLength={80}
                      placeholder="Space N"
                      value={field.state.value}
                      disabled={busy}
                      onChange={(event) => field.handleChange(event.target.value)}
                      onBlur={() => {
                        field.handleBlur();
                        if (!validateName(field.state.value))
                          saveImmediately({ name: field.state.value.trim() });
                      }}
                      aria-invalid={field.state.meta.errors.length > 0}
                      aria-describedby={
                        field.state.meta.errors.length ? `${id}-name-error` : undefined
                      }
                    />
                    <FieldErrors id={`${id}-name-error`} errors={field.state.meta.errors} />
                  </div>
                )}
              </form.Field>
              <form.Field
                name="color"
                validators={{
                  onChange: ({ value }) =>
                    /^#[\da-f]{6}$/i.test(value)
                      ? undefined
                      : t('请选择有效的主题色。', 'Choose a valid accent color.'),
                }}
              >
                {(field) => (
                  <div className="field">
                    <Label id={`${id}-color-label`}>{t('主题色', 'Accent color')}</Label>
                    <div
                      className="color-options"
                      role="group"
                      aria-labelledby={`${id}-color-label`}
                    >
                      {colors.map((color) => (
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          type="button"
                          key={color}
                          disabled={busy}
                          aria-label={color}
                          aria-pressed={field.state.value === color}
                          style={{ background: color }}
                          className={field.state.value === color ? 'chosen' : ''}
                          onBlur={field.handleBlur}
                          onClick={() => {
                            field.handleChange(color);
                            saveImmediately({ color });
                          }}
                        />
                      ))}
                    </div>
                    <FieldErrors id={`${id}-color-error`} errors={field.state.meta.errors} />
                  </div>
                )}
              </form.Field>
              {error && (
                <p className="text-destructive text-sm" role="alert">
                  {error}
                </p>
              )}
              <div className="dialog-actions">
                <Button type="submit" disabled={busy}>
                  {busy
                    ? t('保存中…', 'Saving…')
                    : existing
                      ? t('完成', 'Done')
                      : t('创建 Space', 'Create Space')}
                </Button>
              </div>
            </>
          )}
        </form.Subscribe>
      </form>
    </Modal>
  );
}

function DeleteSpace({
  space,
  open,
  close,
  onOpenChangeComplete,
}: {
  space: Space;
  open: boolean;
  close: () => void;
  onOpenChangeComplete: (open: boolean) => void;
}) {
  const { snapshot } = useTabvo();
  const t = useT(),
    id = useId();
  const targets = snapshot?.spaces.filter((item) => item.id !== space.id) ?? [];
  const [initial] = useState(() => ({
    action: 'move' as 'move' | 'delete',
    target: targets[0]?.id ?? '',
  }));
  const [error, setError] = useState('');
  const form = useForm({
    defaultValues: initial,
    onSubmit: async ({ value }) => {
      if (!open) return;
      setError('');
      try {
        await repository.deleteSpace(space.id, {
          action: value.action,
          targetSpaceId: value.target,
        });
        close();
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : String(reason));
      }
    },
  });
  return (
    <Modal
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !form.state.isSubmitting) close();
      }}
      onOpenChangeComplete={onOpenChangeComplete}
      title={t(`删除「${space.name}」？`, `Delete “${space.name}”?`)}
    >
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!form.state.isSubmitting) void form.handleSubmit();
        }}
      >
        <form.Subscribe selector={(state) => [state.isSubmitting, state.values.action] as const}>
          {([busy, action]) => (
            <>
              <form.Field
                name="action"
                validators={{
                  onChange: ({ value }) =>
                    ['move', 'delete'].includes(value)
                      ? undefined
                      : t('请选择处理方式。', 'Choose how to handle favorites.'),
                }}
              >
                {(field) => (
                  <div className="field">
                    <Label htmlFor={`${id}-action`}>{t('处理方式', 'Favorites and folders')}</Label>
                    <NativeSelect
                      className="w-full"
                      id={`${id}-action`}
                      value={field.state.value}
                      disabled={busy}
                      onBlur={field.handleBlur}
                      onChange={(event) =>
                        field.handleChange(event.target.value as 'move' | 'delete')
                      }
                    >
                      <NativeSelectOption value="move">
                        {t('移动到其他 Space（默认）', 'Move to another Space (default)')}
                      </NativeSelectOption>
                      <NativeSelectOption value="delete">
                        {t('随 Space 一起删除', 'Delete with this Space')}
                      </NativeSelectOption>
                    </NativeSelect>
                    <FieldErrors id={`${id}-action-error`} errors={field.state.meta.errors} />
                  </div>
                )}
              </form.Field>
              <form.Field
                name="target"
                validators={{
                  onChangeListenTo: ['action'],
                  onChange: ({ value, fieldApi }) =>
                    fieldApi.form.getFieldValue('action') === 'move' &&
                    !targets.some((item) => item.id === value)
                      ? t('请选择另一个 Space 接收收藏。', 'Choose a destination Space.')
                      : undefined,
                }}
              >
                {(field) =>
                  action === 'move' ? (
                    <div className="field">
                      <Label htmlFor={`${id}-target`}>{t('移入 Space', 'Destination Space')}</Label>
                      <NativeSelect
                        className="w-full"
                        id={`${id}-target`}
                        value={field.state.value}
                        disabled={busy}
                        onBlur={field.handleBlur}
                        onChange={(event) => field.handleChange(event.target.value)}
                        aria-invalid={field.state.meta.errors.length > 0}
                        aria-describedby={
                          field.state.meta.errors.length ? `${id}-target-error` : undefined
                        }
                      >
                        {targets.map((item) => (
                          <NativeSelectOption key={item.id} value={item.id}>
                            {item.name}
                          </NativeSelectOption>
                        ))}
                      </NativeSelect>
                      <FieldErrors id={`${id}-target-error`} errors={field.state.meta.errors} />
                    </div>
                  ) : null
                }
              </form.Field>
              {error && (
                <p className="text-destructive text-sm" role="alert">
                  {error}
                </p>
              )}
              <div className="dialog-actions">
                <Button variant="outline" type="button" disabled={busy} onClick={close}>
                  {t('取消', 'Cancel')}
                </Button>
                <Button variant="destructive" type="submit" disabled={busy}>
                  {busy ? t('删除中…', 'Deleting…') : t('删除 Space', 'Delete Space')}
                </Button>
              </div>
            </>
          )}
        </form.Subscribe>
      </form>
    </Modal>
  );
}

export function NavigationForm({
  item,
  spaceId,
  folders,
  open,
  close,
  onOpenChangeComplete,
}: {
  item: Partial<Navigation>;
  spaceId: string;
  folders: Navigation[];
  open: boolean;
  close: () => void;
  onOpenChangeComplete: (open: boolean) => void;
}) {
  const t = useT(),
    id = useId();
  const folder = item.type === 'folder';
  const [initial] = useState(() => ({
    title: item.title ?? '',
    url: item.url ?? '',
    folderId: item.folderId ?? '',
  }));
  const [error, setError] = useState('');
  const form = useForm({
    defaultValues: initial,
    onSubmit: async ({ value }) => {
      if (!open) return;
      setError('');
      try {
        const values = {
          title: value.title.trim(),
          ...(folder ? {} : { url: normalizeWebUrl(value.url), folderId: value.folderId || null }),
        };
        if (item.id) await repository.updateNavigation(item.id, values);
        else
          await repository.createNavigation({
            type: folder ? 'folder' : 'site',
            spaceId,
            folderId: null,
            ...values,
          });
        close();
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : String(reason));
      }
    },
  });
  return (
    <Modal
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !form.state.isSubmitting) close();
      }}
      onOpenChangeComplete={onOpenChangeComplete}
      title={folder ? t('文件夹', 'Folder') : t('收藏', 'Favorite')}
    >
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!form.state.isSubmitting) void form.handleSubmit();
        }}
      >
        <form.Subscribe selector={(state) => state.isSubmitting}>
          {(busy) => (
            <>
              <form.Field
                name="title"
                validators={{
                  onChange: ({ value }) =>
                    !value.trim()
                      ? t('请输入标题。', 'Enter a title.')
                      : value.trim().length > 200
                        ? t('标题最多 200 个字符。', 'Use at most 200 characters.')
                        : undefined,
                }}
              >
                {(field) => (
                  <div className="field">
                    <Label htmlFor={`${id}-title`}>{t('标题', 'Title')}</Label>
                    <Input
                      id={`${id}-title`}
                      autoFocus
                      maxLength={200}
                      value={field.state.value}
                      disabled={busy}
                      onBlur={field.handleBlur}
                      onChange={(event) => field.handleChange(event.target.value)}
                      aria-invalid={field.state.meta.errors.length > 0}
                      aria-describedby={
                        field.state.meta.errors.length ? `${id}-title-error` : undefined
                      }
                    />
                    <FieldErrors id={`${id}-title-error`} errors={field.state.meta.errors} />
                  </div>
                )}
              </form.Field>
              {!folder && (
                <>
                  <form.Field
                    name="url"
                    validators={{
                      onChange: ({ value }) => {
                        try {
                          normalizeWebUrl(value);
                        } catch {
                          return t(
                            '请输入不含账号密码的完整 HTTP / HTTPS 网址。',
                            'Enter a complete HTTP / HTTPS URL without credentials.',
                          );
                        }
                        return undefined;
                      },
                    }}
                  >
                    {(field) => (
                      <div className="field">
                        <Label htmlFor={`${id}-url`}>{t('网址', 'URL')}</Label>
                        <Input
                          id={`${id}-url`}
                          type="url"
                          placeholder="https://"
                          value={field.state.value}
                          disabled={busy}
                          onBlur={field.handleBlur}
                          onChange={(event) => field.handleChange(event.target.value)}
                          aria-invalid={field.state.meta.errors.length > 0}
                          aria-describedby={
                            field.state.meta.errors.length ? `${id}-url-error` : undefined
                          }
                        />
                        <FieldErrors id={`${id}-url-error`} errors={field.state.meta.errors} />
                      </div>
                    )}
                  </form.Field>
                  <div className="field">
                    <Label id={`${id}-icon`}>{t('图标', 'Icon')}</Label>
                    <div
                      className="favorite-icon-preview"
                      role="img"
                      aria-labelledby={`${id}-icon`}
                    >
                      <form.Subscribe selector={(state) => state.values.url}>
                        {(url) => <SiteFavicon url={url.trim()} />}
                      </form.Subscribe>
                    </div>
                  </div>
                  <form.Field
                    name="folderId"
                    validators={{
                      onChange: ({ value }) =>
                        value && !folders.some((item) => item.id === value)
                          ? t('请选择有效的文件夹。', 'Choose an available folder.')
                          : undefined,
                    }}
                  >
                    {(field) => (
                      <div className="field">
                        <Label htmlFor={`${id}-folder`}>{t('文件夹', 'Folder')}</Label>
                        <NativeSelect
                          className="w-full"
                          id={`${id}-folder`}
                          value={field.state.value}
                          disabled={busy}
                          onBlur={field.handleBlur}
                          onChange={(event) => field.handleChange(event.target.value)}
                          aria-invalid={field.state.meta.errors.length > 0}
                          aria-describedby={
                            field.state.meta.errors.length ? `${id}-folder-error` : undefined
                          }
                        >
                          <NativeSelectOption value="">{t('根目录', 'Root')}</NativeSelectOption>
                          {folders.map((item) => (
                            <NativeSelectOption key={item.id} value={item.id}>
                              {item.title}
                            </NativeSelectOption>
                          ))}
                        </NativeSelect>
                        <FieldErrors id={`${id}-folder-error`} errors={field.state.meta.errors} />
                      </div>
                    )}
                  </form.Field>
                </>
              )}
              {error && (
                <p className="text-destructive text-sm" role="alert">
                  {error}
                </p>
              )}
              <div className="dialog-actions">
                <Button variant="outline" type="button" onClick={close} disabled={busy}>
                  {t('取消', 'Cancel')}
                </Button>
                <Button type="submit" disabled={busy}>
                  {busy ? t('保存中…', 'Saving…') : t('保存', 'Save')}
                </Button>
              </div>
            </>
          )}
        </form.Subscribe>
      </form>
    </Modal>
  );
}
export default createReactView(favoritesMeta, Favorites);
