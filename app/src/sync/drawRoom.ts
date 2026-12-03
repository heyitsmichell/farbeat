// Draw together: its own private Realtime topic `draw:{couple}` (0030). Clients broadcast strokes and track presence here;
// the server-owned `couple:{id}` topic stays read-only for clients. The topic only admits members while a room is open
// (start_live_draw), so join after the RPC succeeds.
import { supabase } from '../lib/supabase';
import { parseDrawMsg, type DrawMsg } from '../lib/drawLive';

export type DrawRoom = { send: (m: DrawMsg) => void; leave: () => void };

export function joinDrawRoom(
  coupleId: string, userId: string,
  on: { msg: (m: DrawMsg) => void; partnerHere: (here: boolean) => void; joined?: () => void; failed?: () => void },
): DrawRoom {
  supabase.realtime.setAuth().catch(() => {});
  const ch = supabase.channel(`draw:${coupleId}`, { config: { private: true, broadcast: { self: false }, presence: { key: userId } } });
  let ready = false;
  ch.on('broadcast', { event: 'draw' }, ({ payload }) => {
    const m = parseDrawMsg(payload);
    if (m && m.by !== userId) on.msg(m);
  });
  ch.on('presence', { event: 'sync' }, () => {
    const st = ch.presenceState() as Record<string, unknown[]>;
    on.partnerHere(Object.keys(st).some((k) => k !== userId));
  });
  ch.subscribe((status: string) => {
    if (status === 'SUBSCRIBED') {
      ready = true;
      void ch.track({ drawing: true }).catch(() => {});
      on.joined?.();
    } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
      on.failed?.();
    }
  });
  return {
    send: (m) => { if (ready) void ch.send({ type: 'broadcast', event: 'draw', payload: m }).catch(() => {}); },
    leave: () => { ready = false; void ch.untrack().catch(() => {}); void supabase.removeChannel(ch); },
  };
}
