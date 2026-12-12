import { useEffect, useRef, useState } from 'react';
import { Linking, Modal, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { KeyboardAvoid } from '../KeyboardAvoid';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { friendlyError } from '../../lib/errors';
import { sendJam } from '../../lib/listenApi';
import { useT } from '../../i18n';
import { haptics } from '../../theme/haptics';
import { fonts, radii, spacing } from '../../theme/tokens';
import { useTheme } from '../../theme/useTheme';
import { Button, H1 } from '../../ui';

const JAM_URL = /^(?:https:\/\/open\.spotify\.com\/(?:socialsession|jam)\/[A-Za-z0-9]+(?:[/?#][^\s]*)?|https:\/\/spotify\.link\/[A-Za-z0-9]+)$/;

export function JamSheet({ visible, partnerName, onClose }: { visible: boolean; partnerName: string | null; onClose: () => void }){
  const { c } = useTheme();
  const t = useT();
  const insets = useSafeAreaInsets();
  const name = partnerName?.trim() || t('listen.jam.partnerThem');
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestToken = useRef(0);
  const clipboardRequestToken = useRef(0);

  useEffect(() => {
    requestToken.current += 1;
    clipboardRequestToken.current += 1;
    if (visible) {
      setUrl('');
      setError(null);
      setBusy(false);
    } else {
      setBusy(false);
    }
    return () => {
      requestToken.current += 1;
      clipboardRequestToken.current += 1;
    };
  }, [visible]);

  const paste = async () => {
    const token = requestToken.current;
    const clipboardToken = ++clipboardRequestToken.current;
    setError(null);
    try {
      const Clipboard = require('expo-clipboard') as typeof import('expo-clipboard');
      const text = await Clipboard.getStringAsync();
      if (requestToken.current !== token || clipboardRequestToken.current !== clipboardToken) return;
      if (text) setUrl(text.slice(0, 300));
    } catch (reason) {
      if (requestToken.current === token && clipboardRequestToken.current === clipboardToken) setError(friendlyError(reason));
    }
  };

  const submit = async () => {
    const value = url.trim();
    if (!JAM_URL.test(value) || value.length > 300 || busy) {
      setError(t('listen.jam.invalid'));
      return;
    }
    const token = requestToken.current;
    setBusy(true);
    setError(null);
    try {
      await sendJam(value);
      if (requestToken.current !== token) return;
      haptics.vibeSent();
      onClose();
    } catch (reason) {
      if (requestToken.current !== token) return;
      haptics.gentleFailure();
      setError(friendlyError(reason));
    } finally {
      if (requestToken.current === token) setBusy(false);
    }
  };

  const openSpotify = async () => {
    const token = requestToken.current;
    try {
      await Linking.openURL('spotify:');
    } catch {
      if (requestToken.current !== token) return;
      try {
        await Linking.openURL('https://open.spotify.com');
      } catch (reason) {
        if (requestToken.current === token) setError(friendlyError(reason));
      }
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoid style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={{ flex: 1, justifyContent: 'flex-end' }}>
          <Pressable
            accessible={false}
            importantForAccessibility="no"
            onPress={onClose}
            style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(40,24,30,0.45)' }}
          />
          <View style={{ width: '100%', maxWidth: 640, maxHeight: '90%', alignSelf: 'center', backgroundColor: c.bg, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: spacing.lg, paddingBottom: Math.max(insets.bottom, spacing.xl), zIndex: 1 }}>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: spacing.md }}>
              <H1>{t('listen.jam.title')}</H1>
              <Text style={{ fontFamily: fonts.medium, fontSize: 15, lineHeight: 22, color: c.textMuted }}>{t('listen.jam.body')}</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                <TextInput
                  value={url}
                  onChangeText={(value) => { clipboardRequestToken.current += 1; setUrl(value.slice(0, 300)); setError(null); }}
                  placeholder={t('listen.jam.placeholder')}
                  placeholderTextColor={c.textMuted}
                  accessibilityLabel={t('listen.jam.placeholder')}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="url"
                  maxLength={300}
                  style={{ flex: 1, minHeight: 52, borderRadius: radii.input, borderWidth: 1.5, borderColor: c.border, backgroundColor: c.surface, color: c.text, fontFamily: fonts.medium, fontSize: 15, paddingHorizontal: spacing.md }}
                />
                <Button title={t('listen.jam.paste')} variant="ghost" onPress={() => void paste()} />
              </View>
              {error ? <Text accessibilityRole="alert" style={{ fontFamily: fonts.medium, fontSize: 14, color: c.warning }}>{error}</Text> : null}
              <Button title={busy ? t('listen.jam.sending') : t('listen.jam.sendJam', { name })} onPress={() => void submit()} disabled={busy || !url.trim()} />
              <Button title={t('listen.jam.openSpotify')} variant="ghost" onPress={() => void openSpotify()} />
              <Button title={t('listen.jam.close')} variant="ghost" onPress={onClose} />
            </ScrollView>
          </View>
        </View>
      </KeyboardAvoid>
    </Modal>
  );
}
