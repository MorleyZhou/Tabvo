import { Button } from '../ui/button';
import { useEffect, useId, useState } from 'react';
import { ShieldCheck, HardDrive, Globe, SlidersHorizontal, LockKeyhole } from 'lucide-react';
import { Modal } from '../../ui/primitives';
import { Label } from '../ui/label';
import { NativeSelect, NativeSelectOption } from '../ui/native-select';
import { act, notice, repository, useTabvo, useT } from '../../ui/store';
import { getPrivacyStatus } from '../../platform/browser';

export function Settings({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (value: boolean) => void;
}) {
  const { snapshot } = useTabvo();
  const t = useT();
  const languageId = useId();
  const [tab, setTab] = useState<'general' | 'privacy'>('general');
  const [permissions, setPermissions] = useState<{
    permissions: string[];
    origins: string[];
  } | null>(null);
  const [permissionError, setPermissionError] = useState('');
  function refresh() {
    setPermissionError('');
    setPermissions(null);
    void getPrivacyStatus()
      .then(setPermissions)
      .catch(() =>
        setPermissionError(
          t('暂时无法读取权限，请重试。', 'Unable to read permissions. Please try again.'),
        ),
      );
  }
  useEffect(() => {
    if (open && tab === 'privacy') refresh();
  }, [open, tab]);
  if (!snapshot) return null;
  const purposes: Record<string, string> = {
    storage: t('临时页面状态', 'Temporary page state'),
    activeTab: t('读取当前网页', 'Read the current page'),
    search: t('浏览器搜索', 'Browser search'),
    sidePanel: t('显示侧边栏', 'Show the sidebar'),
    tabs: t('自动填入当前网页信息', 'Autofill current page info'),
    favicon: t('网站图标', 'Website icons'),
  };
  return (
    <Modal open={open} onOpenChange={onOpenChange} title={t('设置', 'Settings')} wide>
      <div className="settings-layout">
        <nav aria-label={t('设置分类', 'Settings sections')}>
          <Button
            variant="ghost"
            className={tab === 'general' ? 'active justify-start' : 'justify-start'}
            onClick={() => setTab('general')}
          >
            <SlidersHorizontal size={17} />
            {t('通用', 'General')}
          </Button>
          <Button
            variant="ghost"
            className={tab === 'privacy' ? 'active justify-start' : 'justify-start'}
            onClick={() => setTab('privacy')}
          >
            <ShieldCheck size={17} />
            {t('隐私自查', 'Privacy check')}
          </Button>
        </nav>
        <div className="settings-body">
          {tab === 'general' ? (
            <>
              <h3>{t('你的工作台，留在你的设备上。', 'Your workspace, on your device.')}</h3>
              <div className="field">
                <Label htmlFor={languageId}>{t('界面语言', 'Language')}</Label>
                <NativeSelect
                  id={languageId}
                  className="w-full"
                  value={snapshot.settings.language}
                  onChange={(e) =>
                    act(repository.updateSettings({ language: e.target.value as 'zh-CN' | 'en' }))
                  }
                >
                  <NativeSelectOption value="zh-CN">简体中文</NativeSelectOption>
                  <NativeSelectOption value="en">English</NativeSelectOption>
                </NativeSelect>
              </div>
              <div className="setting-detail">
                <Globe size={18} />
                <div>
                  <strong>{t('搜索', 'Search')}</strong>
                  <p>
                    {t(
                      '在工作台搜索组件中选择引擎，按 Enter 搜索。',
                      'Choose an engine in the workspace search widget, then press Enter.',
                    )}
                  </p>
                </div>
              </div>
              <div className="setting-detail">
                <LockKeyhole size={18} />
                <div>
                  <strong>{t('同步已关闭', 'Sync is off')}</strong>
                  <p>
                    {t(
                      '数据保存在当前浏览器，无需账号。',
                      'Data stays in this browser. No account needed.',
                    )}
                  </p>
                </div>
              </div>
              <p className="hint">Tabvo 0.1.0</p>
            </>
          ) : (
            <>
              <div className="privacy-banner">
                <ShieldCheck size={25} />
                <div>
                  <strong>{t('数据留在你的浏览器', 'Your data stays in your browser')}</strong>
                  <p>
                    {t(
                      '不收集浏览历史，不上传你的数据。',
                      'Tabvo does not collect browsing history or upload your data.',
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
              ) : !permissionError ? (
                <p className="muted">{t('正在读取权限…', 'Reading permissions…')}</p>
              ) : null}
              {permissions && (
                <p className="hint">
                  {t('站点权限：', 'Site access: ')}
                  {permissions.origins.join(', ') || t('无', 'None')}
                </p>
              )}
              <Button variant="ghost" className="text-button" onClick={refresh}>
                {t('重新检查', 'Refresh')}
              </Button>
              <h3>{t('何时联网', 'When Tabvo connects')}</h3>
              <p>
                {t(
                  '打开网页或搜索时，浏览器会连接相应网站。',
                  'Opening pages or searching connects the browser to those websites.',
                )}
              </p>
              <h3>
                <HardDrive size={17} />
                {t('数据保存', 'Data storage')}
              </h3>
              <p>
                {t(
                  '数据保存在当前浏览器，卸载扩展后会清除。',
                  'Data is saved in this browser and cleared when you uninstall Tabvo.',
                )}
              </p>
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}
