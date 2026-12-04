import type { WidgetConfigContract } from '../../widget-system/contract';
import { getUnitCategory, type UnitCategoryId } from './units';

export interface CalculatorConfig {
  mode: 'calculator' | 'converter';
  category: UnitCategoryId;
  fromUnit: string;
  toUnit: string;
}
export function createCalculatorConfig(): CalculatorConfig {
  return { mode: 'calculator', category: 'length', fromUnit: 'm', toUnit: 'cm' };
}
export function parseCalculatorConfig(value: unknown): CalculatorConfig {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid calculator preferences.');
  const input = value as Record<string, unknown>;
  if (
    Object.keys(input).length !== 4 ||
    Object.keys(input).some((key) => !['mode', 'category', 'fromUnit', 'toUnit'].includes(key)) ||
    !['calculator', 'converter'].includes(input.mode as string) ||
    typeof input.category !== 'string' ||
    typeof input.fromUnit !== 'string' ||
    typeof input.toUnit !== 'string'
  )
    throw new Error('Invalid calculator preferences.');
  const category = getUnitCategory(input.category);
  if (
    !category.units.some((unit) => unit.id === input.fromUnit) ||
    !category.units.some((unit) => unit.id === input.toUnit)
  )
    throw new Error('Choose units from the same category.');
  return {
    mode: input.mode as CalculatorConfig['mode'],
    category: category.id,
    fromUnit: input.fromUnit,
    toUnit: input.toUnit,
  };
}
export const calculatorConfig = {
  version: 1,
  createDefault: createCalculatorConfig,
  parse: parseCalculatorConfig,
} satisfies WidgetConfigContract<CalculatorConfig>;
