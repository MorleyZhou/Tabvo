import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { ArrowDownUp, Check, ChevronDown, Copy } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu';
import type { CalculatorConfig } from './config';
import { parseCalculatorConfig } from './config';
import {
  CalculatorError,
  evaluateExpression,
  formatCalculatorResult,
  MAX_EXPRESSION_LENGTH,
} from './math';
import { defaultUnitPair, getUnitCategory, UNIT_CATEGORIES, type UnitCategoryId } from './units';
import {
  applyCalculatorKey,
  calculatorShortcut,
  conversionFields,
  createCalculatorSession,
  createConversionSession,
  editCalculatorExpression,
  swappedConversionSession,
  type ConversionSession,
} from './session';
import './styles.css';
import type { CalculatorHistoryContent } from './history';

type Language = 'zh-CN' | 'en';
export const calculatorKeys = [
  'AC',
  'sign',
  '%',
  '/',
  '7',
  '8',
  '9',
  '*',
  '4',
  '5',
  '6',
  '-',
  '1',
  '2',
  '3',
  '+',
  'Backspace',
  '0',
  '.',
  '=',
] as const;
const signature = (config: Readonly<CalculatorConfig>) => JSON.stringify(config);
function ChoiceMenu({
  value,
  label,
  children,
  options,
  disabled,
  onChange,
}: {
  value: string;
  label: string;
  children: ReactNode;
  options: readonly { id: string; label: string }[];
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="ghost" className="calculator-choice" />}
        aria-label={label}
        disabled={disabled}
      >
        {children}
        <ChevronDown size={12} aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="calculator-choice-menu w-auto" align="end">
        <DropdownMenuRadioGroup
          value={value}
          onValueChange={(value) => {
            if (options.some((option) => option.id === value)) onChange(value);
          }}
        >
          {options.map((option) => (
            <DropdownMenuRadioItem value={option.id} key={option.id} closeOnClick>
              {option.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function CalculatorFace({
  config: storedConfig,
  revision,
  language,
  disabled = false,
  variant = 'panel',
  onPreferences,
  reportError,
  extra,
  recall,
  onRecord,
  onInteraction,
}: {
  config: Readonly<CalculatorConfig>;
  revision: number;
  language: Language;
  disabled?: boolean;
  variant?: 'panel' | 'card';
  onPreferences: (value: CalculatorConfig) => Promise<void>;
  reportError: (error: unknown) => void;
  extra?: ReactNode;
  recall?: { requestId: string; content: CalculatorHistoryContent };
  onRecord?: (content: CalculatorHistoryContent) => Promise<unknown>;
  onInteraction?: () => void;
}) {
  const t = (zh: string, en: string) => (language === 'en' ? en : zh);
  const id = useId();
  const [session, setSession] = useState(createCalculatorSession);
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const [recalledConfig, setRecalledConfig] = useState<CalculatorConfig | null>(null);
  const config = recalledConfig ?? storedConfig;
  const [historyStatus, setHistoryStatus] = useState<'idle' | 'saved' | 'error'>('idle');
  const historyEpoch = useRef(0);
  const [conversion, setConversion] = useState(createConversionSession);
  const [swap, setSwap] = useState<{
    signature: string;
    sourceRevision: number;
    session: ConversionSession;
  } | null>(null);
  const [busy, setBusy] = useState(false),
    [preferenceError, setPreferenceError] = useState(false);
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copying' | 'copied' | 'error'>('idle');
  const alive = useRef(true),
    pending = useRef(false),
    accepted = useRef<number | null>(null);
  const copyEpoch = useRef(0),
    needsFocus = useRef(false),
    expressionInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      copyEpoch.current++;
      historyEpoch.current++;
    };
  }, []);
  useLayoutEffect(() => {
    if (!needsFocus.current) return;
    needsFocus.current = false;
    expressionInput.current?.focus();
    expressionInput.current?.setSelectionRange(session.caret, session.caret);
  }, [session]);
  const storedSignature = signature(storedConfig);
  useEffect(() => {
    historyEpoch.current++;
    setHistoryStatus('idle');
    setRecalledConfig(null);
  }, [storedSignature, revision]);
  useEffect(() => {
    if (!recall) return;
    historyEpoch.current++;
    setHistoryStatus('idle');
    if (recall.content.kind === 'calculation') {
      setRecalledConfig({ ...storedConfig, mode: 'calculator' });
      const next = editCalculatorExpression(recall.content.expression);
      sessionRef.current = next;
      setSession(next);
      needsFocus.current = true;
    } else {
      setRecalledConfig(recall.content.config);
      setConversion({ input: recall.content.input, side: recall.content.side });
    }
  }, [recall?.requestId]);
  const currentSignature = signature(config);
  const currentConversion = swap?.signature === currentSignature ? swap.session : conversion;
  useEffect(() => {
    if (!swap) return;
    if (swap.signature === currentSignature) setConversion(swap.session);
    else if (revision === swap.sourceRevision) return;
    setSwap(null);
  }, [swap, currentSignature, revision]);
  const fields = useMemo(
    () => conversionFields(currentConversion, config),
    [currentConversion, currentSignature],
  );
  const category = getUnitCategory(config.category);
  const result = useMemo(() => {
    if (!session.expression.trim()) return { text: null, error: null };
    try {
      return { text: formatCalculatorResult(evaluateExpression(session.expression)), error: null };
    } catch (error) {
      return {
        text: null,
        error: error instanceof CalculatorError ? error.code : ('syntax' as const),
      };
    }
  }, [session.expression]);
  useEffect(() => {
    copyEpoch.current++;
    setCopyStatus('idle');
    setHistoryStatus('idle');
  }, [session.expression, currentConversion.input, currentConversion.side, currentSignature]);
  const blocked = disabled || busy || swap !== null;
  const errors = {
    empty: t('请输入数值。', 'Enter a value.'),
    syntax: t('请检查算式或数值。', 'Check the expression or value.'),
    limit: t('算式过长或过于复杂。', 'Expression is too complex.'),
    zero: t('不能除以零。', 'Cannot divide by zero.'),
    range:
      config.mode === 'calculator'
        ? t('结果超出数值范围。', 'The result is outside the numeric range.')
        : t('数值超出范围或温度低于绝对零度。', 'Out of range or below absolute zero.'),
    unit: t('请选择同类别单位。', 'Choose compatible units.'),
  };
  function interact() {
    historyEpoch.current++;
    setHistoryStatus('idle');
    onInteraction?.();
  }
  async function preferences(next: CalculatorConfig, nextConversion?: ConversionSession) {
    if (blocked || pending.current || accepted.current === revision) return;
    interact();
    pending.current = true;
    setBusy(true);
    setPreferenceError(false);
    try {
      const canonical = parseCalculatorConfig(next);
      await onPreferences(canonical);
      accepted.current = revision;
      if (alive.current && nextConversion)
        setSwap({
          signature: signature(canonical),
          sourceRevision: revision,
          session: nextConversion,
        });
    } catch (error) {
      if (alive.current) setPreferenceError(true);
      reportError(error);
    } finally {
      pending.current = false;
      if (alive.current) setBusy(false);
    }
  }
  function press(key: string) {
    if (blocked) return;
    interact();
    try {
      const selection = {
        start: expressionInput.current?.selectionStart ?? session.caret,
        end: expressionInput.current?.selectionEnd ?? session.caret,
      };
      const next = applyCalculatorKey(sessionRef.current, key, selection);
      sessionRef.current = next;
      setSession(next);
      needsFocus.current = true;
      if ((key === '=' || key === 'Enter') && next.answer !== null)
        saveHistory({ kind: 'calculation', expression: next.expression, result: next.answer });
    } catch {
      /* A length-bound keypad edit retains its last valid expression. */
    }
  }
  function saveHistory(content: CalculatorHistoryContent) {
    if (!onRecord) return;
    const ticket = ++historyEpoch.current;
    setHistoryStatus('idle');
    void onRecord(content).then(
      () => {
        if (alive.current && ticket === historyEpoch.current) setHistoryStatus('saved');
      },
      () => {
        if (alive.current && ticket === historyEpoch.current) setHistoryStatus('error');
      },
    );
  }
  function shortcut(event: KeyboardEvent<HTMLElement>) {
    if (config.mode !== 'calculator' || blocked) return;
    const target = event.target as HTMLElement;
    if (
      target.closest('button,[role="menuitem"],[role="menuitemradio"]') &&
      (event.key === 'Enter' || event.key === ' ')
    )
      return;
    const key = calculatorShortcut(
      {
        key: event.key,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        altKey: event.altKey,
        isComposing: event.nativeEvent.isComposing,
      },
      target.tagName === 'INPUT',
    );
    if (key) {
      event.preventDefault();
      press(key);
    }
  }
  async function copy(value: string) {
    if (blocked || !value || copyStatus === 'copying') return;
    const ticket = ++copyEpoch.current;
    setCopyStatus('copying');
    try {
      if (!globalThis.navigator?.clipboard?.writeText) throw new Error('Clipboard unavailable.');
      await navigator.clipboard.writeText(value);
      if (alive.current && ticket === copyEpoch.current) setCopyStatus('copied');
    } catch {
      if (alive.current && ticket === copyEpoch.current) setCopyStatus('error');
    }
  }
  const copyButton = (value: string, label: string) => (
    <Button
      type="button"
      size="icon-xs"
      variant="ghost"
      disabled={blocked || !value || copyStatus === 'copying'}
      aria-label={label}
      title={label}
      onClick={() => {
        void copy(value);
      }}
    >
      {copyStatus === 'copied' ? <Check size={14} /> : <Copy size={14} />}
    </Button>
  );
  const keyLabel = (key: string) =>
    key === 'AC'
      ? t('全部清除', 'All clear')
      : key === 'Backspace'
        ? t('退格', 'Backspace')
        : key === 'sign'
          ? t('切换正负号', 'Change sign')
          : key === '='
            ? t('计算结果', 'Calculate')
            : key;
  const error =
    config.mode === 'calculator'
      ? result.error === 'syntax' && !session.attempted
        ? null
        : result.error
      : fields.error;
  const status =
    copyStatus === 'copied'
      ? t('已复制', 'Copied')
      : copyStatus === 'error'
        ? t('复制失败，请手动选择结果。', 'Copy failed. Select the result manually.')
        : preferenceError
          ? t('偏好未保存，请重试。', 'Preferences were not saved. Try again.')
          : null;
  return (
    <section
      className="calculator-face"
      data-variant={variant}
      data-mode={config.mode}
      aria-label={t('计算与换算', 'Calculator and converter')}
      aria-busy={busy}
      onKeyDown={shortcut}
      tabIndex={0}
    >
      <div className="calculator-mode-row">
        <div className="calculator-segment" role="group" aria-label={t('计算模式', 'Mode')}>
          {(['calculator', 'converter'] as const).map((mode) => (
            <Button
              key={mode}
              variant={config.mode === mode ? 'secondary' : 'ghost'}
              type="button"
              disabled={blocked}
              aria-pressed={config.mode === mode}
              onClick={() => {
                if (mode !== config.mode) void preferences({ ...config, mode });
              }}
            >
              {mode === 'calculator' ? t('计算', 'Calculate') : t('换算', 'Convert')}
            </Button>
          ))}
        </div>
        {extra}
      </div>
      {config.mode === 'calculator' ? (
        <>
          <div className="calculator-readout">
            <Input
              ref={expressionInput}
              className="calculator-expression"
              type="text"
              aria-label={t('算式', 'Expression')}
              aria-describedby={`${id}-hint`}
              value={session.expression}
              placeholder={t('输入算式', 'Enter an expression')}
              maxLength={MAX_EXPRESSION_LENGTH}
              disabled={blocked}
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => {
                interact();
                setSession(
                  editCalculatorExpression(
                    event.target.value,
                    event.target.selectionStart ?? event.target.value.length,
                  ),
                );
              }}
            />
            <div className="calculator-answer-row">
              <output
                className="calculator-answer"
                aria-label={t('结果', 'Result')}
                title={result.text ?? (session.expression.trim() ? '—' : '0')}
              >
                {result.text ?? (session.expression.trim() ? '—' : '0')}
              </output>
              {copyButton(result.text ?? '', t('复制结果', 'Copy result'))}
            </div>
          </div>
          <div
            className="calculator-advanced"
            aria-label={t('括号与幂运算', 'Parentheses and powers')}
          >
            {['(', ')', '^', 'mod'].map((key) => (
              <Button
                key={key}
                type="button"
                variant="ghost"
                disabled={blocked}
                title={
                  key === 'mod'
                    ? t('取余数', 'Remainder')
                    : key === '^'
                      ? t('幂运算', 'Power')
                      : undefined
                }
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => press(key)}
              >
                {key}
              </Button>
            ))}
          </div>
          <div className="calculator-keypad" aria-label={t('计算键盘', 'Calculator keypad')}>
            {calculatorKeys.map((key) => (
              <Button
                key={key}
                type="button"
                variant={key === '=' ? 'default' : 'secondary'}
                className={
                  ['/', '*', '-', '+', '='].includes(key)
                    ? 'calculator-operator'
                    : ['AC', 'sign', '%', 'Backspace'].includes(key)
                      ? 'calculator-utility'
                      : 'calculator-digit'
                }
                data-key={key}
                disabled={blocked}
                aria-label={keyLabel(key)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => press(key)}
              >
                {key === 'sign'
                  ? '±'
                  : key === 'Backspace'
                    ? '⌫'
                    : key === '*'
                      ? '×'
                      : key === '/'
                        ? '÷'
                        : key}
              </Button>
            ))}
          </div>
        </>
      ) : (
        <div className="calculator-conversion">
          <div className="calculator-conversion-heading">
            <ChoiceMenu
              value={config.category}
              label={t('换算类别', 'Conversion category')}
              disabled={blocked}
              options={UNIT_CATEGORIES.map((category) => ({
                id: category.id,
                label: category.title[language],
              }))}
              onChange={(id) => {
                const category = id as UnitCategoryId;
                void preferences({ ...config, category, ...defaultUnitPair(category) });
              }}
            >
              {category.title[language]}
            </ChoiceMenu>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              disabled={blocked || !currentConversion.input}
              onClick={() => {
                interact();
                setConversion(createConversionSession());
              }}
            >
              {t('清空', 'Clear')}
            </Button>
          </div>
          {(['from', 'to'] as const).map((side, index) => (
            <div key={side} className="calculator-conversion-pair">
              {index === 1 && (
                <div className="calculator-swap-row">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon-sm"
                    disabled={blocked}
                    aria-label={t('交换数值与单位', 'Swap values and units')}
                    title={t('交换数值与单位', 'Swap values and units')}
                    onClick={() => {
                      void preferences(
                        { ...config, fromUnit: config.toUnit, toUnit: config.fromUnit },
                        swappedConversionSession(currentConversion, config),
                      );
                    }}
                  >
                    <ArrowDownUp size={15} />
                  </Button>
                </div>
              )}
              <div className="calculator-conversion-value">
                <label htmlFor={`${id}-${side}`}>
                  {side === 'from' ? t('从', 'From') : t('到', 'To')}
                </label>
                <div className="calculator-conversion-entry">
                  <Input
                    id={`${id}-${side}`}
                    inputMode="decimal"
                    aria-label={
                      side === 'from' ? t('原数值', 'From value') : t('换算数值', 'To value')
                    }
                    value={fields[side]}
                    placeholder="0"
                    maxLength={128}
                    disabled={blocked}
                    spellCheck={false}
                    autoComplete="off"
                    onChange={(event) => {
                      interact();
                      setConversion({ input: event.target.value, side });
                    }}
                  />
                  <ChoiceMenu
                    value={side === 'from' ? config.fromUnit : config.toUnit}
                    label={side === 'from' ? t('原单位', 'From unit') : t('目标单位', 'To unit')}
                    disabled={blocked}
                    options={category.units.map((unit) => ({
                      id: unit.id,
                      label: `${unit.symbol} · ${unit.title[language]}`,
                    }))}
                    onChange={(unit) => {
                      void preferences({
                        ...config,
                        [side === 'from' ? 'fromUnit' : 'toUnit']: unit,
                      });
                    }}
                  >
                    {
                      category.units.find(
                        (unit) => unit.id === (side === 'from' ? config.fromUnit : config.toUnit),
                      )?.symbol
                    }
                  </ChoiceMenu>
                  {copyButton(
                    fields.error ? '' : fields[side],
                    side === 'from'
                      ? t('复制原数值', 'Copy from value')
                      : t('复制换算数值', 'Copy to value'),
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
      {config.mode === 'converter' && onRecord && (
        <Button
          type="button"
          variant="outline"
          disabled={blocked || !currentConversion.input.trim() || !!fields.error}
          onClick={() =>
            saveHistory({
              kind: 'conversion',
              config: { ...config },
              input: currentConversion.input,
              side: currentConversion.side,
            })
          }
        >
          {t('记录此次换算', 'Record this conversion')}
        </Button>
      )}
      {error && (
        <p className="calculator-error" role="alert">
          {errors[error]}
        </p>
      )}
      {status && (
        <p className="calculator-feedback" role="status">
          {status}
        </p>
      )}
      {historyStatus !== 'idle' && (
        <p className="calculator-feedback" role="status">
          {historyStatus === 'saved'
            ? t('已记录历史。', 'Added to history.')
            : t(
                '无法记录历史，结果已保留。',
                'Could not record history. Your result is unchanged.',
              )}
        </p>
      )}
      <p className="calculator-note" id={`${id}-hint`}>
        {config.mode === 'calculator'
          ? t(
              '10% = 0.1 · mod 取余 · Enter 计算 · Esc 清空',
              '10% = 0.1 · mod is remainder · Enter calculates · Esc clears',
            )
          : t(
              '两端均可输入，点“记录此次换算”加入临时历史。',
              'Edit either value. Record the conversion to add it to temporary history.',
            )}
      </p>
    </section>
  );
}
