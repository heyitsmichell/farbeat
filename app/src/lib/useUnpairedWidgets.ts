import { useEffect } from 'react';
import { clearWidgetCredentialsEverywhere } from '../widgets/credentials';

/**
 * Wipes the widgets once there is no active couple: none, archived, or 'pending' (the pair page makes a new invite
 * at once after unpairing). Only when the couple query succeeded: an error or loading must never wipe (C-01).
 */
export function useClearWidgetsWhenUnpaired(userId: string | undefined, pairOk: boolean, pair: { couple: { status: string } } | null | undefined) {
  const unpaired = !!userId && pairOk && pair?.couple.status !== 'active';
  useEffect(() => { if (unpaired) void clearWidgetCredentialsEverywhere(); }, [userId, unpaired]);
}
