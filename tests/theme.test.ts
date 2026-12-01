import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { followSystemTheme, SYSTEM_THEME_QUERY } from '../src/ui/theme';

function fixture(dark: boolean) {
  const classes = new Set<string>(['extension-page']);
  const root = {
    classList: {
      toggle(token: string, force: boolean) {
        if (force) classes.add(token);
        else classes.delete(token);
      },
    },
    dataset: {} as { theme?: string },
    style: { colorScheme: '' },
  };
  const listeners = new Set<() => void>();
  const media = {
    matches: dark,
    addEventListener: vi.fn((_type: 'change', listener: () => void) => listeners.add(listener)),
    removeEventListener: vi.fn((_type: 'change', listener: () => void) =>
      listeners.delete(listener),
    ),
  };
  return {
    root,
    media,
    classes,
    listeners,
    change(matches: boolean) {
      media.matches = matches;
      listeners.forEach((listener) => listener());
    },
  };
}

describe('system theme lifecycle', () => {
  it.each([false, true])(
    'applies the initial system preference before rendering: dark=%s',
    (dark) => {
      const f = fixture(dark);
      const stop = followSystemTheme(f.root, f.media);
      expect(SYSTEM_THEME_QUERY).toBe('(prefers-color-scheme: dark)');
      expect(f.classes.has('dark')).toBe(dark);
      expect(f.classes.has('extension-page')).toBe(true);
      expect(f.root.dataset.theme).toBe(dark ? 'dark' : 'light');
      expect(f.root.style.colorScheme).toBe(dark ? 'dark' : 'light');
      stop();
    },
  );

  it('updates both directions live and releases its media listener on disposal', () => {
    const f = fixture(false);
    const stop = followSystemTheme(f.root, f.media);
    f.change(true);
    expect(f.classes.has('dark')).toBe(true);
    expect(f.root.dataset.theme).toBe('dark');
    expect(f.root.style.colorScheme).toBe('dark');
    f.change(false);
    expect(f.classes.has('dark')).toBe(false);
    expect(f.root.dataset.theme).toBe('light');
    expect(f.root.style.colorScheme).toBe('light');
    stop();
    expect(f.listeners.size).toBe(0);
    f.change(true);
    expect(f.root.dataset.theme).toBe('light');
  });
});

const stylesheet = readFileSync(new URL('../src/styles/globals.css', import.meta.url), 'utf8');
const rootRules = [...stylesheet.matchAll(/:root\s*\{([^}]+)\}/g)].map((match) =>
  Object.fromEntries(
    [...match[1]!.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((entry) => [entry[1], entry[2]!.trim()]),
  ),
);
const light = rootRules[0]!;
const dark = { ...light, ...rootRules[1] };
function resolveColor(palette: Record<string, string>, token: string): string {
  const value = palette[token]!;
  const alias = /^var\((--[\w-]+)\)$/.exec(value);
  return alias ? resolveColor(palette, alias[1]!) : value;
}
function luminance(hex: string) {
  const rgb = hex
    .slice(1)
    .match(/.{2}/g)!
    .slice(0, 3)
    .map((channel) => {
      const value = parseInt(channel, 16) / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
  return rgb[0]! * 0.2126 + rgb[1]! * 0.7152 + rgb[2]! * 0.0722;
}
function contrast(a: string, b: string) {
  const values = [luminance(a), luminance(b)].sort((left, right) => right - left);
  return (values[0]! + 0.05) / (values[1]! + 0.05);
}

describe('theme text contrast', () => {
  it.each([
    ['page', '--foreground', '--background'],
    ['card', '--card-foreground', '--card'],
    ['menu and dialog', '--popover-foreground', '--popover'],
    ['secondary', '--secondary-foreground', '--secondary'],
    ['highlight', '--accent-foreground', '--accent'],
    ['muted text on a card', '--muted-foreground', '--card'],
    ['muted text on a page', '--muted-foreground', '--background'],
    ['error text', '--destructive', '--card'],
    ['error message', '--destructive', '--destructive-surface'],
    ['success message', '--success', '--success-surface'],
  ])('keeps %s readable in both palettes', (_label, foreground, background) => {
    for (const palette of [light, dark])
      expect(
        contrast(resolveColor(palette, foreground), resolveColor(palette, background)),
      ).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps dark primary buttons and both favorite action buttons readable', () => {
    expect(
      contrast(resolveColor(dark, '--primary-foreground'), resolveColor(dark, '--primary')),
    ).toBeGreaterThanOrEqual(4.5);
    for (const palette of [light, dark])
      expect(
        contrast(
          resolveColor(palette, '--favorite-accent-foreground'),
          resolveColor(palette, '--favorite-accent'),
        ),
      ).toBeGreaterThanOrEqual(4.5);
  });
});
