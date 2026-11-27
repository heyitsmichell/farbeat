// Phase 2 "feel each other": pure helpers (no I/O). Contract: docs/CONTRACTS.md "Phase 2".
export const REACTIONS = ['heart', 'laugh', 'hug', 'wow', 'fire'] as const;
export type ReactionType = (typeof REACTIONS)[number];
export const isReaction = (v: unknown): v is ReactionType => typeof v === 'string' && (REACTIONS as readonly string[]).includes(v);

export type FeltKind = 'tap' | 'heartbeat';
export type LastFelt = { kind: FeltKind; id: string; feltAt: string };
export type FeltPayload = { kind: FeltKind; id: string; senderId: string; recipientId: string; feltAt: string };
export type HugPayload = { senderId: string; clientId: string };
export type ReactionPayload = { couplePromptId: string; answerId: string; reactorId: string; reaction: ReactionType | null };
/** answerId -> reactorId -> reaction */
export type ReactionMap = Record<string, Record<string, ReactionType>>;

const str = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const obj = (p: unknown): Record<string, unknown> | null => (p && typeof p === 'object' ? (p as Record<string, unknown>) : null);

export function parseFelt(p: unknown): FeltPayload | null {
  const o = obj(p);
  if (!o || (o.kind !== 'tap' && o.kind !== 'heartbeat') || !str(o.id) || !str(o.sender_id) || !str(o.recipient_id) || !str(o.felt_at)) return null;
  return { kind: o.kind, id: o.id, senderId: o.sender_id, recipientId: o.recipient_id, feltAt: o.felt_at };
}
export function parseHug(p: unknown): HugPayload | null {
  const o = obj(p);
  return o && str(o.sender_id) && str(o.client_id) ? { senderId: o.sender_id, clientId: o.client_id } : null;
}
export function parseReaction(p: unknown): ReactionPayload | null {
  const o = obj(p);
  if (!o || !str(o.couple_prompt_id) || !str(o.answer_id) || !str(o.reactor_id)) return null;
  if (o.reaction !== null && !isReaction(o.reaction)) return null;
  return { couplePromptId: o.couple_prompt_id, answerId: o.answer_id, reactorId: o.reactor_id, reaction: o.reaction as ReactionType | null };
}

/** Immutable apply of one reaction (null clears). */
export function applyReaction(map: ReactionMap | undefined, answerId: string, reactorId: string, reaction: ReactionType | null): ReactionMap {
  const next: ReactionMap = { ...(map ?? {}) };
  const inner = { ...(next[answerId] ?? {}) };
  if (reaction) inner[reactorId] = reaction; else delete inner[reactorId];
  if (Object.keys(inner).length) next[answerId] = inner; else delete next[answerId];
  return next;
}
export function buildReactionMap(rows: { response_id: string; reactor_id: string; reaction: string }[]): ReactionMap {
  return rows.reduce<ReactionMap>((m, r) => (isReaction(r.reaction) ? applyReaction(m, r.response_id, r.reactor_id, r.reaction) : m), {});
}
export function splitReactions(map: ReactionMap | undefined, answerId: string, myId: string): { mine: ReactionType | null; theirs: ReactionType | null } {
  const inner = map?.[answerId] ?? {};
  let theirs: ReactionType | null = null;
  for (const [k, v] of Object.entries(inner)) if (k !== myId) theirs = v;
  return { mine: inner[myId] ?? null, theirs };
}

/** Each (kind,id) is acked at most once per session; a failed ack may be retried via forget(). */
export class AckDedupe {
  private seen = new Set<string>();
  claim(kind: FeltKind, id: string): boolean {
    const k = `${kind}:${id}`;
    if (this.seen.has(k)) return false;
    this.seen.add(k); return true;
  }
  forget(kind: FeltKind, id: string) { this.seen.delete(`${kind}:${id}`); }
  clear() { this.seen.clear(); }
}

/** Newest felt wins (ISO timestamps compare by Date). */
export function pickLastFelt(a: LastFelt | null, b: LastFelt | null): LastFelt | null {
  if (!a) return b; if (!b) return a;
  return Date.parse(b.feltAt) > Date.parse(a.feltAt) ? b : a;
}

/** Both-online glow: both present on the channel AND both opted in. */
export function bothOnline(p: { meShare: boolean; partnerShare: boolean; partnerPresent: boolean; mePresent?: boolean }): boolean {
  return p.meShare && p.partnerShare && p.partnerPresent && p.mePresent !== false;
}
