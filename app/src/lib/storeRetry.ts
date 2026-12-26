// Asking the store, with patience but a limit. A price only ever comes from the store, so no answer is a failure. No native imports: unit-testable.
export const STORE_WAITS_MS = [900, 1800]; // between the three tries
export const STORE_LIMIT_MS = 10_000; // for all of it, so a hanging store call ends too

/** Resolves with the first non-empty answer of `ask`; rejects after the last try, at the time limit, or at once when not configured. */
export async function askStore<T>(configured: boolean, ask: () => Promise<T | null | undefined>): Promise<T> {
  if (!configured) throw new Error('purchases are not configured');
  let over = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('the store did not answer in time')), STORE_LIMIT_MS); });
  const tries = async (): Promise<T> => {
    for (let i = 0; ; i++) {
      try {
        const got = await ask();
        if (got) return got;
        throw new Error('the store sent no price');
      } catch (e) {
        if (over || i >= STORE_WAITS_MS.length) throw e;
        await new Promise((r) => setTimeout(r, STORE_WAITS_MS[i]));
        if (over) throw e; // the limit passed during the wait: no further call
      }
    }
  };
  try {
    return await Promise.race([tries(), limit]);
  } finally {
    over = true;
    clearTimeout(timer);
  }
}
