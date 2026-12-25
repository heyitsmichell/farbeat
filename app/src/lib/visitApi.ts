// Typed wrappers for the visit RPCs (supabase/migrations/20261223000047_visits.sql). Clients have no table access.
import { supabase } from './supabase';
import type { SetOffs, Traveler } from './visitLogic';
import { retryDroppedConnection } from './fundLogic';

export type Visit = {
  id: string; couple_id: string; arrive_at: string; leave_at: string | null; traveler_id: string | null;
  title: string | null; place_label: string | null; place_tz: string | null; travel_note: string | null;
  status: 'thinking' | 'booked' | 'done' | 'cancelled'; created_by: string | null;
  created_at: string; updated_at: string; finished_at: string | null;
  /** "Sets off" instants by user id (migration 0058): absent on a server without it. */
  departs?: Record<string, string>;
};
export type VisitItem = {
  id: string; visit_id: string; couple_id: string; kind: 'idea' | 'pack' | 'shared_pack'; owner_id: string | null;
  created_by: string | null; body: string; day: string | null; done: boolean; position: number; created_at: string;
  /** Date nights (migration 0049): absent on a server without it. */
  wish_id?: string | null; wish_title?: string | null; kit_id?: string | null; kit_title?: string | null;
};
export type PastVisit = {
  id: string; title: string | null; place: string | null; arrive: string; leave: string | null;
  nights: number | null; ideas_done: number; memories: number;
};
export type VisitHistory = { visits: PastVisit[]; older_count: number };
export type VisitData = {
  visit: Visit | null; items: VisitItem[]; days: { visit_id: string; day: string; kind: string | null; note: string | null }[];
  last_visit: Visit | null; soft_landing_until: string | null;
};
export type VisitInput = {
  id: string; arriveAt: string; leaveAt: string | null; traveler: Traveler; title: string | null;
  place: string | null; placeTz: string; travelNote: string | null; status: 'thinking' | 'booked';
  /** Left out: the server keeps the set-off times it has. */
  departs?: SetOffs;
};

async function rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw error;
  return data as T;
}

export const getVisit = () => rpc<VisitData>('get_visit');
export const upsertVisit = (v: VisitInput) => retryDroppedConnection(() => rpc<Visit>('upsert_visit', {
  p_id: v.id, p_arrive_at: v.arriveAt, p_leave_at: v.leaveAt, p_traveler: v.traveler, p_title: v.title,
  p_place: v.place, p_place_tz: v.placeTz, p_travel_note: v.travelNote, p_status: v.status,
  p_departs: v.departs,
}));
export const cancelVisit = (id: string) => rpc<void>('cancel_visit', { p_id: id });
export const addVisitItem = (id: string, visitId: string, body: string, kind: VisitItem['kind'] = 'idea') =>
  retryDroppedConnection(() => rpc<VisitItem>('visit_item_add', { p_id: id, p_visit_id: visitId, p_kind: kind, p_body: body, p_day: null }));
export const moveVisitItem = (id: string, day: string | null) =>
  retryDroppedConnection(() => rpc<void>('visit_item_move', { p_id: id, p_day: day, p_position: null }));
export const setVisitDay = (visitId: string, day: string, kind: string | null, note: string | null) =>
  retryDroppedConnection(() => rpc<void>('visit_day_set', { p_visit_id: visitId, p_day: day, p_kind: kind, p_note: note }));
export const getVisitHistory = () => retryDroppedConnection(async () => {
  const { data, error } = await supabase.rpc('get_visit_history'); // no argument object at all
  if (error) throw error;
  return data as VisitHistory;
});
export const toggleVisitItem = (id: string, done: boolean) => retryDroppedConnection(() => rpc<void>('visit_item_toggle', { p_id: id, p_done: done }));
export const removeVisitItem = (id: string) => rpc<void>('visit_item_remove', { p_id: id });
