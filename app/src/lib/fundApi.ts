import { supabase } from './supabase';
import { retryDroppedConnection } from './fundLogic';

export type Fund = {
  id: string; title: string; currency: string; percent: number; percent_only: boolean; can_show_amounts: boolean;
  reached_at: string | null; target_minor: number | null; total_minor: number | null;
};
export type FundEntry = { id: string; user_id: string; created_at: string; note: string | null; amount_minor: number | null; can_undo: boolean };
export type FundView = { fund: Fund | null; entries: FundEntry[] };
async function rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw error;
  return data as T;
}
export const getFund = () => rpc<FundView>('get_fund');
export const setFund = (input: { id: string; title: string | null; targetMinor: number | null; currency: string | null; percentOnly: boolean | null }) =>
  retryDroppedConnection(() => rpc<FundView>('set_fund', { p_id: input.id, p_title: input.title, p_target_minor: input.targetMinor, p_currency: input.currency, p_percent_only: input.percentOnly }));
export const deleteFund = (id: string) => retryDroppedConnection(() => rpc<FundView>('fund_delete', { p_id: id }));
export const addToFund = (id: string, amountMinor: number, note: string | null) => retryDroppedConnection(() => rpc<FundView>('fund_add', { p_id: id, p_amount_minor: amountMinor, p_note: note }));
export const undoFundEntry = (id: string) => rpc<FundView>('fund_undo', { p_id: id });
