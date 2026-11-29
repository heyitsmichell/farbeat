import { supabase } from './supabase';

/** Set (iso + title) or clear (both null) the next visit. RLS and column grants keep this to the couple's own row. */
export async function saveNextVisit(coupleId: string, nextVisitAt: string | null, title: string | null): Promise<void> {
  const { error } = await supabase.from('couples').update({ next_visit_at: nextVisitAt, reunion_title: title }).eq('id', coupleId);
  if (error) throw error;
}
