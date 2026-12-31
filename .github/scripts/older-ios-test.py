#!/usr/bin/env python3
"""Older fixes that still need a look on a screen (HANDOFF §4), on GitHub's iPhone simulator, driven with idb
(the same helpers as ios-idb-test.py). Signed in as Test Ada (paired with Test Bo) and as the unpaired
Test Cy (older-accounts.sh, PLATFORM=ios); every picture goes into the log as base64 lines
"SHOT|<name>|<n>|<data>" (small JPEG) with the labels on screen.
Usage: older-ios-test.py <udid> <output dir>   (passwords come from $RUNNER_TEMP/older-accounts.env)"""
import json, os, re, shlex, subprocess, sys, time, urllib.request, base64

UDID, OUT = sys.argv[1], os.path.abspath(sys.argv[2])
SHOTS = os.path.join(OUT, 'shots'); os.makedirs(SHOTS, exist_ok=True)
BID = 'app.farbeat'
URL, KEY = os.environ['SUPA_URL'], os.environ['SUPA_KEY']
_TAG = os.environ.get('TEST_TAG', '')
_TAG = '-' + _TAG if _TAG else ''
EMAIL = {w: f'farbeat.app+oldios{_TAG}-{w}@gmail.com' for w in 'abc'}
PW = {}
for line in open(os.path.join(os.environ.get('RUNNER_TEMP', '/tmp'), 'older-accounts.env')):
    k, _, v = line.strip().partition('=')
    if k in ('PW_A', 'PW_B', 'PW_C'):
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
        # The app may fill in the last email; the tap puts the cursor in the middle of it, so delete on both
        # sides of the cursor (Backspace = 42, Delete Forward = 76).
        n = len(field_value(label_rx) or '') + 5
        for _ in range(n): run('idb', 'ui', 'key', '--udid', UDID, '42')
        for _ in range(n): run('idb', 'ui', 'key', '--udid', UDID, '76')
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

def signed_in(): return has('Open Farbeat|Welcome back, .*|Today|Together|Your sky.*|Invite your person|Pair with a code|Start a new space|Your space is ready|Make my code|Share invite')
def log_in(who='a'):
    run('xcrun', 'simctl', 'launch', UDID, BID); time.sleep(6)
    popups()
    if signed_in(): return True
    for _ in range(20):
        if has('I already have an account|Continue with email|Log in with email'): break
        time.sleep(2); popups()
    if has('I already have an account'): tap('I already have an account'); wait('Continue with email', 15)
    if has('Continue with email'): tap('Continue with email')
    if not wait('Email address', 15): note('FAIL no email page'); shot('00-email'); return False
    if not fill('Email address', EMAIL[who]) or not fill('Password', PW[who], secret=True):
        note('typing went wrong; starting the app again for empty fields')
        stop(); return False
    key_return()  # Return on the password sends the form, as the keyboard's Go key does
    for _ in range(20):
        time.sleep(3)
        popups()
        if signed_in(): break
    ok = signed_in()
    note(f'signed in as {who}' if ok else 'FAIL sign-in did not finish'); shot(f'01-after-sign-in-{who}', 1)
    if has('Open Farbeat'): tap('Open Farbeat'); time.sleep(3)
    popups()
    return ok
def ensure_signed_in(where):
    if has('I already have an account|Get started|Continue with email'):
        note(f'signed out after {where} (the app restart lost the sign-in, seen before: QA-P2-370); signing in again')
        for _ in range(3):
            if log_in(): break


# ---- helpers for these checks ----
def ok(name): note('PASS ' + name)
def bad(name): note('FAIL ' + name); fails.append(name)
def expect(name, rx, swipes=4):
    for i in range(swipes + 1):
        if has(rx): ok(name); return True
        if i < swipes: swipe_up()
    bad(f'{name} (not on screen: {rx})'); return False
def refuse(name, rx):
    if has(rx): bad(f'{name} (on screen: {rx})'); return False
    ok(name); return True
def frame_of(rx):
    r = re.compile(rx, re.I | re.S)
    for lab, val, f, t in elements():
        if (lab and r.fullmatch(lab)) or (val and r.fullmatch(val)): return f
    return None
def iso(secs_from_now):
    return time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(time.time() + secs_from_now))
def bring(rx, tries=6):
    """Scrolls until the element is in the visible part of the screen, so the picture shows it."""
    for _ in range(tries):
        f = frame_of(rx)
        if f and 90 < f.get('y', 0) < PT_H - 160: return True
        swipe_up()
    return False
def switch_rows():
    rows = []
    for lab, val, f, t in elements():
        if lab and ('switch' in str(t).lower() or str(t) == 'CheckBox' or str(val) in ('0', '1')) and f.get('height', 0) > 0 and 90 < f.get('y', 0) < PT_H - 90:
            rows.append((lab, str(val), f, t))
    return rows
def switches(name, most=3):
    """QA-P2-224: each switch row is at least 44 points high and a tap on its words turns it over once."""
    rows = switch_rows()
    for _ in range(3):
        if rows: break
        swipe_up(); rows = switch_rows()
    note(f'switch rows on {name}: ' + '; '.join(f'{l} [{t}] value={v} h={f["height"]:.0f}' for l, v, f, t in rows[:8]))
    if not rows: bad(f'QA-P2-224 {name}: no switch row found'); return
    for lab, val, f, t in rows[:most]:
        x, y = f['x'] + min(40, f['width'] / 4), f['y'] + f['height'] / 2
        def now_val():
            for l2, v2, f2, t2 in elements():
                if l2 == lab and abs(f2.get('y', 0) - f['y']) < 30: return str(v2)
            return None
        run('idb', 'ui', 'tap', '--udid', UDID, str(round(x)), str(round(y))); time.sleep(2)
        after = now_val()
        run('idb', 'ui', 'tap', '--udid', UDID, str(round(x)), str(round(y))); time.sleep(2)
        back = now_val()
        good = f['height'] >= 44 and after is not None and after != val and back == val
        (ok if good else bad)(f'QA-P2-224 switch {name} "{lab}": {f["width"]:.0f}x{f["height"]:.0f} pt, was {val}, tap on the words -> {after}, again -> {back}')

# ---- the checks ----
run('xcrun', 'simctl', 'ui', UDID, 'appearance', 'light')
_png = os.path.join(SHOTS, 'size.png'); run('xcrun', 'simctl', 'io', UDID, 'screenshot', _png)
_r = run('sips', '-g', 'pixelWidth', '-g', 'pixelHeight', _png)
try:
    _w, _h = [int(x) for x in re.findall(r'pixel(?:Width|Height): (\d+)', _r.stdout)]
    PT_W, PT_H = round(_w / 3), round(_h / 3)
except Exception: pass
note(f'screen {PT_W} x {PT_H} points')
aid = (api('a', 'GET', '/auth/v1/user') or {}).get('id'); bid = (api('b', 'GET', '/auth/v1/user') or {}).get('id')
cm = api('a', 'GET', '/rest/v1/couple_members?select=couple_id&left_at=is.null') or [{}]
cid = cm[0].get('couple_id')
hunt = (api('a', 'GET', '/rest/v1/games?select=id,status,state&kind=eq.hunt') or [None])[0]
note(f'hunt: {hunt}')

# QA-P2-236 is set up before signing in: the date is today, but no visit record matches it.
# (Restarting the app on this simulator often loses the sign-in, QA-P2-370, so the checks avoid restarts.)
note('couple date set: %s' % api('a', 'PATCH', f'/rest/v1/couples?id=eq.{cid}', {'next_visit_at': iso(-180)}))
note('get_visit: %s' % json.dumps(api('a', 'POST', '/rest/v1/rpc/get_visit', {}))[:300])
for _try in range(4):
    if log_in('a'): break
popups()
# QA-P2-178: Bo has no city; their sky follows the clock in Tokyo.
note('Tokyo time now: ' + time.strftime('%H:%M', time.gmtime(time.time() + 9 * 3600)) + ' (night 19:00 to 06:00)')
note('Bo profile: %s' % api('a', 'GET', f'/rest/v1/profiles?select=display_name,weather_lat,weather_lon,timezone&id=eq.{bid}'))
go(''); shot('02-today-partner-no-city', 3)
# QA-C07: call nudge under the revealed question.
go('prompt/today'); shot('03-prompt-revealed', 4)
expect('QA-C07 call nudge under the revealed question', r'Talk about it tonight\?'); shot('03b-prompt-call-nudge', 1)
# QA-E15: Guess my answer names the partner.
go('guess'); shot('04-guess', 4)
expect('QA-E15 guess names the partner', r'Which one did Test Bo pick\?', 2)
refuse('QA-E15 no generic pronoun', r'Which one did they pick\?')
# QA-P2-289: the ended hunt.
if hunt:
    go('games'); shot('05-play', 4); swipe_up(); shot('05b-play-lower', 1)
    refuse('QA-P2-289 ended hunt shows no time left on Play', r'.*Until .* your time.*')
    go('games/' + hunt['id']); shot('05c-hunt-page', 4)
    refuse('QA-P2-289 ended hunt page shows no time left', r'.*Until .* your time.*')
else:
    bad('QA-P2-289 no ended hunt to look at')
# QA-P2-194: delete-account wording.
go('settings/delete-account'); shot('06-delete-account', 4)
expect('QA-P2-194 delete-account wording', r'.*videos, drawings and wishes are deleted and you are unpaired\. What you did together.*30 days\..*')
shot('06b-delete-account-lower', 1)
# QA-P2-236: the date is today but no visit record matches it.
go('', 4); ensure_signed_in('Today'); shot('07-today-landing', 2)
expect('QA-P2-236 Landing today. on the countdown', r'(Next visit, )?Landing today\.?', 5)
bring(r'Next visit, Landing today\.?'); shot('07b-today-landing-card', 1)
# QA-P2-224: switch rows.
go('settings'); swipe_up(); shot('08-settings-switches', 2); switches('settings', 3)
go('settings/notifications'); shot('09-notifications', 3); switches('notifications', 2)
go('settings/appearance'); shot('10-appearance', 2); switches('appearance', 3); shot('10b-appearance-after', 1)
# Safety pages (looked at only; nothing is sent or blocked).
go('safety'); shot('11-safety', 4); swipe_up(); shot('11b-safety-lower', 1)
go('safety/report'); shot('12-safety-report', 4); swipe_up(); shot('12b-safety-report-lower', 1)
go('safety/blocked'); shot('13-safety-blocked', 4)
go('settings/report'); shot('14-settings-report', 4)
# QA-P2-143: the microphone explainer has one button on iPhone.
go('permission/microphone'); shot('15-microphone', 4)
refuse('QA-P2-143 microphone explainer has no Not now', r'Not now')
# Large text on the safety pages and the video record page.
home(); run('xcrun', 'simctl', 'ui', UDID, 'content_size', 'accessibility-large'); time.sleep(2)
go('safety', 5); ensure_signed_in('large text'); shot('16-safety-large-text', 3)
go('safety/report'); shot('17-safety-report-large-text', 3)
go('video/record'); shot('18-video-record-large-text', 5)
go('video'); shot('19-videos-large-text', 4)
home(); run('xcrun', 'simctl', 'ui', UDID, 'content_size', 'large'); time.sleep(2)
# QA-P2-219: a visit in 3 hours; the app starts the Live Activity, so "Turn on Live Activities" hides.
note('couple date set: %s' % api('a', 'PATCH', f'/rest/v1/couples?id=eq.{cid}', {'next_visit_at': iso(3 * 3600)}))
home(); time.sleep(3); go('', 8); ensure_signed_in('Today'); shot('20-today-visit-soon', 2)
go('visit'); shot('21-visit-page', 5)
refuse('QA-P2-219 no "Turn on Live Activities" while the activity runs', r'Turn on Live Activities')
home(); shot('22-home-dynamic-island', 3)
crop = os.path.join(SHOTS, '22-island.png')
run('sips', '-c', str(round(PT_H * 3 * 0.08)), str(PT_W * 3), '--cropOffset', '0', '0', os.path.join(SHOTS, '22-home-dynamic-island.png'), '--out', crop)
jpg = crop[:-4] + '.jpg'; run('sips', '-s', 'format', 'jpeg', '-s', 'formatOptions', '85', crop, '--out', jpg)
if os.path.exists(jpg):
    b = base64.b64encode(open(jpg, 'rb').read()).decode()
    for i in range(0, len(b), 3000): print(f'SHOT|22b-island|{i // 3000 + 1}|{b[i:i + 3000]}')

# ---- Test Cy, not paired: QA-P2-177 ----
run('xcrun', 'simctl', 'uninstall', UDID, BID); run('xcrun', 'simctl', 'install', UDID, os.environ['APP'])
for _try in range(4):
    if log_in('c'): break
shot('30-cy-after-sign-in', 2)
if has('Start a new space'): tap('Start a new space'); time.sleep(4)
if not has('Pair with a code instead'): go('pair', 4)
tap('Pair with a code instead', must=False); time.sleep(2); shot('31-cy-pair-with-code', 1)
tap('ABC234'); time.sleep(2); typ_slow('ZZZ234'); key_return(); time.sleep(5)
shot('32a-cy-wrong-code', 1)
tap('ZZZ234', must=False); time.sleep(3)  # the Go key closes the keyboard; open it again over the message
shot('32-cy-wrong-code-keyboard', 1)
if expect('QA-P2-177 wrong code message on screen', r'That code doesn.t match.*', 0):
    m = frame_of(r'That code doesn.t match.*')
    keys = [f for lab, val, f, t in elements() if str(t).lower() in ('key', 'keyboard') or lab in ('Q', 'W', 'E', 'A', 'space', 'return', 'go', 'Go')]
    top = min((f['y'] for f in keys if f.get('y', 0) > 0), default=None)
    note(f'message bottom {m["y"] + m["height"]:.0f}, keyboard top {top}')
    if top is None: note('QA-P2-177 keyboard edge not read; judge from picture 32-cy-wrong-code-keyboard')
    elif m['y'] + m['height'] <= top: ok('QA-P2-177 message above the keyboard')
    else: bad('QA-P2-177 message under the keyboard')

note('failures: %d %s' % (len(fails), fails))
sys.exit(1 if fails else 0)
