import { browser } from 'wxt/browser';
import type { Note } from '../data/types';

export type NotePatch = Partial<Pick<Note, 'title' | 'body'>>;
export interface NoteSaveRequest {
  type: 'tabvo:note-save';
  requestId: string;
  noteId: string;
  patch: NotePatch;
}
export type NoteSaveResponse =
  { ok: true; requestId: string } | { ok: false; requestId: string; error: string };

export function parseNoteSaveRequest(value: unknown): NoteSaveRequest {
  if (!value || typeof value !== 'object') throw new Error('Invalid note save request.');
  const request = value as NoteSaveRequest;
  if (
    request.type !== 'tabvo:note-save' ||
    typeof request.requestId !== 'string' ||
    !/^[\w-]{1,100}$/.test(request.requestId) ||
    typeof request.noteId !== 'string' ||
    request.noteId.length === 0 ||
    request.noteId.length > 100 ||
    !request.patch ||
    typeof request.patch !== 'object' ||
    Object.keys(request.patch).some((key) => key !== 'title' && key !== 'body') ||
    (request.patch.title !== undefined && typeof request.patch.title !== 'string') ||
    (request.patch.body !== undefined && typeof request.patch.body !== 'string')
  ) {
    throw new Error('Invalid note save request.');
  }
  if (new TextEncoder().encode(JSON.stringify(request.patch)).byteLength > 768 * 1024) {
    throw new Error('每个便笺版本最多 768 KiB，请缩短正文后保存。');
  }
  return {
    type: 'tabvo:note-save',
    requestId: request.requestId,
    noteId: request.noteId,
    patch: {
      ...(request.patch.title === undefined ? {} : { title: request.patch.title }),
      ...(request.patch.body === undefined ? {} : { body: request.patch.body }),
    },
  };
}

/**
 * Sends immediately in the edit event, before returning a Promise. Unlike an
 * in-page debounce/queue, delivery does not depend on the editor staying alive.
 */
export function saveNoteInBackground(noteId: string, patch: NotePatch): Promise<void> {
  let request: NoteSaveRequest;
  try {
    request = parseNoteSaveRequest({
      type: 'tabvo:note-save',
      requestId: crypto.randomUUID(),
      noteId,
      patch,
    });
  } catch (error) {
    return Promise.reject(error);
  }
  return browser.runtime.sendMessage(request).then((response: unknown) => {
    const acknowledgement = response as NoteSaveResponse | undefined;
    if (
      !acknowledgement ||
      acknowledgement.requestId !== request.requestId ||
      typeof acknowledgement.ok !== 'boolean'
    ) {
      throw new Error('未收到便笺保存确认，请重试。');
    }
    if (!acknowledgement.ok) throw new Error(acknowledgement.error);
  });
}

type NoteWriter = (noteId: string, patch: NotePatch) => Promise<unknown>;
type MessageSender = { id?: string; url?: string };

/**
 * Register the returned handler synchronously at background startup. Accepted
 * writes run in arrival order even after their sending editor has disappeared.
 * The chain holds only active events; every record is encrypted by the repo.
 */
export function createNoteSaveHandler(
  write: NoteWriter,
  extensionId: string,
  extensionOrigin: string,
) {
  let tail = Promise.resolve();
  return (
    message: unknown,
    sender: MessageSender,
    sendResponse: (response: NoteSaveResponse) => void,
  ): true | undefined => {
    if (
      !message ||
      typeof message !== 'object' ||
      (message as { type?: string }).type !== 'tabvo:note-save'
    )
      return;
    const reply = (response: NoteSaveResponse) => {
      try {
        sendResponse(response);
      } catch {
        /* A closed editor does not cancel persistence. */
      }
    };
    let request: NoteSaveRequest;
    try {
      if (sender.id !== extensionId || !sender.url?.startsWith(extensionOrigin))
        throw new Error('Note writes must come from a Tabvo page.');
      request = parseNoteSaveRequest(message);
    } catch (error) {
      const requestId =
        typeof (message as NoteSaveRequest).requestId === 'string'
          ? (message as NoteSaveRequest).requestId.slice(0, 100)
          : '';
      reply({
        ok: false,
        requestId,
        error: error instanceof Error ? error.message : 'Note save failed.',
      });
      return;
    }
    const task = tail.then(() => write(request.noteId, request.patch));
    tail = task.then(
      () => undefined,
      () => undefined,
    );
    void task.then(
      () => reply({ ok: true, requestId: request.requestId }),
      (error: unknown) =>
        reply({
          ok: false,
          requestId: request.requestId,
          error: error instanceof Error ? error.message : 'Note save failed.',
        }),
    );
    // Literal true + callback works on Chrome 116 and Firefox; do not rely on
    // recent Chrome support for returning a Promise from runtime.onMessage.
    return true;
  };
}
