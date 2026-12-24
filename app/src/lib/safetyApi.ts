// Block, unblock and report (migration 0052). The other person is never told about any of it.
import { useQuery, type QueryClient } from '@tanstack/react-query';
import { supabase } from './supabase';
import { useAuth, useMyCouple } from './AppProvider';
import { unpairAndClear, useEndedCouple } from './unpairApi';

export const SUPPORT_DIRECTORY_URL = 'https://nomoredirectory.org/';
export const NOTE_MAX = 1000;
export const REASONS = ['hurtful', 'intimate', 'minor', 'other'] as const;
export type Reason = (typeof REASONS)[number];
export type ItemKind = 'memory' | 'letter' | 'voice' | 'doodle' | 'video';
export type Blocked = { user_id: string; name: string | null; blocked_at: string; couple_id: string };

export type ReportTarget = { kind: ItemKind; itemId: string } | { kind: 'person'; coupleId: string };
export function reportArgs(id: string, target: ReportTarget, reason: Reason | null, note: string) {
  return {
    p_id: id, p_kind: target.kind,
    p_item_id: target.kind === 'person' ? null : target.itemId,
    p_couple_id: target.kind === 'person' ? target.coupleId : null,
    p_reason: reason, p_note: note.trim().slice(0, NOTE_MAX) || null,
  };
}
/** `id` stays the same for every try of one report, so a retry never sends it twice. */
export async function sendSafetyReport(id: string, target: ReportTarget, reason: Reason | null, note: string): Promise<void> {
  const { error } = await supabase.rpc('report', reportArgs(id, target, reason, note));
  if (error) throw error;
}

const BLOCKS = 'my-blocks';
export async function blockPerson(qc: QueryClient, coupleId: string, stillPaired: boolean): Promise<void> {
  const call = () => supabase.rpc('block_partner', { p_couple_id: coupleId });
  if (stillPaired) await unpairAndClear(qc, call);
  else {
    const { error } = await call();
    if (error) throw error;
  }
  await qc.invalidateQueries({ queryKey: [BLOCKS] });
}
export async function unblockPerson(qc: QueryClient, userId: string): Promise<void> {
  const { error } = await supabase.rpc('unblock_person', { p_user_id: userId });
  if (error) throw error;
  await qc.invalidateQueries({ queryKey: [BLOCKS] });
}

export function useBlocks() {
  const { session } = useAuth();
  const uid = session?.user.id;
  return useQuery({
    queryKey: [BLOCKS, uid], enabled: !!uid,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_my_blocks');
      if (error) throw error;
      return (data ?? []) as Blocked[];
    },
  });
}

export type SafetyPerson = { coupleId: string; name: string | null; stillPaired: boolean; blocked: boolean };
/** Who the safety pages are about: the partner, or the person a space ended with in the last 30 days. */
export function useSafetyPerson(): SafetyPerson | null {
  const { data: pair } = useMyCouple();
  const { ended } = useEndedCouple();
  const blocks = useBlocks().data;
  if (pair?.partner) return { coupleId: pair.couple.id, name: pair.partner.display_name || null, stillPaired: true, blocked: false };
  if (!ended) return null;
  return { coupleId: ended.couple_id, name: ended.partner_name || null, stillPaired: false, blocked: !!blocks?.some((b) => b.couple_id === ended.couple_id) };
}
