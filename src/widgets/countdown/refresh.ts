/** Called only while active; align updates to wall-clock minutes, including midnight. */
export function watchCountdownTime(
  onRefresh: (instant: Date) => void,
  signal: AbortSignal,
): () => void {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    stopped = true;
    clearTimeout(timer);
    signal.removeEventListener('abort', stop);
  };
  const refresh = () => {
    if (stopped || signal.aborted) return;
    onRefresh(new Date());
    if (!stopped && !signal.aborted)
      timer = setTimeout(refresh, 60_000 - (((Date.now() % 60_000) + 60_000) % 60_000));
  };
  if (signal.aborted) return stop;
  signal.addEventListener('abort', stop, { once: true });
  refresh();
  return stop;
}
