// Shared confirmation and recovery flow for undoing a latest fund entry.
import { useState } from 'react';
import { Alert } from 'react-native';
import { errorCode, friendlyError } from './errors';
import { getFund, undoFundEntry } from './fundApi';
import { useFund, usePutFundCache } from './visitHooks';

export function useFundUndo() {
  const query = useFund();
  const putCache = usePutFundCache();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const clearError = () => setError(null);

  const undo = (id: string) => Alert.alert('Take this back?', 'This removes your latest entry from the shared count.', [
    { text: 'Keep it', style: 'cancel' },
    { text: 'Take it back', style: 'destructive', onPress: () => {
      setBusy(true);
      setError(null);
      void (async () => {
        try {
          await putCache(await undoFundEntry(id));
        } catch (e) {
          try {
            const fresh = await getFund();
            if (!fresh.entries.some((entry) => entry.id === id)) await putCache(fresh);
            else throw e;
          } catch (checkError) {
            setError(errorCode(checkError) === 'UNDO_EXPIRED' || errorCode(checkError) === 'NOT_FOUND' ? friendlyError(checkError) : friendlyError(e));
            void query.refetch();
          }
        } finally {
          setBusy(false);
        }
      })();
    } },
  ]);
  return { undo, busy, error, clearError };
}
