export const SYSTEM_THEME_QUERY = '(prefers-color-scheme: dark)';

interface ThemeRoot {
  readonly classList: { toggle(token: string, force: boolean): unknown };
  readonly dataset: { theme?: string };
  readonly style: { colorScheme: string };
}
interface ThemeMedia {
  readonly matches: boolean;
  addEventListener(type: 'change', listener: () => void): void;
  removeEventListener(type: 'change', listener: () => void): void;
}

/** Keep native controls and shadcn's dark variant on the same live system preference. */
export function followSystemTheme(root: ThemeRoot, media: ThemeMedia): () => void {
  function apply() {
    const theme = media.matches ? 'dark' : 'light';
    root.classList.toggle('dark', media.matches);
    root.dataset.theme = theme;
    root.style.colorScheme = theme;
  }
  apply();
  media.addEventListener('change', apply);
  return () => media.removeEventListener('change', apply);
}
