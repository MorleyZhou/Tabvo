import { useEffect, useRef, useState } from 'react';
import { Calculator, History } from 'lucide-react';
import { Button } from '../../components/ui/button';
import type { ComponentDocumentProps } from '../../widget-system/contract';
import { buildWorkspaceHash, readWorkspaceRoute } from '../../platform/workspace';
import { notice, repository, useTabvo, useT } from '../../ui/store';
import { CalculatorFace } from './CalculatorFace';
import { createCalculatorConfig, type CalculatorConfig } from './config';
import { calculatorHistory } from './history-client';
import { parseHistoryScope, readCalculatorRecall, type CalculatorHistoryContent } from './history';
import {
  calculatorRoute,
  readCalculatorHistoryId,
  resolveCalculatorPanelSource,
  returnFromCalculator,
  showCalculatorHistory,
} from './navigation';
import './styles.css';

export function DocumentPage({ route }: ComponentDocumentProps) {
  const [fallbackToken] = useState(() => crypto.randomUUID());
  return (
    <CalculatorDocumentSession
      key={`${route.sidebarLink?.sourceInstanceId ?? 'global'}:${route.sidebarLink?.token ?? fallbackToken}`}
      route={route}
      fallbackToken={fallbackToken}
    />
  );
}
function CalculatorDocumentSession({
  route,
  fallbackToken,
}: ComponentDocumentProps & { fallbackToken: string }) {
  const { snapshot } = useTabvo(),
    t = useT();
  const [local, setLocal] = useState(() => ({ config: createCalculatorConfig(), revision: 0 }));
  const [recall, setRecall] = useState<{ requestId: string; content: CalculatorHistoryContent }>();
  const [recallError, setRecallError] = useState(false);
  const lastConfig = useRef<CalculatorConfig>(createCalculatorConfig());
  const interaction = useRef(0);
  const routeHash = buildWorkspaceHash(route),
    latestHash = useRef(routeHash);
  latestHash.current = routeHash;
  const scope = parseHistoryScope(route.sidebarLink ?? { token: fallbackToken });
  const effectiveRoute = route.sidebarLink ? route : calculatorRoute(scope);
  const source = resolveCalculatorPanelSource(
    scope.sourceInstanceId
      ? { widget: { version: 1, sourceInstanceId: scope.sourceInstanceId } }
      : {},
    snapshot?.settings.workbench?.instances,
  );
  const instance = source.status === 'bound' ? source.instance : null;
  const available = !!snapshot && source.status !== 'invalid';
  const sourceAvailable = useRef(available);
  sourceAvailable.current = available;
  if (instance) lastConfig.current = { ...instance.config };
  const historyId = route.kind === 'component' ? readCalculatorHistoryId(route.itemId) : undefined;
  useEffect(() => {
    if (!historyId || !available) return;
    let alive = true;
    const requestInteraction = interaction.current;
    const current = () => {
      if (
        !alive ||
        !sourceAvailable.current ||
        latestHash.current !== routeHash ||
        interaction.current !== requestInteraction
      )
        return false;
      try {
        return buildWorkspaceHash(readWorkspaceRoute(window.location.hash)) === routeHash;
      } catch {
        return false;
      }
    };
    setRecallError(false);
    void readCalculatorRecall(calculatorHistory, scope, historyId, current).then(
      (entry) => {
        if (!current()) return;
        if (entry) setRecall({ requestId: routeHash, content: entry.content });
        else setRecallError(true);
      },
      () => {
        if (current()) setRecallError(true);
      },
    );
    return () => {
      alive = false;
    };
  }, [routeHash, available]);
  if (!snapshot) return null;
  const unavailable = source.status === 'invalid';
  async function preferences(config: CalculatorConfig) {
    if (unavailable) throw new Error('Calculator source unavailable.');
    if (instance)
      await repository.updateWidgetConfig(instance.instanceId, config, instance.revision);
    else setLocal((previous) => ({ config, revision: previous.revision + 1 }));
  }
  return (
    <section className="calculator-document" aria-label={t('计算器工作台', 'Calculator workspace')}>
      <header className="calculator-document-heading">
        <div>
          <h1>
            <Calculator size={24} aria-hidden="true" />
            {t('计算与换算', 'Calculator & converter')}
          </h1>
        </div>
        <div>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              void showCalculatorHistory(effectiveRoute).catch(notice);
            }}
          >
            <History size={15} aria-hidden="true" />
            {t('历史记录', 'History')}
          </Button>
          <Button type="button" variant="ghost" onClick={returnFromCalculator}>
            {t('返回工作台', 'Back to workspace')}
          </Button>
        </div>
      </header>
      {unavailable && (
        <p role="alert" className="calculator-error">
          {t(
            '来源计算器已不可用，当前输入仍保留供复制。',
            'The source is unavailable. Your current input is kept for copying.',
          )}
        </p>
      )}
      {recallError && (
        <p role="alert" className="calculator-error">
          {t(
            '此历史记录已清除、过期或不属于当前会话，当前输入未改变。',
            'This record was cleared, expired, or belongs to another session. Your input has not changed.',
          )}
        </p>
      )}
      <div className="calculator-document-body">
        <CalculatorFace
          config={instance?.config ?? (unavailable ? lastConfig.current : local.config)}
          revision={instance?.revision ?? local.revision}
          language={snapshot.settings.language}
          disabled={unavailable}
          onPreferences={preferences}
          reportError={notice}
          recall={recall}
          onRecord={(content) => calculatorHistory.append(scope, content)}
          onInteraction={() => {
            interaction.current++;
          }}
        />
      </div>
    </section>
  );
}
