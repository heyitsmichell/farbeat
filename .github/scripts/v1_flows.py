#!/usr/bin/env python3
"""Version 1.0.0: what people do first, a lost connection (QA-P2-383), and what nobody had tested yet (HANDOFF 4).
Two couples: Test Cleo signs up in the app itself and pairs with Test Dan; Test Ada is paired with Test Bo through the API.
The other half of each couple acts through the API. Farbeat Pro for Cleo and Dan is switched on from the database side
when Test Dan's sleep_end ends in 1."""
import glob, threading, uuid
import v1_lib as L
from v1_lib import *

APP = os.environ['APP_FILE']
ONLY = os.environ.get('ONLY', '').split()
def part(n): 
    on = not ONLY or n in ONLY
    if on: note(f'--- {n}')
    return on
setup_screen()

def section(name):
    def go_on(f):
        if not part(name): return
        try: f()
        except Exception as e:
            import traceback; traceback.print_exc(); ok(False, f'{name}: the test itself stopped ({type(e).__name__})')
    return go_on
@section('first-use')
def _():
    launch(); popups(); wait('Get started', 40); shot('01-welcome')
    tap('Get started'); ok(wait('Create your space', 40), 'the sign-up page opens'); shot('02-sign-up')
    tap('Continue with email'); ok(wait('Create your account', 15), 'the page for a new account opens')
    ok(fill('Email address', EMAIL['c']), 'the e-mail goes in')
    if not AND:  # iOS offers a strong password of its own for a new account; the person may type one instead
        tap('Password'); time.sleep(3); shot('02b-password-box', 1)
        typed = False
        for i in range(4):
            time.sleep(6); tap_at(.907 * W, .58 * H); time.sleep(2.5); typ(PW['c'][:3]); time.sleep(1); n = len(field_value('Password'))
            note(f'closed the offer, try {i + 1}: {n} of 3 characters in the box'); shot(f'02c-offer-closed-{i + 1}', 0, words=False)
            if n == 3: typ(PW['c'][3:]); time.sleep(1); typed = len(field_value('Password')) == len(PW['c']); break
            run('idb', 'ui', 'key-sequence', '--udid', UDID, *(['42'] * 6))
    else: typed = fill('Password', PW['c'], secret=True)
    ok(typed, 'a password of one\'s own goes in'); shot('03-new-account', words=False); key_return()
    if not AND: time.sleep(8); save_password_sheet()  # iOS asks to save the password, over the code page
    made = wait('Check your email', 60 if not AND else 100)
    if not made and not AND and tap('Create account', must=False): note('pressed Create account'); made = wait('Check your email', 60)
    ok(made, 'the account is made and the code page opens'); shot('04-code', words=False)
    if not made:
        note('making Cleo through the API, so that the rest can still be tested')
        r = subprocess.run(['curl', '-sS', '-X', 'POST', f'{URL}/auth/v1/signup', '-H', f'apikey: {KEY}', '-H', 'content-type: application/json', '--data-binary', '@-'], input=__import__('json').dumps({'email': EMAIL['c'], 'password': PW['c']}), capture_output=True, text=True); note(f'answer has an id: {chr(34) + "id" + chr(34) in r.stdout}')
    tap('6-digit code', must=False); typ('000000'); ok(wait('.*(code).*(right|match|expired|work|again).*|.*(wrong|didn.t|doesn.t|expired).*', 25), 'a wrong code is refused with a message'); shot('05-wrong-code', words=False)
    if 'sign-up' in ONLY: return
    note('waiting for Cleo and Dan to be confirmed')
    def can(w):
        try: return bool(token(w))
        except Exception: return False
    ok(until(lambda: can('c') and can('d'), 1500, 10), 'the new person can sign in')
    profile('d', display_name='Test Dan', timezone='Asia/Tokyo'); awake('d', 9)
    stop(); ok(log_in('c'), 'Cleo signs in'); ok(wait('A little about you', 20), 'a new person is asked a little about themselves'); shot('06-about-you')
    fill('Your name', 'Test Cleo'); hide_keyboard(); key_return() if not AND else None
    ok(bring('Continue', .1, .95) and tap('Continue'), 'the name saves'); ok(wait('Invite your person', 25), 'the invite page opens')
    code = None
    for _ in range(15):
        code = next((re.sub(r'[^A-Z0-9]', '', e[0][9:]) for e in elements() if re.fullmatch(r'Your code( [A-Z0-9]){6}', e[0])), None)
        if code: break
        time.sleep(2)
    if ok(code and len(code) == 6, 'there is a code of six characters'):
        print('::add-mask::' + code, flush=True)
        rpc('d', 'join_couple_by_code', {'p_code': code})
        ok(until(lambda: (popups() or True) and has('.*Test Dan.*|Today'), 60), 'Dan joins and the space opens by itself')
    popups(); tap('Not now|Maybe later', must=False); shot('07-first-today', 4)
    profile('c', timezone='Etc/UTC' if AND else 'GMT'); awake('c', 0)
    cc = couple('c'); CID.update(c=cc, d=cc); restart('', 'c')
    note('--- hearts')
    taps = lambda w: len([1 for t in api('c', 'GET', f'/rest/v1/taps?select=sender_id&couple_id=eq.{cc}') if t['sender_id'] == me(w)])
    bring('Send Test Dan a heart.*', .2, .85); tap('Send Test Dan a heart.*'); ok(until(lambda: taps('c') == 1), 'a tap sends one heart'); ok(wait('Send Test Dan a heart. 1 sent today'), 'and it counts here'); shot('08-heart-sent')
    rpc('d', 'send_tap', {'p_client_id': str(uuid.uuid4())}); ok(wait('.*Test Dan sent you a heart.*|.*1 from Test Dan.*', 25) , 'Dan\'s heart shows here by itself'); shot('09-heart-from-dan', 1)
    note('--- a mood')
    go(''); bring('A bit busy', .2, .85); tap('A bit busy'); ok(until(lambda: (api('d', 'GET', f'/rest/v1/vibe_checkins?select=vibe&user_id=eq.{me("c")}&order=created_at.desc&limit=1') or [{}])[0].get('vibe') == 'busy'), 'Cleo\'s mood saves and Dan can see it')
    vibe('d', 'ready_to_call', 'good morning from Dan'); ok(wait('good morning from Dan', 25), 'Dan\'s mood and note show here by themselves'); shot('10-mood')
    note('--- letters')
    go('letters/compose'); ok(wait('Writing letters is part of Farbeat Pro.*', 15), 'without Pro, writing a letter says what it is and that opening is free'); shot('11-letter-without-pro')
    awake('d', 9, '01'); note('asked for Pro')
    ok(until(lambda: (rpc('c', 'get_pro_status') or {}).get('pro') is True, 1200, 10), 'Farbeat Pro arrives for the couple')
    go('letters/compose'); ok(wait('Open when… \\(title\\)|Title', 30), 'the letter page opens with Pro'); shot('12-letter-empty')
    if AND: ok(any(re.fullmatch('Open when… \\(title\\)', e[0]) for e in elements()), 'the title says "Open when… (title)"')
    fill('Title', 'Open when you miss me'); ok(fill('Letter( Dear…)?', 'Dear Dan, one more sleep.'), 'the letter can be written'); hide_keyboard()
    press("When you.re together", lo=.1, hi=.9); time.sleep(1); bring('Opens on your next visit date.*', .1, .95); shot('13-letter-reunion')
    ok(has('Opens on your next visit date, or when you both tap “We’re together”\\.'), 'the line about being together has curly quotes')
    press("When you feel it", lo=.1, hi=.9); bring('Seal.*|Send.*', .1, .97); shot('14-letter-ready'); tap('Seal.*|Send.*', last=True)
    mine = until(lambda: [l for l in api('d', 'GET', '/rest/v1/letters?select=title,author_id') if l['author_id'] == me('c')], 25)
    ok(mine and mine[0]['title'] == 'Open when you miss me', 'the letter is sent and Dan has it')
    lid = str(uuid.uuid4())
    api('d', 'POST', '/rest/v1/letters', {'id': lid, 'couple_id': cc, 'author_id': me('d'), 'recipient_id': me('c'), 'title': 'For your first day', 'unlock_type': 'feeling'})
    api('d', 'POST', '/rest/v1/letter_bodies', {'letter_id': lid, 'body': 'You made it. Love, Dan.'})
    go('letters', 4); ok(wait('Letter for you: For your first day.*', 20), 'Dan\'s letter is in the list'); shot('15-letters')
    tap('Letter for you: For your first day.*'); wait('Open it', 15); shot('16-letter-closed'); tap('Open it'); ok(wait('You made it\\. Love, Dan\\.', 20), 'it opens and can be read'); shot('17-letter-open')
    note('--- sign out and in')
    go('settings'); ok(bring('Sign out', .1, .85), 'Settings has Sign out'); ok(until(lambda: press('Sign out', lo=.1, hi=.85) and wait('Sign out on this phone\\?', 6), 30), 'it asks first'); shot('18-sign-out-sheet')
    tap('Stay signed in'); ok(gone('Sign out on this phone\\?'), '"Stay signed in" stays'); until(lambda: press('Sign out', lo=.1, hi=.85) and wait('Stay signed in', 6), 30); tap('Sign out', last=True)
    ok(wait(OUT_RX + '|Log in.*', 30), 'signed out'); shot('19-signed-out')
    go('letters', 3); ok(not has('For your first day|.*For your first day.*'), 'signed out, a link shows nothing of theirs')
    ok(log_in('c'), 'signing in again works'); go(''); ok(wait('Send Test Dan a heart.*', 30), 'and everything is still there'); shot('20-signed-in-again')

if part('finds') or part('reconnect') or part('fund') or part('listen') or part('video') or part('offline-tap'):
    if 'first-use' in ONLY or not ONLY: fresh_app(APP)
    profile('a', timezone='Etc/UTC' if AND else 'GMT'); awake('a', 0); awake('b', 9)
    CID.update(a=couple('a'), b=couple('b'))
    if not ok(log_in('a'), 'signed in as Test Ada'): shot('29-sign-in-failed'); finish()
    for _i in range(3): go('', 3); popups(); time.sleep(3)  # sheets of the first start
    if has('No problem.*'): tap('Done', must=False); time.sleep(2)

@section('finds')
def _():
    answer = '.*fills in once you are signed in.*'
    go('settings/help', 4); tap('Widgets\\. Closed'); ok(wait(answer, 10), 'Help: the answer opens'); ok(spoken(answer), 'Help: a screen reader can read the answer (QA-P2-388)'); ok(has('Widgets\\. Open'), 'Help: the question says it is open'); shot('80-help-open')
    tap('Farbeat Pro\\. Closed'); ok(wait('One subscription covers.*', 10) and not has(answer), 'Help: one answer at a time'); tap('Farbeat Pro\\. Open'); ok(gone('One subscription covers.*', 10), 'Help: a second tap closes it')
    large_text(True); restart('settings/help'); bring('Widgets\\. Closed', .1, .9); tap('Widgets\\. Closed'); ok(until(lambda: spoken(answer), 15), 'Help, largest text: the answer opens and can be read aloud'); shot('81-help-large'); large_text(False)
    perm = 'android.permission.POST_NOTIFICATIONS'; off = 'Notifications are off on this phone\\. '
    if AND:
        run('adb', 'shell', 'pm', 'revoke', BID, perm); run('adb', 'shell', 'pm', 'clear-permission-flags', BID, perm, 'user-set', 'user-fixed'); time.sleep(2)
    stop(); go('settings/notifications', 8, pop=False); ok(wait(off + 'Turn on', 20), 'Notifications, never asked: the label says "Turn on" (QA-P2-391)'); ok(not has(off + 'Open Settings'), 'and not "Open Settings"'); shot('82-never-asked')
    for i in range(2 if AND else 1):
        tap(off + 'Turn on'); time.sleep(3); shot(f'83-phone-asks-{i + 1}', 0)
        if AND: ok(tap('Don.t allow', must=False), 'the phone asks; the answer is no')
        else:
            for y in (.585, .6, .57, .62):
                if has(off + '.*'): break
                tap_at(.31 * W, y * H); time.sleep(1.5)
    ok(wait(off + 'Open Settings', 15), 'after a no: the label says "Open Settings"'); shot('84-said-no')
    tap(off + 'Open Settings'); time.sleep(4); ok(not has('Quiet hours.*'), 'and it leaves for the phone\'s settings'); shot('85-phone-settings', 0)
    if AND: run('adb', 'shell', 'pm', 'grant', BID, perm)
    stop(); restart('')

def dead_network(tag, new, want):
    """The phone loses the network without noticing; Bo's mood changes meanwhile. Gives the seconds until it shows after the network is back."""
    go(''); vibe('b', 'ready_to_call', f'before {tag}'); ok(wait(f'before {tag}', 30), f'{tag}: Bo\'s first note shows')
    time.sleep(35); cut(); vibe('b', 'busy', new); time.sleep(95)
    ok(has(f'before {tag}') and not has(new), f'{tag}: while cut off, the old note still shows'); shot(f'30-{tag}-cut-off', 1)
    mend(); t0 = time.time(); came = wait(new, 75); secs = round(time.time() - t0)
    shot(f'31-{tag}-after', 1)
    if want: ok(came, f'{tag}: the new mood shows by itself ({secs} s after the network came back)')
    return came, secs
@section('reconnect')
def _():
    dead_network('silent loss', 'sent while you were gone', True)
    if AND:
        vibe('b', 'ready_to_call', 'before plane'); wait('before plane', 30); time.sleep(35)
        run('adb', 'shell', 'cmd', 'connectivity', 'airplane-mode', 'enable'); time.sleep(5); ok(wait('.*offline.*', 15), 'airplane mode: Today says you\'re offline'); shot('32-offline-banner', 1)
        vibe('b', 'busy', 'sent during the flight'); time.sleep(40); run('adb', 'shell', 'cmd', 'connectivity', 'airplane-mode', 'disable')
        ok(wait('sent during the flight', 75), 'airplane mode off: the new mood shows by itself'); shot('33-after-plane', 1)
    home(); vibe('b', 'missing_you', 'sent to a phone in a pocket'); time.sleep(60); launch(); ok(wait('sent to a phone in a pocket', 30), 'back from the background: the new mood shows'); shot('34-from-background', 1)

@section('fund')
def _():
    def new_fund():
        old = (rpc('a', 'get_fund') or {}).get('fund')
        if old: rpc('a', 'fund_delete', {'p_id': old['id']})
        rpc('a', 'set_fund', {'p_id': str(uuid.uuid4()), 'p_title': 'Tokyo in spring', 'p_target_minor': 50000, 'p_currency': 'SGD', 'p_percent_only': False})
        return rpc('a', 'get_fund')['fund']['id']
    def sheet():
        go('visit/fund', 4); until(lambda: tap('Add what I put aside', must=False), 25) or shot('40-no-add-button'); wait('What did you put aside\\?', 10)
        tap('Set amount to .*'); return until(lambda: find('Add to our fund'), 10)
    for n in ('at the same moment', 'while the sheet is open'):
        f = new_fund(); p = sheet(); shot('40-fund-sheet')
        if not ok(p, f'{n}: the sheet to add money is ready'): continue
        if n == 'at the same moment':
            rpc('b', 'fund_delete', {'p_id': f}); tap_at(*p); time.sleep(4)
        else:
            rpc('b', 'fund_delete', {'p_id': f}); time.sleep(6)
            if has('Add to our fund'): shot('41-sheet-after-delete', 0); tap('Add to our fund', must=False); time.sleep(4)
        t = shot(f'42-fund-deleted-{"race" if "moment" in n else "open"}', 2)
        ok(re.search('There.s no visit fund yet|Goal name|Target|Start our fund|Save', t), f'{n}: Ada sees that the fund is gone (message or an empty form)')
        ok((rpc('a', 'get_fund') or {}).get('fund') is None, f'{n}: nothing was added and no fund came back')
        go('visit'); ok(wait('.*[Vv]isit.*', 15), f'{n}: the app goes on working')
    f = new_fund(); p = sheet()
    if not ok(p, 'the sheet to add money is ready'): return
    tap_at(*p); ok(until(lambda: len(rpc('a', 'get_fund')['entries']) == 1), 'adding money normally still works'); shot('43-fund-added', 3)
    rpc('b', 'fund_delete', {'p_id': f})

@section('listen')
def _():
    ok((rpc('a', 'get_pro_status') or {}).get('pro') is False, 'Ada and Bo have no Farbeat Pro')
    go('listen', 6); ok(wait('Our room is quiet', 30), 'the room opens without Pro'); shot('50-room')
    def enter():
        b = subprocess.Popen(['node', os.environ['BOT']], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1, env={**os.environ, 'BOT_TOKEN': token('b'), 'BOT_COUPLE': couple('b')})
        h = []; threading.Thread(target=lambda: [(h.append(l.strip()), note(l.strip()[:160])) for l in b.stdout], daemon=True).start()
        return b, h
    bot, heard = enter()
    def bo(x): bot.stdin.write(x + '\n'); bot.stdin.flush()
    ok(until(lambda: any('SUBSCRIBED' in h for h in heard), 30), 'Bo is in the room'); ok(gone('Invite Test Bo', 20), 'Ada\'s phone notices Bo (no invite button any more)')
    tap('Add a song'); wait('Paste a YouTube link', 10); ok(fill('Paste a YouTube link', 'https://youtu.be/aqz-KE-bpKQ'), 'a YouTube link goes in'); hide_keyboard(); time.sleep(6); shot('51-add-song')
    press('Add to our queue', lo=.05, hi=.98)
    q = until(lambda: api('b', 'GET', f'/rest/v1/listen_queue?select=id,video_id&couple_id=eq.{CID["a"]}'), 20); ok(q and q[0]['video_id'] == 'aqz-KE-bpKQ', 'the song is in the shared queue')
    rpc('b', 'queue_add', {'p_client_id': str(uuid.uuid4()), 'p_video_id': 'YE7VzlLtp-4', 'p_title': 'Song from Bo', 'p_thumb': None, 'p_note': 'for you'})
    t0 = time.time(); shown = wait('.*Song from Bo.*', 8)
    while not shown and time.time() - t0 < 70: swipe(.75, .6); shown = wait('.*Song from Bo.*', 6)  # its row can sit under the button at the bottom
    ok(shown, f'Bo\'s song shows here by itself ({round(time.time() - t0)} s)'); shot('52-queue')
    ok(wait('I.m ready', 15), 'both are in the room: "I\'m ready" shows'); tap('I.m ready'); ok(until(lambda: any('sees partner ready' in h for h in heard), 20), 'Bo sees that Ada is ready')
    def waits(what, name):
        swipe(.55, .8); swipe(.55, .8)  # the list may have been moved while looking for a song
        ok(wait('Waiting for Test Bo.*', 12), f'{what}: the button says "Waiting for Test Bo"'); ok(has('Starting together') and not has('NOW PLAYING') and not has('Skip'), f'{what}: the page shows who is ready, and no song playing (QA-P2-389)'); shot(name)
    waits('only Ada is ready', '53-waiting')
    ok(not any('ctl start' in h or 'start sent' in h for h in heard), 'nothing starts while only Ada is ready')
    bo('ready'); ok(until(lambda: any('ctl start' in h or 'start sent' in h for h in heard), 30), 'the shared start goes out when both are ready'); t1 = time.time()
    swipe(.5, .85); ok(wait('NOW PLAYING', 30) and wait('YouTube stopped playing on this phone.*|Pause', 20), 'the song starts for both (or YouTube\'s own robot check stops it, and the page says so)'); shot('54-playing', 4)
    bo('here'); shot('55-after-ready', 2); bring('End session', .05, .95)
    time.sleep(max(0, 50 - (time.time() - t1))); press('End session', lo=.05, hi=.95); secs = round(time.time() - t1)
    ok(wait('\\d+ minutes? together · \\d+ songs?', 25), 'ending shows the closing page'); t = shot('56-ended'); m = re.search('(\\d+) (minutes?) together · (\\d+) (songs?)', t); note(f'about {secs} s after the start the page says: {m and m[0]}')
    ok(m and (m[1] == '1') == (m[2] == 'minute') and (m[3] == '1') == (m[4] == 'song'), 'one is "1 minute" and "1 song", anything else has an s (QA-P2-390)'); ok(m and m[1] == '1', 'this session was the one-minute case')
    def bye():
        try: bo('leave'); bot.wait(10)
        except Exception: bot.kill()
    bye(); tap('Done', must=False)
    note('--- a second session, and coming back to it')
    bot, heard = enter(); ok(until(lambda: any('SUBSCRIBED' in h for h in heard), 30), 'Bo is in the room again')
    go('listen', 6); ok(wait('I.m ready', 40), 'the room has the next song ready'); tap('I.m ready'); ok(until(lambda: any('sees partner ready' in h for h in heard), 25), 'Bo sees that Ada is ready')
    waits('second session', '57-waiting-again')
    if AND:  # on the iPhone simulator the cut would hit Bo as well: both run on the same Mac
        cut(); time.sleep(75); shot('57b-cut-while-waiting', 1); mend(); n = len(heard)
        if wait('I.m ready|Try again', 40) and has('Try again'): note('the page offers Try again after the long loss'); tap('Try again')
        ok(wait('I.m ready', 60), 'the connection was lost while waiting: afterwards "I\'m ready" is asked again, nobody waits for ever'); shot('57c-asked-again')
        tap('I.m ready'); ok(until(lambda: any('sees partner ready' in h for h in heard[n:]), 25), 'Bo sees the new tap'); waits('after the loss', '57d-waiting')
    bo('ready'); ok(until(lambda: any('ctl start' in h or 'start sent' in h for h in heard), 30), 'the second shared start goes out'); ok(wait('NOW PLAYING', 30), 'the song starts for both'); shot('58-playing-again', 2)
    bo('here'); home(); time.sleep(6); launch(); ok(wait('I.m ready', 40), 'back from the background: "I\'m ready" shows again'); shot('59-came-back')
    tap('I.m ready'); waits('came back', '59b-waiting-to-go-on')
    bo('ready'); ok(wait('NOW PLAYING', 30), 'both ready again: the song goes on'); shot('59c-goes-on', 2)
    bo('here'); press('End session', lo=.05, hi=.95); wait('.* together · .*', 25); shot('59d-ended-again'); bye()
    go(''); ok(wait('Send Test Bo a heart.*', 30), 'back on Today')

@section('video')
def _():
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=720x1280:rate=30:duration=4', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart', '/tmp/v.mp4'])
    vid = str(uuid.uuid4()); path = f'{CID["b"]}/{me("b")}/{vid}.mp4'
    r = subprocess.run(['curl', '-sS', '-X', 'POST', f'{URL}/storage/v1/object/videos/{path}', '-H', f'apikey: {KEY}', '-H', '@-', '-H', 'content-type: video/mp4', '--data-binary', '@/tmp/v.mp4'], input=f'Authorization: Bearer {token("b")}\n', capture_output=True, text=True)
    ok('"Key"' in r.stdout, f'Bo\'s video is uploaded {"" if "Key" in r.stdout else r.stdout[:200]}')
    rpc('b', 'send_video', {'p_client_id': vid, 'p_path': path, 'p_duration_ms': 4000, 'p_note': 'Look at the colors', 'p_reply_to': None, 'p_can_save': True})
    go(''); ok(wait('.*(New from Test Bo|Test Bo sent you a video).*', 25), 'Bo\'s video shows on Today'); shot('60-video-on-today')
    large_text(True); restart(f'video/{vid}'); wait('.*Look at the colors.*', 20); shot('61-player-large-text', 3); swipe(.8, .4); shot('62-player-large-text-lower')
    if AND:
        for p in ('CAMERA', 'RECORD_AUDIO'): run('adb', 'shell', 'pm', 'grant', BID, 'android.permission.' + p)
    else:
        for s in ('camera', 'microphone'): run('xcrun', 'simctl', 'privacy', UDID, 'grant', s, BID)
    restart('video/record'); t = shot('63-record-large-text', 6); note('record page shows: ' + ' | '.join(t.split('\n'))[:300])
    ok(re.search('Start recording|Tap to record|Camera and sound', t), 'largest text: the record page shows')
    large_text(False); restart(f'video/{vid}'); wait('.*Look at the colors.*', 20); shot('64-player')
    if tap('Play.*', must=False): time.sleep(6); shot('65-player-playing')
    ok(until(lambda: [v for v in rpc('b', 'get_videos') if v['id'] == vid and v['watched']], 20), 'watching it is noticed for Bo'); restart('video/record'); shot('66-record', 5)

@section('offline-tap')
def _():
    if AND: note('SKIP a tap on a notification while offline: no push reaches this copy of the app (no Firebase file), so only a phone can show it')
    else:
        import json as j
        def push(title, body):
            open('/tmp/p.apns', 'w').write(j.dumps({'aps': {'alert': {'title': 'Farbeat', 'body': title}, 'sound': 'default'}, 'body': body})); return run('xcrun', 'simctl', 'push', UDID, BID, '/tmp/p.apns')
        in_app = lambda: not has('Fitness|Utilities.*|Contacts')
        def banner():
            for y in (.105, .09, .12, .075):
                tap_at(.5 * W, y * H); time.sleep(3)
                if in_app(): return True
            return False
        # notifications on, as a person would do it
        go('settings/notifications', 4); shot('69-ask', 1); tap('Notifications are off on this phone.*', must=False); time.sleep(4); shot('69b-apple-asks', 0)
        if not tap('Allow', must=False):
            for y in (.585, .6, .57, .62): tap_at(.69 * W, y * H); time.sleep(1)
        time.sleep(2); shot('69c-after', 0)
        payload = {'kind': 'visit_planned', 'couple_id': CID['a']}
        restart(''); home(); r = push('Test: your visit', payload); ok(r and r.returncode == 0, 'the simulator takes a test notification'); time.sleep(1.2)
        ok(banner(), 'the banner shows and can be tapped'); time.sleep(5); shot('71-tap-online', 2); ok(in_app() and has('.*[Vv]isit.*') and not has('Send Test Bo a heart.*'), 'online: the tap opens the visit page')
        go(''); home(); cut(); push('Test: your visit', payload); time.sleep(1.5); ok(banner(), 'offline: the banner can be tapped'); time.sleep(8); t = shot('72-tap-offline', 2)
        ok(in_app() and len(t) > 20 and not has(OUT_RX), 'offline: the tap opens the app, still signed in, not a blank page')
        stop(); push('Test: your visit', payload); time.sleep(1.5); ok(banner(), 'offline, app closed: the banner can be tapped'); time.sleep(15); t = shot('73-tap-offline-cold', 2); time.sleep(40); shot('73b-a-minute-later', 1)
        ok(in_app() and len(t) > 20 and not has(OUT_RX), 'offline, app closed: the tap opens the app, still signed in, not a blank page')
        mend(); time.sleep(5); tap('Try again', must=False); ok(in_app() and wait('.*[Vv]isit.*|Send Test Bo.*', 60), 'back online it recovers'); shot('74-back-online', 5)

@section('control')
def _():
    old = os.environ.get('OLD_APP', '')
    if old:
        fresh_app(old); ok(log_in('a'), 'signed in with the build from before the fix')
        came, secs = dead_network('old build', 'sent to the old build', False)
        note(f'the old build {"also caught up after " + str(secs) + " s" if came else "still showed the old mood 75 s after the network came back"}'); fresh_app(APP)
finish()
