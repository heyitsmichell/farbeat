jest.mock('react-native-webview', () => ({ WebView: () => null }));

import { isMainDocumentHttpError, isPlayerEvent } from '../src/components/listen/YouTubeRoomPlayer';
import { PLAYER_HTML } from '../src/components/listen/playerHtml';

function makePlayerPage(options: { timers?: boolean } = {}) {
  const script = PLAYER_HTML.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  if (!script) throw new Error('YouTube player script is missing');

  let state = -1;
  let currentVideoId = '';
  let time = 0;
  const calls: Array<{ method: 'cue' | 'seek' | 'load' | 'play'; videoId?: string; startSeconds: number }> = [];
  const messages: Array<Record<string, unknown>> = [];
  const player = {
    getCurrentTime: () => time,
    getDuration: () => 60,
    getPlayerState: () => state,
    getVideoData: () => ({ video_id: currentVideoId }),
    cueVideoById: ({ videoId, startSeconds }: { videoId: string; startSeconds: number }) => {
      currentVideoId = videoId;
      state = 5;
      calls.push({ method: 'cue', videoId, startSeconds });
    },
    loadVideoById: ({ videoId, startSeconds }: { videoId: string; startSeconds: number }) => {
      currentVideoId = videoId;
      state = 1;
      calls.push({ method: 'load', videoId, startSeconds });
    },
    seekTo: (startSeconds: number) => calls.push({ method: 'seek', startSeconds }),
    playVideo: () => calls.push({ method: 'play', startSeconds: 0 }),
    pauseVideo: () => {},
  };
  const windowStub: Record<string, unknown> = {
    setTimeout: options.timers ? (fn: () => void, ms: number) => setTimeout(fn, ms) : () => 1,
    clearTimeout: options.timers ? (id: ReturnType<typeof setTimeout>) => clearTimeout(id) : () => {},
    setInterval: options.timers ? (fn: () => void, ms: number) => setInterval(fn, ms) : () => 2,
    clearInterval: options.timers ? (id: ReturnType<typeof setInterval>) => clearInterval(id) : () => {},
    ReactNativeWebView: { postMessage: (data: string) => messages.push(JSON.parse(data) as Record<string, unknown>) },
  };
  const documentStub = { createElement: () => ({}), head: { appendChild: () => {} } };
  const callbacks: {
    onReady?: (event: { target: typeof player }) => void;
    onStateChange?: (event: { data: number; target: typeof player }) => void;
    onError?: (event: { data: number; target: typeof player }) => void;
  } = {};
  const ytStub = {
    Player: function (_target: string, options: { events: {
      onReady: (event: { target: typeof player }) => void;
      onStateChange: (event: { data: number; target: typeof player }) => void;
      onError: (event: { data: number; target: typeof player }) => void;
    } }) {
      callbacks.onReady = options.events.onReady;
      callbacks.onStateChange = options.events.onStateChange;
      callbacks.onError = options.events.onError;
      return player;
    },
  };
  new Function('window', 'document', 'YT', script)(windowStub, documentStub, ytStub);
  const ready = windowStub.onYouTubeIframeAPIReady;
  const command = windowStub.__cmd;
  if (typeof ready !== 'function' || typeof command !== 'function') throw new Error('YouTube player commands did not initialize');
  ready();
  callbacks.onReady?.({ target: player });

  return {
    calls,
    messages,
    command: command as (value: Record<string, unknown>) => void,
    observeState: (data: number) => callbacks.onStateChange?.({ data, target: player }),
    triggerError: (data: number) => callbacks.onError?.({ data, target: player }),
    setState: (value: number) => { state = value; },
    setTime: (value: number) => { time = value; },
    setObservedVideoId: (value: string) => { currentVideoId = value; },
  };
}

describe('YouTube room player events', () => {
  it('accepts a failed iframe API load event', () => {
    expect(isPlayerEvent({ type: 'loadFailed' })).toBe(true);
  });

  it('rejects unrecognized event types', () => {
    expect(isPlayerEvent({ type: 'failed' })).toBe(false);
  });

  it('accepts error events with an optional video id and rejects invalid ids', () => {
    expect(isPlayerEvent({ type: 'error', code: 100, videoId: 'abcdefghijk' })).toBe(true);
    expect(isPlayerEvent({ type: 'error', code: 100 })).toBe(true);
    expect(isPlayerEvent({ type: 'error', code: 100, videoId: 123 })).toBe(false);
  });

  it('only treats HTTP errors from the main document as player load failures', () => {
    expect(isMainDocumentHttpError('https://app.farbeat/', 'https://app.farbeat/')).toBe(true);
    expect(isMainDocumentHttpError('https://www.youtube.com/iframe_api', 'https://app.farbeat/')).toBe(false);
    expect(isMainDocumentHttpError('https://app.farbeat/', null)).toBe(false);
  });

  it('accepts state and tick events with an optional video id', () => {
    expect(isPlayerEvent({ type: 'state', state: 'playing', positionMs: 100, durationMs: 1000, videoId: 'abcdefghijk' })).toBe(true);
    expect(isPlayerEvent({ type: 'tick', positionMs: 100, videoId: 'abcdefghijk' })).toBe(true);
    expect(isPlayerEvent({ type: 'state', state: 'playing', positionMs: 100, durationMs: 1000 })).toBe(true);
    expect(isPlayerEvent({ type: 'tick', positionMs: 100 })).toBe(true);
  });

  it('rejects a non-string video id', () => {
    expect(isPlayerEvent({ type: 'tick', positionMs: 100, videoId: 123 })).toBe(false);
  });

  it('re-cues instead of seeking while the video is cued', () => {
    const page = makePlayerPage();
    page.command({ action: 'load', videoId: 'abcdefghijk', startMs: 1000, play: false });
    page.command({ action: 'seek', positionMs: 5000 });
    expect(page.calls).toEqual([
      { method: 'cue', videoId: 'abcdefghijk', startSeconds: 1 },
      { method: 'cue', videoId: 'abcdefghijk', startSeconds: 5 },
    ]);
  });

  it('uses seekTo while the video is paused', () => {
    const page = makePlayerPage();
    page.command({ action: 'load', videoId: 'abcdefghijk', startMs: 0, play: false });
    page.setState(2);
    page.command({ action: 'seek', positionMs: 5000 });
    expect(page.calls[1]).toEqual({ method: 'seek', startSeconds: 5 });
  });

  it('does not replace the requested video id with a late observation', () => {
    const page = makePlayerPage();
    page.command({ action: 'load', videoId: 'abcdefghijk', startMs: 0, play: false });
    page.command({ action: 'load', videoId: 'lmnopqrstuv', startMs: 0, play: false });
    page.setObservedVideoId('abcdefghijk');
    page.observeState(0);
    page.command({ action: 'seek', positionMs: 5000 });
    expect(page.calls[2]).toEqual({ method: 'cue', videoId: 'lmnopqrstuv', startSeconds: 5 });
    expect(page.messages.find((event) => event.type === 'state')).toMatchObject({ videoId: 'abcdefghijk' });
  });

  it('resumes a cued or unstarted video with one load at the position', () => {
    const page = makePlayerPage();
    page.command({ action: 'load', videoId: 'abcdefghijk', startMs: 0, play: false });
    page.command({ action: 'play', positionMs: 42_000, toleranceMs: 1500 });
    page.setState(-1);
    page.command({ action: 'play', positionMs: 43_000, toleranceMs: 1500 });
    expect(page.calls.slice(1)).toEqual([
      { method: 'load', videoId: 'abcdefghijk', startSeconds: 42 },
      { method: 'load', videoId: 'abcdefghijk', startSeconds: 43 },
    ]);
  });

  it('seeks a paused video on resume only when it is out of tolerance', () => {
    const page = makePlayerPage();
    page.command({ action: 'load', videoId: 'abcdefghijk', startMs: 0, play: false });
    page.setState(2);
    page.command({ action: 'play', positionMs: 1000, toleranceMs: 1500 });
    page.command({ action: 'play', positionMs: 5000, toleranceMs: 1500 });
    page.command({ action: 'play' });
    expect(page.calls.slice(1).map((call) => call.method)).toEqual(['play', 'seek', 'play', 'play']);
  });

  it('tags player errors with the video actually loaded by the iframe', () => {
    const page = makePlayerPage();
    page.command({ action: 'load', videoId: 'lmnopqrstuv', startMs: 0, play: false });
    page.setObservedVideoId('abcdefghijk');
    page.triggerError(100);
    expect(page.messages.find((event) => event.type === 'error')).toEqual({
      type: 'error',
      code: 100,
      videoId: 'abcdefghijk',
    });
  });
});

describe('pending play and paused scrub (P2-125, P2-128)', () => {
  const id = 'abcdefghijk';
  beforeEach(() => jest.useFakeTimers({ now: 0 }));
  afterEach(() => jest.useRealTimers());

  function cuedPage() {
    const page = makePlayerPage({ timers: true });
    page.command({ action: 'load', videoId: id, startMs: 0, play: false });
    return page;
  }
  const loads = (page: ReturnType<typeof makePlayerPage>) => page.calls.filter((call) => call.method === 'load').map((call) => call.startSeconds);

  it('loads at the right position when play lands right after a cue', () => {
    const page = cuedPage();
    page.command({ action: 'play', positionMs: 42_000, toleranceMs: 1500 });
    expect(loads(page)).toEqual([42]);
  });

  it('loads again when a late cued event arrives during the intent, and stops once playing', () => {
    const page = cuedPage();
    page.command({ action: 'play', positionMs: 42_000, toleranceMs: 1500 });
    jest.advanceTimersByTime(500);
    page.setState(5);
    page.observeState(5);
    expect(loads(page)).toEqual([42, 42.5]);
    page.observeState(1);
    page.setState(5);
    page.observeState(5);
    jest.advanceTimersByTime(10_000);
    expect(loads(page)).toEqual([42, 42.5]);
  });

  it('retries at most three times and leaves buffering alone', () => {
    const page = cuedPage();
    page.command({ action: 'play', positionMs: 10_000, toleranceMs: 1500 });
    page.setState(3);
    jest.advanceTimersByTime(3000);
    expect(loads(page)).toEqual([10]);
    for (let i = 0; i < 6; i++) { page.setState(-1); jest.advanceTimersByTime(1500); }
    expect(loads(page)).toEqual([10, 14.5, 16, 17.5]);
  });

  it('cancels the retry on pause, and starts nothing for a seek while cued', () => {
    const paused = cuedPage();
    paused.command({ action: 'play', positionMs: 10_000 });
    paused.command({ action: 'pause' });
    const seeked = cuedPage();
    seeked.command({ action: 'seek', positionMs: 5000 });
    for (const page of [paused, seeked]) { page.setState(5); page.observeState(5); }
    jest.advanceTimersByTime(10_000);
    expect(loads(paused)).toEqual([10]);
    expect(loads(seeked)).toEqual([]);
  });

  it('posts pausedSeek for a user scrub but not for a command seek', () => {
    const page = cuedPage();
    page.setState(1);
    page.setTime(10);
    page.observeState(1);
    page.setState(2);
    page.observeState(2);
    const scrubs = () => page.messages.filter((message) => message.type === 'pausedSeek');
    jest.advanceTimersByTime(1000);
    expect(scrubs()).toEqual([]);
    page.command({ action: 'seek', positionMs: 100_000 });
    jest.advanceTimersByTime(3000); // the player still reports the old time
    page.setTime(100);
    jest.advanceTimersByTime(2000);
    expect(scrubs()).toEqual([]);
    page.setTime(425);
    page.observeState(3);
    page.observeState(2);
    jest.advanceTimersByTime(2000);
    expect(scrubs()).toEqual([{ type: 'pausedSeek', positionMs: 425_000, videoId: id }]);
    expect(isPlayerEvent(scrubs()[0])).toBe(true);
    expect(isPlayerEvent({ type: 'pausedSeek', positionMs: -1 })).toBe(false);
  });
});

describe('held native pause (P2-131)', () => {
  beforeEach(() => jest.useFakeTimers({ now: 0 }));
  afterEach(() => jest.useRealTimers());

  function playingPage() {
    const page = makePlayerPage({ timers: true });
    page.command({ action: 'load', videoId: 'abcdefghijk', startMs: 0, play: true });
    page.setTime(10);
    page.observeState(1);
    const enter = (state: number) => { page.setState(state); page.observeState(state); };
    const states = () => page.messages.filter((message) => message.type === 'state').map((message) => message.state).slice(1);
    return { ...page, enter, states };
  }

  it('posts no pause for a scrub that goes on playing', () => {
    const page = playingPage();
    page.enter(2);
    jest.advanceTimersByTime(200);
    page.setTime(100);
    page.enter(1);
    jest.advanceTimersByTime(100);
    page.enter(2);
    jest.advanceTimersByTime(100);
    page.enter(3);
    page.enter(1);
    jest.advanceTimersByTime(900);
    expect(page.states()).toEqual(['playing', 'buffering', 'playing']);
  });

  it('posts a real pause once, after the delay, with no ticks meanwhile', () => {
    const page = playingPage();
    page.enter(2);
    jest.advanceTimersByTime(399);
    expect(page.states()).toEqual([]);
    jest.advanceTimersByTime(5000);
    expect(page.states()).toEqual(['paused']);
    expect(page.messages.filter((message) => message.type === 'tick' || message.type === 'pausedSeek')).toEqual([]);
  });

  it('posts a commanded pause at once', () => {
    const page = playingPage();
    page.command({ action: 'pause' });
    page.enter(2);
    expect(page.states()).toEqual(['paused']);
  });

  it('drops the held pause when a command arrives', () => {
    const page = playingPage();
    page.enter(2);
    page.command({ action: 'pause' });
    jest.advanceTimersByTime(2000);
    expect(page.states()).toEqual([]);
  });

  it('carries the new position when the pause already jumped', () => {
    const page = playingPage();
    page.setTime(200);
    page.enter(2);
    jest.advanceTimersByTime(3000);
    expect(page.messages.filter((message) => message.state === 'paused')).toMatchObject([{ positionMs: 200_000 }]);
    expect(page.messages.filter((message) => message.type === 'pausedSeek')).toEqual([]);
  });
});

describe('paused scrub in the quiet window', () => {
  beforeEach(() => jest.useFakeTimers({ now: 0 }));
  afterEach(() => jest.useRealTimers());

  function pausedAfterSeek() {
    const page = makePlayerPage({ timers: true });
    page.command({ action: 'load', videoId: 'abcdefghijk', startMs: 0, play: false });
    page.setTime(10);
    page.setState(1);
    page.observeState(1);
    page.command({ action: 'pause' });
    page.setState(2);
    page.observeState(2);
    jest.advanceTimersByTime(3000);
    page.command({ action: 'seek', positionMs: 100_000 });
    page.setTime(100);
    jest.advanceTimersByTime(1000);
    const scrubs = () => page.messages.filter((message) => message.type === 'pausedSeek').map((message) => message.positionMs);
    return { ...page, scrubs };
  }

  it('reports it once the window is over', () => {
    const page = pausedAfterSeek();
    page.setTime(300);
    jest.advanceTimersByTime(1000);
    expect(page.scrubs()).toEqual([]);
    jest.advanceTimersByTime(3000);
    expect(page.scrubs()).toEqual([300_000]);
  });

  it('stays quiet for settling noise that returns to the target', () => {
    const page = pausedAfterSeek();
    page.setTime(95);
    jest.advanceTimersByTime(1000);
    page.setTime(100);
    jest.advanceTimersByTime(4000);
    expect(page.scrubs()).toEqual([]);
  });
});
