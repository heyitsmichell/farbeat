import { useState } from 'react';
import { Alert } from 'react-native';
import { supabase } from '../../src/lib/supabase';
import { logOutPurchaser } from '../../src/lib/purchases';
import { Body, Button, H1, Screen } from '../../src/ui';

// Calls the `delete-account` Edge Function (doc 02 §6.4). Deletes your content; unpairs; shared timeline stays for 30 days for your partner.
export default function DeleteAccount() {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    const { error } = await supabase.functions.invoke('delete-account', { method: 'POST' });
    setBusy(false);
    if (error) return Alert.alert('Could not delete account', 'Please try again.');
    await logOutPurchaser();
    await supabase.auth.signOut();
  };
  const confirm = () => Alert.alert('Delete account?', 'This permanently deletes your account and the content you created. This cannot be undone.', [
    { text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: run },
  ]);
  return (
    <Screen>
      <H1>Delete account</H1>
      <Body muted>Your content is removed and you are unpaired. Your person keeps a 30-day read-only archive. Cancel any subscription in your store settings.</Body>
      <Button title="Delete my account" onPress={confirm} disabled={busy} />
    </Screen>
  );
}
