import { Calculator } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { WidgetIcon } from '../../components/WidgetIcon';
import type { WidgetPreviewProps, WidgetViewProps } from '../../widget-system/contract';
import type { CalculatorConfig } from './config';
import { convertUnitValue, getUnitCategory } from './units';
import { formatCalculatorResult } from './math';
import { CalculatorFace, calculatorKeys } from './CalculatorFace';
import { calculatorSourceToken, openCalculatorFromWidget } from './navigation';
import { calculatorHistory } from './history-client';
import './styles.css';
export { Settings } from './Settings';

export function View({ instance, size, ctx }: WidgetViewProps<CalculatorConfig>) {
  const t = (zh: string, en: string) => (ctx.language === 'en' ? en : zh);
  const disabled = ctx.editing || ctx.visibility !== 'active' || ctx.signal.aborted;
  const open = () => {
    if (!disabled) void openCalculatorFromWidget(instance.instanceId).catch(ctx.reportError);
  };
  if (size.id === 'compact')
    return (
      <WidgetIcon
        icon={Calculator}
        title={t('计算器', 'Calculator')}
        disabled={disabled}
        onClick={open}
      />
    );
  return (
    <div className="calculator-direct" data-size={size.id}>
      <CalculatorFace
        config={instance.config}
        revision={instance.revision}
        language={ctx.language}
        variant="card"
        disabled={disabled}
        onPreferences={ctx.updateConfig}
        reportError={ctx.reportError}
        onRecord={(content) =>
          calculatorHistory.append(
            {
              sourceInstanceId: instance.instanceId,
              token: calculatorSourceToken(instance.instanceId),
            },
            content,
          )
        }
        extra={
          <Button
            type="button"
            variant="ghost"
            className="calculator-open-button"
            size="xs"
            disabled={disabled}
            onClick={open}
            aria-label={t('打开完整计算器', 'Open full calculator')}
            title={t('打开完整计算器', 'Open full calculator')}
          >
            {t('打开', 'Open')}
          </Button>
        }
      />
    </div>
  );
}
export function Preview({ instance, size, language }: WidgetPreviewProps<CalculatorConfig>) {
  const title = language === 'en' ? 'Calculator' : '计算器';
  if (size.id === 'compact')
    return (
      <div className="calculator-compact-preview">
        <Calculator size={27} strokeWidth={1.8} aria-hidden="true" />
        <strong>{title}</strong>
      </div>
    );
  const config = instance.config,
    category = getUnitCategory(config.category);
  return (
    <div
      className="calculator-face calculator-face-preview"
      data-variant="card"
      data-mode={config.mode}
    >
      <div className="calculator-preview-mode">
        {config.mode === 'converter' ? (language === 'en' ? 'Converter' : '单位换算') : title}
      </div>
      {config.mode === 'converter' ? (
        <div className="calculator-preview-conversion">
          <span>
            {category.units.find((unit) => unit.id === config.fromUnit)!.symbol} →{' '}
            {category.units.find((unit) => unit.id === config.toUnit)!.symbol}
          </span>
          <strong>
            1 →{' '}
            {formatCalculatorResult(
              convertUnitValue(1, config.category, config.fromUnit, config.toUnit),
            )}
          </strong>
        </div>
      ) : (
        <>
          <div className="calculator-preview-expression">2 × (3 + 4)</div>
          <strong className="calculator-answer">14</strong>
          <div className="calculator-keypad" aria-hidden="true">
            {calculatorKeys.map((key) => (
              <span key={key}>{key === 'sign' ? '±' : key === 'Backspace' ? '⌫' : key}</span>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
