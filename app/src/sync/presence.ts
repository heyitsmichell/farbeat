// Hold hands (F5, ADR-021): Realtime Presence `holding` on the private couple channel. State-based, so clock skew is irrelevant.
// The couple channel owns the socket; this module only observes its presence state and tracks my own flag.
type Meta = { holding?: boolean; sharing?: boolean; asleep_mode?: boolean };
type Ch = {
  on(type: 'presence', filter: { event: 'sync' }, cb: () => void): unknown;
  presenceState(): Record<string, Meta[]>;
  track(payload: Meta): Promise<unknown>;
  untrack?(): Promise<unknown>;
};

export type HoldState = { me: boolean; partner: boolean; merged: boolean; partnerOnline: boolean };
/** Phase 2: who is present AND has opted in (sharing=true in presence meta). */
export type OnlineState = { partnerPresent: boolean; mePresent: boolean };
const EMPTY: HoldState = { me: false, partner: false, merged: false, partnerOnline: false };
const NO_ONLINE: OnlineState = { partnerPresent: false, mePresent: false };

let channel: Ch | null = null;
let myKey = '';
let state: HoldState = EMPTY;
let online: OnlineState = NO_ONLINE;
const onlineListeners = new Set<(s: OnlineState) => void>();
let sharing = false;
let asleepMode = false;
let joined = false;
const listeners = new Set<(s: HoldState) => void>();

export const isMerged = (me: boolean, partner: boolean) => me && partner;

export function derive(presence: Record<string, Meta[]>, myId: string, me: boolean): HoldState {
  const others = Object.entries(presence).filter(([k]) => k !== myId);
  const partner = others.some(([, metas]) => metas.some((m) => m.holding === true));
  return { me, partner, merged: isMerged(me, partner), partnerOnline: others.length > 0 };
}

export function deriveOnline(presence: Record<string, Meta[]>, myId: string): OnlineState {
  const partnerPresent = Object.entries(presence).some(([k, metas]) => k !== myId && metas.some((m) => m.sharing === true));
  const mePresent = (presence[myId] ?? []).some((m) => m.sharing === true);
  return { partnerPresent, mePresent };
}

function emit(next: HoldState) { state = next; listeners.forEach((l) => l(state)); }

/** Register presence handlers BEFORE channel.subscribe() (supabase-js forbids adding them afterwards). */
export function attachPresence(ch: Ch, userId: string) {
  channel = ch; myKey = userId;
  ch.on('presence', { event: 'sync' }, () => {
    emit(derive(ch.presenceState(), myKey, state.me));
    online = deriveOnline(ch.presenceState(), myKey);
    onlineListeners.forEach((l) => l(online));
  });
}

export function detachPresence() {
  channel = null; myKey = '';
  joined = false;
  online = NO_ONLINE; onlineListeners.forEach((l) => l(online));
  emit(EMPTY);
}

async function sync() {
  if (!channel || !joined) return;
  try {
    if (sharing || state.me) await channel.track({ holding: state.me, sharing, ...(asleepMode ? { asleep_mode: true } : {}) });
    else await channel.untrack?.();
  } catch { /* socket down: presence resyncs on reconnect */ }
}

/** Call when the channel reports SUBSCRIBED: announces presence if I opted in. */
export function onChannelJoined() { joined = true; void sync(); }

/** My share_presence flag. Off => I am not tracked on the channel (unless actively holding hands). */
export function setSharePresence(on: boolean) { sharing = on; void sync(); }

/** Fall-asleep-together screen is open: advertised in presence meta (no UI reads it yet). Only tracked while presence is shared. */
export function setAsleepMode(on: boolean) { asleepMode = on; void sync(); }

export async function setHolding(holding: boolean) {
  if (!channel) return;
  emit({ ...state, me: holding, merged: isMerged(holding, state.partner) });
  await sync();
}

export function subscribeHold(fn: (s: HoldState) => void): () => void {
  listeners.add(fn); fn(state);
  return () => { listeners.delete(fn); };
}

export function subscribeOnline(fn: (s: OnlineState) => void): () => void {
  onlineListeners.add(fn); fn(online);
  return () => { onlineListeners.delete(fn); };
}
