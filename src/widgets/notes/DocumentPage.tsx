import { Button } from '../../components/ui/button';
import { useEffect, useState } from 'react';
import { Notebook, ArrowLeft } from 'lucide-react';
import { useTabvo, useT } from '../../ui/store';
import { Empty } from '../../ui/primitives';
import { NoteDocument } from './NoteDocument';
import { DraftPage } from './DraftPage';
import { navigateWorkspace } from '../../workspace/navigation';
import { buildWorkspaceHash, readWorkspaceRoute } from '../../platform/workspace';
import type { ComponentDocumentProps } from '../../widget-system/contract';
import type { Note } from '../../data/repository';

export function DocumentPage({ route }: ComponentDocumentProps) {
  const { snapshot } = useTabvo();
  const t = useT();
  const [created, setCreated] = useState<Note | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  useEffect(() => {
    if (created && snapshot?.notes.some((note) => note.id === created.id)) setCreated(null);
  }, [snapshot, created]);
  const currentNoteId =
    route.kind === 'component' && route.componentType === 'notes' ? route.itemId : null;
  useEffect(() => {
    if (currentNoteId && editId && currentNoteId !== editId) setEditId(null);
  }, [currentNoteId, editId]);
  const back = () => navigateWorkspace({ kind: 'home' });
  if (route.kind === 'new-component' && route.componentType === 'notes')
    return (
      <DraftPage
        key={route.sidebarLink?.token ?? 'draft'}
        back={back}
        sourceInstanceId={route.sidebarLink?.sourceInstanceId}
        onCreated={(note) => {
          if (
            buildWorkspaceHash(readWorkspaceRoute(window.location.hash)) !==
            buildWorkspaceHash(route)
          )
            return;
          setCreated(note);
          setEditId(note.id);
          navigateWorkspace(
            {
              kind: 'component',
              componentType: 'notes',
              itemId: note.id,
              ...(route.sidebarLink ? { sidebarLink: route.sidebarLink } : {}),
            },
            true,
          );
        }}
      />
    );
  if (route.kind !== 'component' || route.componentType !== 'notes' || !snapshot) return null;
  const note =
    snapshot.notes.find((value) => value.id === route.itemId) ??
    (created?.id === route.itemId ? created : undefined);
  if (!note)
    return (
      <div className="workspace-document note-document note-document-placeholder">
        <Button
          variant="ghost"
          className="text-button"
          aria-label={t('返回工作台', 'Back to workspace')}
          onClick={back}
        >
          <ArrowLeft size={14} />
          {t('工作台', 'Workspace')}
        </Button>
        <Empty
          icon={<Notebook size={28} />}
          title={t('这篇便笺已不存在', 'This note is no longer available')}
        >
          {t(
            '便笺可能已被删除。其他内容仍保存在本机。',
            'The note may have been deleted. Your other content stays on this device.',
          )}
        </Empty>
      </div>
    );
  return <NoteDocument key={note.id} note={note} initialEditing={editId === note.id} back={back} />;
}
