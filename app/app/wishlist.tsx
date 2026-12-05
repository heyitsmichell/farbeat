// Things they like: sizes, "always a yes", ideal date and gift ideas. Two tabs: the partner's (read-only, claim gifts) and mine (edit).
import { useEffect, useRef, useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { KeyboardAvoid, scrollToEndWhenKeyboardUp } from '../src/components/KeyboardAvoid';
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react-native';
import { useAuth, useMyCouple } from '../src/lib/AppProvider';
import { useLikesProfiles, useSaveLikes, useWishActions, useWishes } from '../src/lib/togetherHooks';
import { friendlyError } from '../src/lib/errors';
import { BackRow } from '../src/components/PlaceholderScreen';
import { Body, Caption, H1, PressableScale, Screen } from '../src/ui';
import { useTheme } from '../src/theme/useTheme';
import { fonts, radii, spacing } from '../src/theme/tokens';

const MAX_SIZES = 12;
type Prof = { sizes: Record<string, string>; always_yes: string | null; ideal_date: string | null };

function Field({ label, value, onChange, placeholder, max = 200, multiline, style, onFocus }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; max?: number; multiline?: boolean; style?: object; onFocus?: () => void }) {
  const { c } = useTheme();
  return (
    <TextInput accessibilityLabel={label} value={value} onChangeText={onChange} placeholder={placeholder} placeholderTextColor={c.textMuted} maxLength={max} multiline={multiline} onFocus={onFocus}
      style={[{ minHeight: 44, borderRadius: radii.input, borderWidth: 1.5, borderColor: c.border, backgroundColor: c.surface, color: c.text, fontFamily: fonts.medium, fontSize: 15, paddingHorizontal: 12, paddingVertical: 8 }, style]} />
  );
}

function Small({ icon: Icon, label, onPress }: { icon: typeof X; label: string; onPress: () => void }) {
  const { c } = useTheme();
  return (
    <PressableScale onPress={onPress} accessibilityLabel={label} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
      <Icon size={18} color={c.textMuted} strokeWidth={2.4} />
    </PressableScale>
  );
}

export default function Wishlist() {
  const { c, mode } = useTheme();
  const { session } = useAuth();
  const { data: pair } = useMyCouple();
  const partner = pair?.partner;
  const name = partner?.display_name ?? 'Your person';
  const [tab, setTab] = useState<'theirs' | 'mine'>('theirs');
  const me = session?.user.id;
  const profiles = useLikesProfiles();
  const mineProfile = profiles.data?.find((p) => p.user_id === me);
  const theirProfile = profiles.data?.find((p) => p.user_id === partner?.id);
  const edge = c.edgeSoft;
  // R15-36: the gift-idea field is last on the page; on Android the scroll-to-focus runs before the keyboard padding lands,
  // leaving it under the keyboard. Scroll to the end once the keyboard is up.
  const scroller = useRef<any>(null);
  const toEnd = scrollToEndWhenKeyboardUp(scroller);

  const tabBtn = (id: 'theirs' | 'mine', label: string) => {
    const on = tab === id;
    return (
      <PressableScale key={id} onPress={() => setTab(id)} accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{ selected: on }} style={{ minHeight: 44, minWidth: 64, paddingHorizontal: 16, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? c.glow : 'transparent' }}>
        <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: on ? c.link : c.textMuted }}>{label}</Text>
      </PressableScale>
    );
  };

  return (
    <Screen>
      <KeyboardAvoid style={{ flex: 1 }} behavior="padding">
        <ScrollView ref={scroller} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 14, paddingBottom: spacing.xxl }} showsVerticalScrollIndicator={false}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <BackRow />
            <View accessibilityRole="tablist" accessibilityLabel="Whose list" style={{ flexDirection: 'row', backgroundColor: c.surface, borderWidth: 1.5, borderColor: c.border, borderRadius: radii.pill, padding: 3 }}>
              {tabBtn('theirs', name)}{tabBtn('mine', 'Mine')}
            </View>
          </View>
          <H1 style={{ marginBottom: 0 }}>{tab === 'theirs' ? `Things ${name} likes` : 'Things I like'}</H1>
          {tab === 'theirs'
            ? <Theirs name={name} ownerId={partner?.id} profile={theirProfile} edge={edge} loading={profiles.isLoading} />
            : <Mine ownerId={me} profile={mineProfile} loading={profiles.isLoading} name={name} onFieldFocus={toEnd} />}
        </ScrollView>
      </KeyboardAvoid>
    </Screen>
  );
}

function Theirs({ name, ownerId, profile, edge, loading }: { name: string; ownerId?: string; profile?: Prof; edge: string; loading: boolean }) {
  const { c } = useTheme();
  const wishes = useWishes(ownerId);
  const act = useWishActions();
  const [err, setErr] = useState<string | null>(null);
  const sizes = Object.entries(profile?.sizes ?? {});
  const items = wishes.data ?? [];
  const empty = !loading && sizes.length === 0 && !profile?.always_yes && !profile?.ideal_date && items.length === 0;
  const toggle = (id: string, on: boolean) => { setErr(null); act.claim(id, on).catch((e) => setErr(friendlyError(e))); };
  return (
    <>
      {empty ? <Body muted>{`${name} hasn’t added anything yet. A nudge might help.`}</Body> : null}
      {sizes.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {sizes.map(([k, v]) => (
            <View key={k} accessible accessibilityLabel={`${k}: ${v}`} style={{ minWidth: '30%', flexGrow: 1, backgroundColor: c.surface, borderWidth: 1.5, borderColor: c.border, borderRadius: 16, padding: 10, alignItems: 'center' }}>
              <Text style={{ fontFamily: fonts.bold, fontSize: 11, color: c.textMuted }}>{k.toUpperCase()}</Text>
              <Text style={{ fontFamily: fonts.bold, fontSize: 18, color: c.text }}>{v}</Text>
            </View>
          ))}
        </View>
      ) : null}
      {profile?.always_yes ? (
        <View accessible style={{ backgroundColor: c.butterTint, borderWidth: 3, borderColor: edge, borderRadius: 22, padding: 14, transform: [{ rotate: '0.6deg' }] }}>
          <Text style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 0.8, color: c.onButter }}>ALWAYS A YES</Text>
          <Text style={{ fontFamily: fonts.hand, fontSize: 24, lineHeight: 28, color: c.text }}>{profile.always_yes}</Text>
        </View>
      ) : null}
      {items.length ? (
        <View style={{ gap: 8 }}>
          <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: c.textMuted }}>Gift ideas</Text>
          {items.map((w) => (
            <View key={w.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: c.surface, borderWidth: 1.5, borderColor: c.border, borderRadius: 16, paddingVertical: 8, paddingLeft: 12, paddingRight: 8, minHeight: 56 }}>
              <Text style={{ flex: 1, fontFamily: fonts.semibold, fontSize: 15, color: c.text }}>{w.text}</Text>
              {w.claimed_by_me ? (
                <PressableScale onPress={() => toggle(w.id, false)} disabled={act.busy} accessibilityLabel={`${w.text}: you’re on it. Tap to undo`} style={{ minHeight: 44, paddingHorizontal: 12, borderRadius: radii.pill, backgroundColor: c.mintTint, justifyContent: 'center' }}>
                  <Text style={{ fontFamily: fonts.bold, fontSize: 12, color: c.onMint }}>you’re on it</Text>
                </PressableScale>
              ) : (
                <PressableScale onPress={() => toggle(w.id, true)} disabled={act.busy} accessibilityLabel={`I’ll get this: ${w.text}`} style={{ minHeight: 44, paddingHorizontal: 12, borderRadius: radii.pill, borderWidth: 2, borderColor: c.border, justifyContent: 'center' }}>
                  <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: c.link }}>I’ll get this</Text>
                </PressableScale>
              )}
            </View>
          ))}
          <Caption>{`${name} never sees what you claim.`}</Caption>
          {err ? <Body style={{ color: c.warning }}>{err}</Body> : null}
        </View>
      ) : null}
      {profile?.ideal_date ? (
        <View accessible style={{ backgroundColor: c.lavenderTint, borderWidth: 3, borderColor: edge, borderRadius: 22, padding: 14 }}>
          <Text style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 0.8, color: c.onLavender }}>THEIR IDEAL DATE</Text>
          <Text style={{ fontFamily: fonts.hand, fontSize: 24, lineHeight: 28, color: c.text }}>{profile.ideal_date}</Text>
        </View>
      ) : null}
    </>
  );
}

function Mine({ ownerId, profile, loading, name, onFieldFocus }: { ownerId?: string; profile?: Prof; loading: boolean; name: string; onFieldFocus?: () => void }) {
  const { c } = useTheme();
  const save = useSaveLikes();
  const wishes = useWishes(ownerId);
  const act = useWishActions();
  const [sizes, setSizes] = useState<Record<string, string>>({});
  const [yes, setYes] = useState('');
  const [date, setDate] = useState('');
  const [k, setK] = useState('');
  const [v, setV] = useState('');
  const [dirty, setDirty] = useState(false);
  const [saved, setSaved] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  useEffect(() => { if (!dirty) { setSizes(profile?.sizes ?? {}); setYes(profile?.always_yes ?? ''); setDate(profile?.ideal_date ?? ''); } }, [profile, dirty]);
  const touch = () => { setDirty(true); setSaved(false); };
  const keys = Object.keys(sizes);
  const addSize = () => {
    const kk = k.trim(); const vv = v.trim();
    if (!kk || !vv || (!(kk in sizes) && keys.length >= MAX_SIZES)) return;
    setSizes({ ...sizes, [kk]: vv }); setK(''); setV(''); touch();
  };
  const run = (p: Promise<unknown>, after?: () => void) => { setErr(null); p.then(after).catch((e) => setErr(friendlyError(e))); };
  const doSave = () => run(save.save({ sizes, alwaysYes: yes.trim(), idealDate: date.trim() }), () => { setDirty(false); setSaved(true); });
  const items = wishes.data ?? [];

  return (
    <>
      <Body muted>{`${name} can see this list. It helps with gifts and dates.`}</Body>
      <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: c.textMuted }}>Sizes</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {keys.map((key) => (
          <PressableScale key={key} onPress={() => { const n = { ...sizes }; delete n[key]; setSizes(n); touch(); }} accessibilityLabel={`${key} ${sizes[key]}. Remove`}
            style={{ minHeight: 44, paddingLeft: 14, paddingRight: 10, borderRadius: radii.chip, backgroundColor: c.surface, borderWidth: 1.5, borderColor: c.border, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: c.text }}>{`${key} ${sizes[key]}`}</Text>
            <X size={14} color={c.textMuted} strokeWidth={2.6} />
          </PressableScale>
        ))}
      </View>
      {keys.length < MAX_SIZES ? (
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
          <Field label="Size name, like Shoes" value={k} onChange={setK} placeholder="Shoes" max={20} style={{ flex: 1 }} />
          <Field label="Size value, like EU 38" value={v} onChange={setV} placeholder="EU 38" max={20} style={{ flex: 1 }} />
          <Small icon={Plus} label="Add size" onPress={addSize} />
        </View>
      ) : <Caption>That’s the most sizes you can keep (12).</Caption>}

      <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: c.textMuted }}>Always a yes</Text>
      <Field label="Always a yes" value={yes} onChange={(t) => { setYes(t); touch(); }} placeholder="salted caramel anything, peonies…" multiline />
      <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: c.textMuted }}>My ideal date</Text>
      <Field label="My ideal date" value={date} onChange={(t) => { setDate(t); touch(); }} placeholder="market in the morning, a long lunch…" multiline />
      <PressableScale haptic onPress={doSave} disabled={!dirty || save.busy} accessibilityLabel="Save my list" style={{ minHeight: 48, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: c.primary, opacity: !dirty || save.busy ? 0.5 : 1 }}>
        <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.onPrimary }}>{saved && !dirty ? 'Saved' : 'Save'}</Text>
      </PressableScale>

      <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: c.textMuted, marginTop: 6 }}>Gift ideas</Text>
      {loading ? null : items.length === 0 ? <Caption>Nothing here yet. Add the small things you’d love.</Caption> : null}
      {items.map((w) => (
        <View key={w.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: c.surface, borderWidth: 1.5, borderColor: c.border, borderRadius: 16, paddingLeft: 12, paddingRight: 4, minHeight: 56 }}>
          {editing?.id === w.id ? (
            <>
              <Field label="Edit gift idea" value={editing.text} onChange={(t) => setEditing({ id: w.id, text: t })} max={140} style={{ flex: 1, borderWidth: 0 }} />
              <Small icon={Check} label="Save change" onPress={() => run(act.edit(w.id, editing.text), () => setEditing(null))} />
              <Small icon={X} label="Cancel" onPress={() => setEditing(null)} />
            </>
          ) : (
            <>
              <Text style={{ flex: 1, fontFamily: fonts.semibold, fontSize: 15, color: c.text }}>{w.text}</Text>
              <Small icon={Pencil} label={`Edit ${w.text}`} onPress={() => setEditing({ id: w.id, text: w.text })} />
              <Small icon={Trash2} label={`Remove ${w.text}`} onPress={() => run(act.remove(w.id))} />
            </>
          )}
        </View>
      ))}
      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
        <Field label="New gift idea" value={text} onChange={setText} placeholder="Film camera, any old one that works" max={140} style={{ flex: 1 }} onFocus={onFieldFocus} />
        <Small icon={Plus} label="Add gift idea" onPress={() => { const t = text.trim(); if (!t) return; if (items.some((w) => w.text.trim().toLowerCase() === t.toLowerCase())) { setErr('That one is already on the list.'); return; } run(act.add(t), () => setText('')); }} />
      </View>
      {err ? <Body style={{ color: c.warning }}>{err}</Body> : null}
    </>
  );
}
