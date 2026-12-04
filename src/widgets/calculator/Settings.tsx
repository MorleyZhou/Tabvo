import { useEffect, useId, useRef, useState } from 'react';
import { useForm } from '@tanstack/react-form';
import { Button } from '../../components/ui/button';
import { Label } from '../../components/ui/label';
import { NativeSelect, NativeSelectOption } from '../../components/ui/native-select';
import type { WidgetSettingsProps } from '../../widget-system/contract';
import { useT } from '../../ui/store';
import { parseCalculatorConfig, type CalculatorConfig } from './config';
import { defaultUnitPair, getUnitCategory, UNIT_CATEGORIES, type UnitCategoryId } from './units';

function useAlive() {
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  return alive;
}

export function Settings({ value, onSave, onCancel }: WidgetSettingsProps<CalculatorConfig>) {
  const t = useT(),
    id = useId(),
    alive = useAlive();
  const [initial] = useState(() => ({ ...value }));
  const [error, setError] = useState('');
  const form = useForm({
    defaultValues: initial,
    validators: {
      onChange: ({ value }) => {
        try {
          parseCalculatorConfig(value);
        } catch {
          return t('请选择有效的模式和单位组合。', 'Choose a valid mode and unit pair.');
        }
        return undefined;
      },
    },
    onSubmit: async ({ value }) => {
      setError('');
      try {
        await onSave(parseCalculatorConfig(value));
      } catch (reason) {
        if (alive.current)
          setError(
            reason instanceof Error
              ? reason.message
              : t('保存失败，请重试。', 'Could not save. Please try again.'),
          );
      }
    },
  });
  return (
    <form
      className="tabvo-calculator-settings"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!form.state.isSubmitting) void form.handleSubmit();
      }}
    >
      <form.Subscribe
        selector={(state) => ({
          busy: state.isSubmitting,
          canSubmit: state.canSubmit,
          dirty: state.isDirty,
          category: state.values.category,
          errors: state.errors,
        })}
      >
        {({ busy, canSubmit, dirty, category, errors }) => (
          <>
            <form.Field name="mode">
              {(field) => (
                <div className="field">
                  <Label htmlFor={`${id}-mode`}>{t('默认模式', 'Default mode')}</Label>
                  <NativeSelect
                    className="w-full"
                    id={`${id}-mode`}
                    value={field.state.value}
                    onChange={(event) =>
                      field.handleChange(event.target.value as CalculatorConfig['mode'])
                    }
                    onBlur={field.handleBlur}
                    disabled={busy}
                  >
                    <NativeSelectOption value="calculator">
                      {t('计算器', 'Calculator')}
                    </NativeSelectOption>
                    <NativeSelectOption value="converter">
                      {t('单位换算', 'Converter')}
                    </NativeSelectOption>
                  </NativeSelect>
                </div>
              )}
            </form.Field>
            <form.Field name="category">
              {(field) => (
                <div className="field">
                  <Label htmlFor={`${id}-category`}>{t('单位类别', 'Unit category')}</Label>
                  <NativeSelect
                    className="w-full"
                    id={`${id}-category`}
                    value={field.state.value}
                    disabled={busy}
                    onBlur={field.handleBlur}
                    onChange={(event) => {
                      const next = event.target.value as UnitCategoryId;
                      field.handleChange(next);
                      const pair = defaultUnitPair(next);
                      form.setFieldValue('fromUnit', pair.fromUnit);
                      form.setFieldValue('toUnit', pair.toUnit);
                    }}
                  >
                    {UNIT_CATEGORIES.map((category) => (
                      <NativeSelectOption value={category.id} key={category.id}>
                        {t(category.title['zh-CN'], category.title.en)}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </div>
              )}
            </form.Field>
            {(['fromUnit', 'toUnit'] as const).map((name) => (
              <form.Field key={name} name={name}>
                {(field) => (
                  <div className="field">
                    <Label htmlFor={`${id}-${name}`}>
                      {name === 'fromUnit' ? t('原单位', 'From unit') : t('目标单位', 'To unit')}
                    </Label>
                    <NativeSelect
                      className="w-full"
                      id={`${id}-${name}`}
                      value={field.state.value}
                      onChange={(event) => field.handleChange(event.target.value)}
                      onBlur={field.handleBlur}
                      disabled={busy}
                    >
                      {getUnitCategory(category).units.map((unit) => (
                        <NativeSelectOption value={unit.id} key={unit.id}>
                          {unit.symbol} · {t(unit.title['zh-CN'], unit.title.en)}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                  </div>
                )}
              </form.Field>
            ))}
            <p className="tabvo-calculator-settings-hint">
              {t(
                '长期仅保存模式和单位偏好。成功运算与手动记录的换算临时保存在浏览器会话历史，可在侧栏清空；不进入长期加密库。百分号表示除以 100，mod 表示取余。',
                'Only mode and unit preferences are saved long term. Successful calculations and recorded conversions are kept in browser-session history, clearable in the sidebar, outside the durable encrypted database. % divides by 100; mod is remainder.',
              )}
            </p>
            {(error || errors.length > 0) && (
              <p className="tabvo-calculator-error" role="alert">
                {error || errors.filter((value) => typeof value === 'string').join(' ')}
              </p>
            )}
            <div className="tabvo-calculator-settings-actions">
              <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>
                {t('取消', 'Cancel')}
              </Button>
              <Button type="submit" disabled={busy || !canSubmit || !dirty}>
                {busy ? t('保存中…', 'Saving…') : t('保存', 'Save')}
              </Button>
            </div>
          </>
        )}
      </form.Subscribe>
    </form>
  );
}
