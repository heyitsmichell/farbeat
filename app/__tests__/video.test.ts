import { readFileSync } from 'fs';
import { join } from 'path';
import { createVideoOutbox, parseDrafts, type OutboxDeps, type VideoDraft } from '../src/lib/videoOutbox';
import { fittingBitrate, VIDEO_HIGH, VIDEO_MAX_BYTES, VIDEO_NORMAL, clipPart, needsTrim, partFrame, partStart, waitingVideos, type VideoRow } from '../src/lib/videoLogic';
import { awayRows, summarizeDigest } from '../src/lib/digest';
import { cameraStep, clampVideoMs, classifySendError, clock, endDay, endingSoon, recordedMs, secondsLeft, spokenSeconds, withKeptVideos, videoMime, videoPath } from '../src/lib/videoLogic';

const draft = (id: string): Omit<VideoDraft, 'state'> => ({ id, coupleId: 'c', file: `${id}.mp4`, ms: 5000, note: '', canSave: true, replyTo: null, at: '2026-12-24T10:00:00Z' });
function setup(over: Partial<OutboxDeps> = {}) {
  const s = { saved: '[]', online: true, wifi: false, uploads: [] as string[], sends: [] as string[], removed: [] as string[] };
  const deps: OutboxDeps = {
    load: () => s.saved, save: (j) => { s.saved = j; },
    upload: async (d, p) => { s.uploads.push(d.id); p(0.5); },
    send: async (d) => { s.sends.push(d.id); },
    removeFile: (d) => { s.removed.push(d.file); },
    online: () => s.online, onWifi: () => s.wifi,
    classify: (e) => classifySendError(e, s.online), ...over,
  };
  return { s, deps, box: createVideoOutbox(deps) };
}

describe('video outbox', () => {
  test('sends, then forgets the draft and its file', async () => {
    const { s, box } = setup();
    box.add(draft('a'), 'kept');
    expect(await box.send('a')).toBe('sent');
    expect([s.uploads, s.sends, s.removed, box.getView().drafts, s.saved]).toEqual([['a'], ['a'], ['a.mp4'], [], '[]']);
  });
  test('offline: stays on the phone and goes later by itself', async () => {
    const { s, box } = setup();
    s.online = false;
    box.add(draft('a'), 'kept');
    expect(await box.send('a')).toBe('waiting');
    expect([s.uploads, s.removed]).toEqual([[], []]);
    s.online = true;
    await box.run();
    expect(s.sends).toEqual(['a']);
  });
  test('a lost connection after the upload does not upload again', async () => {
    let drop = true;
    const { s, box } = setup({ send: async () => { if (drop) throw new Error('Network request failed'); } });
    box.add(draft('a'), 'kept');
    expect(await box.send('a')).toBe('waiting');
    drop = false;
    await box.run();
    expect(s.uploads).toEqual(['a']);
    expect(box.getView().drafts).toEqual([]);
  });
  test('today’s limit keeps the video for later', async () => {
    const { s, box } = setup({ send: async () => { throw { message: 'VIDEO_LIMIT' }; } });
    box.add(draft('a'), 'kept');
    expect(await box.send('a')).toBe('limit');
    expect(box.getView().drafts[0]).toMatchObject({ state: 'kept', uploaded: false });
    expect(s.removed).toEqual([]);
  });
  test.each(['VIDEO_LIMIT', 'boom'])('kept here after %s: the next try uploads again', async (message) => {
    let refuse = true;
    const { s, box } = setup({ send: async () => { if (refuse) throw { message }; } });
    box.add(draft('a'), 'kept');
    await box.send('a');
    refuse = false;
    expect(await box.send('a')).toBe('sent');
    expect(s.uploads).toEqual(['a', 'a']);
  });
  test.each([[false, 'sent'], [true, 'failed']])('offline over a day: one more upload, never two (still gone=%s)', async (stillGone, result) => {
    let error: string | null = 'Network request failed';
    const { s, box } = setup({
      send: async () => { const m = error; if (!stillGone && m === 'INVALID_PATH') error = null; if (m) throw new Error(m); },
      fileGone: (e) => (e as Error).message === 'INVALID_PATH',
    });
    box.add(draft('a'), 'kept');
    expect(await box.send('a')).toBe('waiting');
    expect(box.getView().drafts[0].uploaded).toBe(true);
    error = 'INVALID_PATH';
    expect(await box.send('a')).toBe(result);
    expect(s.uploads).toEqual(['a', 'a']);
  });
  test('a real failure waits for "Try again", and the next one still goes', async () => {
    const { s, box } = setup({ upload: async (d) => { if (d.id === 'a') throw new Error('Payload too large'); } });
    box.add(draft('b'), 'waiting'); box.add(draft('a'), 'waiting');
    await box.run();
    expect(s.sends).toEqual(['b']);
    expect(box.getView().drafts).toMatchObject([{ id: 'a', state: 'failed' }]);
    await box.run();
    expect(box.getView().drafts[0].state).toBe('failed');
  });
  test('deleting while it uploads stops it and never sends it', async () => {
    let signal: AbortSignal | undefined;
    const { s, box } = setup({ upload: (_d, _p, sig) => { signal = sig; return new Promise((_r, no) => { sig.addEventListener('abort', () => no(new Error('aborted'))); }); } });
    box.add(draft('a'), 'kept');
    const done = box.send('a');
    await Promise.resolve(); await Promise.resolve();
    box.remove('a');
    expect(await done).toBe('gone');
    await Promise.resolve(); await Promise.resolve();
    expect(signal?.aborted).toBe(true);
    expect([s.sends, box.getView().drafts, s.removed]).toEqual([[], [], ['a.mp4']]);
  });
  test('"Wait for Wi-Fi" holds only that one', async () => {
    const { s, box } = setup();
    box.add({ ...draft('a'), wifiOnly: true }, 'waiting'); box.add(draft('b'), 'waiting');
    await box.run();
    expect(s.sends).toEqual(['b']);
    s.wifi = true;
    await box.run();
    expect(s.sends).toEqual(['b', 'a']);
  });
  test('closed halfway: it is waiting again after a restart; bad data is ignored', () => {
    expect(parseDrafts(JSON.stringify([{ ...draft('a'), state: 'sending' }, { id: 1 }, null]))).toMatchObject([{ id: 'a', state: 'waiting' }]);
    expect(parseDrafts('nope')).toEqual([]);
    expect(parseDrafts(undefined)).toEqual([]);
  });
});

describe('video helpers', () => {
  test('camera and microphone', () => {
    expect(cameraStep('undetermined', 'granted', false)).toBe('ask');
    expect(cameraStep('denied', 'granted', true)).toBe('denied');
    expect(cameraStep('blocked', 'granted', false)).toBe('denied');
    expect(cameraStep('granted', 'undetermined', false)).toBe('ask');
    expect(cameraStep('granted', 'denied', true)).toBe('silent');
    expect(cameraStep('granted', 'blocked', false)).toBe('silent');
    expect(cameraStep('granted', 'granted', false)).toBe('camera');
  });
  test('times, paths and errors', () => {
    expect([clock(12_400), clock(60_000), secondsLeft(12_000), secondsLeft(61_000)]).toEqual(['0:12', '1:00', 48, 0]);
    expect([clampVideoMs(60_700), clampVideoMs(59_860), clampVideoMs(12_345.6), clampVideoMs(900)]).toEqual([60_000, 60_000, 12_346, 1_000]);
    expect([videoPath('c', 'u', 'i', 'i.MOV'), videoPath('c', 'u', 'i', 'i.mp4'), videoMime('i.mov')]).toEqual(['c/u/i.mov', 'c/u/i.mp4', 'video/quicktime']);
    expect([classifySendError({ message: 'VIDEO_LIMIT' }, true), classifySendError(new Error('x'), false), classifySendError(new Error('x'), true)]).toEqual(['limit', 'later', 'failed']);
  });
  test('ending soon is the last three days only', () => {
    const now = new Date('2026-12-24T12:00:00Z');
    expect(endingSoon('2026-12-26T12:00:00Z', now)).not.toBeNull();
    expect(endingSoon('2026-12-29T12:00:00Z', now)).toBeNull();
    expect(endingSoon('2026-12-23T12:00:00Z', now)).toBeNull();
    expect(endingSoon(null, now)).toBeNull();
  });
});

describe('a recording that was stopped', () => {
  const r = { ms: 2250, at: 12_300, startedAt: 10_000, stoppedAt: 14_000 };
  test('late progress never makes a clip look too short (QA-P2-186)', () => {
    expect(recordedMs(r, 14_400)).toBe(3950);
    expect(recordedMs({ ...r, ms: 0, at: 0 }, 14_400)).toBe(4000);
  });
  test('one the phone ended counts only what was filmed, however long the app was away', () => {
    expect(recordedMs({ ...r, stoppedAt: null }, 99_000)).toBe(2250);
  });
});

test('kept videos join the memories by date, others stay out', () => {
  const v = (id: string, kept: boolean, created_at: string) => ({ id, kept, created_at }) as never;
  const m = [{ id: 'm2', created_at: '2026-12-20T10:00:00Z' }, { id: 'm1', created_at: '2026-11-30T10:00:00Z' }];
  expect(withKeptVideos(m, [v('k', true, '2026-12-18T10:00:00+00:00'), v('x', false, '2026-12-19T10:00:00Z')]).map((i) => i.id)).toEqual(['m2', 'k', 'm1']);
  expect(withKeptVideos(m, [])).toBe(m);
});

test('player words', () => {
  expect([spokenSeconds(400), spokenSeconds(18_900)]).toEqual([1, 18]);
  expect(endDay('2027-01-23T12:00:00Z')).toBe('Sat, Jan 23');
});

describe('choosing a video', () => {
  test('only a video over a minute is cut first', () => {
    expect([59_000, 60_000, 60_300, 60_301, 108_000].map(needsTrim)).toEqual([false, false, false, true, true]);
  });
  test('the part is 60 seconds and never leaves the video', () => {
    expect(clipPart(20_000, 108_000)).toEqual({ startMs: 20_000, endMs: 80_000 });
    expect(clipPart(-5, 108_000)).toEqual({ startMs: 0, endMs: 60_000 });
    expect(clipPart(99_000, 108_000)).toEqual({ startMs: 48_000, endMs: 108_000 });
    expect(clipPart(0, 18_000)).toEqual({ startMs: 0, endMs: 18_000 });
  });
  test('the frame matches the length, stays holdable, and reaches both ends', () => {
    const w = 350;
    expect(partFrame(0, 108_000, w).width).toBeCloseTo(194.4, 0);
    const long = 60 * 60_000;
    expect(partFrame(0, long, w)).toEqual({ x: 0, width: 44 });
    expect(partFrame(long - 60_000, long, w).x).toBe(306);
    for (const total of [61_000, 108_000, long]) for (const at of [0, 0.3, 1]) {
      const start = Math.round(at * (total - 60_000));
      expect(Math.abs(partStart(partFrame(start, total, w).x, total, w) - start)).toBeLessThanOrEqual(1);
    }
    expect(partStart(-40, 108_000, w)).toBe(0);
    expect(partStart(9999, 108_000, w)).toBe(48_000);
    expect(partStart(10, 108_000, 0)).toBe(0); // before the strip is measured
  });
});
describe('a video waiting', () => {
  const v = (id: string, sender: string, watched: boolean, at: string) => ({ id, sender_id: sender, watched, created_at: at }) as VideoRow;
  test('only theirs, only new, newest first', () => {
    const all = [v('old', 'them', false, '2026-12-24T08:00:00Z'), v('mine', 'me', false, '2026-12-25T09:00:00Z'), v('seen', 'them', true, '2026-12-25T09:00:00Z'), v('new', 'them', false, '2026-12-25T08:00:00Z')];
    expect(waitingVideos(all, 'me').map((x) => x.id)).toEqual(['new', 'old']);
    expect(waitingVideos(all, undefined)).toEqual([]);
    expect(waitingVideos(undefined, 'me')).toEqual([]);
  });
  test('the morning note and the away card mention it', () => {
    const none = { hearts: 0, hugs: 0, heartbeats: 0, letters: 0, tuckedIn: false };
    expect(summarizeDigest('Mika', { ...none, videos: 1 })?.sentence).toBe('While you slept, Mika sent a little video.');
    expect(summarizeDigest('Mika', { ...none, videos: 0 })).toBeNull();
    const away = { hearts: 0, hugs: 0, heartbeats: 0, touches: 0, doodles: 0, voices: 0, letters: 0, answeredPrompt: false };
    expect(awayRows({ ...away, videos: 2 })).toEqual([{ key: 'videos', label: '2 little videos', route: '/video' }]);
    expect(awayRows(away)).toEqual([]);
  });
});

describe('a video that could not be chosen', () => {
  const src = readFileSync(join(__dirname, '../app/video/record.tsx'), 'utf8');
  test('shows a whole page, and only the kind of error is reported', () => {
    expect(src).toContain('if (pickErr && !waiting) return <VideoFailed');
    expect(src).toContain('reportPickError(e);');
    const pick = readFileSync(join(__dirname, '../src/lib/videoPick.ts'), 'utf8');
    expect(pick).toContain('captureMessage(`video pick failed: ${pickErrorCode(e)}`');
    expect(pick).not.toContain('captureException');
  });
});

describe('high quality video', () => {
  test('a full minute stays under the server limit in both qualities', () => {
    for (const m of [VIDEO_NORMAL, VIDEO_HIGH]) expect(((m.bitrate + 128_000) * 60) / 8).toBeLessThan(VIDEO_MAX_BYTES * 0.8);
  });
  test('only a file that is too big is made again, with room to spare', () => {
    expect(fittingBitrate(5_000_000, 38_500_000)).toBeNull();
    expect(fittingBitrate(5_000_000, VIDEO_MAX_BYTES)).toBeNull();
    const again = fittingBitrate(5_000_000, 62_500_000)!;
    expect(62_500_000 * (again / 5_000_000)).toBeLessThan(VIDEO_MAX_BYTES * 0.86);
  });
  test('needs both the switch and Pro, and sign-out turns it off', () => {
    const q = readFileSync(join(__dirname, '../src/lib/videoQuality.ts'), 'utf8');
    expect(q).toContain('premium === true && on');
    expect(readFileSync(join(__dirname, '../src/lib/prefsSync.ts'), 'utf8')).toContain('clearHighQualityLocal();');
  });
});

describe('spoken video row (QA-P2-222)', () => {
  it('reads each part as its own sentence and leaves out empty ones', () => {
    const { spokenSentences } = require('../src/lib/videoLogic');
    expect(spokenSentences(['Mika', '12 seconds', 'Today', 'good  night ', 'Not watched yet'])).toBe('Mika. 12 seconds. Today. good night. Not watched yet.');
    expect(spokenSentences(['You', '1 second', 'Dec 3', '', null, 'Kept in your Memories.'])).toBe('You. 1 second. Dec 3. Kept in your Memories.');
  });
});
