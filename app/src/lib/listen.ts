export type ListenQueueItem = {
  id: string;
  added_by: string;
  video_id: string;
  title: string;
  thumb: string | null;
  note: string | null;
  position: number;
  created_at: string;
};

export type ListenSession = {
  session_id: string;
  started_by: string;
  started_at: string;
  server_ms: number;
};

export type ListenPlay = {
  video_id: string;
  title: string;
  thumb: string | null;
  note: string | null;
  added_by: string | null;
  outcome: 'played' | 'skipped' | 'blocked';
  played_at?: string;
  hearts?: number;
};

export type ListenEnded = {
  session_id: string;
  started_at: string;
  ended_at: string;
  plays: ListenPlay[];
};

export type ListenDate = {
  couple_id: string;
  weekday: number;
  local_time: string;
  tz_owner: string;
  created_by: string;
  free: boolean;
  active: boolean;
  next_at: string;
};

export type ListenRoomData = { items: ListenQueueItem[]; nextPick: string | null };
export type SoundtrackYouTube = { id: string; url: string; title: string; artist: string | null; art_url: string | null; sender_id: string; created_at: string };
export type ListenHistoryPlay = { video_id: string; title: string; thumb: string | null; note: string | null; added_by: string | null; outcome: 'played' | 'skipped' | 'blocked'; hearts: number };
export type ListenHistorySession = { session_id: string; started_at: string; ended_at: string; plays: ListenHistoryPlay[] };
export type ListenHistoryEntry = ListenHistorySession;

export type ListenHubLine = { key: string; params?: Record<string, string | number> };
export function listenHubLine(count: number, partnerInRoom: boolean, partnerName: string | null): ListenHubLine {
  if (partnerInRoom && partnerName) return { key: 'listen.hubPartnerHere', params: { name: partnerName } };
  if (count > 0) return { key: 'listen.hubQueue', params: { count } };
  return { key: 'listen.hubEmpty' };
}

export const LISTEN_FEATURE_KEYS = ['listen_hearts', 'listen_save', 'listen_history', 'listen_date'] as const;
