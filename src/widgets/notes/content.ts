import {
  assertSafeDocumentUrls,
  createFolioSnapshot,
  parseFolioDocument,
  parseFolioSnapshot,
  type FolioDocument,
  type FolioJSONContent,
} from '@futelab/folio/core';

const formatFamily = 'tabvo:folio:';
const contentPrefix = `${formatFamily}1\n`;

/** A reserved prefix distinguishes saved rich content from literal JSON or ordinary text. */
export function readNoteContent(body: string): FolioDocument {
  if (!body.startsWith(formatFamily))
    return parseFolioDocument({
      type: 'doc',
      content: body.split(/\r\n?|\n/).map((line) => ({
        type: 'paragraph',
        ...(line ? { content: [{ type: 'text', text: line }] } : {}),
      })),
    });

  if (!body.startsWith(contentPrefix)) throw new Error('不支持此便笺正文格式，原始内容已保留。');
  try {
    const snapshot: unknown = JSON.parse(body.slice(contentPrefix.length));
    // A prefixed body must contain an explicit snapshot, never a legacy bare document.
    if (
      !snapshot ||
      typeof snapshot !== 'object' ||
      !('format' in snapshot) ||
      snapshot.format !== 'folio' ||
      !('version' in snapshot) ||
      snapshot.version !== 1 ||
      !('document' in snapshot)
    )
      throw new Error('Invalid note snapshot.');
    const { document } = parseFolioSnapshot(snapshot);
    assertSafeDocumentUrls(document);
    return document;
  } catch (cause) {
    throw new Error('便笺正文暂时无法读取，原始内容已保留。', { cause });
  }
}

export function writeNoteContent(document: FolioDocument): string {
  const snapshot = createFolioSnapshot(document);
  assertSafeDocumentUrls(snapshot.document);
  return contentPrefix + JSON.stringify(snapshot);
}

function attribute(node: FolioJSONContent, name: string): string {
  const value: unknown = node.attrs?.[name];
  return typeof value === 'string' ? value : '';
}

function readableText(node: FolioJSONContent): string {
  if (node.type === 'text') return node.text ?? '';
  if (node.type === 'hardBreak') return '\n';
  if (node.type === 'mention') return attribute(node, 'label') || attribute(node, 'id') || '提及';
  if (node.type === 'image') return attribute(node, 'caption') || attribute(node, 'alt') || '图片';
  if (node.type === 'bookmark')
    return [attribute(node, 'title') || attribute(node, 'url'), attribute(node, 'description')]
      .filter(Boolean)
      .join('\n');
  if (node.type === 'horizontalRule') return '—';
  if (node.type === 'tableOfContents') return '目录';
  const children = (node.content ?? []).map(readableText);
  if (node.type === 'tableRow') return children.join('\t');
  if (['paragraph', 'heading', 'codeBlock', 'detailsSummary'].includes(node.type ?? ''))
    return children.join('');
  return children.join('\n');
}

/** Summaries never expose a damaged snapshot as raw JSON. */
export function noteContentText(body: string, unreadableText = '正文暂时无法读取'): string {
  if (!body.startsWith(formatFamily)) return body;
  try {
    return readableText(readNoteContent(body)).trim();
  } catch {
    return unreadableText;
  }
}

function hasContent(node: FolioJSONContent): boolean {
  if (node.type === 'text') return !!node.text?.trim();
  if (node.type === 'hardBreak') return false;
  if (['doc', 'paragraph', 'heading', 'codeBlock'].includes(node.type ?? ''))
    return (node.content ?? []).some(hasContent);
  // Images, tables, dividers and other intentionally inserted structures are content.
  return true;
}

export function isNoteContentEmpty(body: string): boolean {
  if (!body.startsWith(formatFamily)) return body.trim().length === 0;
  try {
    return !hasContent(readNoteContent(body));
  } catch {
    // Unreadable content must never be discarded as an empty draft.
    return false;
  }
}
