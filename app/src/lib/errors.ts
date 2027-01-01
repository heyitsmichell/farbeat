// RPC error codes (CONTRACTS.md) -> user-facing copy. Errors arrive as `message = '<CODE>'`.
export const ERROR_COPY: Record<string, string> = {
  ID_CONFLICT: "That didn’t send. Please try again.",
  INVALID_PLATFORM: "That didn’t go through. Give it another try in a moment.",
  LIST_FULL: 'That list is full. Remove something to add more.',
  RATE_LIMITED: 'Too many attempts. Please wait an hour before trying again.',
  INVITE_NOT_FOUND: "We couldn’t find that code. Check it and try again.",
  INVITE_EXPIRED: 'That code has expired. Ask your person for a fresh one.',
  SELF_INVITE: "That’s your own code. Send it to your person instead.",
  COUPLE_FULL: 'That couple is already paired with someone.',
  ALREADY_PAIRED: "You’re already paired. Unpair first to join a different couple.",
  PARTNER_NOT_SLEEPING: 'Your person is awake right now.',
  ALREADY_TUCKED_IN: "You’ve already tucked them in tonight.",
  LETTER_LOCKED: "This letter isn’t ready to open yet.",
  NOT_RECIPIENT: 'This letter was written for your person.',
  NOT_PAIRED: "You’re not paired with anyone yet.",
  INVALID_KIND: "That didn’t go through. Give it another try in a moment.",
  INVALID_REACTION: "That reaction isn’t available.",
  ANSWER_NOT_FOUND: "We couldn’t find that answer.",
  CANNOT_REACT_OWN: "You can’t react to your own answer.",
  NOT_REVEALED: 'Answer the question first, then you can react to theirs.',
  INVALID_PATTERN: 'That pattern does not fit. Try fewer or shorter taps.',
  INVALID_NAME: 'Give it a name up to 24 characters.',
  INVALID_COLOR: 'Pick one of the six colors.',
  INVALID_ITEM: 'Pick one of the things on this page.',
  NO_PROFILE: "That didn’t save. Give it another try in a moment.",
  PATTERN_LIMIT: 'You have twelve touches already. Remove one to make another.',
  PATTERN_NOT_FOUND: 'That touch is gone. Pick another.',
  INVALID_ROUND: 'That question needs a few more words or answers.',
  QUESTION_NOT_FOUND: 'That question is not available. Try another.',
  INVALID_CHOICE: 'Pick one of the answers.',
  ROUND_OPEN: 'You already have a question waiting for an answer.',
  ROUND_NOT_FOUND: 'That question has been put away.',
  NOT_YOUR_ROUND: 'That one is not yours to answer.',
  ALREADY_GUESSED: 'This one has already been guessed.',
  // v2 Together
  INVALID_DURATION: 'Voice notes are between a second and thirty seconds. Try again.',
  INVALID_PATH: 'That file could not be sent. Please try again.',
  VOICE_NOT_FOUND: 'That voice note is not available any more.',
  INVALID_TIME: 'Pick a time that has not passed yet, within the next two weeks.',
  INVALID_NOTE: 'Keep the note to 80 characters.',
  INVALID_STATUS: "That didn’t go through. Give it another try in a moment.",
  CALL_NOT_FOUND: 'That call plan is gone.',
  NOT_PENDING: 'That one has already been answered.',
  CALL_EXPIRED: 'That time has passed. Suggest another one.',
  NOT_PROPOSER: 'Only the person who asked can change that.',
  INVALID_TITLE: 'Give it a title up to 80 characters.',
  INVALID_POSITION: "That didn’t go through. Give it another try in a moment.",
  WATCH_NOT_FOUND: 'That title is not on the list any more.',
  RITUAL_OPEN: 'One is already going. Finish it first.',
  RITUAL_NOT_FOUND: 'That one is not there any more.',
  RITUAL_ENDED: 'That one has already finished.',
  NOT_PARTNER: 'Only your person can tap into that one.',
  NO_MISSION: 'No mission this week yet.',
  NO_MISSIONS: 'There are no missions to hand out right now.',
  SWAP_LIMIT: 'You have used both swaps this week.',
  MISSION_DONE: 'This one is already done.',
  INVALID_SIZES: 'Keep sizes short, up to twelve of them.',
  INVALID_TEXT: 'Keep that to 200 characters.',
  WISH_NOT_FOUND: 'That wish is gone.',
  CANNOT_CLAIM_OWN: 'That one is yours. Only your person can claim it.',
  WISH_LIMIT: 'You have a hundred wishes already. Remove one to add another.',
  INVALID_SESSION: 'That sleep time does not look right.',
  INVALID_SVG: 'That drawing could not be sent. Try a simpler one.',
  INVALID_CAPTION: 'Keep the caption to 80 characters.',
  CAPTION_REQUIRED: 'Keep a few words, or delete this memory.',
  PRO_REQUIRED: 'That one is part of Farbeat Pro.',
  // Phase 1: Our soundtrack, Study room
  INVALID_PROVIDER: 'Paste a link from Spotify, Apple Music or YouTube.',
  INVALID_URL: 'Paste a link from Spotify, Apple Music or YouTube.',
  INVALID_ARTIST: 'That artist name is too long.',
  INVALID_ART: 'That song’s picture could not be used. Try the link again.',
  SONG_NOT_FOUND: 'That song is no longer here.',
  INVALID_TASK: 'Keep it to 60 characters.',
  FOCUS_NOT_RUNNING: 'That focus session has already ended.',
  INVALID_MINUTES: 'Pick a length between 5 minutes and 3 hours.',
  PAIR_LIMIT: "You’ve paired a few times this month. Please try again later.",
  INVALID_ID: "Something went wrong saving that. Please try again.",
  INVALID_DATE: 'Pick a date that has already happened.',
  YOU_BLOCKED_THEM: 'You’ve blocked this person. To pair again, unblock them first.',
  VIDEO_LIMIT: 'You’ve sent today’s video. You can send another one tomorrow.',
  MAP_OFF: 'Our world isn’t open yet.',
  VIDEO_OFF: 'Little videos aren’t open yet.',
  VIDEO_PAUSED: 'Sending videos is paused for a little while. You can still watch the ones you have.',
  VIDEO_NOT_FOUND: 'This video isn’t here any more.',
  VIDEO_WATCHED: 'They’ve already watched it, so it can’t be taken back.',
  KEEP_LIMIT: 'You’ve kept your first three. Pro keeps every video you choose.',
  REPORT_NOT_FOUND: 'That’s no longer here, so it can’t be reported. You can still report the person.',
  MEMORY_NOT_FOUND: 'That memory is no longer here.',
NOT_IN_COUPLE: "You’re not in a couple yet.",  NO_PROMPTS: "There are no questions left right now. Check back soon.",  NOT_PENDING_OWNER: "Only the person who sent that can change it.",  INVALID_OPENS_AT: "Pick a time that hasn’t passed yet.",  INVALID_PREFS: "Those settings didn’t save. Give it another try in a moment.",  PREFS_TOO_LARGE: "Those settings are too big to save. Try removing a few.",  INVALID_ACTION: "That didn’t go through. Give it another try in a moment.",  INVALID_CONDITION: "That didn’t go through. Give it another try in a moment.",  INVALID_DEVICE: "That didn’t go through. Give it another try in a moment.",  INVALID_TOKEN: "Please sign in again to keep going.",
  INVALID_ARGS: "That didn’t go through. Give it another try in a moment.",
  NOT_ENOUGH_HISTORY: 'This quiz needs a few more memories first.',
  GAME_OPEN: 'You already have one of these games going. Finish or cancel it first.',
  GAME_DATA_UNAVAILABLE: "This game isn’t ready yet. Please try again later.",
  GAME_NOT_FOUND: 'That game is gone.',
  GAME_OVER: 'That game has already ended.',
  NOT_YOUR_TURN: "It’s their turn. Hang tight.",
  INVALID_MOVE: "That move didn’t work. Give it another try.",
  ALREADY_SUBMITTED: "You’ve already sent yours.",
  NO_PUZZLE_TODAY: "There’s no ladder today. Check back tomorrow.",
  INVALID_STEPS: "That chain doesn’t work. Change one letter at a time, using real words.",
  FORFEIT_PICKED: 'A forfeit is already picked for this game.',
  INVALID_CARD: "That forfeit isn’t available.",
  PHOTO_NOT_FOUND: "That photo didn’t upload. Try sending it again.",
  CONFIRM_FIRST: 'Please confirm it’s you first, then try again.',
  UNAUTHENTICATED: 'Please sign in again to keep going.',
  QUEUE_FULL: 'Your queue is full (50 songs). Play or remove one first.',
  ALREADY_QUEUED: 'That song is already in your queue.',
  NOT_YOUR_PICK: "It’s their pick. Take the pick to add yours.",
  LISTEN_NOT_OPEN: 'This session has ended. Open the room again.',
  LISTEN_NOT_ENDED: 'Finish the session first, then save it.',
  // Phase 3b: date nights
  DATE_EXISTS: 'There’s already a date night planned.',
  DATE_LIVE: 'That date night is happening now. Finish it first.',
  // Phase 3a: visit planner
  VISIT_EXISTS: 'There’s already a visit planned. Here it is.',
  LIMIT_REACHED: 'That’s as many as one visit can hold. Remove one to add another.',
  NOT_FOUND: 'That one is gone now.',
  // 0047 codes that no screen raises yet (fund and after-visit letters come in later parts).
  NO_VISIT: 'Plan a visit with a leave date first.',
  NO_FUND: 'There’s no visit fund yet.',
  FUND_EXISTS: 'There’s already a fund going.',
  CURRENCY_LOCKED: 'The currency stays once money has been added.',
  PERCENT_ONLY_LOCKED: 'Only the person who hid the amounts can change that.',
  UNDO_EXPIRED: 'It’s too late to undo that one.',
};

export function errorCode(err: unknown): string | null {
  const msg = typeof err === 'string' ? err : (err as { message?: string } | null)?.message;
  if (!msg) return null;
  // Longest first wins: NOT_FOUND is also a part of SONG_NOT_FOUND and friends.
  const hit = Object.keys(ERROR_COPY).filter((c) => msg.includes(c)).sort((x, y) => y.length - x.length)[0];
  return hit ?? null;
}

export function friendlyError(err: unknown): string {
  const m = typeof err === 'string' ? err : (err as { message?: string } | null)?.message ?? '';
  if (/captcha/i.test(m)) return "We couldn’t check that you’re a person. Please try again.";
  const code = errorCode(err);
  return code ? ERROR_COPY[code] : "That didn’t go through. Give it another try in a moment.";
}

/** Invite codes: 6 chars from a 31-symbol alphabet, case-insensitive (doc 02 §1.1). */
export const INVITE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function normalizeInviteCode(input: string): string {
  return input.toUpperCase().split('').filter((c) => INVITE_ALPHABET.includes(c)).join('').slice(0, 6);
}

/** If this error is the server's PRO_REQUIRED gate (P0001), the feature key to show a Pro moment for; otherwise null. */
export { proRequiredFeature as isProRequired } from './proLogic';

/** Which invite screen an error belongs on. 'unusable' = the "That code can't be used" screen; 'retry' = a soft failure (keep the code). */
export type InviteOutcome = 'unusable' | 'already' | 'self' | 'retry';
export function inviteOutcome(err: unknown): InviteOutcome {
  const code = errorCode(err);
  if (code === 'INVITE_NOT_FOUND' || code === 'INVITE_EXPIRED' || code === 'RATE_LIMITED' || code === 'COUPLE_FULL') return 'unusable';
  if (code === 'ALREADY_PAIRED') return 'already';
  if (code === 'SELF_INVITE') return 'self';
  return 'retry';
}
export const INVITE_UNUSABLE_TITLE = "That code can’t be used";
