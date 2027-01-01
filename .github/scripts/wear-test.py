#!/usr/bin/env python3
"""Mochi accessories on a screen (CONTRACT-mochi-accessories-2027-01-01), the same list on Android (adb) and
iPhone (idb), signed in as a throwaway couple (wear-accounts.sh): Test Ada holds the phone, Test Bo acts through the API.
Every picture goes into the log as base64 lines "SHOT|<name>|<n>|<data>" with the words on screen.
Farbeat Pro is switched on and off from the database side: the test asks for it by putting the last digit of Test Bo's
sleep_end on 1 (Pro on) or 2 (Pro off), then waits until Test Ada's Pro status says so.
Usage: wear-test.py android|iphone <output dir> [udid]"""
import base64, json, os, re, shlex, subprocess, sys, time, urllib.error, urllib.request
import xml.etree.ElementTree as ET

OS, OUT = sys.argv[1], os.path.abspath(sys.argv[2])
UDID = sys.argv[3] if len(sys.argv) > 3 else ''
AND = OS == 'android'
SHOTS = os.path.join(OUT, 'shots'); os.makedirs(SHOTS, exist_ok=True)
BID = 'app.farbeat'
URL, KEY = os.environ['SUPA_URL'], os.environ['SUPA_KEY']
EMAIL = {w: f"farbeat.app+wear{os.environ['PLATFORM']}-{os.environ['TEST_TAG']}-{w}@gmail.com" for w in 'ab'}
PW = {}
for line in open(os.path.join(os.environ.get('RUNNER_TEMP', '/tmp'), 'wear-accounts.env')):
    k, _, v = line.strip().partition('=')
    if k in ('PW_A', 'PW_B'): PW[k[-1].lower()] = shlex.split(v)[0]
fails, passes = [], 0

def note(m): print('CHECK|' + m, flush=True)
def ok(cond, what):
    global passes
    if cond: passes += 1; note('PASS ' + what)
    else: fails.append(what); note('FAIL ' + what)
    return bool(cond)
def run(*a, timeout=120, binary=False):
    try: return subprocess.run(a, capture_output=True, text=not binary, timeout=timeout)
    except subprocess.TimeoutExpired: note('timeout: ' + ' '.join(a[:4])); return None

# ---- API as the test couple ----
_tok = {}
def token(who):
    if who not in _tok or time.time() - _tok[who][1] > 2400:
        req = urllib.request.Request(URL + '/auth/v1/token?grant_type=password', json.dumps({'email': EMAIL[who], 'password': PW[who]}).encode(),
                                     {'apikey': KEY, 'Content-Type': 'application/json'})
        _tok[who] = (json.load(urllib.request.urlopen(req, timeout=30))['access_token'], time.time())
    return _tok[who][0]
def api(who, method, path, body=None, quiet=False):
    req = urllib.request.Request(URL + path, None if body is None else json.dumps(body).encode(),
        {'apikey': KEY, 'Authorization': 'Bearer ' + token(who), 'Content-Type': 'application/json', 'Prefer': 'return=representation'}, method=method)
    for attempt in range(3):
        try:
            txt = urllib.request.urlopen(req, timeout=30).read().decode()
            return json.loads(txt) if txt else None
        except urllib.error.HTTPError as e:
            msg = e.read().decode()[:300]
            if quiet: return {'error': msg}
            ok(False, f'api {who} {method} {path}: {e.code} {msg}'); return None
        except Exception as e:
            err = e; time.sleep(3)
    ok(False, f'api {who} {method} {path}: {err}'); return None
ID = {w: api(w, 'GET', '/auth/v1/user')['id'] for w in 'ab'}
def rpc(who, fn, body, **k): return api(who, 'POST', '/rest/v1/rpc/' + fn, body, **k)
def colour(who, c): rpc(who, 'set_mochi_colour', {'p_colour': c}); note(f'{who} colour {c} (API)')
def wear(who, w): rpc(who, 'set_mochi_wear', {'p_wear': w}); note(f'{who} wears {w} (API)')
def worn(who): return (api(who, 'GET', f'/rest/v1/profiles?select=mochi_wear&id=eq.{ID[who]}') or [{}])[0].get('mochi_wear')
def sleep_window(who, s, e): api(who, 'PATCH', f'/rest/v1/profiles?id=eq.{ID[who]}', {'sleep_start': s, 'sleep_end': e})
api('a', 'PATCH', f'/rest/v1/profiles?id=eq.{ID["a"]}', {'timezone': 'Etc/UTC' if AND else 'GMT'})
CID = api('b', 'GET', '/rest/v1/couple_members?select=couple_id')[0]['couple_id']
def vibe(who, v): api(who, 'POST', '/rest/v1/vibe_checkins', {'couple_id': CID, 'user_id': ID[who], 'vibe': v}); note(f'{who} vibe {v}')
def saved(who, want, secs=20):
    end = time.time() + secs
    while time.time() < end:
        if worn(who) == want: return True
        time.sleep(2)
    return False
def awake(who, minute='00'):
    # A sleep window ten hours from now, so nobody is asleep and the bedtime look stays off.
    h = int(time.strftime('%H', time.gmtime(time.time() + (9 if who == 'b' else 0) * 3600)))
    sleep_window(who, f'{(h + 10) % 24:02d}:00', f'{(h + 12) % 24:02d}:{minute}')
PRO = '00'
def want_pro(on):
    global PRO; PRO = '01' if on else '02'; awake('b', PRO); note(f'asked for Pro {"on" if on else "off"}')
    for _ in range(120):
        if (rpc('a', 'get_pro_status', {}) or {}).get('pro') is on: note(f'Pro is {"on" if on else "off"}'); return True
        time.sleep(10)
    return ok(False, 'Pro was not switched in time')

awake('a'); awake('b')

# ---- screen ----
W, H = (1080, 2400) if AND else (402, 874)
def elements():
    """(words, x, y, w, h) of everything on screen"""
    out = []
    if AND:
        for _ in range(4):
            run('adb', 'shell', 'uiautomator', 'dump', '/sdcard/ui.xml', timeout=60)
            r = run('adb', 'shell', 'cat', '/sdcard/ui.xml', timeout=30); x = r.stdout if r else ''
            if x.strip().startswith('<?xml'):
                try: root = ET.fromstring(x)
                except ET.ParseError: continue
                for n in root.iter('node'):
                    m = re.match(r'\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]', n.get('bounds', ''))
                    x1, y1, x2, y2 = map(int, m.groups()) if m else (0, 0, 0, 0)
                    on = ' [checked]' if n.get('checked') == 'true' else ''
                    for s in (n.get('text') or '', n.get('content-desc') or ''):
                        if s: out.append((s, x1, y1, x2 - x1, y2 - y1, on))
                return out
            time.sleep(2)
        return out
    r = run('idb', 'ui', 'describe-all', '--udid', UDID, '--json', timeout=60)
    if not r or r.returncode: return []
    try: data = json.loads(r.stdout)
    except json.JSONDecodeError: data = [json.loads(l) for l in r.stdout.splitlines() if l.strip().startswith('{')]
    def walk(e):
        if isinstance(e, list):
            for x in e: walk(x)
            return
        f = e.get('frame') or {}; val = e.get('AXValue')
        on = ' [checked]' if str(val) in ('1', 'checkbox, checked', 'checked') else ''
        for s in (e.get('AXLabel'), val):
            s = (s or '').strip() if isinstance(s, str) else ''
            if s: out.append((s, f.get('x', 0), f.get('y', 0), f.get('width', 0), f.get('height', 0), on))
        for c in e.get('children') or []: walk(c)
    walk(data)
    return out
def find(rx, last=False, els=None):
    r = re.compile(rx, re.I | re.S)
    hits = [(x + w / 2, y + h / 2) for s, x, y, w, h, _ in (els if els is not None else elements()) if w > 0 and h > 0 and r.fullmatch(s)]
    return (hits[-1] if last else hits[0]) if hits else None
def has(rx): return find(rx) is not None
def wait(rx, secs=20):
    end = time.time() + secs
    while True:
        if has(rx): return True
        if time.time() > end: return False
        time.sleep(1.5)
def gone(rx, secs=20):
    end = time.time() + secs
    while time.time() < end:
        if not has(rx): return True
        time.sleep(1.5)
    return False
def tap_at(x, y):
    if AND: run('adb', 'shell', 'input', 'tap', str(round(x)), str(round(y)))
    else: run('idb', 'ui', 'tap', '--udid', UDID, str(round(x)), str(round(y)))
    time.sleep(1.2)
def tap(rx, must=True, last=False):
    p = find(rx, last)
    if not p:
        if must: ok(False, f'could not find "{rx}"')
        return False
    tap_at(*p); return True
def swipe(y1, y2, x=.5, x2=None, secs=.6):
    a = (round(x * W), round(y1 * H), round((x2 if x2 is not None else x) * W), round(y2 * H))
    if AND: run('adb', 'shell', 'input', 'swipe', *map(str, a), str(int(secs * 1000)))
    else: run('idb', 'ui', 'swipe', '--udid', UDID, *map(str, a), '--duration', str(secs))
    time.sleep(1.5)
def bring(rx, lo=.44, hi=.93):
    """Scrolls until the element sits between lo and hi of the screen's height (below the preview that stays on top)."""
    last = None
    for _ in range(9):
        p = find(rx)
        if p and lo * H <= p[1] <= hi * H: return p
        if p and last and abs(p[1] - last[1]) < 2 and 0 < p[1] < H * .97: return p  # the page doesn't scroll any further
        last = p
        if p and p[1] < lo * H: swipe(.60, .72)
        else: swipe(.85, .70)
    return find(rx)
def press(rx, **k):
    p = bring(rx, **k)
    if not p: return ok(False, f'could not bring "{rx}" on the page')
    tap_at(*p); return True
def save_password_sheet():
    # iOS's own "Save Password?" hides the app from idb's list; "Not Now" is tapped where it sits.
    for _ in range(3):
        if len(elements()) > 2: return
        note('tapping Not Now on the Save Password pop-up'); tap_at(.315 * W, .626 * H)
def popups():
    if not AND: save_password_sheet()
    if has('No problem\\.'): tap('Done', must=False)
    for _ in range(3):
        if has('Farbeat Pro|FARBEAT PRO|Dress up your Mochis'): return  # never close what is being tested
        if tap('Not Now', must=False) or tap('Allow', must=False): continue
        return
def go(path, secs=3.0, pop=True):
    if AND: run('adb', 'shell', 'am', 'start', '-W', '-a', 'android.intent.action.VIEW', '-d', f"'farbeat://{path}'", BID)
    else:
        run('xcrun', 'simctl', 'openurl', UDID, 'farbeat://' + path)
        for _ in range(4):
            time.sleep(1.5)
            if has('Open in .*Farbeat.*'): tap('Open'); break
    time.sleep(secs)
    if has('Open Farbeat'): tap('Open Farbeat'); time.sleep(2)
    if pop: popups()
def stop():
    if AND: run('adb', 'shell', 'am', 'force-stop', BID)
    else: run('xcrun', 'simctl', 'terminate', UDID, BID)
    time.sleep(1)
def picture(name):
    png = os.path.join(SHOTS, name + '.png'); jpg = png[:-4] + '.jpg'
    if AND:
        r = run('adb', 'exec-out', 'screencap', '-p', binary=True)
        open(png, 'wb').write(r.stdout if r else b''); run('convert', png, '-resize', '600x>', '-quality', '82', jpg)
    else:
        run('xcrun', 'simctl', 'io', UDID, 'screenshot', png)
        run('sips', '-Z', '1250', '-s', 'format', 'jpeg', '-s', 'formatOptions', '70', png, '--out', jpg)
    return jpg
def shot(name, secs=1.5, words=True):
    """Picture and words of the screen, into the log. Gives back the words as one text."""
    time.sleep(secs); jpg = picture(name); els = elements()
    print(f'::group::Screen {name}', flush=True)
    if words:
        for s, x, y, w, h, on in els[:90]: print('  ' + s.replace('\n', ' ') + on)
    if os.path.exists(jpg):
        b = base64.b64encode(open(jpg, 'rb').read()).decode()
        for i in range(0, len(b), 3000): print(f'SHOT|{name}|{i // 3000 + 1}|{b[i:i + 3000]}')
    print('::endgroup::', flush=True)
    return '\n'.join(e[0] for e in els)

# ---- iPhone sign-in (Android signs in with Maestro before this script) ----
def typ_slow(s):
    for ch in s: run('idb', 'ui', 'text', '--udid', UDID, ch); time.sleep(.25)
def field_value(rx):
    r = run('idb', 'ui', 'describe-all', '--udid', UDID, '--json', timeout=60); r = r.stdout if r else '[]'
    try: data = json.loads(r)
    except json.JSONDecodeError: data = [json.loads(l) for l in r.splitlines() if l.startswith('{')]
    for e in data:
        if re.fullmatch(rx, (e.get('AXLabel') or ''), re.I): return e.get('AXValue') or ''
    return ''
def fill(rx, text, secret=False):
    tap(rx, must=False); time.sleep(2)
    for _ in range(len(field_value(rx)) + 5): run('idb', 'ui', 'key', '--udid', UDID, '42')
    typ_slow(text); time.sleep(.8); v = field_value(rx)
    good = len(v) == len(text) if secret else v == text
    if not good: note(f'{"password" if secret else "e-mail"} field got {len(v)} characters')
    return good
SIGNED = 'Open Farbeat|Welcome back, .*|Today|Together|Your sky.*'
def log_in():
    run('xcrun', 'simctl', 'launch', UDID, BID); time.sleep(6); popups()
    if has(SIGNED): return True
    for _ in range(20):
        if has('I already have an account|Continue with email'): break
        time.sleep(2); popups()
    if has('I already have an account'): tap('I already have an account'); wait('Continue with email', 15)
    if has('Continue with email'): tap('Continue with email')
    if not wait('Email address', 15): return False
    if not fill('Email address', EMAIL['a']) or not fill('Password', PW['a'], secret=True): stop(); return False
    run('idb', 'ui', 'key', '--udid', UDID, '40')
    for _ in range(20):
        time.sleep(3); popups()
        if has(SIGNED): return True
    return False
def restart(path=''):
    stop(); go(path, 7)
    if has('I already have an account|Get started|Continue with email'):
        note('the restart lost the sign-in; signing in again')
        if not AND:
            for _ in range(3):
                if log_in(): break
            go(path, 4)
    popups()

# ---- the page being tested ----
ITEMS = {'scarf': 'Scarf', 'bow': 'Bow', 'flower': 'Flower', 'luggage_tag': 'Luggage tag'}
TRY = 'Just trying it on\\. Test Bo can.t see this yet\\.'
TAGGED = '(Bow|Flower|Luggage tag), part of Farbeat Pro'
def item(k): return (ITEMS[k] if k else 'Nothing') + '(, part of Farbeat Pro)?'
def choose(k, **kw): return press(item(k), **kw)
def preview(mine=None, theirs=None, secs=15):
    """The preview's own words say what each Mochi wears."""
    rx = 'Your Mochi in .*' + (f'Your Mochi wears: {ITEMS[mine]}\\..*' if mine else '') + (f'Test Bo.s Mochi wears: {ITEMS[theirs]}\\..*' if theirs else '')
    end = time.time() + secs
    while True:
        for s, x, y, w, h, _ in elements():
            if re.fullmatch(rx, s, re.S) and ('Your Mochi wears' in s) == bool(mine) and ('s Mochi wears' in s.replace('Your Mochi wears', '')) == bool(theirs): return True
        if time.time() > end: return False
        time.sleep(1.5)
def seen(words, what):
    if AND: return ok(wait(f'.*{words}.*', 20), what)
    time.sleep(6); note('LOOK AT THE PICTURE ' + what)
def look(name): go('settings/appearance'); tap(name + '.*'); time.sleep(2)

if not AND:
    run('xcrun', 'simctl', 'ui', UDID, 'appearance', 'light')
    shot0 = os.path.join(SHOTS, 'size.png'); run('xcrun', 'simctl', 'io', UDID, 'screenshot', shot0)
    m = re.findall(r'pixel(?:Width|Height): (\d+)', run('sips', '-g', 'pixelWidth', '-g', 'pixelHeight', shot0).stdout)
    if len(m) == 2: W, H = round(int(m[0]) / 3), round(int(m[1]) / 3)
    run('xcrun', 'simctl', 'launch', UDID, BID); time.sleep(8); popups(); shot('00-signed-out')
    for _ in range(4):
        if log_in(): break
    if not ok(has(SIGNED), 'signed in as Test Ada'): shot('00-sign-in-failed'); sys.exit(1)
if has('Open Farbeat'): tap('Open Farbeat'); time.sleep(3)
popups(); go(''); shot('01-today-nothing-on')

note('--- without Pro')
go('settings/mochi'); wait('Your Mochi')
ok(preview(), 'nobody wears anything at first')
bring(item('luggage_tag')); t = shot('02-page-without-pro')
ok(all(f'{n}, part of Farbeat Pro' in t for n in ('Bow', 'Flower', 'Luggage tag')) and 'Scarf, part' not in t, 'Pro tags on the bow, flower and luggage tag, none on the scarf')
choose('scarf'); ok(saved('a', 'scarf'), 'the scarf saves at once without Pro'); ok(preview('scarf'), 'the preview wears the scarf'); shot('03-scarf-on')
colour('b', 'sky'); shot('04-scarf-in-bos-sky', 6)
colour('b', 'mint'); press('Mint, Mochi color'); shot('05-both-mint-scarf', 6)
wear('b', 'scarf'); ok(preview('scarf', 'scarf'), 'Bo puts on a scarf and it shows here by itself'); shot('06-both-mint-both-scarves')
press('Peach, Mochi color'); shot('07-peach-and-mint-scarves-swap', 4)
choose('bow'); ok(has(TRY), 'the bow is only tried on'); ok(preview('bow', 'scarf'), 'the preview wears the bow'); ok(worn('a') == 'scarf', 'nothing is saved while trying on (still the scarf)')
t = shot('08-trying-the-bow'); ok('Keep the bow' in t, '"Keep the bow" shows')
r = rpc('a', 'set_mochi_wear', {'p_wear': 'bow'}, quiet=True); ok(r and 'PRO_REQUIRED' in json.dumps(r), f'the server refuses the bow without Pro')
tap('Keep the bow'); ok(wait('Dress up your Mochis', 10), 'the Pro sheet opens'); shot('09-pro-sheet')
tap('Not now'); ok(gone('Dress up your Mochis', 10), '"Not now" closes the sheet'); ok(preview('scarf', 'scarf') and not has(TRY), 'and the scarf is back'); shot('10-after-not-now')
choose('luggage_tag'); ok(preview('luggage_tag', 'scarf'), 'the luggage tag can be tried on'); shot('11-trying-the-tag')
go('', 3); go('settings/mochi'); ok(preview('scarf', 'scarf'), 'leaving the page drops what was tried on')

note('--- Pro arrives while the Pro page is open')
choose('flower'); ok(has(TRY), 'the flower is tried on'); tap('Keep the flower'); wait('Dress up your Mochis', 10)
tap('See Farbeat Pro|Try Farbeat Pro free.*'); ok(wait('Maybe later', 15), 'the Pro page opens'); shot('12-pro-page')
tap('Maybe later'); ok(wait(TRY, 10), 'back without buying: the flower is still tried on'); ok(worn('a') == 'scarf', 'and not saved'); shot('13-back-without-buying')
tap('Keep the flower'); wait('Dress up your Mochis', 10); tap('See Farbeat Pro|Try Farbeat Pro free.*'); wait('Maybe later', 15)
want_pro(True); ok(saved('a', 'flower', 40), 'Pro arrives and the flower saves by itself'); shot('14-pro-page-with-pro')
go('settings/mochi'); ok(preview('flower', 'scarf'), 'the flower is on'); bring(item('luggage_tag'))
t = shot('15-page-with-pro'); ok('part of Farbeat Pro' not in t, 'no Pro tags with Pro')
for k in ('bow', 'luggage_tag'):
    choose(k); ok(saved('a', k) and not has(TRY), f'with Pro the {ITEMS[k].lower()} saves at once'); ok(preview(k, 'scarf'), f'and shows in the preview'); shot(f'16-with-pro-{k}')

note('--- Test Bo on Today, every item on every mood, live')
go(''); time.sleep(2)
SAYS = {'bow': 'wearing a bow', 'flower': 'wearing a flower', 'luggage_tag': 'wearing a luggage tag', 'scarf': 'wearing a scarf'}
for k, words in SAYS.items():
    wear('b', k); seen(words, f'Today: Bo is {words}, without touching the phone'); shot(f'20-today-happy-{k}')
for k, words in SAYS.items():
    wear('b', k)
    for v in ('missing_you', 'busy', 'need_a_hug', 'ready_to_call', 'sleeping'):
        vibe('b', v); time.sleep(4); shot(f'21-{k}-{v}', 2, words=False); seen(words, f'Today: {v}, still {words}')

note('--- asleep')
wear('b', 'bow')
h = int(time.strftime('%H', time.gmtime(time.time() + 9 * 3600)))
sleep_window('b', f'{(h + 23) % 24:02d}:00', f'{(h + 2) % 24:02d}:{PRO}'); restart(''); shot('22-today-bo-asleep', 4)
seen('wearing a bow', 'asleep, Bo keeps the bow on'); awake('b', PRO)
vibe('a', 'need_a_hug'); restart(''); bring('.*[Hh]ug.*', lo=.2, hi=.8); shot('23-today-my-vibe-with-tag', 3)

note('--- other pages that show the two of you')
for n, p in (('together', 'together'), ('us', 'us'), ('vibe', 'vibe'), ('missions', 'missions'), ('vault', 'vault'), ('recap', 'recap'), ('sleep-together', 'sleep-together'),
             ('study-room', 'study-room'), ('add-widget', 'add-widget'), ('ritual', 'ritual'), ('welcome-back', 'welcome-back'), ('pro-unlocked', 'pro-unlocked'), ('our-dates', 'our-dates')):
    go(p, 4); shot('30-' + n, 2)
    if not ok(run('adb', 'shell', 'pidof', BID).stdout.strip() if AND else True, f'{n} opens without a crash'): go('')
note('--- pages where nothing may be worn')
for w, i, la, lo, n in (('a', 1880252, 1.28967, 103.85007, 'Singapore'), ('b', 1850147, 35.6895, 139.69171, 'Tokyo')):
    rpc(w, 'set_home_city', {'p_city': {'id': i, 'lat': la, 'lon': lo, 'label': n, 'region': None}})
restart(''); go('map', 5, pop=False); tap('Not now', must=False); shot('31-plain-map-pins', 4)
for n, p, title in (('map', 'map', 'Our world|A map of the two of you'), ('partner-left', 'partner-left', 'Your person has left your shared space'), ('moment-passed', 'moment-passed', 'That moment has passed'),
                    ('notifications-off', 'notifications-off', 'Notifications are off'), ('not-found', 'no-such-page-here', 'We can.t find that page'), ('settings', 'settings', 'Ways to sign in')):
    restart(''); go(p, 4, pop=False); t = shot('31-plain-' + n, 2); ok(re.search(title, t) and 'wearing a' not in t, f'{n}: nobody wears anything')
restart('')
note('--- looks')
for name in ('Dusk', 'Midnight'):
    look(name); go('settings/mochi'); ok(preview('luggage_tag', 'bow'), f'{name}: both items show'); shot(f'40-page-{name}'); bring(item('luggage_tag')); shot(f'41-page-lower-{name}'); go(''); shot(f'42-today-{name}', 3)
look('Light')

note('--- Pro ends')
go('settings/mochi'); want_pro(False); ok(wait(TAGGED, 30), 'the Pro tags come back by themselves')
ok(preview('luggage_tag', 'bow') and worn('a') == 'luggage_tag' and worn('b') == 'bow', 'both keep what they had on'); shot('50-pro-ended')
choose('flower'); ok(has(TRY) and worn('a') == 'luggage_tag', 'another Pro item is only tried on again'); shot('51-pro-ended-trying')
choose('luggage_tag'); ok(preview('luggage_tag', 'bow') and not has(TRY), 'tapping what was on goes back to it')
go(''); seen('wearing a bow', 'Today: Bo still wears the bow'); shot('52-today-after-pro'); go('settings/mochi')

note('--- large text')
if AND: run('adb', 'shell', 'settings', 'put', 'system', 'font_scale', '2.0')
else: run('xcrun', 'simctl', 'ui', UDID, 'content_size', 'accessibility-extra-large')
restart('settings/mochi'); shot('60-large-text-top'); bring(item('bow'), lo=.15); shot('61-large-text-items')
choose('bow', lo=.15); time.sleep(2); ok(has(TRY) and has('Keep the bow'), 'large text: trying on brings the preview back'); shot('62-large-text-trying')
tap('Keep the bow'); wait('Dress up your Mochis', 10); shot('63-large-text-pro-sheet'); swipe(.9, .5); shot('64-large-text-pro-sheet-lower'); tap('Not now', must=False)
if AND: run('adb', 'shell', 'settings', 'put', 'system', 'font_scale', '1.0')
else: run('xcrun', 'simctl', 'ui', UDID, 'content_size', 'large')

if AND:
    note('--- on its side, and the size of an unfolded phone')
    for n, size, dens in (('side', None, None), ('unfolded', '2208x1840', '420'), ('low-window', '2400x1080', '420')):
        if size: run('adb', 'shell', 'wm', 'size', size); run('adb', 'shell', 'wm', 'density', dens)
        else: run('adb', 'shell', 'settings', 'put', 'system', 'accelerometer_rotation', '0'); run('adb', 'shell', 'settings', 'put', 'system', 'user_rotation', '1')
        time.sleep(4); restart('settings/mochi'); shot(f'70-{n}', 3)
        W, H = map(int, size.split('x')) if size else (2400, 1080)
        els = elements(); p = find(item('bow'), els=els)
        for _ in range(6):
            if p and p[1] < H * .95: break
            swipe(.8, .4, x=.7); p = find(item('bow'))
        if ok(p, f'{n}: the bow can be reached'): tap_at(*p); time.sleep(2); ok(has(TRY) and has('Keep the bow'), f'{n}: trying on shows in the preview'); shot(f'71-{n}-trying')
        run('adb', 'shell', 'settings', 'put', 'system', 'user_rotation', '0'); run('adb', 'shell', 'wm', 'size', 'reset'); run('adb', 'shell', 'wm', 'density', 'reset')
    W, H = 1080, 2400; time.sleep(3)

note('--- taking it off')
restart('settings/mochi'); choose(None); ok(saved('a', None), '"Nothing" takes it off'); ok(preview(None, 'bow'), 'and the preview is plain'); shot('80-nothing')
wear('b', None); ok(preview(), 'Bo takes theirs off and it shows here'); go(''); t = shot('81-today-plain'); ok('wearing a' not in t, 'Today is plain again')

note(f'passed {passes}, failed {len(fails)}')
for f in fails: note('FAILED: ' + f)
sys.exit(1 if fails else 0)
