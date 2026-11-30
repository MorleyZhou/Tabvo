import { useEffect, useState } from 'react';
import {
  ShieldCheck,
  HardDrives,
  Globe,
  SlidersHorizontal,
  PuzzlePiece,
  LockSimple,
  ArrowSquareOut,
} from '@phosphor-icons/react';
import { Modal, Field } from '../ui/primitives';
import { act, notice, repository, useTabvo, useT } from '../ui/store';
import { SEARCH_ENGINES } from '../platform/search';
import { getPrivacyStatus, openSidebarView } from '../platform/browser';

export function Settings({
  open,
  onOpenChange,
  onEmpty,
}: {
  open: boolean;
  onOpenChange: (value: boolean) => void;
  onEmpty?: () => void;
}) {
  const { snapshot } = useTabvo();
  const t = useT();
  const [tab, setTab] = useState<'general' | 'privacy'>('general');
  const [permissions, setPermissions] = useState<{
    permissions: string[];
    origins: string[];
  } | null>(null);
  const [permissionError, setPermissionError] = useState('');
  function refresh() {
    void getPrivacyStatus()
      .then(setPermissions)
      .catch((error) => setPermissionError(String(error)));
  }
  useEffect(() => {
    if (open && tab === 'privacy') refresh();
  }, [open, tab]);
  if (!snapshot) return null;
  const purposes: Record<string, string> = {
    storage: t('侧栏与工作台的临时页面路由', 'Temporary sidebar and workspace routing'),
    activeTab: t(
      '点击工具栏时读取当前页以快速收藏',
      'Read the current page when you open the toolbar popup',
    ),
    search: t('用浏览器默认搜索引擎搜索', 'Search with the browser’s default engine'),
    sidePanel: t('承载常驻侧边栏', 'Host the persistent sidebar'),
    tabs: t(
      '仅在保存本机会话时读取当前窗口的标签',
      'Read current-window tabs only when saving a local session',
    ),
    tabGroups: t(
      '保存和恢复会话中的分组名称及颜色',
      'Save and restore session group names and colors',
    ),
    favicon: t('浏览器本地图标访问', 'Access browser-local icons'),
  };
  return (
    <Modal open={open} onOpenChange={onOpenChange} title={t('设置', 'Settings')} wide>
      <div className="settings-layout">
        <nav aria-label={t('设置分类', 'Settings sections')}>
          <button className={tab === 'general' ? 'active' : ''} onClick={() => setTab('general')}>
            <SlidersHorizontal size={17} />
            {t('通用', 'General')}
          </button>
          <button className={tab === 'privacy' ? 'active' : ''} onClick={() => setTab('privacy')}>
            <ShieldCheck size={17} />
            {t('隐私自查', 'Privacy check')}
          </button>
        </nav>
        <div className="settings-body">
          {tab === 'general' ? (
            <>
              <h3>{t('你的工作台，留在你的设备上。', 'Your workspace, on your device.')}</h3>
              <Field label={t('界面语言', 'Language')}>
                <select
                  value={snapshot.settings.language}
                  onChange={(e) =>
                    act(repository.updateSettings({ language: e.target.value as 'zh-CN' | 'en' }))
                  }
                >
                  <option value="zh-CN">简体中文</option>
                  <option value="en">English</option>
                </select>
              </Field>
              <div className="setting-detail">
                <Globe size={18} />
                <div>
                  <strong>{t('搜索', 'Search')}</strong>
                  <p>
                    {t(
                      '在工作台搜索框左侧切换引擎，按 Enter 搜索。',
                      'Choose an engine in the workbench search field, then press Enter.',
                    )}
                    <br />
                    {
                      SEARCH_ENGINES.find((engine) => engine.id === snapshot.settings.searchEngine)
                        ?.name
                    }
                  </p>
                </div>
              </div>
              <div className="setting-detail">
                <LockSimple size={18} />
                <div>
                  <strong>{t('同步已关闭', 'Sync is off')}</strong>
                  <p>
                    {t(
                      'P0 仅使用本地加密存储，无需账号。',
                      'P0 uses local encrypted storage. No account needed.',
                    )}
                  </p>
                </div>
              </div>
              <div className="setting-detail">
                <PuzzlePiece size={18} />
                <div>
                  <strong>{t('组件兼容性检查', 'Component compatibility check')}</strong>
                  <p>
                    {t(
                      '打开一个空白组件，验证侧栏能正常切换和返回。',
                      'Open an empty component to verify sidebar navigation and cleanup.',
                    )}
                  </p>
                  <button
                    className="secondary"
                    onClick={() => {
                      if (onEmpty) onEmpty();
                      else {
                        act(openSidebarView('empty'));
                        onOpenChange(false);
                      }
                    }}
                  >
                    {t('打开空组件', 'Open empty component')}
                    <ArrowSquareOut size={14} />
                  </button>
                </div>
              </div>
              <p className="hint">Tabvo 0.1.0 · P0</p>
            </>
          ) : (
            <>
              <div className="privacy-banner">
                <ShieldCheck size={25} />
                <div>
                  <strong>{t('本地优先，默认离线', 'Local first, offline by default')}</strong>
                  <p>
                    {t(
                      '没有账号、广告、遥测或厂商服务器。',
                      'No accounts, advertising, telemetry, or vendor servers.',
                    )}
                  </p>
                </div>
              </div>
              <h3>{t('当前权限与用途', 'Current permissions and purposes')}</h3>
              {permissionError && <p role="alert">{permissionError}</p>}
              {permissions ? (
                <ul className="permission-list">
                  {permissions.permissions.map((permission) => (
                    <li key={permission}>
                      <code>{permission}</code>
                      <span>
                        {purposes[permission] ??
                          t('浏览器提供的扩展权限', 'Browser extension permission')}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted">{t('正在读取权限…', 'Reading permissions…')}</p>
              )}
              <p className="hint">
                {t('站点权限：', 'Site access: ')}
                {permissions?.origins.join(', ') || t('无', 'None')}
              </p>
              <button className="text-button" onClick={refresh}>
                {t('重新检查', 'Refresh')}
              </button>
              <h3>{t('已知联网场景', 'When Tabvo connects')}</h3>
              <p>
                {t(
                  '只有你提交搜索、输入网址或打开收藏、恢复会话时，浏览器才访问相应网站。P0 不在后台抓取网页，也不读取浏览历史。',
                  'Submitting a search or URL, opening a favorite, or restoring a session navigates the browser to that site. P0 does not fetch pages in the background or read browsing history.',
                )}
              </p>
              <h3>
                <HardDrives size={17} />
                {t('数据位置与保留', 'Data location and retention')}
              </h3>
              <p>
                {t(
                  'Space、收藏、便笺及历史、本机会话保存在此浏览器配置的加密 IndexedDB 中。设备密钥不导出；临时侧栏请求与工作台页面登记仅留在内存存储中。数据持续保留，直到你主动删除或卸载扩展。便笺历史最多 20 版，会话最多 50 个。',
                  'Spaces, favorites, notes with history, and sessions are encrypted in this browser profile’s IndexedDB. The device key is not exported. Temporary sidebar requests and workspace page registrations use memory storage. Data stays until you delete it or uninstall the extension. Notes retain up to 20 versions; sessions up to 50.',
                )}
              </p>
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}
