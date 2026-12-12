jest.mock('react-native-webview', () => ({ WebView: () => null }));

import { isMainDocumentHttpError, isPlayerEvent } from '../src/components/listen/YouTubeRoomPlayer';
import { PLAYER_HTML } from '../src/components/listen/playerHtml';

function makePlayerPage() {
  const script = PLAYER_HTML.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  if (!script) throw new Error('YouTube player script is missing');

  let state = -1;
  let currentVideoId = '';
  const calls: Array<{ method: 'cue' | 'seek' | 'load'; videoId?: string; startSeconds: number }> = [];
  const messages: Array<Record<string, unknown>> = [];
  const player = {
    getCurrentTime: () => 0,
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
  };
  const windowStub: Record<string, unknown> = {
    setTimeout: () => 1,
    clearTimeout: () => {},
    setInterval: () => 2,
    clearInterval: () => {},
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
