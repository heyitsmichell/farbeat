import { forwardRef, useImperativeHandle, useRef, useState, type ComponentType, type Ref } from 'react';
import { Linking, Platform, View } from 'react-native';
import { WebView as RNWebView } from 'react-native-webview';
import { PLAYER_HTML } from './playerHtml';

// react-native-webview 14 types do not line up with this React version; same cast as CaptchaGate.
type WebApi = { injectJavaScript(js: string): void };
type WebViewMessageEvent = { nativeEvent: { data: string } };
type WebViewRequest = { url: string; navigationType?: string; isTopFrame?: boolean };
type WebViewHttpErrorEvent = { nativeEvent: { url: string } };
type WebViewNavigationEvent = { nativeEvent: { url: string } };
const WebView = RNWebView as unknown as ComponentType<Record<string, unknown> & { ref?: Ref<WebApi> }>;

export function isMainDocumentHttpError(errorUrl: string, mainDocumentUrl: string | null): boolean {
  return mainDocumentUrl !== null && errorUrl === mainDocumentUrl;
}

export type PlayerEvent =
  | { type: 'ready' }
  | { type: 'loadFailed' }
  | { type: 'state'; state: 'unstarted' | 'ended' | 'playing' | 'paused' | 'buffering' | 'cued'; positionMs: number; durationMs: number; videoId?: string }
  | { type: 'error'; code: number; videoId?: string }
  | { type: 'tick'; positionMs: number; videoId?: string }
  | { type: 'pausedSeek'; positionMs: number; videoId?: string };

export type YouTubeRoomPlayerHandle = {
  load(videoId: string, startMs: number, play: boolean): void;
  play(positionMs?: number, toleranceMs?: number): void;
  pause(): void;
  seekTo(ms: number): void;
  reload(): void;
};

const YOUTUBE_FRAME_URL = /^https:\/\/www\.youtube\.com\/(?:iframe_api(?:$|[?#])|embed\/|s\/player\/)/i;
const INITIAL_URLS = new Set(['about:blank', 'https://app.farbeat', 'https://app.farbeat/']);

export function isPlayerEvent(value: unknown): value is PlayerEvent {
  if (!value || typeof value !== 'object') return false;
  const event = value as Record<string, unknown>;
  if (event.videoId !== undefined && typeof event.videoId !== 'string') return false;
  if (event.type === 'ready') return true;
  if (event.type === 'loadFailed') return true;
  if (event.type === 'error') return typeof event.code === 'number';
  if (event.type === 'tick') return typeof event.positionMs === 'number';
  if (event.type === 'pausedSeek') return typeof event.positionMs === 'number' && Number.isFinite(event.positionMs) && event.positionMs >= 0;
  return event.type === 'state'
    && ['unstarted', 'ended', 'playing', 'paused', 'buffering', 'cued'].includes(String(event.state))
    && typeof event.positionMs === 'number'
    && typeof event.durationMs === 'number';
}

export const YouTubeRoomPlayer = forwardRef<YouTubeRoomPlayerHandle, { width: number; onEvent: (e: PlayerEvent) => void }>(
  function YouTubeRoomPlayer({ width, onEvent }, ref) {
    const webView = useRef<WebApi | null>(null);
    const [webViewKey, setWebViewKey] = useState(0);
    const loadFailedRef = useRef(false);
    const readyRef = useRef(false);
    const mainDocumentUrlRef = useRef<string | null>(null);
    const frameWidth = Math.max(200, Math.round(width));
    const height = Math.max(200, Math.round(frameWidth * 9 / 16));

    const send = (command: Record<string, unknown>) => {
      if (!readyRef.current) return;
      webView.current?.injectJavaScript(`window.__cmd && window.__cmd(${JSON.stringify(command)}); true;`);
    };

    useImperativeHandle(ref, () => ({
      load: (videoId, startMs, play) => send({ action: 'load', videoId, startMs, play }),
      play: (positionMs, toleranceMs) => send({ action: 'play', positionMs, toleranceMs }),
      pause: () => send({ action: 'pause' }),
      seekTo: (ms) => send({ action: 'seek', positionMs: ms }),
      reload: () => {
        readyRef.current = false;
        loadFailedRef.current = false;
        mainDocumentUrlRef.current = null;
        setWebViewKey((key) => key + 1);
      },
    }));

    const reportLoadFailed = () => {
      if (loadFailedRef.current) return;
      readyRef.current = false;
      loadFailedRef.current = true;
      onEvent({ type: 'loadFailed' });
    };

    const onMessage = (event: WebViewMessageEvent) => {
      try {
        const parsed: unknown = JSON.parse(event.nativeEvent.data);
        if (isPlayerEvent(parsed)) {
          if (parsed.type === 'loadFailed') reportLoadFailed();
          else {
            if (parsed.type === 'ready') {
              readyRef.current = true;
              loadFailedRef.current = false;
            }
            onEvent(parsed);
          }
        }
      } catch {
        console.warn('Ignoring malformed YouTube player message');
      }
    };

    const onLoadStart = (event: WebViewNavigationEvent) => {
      mainDocumentUrlRef.current = event.nativeEvent.url;
    };

    const onHttpError = (event: WebViewHttpErrorEvent) => {
      if (isMainDocumentHttpError(event.nativeEvent.url, mainDocumentUrlRef.current)) reportLoadFailed();
    };

    const onShouldStartLoadWithRequest = (request: WebViewRequest) => {
      if (request.isTopFrame === false) return true;
      if (INITIAL_URLS.has(request.url) || YOUTUBE_FRAME_URL.test(request.url)) return true;
      const shouldOpenExternally = Platform.OS === 'android' || request.navigationType === 'click';
      if (shouldOpenExternally && /^https:\/\//i.test(request.url)) {
        void Linking.openURL(request.url).catch((error: unknown) => {
          console.warn('Could not open YouTube player link', error);
        });
      }
      return false;
    };

    return (
      <View style={{ width: frameWidth, height, minWidth: 200, minHeight: 200, backgroundColor: '#000' }}>
        <WebView
          key={webViewKey}
          ref={webView}
          source={{ html: PLAYER_HTML, baseUrl: 'https://app.farbeat' }}
          style={{ flex: 1, backgroundColor: '#000' }}
          allowsInlineMediaPlayback
          mediaPlaybackRequiresUserAction={false}
          originWhitelist={['https://*']}
          setSupportMultipleWindows={false}
          webviewDebuggingEnabled={__DEV__}
          onShouldStartLoadWithRequest={onShouldStartLoadWithRequest}
          onLoadStart={onLoadStart}
          onMessage={onMessage}
          onError={reportLoadFailed}
          onHttpError={onHttpError}
          renderError={() => null}
          onContentProcessDidTerminate={reportLoadFailed}
          onRenderProcessGone={reportLoadFailed}
        />
      </View>
    );
  },
);
