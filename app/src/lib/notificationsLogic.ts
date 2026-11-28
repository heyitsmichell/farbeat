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

export const promptCopy = {
  title: (partner: string) => `Let ${partner}’s hearts reach you`,
  body: 'So you know when they send a heart, leave a good-morning voice, or draw you something, even with Farbeat closed.',
  checks: ['Quiet at night, one digest when you wake', 'Never ads, never “you haven’t opened…”', 'Change it any time in Settings'],
  yes: 'Turn on notifications',
  no: 'Not now',
  doneYes: { title: 'You’ll feel them now', body: (partner: string) => `Hearts, voices and doodles from ${partner} will show up here, quietly at night.` },
  doneNo: { title: 'No problem.', body: 'Turn them on later in Settings, under Notifications.' },
};
