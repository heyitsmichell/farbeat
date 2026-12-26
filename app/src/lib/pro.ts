// Farbeat Pro data layer: get_pro_status, ack_pro_celebration, create_gift_intent, offerings. Pure logic lives in proLogic.ts.
import { useCallback, useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from './supabase';
import { useAuth, useMyCouple } from './AppProvider';
import { isCouplePremium } from './paywallState';
import { loadGiftPrice, loadOfferings, type LoadedOfferings } from './purchases';
import { fallbackStatus, storeState, type ProStatus, type StoreState, parseProStatus } from './proLogic';
import { qk } from '../sync/realtime';

export async function fetchProStatus(): Promise<ProStatus> {
  const { data, error } = await supabase.rpc('get_pro_status');
  if (error) throw error;
  return parseProStatus(data);
}
export async function ackProCelebration(): Promise<void> {
  const { error } = await supabase.rpc('ack_pro_celebration');
  if (error) throw error;
}
/** Before buying couple_pro_gift_year: records when it should open and the note. Returns the intent id. */
export async function createGiftIntent(opensAt: Date, note: string): Promise<string> {
  const { data, error } = await supabase.rpc('create_gift_intent', { p_opens_at: opensAt.toISOString(), p_note: note });
  if (error) throw error;
  return data as string;
}

export type ProView = {
  /** Raw RPC status, or a synthesised one while loading/unavailable. */
  status: ProStatus;
  /** True once the RPC answered. While false, gates never block (the server enforces). */
  known: boolean;
  pro: boolean;
  free: ProStatus['free'];
  partnerName: string;
  isLoading: boolean;
  refetch: () => Promise<unknown>;
};

/** Farbeat Pro status for gating and display. Invalidated by the `pro_changed` broadcast. */
export function useProStatus(): ProView {
  const { session } = useAuth();
  const { data: pair } = useMyCouple();
  const coupleId = pair?.couple.id;
  const q = useQuery({
    queryKey: coupleId ? qk.proStatus(coupleId) : ['pro-status-off'],
    queryFn: fetchProStatus,
    enabled: !!session && !!coupleId,
    staleTime: 30_000,
    retry: 1,
  });
  const known = !!q.data;
  const status = q.data ?? fallbackStatus(isCouplePremium(pair?.couple));
  return { status, known, pro: status.pro, free: status.free, partnerName: pair?.partner?.display_name ?? 'your person', isLoading: q.isLoading, refetch: q.refetch };
}

export function useAckProCelebration() {
  const qc = useQueryClient();
  const { data: pair } = useMyCouple();
  return useCallback(async () => {
    try { await ackProCelebration(); } catch { /* shown once per session anyway */ }
    if (pair?.couple.id) void qc.invalidateQueries({ queryKey: qk.proStatus(pair.couple.id) });
  }, [qc, pair?.couple.id]);
}

// 'always': offline must end in "no prices", not pause for ever. loadX retries itself. Prices once received are kept.
const STORE_QUERY = { staleTime: 5 * 60_000, gcTime: Infinity, retry: false, networkMode: 'always', refetchOnReconnect: true } as const;
const NO_OFFERS: LoadedOfferings = { offers: {}, packages: {}, configured: false };

/** RevenueCat offerings mapped to plans; no plans while loading or when the store gave no price. */
export function useOfferings(): { loaded: LoadedOfferings; state: StoreState; retry: () => void } {
  const q = useQuery({ queryKey: ['rc-offerings'], queryFn: loadOfferings, ...STORE_QUERY });
  return { loaded: q.data ?? NO_OFFERS, state: storeState(!!q.data, q.isFetching, q.isError), retry: () => void q.refetch() };
}

export function useGiftPrice(): { price: string | null; state: StoreState; retry: () => void } {
  const q = useQuery({ queryKey: ['rc-gift-price'], queryFn: loadGiftPrice, ...STORE_QUERY });
  return { price: q.data ?? null, state: storeState(!!q.data, q.isFetching, q.isError), retry: () => void q.refetch() };
}

// ---- live moments: never show a paywall or Pro sheet while one is running (hold hands merged, ritual in progress)
let live = false;
const liveListeners = new Set<() => void>();
export function setLiveMoment(on: boolean) { if (live !== on) { live = on; liveListeners.forEach((l) => l()); } }
export const isLiveMoment = () => live;
export function useLiveMoment(on: boolean) { useEffect(() => { setLiveMoment(on); return () => setLiveMoment(false); }, [on]); }
export function useIsLive(): boolean {
  const [v, setV] = useState(live);
  useEffect(() => { const l = () => setV(live); liveListeners.add(l); return () => { liveListeners.delete(l); }; }, []);
  return v;
}
