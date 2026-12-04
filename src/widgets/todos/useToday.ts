import { useEffect, useState } from 'react';
import { localToday } from './dates';
export function useTodoToday(active = true, signal?: AbortSignal): string {
  const [today, setToday] = useState(localToday);
  useEffect(() => {
    if (!active || signal?.aborted) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const clear = () => clearTimeout(timer);
    const tick = () => {
      clear();
      if (stopped || document.hidden || signal?.aborted) return;
      setToday(localToday());
      timer = setTimeout(tick, 60_000 - (Date.now() % 60_000));
    };
    const stop = () => {
      stopped = true;
      clear();
    };
    document.addEventListener('visibilitychange', tick);
    signal?.addEventListener('abort', stop, { once: true });
    tick();
    return () => {
      stop();
      document.removeEventListener('visibilitychange', tick);
      signal?.removeEventListener('abort', stop);
    };
  }, [active, signal]);
  return today;
}
