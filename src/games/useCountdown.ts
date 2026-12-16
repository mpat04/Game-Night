"use client";

import { useEffect, useState } from "react";

/**
 * Seconds left on a turn timer. Restarts whenever `key` changes (e.g. the move
 * count). Pass seconds = 0/null for no timer (returns null). Each device counts
 * from when it saw the turn start, so screens may differ by a moment.
 */
export function useCountdown(key: string | number | null, seconds: number | null | undefined) {
  const [state, setState] = useState<{ key: typeof key; end: number } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const active = key !== null && !!seconds;

  useEffect(() => {
    if (!active) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- restart the clock for a new turn
    setState({ key, end: Date.now() + seconds! * 1000 });
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [active, key, seconds]);

  if (!active || !state || state.key !== key) return active ? seconds! : null;
  return Math.max(0, Math.ceil((state.end - now) / 1000));
}
