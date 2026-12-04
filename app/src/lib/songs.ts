// Our soundtrack (Phase 1): recognise a pasted music link and read its public preview (title, artist, artwork).
// No music-service API or account: Spotify and Apple Music pages expose og: tags, YouTube has oEmbed.
// Pure parsing lives here so it is unit-testable; fetchSongMeta does the network part.

export type SongProvider = 'spotify' | 'apple' | 'youtube';
export type SongLink = { provider: SongProvider; url: string };
export type SongMeta = { title: string; artist: string | null; artUrl: string | null };

export const SONG_NOTE_MAX = 80;
export const PROVIDER_LABEL: Record<SongProvider, string> = { spotify: 'Spotify', apple: 'Apple Music', youtube: 'YouTube' };

/** Finds the first music link in pasted text (share sheets often add words around it). Mirrors private.valid_song_url. */
export function parseSongLink(text: string): SongLink | null {
  const m = (text ?? '').match(/https?:\/\/[^\s<>"']+/i);
  if (!m) return null;
  let u: URL;
  try { u = new URL(m[0].replace(/^http:/i, 'https:')); } catch { return null; }
  const host = u.hostname.toLowerCase();
  u.hash = '';
  let provider: SongProvider | null = null;
  if (host === 'open.spotify.com') provider = 'spotify';
  else if (host === 'music.apple.com' || host === 'geo.music.apple.com') provider = 'apple';
  else if (host === 'youtu.be' || host === 'youtube.com' || host === 'www.youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') provider = 'youtube';
  if (!provider) return null;
  if (provider === 'spotify') {
    // drop the share tracking id (?si=...) and any locale segment (/intl-pt/track/...)
    u.search = '';
    u.pathname = u.pathname.replace(/^\/intl-[a-z-]+\//i, '/');
    if (!/^\/(track|album|playlist|episode|artist)\/[A-Za-z0-9]+/.test(u.pathname)) return null;
  }
  if (provider === 'youtube') {
    const id = youtubeId(u);
    if (!id) return null;
    const list = u.searchParams.get('list');
    u = new URL(`https://${host === 'music.youtube.com' ? 'music.youtube.com' : 'www.youtube.com'}/watch?v=${id}`);
    if (list && /^[A-Za-z0-9_-]+$/.test(list)) u.searchParams.set('list', list);
  }
  if (provider === 'apple' && u.pathname.length < 4) return null;
  const url = u.toString();
  if (url.length > 500) return null;
  return { provider, url };
}

function youtubeId(u: URL): string | null {
  const host = u.hostname.toLowerCase();
  let id: string | null = null;
  if (host === 'youtu.be') id = u.pathname.slice(1).split('/')[0] ?? null;
  else if (u.pathname === '/watch') id = u.searchParams.get('v');
  else { const m = u.pathname.match(/^\/(shorts|embed|live)\/([^/]+)/); id = m ? m[2] : null; }
  return id && /^[A-Za-z0-9_-]{6,20}$/.test(id) ? id : null;
}

/** Artwork the partner's phone may load: the providers' own image CDNs only (mirrors private.valid_song_art). */
export function allowedArt(url: string | null | undefined): string | null {
  if (!url || url.length > 500 || /\s/.test(url)) return null;
  const ok = /^https:\/\/i\.scdn\.co\//.test(url) || /^https:\/\/[a-z0-9-]+\.spotifycdn\.com\//.test(url)
    || /^https:\/\/is[0-9]+-ssl\.mzstatic\.com\//.test(url) || /^https:\/\/i[0-9]?\.ytimg\.com\//.test(url);
  return ok ? url : null;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (all, e: string) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : all;
    }
    return ENTITIES[e.toLowerCase()] ?? all;
  });
}

const clip = (s: string | null | undefined, max: number): string | null => {
  const t = (s ?? '').replace(/\s+/g, ' ').trim();
  return t ? t.slice(0, max) : null;
};

export function ogTags(html: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /<meta\s+[^>]*>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const tag = m[0];
    const key = tag.match(/(?:property|name)\s*=\s*"([^"]+)"/i)?.[1]?.toLowerCase();
    const val = tag.match(/content\s*=\s*"([^"]*)"/i)?.[1];
    if (key && val != null && !(key in out)) out[key] = decodeEntities(val);
  }
  return out;
}

/** Title / artist / artwork from a Spotify or Apple Music page's og: tags. */
export function metaFromPage(provider: 'spotify' | 'apple', html: string): SongMeta | null {
  const og = ogTags(html);
  let title = og['og:title'] ?? null;
  let artist: string | null = null;
  if (provider === 'spotify') {
    // og:description: "Rick Astley · Whenever You Need Somebody · Song · 1987"
    const parts = (og['og:description'] ?? '').split(' · ').map((p) => p.trim());
    if (parts.length >= 2 && /^(Song|Album|Single|EP)$/i.test(parts[parts.length - 2] ?? '')) artist = parts[0] ?? null;
  } else if (title) {
    // og:title: "Never Gonna Give You Up by Rick Astley on Apple Music"
    const m = title.match(/^(.*) by (.*?) on Apple\s*Music$/i);
    if (m) { title = m[1]; artist = m[2]; } else title = title.replace(/ on Apple\s*Music$/i, '');
  }
  const t = clip(title, 200);
  if (!t) return null;
  return { title: t, artist: clip(artist, 200), artUrl: allowedArt(og['og:image']) };
}

/** YouTube oEmbed JSON: { title, author_name, thumbnail_url }. "Artist - Topic" channels lose the suffix. */
export function metaFromOembed(json: unknown): SongMeta | null {
  if (!json || typeof json !== 'object') return null;
  const j = json as { title?: unknown; author_name?: unknown; thumbnail_url?: unknown };
  const t = clip(typeof j.title === 'string' ? j.title : null, 200);
  if (!t) return null;
  const author = typeof j.author_name === 'string' ? j.author_name.replace(/\s+-\s+Topic$/i, '') : null;
  return { title: t, artist: clip(author, 200), artUrl: allowedArt(typeof j.thumbnail_url === 'string' ? j.thumbnail_url : null) };
}

const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

/** Reads the public preview for a link. Null when the page could not be read (the user can still type a title). */
export async function fetchSongMeta(link: SongLink, fetcher: typeof fetch = fetch, timeoutMs = 8000): Promise<SongMeta | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    if (link.provider === 'youtube') {
      const r = await fetcher(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(link.url)}`, { signal: ctrl.signal });
      return r.ok ? metaFromOembed(await r.json()) : null;
    }
    const r = await fetcher(link.url, { signal: ctrl.signal, headers: { 'User-Agent': UA, Accept: 'text/html' } });
    if (!r.ok) return null;
    const html = (await r.text()).slice(0, 400_000);
    return metaFromPage(link.provider, html);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** "Open in Spotify" / "Open in Apple Music" / "Open in YouTube". */
export const openLabel = (p: SongProvider) => `Open in ${PROVIDER_LABEL[p]}`;

export type SongRow = {
  id: string; sender_id: string; recipient_id: string; provider: SongProvider; url: string; title: string;
  artist: string | null; art_url: string | null; note: string | null;
  opened_at: string | null; later_at: string | null; loved_at: string | null; created_at: string;
};

/** The newest song my partner sent that I have not opened or put off, within 3 days (shown on Today). */
export function songForToday(rows: SongRow[] | null | undefined, myId: string | null | undefined, now = Date.now()): SongRow | null {
  if (!rows || !myId) return null;
  return rows.find((s) => s.recipient_id === myId && !s.opened_at && !s.later_at && now - Date.parse(s.created_at) < 3 * 86_400_000) ?? null;
}

export const WIDGET_SONG_DAYS = 7;
/** Song widget: the newest song my partner sent me in the last 7 days, opened or not (rows are newest first). */
export function songForWidget(rows: SongRow[] | null | undefined, myId: string | null | undefined, now = Date.now()): SongRow | null {
  if (!rows || !myId) return null;
  return rows.find((s) => s.recipient_id === myId && now - Date.parse(s.created_at) < WIDGET_SONG_DAYS * 86_400_000) ?? null;
}

/** What the native song widget stores. Only allow-listed artwork hosts reach native code (it downloads the image). */
export type SongWidgetData = { title: string; artist: string; note: string; sender: string; sentAtMs: number; artUrl: string };
export function songWidgetData(s: SongRow | null | undefined, sender: string): SongWidgetData | null {
  if (!s) return null;
  return { title: s.title, artist: s.artist ?? '', note: s.note ?? '', sender, sentAtMs: Date.parse(s.created_at), artUrl: allowedArt(s.art_url) ?? '' };
}

/** Have I already used today's free song (local day)? */
export function sentSongToday(rows: SongRow[] | null | undefined, myId: string | null | undefined, now = new Date()): boolean {
  if (!rows || !myId) return false;
  const day = now.toDateString();
  return rows.some((s) => s.sender_id === myId && new Date(s.created_at).toDateString() === day);
}
