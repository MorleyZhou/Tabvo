import { useId, useState } from 'react';
import { useForm } from '@tanstack/react-form';
import { FileCode2 } from 'lucide-react';
import { WidgetIcon } from '../../components/WidgetIcon';
import { Button } from '../../components/ui/button';
import { Label } from '../../components/ui/label';
import { NativeSelect, NativeSelectOption } from '../../components/ui/native-select';
import type {
  WidgetPreviewProps,
  WidgetSettingsProps,
  WidgetViewProps,
} from '../../widget-system/contract';
import { useT } from '../../ui/store';
import {
  TEXT_TOOL_IDS,
  parseTextToolsConfig,
  toolTitles,
  type TextToolsConfig,
  type TextToolId,
} from './config';
import { openTextToolFromWidget } from './navigation';
import './styles.css';

function activate({ instance, ctx }: WidgetViewProps<TextToolsConfig>) {
  if (ctx.editing || ctx.visibility !== 'active' || ctx.signal.aborted) return;
  try {
    void openTextToolFromWidget(instance.instanceId, instance.config.defaultTool).catch(
      ctx.reportError,
    );
  } catch (error) {
    ctx.reportError(error);
  }
}

export function View(props: WidgetViewProps<TextToolsConfig>) {
  const { ctx } = props;
  return (
    <WidgetIcon
      icon={FileCode2}
      title={ctx.language === 'en' ? 'Text tools' : '文本工具'}
      disabled={ctx.editing || ctx.visibility !== 'active' || ctx.signal.aborted}
      onClick={() => activate(props)}
    />
  );
}

export function Preview({ size, language }: WidgetPreviewProps<TextToolsConfig>) {
  const chinese = language === 'zh-CN';
  return (
    <div className="text-tools-preview" data-size={size.id} aria-hidden="true">
      <FileCode2 size={27} strokeWidth={1.8} />
      <strong>{chinese ? '文本工具' : 'Text tools'}</strong>
    </div>
  );
}

export function Settings({ value, onSave, onCancel }: WidgetSettingsProps<TextToolsConfig>) {
  const t = useT();
  const id = useId();
  const [error, setError] = useState('');
  const [initial] = useState(() => ({ ...value }));
  const form = useForm({
    defaultValues: initial,
    onSubmit: async ({ value }) => {
      setError('');
      try {
        await onSave(parseTextToolsConfig(value));
      } catch (failure) {
        setError(
          failure instanceof Error
            ? failure.message
            : t('保存失败，请重试。', 'Could not save. Please try again.'),
        );
      }
    },
  });
  return (
    <form
      className="text-tools-settings"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!form.state.isSubmitting) void form.handleSubmit();
      }}
    >
      <form.Subscribe selector={(state) => state.isSubmitting}>
        {(saving) => (
          <>
            <form.Field
              name="defaultTool"
              validators={{
                onChange: ({ value }) =>
                  TEXT_TOOL_IDS.includes(value) ? undefined : t('请选择工具。', 'Choose a tool.'),
              }}
            >
              {(field) => (
                <div className="text-tools-field">
                  <Label htmlFor={`${id}-tool`}>{t('默认工具', 'Default tool')}</Label>
                  <NativeSelect
                    className="w-full"
                    id={`${id}-tool`}
                    value={field.state.value}
                    disabled={saving}
                    onBlur={field.handleBlur}
                    onChange={(event) => field.handleChange(event.target.value as TextToolId)}
                    aria-invalid={field.state.meta.errors.length > 0}
                  >
                    {TEXT_TOOL_IDS.map((tool) => (
                      <NativeSelectOption key={tool} value={tool}>
                        {t(toolTitles[tool]['zh-CN'], toolTitles[tool].en)}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                  {!!field.state.meta.errors.length && (
                    <p className="text-tools-error" role="alert">
                      {field.state.meta.errors.join(' ')}
                    </p>
                  )}
                </div>
              )}
            </form.Field>
            <p className="text-tools-hint">
              {t(
                '仅保存默认工具偏好，输入与结果不会保存。',
                'Saves only the default tool preference, never input or output.',
              )}
            </p>
            {error && (
              <p className="text-tools-error" role="alert">
                {error}
              </p>
            )}
            <div className="text-tools-settings-actions">
              <Button type="button" variant="outline" disabled={saving} onClick={onCancel}>
                {t('取消', 'Cancel')}
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? t('保存中…', 'Saving…') : t('保存', 'Save')}
              </Button>
            </div>
          </>
        )}
      </form.Subscribe>
    </form>
  );
}
