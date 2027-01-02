// Test Bo in the listening room: the same live channel and messages as the app (app/src/lib/listenApi.ts, app/app/listen).
// Reads commands from stdin: ready, here, leave. Prints what it sees. Needs SUPA_URL, SUPA_KEY, BOT_TOKEN, BOT_COUPLE.
import { createClient } from '@supabase/supabase-js';
import readline from 'node:readline';
const { SUPA_URL, SUPA_KEY, BOT_TOKEN, BOT_COUPLE } = process.env;
const supabase = createClient(SUPA_URL, SUPA_KEY, { global: { headers: { Authorization: `Bearer ${BOT_TOKEN}` } }, auth: { persistSession: false, autoRefreshToken: false } });
await supabase.realtime.setAuth(BOT_TOKEN);
const me = JSON.parse(Buffer.from(BOT_TOKEN.split('.')[1], 'base64url')).sub;
const rpc = async (f, a) => { const { data, error } = await supabase.rpc(f, a); if (error) throw new Error(`${f}: ${error.message}`); return data; };
const say = (m) => console.log(`BOT ${m}`);
const session = (await rpc('start_listen', { p_notify: false })).session_id;
const offset = (await rpc('listen_clock')) - Date.now();
let mine = 'here', started = false, left = false, first;
const channel = supabase.channel(`listen:${BOT_COUPLE}`, { config: { private: true, broadcast: { ack: true }, presence: { key: me } } });
const other = () => Object.entries(channel.presenceState()).find(([k]) => k !== me);
async function maybeStart() { // the one with the smaller id starts, as in the app
  const [id, metas] = other() ?? []; const theirs = metas?.at(-1)?.state;
  say(`sees partner ${theirs ?? 'gone'}`);
  if (started && (!theirs || theirs === 'away')) left = true; // they left the room: a resume follows once both are ready again
  if (started && left && mine === 'ready' && theirs === 'ready') {
    left = false; if (me >= id || !first) return;
    const at = Date.now() + offset;
    say(`resume sent: ${await channel.send({ type: 'broadcast', event: 'ctl', payload: { ...first, action: 'play', positionMs: 5000, at, sentAt: at, by: me } })}`); return;
  }
  if (mine !== 'ready' || theirs !== 'ready' || started || me >= id) return;
  started = true;
  const { data } = await supabase.from('listen_queue').select('id,video_id').eq('couple_id', BOT_COUPLE).order('position').limit(1);
  const at = Date.now() + offset;
  const payload = { action: 'start', queueId: data[0].id, videoId: data[0].video_id, positionMs: 0, playing: true, at: at + 3000, by: me, sessionId: session, sentAt: at };
  first = payload;
  say(`start sent: ${await channel.send({ type: 'broadcast', event: 'ctl', payload })}`);
}
channel.on('presence', { event: 'sync' }, () => void maybeStart().catch((e) => say(`error ${e.message}`)));
channel.on('broadcast', { event: 'ctl' }, (m) => { if (m.payload?.action === 'start') { started = true; first = m.payload; } say(`got ctl ${m.payload?.action}`); });
channel.subscribe(async (s) => { say(`channel ${s}`); if (s === 'SUBSCRIBED') await channel.track({ state: mine }); });
readline.createInterface({ input: process.stdin }).on('line', async (c) => {
  if (c === 'leave') { await channel.untrack(); await supabase.removeAllChannels(); process.exit(0); }
  mine = c; say(`says ${c}: ${await channel.track({ state: c })}`); await maybeStart();
});
