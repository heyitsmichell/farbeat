// Uploads a local file (RN file:// uri) to a private bucket. RN pattern: fetch(uri) -> ArrayBuffer -> supabase-js upload.
import { supabase } from './supabase';
import { newId } from './data';

export async function uploadLocalFile(bucket: 'voices' | 'doodles', coupleId: string, userId: string, uri: string, ext: string, contentType: string): Promise<string> {
  const path = `${coupleId}/${userId}/${newId()}.${ext}`;
  const res = await fetch(uri);
  const bytes = await res.arrayBuffer();
  const { error } = await supabase.storage.from(bucket).upload(path, bytes, { contentType, upsert: false });
  if (error) throw error;
  return path;
}
