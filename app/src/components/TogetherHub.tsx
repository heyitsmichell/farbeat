// Together hub body (Together tab, and right pane of Today on wide windows, R15-14): call window, movie night, our soundtrack, study room, mission, ritual, touches, guess, sleep together, morning voice, doodles.
import { useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { FilmIcon, MicIcon, MoonIcon, MusicNoteIcon, PencilIcon, SparkleIcon, TouchIcon } from './icons';
import { useFocus, useSongs } from '../lib/phase1';
import { useAuth, useMyCouple } from '../lib/AppProvider';
import { useGameRounds } from '../lib/moments4bHooks';
import { useMyProfile, usePartnerOnline } from '../lib/phase2Hooks';
import { useCallProposals, useLatestRitual, useMyMission, usePartnerMission, useVoices, useWatchItems } from '../lib/togetherHooks';
import { hearsAtLine } from '../lib/stepD';
import { ritualLine, slotLabel, wakesAtLine } from '../lib/together';
import { callHeadline, callWindow } from '../lib/callWindow';
import { CallBars } from './CallBars';
import { Card, PressableScale, Reveal, StickerTile, TileIcon, TileText, type Pastel } from '../ui';
import { useUses24h } from '../lib/clockFormat';
import { useTheme } from '../theme/useTheme';
import palette from '../theme/palette.json';
import { fonts, spacing } from '../theme/tokens';
import { useT } from '../i18n';
import { buildGameSections, translatedGameNameKey } from '../lib/games';
import { useGameTally, useGames, useHideGameTally, useLadderToday, useMyGameId } from '../lib/gamesHooks';
import { tallyLine } from '../lib/games';
import { useListenQueue } from '../lib/listenHooks';
import { listenHubLine } from '../lib/listen';
import { DATE_NIGHTS_LIVE } from '../lib/dates';
import { DateNightsTile } from './dates/Entries';
import { LittleVideosTile } from './video/Entries';

export function TogetherHub() {
  const { c, mode } = useTheme();
  const t = useT();
  const router = useRouter();
  const { data: pair } = useMyCouple();
  const { data: me } = useMyProfile();
  const online = usePartnerOnline();
  const game = useGameRounds();
  const { session } = useAuth();
  const { board } = useCallProposals();
  const { items: watch } = useWatchItems();
  const { ritual } = useLatestRitual();
  const { data: myMission } = useMyMission();
  const { data: partnerMission } = usePartnerMission();
  const use24 = useUses24h();
  const { songs } = useSongs();
  const listenQueue = useListenQueue();
  const focus = useFocus(30_000);
  const voices = useVoices();
  const myGameId = useMyGameId();
  const games = useGames();
  const ladder = useLadderToday();
  const tally = useGameTally();
  const hideTally = useHideGameTally();
  const [now, setNow] = useState(new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 60_000); return () => clearInterval(t); }, []);

  const partner = pair?.partner;
  const name = partner?.display_name ?? 'Your person';
  const myTz = me?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  const w = callWindow(now, { tz: myTz, sleepStart: me?.sleep_start, sleepEnd: me?.sleep_end }, { tz: partner?.timezone ?? 'UTC', sleepStart: partner?.sleep_start, sleepEnd: partner?.sleep_end });
  const headline = callHeadline(w, use24);
  const gameLine = game.theirs ? t('games.guessAsked', { name: partner?.display_name ?? t('games.partnerTheyCap') }) : game.mine ? t('games.waiting', { name: partner?.display_name ?? t('games.partnerThem') }) : t('games.hubDefault');
  const callLine = board.incoming ? `${name} asked for ${slotLabel(now, new Date(board.incoming.at), myTz, use24)}. Tap to answer`
    : board.mine ? `Waiting for ${name} to answer: ${slotLabel(now, new Date(board.mine.at), myTz, use24)}`
    : board.accepted ? `Call set: ${slotLabel(now, new Date(board.accepted.at), myTz, use24)}` : null;
  const tonight = watch.find((i) => i.status === 'watching') ?? watch.find((i) => i.status === 'queued');
  const movieLine = online ? (tonight ? `${name} is here. Press play on ${tonight.title}` : `${name} is here. Pick something`) : (tonight ? `Tonight: ${tonight.title}` : 'Press play together');
  const missionLine = myMission?.done_at ? `done. ${name} will know` : partnerMission?.done_at ? `${name} finished theirs` : partnerMission?.assigned ? `${name} has one too` : 'something they’ll find later…';
  const open = ritual && !ritual.ended_at && Date.now() - Date.parse(ritual.started_at) < 6 * 3_600_000 ? ritual : null;
  const ritualText = ritualLine(open, session?.user.id, name);
  const newSong = songs.find((s) => s.recipient_id === session?.user.id && !s.opened_at && !s.later_at);
  const songLine = newSong ? `${name} sent you a song` : songs.length ? `${songs.length} ${songs.length === 1 ? 'song' : 'songs'} so far` : `Send ${name} a song`;
  const theirFocus = focus.theirs;
  const focusLeft = theirFocus ? Math.max(1, Math.ceil((Date.parse(theirFocus.ends_at) - focus.now) / 60_000)) : 0;
  // R15-48: a voice I queued that has not played yet
  const myVoice = (voices.data ?? []).find((v) => v.sender_id === session?.user.id && !v.released_at && !v.superseded_at);
  const voiceTitle = myVoice ? 'Your voice is waiting' : 'Leave a morning voice';
  const voiceLine = myVoice ? hearsAtLine(name, myVoice.deliver_after, now, partner?.timezone ?? 'UTC', use24, true) : (wakesAtLine(name, partner?.sleep_end, use24) ?? `A few words for ${name} to wake up to`);
  const focusLine = focus.mine ? 'You are focusing' : theirFocus ? `${name} is focusing. ${focusLeft} min left` : 'Focus side by side';
  const sections = buildGameSections(games.data ?? [], myGameId ?? '', new Set((games.data ?? []).filter((g) => g.kind === 'remember' && g.state.answered?.includes(myGameId ?? '')).map((g) => g.id)), ladder.data ?? null);
  const topGame = sections.yourTurn[0];
  const playLine = topGame ? t('games.hubYourTurn', { game: t(`games.${translatedGameNameKey(topGame.kind)}` as never) }) : sections.waiting.length ? t('games.hubWaiting', { count: sections.waiting.length, name: partner?.display_name ?? t('games.partnerThem') }) : t('games.hubDefault');
  const tallyText = tallyLine(tally.data, myGameId ?? '', partner?.id ?? null, partner?.display_name ?? t('games.partnerThey'), hideTally);
  const listenLine = listenHubLine(listenQueue.data?.items.length ?? 0, false, null);

  const tile = (to: string, a11y: string, children: React.ReactNode, pastel: Pastel, style: object = {}, tilt = 0) => (
    <PressableScale onPress={() => router.push(to as Href)} haptic accessibilityLabel={a11y} accessibilityRole="link" containerStyle={{ flex: 1, transform: tilt ? [{ rotate: `${tilt}deg` }] : undefined }}>
      <StickerTile pastel={pastel} style={style}>{children}</StickerTile>
    </PressableScale>
  );
  const dashed = { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingHorizontal: spacing.lg, paddingVertical: 12, backgroundColor: c.surface, borderRadius: 22, borderWidth: 1.5, borderStyle: 'dashed', borderColor: c.border } as const;

  return (
    <ScrollView contentContainerStyle={{ paddingHorizontal: spacing.lg, paddingBottom: spacing.xl }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', paddingTop: spacing.lg, paddingBottom: spacing.sm }}>
          <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 34, color: c.text }}>Together</Text>
          {online ? (
            <View accessible accessibilityLabel={`${name} is here now`} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: c.mintTint, borderRadius: 999, paddingHorizontal: 12, minHeight: 32 }}>
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c.onMint }} />
              <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: c.onMint }}>{`${name} is here now`}</Text>
            </View>
          ) : null}
        </View>

        <Reveal index={0}>
          <PressableScale onPress={() => router.push('/call' as Href)} accessibilityRole="link" accessibilityLabel={`Good time to call today. ${headline}. ${callLine ?? ''} Plan it`}>
            <Card style={{ gap: spacing.sm, marginBottom: 0 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', minHeight: 20 }}>
                <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: c.textMuted }}>Good time to call today</Text>
                <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: c.link }}>Plan it</Text>
              </View>
              <Text style={{ fontFamily: fonts.bold, fontSize: 20, color: c.text }}>
                {headline}{w.best ? <Text style={{ fontFamily: fonts.medium, fontSize: 15, color: c.textMuted }}>{'  yours'}</Text> : null}
              </Text>
              <CallBars w={w} />
              {callLine ? <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: board.incoming ? c.link : c.textMuted }}>{callLine}</Text> : null}
            </Card>
          </PressableScale>
        </Reveal>

        <Reveal index={1}>
          <View style={{ gap: 12, marginTop: spacing.md }}>
            {DATE_NIGHTS_LIVE ? <DateNightsTile now={now} /> : null}
            {tile('/listen', `${t('listen.hubTitle')}. ${t(listenLine.key as never, listenLine.params)}`, (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: spacing.lg, paddingVertical: spacing.md }}>
                <TileIcon icon={MusicNoteIcon} size={34} />
                <View style={{ flex: 1 }}><TileText style={{ fontFamily: fonts.bold, fontSize: 17 }}>{t('listen.hubTitle')}</TileText><TileText style={{ fontFamily: fonts.medium, fontSize: 13 }}>{t(listenLine.key as never, listenLine.params)}</TileText></View>
              </View>
            ), 'lavender', { minHeight: 72 })}
            {tile('/games', `${t('games.title')}. ${playLine}`, (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: spacing.lg, paddingVertical: spacing.md }}>
                <TileIcon icon={SparkleIcon} size={34} />
                <View style={{ flex: 1 }}><TileText style={{ fontFamily: fonts.bold, fontSize: 17 }}>{t('games.title')}</TileText><TileText style={{ fontFamily: fonts.medium, fontSize: 13 }}>{playLine}</TileText>{tallyText ? <TileText style={{ fontFamily: fonts.medium, fontSize: 12 }}>{t(tallyText.key, tallyText.params)}</TileText> : null}</View>
              </View>
            ), 'blush', { minHeight: 72 })}
            <PressableScale onPress={() => router.push('/watch' as Href)} haptic accessibilityLabel={`Movie night. ${movieLine}`} accessibilityRole="link">
              <StickerTile pastel="sky" style={{ minHeight: 72, flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: spacing.lg, paddingVertical: spacing.md }}>
                <TileIcon icon={FilmIcon} size={40} />
                <View style={{ flex: 1 }}>
                  <TileText style={{ fontFamily: fonts.bold, fontSize: 17 }}>Movie night</TileText>
                  <TileText style={{ fontFamily: fonts.medium, fontSize: 13 }}>{movieLine}</TileText>
                </View>
              </StickerTile>
            </PressableScale>

            <LittleVideosTile />

            <View style={{ flexDirection: 'row', gap: 12 }}>
              {tile('/soundtrack', `Our soundtrack. ${songLine}`, (
                <View style={{ gap: 6, padding: 14 }}>
                  <TileIcon icon={MusicNoteIcon} size={28} />
                  <TileText style={{ fontFamily: fonts.bold, fontSize: 16 }}>Our soundtrack</TileText>
                  <TileText style={newSong ? { fontFamily: fonts.hand, fontSize: 20, lineHeight: 22 } : { fontFamily: fonts.medium, fontSize: 13 }}>{songLine}</TileText>
                </View>
              ), 'lavender', {}, 0.8)}
              {tile('/study-room', `Study room. ${focusLine}`, (
                <View style={{ gap: 6, padding: 14 }}>
                  <TileIcon icon={SparkleIcon} size={28} />
                  <TileText style={{ fontFamily: fonts.bold, fontSize: 16 }}>Study room</TileText>
                  <TileText style={{ fontFamily: fonts.medium, fontSize: 13 }}>{focusLine}</TileText>
                </View>
              ), 'mint')}
            </View>

            <View style={{ flexDirection: 'row', gap: 12 }}>
              {tile('/missions', 'Secret mission', (
                <View style={{ gap: 6, padding: 14 }}>
                  <TileText style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 0.8 }}>THIS WEEK</TileText>
                  <TileText style={{ fontFamily: fonts.bold, fontSize: 16 }}>Secret mission</TileText>
                  <TileText style={{ fontFamily: fonts.hand, fontSize: 20, lineHeight: 22 }}>{missionLine}</TileText>
                </View>
              ), 'blush', {}, -0.8)}
              {tile('/ritual', `Same time. ${ritualText}`, (
                <View style={{ gap: 6, padding: 14 }}>
                  <TileIcon icon={MoonIcon} size={30} />
                  <TileText style={{ fontFamily: fonts.bold, fontSize: 16 }}>Same time</TileText>
                  <TileText style={{ fontFamily: fonts.medium, fontSize: 13 }}>{ritualText}</TileText>
                </View>
              ), 'butter')}
            </View>

            <View style={{ flexDirection: 'row', gap: 12 }}>
              <View style={{ flex: 1, gap: 12 }}>
                {tile('/touches', 'Touches. Your own little signals', <View style={{ padding: 14, gap: 4 }}><TileIcon icon={TouchIcon} size={26} /><TileText style={{ fontFamily: fonts.bold, fontSize: 15 }}>Touches</TileText><TileText style={{ fontFamily: fonts.medium, fontSize: 12 }}>Your own little signals</TileText></View>, 'mint', { minHeight: 48 })}
                {tile(game.theirs ? '/guess' : '/games', game.theirs ? `Guess my answer. ${gameLine}` : 'Guess my answer', (
                  <View style={{ padding: 14 }}>
                    <TileText style={{ fontFamily: fonts.bold, fontSize: 15 }}>Guess my answer</TileText>
                    <TileText style={{ fontFamily: fonts.medium, fontSize: 12 }}>{gameLine}</TileText>
                  </View>
                ), 'lavender', { minHeight: 48 })}
              </View>
              <PressableScale onPress={() => router.push('/sleep-together' as Href)} haptic accessibilityLabel="Fall asleep together" accessibilityRole="link" containerStyle={{ flex: 1 }} style={{ flex: 1 }}>
                <View style={{ flex: 1, backgroundColor: mode === 'oled' ? 'transparent' : palette.dark.surface, borderRadius: 20, borderWidth: mode === 'oled' ? 1.5 : 3, borderColor: mode === 'light' ? c.edgeSoft : mode === 'oled' ? palette.dark.tileInkLavender : c.border, padding: 14, justifyContent: 'space-between', minHeight: 120 }}>
                  <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: fonts.display, fontSize: 18, lineHeight: 22, color: palette.dark.text }}>Fall asleep together</Text>
                  <Text style={{ fontFamily: fonts.semibold, fontSize: 12, color: palette.dark.textMuted }}>tonight, both screens dim</Text>
                </View>
              </PressableScale>
            </View>
          </View>
        </Reveal>

        <Reveal index={2}>
          <PressableScale onPress={() => router.push('/voice' as Href)} accessibilityRole="link" accessibilityLabel={`${voiceTitle}. ${voiceLine}`} containerStyle={{ marginTop: 12 }}>
            <View style={dashed}>
              <MicIcon size={28} color={c.link} strokeWidth={2} />
              <View style={{ flex: 1 }}>
                <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.text }}>{voiceTitle}</Text>
                <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: c.textMuted }}>{voiceLine}</Text>
              </View>
            </View>
          </PressableScale>
        </Reveal>

        <Reveal index={3}>
          <PressableScale onPress={() => router.push('/draw-together' as Href)} accessibilityRole="link" accessibilityLabel={`Draw together. ${online ? `${name} is here. Draw on one page, live` : 'Draw on one page, live'}`} containerStyle={{ marginTop: 12 }}>
            <View style={dashed}>
              <PencilIcon size={28} color={c.link} strokeWidth={2} />
              <View style={{ flex: 1 }}>
                <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.text }}>Draw together</Text>
                <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: c.textMuted }}>{online ? `${name} is here. Draw on one page, live` : 'Draw on one page, live'}</Text>
              </View>
            </View>
          </PressableScale>
          <PressableScale onPress={() => router.push('/doodle' as Href)} accessibilityRole="link" accessibilityLabel={`Draw for ${name}`} containerStyle={{ marginTop: 12 }}>
            <View style={dashed}>
              <PencilIcon size={28} color={c.link} strokeWidth={2} />
              <View style={{ flex: 1 }}>
                <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.text }}>{`Draw for ${name}`}</Text>
                <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: c.textMuted }}>A little drawing, just for them</Text>
              </View>
            </View>
          </PressableScale>
        </Reveal>
    </ScrollView>
  );
}
