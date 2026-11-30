import { useSyncExternalStore } from 'react';
import { repository, type Snapshot } from '../data/repository';

type State = { snapshot: Snapshot | null; error: string | null };
let state: State = { snapshot: null, error: null };
const listeners = new Set<() => void>();
let started = false;
let readSequence = 0;
function emit() {
  for (const listener of listeners) listener();
}
async function reload() {
  const sequence = ++readSequence;
  try {
    const snapshot = await repository.readSnapshot();
    if (sequence === readSequence) {
      state = { snapshot, error: null };
      emit();
    }
  } catch (error) {
    if (sequence === readSequence) {
      state = { ...state, error: message(error) };
      emit();
    }
  }
}
function start() {
  if (started) return;
  started = true;
  repository.subscribe(() => {
    void reload();
  });
  void repository
    .initialize()
    .then(() => reload())
    .catch((error) => {
      state = { snapshot: null, error: message(error) };
      emit();
    });
}
export function useTabvo() {
  start();
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );
}
export function useT() {
  const { snapshot } = useTabvo();
  const english = snapshot?.settings.language === 'en';
  return (zh: string, en: string) => (english ? en : zh);
}
/** Components may localize their fixed string metadata without host branches. */
export function translate(zh: string, en: string) {
  return state.snapshot?.settings.language === 'en' ? en : zh;
}
export function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
export function notice(value: unknown, kind: 'error' | 'success' = 'error') {
  window.dispatchEvent(new CustomEvent('tabvo:notice', { detail: { text: message(value), kind } }));
}
export function act(task: Promise<unknown>, success?: string) {
  void task
    .then(() => {
      if (success) notice(success, 'success');
    })
    .catch(notice);
}
export { repository };
