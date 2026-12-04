// Phase 1 (Pro): Our soundtrack link parsing + previews, live drawing reducer, Study room helpers, routing and Pro keys.
import { allowedArt, decodeEntities, fetchSongMeta, metaFromOembed, metaFromPage, parseSongLink, sentSongToday, songForToday, type SongRow } from '../src/lib/songs';
import { applyDraw, EMPTY_ROOM, MAX_STROKES_EACH, mine, paintable, parseDrawMsg, partnerPen, toDoodleStrokes, type DrawMsg, type RoomState } from '../src/lib/drawLive';
import { clock, formatMinutes, isRunning, type FocusRow } from '../src/lib/phase1';
import { decideTapTarget } from '../src/lib/notificationsLogic';
import { canUse, FEATURE_COPY, proRequiredFeature, type ProStatus } from '../src/lib/proLogic';
import { EVENTS, keysFor } from '../src/sync/realtime';
import { isYearWorthShowing, summarizeYear, yearInSongsWindow, yearRange, type YearSong, shortDay } from '../src/lib/yearInSongs';

jest.mock('../src/lib/supabase', () => ({ supabase: {} }));
jest.mock('../src/lib/AppProvider', () => ({ useAuth: () => ({}), useMyCouple: () => ({}) }));
jest.mock('../src/lib/pro', () => ({ useProStatus: () => ({ pro: false }) }));
jest.mock('../src/lib/togetherHooks', () => ({ useIntentId: () => ({ take: () => 'id', reset: () => {} }), useTick: () => 0 }));

describe('parseSongLink', () => {
  it('reads Spotify links and drops tracking + locale', () => {
    expect(parseSongLink('listen https://open.spotify.com/intl-pt/track/4uLU6hMCjMI75M1A2tKUQC?si=abc123 !')).toEqual({ provider: 'spotify', url: 'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC' });
    expect(parseSongLink('https://open.spotify.com/album/1ATL5GLyefJaxhQzSPVrLX')?.provider).toBe('spotify');
    expect(parseSongLink('https://open.spotify.com/')).toBeNull();
  });
  it('reads Apple Music links', () => {
    expect(parseSongLink('https://music.apple.com/us/album/x/1559523357?i=1559523359')).toEqual({ provider: 'apple', url: 'https://music.apple.com/us/album/x/1559523357?i=1559523359' });
  });
  it('normalises YouTube links to a watch URL', () => {
    expect(parseSongLink('https://youtu.be/dQw4w9WgXcQ?t=3')).toEqual({ provider: 'youtube', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' });
    expect(parseSongLink('https://m.youtube.com/watch?v=dQw4w9WgXcQ&feature=share')?.url).toBe('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    expect(parseSongLink('https://music.youtube.com/watch?v=dQw4w9WgXcQ&list=RDAMVM')?.url).toBe('https://music.youtube.com/watch?v=dQw4w9WgXcQ&list=RDAMVM');
    expect(parseSongLink('https://www.youtube.com/shorts/dQw4w9WgXcQ')?.url).toBe('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    expect(parseSongLink('https://www.youtube.com/feed/trending')).toBeNull();
  });
  it('upgrades http and rejects other sites', () => {
    expect(parseSongLink('http://open.spotify.com/track/abc')?.url).toBe('https://open.spotify.com/track/abc');
    expect(parseSongLink('https://soundcloud.com/a/b')).toBeNull();
    expect(parseSongLink('https://open.spotify.com.evil.example/track/abc')).toBeNull();
    expect(parseSongLink('no link here')).toBeNull();
  });
});

describe('song previews', () => {
  it('only allows provider image CDNs', () => {
    expect(allowedArt('https://i.scdn.co/image/ab67')).toBe('https://i.scdn.co/image/ab67');
    expect(allowedArt('https://is1-ssl.mzstatic.com/image/thumb/a.jpg')).not.toBeNull();
    expect(allowedArt('https://i.ytimg.com/vi/x/hqdefault.jpg')).not.toBeNull();
    expect(allowedArt('https://evil.example/i.scdn.co/x.png')).toBeNull();
    expect(allowedArt('http://i.scdn.co/image/x')).toBeNull();
  });
  it('parses Spotify og tags', () => {
    const html = '<meta property="og:title" content="Never Gonna Give You Up"/><meta property="og:description" content="Rick Astley · Whenever You Need Somebody · Song · 1987"/><meta property="og:image" content="https://i.scdn.co/image/ab67"/>';
    expect(metaFromPage('spotify', html)).toEqual({ title: 'Never Gonna Give You Up', artist: 'Rick Astley', artUrl: 'https://i.scdn.co/image/ab67' });
  });
  it('parses Apple Music og tags and entities', () => {
    const html = '<meta property="og:title" content="Rock &amp; Roll by Led Zeppelin on Apple Music"><meta property="og:image" content="https://is1-ssl.mzstatic.com/a.jpg">';
    expect(metaFromPage('apple', html)).toEqual({ title: 'Rock & Roll', artist: 'Led Zeppelin', artUrl: 'https://is1-ssl.mzstatic.com/a.jpg' });
  });
  it('parses YouTube oEmbed and drops " - Topic"', () => {
    expect(metaFromOembed({ title: 'Sunday Best', author_name: 'Surfaces - Topic', thumbnail_url: 'https://i.ytimg.com/vi/x/hq.jpg' })).toEqual({ title: 'Sunday Best', artist: 'Surfaces', artUrl: 'https://i.ytimg.com/vi/x/hq.jpg' });
    expect(metaFromOembed({ author_name: 'x' })).toBeNull();
  });
  it('decodes numeric entities', () => { expect(decodeEntities('It&#x27;s &#39;fine&#39;')).toBe("It's 'fine'"); });
  it('returns null when the page cannot be read', async () => {
    const failing = (() => Promise.reject(new Error('offline'))) as unknown as typeof fetch;
    await expect(fetchSongMeta({ provider: 'spotify', url: 'https://open.spotify.com/track/a' }, failing)).resolves.toBeNull();
    const yt = (() => Promise.resolve({ ok: true, json: () => Promise.resolve({ title: 'T', author_name: 'A' }) })) as unknown as typeof fetch;
    await expect(fetchSongMeta({ provider: 'youtube', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' }, yt)).resolves.toEqual({ title: 'T', artist: 'A', artUrl: null });
  });
});

const song = (o: Partial<SongRow>): SongRow => ({ id: 's', sender_id: 'b', recipient_id: 'a', provider: 'spotify', url: 'u', title: 't', artist: null, art_url: null, note: null, opened_at: null, later_at: null, loved_at: null, created_at: new Date().toISOString(), ...o });
describe('songs on Today', () => {
  it('shows the newest unopened song sent to me within 3 days', () => {
    const now = Date.now();
    expect(songForToday([song({ id: '1' })], 'a', now)?.id).toBe('1');
    expect(songForToday([song({ opened_at: 'x' })], 'a', now)).toBeNull();
    expect(songForToday([song({ later_at: 'x' })], 'a', now)).toBeNull();
    expect(songForToday([song({ created_at: new Date(now - 4 * 86_400_000).toISOString() })], 'a', now)).toBeNull();
    expect(songForToday([song({ recipient_id: 'b', sender_id: 'a' })], 'a', now)).toBeNull();
  });
  it('knows when today’s free song is used', () => {
    expect(sentSongToday([song({ sender_id: 'a', recipient_id: 'b' })], 'a')).toBe(true);
    expect(sentSongToday([song({ sender_id: 'a', recipient_id: 'b', created_at: new Date(Date.now() - 2 * 86_400_000).toISOString() })], 'a')).toBe(false);
    expect(sentSongToday([song({})], 'a')).toBe(false);
  });
});

describe('draw together reducer', () => {
  const pts = (n: number) => Array.from({ length: n }, (_, i) => [i / (n + 1), 0.5] as [number, number]);
  const run = (msgs: DrawMsg[], s: RoomState = EMPTY_ROOM) => msgs.reduce(applyDraw, s);
  it('grows a live stroke then commits it', () => {
    let s = run([{ t: 'pts', id: 'x', by: 'b', color: 'rose', width: 8, pts: pts(3) }, { t: 'pts', id: 'x', by: 'b', color: 'rose', width: 8, pts: pts(2) }]);
    expect(s.live.b?.points.length).toBe(5);
    expect(partnerPen(s, 'a')).not.toBeNull();
    expect(partnerPen(s, 'b')).toBeNull();
    s = applyDraw(s, { t: 'end', id: 'x', by: 'b', color: 'rose', width: 8, pts: pts(5) });
    expect(s.strokes.length).toBe(1);
    expect(s.live.b).toBeUndefined();
    expect(paintable(s).length).toBe(1);
  });
  it('ignores a repeated end and lets people remove only their own lines', () => {
    const end: DrawMsg = { t: 'end', id: 'x', by: 'b', color: 'rose', width: 8, pts: pts(4) };
    let s = run([end, end, { t: 'end', id: 'y', by: 'a', color: 'sky', width: 4, pts: pts(4) }]);
    expect(s.strokes.length).toBe(2);
    s = applyDraw(s, { t: 'erase', by: 'a', ids: ['x'] });
    expect(s.strokes.length).toBe(2);
    s = applyDraw(s, { t: 'clear', by: 'a' });
    expect(s.strokes.map((x) => x.id)).toEqual(['x']);
  });
  it('replaces a person’s strokes from a state message and caps each side', () => {
    const many = Array.from({ length: MAX_STROKES_EACH + 5 }, (_, i) => ({ id: `k${i}`, by: 'b', color: 'rose' as const, width: 8, points: pts(3) }));
    const s = applyDraw(EMPTY_ROOM, { t: 'state', by: 'b', strokes: many });
    expect(mine(s, 'b').length).toBe(MAX_STROKES_EACH);
    expect(toDoodleStrokes(s)[0]).toEqual({ color: 'rose', width: 8, points: pts(3) });
  });
  it('drops malformed messages', () => {
    expect(parseDrawMsg({ t: 'pts', id: 'x', by: 'b', color: 'neon', width: 8, pts: [] })).toBeNull();
    expect(parseDrawMsg({ t: 'pts', id: 'x', by: 'b', color: 'rose', width: 9, pts: [] })).toBeNull();
    expect(parseDrawMsg({ t: 'end', id: 'x', by: 'b', color: 'rose', width: 8, pts: [[2, 0]] })).toBeNull();
    expect(parseDrawMsg({ t: 'state', by: 'b', strokes: [{ id: 'k', by: 'a', color: 'rose', width: 8, points: [[0, 0]] }] })).toBeNull();
    expect(parseDrawMsg({ t: 'nuke', by: 'b' })).toBeNull();
    expect(parseDrawMsg({ t: 'hello', by: 'b' })).toEqual({ t: 'hello', by: 'b' });
  });
});

describe('study room helpers', () => {
  it('formats time', () => {
    expect(clock(18 * 60_000 + 24_000)).toBe('18:24');
    expect(clock(-5)).toBe('00:00');
    expect(formatMinutes(380)).toBe('6 h 20 min');
    expect(formatMinutes(45)).toBe('45 min');
    expect(formatMinutes(120)).toBe('2 h');
  });
  it('knows a running session', () => {
    const f: FocusRow = { id: 'f', user_id: 'a', task: null, minutes: 25, started_at: '', ends_at: new Date(1000).toISOString(), ended_at: null, joined_id: null };
    expect(isRunning(f, 500)).toBe(true);
    expect(isRunning(f, 1500)).toBe(false);
    expect(isRunning({ ...f, ended_at: 'x' }, 500)).toBe(false);
  });
});

describe('Phase 1 wiring', () => {
  it('routes pushes to the new screens', () => {
    const facts = { now: 0, myId: 'a', proposals: null, letters: null };
    expect(decideTapTarget({ kind: 'song' }, facts)).toEqual({ pathname: '/soundtrack' });
    expect(decideTapTarget({ kind: 'focus' }, facts)).toEqual({ pathname: '/study-room' });
    expect(decideTapTarget({ kind: 'draw' }, facts)).toEqual({ pathname: '/draw-together' });
  });
  it('maps PRO_REQUIRED details to the new feature keys', () => {
    expect(proRequiredFeature({ message: 'PRO_REQUIRED', details: 'focus_length' })).toBe('focus_length');
    expect(proRequiredFeature({ message: 'PRO_REQUIRED', details: 'draw_live' })).toBe('draw_live');
    expect(proRequiredFeature({ message: 'PRO_REQUIRED', hint: 'song' })).toBe('song');
    for (const k of ['song', 'draw_live', 'focus_length', 'focus_stats'] as const) expect(FEATURE_COPY[k].title('Mika')).toBeTruthy();
  });
  it('leaves the daily song and first drawing to the server', () => {
    const free = { pro: false, free: { voice_first_used: true, custom_touches_used: 2, custom_touches_limit: 2, ritual_free_kinds: ['tea'], mission_swaps_pro_only: true } } as unknown as ProStatus;
    expect(canUse('song', free)).toBe(true);
    expect(canUse('draw_live', free)).toBe(true);
    expect(canUse('focus_length', free)).toBe(false);
    expect(canUse('year_songs', free)).toBe(false); // R15-23: year in songs is Pro
    expect(canUse('year_songs', { ...free, pro: true } as ProStatus)).toBe(true);
    expect(proRequiredFeature({ message: 'PRO_REQUIRED', details: 'year_songs' })).toBe('year_songs');
    expect(FEATURE_COPY.year_songs.title('Mika')).toContain('Mika');
  });
  it('refreshes songs and focus on broadcasts', () => {
    expect(EVENTS).toEqual(expect.arrayContaining(['song', 'focus']));
    expect(keysFor('song', 'c')).toEqual([['songs', 'c']]);
    expect(keysFor('focus', 'c')).toEqual([['focus', 'c'], ['focus-week', 'c']]);
  });
});

describe('song widget data', () => {
  const { songForWidget, songWidgetData, WIDGET_SONG_DAYS } = require('../src/lib/songs');
  const now = Date.parse('2026-12-04T12:00:00Z');
  const row = (id: string, to: string, hoursAgo: number, extra: Record<string, unknown> = {}) => ({
    id, sender_id: to === 'me' ? 'them' : 'me', recipient_id: to, provider: 'spotify', url: 'https://open.spotify.com/track/x',
    title: 'T' + id, artist: null, art_url: null, note: null, opened_at: null, later_at: null, loved_at: null,
    created_at: new Date(now - hoursAgo * 3_600_000).toISOString(), ...extra,
  });
  it('picks the newest song sent to me, opened or not, within 7 days', () => {
    const rows = [row('a', 'them', 1), row('b', 'me', 5, { opened_at: 'x' }), row('c', 'me', 30)];
    expect(songForWidget(rows, 'me', now)?.id).toBe('b');
  });
  it('nothing older than 7 days', () => {
    expect(WIDGET_SONG_DAYS).toBe(7);
    expect(songForWidget([row('a', 'me', 7 * 24 + 1)], 'me', now)).toBeNull();
    expect(songForWidget(null, 'me', now)).toBeNull();
  });
  it('passes only allow-listed artwork to native', () => {
    const ok = songWidgetData(row('a', 'me', 1, { art_url: 'https://i.scdn.co/image/abc', artist: 'A', note: 'n' }), 'Mika');
    expect(ok).toEqual({ title: 'Ta', artist: 'A', note: 'n', sender: 'Mika', sentAtMs: now - 3_600_000, artUrl: 'https://i.scdn.co/image/abc' });
    expect(songWidgetData(row('a', 'me', 1, { art_url: 'https://evil.example/x.jpg' }), 'Mika')?.artUrl).toBe('');
    expect(songWidgetData(null, 'Mika')).toBeNull();
  });
});

describe('song widget background refresh', () => {
  it('song pushes refresh widgets', () => {
    const { shouldRefreshWidgets } = require('../src/lib/widgetBackground');
    expect(shouldRefreshWidgets('song')).toBe(true);
  });
});

// Merged from yearInSongs.test.ts (2026-12-04 cleanup)
describe('yearInSongs', () => {
  const SG = 'Asia/Singapore';
  const song = (iso: string, o: Partial<YearSong> = {}): YearSong => ({ sender_id: 'me', created_at: iso, title: 't', artist: null, art_url: null, ...o });

  describe('yearInSongsWindow', () => {
    test('1 Dec to 15 Jan local, any year', () => {
      expect(yearInSongsWindow(new Date('2026-11-30T15:59:00Z'), SG)).toBeNull(); // 30 Nov 23:59 SG
      expect(yearInSongsWindow(new Date('2026-11-30T16:00:00Z'), SG)).toBe(2026); // 1 Dec 00:00 SG
      expect(yearInSongsWindow(new Date('2026-12-31T12:00:00Z'), 'UTC')).toBe(2026);
      expect(yearInSongsWindow(new Date('2027-01-15T15:59:00Z'), SG)).toBe(2026); // 15 Jan 23:59 SG
      expect(yearInSongsWindow(new Date('2027-01-15T16:00:00Z'), SG)).toBeNull(); // 16 Jan 00:00 SG
      expect(yearInSongsWindow(new Date('2027-07-01T00:00:00Z'), SG)).toBeNull();
    });
    test('non-2026 years', () => {
      expect(yearInSongsWindow(new Date('2027-12-03T10:00:00Z'), SG)).toBe(2027);
      expect(yearInSongsWindow(new Date('2031-01-02T10:00:00Z'), SG)).toBe(2030);
    });
  });

  describe('summarizeYear', () => {
    test('range is local year', () => {
      expect(new Date(yearRange(2027, SG).startMs).toISOString()).toBe('2026-12-31T16:00:00.000Z');
    });
    test('counts, top artist tie to earliest, busiest month, first, streak', () => {
      const rows = [
        song('2027-03-01T01:00:00Z', { artist: 'B', loved_at: 'x', title: 'first' }),
        song('2027-03-02T01:00:00Z', { artist: 'A', sender_id: 'them' }),
        song('2027-03-03T01:00:00Z', { artist: 'A', loved_at: 'y' }),
        song('2027-03-04T01:00:00Z', { artist: 'B', sender_id: 'them' }),
        song('2027-03-10T01:00:00Z'),
        song('2027-06-10T01:00:00Z', { loved_at: 'z' }),
        song('2026-12-31T15:00:00Z', { artist: 'Out' }), // 2026 in SG? 23:00 on 31 Dec 2026 -> outside 2027
        song('2026-12-31T16:30:00Z', { artist: 'Edge', title: 'edge' }), // 1 Jan 2027 00:30 SG -> inside
      ];
      const s = summarizeYear(rows, 'me', 'Sam', SG, 2027);
      expect(s.year).toBe(2027);
      expect(s.total).toBe(7);
      expect(s.mine).toBe(5);
      expect(s.theirs).toBe(2);
      expect(s.firstSong?.title).toBe('edge');
      expect(s.topArtist).toEqual({ name: 'B', count: 2 }); // B and A tie at 2; B seen first
      expect(s.busiestMonth).toBe(2);
      expect(s.busiestMonthCount).toBeGreaterThan(0);
      expect(s.firstSongDay).toMatch(/^\d{1,2} [A-Z][a-z]{2}$/);
      expect(s.loved).toHaveLength(3);
      expect(s.longestStreakDays).toBe(4); // 1 Jan, then 1 Mar..4 Mar -> 4
      expect(isYearWorthShowing(s)).toBe(true);
    });
    test('loved capped at 5; empty year', () => {
      const many = Array.from({ length: 8 }, (_, i) => song(`2027-02-0${i + 1}T01:00:00Z`, { loved_at: 'x' }));
      expect(summarizeYear(many, 'me', 'Sam', SG, 2027).loved).toHaveLength(5);
      const e = summarizeYear([], 'me', 'Sam', SG, 2027);
      expect(e).toMatchObject({ total: 0, topArtist: null, firstSong: null, busiestMonth: null, busiestMonthCount: 0, firstSongDay: null, longestStreakDays: 0 });
      expect(isYearWorthShowing(e)).toBe(false);
    });
    test('worth showing threshold', () => {
      expect(isYearWorthShowing({ total: 4 })).toBe(false);
      expect(isYearWorthShowing({ total: 5 })).toBe(true);
    });
  });

  describe('shortDay', () => {
    it('formats a local day key', () => {
      expect(shortDay('2027-01-02')).toBe('2 Jan');
      expect(shortDay('2027-12-31')).toBe('31 Dec');
    });
  });
});
