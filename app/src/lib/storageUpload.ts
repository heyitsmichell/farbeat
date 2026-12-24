// Uploads a local file (RN file:// uri) to a private bucket. RN pattern: fetch(uri) -> ArrayBuffer -> supabase-js upload.
import { supabase } from './supabase';
import { newId } from './data';
import { readyPhoto } from './photo';

export async function uploadLocalFile(bucket: 'voices', coupleId: string, userId: string, uri: string, ext: string, contentType: string): Promise<string> {
  const path = `${coupleId}/${userId}/${newId()}.${ext}`;
  const res = await fetch(uri);
  const bytes = await res.arrayBuffer();
  const { error } = await supabase.storage.from(bucket).upload(path, bytes, { contentType, upsert: false });
  if (error) throw error;
  return path;
}

export async function uploadDoodlePhoto(coupleId: string, userId: string, uri: string): Promise<string> {
  const { bytes, ext, contentType } = await readyPhoto(uri);
  const path = `${coupleId}/${userId}/${newId()}.${ext}`;
  const { error } = await supabase.storage.from('doodles').upload(path, bytes, { contentType, upsert: false });
  if (error) throw error;
  return path;
}
