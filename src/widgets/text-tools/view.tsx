import { useLayoutEffect, useState } from 'react';
import { Braces, Link2, Binary, Fingerprint, GitCompare, FileCode2 } from 'lucide-react';
import { createReactView, type ViewProps } from '../../host/react-view';
import { useTabvo, useT, translate, act } from '../../ui/store';
import { useComponents } from '../../widget-system/react';
import { useSidebarProjection } from '../../widget-system/useSidebarProjection';
import { readWorkspaceSidebarCommand } from '../../platform/workspace-link';
import { Button } from '../../components/ui/button';
import { Empty } from '../../ui/primitives';
import {
  TEXT_TOOLS_TYPE,
  TEXT_TOOLS_PROJECTION_ID,
  TEXT_TOOLS_VIEW_ID,
  isTextToolId,
  parseTextToolsConfig,
  toolTitles,
  type TextToolId,
} from './config';
import { cancelTextToolOpenings, openTextTool } from './navigation';
import type { TextToolListItem } from './projection';
import './styles.css';

const icons = { json: Braces, url: Link2, base64: Binary, uuid: Fingerprint, diff: GitCompare };
const descriptions: Record<TextToolId, [string, string]> = {
  json: ['格式化与压缩', 'Format and minify'],
  url: ['单个 URL 组件编解码', 'Encode or decode a URL component'],
  base64: ['UTF-8 文本编解码', 'Encode or decode UTF-8 text'],
  uuid: ['生成随机标识', 'Generate random identifiers'],
  diff: ['逐行查看差异', 'Compare text line by line'],
};

function ToolsSidebar({ params }: ViewProps) {
  const { snapshot } = useTabvo();
  const t = useT();
  const registry = useComponents();
  const raw = params.widget;
  const route =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : undefined;
  const instance =
    route &&
    snapshot?.settings.workbench?.instances.find(
      (value) => value.instanceId === route.sourceInstanceId,
    );
  let valid = raw === undefined;
  let defaultTool: TextToolId = 'json';
  if (
    route &&
    route.version === 1 &&
    typeof route.sourceInstanceId === 'string' &&
    Object.keys(route).every((key) =>
      ['version', 'sourceInstanceId', 'selectedItemId'].includes(key),
    ) &&
    (route.selectedItemId === undefined || isTextToolId(route.selectedItemId)) &&
    instance?.componentType === TEXT_TOOLS_TYPE &&
    instance.configVersion === 1 &&
    instance.sizeId === 'compact'
  ) {
    try {
      defaultTool = parseTextToolsConfig(instance.config).defaultTool;
      valid = true;
    } catch {
      /* Unavailable sources stay unavailable. */
    }
  }
  const projection = useSidebarProjection<TextToolListItem>(
    registry,
    TEXT_TOOLS_PROJECTION_ID,
    !valid ? null : instance ? { instance } : { scope: { defaultTool } },
  );
  const command = readWorkspaceSidebarCommand(params);
  const [localToken] = useState(() => crypto.randomUUID());
  const token = command?.token ?? localToken;
  useLayoutEffect(() => cancelTextToolOpenings, [instance?.instanceId, token, valid]);
  const selected = isTextToolId(route?.selectedItemId)
    ? route.selectedItemId
    : isTextToolId(command?.selectedItemId)
      ? command.selectedItemId
      : defaultTool;
  if (!snapshot) return null;
  if (!valid)
    return (
      <Empty icon={<FileCode2 size={24} />} title={t('工具来源已失效', 'Tool source unavailable')}>
        {t('请从工作台重新打开文本工具。', 'Open text tools again from the workspace.')}
      </Empty>
    );
  return (
    <nav className="text-tools-sidebar" aria-label={t('文本工具', 'Text tools')}>
      {projection.items.map(({ id }) => {
        const Icon = icons[id];
        return (
          <Button
            key={id}
            type="button"
            variant="ghost"
            className="text-tool-navigation"
            aria-current={selected === id ? 'page' : undefined}
            onClick={() =>
              act(
                openTextTool(id, {
                  token,
                  ...(instance ? { sourceInstanceId: instance.instanceId } : {}),
                }),
              )
            }
          >
            <Icon size={18} aria-hidden="true" />
            <span>
              <strong>{t(toolTitles[id]['zh-CN'], toolTitles[id].en)}</strong>
              <small>{t(...descriptions[id])}</small>
            </span>
          </Button>
        );
      })}
      {projection.status === 'loading' && (
        <p role="status" className="text-tools-hint">
          {t('正在读取工具…', 'Loading tools…')}
        </p>
      )}
      {(projection.status === 'error' || projection.status === 'unavailable') && (
        <Button variant="ghost" onClick={projection.retry}>
          {t('重试', 'Retry')}
        </Button>
      )}
    </nav>
  );
}

export default createReactView(
  {
    id: TEXT_TOOLS_VIEW_ID,
    get title() {
      return translate('文本工具', 'Text tools');
    },
    icon: 'file-code',
  },
  ToolsSidebar,
);
