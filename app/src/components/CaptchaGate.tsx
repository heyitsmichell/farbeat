// Turnstile CAPTCHA in a small WebView (QA-O55). Render <CaptchaGate ref={ref} /> once in a screen, then `await ref.current.getToken()`.
// Resolves undefined when no site key is set (dev and older builds), null never; rejects with a friendly Error on failure or timeout.
import type React from 'react';
import { forwardRef, useCallback, useImperativeHandle, useRef, useState } from 'react';
import { Keyboard, Linking, Text, View } from 'react-native';
import { WebView as RNWebView } from 'react-native-webview';

// react-native-webview 14 typings resolve props to `never` under our React types; keep the surface we use explicit.
type WebApi = { injectJavaScript: (js: string) => void };
const WebView = RNWebView as unknown as React.ComponentType<Record<string, unknown> & { ref?: React.Ref<WebApi> }>;
import { useTheme } from '../theme/useTheme';
import { fonts } from '../theme/tokens';
import { captchaNavAllowed, CAPTCHA_MSG, CAPTCHA_ORIGIN, captchaTimeoutMs, parseCaptchaMessage, turnstileHtml, turnstileSiteKey } from '../lib/captcha';

export type CaptchaHandle = { getToken: () => Promise<string | undefined> };
type Pending = { resolve: (t: string) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> };

export const CaptchaGate = forwardRef<CaptchaHandle, { onVisibleChange?: (visible: boolean) => void }>(function CaptchaGate({ onVisibleChange }, ref) {
  const { c, mode } = useTheme();
  const siteKey = turnstileSiteKey();
  const web = useRef<WebApi>(null);
  const pending = useRef<Pending | null>(null);
  const [active, setActive] = useState(false);
  const [visible, setVisible] = useState(false);
  const wasVisible = useRef(false);
  const notify = useRef(onVisibleChange); notify.current = onVisibleChange;
  const changeVisible = useCallback((v: boolean) => { if (wasVisible.current === v) return; wasVisible.current = v; setVisible(v); notify.current?.(v); }, []);

  const settle = useCallback((fn: (p: Pending) => void) => {
    const p = pending.current;
    if (!p) return;
    pending.current = null; clearTimeout(p.timer); setActive(false); changeVisible(false);
    fn(p);
    web.current?.injectJavaScript('window.resetTurnstile&&window.resetTurnstile();true;');
  }, [changeVisible]);

  useImperativeHandle(ref, () => ({
    getToken: () => {
      if (!siteKey) return Promise.resolve(undefined);
      return new Promise<string>((resolve, reject) => {
        settle((p) => p.reject(new Error(CAPTCHA_MSG)));
        const timer = setTimeout(() => settle((p) => p.reject(new Error(CAPTCHA_MSG))), captchaTimeoutMs(false));
        pending.current = { resolve, reject, timer };
        setActive(true);
        web.current?.injectJavaScript('window.resetTurnstile&&window.resetTurnstile();true;');
      });
    },
  }), [siteKey, settle]);

  if (!siteKey || !active) return null; // widget loads only when a code is being requested
  return (
    <View pointerEvents={visible ? 'auto' : 'none'} style={visible
      ? { alignSelf: 'stretch', alignItems: 'center', gap: 8 }
      : { position: 'absolute', width: 1, height: 1, opacity: 0 }}>
      {visible ? <Text accessibilityLiveRegion="polite" style={{ color: c.textMuted, fontFamily: fonts.medium, fontSize: 14, textAlign: 'center' }}>One quick check. Tick the box to continue.</Text> : null}
      <WebView
        ref={web}
        originWhitelist={['https://*', 'about:*']}
        setSupportMultipleWindows={false}
        onShouldStartLoadWithRequest={(r: { url: string; isTopFrame?: boolean }) => {
          if (captchaNavAllowed(r.url)) return true;
          // Blocked top-frame https links go to the system browser; everything else is dropped.
          if (r.isTopFrame !== false && /^https:\/\//i.test(r.url)) Linking.openURL(r.url).catch(() => {});
          return false;
        }}
        source={{ html: turnstileHtml(siteKey, mode === 'dark'), baseUrl: CAPTCHA_ORIGIN }}
        style={{ width: 320, height: visible ? 90 : 1, backgroundColor: 'transparent' }}
        javaScriptEnabled
        onMessage={(e: { nativeEvent: { data: string } }) => {
          const m = parseCaptchaMessage(e.nativeEvent.data);
          if (!m) return;
          if (m.type === 'show') {
            Keyboard.dismiss(); changeVisible(true);
            const p = pending.current;
            if (p) { clearTimeout(p.timer); p.timer = setTimeout(() => settle((q) => q.reject(new Error(CAPTCHA_MSG))), captchaTimeoutMs(true)); }
          }
          else if (m.type === 'token') { const t = m.token; settle((p) => p.resolve(t)); }
          else if (m.type === 'error') settle((p) => p.reject(new Error(CAPTCHA_MSG)));
        }}
        onError={() => settle((p) => p.reject(new Error(CAPTCHA_MSG)))}
      />
    </View>
  );
});
