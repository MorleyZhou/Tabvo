import { getTomorrowDate, parseCalendarDate } from './calendar';

export interface CountdownConfig {
  title: string;
  targetDate: string;
  timeZone: string;
}

export function createCountdownConfig(): CountdownConfig {
  return { title: '', targetDate: getTomorrowDate(), timeZone: 'local' };
}

export function parseCountdownConfig(value: unknown): CountdownConfig {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid countdown configuration.');
  const input = value as Record<string, unknown>;
  if (
    Object.keys(input).length !== 3 ||
    !Object.keys(input).every((key) => ['title', 'targetDate', 'timeZone'].includes(key)) ||
    typeof input.title !== 'string' ||
    input.title.length > 80 ||
    /[\u0000-\u001f\u007f]/.test(input.title) ||
    typeof input.targetDate !== 'string' ||
    typeof input.timeZone !== 'string'
  )
    throw new Error('Invalid countdown configuration.');
  parseCalendarDate(input.targetDate);
  let timeZone = input.timeZone.trim();
  if (timeZone !== 'local') {
    if (timeZone.length > 100 || !/^[A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+)*$/.test(timeZone))
      throw new Error('Invalid IANA time zone.');
    try {
      timeZone = new Intl.DateTimeFormat('en-US', { timeZone }).resolvedOptions().timeZone;
    } catch {
      throw new Error('Invalid IANA time zone.');
    }
  }
  return { title: input.title.trim(), targetDate: input.targetDate, timeZone };
}

export const countdownConfig = {
  version: 1,
  createDefault: createCountdownConfig,
  parse: parseCountdownConfig,
} as const;
