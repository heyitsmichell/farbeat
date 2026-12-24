import { createVideoOutbox, parseDrafts, type OutboxDeps, type VideoDraft } from '../src/lib/videoOutbox';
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
    expect(box.getView().drafts[0]).toMatchObject({ state: 'kept', uploaded: true });
    expect(s.removed).toEqual([]);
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
