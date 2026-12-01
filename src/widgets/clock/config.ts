export interface ClockConfig {
  timeZone: string;
  hourCycle: 'h12' | 'h23';
  label: string;
}

export function createClockConfig(): ClockConfig {
  return { timeZone: 'local', hourCycle: 'h23', label: '' };
}

/** Validate IANA identifiers with the runtime's time-zone database, never a fixed offset table. */
export function parseClockConfig(value: unknown): ClockConfig {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid clock configuration.');
  const input = value as Record<string, unknown>;
  if (
    Object.keys(input).length !== 3 ||
    !Object.keys(input).every((key) => ['timeZone', 'hourCycle', 'label'].includes(key)) ||
    typeof input.timeZone !== 'string' ||
    !['h12', 'h23'].includes(input.hourCycle as string) ||
    typeof input.label !== 'string' ||
    input.label.length > 80
  )
    throw new Error('Invalid clock configuration.');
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
  return {
    timeZone,
    hourCycle: input.hourCycle as ClockConfig['hourCycle'],
    label: input.label.trim(),
  };
}

export const clockConfig = {
  version: 1,
  createDefault: createClockConfig,
  parse: parseClockConfig,
} as const;
