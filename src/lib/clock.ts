/**
 * The current time as React state, ticking once a minute.
 *
 * "Open now" badges and "3h ago" lines depend on the clock. Reading
 * `new Date()` during render would give the server and the browser different
 * answers and break hydration, so the server passes the time it rendered at;
 * hydration reuses it, then the browser's own clock takes over.
 */

import { useCallback, useMemo, useSyncExternalStore } from 'react';

const MINUTE_MS = 60_000;
/** How often the clock is re-read; the value only changes when the minute does. */
const POLL_MS = 15_000;

function currentMinute(): number {
  return Math.floor(Date.now() / MINUTE_MS) * MINUTE_MS;
}

function subscribe(onChange: () => void): () => void {
  const timer = window.setInterval(onChange, POLL_MS);
  // A tab coming back from the background catches up at once.
  document.addEventListener('visibilitychange', onChange);
  window.addEventListener('focus', onChange);
  return () => {
    window.clearInterval(timer);
    document.removeEventListener('visibilitychange', onChange);
    window.removeEventListener('focus', onChange);
  };
}

/**
 * The time, rounded down to the minute, as a `Date` that keeps its identity
 * until the minute changes (safe as a `useMemo` dependency). `serverNowMs` is
 * the timestamp the server rendered with.
 */
export function useNow(serverNowMs: number): Date {
  const getServerSnapshot = useCallback(
    () => Math.floor(serverNowMs / MINUTE_MS) * MINUTE_MS,
    [serverNowMs],
  );
  const minute = useSyncExternalStore(subscribe, currentMinute, getServerSnapshot);
  return useMemo(() => new Date(minute), [minute]);
}
