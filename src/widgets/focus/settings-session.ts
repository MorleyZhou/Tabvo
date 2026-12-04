import type { WidgetViewProps } from '../../widget-system/contract';
import { parseFocusConfig, type FocusConfig } from './config';

export interface FocusSettingsSession {
  readonly generation: number;
  readonly instanceId: string;
  readonly revision: number;
  readonly value: FocusConfig;
  readonly write: (value: FocusConfig) => Promise<void>;
}

/** A draft keeps its original CAS writer; completed writes only acknowledge their own UI session. */
export class FocusSettingsSessions {
  private generation = 0;
  private scope = '';
  private pending = new Set<FocusSettingsSession>();

  sync(instanceId: string, sizeId: string) {
    const scope = JSON.stringify([instanceId, sizeId]);
    if (scope !== this.scope) {
      this.scope = scope;
      this.invalidate();
    }
  }

  invalidate() {
    this.generation++;
  }

  begin(props: WidgetViewProps<FocusConfig>): FocusSettingsSession {
    this.invalidate();
    return {
      generation: this.generation,
      instanceId: props.instance.instanceId,
      revision: props.instance.revision,
      value: parseFocusConfig(props.instance.config),
      write: props.ctx.updateConfig,
    };
  }

  private current(session: FocusSettingsSession, props: WidgetViewProps<FocusConfig>) {
    return (
      session.generation === this.generation &&
      session.instanceId === props.instance.instanceId &&
      props.size.id === 'compact' &&
      !props.ctx.editing &&
      props.ctx.visibility === 'active' &&
      !props.ctx.signal.aborted
    );
  }

  async save(
    session: FocusSettingsSession,
    value: FocusConfig,
    latest: () => WidgetViewProps<FocusConfig>,
  ): Promise<boolean> {
    const props = latest();
    if (!this.current(session, props))
      throw new Error(
        props.ctx.language === 'en'
          ? 'This settings session is no longer available.'
          : '此设置会话已失效，请重新打开。',
      );
    if (props.instance.revision !== session.revision)
      throw Object.assign(
        new Error(
          props.ctx.language === 'en'
            ? 'This widget changed elsewhere. Reopen settings before saving.'
            : '此组件已在其他页面更新，请重新打开设置后保存。',
        ),
        { code: 'WIDGET_REVISION' },
      );
    if (this.pending.has(session))
      throw new Error(props.ctx.language === 'en' ? 'Already saving.' : '正在保存，请稍候。');
    this.pending.add(session);
    try {
      await session.write(value);
    } finally {
      this.pending.delete(session);
    }
    return this.current(session, latest());
  }
}
