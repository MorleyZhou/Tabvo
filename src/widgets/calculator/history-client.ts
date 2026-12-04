import { browser } from 'wxt/browser';
import { createCalculatorHistoryStore, CALCULATOR_HISTORY_PREFIX } from './history';

const area = () => {
  if (!browser.storage.session) throw new Error('Session history is unavailable in this browser.');
  return browser.storage.session;
};
export const calculatorHistory = createCalculatorHistoryStore({
  get: (keys) => area().get(keys),
  set: (items) => area().set(items),
  remove: (keys) => area().remove(keys),
});
export function subscribeCalculatorHistory(listener: () => void): () => void {
  const changed = (changes: Record<string, unknown>, areaName: string) => {
    if (
      areaName === 'session' &&
      Object.keys(changes).some((key) => key.startsWith(CALCULATOR_HISTORY_PREFIX))
    )
      listener();
  };
  browser.storage.onChanged.addListener(changed);
  return () => browser.storage.onChanged.removeListener(changed);
}
