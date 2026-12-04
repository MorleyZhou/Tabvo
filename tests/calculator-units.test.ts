import { describe, expect, it } from 'vitest';
import { ComponentRegistry } from '../src/widget-system/registry';
import calculatorModule, { calculatorDefinition } from '../src/widgets/calculator';
import { createCalculatorConfig, parseCalculatorConfig } from '../src/widgets/calculator/config';
import {
  convertUnitValue,
  defaultUnitPair,
  parseConversionInput,
  UNIT_CATEGORIES,
} from '../src/widgets/calculator/units';

describe('fixed unit conversion', () => {
  it('uses known metric, imperial, affine and fixed-time reference conversions', () => {
    expect(convertUnitValue(1, 'length', 'mi', 'm')).toBeCloseTo(1609.344, 8);
    expect(convertUnitValue(1, 'mass', 'lb', 'g')).toBeCloseTo(453.59237, 8);
    expect(convertUnitValue(0, 'temperature', 'c', 'f')).toBeCloseTo(32, 8);
    expect(convertUnitValue(212, 'temperature', 'f', 'c')).toBeCloseTo(100, 8);
    expect(convertUnitValue(1, 'area', 'ha', 'm2')).toBe(10_000);
    expect(convertUnitValue(1, 'volume', 'us-gal', 'l')).toBeCloseTo(3.785411784, 10);
    expect(convertUnitValue(1, 'time', 'd', 'h')).toBe(24);
    expect(convertUnitValue(1, 'time', 'week', 's')).toBe(604800);
  });

  it.each(UNIT_CATEGORIES)('round-trips every supported pair in $id', (category) => {
    for (const from of category.units)
      for (const to of category.units) {
        const converted = convertUnitValue(12.345, category.id, from.id, to.id);
        expect(convertUnitValue(converted, category.id, to.id, from.id)).toBeCloseTo(12.345, 8);
      }
  });

  it('keeps absolute zero valid and rejects temperatures below it and incompatible dimensions', () => {
    expect(convertUnitValue(-273.15, 'temperature', 'c', 'k')).toBe(0);
    expect(convertUnitValue(0, 'temperature', 'k', 'f')).toBeCloseTo(-459.67, 8);
    expect(() => convertUnitValue(-274, 'temperature', 'c', 'k')).toThrow();
    expect(() => convertUnitValue(-500, 'temperature', 'f', 'c')).toThrow();
    expect(() => convertUnitValue(1, 'length', 'kg', 'm')).toThrow();
    expect(() => convertUnitValue(1e308, 'length', 'km', 'mm')).toThrow();
    expect(convertUnitValue(1e308, 'length', 'km', 'km')).toBe(1e308);
  });

  it('accepts whole valid numbers without interpreting expressions or partial input', () => {
    expect(parseConversionInput(' -1.25e2 ')).toBe(-125);
    expect(parseConversionInput('.5')).toBe(0.5);
    for (const input of ['', '1,000', '3+4', '0x10', 'NaN', 'Infinity', '--2', '1e309'])
      expect(() => parseConversionInput(input)).toThrow();
  });
});

describe('calculator preferences', () => {
  it('saves only preferences and rejects cross-category units or transient input/history fields', () => {
    const first = createCalculatorConfig();
    first.mode = 'converter';
    expect(createCalculatorConfig().mode).toBe('calculator');
    for (const category of UNIT_CATEGORIES)
      expect(
        parseCalculatorConfig({
          mode: 'converter',
          category: category.id,
          ...defaultUnitPair(category.id),
        }),
      ).toMatchObject({ category: category.id });
    for (const patch of [
      { fromUnit: 'kg' },
      { category: 'exchange-rate' },
      { expression: '1+2' },
      { history: [] },
      { mode: 'script' },
    ])
      expect(() => parseCalculatorConfig({ ...createCalculatorConfig(), ...patch })).toThrow();
    const registry = new ComponentRegistry();
    registry.register(calculatorModule);
    expect(registry.getDefaultWorkbench().instances).toEqual([]);
    expect(calculatorDefinition.multiplicity.mode).toBe('multiple');
    expect(calculatorDefinition.sidebar).toEqual({ mode: 'view', viewId: 'calculator' });
    expect(calculatorDefinition.defaultSizeId).toBe('compact');
    expect(calculatorDefinition.sizes).toEqual([
      { id: 'compact', columns: 1, rows: 1 },
      { id: 'expanded', columns: 4, rows: 5 },
    ]);
  });
});
