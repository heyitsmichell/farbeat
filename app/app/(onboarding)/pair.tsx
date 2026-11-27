import { useState } from 'react';
import { Share, TextInput } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { createInvite, joinByCode } from '../../src/lib/data';
import { friendlyError, normalizeInviteCode } from '../../src/lib/errors';
import { Body, Button, Card, H1, Screen } from '../../src/ui';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, radii, spacing, type } from '../../src/theme/tokens';

export default function Pair() {
  const { c } = useTheme();
  const qc = useQueryClient();
  const [invite, setInvite] = useState<{ code: string; expires: string } | null>(null);
  const [code, setCode] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const make = async () => {
    setErr(null); setBusy(true);
    try { const r = await createInvite(); setInvite({ code: r.invite_code, expires: r.invite_expires_at }); }
    catch (e) { setErr(friendlyError(e)); } finally { setBusy(false); }
  };
  const join = async () => {
    setErr(null); setBusy(true);
    try { await joinByCode(code); await qc.invalidateQueries({ queryKey: ['my-couple'] }); }
    catch (e) { setErr(friendlyError(e)); } finally { setBusy(false); }
  };

  return (
    <Screen>
      <H1>Pair up</H1>
      <Card>
        <Body>Invite your person</Body>
        {invite ? (
          <>
            <Body style={{ ...type.h1, letterSpacing: 6, marginVertical: spacing.md }}>{invite.code}</Body>
            <Body muted>Expires {new Date(invite.expires).toLocaleString()}</Body>
            <Button title="Share link" onPress={() => Share.share({ message: `Join me: https://example.com/i/${invite.code}` })} />
          </>
        ) : <Button title="Create invite code" onPress={make} disabled={busy} />}
      </Card>
      <Card>
        <Body>Have a code?</Body>
        <TextInput
          value={code} onChangeText={(t) => setCode(normalizeInviteCode(t))} autoCapitalize="characters" maxLength={6}
          placeholder="ABC234" placeholderTextColor={c.textMuted} accessibilityLabel="Invite code"
          style={{ backgroundColor: c.surfaceAlt, color: c.text, borderRadius: radii.md, padding: spacing.md, fontSize: 24, letterSpacing: 4, fontFamily: fonts.bold, marginVertical: spacing.md }} />
        <Button title="Join" onPress={join} disabled={busy || code.length !== 6} />
      </Card>
      {err && <Body style={{ color: c.warning }} >{err}</Body>}
    </Screen>
  );
}
