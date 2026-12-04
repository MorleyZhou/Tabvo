import { describe, expect, it, vi, beforeEach } from 'vitest';
import type { WidgetViewProps } from '../src/widget-system/contract';
import type { TextToolsConfig } from '../src/widgets/text-tools/config';
const calls = vi.hoisted(() => ({ open: vi.fn(async (_id: string, _tool: string) => {}) }));
vi.mock('../src/widgets/text-tools/navigation', () => ({ openTextToolFromWidget: calls.open }));
import { View } from '../src/widgets/text-tools/implementation';
const props = (): WidgetViewProps<TextToolsConfig> => ({
  instance: {
    instanceId: 'diff-tools',
    componentType: 'text-tools',
    sizeId: 'compact',
    configVersion: 1,
    revision: 0,
    config: { defaultTool: 'diff' },
  },
  size: { id: 'compact', columns: 1, rows: 1 },
  ctx: {
    language: 'en',
    editing: false,
    visibility: 'active',
    signal: new AbortController().signal,
    updateConfig: async () => {},
    requestSize: async () => {},
    openSidebar: async () => {},
    reportError: vi.fn(),
  },
});
beforeEach(() => vi.clearAllMocks());
describe('text-tools View activation', () => {
  it('activates this widget instance and its own default tool, leaving input out of navigation', async () => {
    const widget = View(props());
    widget.props.onClick();
    expect(calls.open).toHaveBeenCalledExactlyOnceWith('diff-tools', 'diff');
    await Promise.resolve();
  });
  it.each(['editing', 'suspended', 'disposed'] as const)(
    'ignores activation while %s',
    (condition) => {
      const input = props();
      const controller = new AbortController();
      controller.abort();
      const widget = View({
        ...input,
        ctx: {
          ...input.ctx,
          editing: condition === 'editing',
          visibility: condition === 'suspended' ? 'suspended' : 'active',
          signal: condition === 'disposed' ? controller.signal : input.ctx.signal,
        },
      });
      expect(widget.props.disabled).toBe(true);
      widget.props.onClick();
      expect(calls.open).not.toHaveBeenCalled();
    },
  );
  it('reports a rejected native sidebar opening rather than leaving an unhandled promise', async () => {
    const input = props(),
      failure = new Error('Sidebar refused');
    calls.open.mockRejectedValueOnce(failure);
    View(input).props.onClick();
    await Promise.resolve();
    expect(input.ctx.reportError).toHaveBeenCalledWith(failure);
  });
});
