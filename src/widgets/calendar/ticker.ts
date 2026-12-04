export function startCalendarTicker(
  onTick: () => void,
  options: {
    signal?: AbortSignal;
    surface?: Pick<Document, 'hidden' | 'addEventListener' | 'removeEventListener'>;
    immediate?: boolean;
  } = {},
): () => void {
  const surface = options.surface ?? (typeof document === 'undefined' ? undefined : document);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let active = !options.signal?.aborted;
  const clear = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };
  function schedule() {
    if (!active || surface?.hidden) return;
    timer = setTimeout(
      () => {
        timer = undefined;
        if (!active || surface?.hidden) return;
        onTick();
        schedule();
      },
      60_000 - (Date.now() % 60_000),
    );
  }
  const visibility = () => {
    clear();
    if (active && !surface?.hidden) {
      onTick();
      schedule();
    }
  };
  function dispose() {
    active = false;
    clear();
    surface?.removeEventListener('visibilitychange', visibility);
    options.signal?.removeEventListener('abort', dispose);
  }
  if (!active) return dispose;
  surface?.addEventListener('visibilitychange', visibility);
  options.signal?.addEventListener('abort', dispose, { once: true });
  if (options.immediate !== false && !surface?.hidden) onTick();
  schedule();
  return dispose;
}
