// One tap on a sign-in button, the same on Log in and Create your space.
import { useEffect, useRef, useState } from 'react';
import { startProviderSignIn } from './authActions';
import type { ProviderOption } from './authProviders';
import { holdTheme, releaseTheme } from '../theme/themeHold';
import { useTheme } from '../theme/useTheme';

export function useProviderSignIn() {
  const { mode } = useTheme();
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); releaseTheme(); }, []);
  const stop = () => { running.current = false; setBusy(false); };
  const pick = async (o: ProviderOption) => {
    if (running.current) return;
    running.current = true; setBusy(true); setMsg(null);
    holdTheme(mode); // R15-56: the saved look arrives with the session; keep this one until the gate moves on
    const r = await startProviderSignIn(o);
    if (r.ok) { timer.current = setTimeout(stop, 15_000); return; } // stays busy until the gate moves on (R18-04), but never for good
    releaseTheme(); setMsg(r.msg); stop();
  };
  return { msg, busy, pick };
}
