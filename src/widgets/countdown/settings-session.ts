import type { WidgetViewProps } from '../../widget-system/contract';
import { parseCountdownConfig, type CountdownConfig } from './config';

export interface CountdownSettingsSession {
  readonly generation: number;
  readonly instanceId: string;
  readonly revision: number;
  readonly value: CountdownConfig;
  readonly write: (value: CountdownConfig) => Promise<void>;
}

/** A draft keeps its original CAS writer; completed writes only acknowledge their own UI session. */
export class CountdownSettingsSessions {
  private generation = 0;
  private scope = '';
  private pending = new Set<CountdownSettingsSession>();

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

  begin(props: WidgetViewProps<CountdownConfig>): CountdownSettingsSession {
    this.invalidate();
    return {
      generation: this.generation,
      instanceId: props.instance.instanceId,
      revision: props.instance.revision,
      value: parseCountdownConfig(props.instance.config),
      write: props.ctx.updateConfig,
    };
  }

  private current(session: CountdownSettingsSession, props: WidgetViewProps<CountdownConfig>) {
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
    session: CountdownSettingsSession,
    value: CountdownConfig,
    latest: () => WidgetViewProps<CountdownConfig>,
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
