import { Button } from '../ui/button';
import { useId, useState } from 'react';
import { Shield, Globe, SlidersHorizontal, LockKeyhole } from 'lucide-react';
import { Modal } from '../../ui/primitives';
import { Label } from '../ui/label';
import { NativeSelect, NativeSelectOption } from '../ui/native-select';
import { act, notice, repository, useTabvo, useT } from '../../ui/store';
import { PrivacyPanel } from './PrivacyPanel';

export function Settings({
  open,
  onOpenChange,
  onOpenChangeComplete,
}: {
  open: boolean;
  onOpenChange: (value: boolean) => void;
  onOpenChangeComplete?: (value: boolean) => void;
}) {
  const { snapshot } = useTabvo();
  const t = useT();
  const languageId = useId();
  const [tab, setTab] = useState<'general' | 'privacy'>('general');
  if (!snapshot) return null;
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      onOpenChangeComplete={onOpenChangeComplete}
      title={t('设置', 'Settings')}
      wide
    >
      <div className="settings-layout">
        <nav aria-label={t('设置分类', 'Settings sections')}>
          <Button
            variant="ghost"
            className={tab === 'general' ? 'active justify-start' : 'justify-start'}
            aria-current={tab === 'general' ? 'page' : undefined}
            onClick={() => setTab('general')}
          >
            <SlidersHorizontal size={17} />
            {t('通用', 'General')}
          </Button>
          <Button
            variant="ghost"
            className={tab === 'privacy' ? 'active justify-start' : 'justify-start'}
            aria-current={tab === 'privacy' ? 'page' : undefined}
            onClick={() => setTab('privacy')}
          >
            <Shield size={17} />
            {t('隐私', 'Privacy')}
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
            <PrivacyPanel />
          )}
        </div>
      </div>
    </Modal>
  );
}
