import { useEffect, useState } from 'react';
import { startCalendarTicker } from './ticker';
export function useCalendarNow(active = true, signal?: AbortSignal): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!active) return;
    return startCalendarTicker(() => setNow(new Date()), { signal });
  }, [active, signal]);
  return now;
}
