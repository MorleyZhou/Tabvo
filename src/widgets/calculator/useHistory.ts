import { useEffect, useState } from 'react';
import { calculatorHistory, subscribeCalculatorHistory } from './history-client';
import {
  historyScopeKey,
  type CalculatorHistoryEntry,
  type CalculatorHistoryScope,
} from './history';

export function useCalculatorHistory(scope: CalculatorHistoryScope | null) {
  const key = scope ? historyScopeKey(scope) : '';
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{
    key: string;
    entries: CalculatorHistoryEntry[];
    error: boolean;
  } | null>(null);
  useEffect(() => {
    if (!scope) return;
    let alive = true,
      sequence = 0;
    const refresh = () => {
      const request = ++sequence;
      void calculatorHistory.read(scope).then(
        (entries) => {
          if (alive && sequence === request) setState({ key, entries, error: false });
        },
        () => {
          if (alive && sequence === request) setState({ key, entries: [], error: true });
        },
      );
    };
    const stop = subscribeCalculatorHistory(refresh);
    refresh();
    return () => {
      alive = false;
      sequence++;
      stop();
    };
  }, [key, attempt]);
  return {
    entries: state?.key === key ? state.entries : [],
    error: state?.key === key && state.error,
    loading: !!scope && state?.key !== key,
    retry: () => setAttempt((value) => value + 1),
  };
}
