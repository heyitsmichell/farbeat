// Broadcasts sent while the live channel is down are never sent again (QA-P2-383), so load what may have changed when it is back.
import { matchQuery, type QueryClient } from '@tanstack/react-query';

/** At most one load per this many ms, however often the connection comes and goes. */
export const CATCH_UP_GAP_MS = 10_000;

/** `keys`: the query keys the channel keeps fresh. Queries on screen load again, the others when they are opened. */
export function createCatchUp(qc: QueryClient, keys: (readonly unknown[])[]) {
  let missed = false; // the first join misses nothing: the queries have only just started
  let lastRun = -Infinity;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const run = () => {
    timer = null;
    lastRun = Date.now();
    void qc.invalidateQueries({ predicate: (q) => keys.some((queryKey) => matchQuery({ queryKey }, q)) });
  };

  return {
    /** The channel reported anything but SUBSCRIBED. */
    lost() { missed = true; },
    joined() {
      if (!missed) return;
      missed = false;
      if (timer) return;
      const wait = lastRun + CATCH_UP_GAP_MS - Date.now();
      if (wait <= 0) run(); else timer = setTimeout(run, wait);
    },
    stop() { if (timer) clearTimeout(timer); timer = null; },
  };
}
