#!/usr/bin/env python3
"""Mochi colours check on the iPhone simulator, driven with idb (taps, typing and the screen's
accessibility list) instead of Maestro, which was too slow to start on GitHub's Mac.
Signed in as the iPhone test couple (ios-accounts.sh); every picture goes into the log as base64
lines "SHOT|<name>|<n>|<data>" (small JPEG) with the labels on screen.
Usage: ios-idb-test.py <udid> <output dir>   (passwords come from $RUNNER_TEMP/ios-accounts.env)"""
import json, os, re, shlex, subprocess, sys, time, urllib.request, base64

UDID, OUT = sys.argv[1], os.path.abspath(sys.argv[2])
SHOTS = os.path.join(OUT, 'shots'); os.makedirs(SHOTS, exist_ok=True)
BID = 'app.farbeat'
URL, KEY = os.environ['SUPA_URL'], os.environ['SUPA_KEY']
_TAG = os.environ.get('TEST_TAG', '')
_TAG = '-' + _TAG if _TAG else ''
EMAIL = {w: f'farbeat.app+iostest{_TAG}-{w}@gmail.com' for w in 'ab'}
PW = {}
for line in open(os.path.join(os.environ.get('RUNNER_TEMP', '/tmp'), 'ios-accounts.env')):
    k, _, v = line.strip().partition('=')
    if k in ('PW_A', 'PW_B'):
        PW[k[-1].lower()] = shlex.split(v)[0]
fails = []

def note(msg): print('CHECK|' + msg, flush=True)
PT_W, PT_H = 402, 874  # iPhone 17 Pro in points; set again from a screenshot below
def run(*a, timeout=120):
    try:
        return subprocess.run(a, capture_output=True, text=True, timeout=timeout)
    except subprocess.TimeoutExpired:
        note('timeout: ' + ' '.join(a[:4])); return None

# ---- API as the test couple ----
_tok = {}
def token(who):
    if who not in _tok:
        body = json.dumps({'email': EMAIL[who], 'password': PW[who]}).encode()
        req = urllib.request.Request(URL + '/auth/v1/token?grant_type=password', body, {'apikey': KEY, 'Content-Type': 'application/json'})
        _tok[who] = json.load(urllib.request.urlopen(req, timeout=30))['access_token']
    return _tok[who]
def api(who, method, path, body=None):
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(URL + path, data, {'apikey': KEY, 'Authorization': 'Bearer ' + token(who),
        'Content-Type': 'application/json', 'Prefer': 'return=representation'}, method=method)
    try:
        r = urllib.request.urlopen(req, timeout=30); txt = r.read().decode()
        return json.loads(txt) if txt else None
    except Exception as e:
        note(f'FAIL api {who} {method} {path}: {e}'); fails.append(path); return None
def colour(who, c):
    api(who, 'POST', '/rest/v1/rpc/set_mochi_colour', {'p_colour': c}); note(f'{who} set colour {c} via the API')

# ---- screen ----
def elements():
    r = run('idb', 'ui', 'describe-all', '--udid', UDID, '--json', timeout=60)
    if not r or r.returncode: return []
    try:
        data = json.loads(r.stdout)
    except json.JSONDecodeError:
        data = [json.loads(l) for l in r.stdout.splitlines() if l.strip().startswith('{')]
    out = []
    def walk(e):
        if isinstance(e, list):
            for x in e: walk(x)
            return
        lab = (e.get('AXLabel') or '').strip(); val = (e.get('AXValue') or '')
        val = val.strip() if isinstance(val, str) else ''
        f = e.get('frame') or {}
        out.append((lab, val, f, e.get('type') or e.get('role') or ''))
        for c in e.get('children') or []: walk(c)
    walk(data)
    return out
def labels():
    seen = []
    for lab, val, f, t in elements():
        for s in (lab, val):
            if s and s not in seen: seen.append(s)
    return seen
def find(rx, last=False):
    r = re.compile(rx, re.I | re.S); hits = []
    for lab, val, f, t in elements():
        if (lab and r.fullmatch(lab)) or (val and r.fullmatch(val)):
            if f.get('width', 0) > 0 and f.get('height', 0) > 0:
                hits.append((f['x'] + f['width'] / 2, f['y'] + f['height'] / 2))
    if not hits: return None
    return hits[-1] if last else hits[0]
def tap(rx, must=True, last=False):
    p = find(rx, last)
    if not p:
        if must: note(f'FAIL could not find {rx}'); fails.append(rx)
        return False
    run('idb', 'ui', 'tap', '--udid', UDID, str(round(p[0])), str(round(p[1]))); time.sleep(1.2); return True
def has(rx): return find(rx) is not None
def wait(rx, secs=30):
    end = time.time() + secs
    while time.time() < end:
        if has(rx): return True
        time.sleep(2)
    return False
def typ(s): run('idb', 'ui', 'text', '--udid', UDID, s)
def typ_slow(s):
    # idb drops letters when it types a whole e-mail at once (seen 2026-12-30: "farbeatpp+..."), so one at a time.
    for ch in s:
        run('idb', 'ui', 'text', '--udid', UDID, ch); time.sleep(0.25)
def field_value(rx):
    r = re.compile(rx, re.I)
    for lab, val, f, t in elements():
        if lab and r.fullmatch(lab): return val
    return None
def fill(label_rx, text, secret=False):
    """Taps the field, empties it, types the text slowly and checks what landed (length only for a password)."""
    for attempt in range(1):
        tap(label_rx, must=False); time.sleep(2.0)  # let the keyboard come up before typing
        for _ in range(len(field_value(label_rx) or '') + 5): run('idb', 'ui', 'key', '--udid', UDID, '42')  # Backspace
        typ_slow(text); time.sleep(0.8)
        v = field_value(label_rx) or ''
        ok = (len(v) == len(text)) if secret else (v == text)
        if ok: return True
        note(f'{"password" if secret else "text"} field try {attempt + 1}: got {len(v)} characters' + ('' if secret else f' ({v})'))
    return False
def key_return(): run('idb', 'ui', 'key', '--udid', UDID, '40')  # HID usage 40 = Return
def swipe_up(): run('idb', 'ui', 'swipe', '--udid', UDID, str(round(PT_W / 2)), str(round(PT_H * 0.85)), str(round(PT_W / 2)), str(round(PT_H * 0.15)), '--duration', '0.5'); time.sleep(1.5)
def press_hold(x, y, secs=2.0): run('idb', 'ui', 'tap', '--udid', UDID, str(x), str(y), '--duration', str(secs)); time.sleep(1.5)
def home(): run('idb', 'ui', 'button', '--udid', UDID, 'HOME'); time.sleep(2)
def tap_frac(fx, fy):
    run('idb', 'ui', 'tap', '--udid', UDID, str(round(fx * PT_W)), str(round(fy * PT_H))); time.sleep(1.5)
def save_password_sheet():
    # iOS's own "Save Password?" pop-up hides the app from idb's list (only "Farbeat" is left), and its
    # buttons aren't listed either, so "Not Now" is tapped where it sits (left button, 63% down).
    for _ in range(3):
        if len(labels()) > 2: return
        note('tapping Not Now on the Save Password pop-up'); tap_frac(0.315, 0.626)
def popups():
    save_password_sheet()
    if has('No problem\\.'): tap('Done', must=False)  # the app's sheet after "Not now" on notifications
    for _ in range(3):
        if tap('Not Now', must=False): continue
        if tap('Allow', must=False): continue
        break
def go(path, secs=3.0):
    run('xcrun', 'simctl', 'openurl', UDID, 'farbeat://' + path)
    for _ in range(4):
        time.sleep(1.5)
        if has('Open in .*Farbeat.*'):
            tap('Open'); break
    time.sleep(secs)
    if has('Open Farbeat'): tap('Open Farbeat'); time.sleep(2)
    popups()  # the app's own "Let ... hearts reach you" sheet can come up on any page
def stop(): run('xcrun', 'simctl', 'terminate', UDID, BID); time.sleep(1)
def shot(name, secs=2.5):
    time.sleep(secs)
    if not name.startswith('w'): popups()  # a sheet that came up late (seen on the first Today) is closed first
    png = os.path.join(SHOTS, name + '.png'); jpg = os.path.join(SHOTS, name + '.jpg')
    run('xcrun', 'simctl', 'io', UDID, 'screenshot', png)
    run('sips', '-Z', '540', '-s', 'format', 'jpeg', '-s', 'formatOptions', '70', png, '--out', jpg)
    print(f'::group::Screen {name}', flush=True)
    for s in labels()[:80]: print('  ' + s.replace('\n', ' '))
    if os.path.exists(jpg):
        b = base64.b64encode(open(jpg, 'rb').read()).decode()
        for i in range(0, len(b), 3000): print(f'SHOT|{name}|{i // 3000 + 1}|{b[i:i + 3000]}')
    print('::endgroup::', flush=True)

def signed_in(): return has('Open Farbeat|Welcome back, .*|Today|Together|Your sky.*')
def log_in():
    run('xcrun', 'simctl', 'launch', UDID, BID); time.sleep(6)
    popups()
    if signed_in(): return True
    for _ in range(20):
        if has('I already have an account|Continue with email|Log in with email'): break
        time.sleep(2); popups()
    if has('I already have an account'): tap('I already have an account'); wait('Continue with email', 15)
    if has('Continue with email'): tap('Continue with email')
    if not wait('Email address', 15): note('FAIL no email page'); shot('00-email'); return False
    if not fill('Email address', EMAIL['a']) or not fill('Password', PW['a'], secret=True):
        note('typing went wrong; starting the app again for empty fields')
        stop(); return False
    key_return()  # Return on the password sends the form, as the keyboard's Go key does
    for _ in range(20):
        time.sleep(3)
        popups()
        if signed_in(): break
    ok = signed_in()
    note('signed in as Test Ada' if ok else 'FAIL sign-in did not finish'); shot('01-after-sign-in', 1)
    if has('Open Farbeat'): tap('Open Farbeat'); time.sleep(3)
    popups()
    return ok
def ensure_signed_in(where):
    if has('I already have an account|Get started|Continue with email'):
        note(f'signed out after {where} (the app restart lost the sign-in); signing in again'); fails.append('signed out after ' + where)
        for _ in range(3):
            if log_in(): break

# ---- the checks (same list as the Android mochi-test.sh) ----
run('xcrun', 'simctl', 'ui', UDID, 'appearance', 'light')
_png = os.path.join(SHOTS, 'size.png'); run('xcrun', 'simctl', 'io', UDID, 'screenshot', _png)
_r = run('sips', '-g', 'pixelWidth', '-g', 'pixelHeight', _png)
try:
    _w, _h = [int(x) for x in re.findall(r'pixel(?:Width|Height): (\d+)', _r.stdout)]
    PT_W, PT_H = round(_w / 3), round(_h / 3)
except Exception: pass
note(f'screen {PT_W} x {PT_H} points')
for _try in range(4):
    if log_in(): break
popups(); go(''); shot('02-today-default', 3)
go('settings'); swipe_up(); shot('03-settings-row')
go('settings/mochi'); shot('04-your-mochi-default')
tap('Mint, Mochi colou?r'); shot('05-ada-picked-mint', 3)
note('server says Ada colour: %s' % api('a', 'GET', '/rest/v1/profiles?select=mochi_colour&display_name=eq.Test%20Ada'))
colour('b', 'sky'); shot('06-bo-picked-sky-live', 6)
colour('b', 'mint'); shot('07-both-mint', 6)
colour('b', None); shot('08-bo-cleared', 6)
tap('Blush, Mochi colou?r'); shot('09-ada-blush-bo-default', 3)
tap('Mint, Mochi colou?r'); colour('b', 'peach'); shot('10-ada-mint-bo-peach', 6)
go(''); shot('11-today-mint-peach', 4)
swipe_up(); shot('11b-today-mint-peach-lower'); swipe_up(); shot('11c-today-mint-peach-lowest')
for n, l in [('12-together', 'together'), ('13-us', 'us'), ('14-sleep-together', 'sleep-together'), ('15-study-room', 'study-room'), ('16-recap', 'recap')]:
    go(l); shot(n, 4)
api('a', 'POST', '/rest/v1/rpc/set_home_city', {'p_city': {'id': 1880252, 'lat': 1.28967, 'lon': 103.85007, 'label': 'Singapore', 'region': None}})
api('b', 'POST', '/rest/v1/rpc/set_home_city', {'p_city': {'id': 1850147, 'lat': 35.6895, 'lon': 139.69171, 'label': 'Tokyo', 'region': None}})
go('map'); shot('17-map', 5)
if tap('Not now', must=False): shot('17b-map')
# Bo asleep now (Tokyo time): their Mochi stays Peach.
h = int(time.strftime('%H', time.gmtime(time.time() + 9 * 3600)))
api('b', 'PATCH', '/rest/v1/profiles?display_name=eq.Test%20Bo', {'sleep_start': f'{(h + 23) % 24:02d}:00', 'sleep_end': f'{(h + 2) % 24:02d}:00'})
stop(); go('', 6); ensure_signed_in('restart'); go(''); shot('18-today-bo-asleep', 4)
api('b', 'PATCH', '/rest/v1/profiles?display_name=eq.Test%20Bo', {'sleep_start': '02:00', 'sleep_end': '04:00'})
# Vibes win.
cm = api('b', 'GET', '/rest/v1/couple_members?select=couple_id') or [{}]
cid = cm[0].get('couple_id')
bid = (api('b', 'GET', '/auth/v1/user') or {}).get('id'); aid = (api('a', 'GET', '/auth/v1/user') or {}).get('id')
api('b', 'POST', '/rest/v1/vibe_checkins', {'couple_id': cid, 'user_id': bid, 'vibe': 'busy'}); note('Bo vibe busy')
stop(); go('', 6); ensure_signed_in('restart'); shot('19-today-bo-vibe-busy', 3)
api('a', 'POST', '/rest/v1/vibe_checkins', {'couple_id': cid, 'user_id': aid, 'vibe': 'need_a_hug'}); note('Ada vibe need_a_hug')
stop(); go('', 6); ensure_signed_in('restart'); shot('20-today-both-vibes', 3)
swipe_up(); shot('20b-today-my-vibe'); swipe_up(); shot('20c-today-my-vibe-lower')
go('vibe'); shot('21-vibe-page', 4)
go('settings/mochi'); shot('22-your-mochi-with-vibes')
for look in ('Dusk', 'Midnight'):
    go('settings/appearance'); tap(look + '.*'); time.sleep(2)
    go('settings/mochi'); shot(f'23-your-mochi-{look}')
    go(''); shot(f'24-today-{look}', 4)
go('settings/appearance'); tap('Light.*'); time.sleep(2)
run('xcrun', 'simctl', 'ui', UDID, 'content_size', 'accessibility-medium'); stop()
go('settings/mochi', 6); shot('25-your-mochi-large-text')
run('xcrun', 'simctl', 'ui', UDID, 'content_size', 'large')

# ---- Distance widget on the Home Screen (best effort) ----
stop(); go('', 8); home()
print('::group::Home Screen labels'); [print('  ' + s) for s in labels()[:60]]; print('::endgroup::')
shot('w01-home', 1)
press_hold(round(PT_W / 2), round(PT_H * 0.62), 2.5); shot('w02-hold', 1)
# In edit mode "Edit" sits at the top left (not in idb's list); its menu opens under it.
tap_frac(0.17, 0.037); shot('w03-edit-menu', 1)
if not tap('Add Widget', must=False):
    for fy in (0.085, 0.10, 0.115):
        tap_frac(0.28, fy); time.sleep(1)
        if has('Search Widgets|Farbeat'): break
shot('w04-gallery', 2)
if has('Search Widgets'):
    tap('Search Widgets', must=False); typ_slow('Farbeat'); shot('w05-search', 2)
    tap_frac(0.25, 0.291); time.sleep(2); shot('w06-farbeat', 2)  # the result row, not the search field
    # Farbeat's gallery has 9 pages (Quick Heart, Doodle, Song, Distance, Couple); one swipe moves a page or less.
    for _ in range(16):
        if has('Distance'): break
        run('idb', 'ui', 'swipe', '--udid', UDID, str(round(PT_W * 0.9)), str(round(PT_H * 0.40)), str(round(PT_W * 0.05)), str(round(PT_H * 0.40)), '--duration', '0.15'); time.sleep(1.2)
    note('gallery page: ' + ', '.join(x for x in labels() if x.startswith('Page') or x.startswith('Farbeat,')))
    shot('w07-distance', 1)
    print('::group::Gallery labels'); [print('  ' + x) for x in labels()[:60]]; print('::endgroup::')
    if not tap('Add Widget', must=False, last=True):
        tap_frac(0.5, 0.905); note('tapped where Add Widget usually sits')
    time.sleep(2); shot('w08-after-add', 1)
    tap('Done', must=False) or tap_frac(0.88, 0.037)
    shot('w09-home-with-widget', 3)
    # The widget close up, at full size, so its two Mochi colours can be checked from the log.
    png = os.path.join(SHOTS, 'w09-home-with-widget.png'); crop = os.path.join(SHOTS, 'w09-widget-closeup.png')
    run('sips', '-c', str(round(PT_H * 3 * 0.24)), str(round(PT_W * 3 * 0.5)), '--cropOffset', str(round(PT_H * 3 * 0.06)), '0', png, '--out', crop)
    jpg = crop[:-4] + '.jpg'; run('sips', '-s', 'format', 'jpeg', '-s', 'formatOptions', '85', crop, '--out', jpg)
    if os.path.exists(jpg):
        b = base64.b64encode(open(jpg, 'rb').read()).decode()
        for i in range(0, len(b), 3000): print(f'SHOT|w09-widget-closeup|{i // 3000 + 1}|{b[i:i + 3000]}')
    print('::group::Home Screen after'); [print('  ' + x) for x in labels()[:60]]; print('::endgroup::')
else:
    note('widget: the widget gallery did not open')
home(); shot('w10-home-end', 2)

note('failures: %d %s' % (len(fails), fails))
sys.exit(1 if fails else 0)
