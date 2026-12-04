import { CalculatorError } from './math';

type Text = { readonly 'zh-CN': string; readonly en: string };
export interface ConversionUnit {
  readonly id: string;
  readonly symbol: string;
  readonly title: Text;
  readonly factor: number;
  readonly offset: number;
}
const unit = (
  id: string,
  symbol: string,
  zh: string,
  en: string,
  factor = 1,
  offset = 0,
): ConversionUnit => ({ id, symbol, title: { 'zh-CN': zh, en }, factor, offset });
export const UNIT_CATEGORIES = [
  {
    id: 'length',
    title: { 'zh-CN': '长度', en: 'Length' },
    units: [
      unit('m', 'm', '米', 'Meters'),
      unit('cm', 'cm', '厘米', 'Centimeters', 0.01),
      unit('mm', 'mm', '毫米', 'Millimeters', 0.001),
      unit('km', 'km', '千米', 'Kilometers', 1000),
      unit('in', 'in', '英寸', 'Inches', 0.0254),
      unit('ft', 'ft', '英尺', 'Feet', 0.3048),
      unit('yd', 'yd', '码', 'Yards', 0.9144),
      unit('mi', 'mi', '英里', 'Miles', 1609.344),
    ],
  },
  {
    id: 'mass',
    title: { 'zh-CN': '质量', en: 'Mass' },
    units: [
      unit('kg', 'kg', '千克', 'Kilograms'),
      unit('g', 'g', '克', 'Grams', 0.001),
      unit('t', 't', '吨', 'Metric tons', 1000),
      unit('oz', 'oz', '盎司', 'Ounces', 0.028349523125),
      unit('lb', 'lb', '磅', 'Pounds', 0.45359237),
    ],
  },
  {
    id: 'temperature',
    title: { 'zh-CN': '温度', en: 'Temperature' },
    units: [
      unit('c', '°C', '摄氏度', 'Celsius', 1, 273.15),
      unit('f', '°F', '华氏度', 'Fahrenheit', 5 / 9, 273.15 - (32 * 5) / 9),
      unit('k', 'K', '开尔文', 'Kelvin'),
    ],
  },
  {
    id: 'area',
    title: { 'zh-CN': '面积', en: 'Area' },
    units: [
      unit('m2', 'm²', '平方米', 'Square meters'),
      unit('cm2', 'cm²', '平方厘米', 'Square centimeters', 0.0001),
      unit('km2', 'km²', '平方千米', 'Square kilometers', 1_000_000),
      unit('ha', 'ha', '公顷', 'Hectares', 10_000),
      unit('acre', 'acre', '英亩', 'Acres', 4046.8564224),
      unit('ft2', 'ft²', '平方英尺', 'Square feet', 0.09290304),
    ],
  },
  {
    id: 'volume',
    title: { 'zh-CN': '体积', en: 'Volume' },
    units: [
      unit('l', 'L', '升', 'Liters'),
      unit('ml', 'mL', '毫升', 'Milliliters', 0.001),
      unit('m3', 'm³', '立方米', 'Cubic meters', 1000),
      unit('us-gal', 'gal US', '美制加仑', 'US gallons', 3.785411784),
      unit('us-floz', 'fl oz US', '美制液量盎司', 'US fluid ounces', 0.0295735295625),
    ],
  },
  {
    id: 'time',
    title: { 'zh-CN': '时间', en: 'Time' },
    units: [
      unit('s', 's', '秒', 'Seconds'),
      unit('min', 'min', '分钟', 'Minutes', 60),
      unit('h', 'h', '小时', 'Hours', 3600),
      unit('d', 'd', '天（24小时）', 'Days (24 hours)', 86400),
      unit('week', 'wk', '周（7天）', 'Weeks (7 days)', 604800),
      unit('ms', 'ms', '毫秒', 'Milliseconds', 0.001),
    ],
  },
] as const;
export type UnitCategoryId = (typeof UNIT_CATEGORIES)[number]['id'];

export function getUnitCategory(id: string) {
  const category = UNIT_CATEGORIES.find((category) => category.id === id);
  if (!category) throw new CalculatorError('unit');
  return category;
}
export function defaultUnitPair(categoryId: UnitCategoryId) {
  const { units } = getUnitCategory(categoryId);
  return { fromUnit: units[0]!.id, toUnit: units[1]!.id };
}
export function parseConversionInput(input: string): number {
  const text = input.trim();
  if (!text) throw new CalculatorError('empty');
  if (text.length > 128 || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text))
    throw new CalculatorError('syntax');
  const value = Number(text);
  if (!Number.isFinite(value)) throw new CalculatorError('range');
  return value;
}
export function convertUnitValue(
  value: number,
  categoryId: UnitCategoryId,
  fromId: string,
  toId: string,
): number {
  if (!Number.isFinite(value)) throw new CalculatorError('range');
  const category = getUnitCategory(categoryId);
  const from = category.units.find((unit) => unit.id === fromId),
    to = category.units.find((unit) => unit.id === toId);
  if (!from || !to) throw new CalculatorError('unit');
  let result: number;
  if (category.id === 'temperature') {
    const kelvin = value * from.factor + from.offset;
    if (kelvin < -1e-9) throw new CalculatorError('range');
    result = (Math.max(0, kelvin) - to.offset) / to.factor;
  } else result = value * (from.factor / to.factor);
  if (!Number.isFinite(result)) throw new CalculatorError('range');
  return Object.is(result, -0) ? 0 : result;
}
