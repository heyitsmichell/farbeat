// Two memory-only stores for the password flows. Nothing here is ever written to storage or logged.
// 1. Gate hold: a right code creates a session, and the root gate would go into the app at once. Held while a
//    password still has to be set. It dies with the app, so nobody can get stuck: after a restart they are signed in.
// 2. The password typed at sign-up, so it can be set again after the code (someone else may have signed up with this
//    email first, and the server keeps the first password).
import { useSyncExternalStore } from 'react';

let held = false;
const subs = new Set<() => void>();
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
const set = (v: boolean) => { if (held !== v) { held = v; subs.forEach((f) => f()); } };

export const holdGate = () => set(true);
export const releaseGate = () => set(false);
export const isGateHeld = () => held;
export const useGateHold = () => useSyncExternalStore(subscribe, isGateHeld);

let pending: { email: string; password: string } | null = null;
const norm = (email: string) => email.trim().toLowerCase();
export const setPendingPassword = (email: string, password: string) => { pending = { email: norm(email), password }; };
export const pendingPasswordFor = (email: string): string | null => (pending && pending.email === norm(email) ? pending.password : null);
export const clearPendingPassword = () => { pending = null; };
