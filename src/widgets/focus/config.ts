import type { WidgetConfigContract } from '../../widget-system/contract';

export interface FocusConfig {
  durationMinutes: number;
  label: string;
  status: 'idle' | 'running' | 'paused';
  endsAt: number | null;
  remainingMs: number;
}

export function parseFocusDuration(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 180)
    throw new Error('Focus duration must be an integer from 1 to 180 minutes.');
  return value;
}

/** Saving settings always starts a fresh, stopped timer for this instance. */
export function resetFocusConfig(durationMinutes = 25, label = ''): FocusConfig {
  return parseFocusConfig({
    durationMinutes,
    label,
    status: 'idle',
    endsAt: null,
    remainingMs: durationMinutes * 60_000,
  });
}

export function createFocusConfig(): FocusConfig {
  return resetFocusConfig();
}

export function parseFocusConfig(value: unknown): FocusConfig {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid focus timer configuration.');
  const input = value as Record<string, unknown>;
  const durationMinutes = parseFocusDuration(input.durationMinutes);
  if (
    Object.keys(input).length !== 5 ||
    !Object.keys(input).every((key) =>
      ['durationMinutes', 'label', 'status', 'endsAt', 'remainingMs'].includes(key),
    ) ||
    typeof input.label !== 'string' ||
    input.label.length > 80 ||
    !['idle', 'running', 'paused'].includes(input.status as string) ||
    typeof input.remainingMs !== 'number' ||
    !Number.isSafeInteger(input.remainingMs) ||
    input.remainingMs < 1 ||
    input.remainingMs > durationMinutes * 60_000 ||
    (input.status === 'running'
      ? typeof input.endsAt !== 'number' || !Number.isSafeInteger(input.endsAt) || input.endsAt < 1
      : input.endsAt !== null) ||
    (input.status === 'idle' && input.remainingMs !== durationMinutes * 60_000)
  )
    throw new Error('Invalid focus timer configuration.');
  return {
    durationMinutes,
    label: input.label.trim(),
    status: input.status as FocusConfig['status'],
    endsAt: input.endsAt as number | null,
    remainingMs: input.remainingMs,
  };
}

export const focusConfig = {
  version: 1,
  createDefault: createFocusConfig,
  parse: parseFocusConfig,
} satisfies WidgetConfigContract<FocusConfig>;
