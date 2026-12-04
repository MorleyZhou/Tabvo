import { describe, expect, it } from 'vitest';
import { textToolsProjection } from '../src/widgets/text-tools/projection';
import { textToolsConfig, TEXT_TOOL_IDS } from '../src/widgets/text-tools/config';
import { textToolsDefinition } from '../src/widgets/text-tools';

describe('text tools sidebar navigation metadata', () => {
  it('projects exactly the available tool identifiers, never working input or saved documents', async () => {
    const scope = textToolsProjection.createScope({
      instanceId: 'tools',
      componentType: 'text-tools',
      configVersion: 1,
      revision: 0,
      sizeId: 'compact',
      config: textToolsConfig.createDefault(),
    });
    const result = await textToolsProjection.read(scope, new AbortController().signal);
    expect(result.items.map((item) => item.id)).toEqual(TEXT_TOOL_IDS);
    expect(result.items.every((item) => Object.keys(item).join() === 'id')).toBe(true);
    expect(scope).toEqual({ defaultTool: 'json' });
    expect(
      textToolsDefinition.sizes.find((size) => size.id === textToolsDefinition.defaultSizeId),
    ).toEqual({ id: 'compact', columns: 1, rows: 1 });
  });
  it('rejects an aborted read and a source of another component or unsupported configuration version', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      textToolsProjection.read({ defaultTool: 'json' }, controller.signal),
    ).rejects.toThrow();
    const source = {
      instanceId: 'tools',
      componentType: 'text-tools',
      configVersion: 1,
      revision: 0,
      sizeId: 'compact',
      config: textToolsConfig.createDefault(),
    };
    expect(() => textToolsProjection.createScope({ ...source, componentType: 'notes' })).toThrow();
    expect(() => textToolsProjection.createScope({ ...source, configVersion: 2 })).toThrow();
    expect(() => textToolsProjection.createScope({ ...source, sizeId: 'app' })).toThrow();
    expect(() =>
      textToolsProjection.parseScope({ defaultTool: 'json', input: 'secret' }),
    ).toThrow();
  });
});
