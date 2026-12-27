// Photo memories: list, read one, add, edit, delete. Writes go through the add_memory / edit_memory / delete_memory RPCs.
import { supabase } from './supabase';
import { uuidv7 } from '../sync/uuidv7';
import { datePartsOf, type DateParts } from './visitLogic';
import { friendlyError } from './errors';
import { readyPhoto } from './photo';

export const CAPTION_MAX = 280;
export const PICK_QUALITY = 0.8;

export type MemoryRow = {
  id: string; user_id: string; kind: string; storage_path: string | null;
  caption: string | null; milestone_date: string | null; created_at: string;
};
const COLS = 'id, user_id, kind, storage_path, caption, milestone_date, created_at';

/** Trim, collapse to null when empty, and cap the length (the server enforces the same 280). */
export function cleanCaption(raw: string | null | undefined): string | null {
  const t = (raw ?? '').trim().slice(0, CAPTION_MAX).trim();
  return t || null;
}

/** {couple_id}/{user_id}/{uuid}.{ext}: the only folder the storage and RPC rules accept. */
export function buildMemoryPath(coupleId: string, userId: string, id: string, ext: string): string {
  return `${coupleId}/${userId}/${id}.${ext.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'jpg'}`;
}

export function photoExt(mime: string | null | undefined, uri: string): { ext: string; contentType: string } {
  const m = (mime ?? '').toLowerCase();
  if (m.includes('png') || /\.png($|\?)/i.test(uri)) return { ext: 'png', contentType: 'image/png' };
  if (m.includes('webp') || /\.webp($|\?)/i.test(uri)) return { ext: 'webp', contentType: 'image/webp' };
  if (m.includes('heic') || /\.heic($|\?)/i.test(uri)) return { ext: 'heic', contentType: 'image/heic' };
  return { ext: 'jpg', contentType: 'image/jpeg' };
}

/** Only the person who added a memory may edit or delete it. */
export const canManageMemory = (m: { user_id: string } | null | undefined, myId: string | null | undefined): boolean =>
  !!m && !!myId && m.user_id === myId;

export const partsToISO = (p: DateParts): string => `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
export function isoToParts(iso: string | null | undefined, fallback: Date = new Date()): DateParts {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '');
  return m ? { y: +m[1], m: +m[2], d: +m[3] } : datePartsOf(fallback);
}
export function dateLabel(iso: string | null | undefined, now: Date = new Date()): string {
  const p = isoToParts(iso, now);
  const t = datePartsOf(now);
  const d = new Date(p.y, p.m - 1, p.d, 12).toLocaleDateString('en', { day: 'numeric', month: 'short', ...(p.y !== t.y ? { year: 'numeric' } : null) });
  return p.y === t.y && p.m === t.m && p.d === t.d ? `Today, ${d}` : d;
}
/** A memory cannot be dated in the future (the server allows one day of timezone slack). */
export const isFutureDate = (p: DateParts, now: Date = new Date()): boolean => partsToISO(p) > partsToISO(datePartsOf(now));

/** Which queries to refresh after any write: the memories list, one memory, the month recap. */
export function memoryInvalidationKeys(coupleId: string | undefined, id?: string): unknown[][] {
  const keys: unknown[][] = [['memories', coupleId], ['recap', coupleId]];
  if (id) keys.push(['memory', id]);
  return keys;
}
export async function invalidateMemories(qc: { invalidateQueries: (o: { queryKey: unknown[] }) => unknown }, coupleId: string | undefined, id?: string): Promise<void> {
  await Promise.all(memoryInvalidationKeys(coupleId, id).map((queryKey) => qc.invalidateQueries({ queryKey })));
}

export async function fetchMemoryList(coupleId: string): Promise<MemoryRow[]> {
  const { data, error } = await supabase.from('memories').select(COLS).eq('couple_id', coupleId).order('created_at', { ascending: false }).limit(100);
  if (error) throw error;
  return data as MemoryRow[];
}
/** Memories added from `from` to `to`, both included, newest first: the same test the visit history count uses. */
export async function fetchMemoriesBetween(coupleId: string, from: string, to: string): Promise<MemoryRow[]> {
  const { data, error } = await supabase.from('memories').select(COLS).eq('couple_id', coupleId)
    .gte('created_at', from).lte('created_at', to).order('created_at', { ascending: false }).limit(200);
  if (error) throw error;
  return data as MemoryRow[];
}

export async function fetchMemory(id: string): Promise<MemoryRow | null> {
  const { data, error } = await supabase.from('memories').select(COLS).eq('id', id).maybeSingle();
  if (error) throw error;
  return (data as MemoryRow | null) ?? null;
}
export async function memoryIdForPhoto(path: string): Promise<string | null> {
  const { data, error } = await supabase.from('memories').select('id').eq('storage_path', path).limit(1);
  if (error) throw error;
  return data?.[0]?.id ?? null;
}

export async function memoryPhotoUrl(path: string, seconds = 900): Promise<string> {
  const { data, error } = await supabase.storage.from('memories').createSignedUrl(path, seconds);
  if (error || !data) throw error ?? new Error('INVALID_PATH');
  return data.signedUrl;
}

/** Sign many photo paths with one call. Returns a path to url map (paths that fail are left out). */
export async function memoryPhotoUrls(paths: string[], seconds = 900): Promise<Record<string, string>> {
  if (!paths.length) return {};
  const { data, error } = await supabase.storage.from('memories').createSignedUrls(paths, seconds);
  if (error || !data) throw error ?? new Error('INVALID_PATH');
  const out: Record<string, string> = {};
  for (const r of data) if (r.path && r.signedUrl && !r.error) out[r.path] = r.signedUrl;
  return out;
}

export type AddStage = 'preparing' | 'uploading' | 'saving';
export type AddInput = { coupleId: string; userId: string; uri: string; mime?: string | null; caption: string; takenOn: DateParts };

/** Upload then register. The id is made once, so a retry after a half-finished save reuses it. */
export async function addMemory(a: AddInput, onStage?: (s: AddStage) => void, clientId: string = uuidv7()): Promise<string> {
  onStage?.('preparing');
  const { bytes, ext, contentType } = await readyPhoto(a.uri);
  const path = buildMemoryPath(a.coupleId, a.userId, clientId, ext);
  onStage?.('uploading');
  // No upsert: the bucket has no update rule. Already there means an earlier try got it up.
  const up = await supabase.storage.from('memories').upload(path, bytes, { contentType, upsert: false });
  if (up.error && !/already exists|duplicate/i.test(up.error.message)) throw up.error;
  onStage?.('saving');
  const { error } = await supabase.rpc('add_memory', { p_client_id: clientId, p_photo_path: path, p_caption: cleanCaption(a.caption), p_taken_on: partsToISO(a.takenOn) });
  if (error) {
    // best effort: do not leave an orphan behind when the save itself was refused
    void supabase.storage.from('memories').remove([path]);
    throw error;
  }
  return clientId;
}

export async function editMemory(id: string, caption: string, takenOn: DateParts): Promise<void> {
  const { error } = await supabase.rpc('edit_memory', { p_id: id, p_caption: cleanCaption(caption), p_taken_on: partsToISO(takenOn) });
  if (error) throw error;
}

/** Deletes the row, then removes the photo object (best effort; the purge job covers a miss). */
export async function deleteMemory(id: string): Promise<void> {
  const { data, error } = await supabase.rpc('delete_memory', { p_id: id });
  if (error) throw error;
  if (typeof data === 'string' && data) { try { await supabase.storage.from('memories').remove([data]); } catch { /* purge job covers it */ } }
}

const MEMORY_COPY: Record<string, string> = {
  INVALID_CAPTION: 'Keep the caption to 280 characters.',
  CAPTION_REQUIRED: 'Keep a few words, or delete this memory.',
  INVALID_DATE: 'Pick a date that is not in the future.',
  MEMORY_NOT_FOUND: 'That memory is gone, or it was added by your person.',
  INVALID_PATH: 'That photo could not be saved. Please pick it again.',
  UNSUPPORTED_IMAGE_FORMAT: 'That photo could not be opened. Please try another.',
  INVALID_IMAGE_DATA: 'That photo could not be opened. Please try another.',
  PHOTO_TOO_BIG: 'That photo is over 10 MB. Try a smaller one.',
};
/** Warm copy for memory errors; falls back to the app-wide wording. */
export function memoryError(err: unknown): string {
  const m = (err as { message?: string } | null)?.message ?? (typeof err === 'string' ? err : '');
  const hit = Object.keys(MEMORY_COPY).find((k) => m.includes(k));
  return hit ? MEMORY_COPY[hit] : friendlyError(err);
}
