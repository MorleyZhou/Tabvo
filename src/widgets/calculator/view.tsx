import { useLayoutEffect, useRef, useState } from 'react';
import { Calculator, History, Trash2 } from 'lucide-react';
import { createReactView, type ViewProps } from '../../host/react-view';
import { Button } from '../../components/ui/button';
import { Empty } from '../../ui/primitives';
import { act, translate, useTabvo, useT } from '../../ui/store';
import { readWorkspaceSidebarCommand } from '../../platform/workspace-link';
import { calculatorHistory } from './history-client';
import { historyScopeKey, type CalculatorHistoryScope } from './history';
import { conversionFields } from './session';
import { getUnitCategory } from './units';
import {
  calculatorHistoryScope,
  calculatorSourceToken,
  cancelCalculatorNavigation,
  openCalculatorWorkspace,
  readCalculatorHistoryId,
  resolveCalculatorPanelSource,
} from './navigation';
import { useCalculatorHistory } from './useHistory';
import './styles.css';

function CalculatorSidebar({ params }: ViewProps) {
  const { snapshot } = useTabvo(),
    t = useT();
  const [fallbackToken] = useState(() => crypto.randomUUID());
  const source = resolveCalculatorPanelSource(params, snapshot?.settings.workbench?.instances);
  const fallback =
    source.status === 'bound' ? calculatorSourceToken(source.instance.instanceId) : fallbackToken;
  const scope = source.status === 'invalid' ? null : calculatorHistoryScope(params, fallback);
  const key = scope ? historyScopeKey(scope) : '';
  if (!snapshot) return null;
  if (!scope)
    return (
      <Empty title={t('来源计算器已不可用', 'The calculator source is unavailable')}>
        {t('请从工作台重新打开计算器。', 'Open the calculator again from your workspace.')}
      </Empty>
    );
  return <CalculatorHistoryPanel key={key} scope={scope} params={params} />;
}
export function CalculatorHistoryPanel({
  scope,
  params,
}: {
  scope: CalculatorHistoryScope;
  params: ViewProps['params'];
}) {
  const t = useT();
  const key = historyScopeKey(scope);
  const currentKey = useRef(key);
  currentKey.current = key;
  const history = useCalculatorHistory(scope);
  const [busy, setBusy] = useState(false),
    [clearError, setClearError] = useState(false);
  const pending = useRef(false),
    alive = useRef(true);
  useLayoutEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      cancelCalculatorNavigation();
    };
  }, []);
  const selected = readCalculatorHistoryId(readWorkspaceSidebarCommand(params)?.selectedItemId);
  return (
    <section className="calculator-history" aria-label={t('计算历史', 'Calculation history')}>
      <header>
        <h2>
          <History size={17} aria-hidden="true" />
          {t('历史记录', 'History')}
        </h2>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label={t('清空当前历史', 'Clear this history')}
          disabled={busy || !history.entries.length}
          onClick={() => {
            if (pending.current) return;
            pending.current = true;
            setBusy(true);
            setClearError(false);
            void calculatorHistory
              .clear(scope)
              .catch(() => {
                if (alive.current && currentKey.current === key) setClearError(true);
              })
              .finally(() => {
                pending.current = false;
                if (alive.current && currentKey.current === key) setBusy(false);
              });
          }}
        >
          <Trash2 size={15} aria-hidden="true" />
        </Button>
      </header>
      <Button type="button" variant="outline" onClick={() => act(openCalculatorWorkspace(scope))}>
        <Calculator size={15} aria-hidden="true" />
        {t('打开计算器', 'Open calculator')}
      </Button>
      {history.loading && (
        <p role="status" className="calculator-note">
          {t('正在读取历史…', 'Loading history…')}
        </p>
      )}
      {(history.error || clearError) && (
        <div role="alert" className="calculator-error">
          {t('临时历史不可用，请重试。', 'Session history is unavailable. Try again.')}
          <Button variant="ghost" size="sm" onClick={history.retry}>
            {t('重试', 'Retry')}
          </Button>
        </div>
      )}
      {!history.loading && !history.error && !history.entries.length && (
        <Empty title={t('还没有计算记录', 'No calculations yet')}>
          {t(
            '在计算器中按 Enter 或 = 记录结果。',
            'Press Enter or = in the calculator to record a result.',
          )}
        </Empty>
      )}
      <ol className="calculator-history-list">
        {history.entries.map((entry) => {
          let expression: string, result: string;
          if (entry.content.kind === 'calculation') {
            expression = entry.content.expression;
            result = entry.content.result;
          } else {
            const content = entry.content,
              fields = conversionFields(
                { input: content.input, side: content.side },
                content.config,
              ),
              units = getUnitCategory(content.config.category).units;
            expression = `${fields.from} ${units.find((unit) => unit.id === content.config.fromUnit)?.symbol}`;
            result = `${fields.to} ${units.find((unit) => unit.id === content.config.toUnit)?.symbol}`;
          }
          return (
            <li key={entry.id}>
              <Button
                type="button"
                variant="ghost"
                aria-current={selected === entry.id ? 'page' : undefined}
                onClick={() => act(openCalculatorWorkspace(scope, entry.id))}
              >
                <span>{expression}</span>
                <strong>{result}</strong>
              </Button>
            </li>
          );
        })}
      </ol>
      <p className="calculator-note">
        {t('历史仅保留在本次浏览器会话。', 'History lasts only for this browser session.')}
      </p>
    </section>
  );
}
export default createReactView(
  {
    id: 'calculator',
    get title() {
      return translate('计算历史', 'Calculation history');
    },
    icon: 'calculator',
  },
  CalculatorSidebar,
);
