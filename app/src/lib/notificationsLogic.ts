// Pure rules for the one-time notifications prompt. No native imports: unit-testable.
export type NotifStatus = 'granted' | 'denied' | 'undetermined';

/** Android reports 'denied' with canAskAgain=true before the app has ever asked: that is still 'undetermined' for us. */
export function mapPermission(p: { granted?: boolean; status?: string; canAskAgain?: boolean } | null | undefined): NotifStatus {
  if (p?.granted || p?.status === 'granted') return 'granted';
  if (p?.status === 'denied') return p.canAskAgain === true ? 'undetermined' : 'denied';
  return 'undetermined';
}

export type PromptCtx = {
  status: NotifStatus | null; // null until read
  alreadyShown: boolean; // once per install
  paired: boolean;
  onToday: boolean;
  live: boolean; // hold hands / ritual in progress
  busyScreen: boolean; // onboarding, paywall or another modal
};

/** Show the ask only when undetermined, never shown before, paired, resting on Today, and nothing live or modal is going on. */
export function shouldShowNotificationsPrompt(c: PromptCtx): boolean {
  return c.status === 'undetermined' && !c.alreadyShown && c.paired && c.onToday && !c.live && !c.busyScreen;
}

/** Set only once the person has answered (Turn on / Not now / closed), so a reload mid-prompt asks again. */
export const PROMPT_SHOWN_KEY = 'notif.prompt.answered';

/** The waiting page's "Tell me when they join". `registered` is null until tried; null result: not known yet, show nothing. */
export function tellMeState(status: NotifStatus | null, registered: boolean | null): 'ask' | 'on' | 'off' | null {
  if (status === null) return null;
  if (status === 'denied') return 'off';
  if (status === 'undetermined') return 'ask';
  return registered === null ? null : registered ? 'on' : 'ask';
}

/** While the app is open a 'partner_joined' push stays silent (the space just opens); every other push shows as before. */
export function foregroundBehavior(data: Record<string, unknown> | null | undefined) {
  const show = data?.kind !== 'partner_joined';
  return { shouldShowBanner: show, shouldShowList: show, shouldPlaySound: show, shouldSetBadge: show };
}

/** A tapped 'partner_joined' push can arrive while the cached couple is still pending: look it up again first. */
export function tapNeedsCoupleRefetch(data: Record<string, unknown> | null | undefined, coupleStatus: string | null | undefined): boolean {
  return data?.kind === 'partner_joined' && coupleStatus !== 'active';
}

export const promptCopy = {
  title: (partner: string) => `Let ${partner}’s hearts reach you`,
  body: 'So you know when they send a heart, leave a good-morning voice, or draw you something, even with Farbeat closed.',
  checks: ['Quiet at night, one digest when you wake', 'Never ads, never “you haven’t opened…”', 'Change it any time in Settings'],
  yes: 'Turn on notifications',
  no: 'Not now',
  doneYes: { title: 'You’ll feel them now', body: (partner: string) => `Hearts, voices and doodles from ${partner} will show up here, quietly at night.` },
  doneNo: { title: 'No problem.', body: 'Turn them on later in Settings, under Notifications.' },
};

// ---- Notification tap routing: send expired targets to /moment-passed instead of a dead screen.
export type MomentKind = 'call' | 'letter' | 'mission' | 'generic';
export type TapTarget = { pathname: string; params?: Record<string, string> };
/** How long after the proposed time a call stays "open". */
export const CALL_WINDOW_MS = 30 * 60_000;

export type TapFacts = {
  now: number;
  myId: string | null;
  /** Pending/accepted call proposals, as the Together screen lists them. */
  proposals: { id: string; at: string; status: string }[] | null;
  letters: { id: string; recipient_id: string; opened_at: string | null }[] | null;
  /** False (the default) leaves date pushes as they were: the app just opens. */
  datesLive?: boolean;
  /** The live date screen exists. */
  liveRoute?: boolean;
};

export function listenNotificationMatchesCouple(data: Record<string, unknown> | null | undefined, coupleId: string): boolean {
  const kind = data?.kind;
  if (kind !== 'date_planned' && kind !== 'date_reminder' && kind !== 'date_started' && kind !== 'date_match' &&
    kind !== 'listen_jam' && kind !== 'listen_invite' && kind !== 'listen_date' && kind !== 'visit_planned' && kind !== 'fund_milestone' && kind !== 'video' && kind !== 'partner_joined') return true;
  return typeof data?.couple_id !== 'string' || data.couple_id === coupleId;
}

/** Pure expiry decision for a tapped push. `data` is the push payload (kind, call_id, letter_id). Unknown or unfetched facts route as before. */
export function decideTapTarget(data: Record<string, unknown> | null | undefined, f: TapFacts): TapTarget | null {
  const kind = typeof data?.kind === 'string' ? data.kind : '';
  if (kind === 'call_proposal') {
    const id = String(data?.call_id ?? '');
    const status = String(data?.status ?? '');
    if (status === 'cancelled' || status === 'declined' || !f.proposals || !id) return { pathname: '/together' };
    const p = f.proposals.find((x) => x.id === id);
    const at = p ? new Date(p.at).getTime() : NaN;
    if (!p) return { pathname: '/moment-passed', params: { kind: 'call' } };
    if (Number.isFinite(at) && at + CALL_WINDOW_MS <= f.now) return { pathname: '/moment-passed', params: { kind: 'call', detail: new Date(at).toISOString() } };
    return { pathname: '/together' };
  }
  if (kind === 'letter_sent') {
    const id = String(data?.letter_id ?? '');
    if (!id) return { pathname: '/letters' };
    const l = f.letters?.find((x) => x.id === id);
    if (l && f.myId && l.recipient_id === f.myId && l.opened_at) return { pathname: '/moment-passed', params: { kind: 'letter' } };
    return { pathname: `/letters/${id}` };
  }
  if (kind === 'partner_joined') return { pathname: '/' }; // Today
  if (kind === 'letter_opened') return { pathname: '/letters' };
  if (kind === 'video') return typeof data?.video_id === 'string' && data.video_id ? { pathname: `/video/${data.video_id}` } : { pathname: '/video' };
  if (kind === 'visit_planned') return { pathname: '/visit' };
  if (kind === 'fund_milestone') return { pathname: '/visit/fund' };
  if (kind === 'date_planned' || kind === 'date_reminder') {
    if (!f.datesLive) return null;
    // These name the planned session, not the date night. The library opens it once loaded, or just shows
    // what there is when the plan is gone; so it also works after an offline start.
    const id = typeof data?.date_id === 'string' ? data.date_id : '';
    return id ? { pathname: '/dates', params: { date: id } } : { pathname: '/dates' };
  }
  if (kind === 'date_started') {
    if (!f.datesLive) return null;
    const id = typeof data?.date_id === 'string' ? data.date_id : '';
    return { pathname: id && f.liveRoute ? `/dates/live/${id}` : '/dates' };
  }
  // A Date Vault match carries no kit_id and stays as it was.
  if (kind === 'date_match') return f.datesLive && typeof data?.kit_id === 'string' && data.kit_id ? { pathname: `/dates/${data.kit_id}` } : null;
  // Phase 1: songs open the soundtrack; focus and draw invites open the room (it says if the moment has passed).
  // QA-P2-113: game pushes carry the game or move kind (twenty, hunt, story, draw, guess...), never 'game'.
  // Any push with a game_id opens that game; checked before 'draw' so a Draw & guess push does not open the drawing room.
  if (typeof data?.game_id === 'string' && data.game_id) return { pathname: `/games/${data.game_id}` };
  if (kind === 'song') return { pathname: '/soundtrack' };
  if (kind === 'focus') return { pathname: '/study-room' };
  if (kind === 'draw') return { pathname: '/draw-together' };
  if (kind === 'listen_invite' || kind === 'listen_date') return { pathname: '/listen' };
  if (kind === 'listen_jam') {
    if (typeof data?.couple_id !== 'string') return { pathname: '/listen' };
    const url = typeof data?.url === 'string' ? data.url : '';
    return (/^https:\/\/open\.spotify\.com\/(socialsession|jam)\/[A-Za-z0-9]+/.test(url) || /^https:\/\/spotify\.link\/[A-Za-z0-9]+$/.test(url)) && url.length <= 300
      ? { pathname: url }
      : { pathname: '/listen' };
  }
  return null;
}

/** Avoid stacking a duplicate screen only when the exact id-less destination is already on top. */
export function isTargetAlreadyOnTop(to: TapTarget, currentPath: string): boolean {
  return !to.params && (((to.pathname.startsWith('/games/') || to.pathname.startsWith('/dates')) && to.pathname === currentPath)
    || (to.pathname === '/visit' && currentPath === '/visit')
    || (to.pathname === '/' && currentPath === '/')
    || (to.pathname.startsWith('/video/') && to.pathname === currentPath)
    || (to.pathname === '/visit/fund' && currentPath === '/visit/fund'));
}
// ---- Add-the-widget screen
export type WidgetPlatform = 'ios' | 'android';
/** The segmented control starts on the phone you are holding. */
export const defaultWidgetPlatform = (os: string): WidgetPlatform => (os === 'ios' ? 'ios' : 'android');
export const WIDGET_STEPS: Record<WidgetPlatform, string[]> = {
  ios: ['Touch and hold the Home Screen, then tap Edit', 'Tap Add Widget and search for Farbeat', 'Pick a Farbeat widget and tap Add Widget'],
  android: ['Touch and hold the Home Screen', 'Tap Widgets and find Farbeat', 'Drag a Farbeat widget to your Home Screen'],
};
