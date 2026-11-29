// Pure parts of the Turnstile CAPTCHA check (QA-O55). The WebView lives in components/CaptchaGate.tsx.
export const CAPTCHA_ORIGIN = process.env.EXPO_PUBLIC_CAPTCHA_ORIGIN || 'https://farbeat.app';
export const CAPTCHA_TIMEOUT_MS = 30_000;
/** Longer limit once the interactive challenge is on screen (QA-O61). */
export const CAPTCHA_INTERACTIVE_TIMEOUT_MS = 180_000;
export const captchaTimeoutMs = (interactive: boolean): number => (interactive ? CAPTCHA_INTERACTIVE_TIMEOUT_MS : CAPTCHA_TIMEOUT_MS);
export const CAPTCHA_MSG = "We couldn't check that you're a person. Please try again.";

export const turnstileSiteKey = (): string | undefined => process.env.EXPO_PUBLIC_TURNSTILE_SITE_KEY || undefined;

export type CaptchaEvent =
  | { type: 'token'; token: string }
  | { type: 'error' }
  | { type: 'expired' }
  | { type: 'show' }
  | { type: 'ready' };

/** Parses what the page posts back. Anything unexpected returns null. */
export function parseCaptchaMessage(raw: unknown): CaptchaEvent | null {
  if (typeof raw !== 'string') return null;
  try {
    const m = JSON.parse(raw) as { type?: string; token?: unknown };
    if (m.type === 'token') return typeof m.token === 'string' && m.token ? { type: 'token', token: m.token } : null;
    if (m.type === 'error' || m.type === 'expired' || m.type === 'show' || m.type === 'ready') return { type: m.type };
  } catch { /* not ours */ }
  return null;
}

export const isCaptchaError = (e: unknown): boolean =>
  /captcha/i.test(typeof e === 'string' ? e : (e as { message?: string } | null)?.message ?? '');

/** Wraps a captcha token for supabase.auth options. No token (no site key) means no captchaToken field. */
export const captchaOptions = (captchaToken?: string | null) => (captchaToken ? { captchaToken } : {});

/** True for the only places the captcha WebView may load: blank pages, our own origin, and Cloudflare challenges over https. */
export function captchaNavAllowed(url: string): boolean {
  if (url === 'about:blank' || url === 'about:srcdoc') return true;
  try {
    const u = new URL(url);
    if (u.origin === new URL(CAPTCHA_ORIGIN).origin && u.origin !== 'null') return true;
    return u.protocol === 'https:' && u.hostname === 'challenges.cloudflare.com';
  } catch {
    return false;
  }
}

export function turnstileHtml(siteKey: string, dark: boolean): string {
  const key = JSON.stringify(siteKey);
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
<style>html,body{margin:0;height:100%;display:flex;align-items:center;justify-content:center;background:transparent}</style>
<script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit" async defer></script>
</head><body><div id="w"></div><script>
function post(o){window.ReactNativeWebView.postMessage(JSON.stringify(o));}
var id=null;
function go(){
  if(!window.turnstile){return setTimeout(go,100);}
  post({type:'ready'});
  id=turnstile.render('#w',{sitekey:${key},theme:${dark ? "'dark'" : "'light'"},appearance:'interaction-only',
    callback:function(t){post({type:'token',token:t});},
    'error-callback':function(){post({type:'error'});},
    'expired-callback':function(){post({type:'expired'});},
    'before-interactive-callback':function(){post({type:'show'});}});
}
window.resetTurnstile=function(){if(id!==null){try{turnstile.reset(id);}catch(e){}}};
go();
</script></body></html>`;
}
