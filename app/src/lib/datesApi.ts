// Typed wrappers for the date night and bucket list RPCs (docs/CONTRACT-dates-3b-2026-12-24.md). Clients have no table access.
import { supabase } from './supabase';
import { retryDroppedConnection } from './fundLogic';

export type StepKind = 'do' | 'timer' | 'question' | 'feature';
export type DateStep = {
  title: string; body: string | null; kind: StepKind; seconds: number | null;
  feature: 'draw' | 'listen' | 'letter' | 'bucket' | 'ideas' | null; first: 'one' | 'other' | null;
};
export type DateKit = {
  id: string; slug: string | null; title: string; summary: string | null; minutes: number; budget: number;
  quiet: boolean; needs_kitchen: boolean; works_together: boolean; is_free: boolean; custom: boolean; playable: boolean;
  /** Mine only. The partner's likes are never sent before a match. */
  liked: boolean | null; matched: boolean; position: number; art: string | null;
};
export type DateKitDetail = DateKit & {
  prep: string[]; my_done: number[]; partner_ready: boolean; step_titles: string[];
  /** Only when playable. */
  steps?: DateStep[] | null;
};
export type PlannedDate = { id: string; kit_id: string | null; title: string; minutes: number; planned_at: string; free_plan: boolean };
export type DateSession = {
  id: string; kit_id: string | null; title: string; minutes: number; steps: DateStep[];
  step: number; step_by: string | null; step_at: string | null; step_count: number;
  timer_ends_at: string | null; timer_left_s: number | null; server_now: string;
  started_at: string | null; ends_at: string | null; finished_at: string | null;
  me_ready: boolean; partner_ready: boolean; saved: boolean;
  /** date_start only: a live one already existed. */
  joined?: boolean;
};
export type DateNights = {
  pro: boolean; can_plan_free: boolean; kits: DateKit[]; planned: PlannedDate | null; live: DateSession | null;
  swipe_left: number; together: boolean;
  /** A finished date nobody has saved yet, for up to 24 hours. */
  to_save?: { id: string; title: string; finished_at: string } | null;
};
export type PastDate = {
  id: string; kit_id: string | null; title: string; started_at: string; caption: string | null; storage_path: string | null; playable: boolean;
};
export type PastDates = { dates: PastDate[]; count?: number };
export type Wish = { id: string; title: string; by_me: boolean; done: boolean; on_visit: boolean };
export type Bucket = { pro: boolean; wishes: Wish[] };
export type CustomStep = { title: string; body?: string | null; kind: Exclude<StepKind, 'feature'>; seconds?: number | null; first?: 'one' | 'other' | null };

/** Calls without arguments send no argument object at all. */
async function rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = args ? await supabase.rpc(name, args) : await supabase.rpc(name);
  if (error) throw error;
  return data as T;
}
/** For calls that are safe to send twice. */
const again = <T>(name: string, args?: Record<string, unknown>) => retryDroppedConnection(() => rpc<T>(name, args));

export const getDateNights = () => again<DateNights>('get_date_nights');
export const getDateKit = (kit: string) => again<DateKitDetail>('get_date_kit', { p_kit: kit });
export const setDatePrep = (kit: string, index: number, done: boolean) => again<unknown>('date_prep_set', { p_kit: kit, p_index: index, p_done: done });
export const likeDateKit = (kit: string, liked: boolean | null) => again<{ matched: boolean; new_match: boolean }>('date_kit_like', { p_kit: kit, p_liked: liked });
export const pickDateForUs = () => rpc<{ kit_id: string; matched: boolean }>('date_pick_for_us');
export const planDate = (id: string, kit: string, at: string) => again<unknown>('date_plan', { p_id: id, p_kit: kit, p_at: at });
export const cancelDatePlan = (id: string) => again<unknown>('date_plan_cancel', { p_id: id });
export const startDate = (id: string, kit: string, wait: boolean) => again<DateSession>('date_start', { p_id: id, p_kit: kit, p_wait: wait });
export const dateReady = (id: string) => again<DateSession>('date_ready', { p_id: id });
export const dateBegin = (id: string) => again<DateSession>('date_begin', { p_id: id });
export const dateStep = (id: string, from: number, to: number) => again<DateSession>('date_step', { p_id: id, p_from: from, p_to: to });
export const dateTimer = (id: string, step: number, action: 'start' | 'pause' | 'reset') =>
  again<DateSession>('date_timer', { p_id: id, p_step: step, p_action: action });
export const finishDate = (id: string) => again<unknown>('date_finish', { p_id: id });
export const getDateSession = (id: string) => again<DateSession>('get_date_session', { p_id: id });
export const saveDate = (id: string, memoryId: string, caption: string | null, storagePath: string | null) =>
  again<unknown>('date_save', { p_id: id, p_memory_id: memoryId, p_caption: caption, p_storage_path: storagePath });
export const getPastDates = () => again<PastDates>('get_past_dates');
export const saveDateKit = (id: string, title: string, steps: CustomStep[]) => again<unknown>('date_kit_save', { p_id: id, p_title: title, p_steps: steps });
export const deleteDateKit = (id: string) => again<unknown>('date_kit_delete', { p_id: id });
export const getBucket = () => again<Bucket>('get_bucket');
export const addWish = (id: string, title: string) => again<unknown>('bucket_add', { p_id: id, p_title: title });
export const setWishDone = (id: string, done: boolean) => again<unknown>('bucket_done', { p_id: id, p_done: done });
export const removeWish = (id: string) => again<unknown>('bucket_remove', { p_id: id });
export const linkVisitItem = (item: string, wish: string | null, kit: string | null) =>
  again<unknown>('visit_item_link', { p_item: item, p_wish: wish, p_kit: kit });
export const bucketToVisit = (itemId: string, wish: string) => again<unknown>('bucket_to_visit', { p_item_id: itemId, p_wish: wish });
