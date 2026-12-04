import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, RefreshCw } from 'lucide-react';
import { Button } from '../ui/button';
import { getPrivacyStatus } from '../../platform/browser';
import { useTabvo, useT } from '../../ui/store';
import { summarizePrivacyPermissions, type PrivacyPermissions } from './privacy-permissions';
import './settings-privacy.css';

type PermissionState =
  { status: 'loading' } | { status: 'error' } | { status: 'ready'; value: PrivacyPermissions };

export function PrivacyPanel() {
  const t = useT();
  const { snapshot } = useTabvo();
  const language = snapshot?.settings.language ?? 'zh-CN';
  const id = useId();
  const request = useRef(0);
  const [state, setState] = useState<PermissionState>({ status: 'loading' });
  const refresh = useCallback(() => {
    const current = ++request.current;
    setState({ status: 'loading' });
    void getPrivacyStatus().then(
      (value) => {
        if (request.current === current) setState({ status: 'ready', value });
      },
      () => {
        if (request.current === current) setState({ status: 'error' });
      },
    );
  }, []);
  useEffect(() => {
    refresh();
    return () => {
      request.current += 1;
    };
  }, [refresh]);
  const summary = state.status === 'ready' ? summarizePrivacyPermissions(state.value) : null;
  return (
    <section className="privacy-panel" aria-labelledby={`${id}-title`}>
      <header className="privacy-intro">
        <h3 id={`${id}-title`}>{t('隐私与权限', 'Privacy & permissions')}</h3>
        <p>
          {t(
            '了解数据保存方式和浏览器授权。',
            'See how your data is stored and which permissions are allowed.',
          )}
        </p>
      </header>
      <section className="privacy-section" aria-labelledby={`${id}-data`}>
        <h4 id={`${id}-data`}>{t('数据使用', 'Data use')}</h4>
        <div className="privacy-group">
          <div className="privacy-row">
            <h5>{t('本地保存', 'Stored locally')}</h5>
            <p>
              {t(
                '收藏、便笺、待办、日程和组件设置保存在当前浏览器，不会自动同步。计算历史仅保留本次浏览器会话，文本工具输入在关闭页面后清除。',
                'Favorites, notes, tasks, events, and widget settings stay in this browser without automatic sync. Calculation history lasts for this browser session; text-tool input clears when its page closes.',
              )}
            </p>
          </div>
          <div className="privacy-row">
            <h5>{t('联网行为', 'Network connections')}</h5>
            <p>
              {t(
                '打开网页会连接对应网站。搜索内容会发送给你选择的搜索引擎。便笺中的外链图片会从来源网站加载。',
                'Opening a page connects to that website. Searches go to your selected search engine. Linked images in notes load from their source websites.',
              )}
            </p>
          </div>
        </div>
      </section>
      <section
        className="privacy-section"
        aria-labelledby={`${id}-permissions`}
        aria-busy={state.status === 'loading'}
      >
        <div className="privacy-section-heading">
          <h4 id={`${id}-permissions`}>{t('浏览器权限', 'Browser permissions')}</h4>
          <Button variant="ghost" size="xs" onClick={refresh} disabled={state.status === 'loading'}>
            <RefreshCw size={13} aria-hidden="true" />
            {state.status === 'loading'
              ? t('读取中…', 'Reading…')
              : state.status === 'error'
                ? t('重试', 'Retry')
                : t('刷新', 'Refresh')}
          </Button>
        </div>
        {state.status === 'loading' && (
          <p className="privacy-message" role="status">
            {t('正在读取浏览器授权…', 'Reading browser permissions…')}
          </p>
        )}
        {state.status === 'error' && (
          <p className="privacy-message privacy-error" role="alert">
            {t('暂时无法读取权限，请重试。', 'Permissions could not be read. Try again.')}
          </p>
        )}
        {summary && (
          <>
            <dl className="privacy-group privacy-access">
              <div className="privacy-row">
                <dt>{t('标签页信息', 'Tab information')}</dt>
                <dd className="privacy-access-value">
                  {summary.tabInformationAllowed
                    ? t('已允许', 'Allowed')
                    : t('未允许', 'Not allowed')}
                </dd>
                <dd className="privacy-access-description">
                  {t(
                    '可选权限。允许读取标签页标题和地址，用于收藏时自动填写，也可手动填写。',
                    'Optional access to tab titles and addresses to fill in a favorite. You can also enter them manually.',
                  )}
                </dd>
              </div>
              <div className="privacy-row">
                <dt>{t('网站访问范围', 'Website access scopes')}</dt>
                <dd className="privacy-access-value">
                  {summary.origins.length ? t('已授予', 'Granted') : t('未授予', 'Not granted')}
                </dd>
                <dd className="privacy-access-description">
                  {summary.origins.length
                    ? t(
                        '已允许的网站范围列在下方权限详情中。',
                        'Granted website scopes are listed in the permission details below.',
                      )
                    : t(
                        '没有已授权的网站范围。当前网页信息权限单独显示。',
                        'No website scopes are granted. Page information access is listed separately.',
                      )}
                </dd>
              </div>
            </dl>
            <details className="privacy-details">
              <summary>
                <span>{t('查看全部权限', 'View all permissions')}</span>
                <span className="privacy-permission-count">{summary.permissions.length}</span>
                <ChevronDown size={14} aria-hidden="true" />
              </summary>
              <div className="privacy-details-content">
                {summary.permissions.length ? (
                  <ul className="privacy-permissions">
                    {summary.permissions.map((permission) => (
                      <li key={permission.id}>
                        <div className="privacy-permission-name">
                          <strong>{permission.title[language]}</strong>
                          <code>{permission.id}</code>
                        </div>
                        <p>{permission.purpose[language]}</p>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>
                    {t(
                      '浏览器未返回已授权的权限。',
                      'The browser returned no granted permissions.',
                    )}
                  </p>
                )}
                {!!summary.origins.length && (
                  <div className="privacy-origin-scopes">
                    <h5>{t('网站访问范围', 'Website access scopes')}</h5>
                    <ul>
                      {summary.origins.map((origin) => (
                        <li key={origin}>
                          <code>{origin}</code>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </details>
            <p className="privacy-footnote">
              {t(
                '可在浏览器的扩展管理中调整权限。',
                'You can manage permissions in your browser’s extension settings.',
              )}
            </p>
          </>
        )}
      </section>
    </section>
  );
}
