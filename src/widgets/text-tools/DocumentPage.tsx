import { useEffect, useId, useRef, useState } from 'react';
import { Copy, FileCode2, PanelLeft, Trash2, Upload } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Label } from '../../components/ui/label';
import { Textarea } from '../../components/ui/textarea';
import { useTabvo, notice } from '../../ui/store';
import type { ComponentDocumentProps } from '../../widget-system/contract';
import {
  TEXT_TOOLS_TYPE,
  TEXT_TOOL_IDS,
  parseTextToolsConfig,
  isTextToolId,
  toolTitles,
  type TextToolId,
} from './config';
import { TextToolSession, readUtf8TextFile, copyTextToClipboard } from './async';
import { returnToWorkbench, showTextToolsSidebar } from './navigation';
import {
  compareLines,
  decodeUrlComponent,
  decodeUtf8Base64,
  encodeUrlComponent,
  encodeUtf8Base64,
  ensureTextLimit,
  formatJson,
  generateUuid,
  MAX_INPUT_BYTES,
  TextToolError,
  type TextDiff,
} from './helpers';
import './styles.css';

interface ToolState {
  input: string;
  comparison: string;
  output: string;
  hasOutput: boolean;
  diff: TextDiff | null;
  error: TextToolError | null;
  status: 'copied' | 'imported' | 'reading' | null;
}
function emptyState(): ToolState {
  return {
    input: '',
    comparison: '',
    output: '',
    hasOutput: false,
    diff: null,
    error: null,
    status: null,
  };
}
const errorCode = (failure: unknown) =>
  failure instanceof TextToolError
    ? failure
    : new TextToolError('OPERATION', 'The operation could not complete.');

export function DiffResult({ result, language }: { result: TextDiff; language: 'zh-CN' | 'en' }) {
  const chinese = language === 'zh-CN';
  return (
    <div
      className="text-tools-diff"
      aria-label={chinese ? '逐行比较结果' : 'Line comparison result'}
    >
      {result.mode === 'simplified' && (
        <p className="text-tools-hint">
          {chinese
            ? '文本较长：保留相同前后缀，中间按删除和新增显示，未计算最小差异。'
            : 'Large comparison: matching prefixes and suffixes are retained; the middle is shown as removed and added without a minimal diff.'}
        </p>
      )}
      {!result.lines.length ? (
        <p className="text-tools-hint">{chinese ? '两段文本均为空。' : 'Both texts are empty.'}</p>
      ) : (
        <ol>
          {result.lines.map((line, index) => (
            <li key={index} data-kind={line.kind}>
              <span
                className="text-tools-line-number"
                aria-label={chinese ? '原文行号' : 'Original line'}
              >
                {line.leftLine ?? '—'}
              </span>
              <span
                className="text-tools-line-number"
                aria-label={chinese ? '对比行号' : 'Comparison line'}
              >
                {line.rightLine ?? '—'}
              </span>
              <span
                className="text-tools-diff-sign"
                aria-label={
                  line.kind === 'added'
                    ? chinese
                      ? '新增'
                      : 'Added'
                    : line.kind === 'removed'
                      ? chinese
                        ? '删除'
                        : 'Removed'
                      : chinese
                        ? '相同'
                        : 'Unchanged'
                }
              >
                {line.kind === 'added' ? '+' : line.kind === 'removed' ? '−' : ' '}
              </span>
              <code>{line.value || '\u00a0'}</code>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** Holds sensitive working text only in memory; preferences are the only repository read. */
export function TextToolsPage({
  initialTool = 'json',
  language = 'zh-CN',
  onShowTools,
}: {
  initialTool?: TextToolId;
  language?: 'zh-CN' | 'en';
  onShowTools?: () => void;
}) {
  const chinese = language === 'zh-CN';
  const t = (zh: string, en: string) => (chinese ? zh : en);
  const id = useId();
  const tool = initialTool;
  const latestTool = useRef(tool);
  latestTool.current = tool;
  const [states, setStates] = useState<Record<TextToolId, ToolState>>(
    () =>
      Object.fromEntries(TEXT_TOOL_IDS.map((key) => [key, emptyState()])) as Record<
        TextToolId,
        ToolState
      >,
  );
  const session = useRef(new TextToolSession());
  const firstFile = useRef<HTMLInputElement>(null);
  const secondFile = useRef<HTMLInputElement>(null);
  useEffect(() => {
    session.current.dispose();
    const current = new TextToolSession();
    session.current = current;
    return () => current.dispose();
  }, []);
  useEffect(() => {
    session.current.invalidate();
    setStates(
      (previous) =>
        Object.fromEntries(
          TEXT_TOOL_IDS.map((key) => [key, { ...previous[key], status: null }]),
        ) as Record<TextToolId, ToolState>,
    );
  }, [tool]);
  const current = states[tool];
  const patch = (target: TextToolId, value: Partial<ToolState>) =>
    setStates((previous) => ({ ...previous, [target]: { ...previous[target], ...value } }));
  function invalidate() {
    session.current.invalidate();
    patch(tool, { status: null });
  }
  function edit(field: 'input' | 'comparison', text: string) {
    invalidate();
    try {
      ensureTextLimit(text, MAX_INPUT_BYTES);
      patch(tool, { [field]: text, error: null, output: '', hasOutput: false, diff: null });
    } catch (failure) {
      patch(tool, { error: errorCode(failure) });
    }
  }
  function clear() {
    session.current.invalidate();
    setStates((previous) => ({ ...previous, [tool]: emptyState() }));
  }
  function run(action: 'primary' | 'secondary') {
    invalidate();
    patch(tool, { output: '', hasOutput: false, diff: null, error: null });
    try {
      let output = '',
        diff: TextDiff | null = null;
      if (tool === 'json')
        output = formatJson(current.input, action === 'primary' ? 'pretty' : 'compact');
      else if (tool === 'url')
        output =
          action === 'primary'
            ? encodeUrlComponent(current.input)
            : decodeUrlComponent(current.input);
      else if (tool === 'base64')
        output =
          action === 'primary' ? encodeUtf8Base64(current.input) : decodeUtf8Base64(current.input);
      else if (tool === 'uuid') output = generateUuid();
      else diff = compareLines(current.input, current.comparison);
      patch(tool, { output, diff, hasOutput: true, error: null });
    } catch (failure) {
      patch(tool, { error: errorCode(failure) });
    }
  }
  async function importFile(file: File | undefined, field: 'input' | 'comparison') {
    if (!file) return;
    const guard = session.current,
      ticket = guard.begin(),
      target = tool;
    patch(target, { error: null, status: 'reading' });
    try {
      const input = await readUtf8TextFile(file);
      if (guard.isCurrent(ticket) && latestTool.current === target)
        patch(target, {
          [field]: input,
          error: null,
          status: 'imported',
          output: '',
          hasOutput: false,
          diff: null,
        });
    } catch (failure) {
      if (guard.isCurrent(ticket) && latestTool.current === target)
        patch(target, { error: errorCode(failure), status: null });
    }
  }
  async function copy() {
    const guard = session.current,
      ticket = guard.begin(),
      target = tool,
      output = current.output;
    patch(target, { error: null, status: null });
    try {
      await copyTextToClipboard(output);
      if (guard.isCurrent(ticket) && latestTool.current === target)
        patch(target, { status: 'copied' });
    } catch {
      if (guard.isCurrent(ticket) && latestTool.current === target)
        patch(target, { error: new TextToolError('CLIPBOARD', 'Clipboard access was refused.') });
    }
  }
  function errorMessage(error: TextToolError): string {
    const messages: Record<string, string> = {
      INPUT_LIMIT:
        tool === 'url'
          ? t(
              '原始文本最多 256 KiB，URL 编码文本最多 768 KiB。',
              'Raw text: up to 256 KiB; URL-encoded text: up to 768 KiB.',
            )
          : tool === 'base64'
            ? t(
                '原始文本最多 256 KiB，Base64 编码文本最多约 342 KiB。',
                'Raw text: up to 256 KiB; Base64-encoded text: about 342 KiB.',
              )
            : t(
                '每段原始文本最多 256 KiB，请缩小输入。',
                'Each raw text input is limited to 256 KiB. Reduce the input.',
              ),
      OUTPUT_LIMIT: t(
        '结果超过 1 MiB，请缩小输入。',
        'The result exceeds 1 MiB. Reduce the input.',
      ),
      FILE_LIMIT: t(
        '请选择不超过 256 KiB 的 UTF-8 文本文件。',
        'Choose a UTF-8 text file no larger than 256 KiB.',
      ),
      JSON: t('JSON 语法错误。', 'Invalid JSON syntax.'),
      JSON_DEPTH: t('JSON 嵌套不能超过 100 层。', 'JSON nesting must not exceed 100 levels.'),
      URL: t(
        '无法编解码：请检查百分号转义与 UTF-8 字符。',
        'Check percent escapes and UTF-8 characters.',
      ),
      BASE64: t(
        '请输入标准、带正确补位的 Base64，不含空白或 URL-safe 字符。',
        'Use standard padded Base64 without whitespace or URL-safe characters.',
      ),
      UTF8: t('内容不是有效的 UTF-8 文本。', 'The content is not valid UTF-8 text.'),
      DIFF_LINES: t(
        '每侧最多比较 2000 行，请缩小输入。',
        'Compare at most 2000 lines on each side.',
      ),
      CLIPBOARD: t(
        '复制被拒绝或剪贴板不可用，请手动选择结果复制。',
        'Copying was refused or unavailable. Select and copy the result manually.',
      ),
      OPERATION: t('操作失败，输入已保留。', 'The operation failed. Your input is unchanged.'),
    };
    const message = messages[error.code] ?? messages.OPERATION!;
    return error.line
      ? `${message} ${t('第', 'Line ')}${error.line}${t(' 行，第 ', ', column ')}${error.column ?? 1}${t(' 列。', '.')}`
      : message;
  }
  const sourceEditor = (field: 'input' | 'comparison', label: string, ref: typeof firstFile) => (
    <div className="text-tools-editor">
      <div className="text-tools-editor-heading">
        <Label htmlFor={`${id}-${field}`}>{label}</Label>
        <Button type="button" variant="ghost" size="sm" onClick={() => ref.current?.click()}>
          <Upload size={14} aria-hidden="true" />
          {t('导入文件', 'Import file')}
        </Button>
      </div>
      <input
        ref={ref}
        type="file"
        className="text-tools-file"
        accept=".txt,.json,.md,.csv,.log,text/plain,application/json,text/markdown,text/csv"
        aria-label={t(`导入${label}文件`, `Import ${label.toLowerCase()} file`)}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          void importFile(file, field);
        }}
      />
      <Textarea
        id={`${id}-${field}`}
        value={current[field]}
        onChange={(event) => edit(field, event.target.value)}
        spellCheck={false}
        autoCapitalize="off"
        autoComplete="off"
        autoCorrect="off"
        aria-describedby={`${id}-limit`}
      />
    </div>
  );
  return (
    <section
      className="text-tools-document"
      aria-label={t('本地文本工具工作台', 'Local text tools workspace')}
    >
      <header className="text-tools-document-heading">
        <div>
          <h1>
            <FileCode2 size={24} aria-hidden="true" />
            {toolTitles[tool][language]}
          </h1>
          <p>
            {t(
              '输入与结果仅留在此页面内存，不保存、不上传。',
              'Input and output stay in this page’s memory, without saving or uploading.',
            )}
          </p>
        </div>
        <div className="text-tools-page-actions">
          <Button type="button" variant="ghost" onClick={onShowTools}>
            <PanelLeft size={15} aria-hidden="true" />
            {t('工具列表', 'Tools')}
          </Button>
          <Button type="button" variant="outline" onClick={clear}>
            <Trash2 size={15} aria-hidden="true" />
            {t('清空当前工具', 'Clear this tool')}
          </Button>
        </div>
      </header>
      <div className="text-tools-workspace">
        <p className="text-tools-hint" id={`${id}-limit`}>
          {tool === 'url'
            ? t(
                '处理 URL 的单个组件，不解析完整网址；+ 不会自动转为空格。原文最多 256 KiB，编码输入最多 768 KiB。',
                'Encodes one URL component, not a full URL. + is not converted to a space. Raw text: 256 KiB; encoded input: 768 KiB.',
              )
            : tool === 'base64'
              ? t(
                  '采用 UTF-8 与标准 Base64（非 URL-safe），解码严格校验。原文最多 256 KiB。',
                  'Uses UTF-8 and standard Base64, not URL-safe Base64. Decoding is strict. Raw text: up to 256 KiB.',
                )
              : tool === 'diff'
                ? t(
                    '每侧最多 256 KiB / 2000 行，CRLF 与 CR 统一为 LF；较大比较使用明确标记的简化结果。',
                    'Up to 256 KiB / 2000 lines per side. CRLF and CR are normalized to LF. Large comparisons use a labeled simplified result.',
                  )
                : tool === 'json'
                  ? t(
                      '原文最多 256 KiB、100 层嵌套；保留数字原值和字符串转义，结果最多 1 MiB。',
                      'Up to 256 KiB / 100 nesting levels. Preserves numeric tokens and string escapes. Output: up to 1 MiB.',
                    )
                  : t(
                      '按需在本机生成随机 UUID，不会自动写入或复制。',
                      'Generates a random UUID locally on request, without saving or automatic copying.',
                    )}
        </p>
        {tool !== 'uuid' && (
          <div className="text-tools-editors" data-compare={tool === 'diff' || undefined}>
            {sourceEditor(
              'input',
              tool === 'diff' ? t('原文', 'Original') : t('输入', 'Input'),
              firstFile,
            )}
            {tool === 'diff' && sourceEditor('comparison', t('对比文本', 'Comparison'), secondFile)}
          </div>
        )}
        <div className="text-tools-operation-actions">
          <Button type="button" onClick={() => run('primary')}>
            {tool === 'json'
              ? t('格式化', 'Format')
              : tool === 'url' || tool === 'base64'
                ? t('编码', 'Encode')
                : tool === 'uuid'
                  ? t('生成 UUID', 'Generate UUID')
                  : t('比较文本', 'Compare text')}
          </Button>
          {(tool === 'json' || tool === 'url' || tool === 'base64') && (
            <Button type="button" variant="outline" onClick={() => run('secondary')}>
              {tool === 'json' ? t('压缩', 'Minify') : t('解码', 'Decode')}
            </Button>
          )}
        </div>
        {current.error && (
          <p className="text-tools-error" role="alert">
            {errorMessage(current.error)}
          </p>
        )}
        {current.status && (
          <p className="text-tools-hint" role="status">
            {current.status === 'copied'
              ? t('已复制。', 'Copied.')
              : current.status === 'reading'
                ? t('正在读取本地文件…', 'Reading local file…')
                : t('文件已导入。', 'File imported.')}
          </p>
        )}
        {current.hasOutput &&
          (current.diff ? (
            <DiffResult result={current.diff} language={language} />
          ) : (
            <div className="text-tools-editor text-tools-output">
              <div className="text-tools-editor-heading">
                <Label htmlFor={`${id}-output`}>{t('结果', 'Result')}</Label>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    void copy();
                  }}
                >
                  <Copy size={14} aria-hidden="true" />
                  {t('复制结果', 'Copy result')}
                </Button>
              </div>
              <Textarea
                id={`${id}-output`}
                readOnly
                value={current.output}
                spellCheck={false}
                aria-label={t('工具结果', 'Tool output')}
              />
            </div>
          ))}
      </div>
    </section>
  );
}

export function DocumentPage({ route }: ComponentDocumentProps) {
  const { snapshot } = useTabvo();
  const language = snapshot?.settings.language ?? 'zh-CN';
  if (!snapshot)
    return <p role="status">{language === 'en' ? 'Loading text tools…' : '正在加载文本工具…'}</p>;
  if (
    route.componentType !== TEXT_TOOLS_TYPE ||
    (route.kind === 'component' && !isTextToolId(route.itemId))
  )
    return (
      <div>
        <p role="status">
          {language === 'en' ? 'This tool has no saved documents.' : '此工具没有已保存的文档。'}
        </p>
        <Button type="button" variant="ghost" onClick={returnToWorkbench}>
          {language === 'en' ? 'Back to workspace' : '返回工作台'}
        </Button>
      </div>
    );
  const instance = snapshot.settings.workbench?.instances.find(
    (entry) =>
      entry.componentType === TEXT_TOOLS_TYPE &&
      (!route.sidebarLink?.sourceInstanceId ||
        entry.instanceId === route.sidebarLink.sourceInstanceId),
  );
  let initialTool: TextToolId = 'json';
  if (instance) {
    try {
      initialTool = parseTextToolsConfig(instance.config).defaultTool;
    } catch {
      /* Invalid preferences never expose or overwrite working input. */
    }
  }
  const tool =
    route.kind === 'component' && isTextToolId(route.itemId) ? route.itemId : initialTool;
  return (
    <TextToolsPage
      initialTool={tool}
      language={language}
      onShowTools={() => {
        const previous = route.sidebarLink;
        const link =
          previous?.sourceInstanceId &&
          !snapshot.settings.workbench?.instances.some(
            (value) =>
              value.instanceId === previous.sourceInstanceId &&
              value.componentType === TEXT_TOOLS_TYPE,
          )
            ? { token: crypto.randomUUID() }
            : (previous ??
              (instance
                ? { token: crypto.randomUUID(), sourceInstanceId: instance.instanceId }
                : undefined));
        void showTextToolsSidebar(tool, link).catch(notice);
      }}
    />
  );
}
