#!/usr/bin/env python3
"""Shared helpers of the version 1.0.0 device test, the same on Android (adb) and iPhone (idb): API calls as the test
people (v1-accounts.sh), reading and tapping the screen, pictures into the log as "SHOT|<name>|<n>|<data>" lines,
sign-in, and cutting the app's network. Passwords come from a file in the runner's temp folder and are never printed.
Used by v1_mochi.py and v1_flows.py: <script> android|iphone <output dir> [udid]"""
import base64, json, os, re, shlex, subprocess, sys, time, urllib.error, urllib.request
import xml.etree.ElementTree as ET

OS, OUT = sys.argv[1], os.path.abspath(sys.argv[2])
UDID = sys.argv[3] if len(sys.argv) > 3 else ''
AND = OS == 'android'
SHOTS = os.path.join(OUT, 'shots'); os.makedirs(SHOTS, exist_ok=True)
BID = 'app.farbeat'
URL, KEY = os.environ['SUPA_URL'], os.environ['SUPA_KEY']
EMAIL = {w: f"farbeat.app+v1{os.environ['PLATFORM']}{os.environ['GROUP']}-{os.environ['TEST_TAG']}-{w}@gmail.com" for w in 'abcd'}
PW = {}
for line in open(os.path.join(os.environ.get('RUNNER_TEMP', '/tmp'), 'v1-accounts.env')):
    k, _, v = line.strip().partition('=')
    if k in ('PW_A', 'PW_B', 'PW_C', 'PW_D'): PW[k[-1].lower()] = shlex.split(v)[0]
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

# ---- API as the test people ----
CUT = False
def root_curl(req):
    """The Mac's own network is cut for the normal user (and so for the simulator); root still gets through."""
    cfg = [f'url = "{req.full_url}"', f'request = "{req.get_method()}"'] + [f'header = "{k}: {v}"' for k, v in req.header_items()]
    if req.data: cfg.append('data = ' + json.dumps(req.data.decode()))
    r = subprocess.run(['sudo', 'curl', '-sS', '--max-time', '30', '--fail-with-body', '-K', '-'], input='\n'.join(cfg), capture_output=True, text=True)
    if r.returncode: raise RuntimeError('curl ' + (r.stdout or r.stderr)[:200])
    return r.stdout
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
            txt = root_curl(req) if CUT and not AND else urllib.request.urlopen(req, timeout=30).read().decode()
            return json.loads(txt) if txt else None
        except urllib.error.HTTPError as e:
            msg = e.read().decode()[:300]
            if quiet: return {'error': msg}
            ok(False, f'api {who} {method} {path}: {e.code} {msg}'); return None
        except Exception as e:
            err = e; time.sleep(3)
    ok(False, f'api {who} {method} {path}: {err}'); return None
ID = {}
def me(w):
    if w not in ID: ID[w] = api(w, 'GET', '/auth/v1/user')['id']
    return ID[w]
def rpc(who, fn, body=None, **k): return api(who, 'POST', '/rest/v1/rpc/' + fn, body or {}, **k)
def colour(who, c): rpc(who, 'set_mochi_colour', {'p_colour': c}); note(f'{who} colour {c} (API)')
def couple(w): return api(w, 'GET', '/rest/v1/couple_members?select=couple_id&left_at=is.null')[0]['couple_id']
def profile(w, **v): return api(w, 'PATCH', f'/rest/v1/profiles?id=eq.{me(w)}', v)
def vibe(who, v, words=None):
    api(who, 'POST', '/rest/v1/vibe_checkins', {'couple_id': couple(who) if not CUT else CID[who], 'user_id': me(who), 'vibe': v, **({'note': words} if words else {})}); note(f'{who} vibe {v}' + (f' "{words}"' if words else ''))
CID = {}
def awake(who, zone_hours, minute='00'):
    """A sleep window ten hours from now, so nobody is asleep."""
    h = int(time.strftime('%H', time.gmtime(time.time() + zone_hours * 3600)))
    profile(who, sleep_start=f'{(h + 10) % 24:02d}:00', sleep_end=f'{(h + 12) % 24:02d}:{minute}')
def until(f, secs=20, every=2):
    end = time.time() + secs
    while True:
        v = f()
        if v: return v
        if time.time() > end: return v
        time.sleep(every)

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
def spoken(rx):
    """Would a screen reader come to these words? Not when they sit inside something with a label of its own.
    idb lists only what VoiceOver can reach; Android's list also holds the hidden words, so there the parents are checked."""
    if not AND: return has(rx)
    elements(); r = re.compile(rx, re.I | re.S)
    try: root = ET.fromstring(run('adb', 'shell', 'cat', '/sdcard/ui.xml', timeout=30).stdout)
    except ET.ParseError: return False
    def walk(n, hidden):
        if r.fullmatch(n.get('text') or '') and not hidden: return True
        return any(walk(k, hidden or bool(n.get('content-desc'))) for k in n)
    return walk(root, False)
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

# ---- typing and signing in ----
def key_return(): run('adb', 'shell', 'input', 'keyevent', '66') if AND else run('idb', 'ui', 'key', '--udid', UDID, '40')
def hide_keyboard():
    if AND and 'mInputShown=true' in (run('adb', 'shell', 'dumpsys', 'input_method').stdout or ''): run('adb', 'shell', 'input', 'keyevent', '111'); time.sleep(1)
def typ(s):
    if AND: run('adb', 'shell', 'input', 'text', shlex.quote(s.replace(' ', '%s'))); return
    for ch in s: run('idb', 'ui', 'text', '--udid', UDID, ch); time.sleep(.2)
def field_value(rx):
    r = re.compile(rx, re.I)
    if AND:
        elements()
        x = run('adb', 'shell', 'cat', '/sdcard/ui.xml').stdout
        try: root = ET.fromstring(x)
        except ET.ParseError: return ''
        for n in root.iter('node'):
            if r.fullmatch(n.get('content-desc') or '') or (n.get('class') == 'android.widget.EditText' and r.fullmatch(n.get('hint') or '')):
                t = n.get('text') or ''; return '' if t == (n.get('hint') or None) else t
        return ''
    d = run('idb', 'ui', 'describe-all', '--udid', UDID, '--json', timeout=60); d = d.stdout if d else '[]'
    try: data = json.loads(d)
    except json.JSONDecodeError: data = [json.loads(l) for l in d.splitlines() if l.startswith('{')]
    def walk(es):
        for e in es:
            if r.fullmatch(e.get('AXLabel') or ''): yield e.get('AXValue') or ''
            yield from walk(e.get('children') or [])
    return max(walk(data), key=len, default='')  # a heading can have the same words as the box under it
def fill(rx, text, secret=False, tries=3):
    for i in range(tries):
        tap(rx, must=False, last=not AND); time.sleep(1.5)
        n = len(field_value(rx)) + (3 if i or not AND else 0)
        for code in (('67', '112') if AND else ('42', '76')):
            if not n: break
            if AND: run('adb', 'shell', 'input', 'keyevent', *([code] * n))
            else:
                run('idb', 'ui', 'key-sequence', '--udid', UDID, *([code] * n), timeout=120)
        if not AND: time.sleep(2)
        typ(text); time.sleep(.8); v = field_value(rx)
        for _ in range(8 if not AND else 0):  # GitHub's Macs can be slow: the letters arrive later
            if len(v) >= len(text): break
            time.sleep(2); v = field_value(rx)
        if (len(v) == len(text) if secret else v == text): return True
        note(f'{"a secret" if secret else "the"} field got {len(v)} of {len(text)} characters (try {i + 1})')
    return False
SIGNED = 'Open Farbeat|Welcome back, .*|Today.*|Test .+s sky.*|Send Test .+ a heart.*|Hold hands|Together|Your sky.*|Invite your person|Pair with a code|Your space is ready|A little about you|Start a new space'
OUT_RX = 'I already have an account|Get started|Continue with email|Log in with email'
def launch():
    if AND: run('adb', 'shell', 'monkey', '-p', BID, '-c', 'android.intent.category.LAUNCHER', '1')
    else: run('xcrun', 'simctl', 'launch', UDID, BID)
    time.sleep(6)
def log_in(who='a', tries=4):
    for i in range(tries):
        launch(); popups()
        wait(OUT_RX + '|' + SIGNED, 40); popups()
        if has(SIGNED) and not has(OUT_RX): return True
        if has('I already have an account'): tap('I already have an account'); wait('Continue with email', 15)
        if has('Continue with email'): tap('Continue with email')
        if wait('Email address', 15) and fill('Email address', EMAIL[who]) and fill('Password', PW[who], secret=True):
            key_return()
            for _ in range(15):
                time.sleep(3); popups()
                if has(SIGNED) and not has('Log in with email'): break
            if has('Open Farbeat'): tap('Open Farbeat'); time.sleep(3)
            popups()
            if has(SIGNED) and not has('Log in with email'): return True
        note(f'sign-in try {i + 1} did not finish'); stop()
    return False
def restart(path='', who='a'):
    stop(); go(path, 7)
    if has(OUT_RX):
        note('the restart lost the sign-in; signing in again'); log_in(who); go(path, 4)
    popups()
def fresh_app(app):
    """Takes the app off the phone and puts it (or another build) back, so nothing is left of the last person."""
    stop()
    if AND:
        run('adb', 'uninstall', BID); r = run('adb', 'install', app, timeout=300)
        run('adb', 'shell', 'pm', 'grant', BID, 'android.permission.POST_NOTIFICATIONS')
    else: run('xcrun', 'simctl', 'uninstall', UDID, BID); r = run('xcrun', 'simctl', 'install', UDID, app)
    return ok(r and r.returncode == 0, 'the app installs')
def large_text(on):
    if AND: run('adb', 'shell', 'settings', 'put', 'system', 'font_scale', '2.0' if on else '1.0')
    else: run('xcrun', 'simctl', 'ui', UDID, 'content_size', 'accessibility-extra-large' if on else 'large')
    time.sleep(2)
def look(name): go('settings/appearance'); bring(name + '.*', .15, .9); tap(name + '.*'); time.sleep(2)
def home():
    if AND: run('adb', 'shell', 'input', 'keyevent', 'KEYCODE_HOME')
    else: run('idb', 'ui', 'button', '--udid', UDID, 'HOME')
    time.sleep(2)

# ---- the network ----
RULES = [('iptables', 'OUTPUT', '--dport'), ('iptables', 'INPUT', '--sport'), ('ip6tables', 'OUTPUT', '--dport'), ('ip6tables', 'INPUT', '--sport')]
def reaches():
    """Can the phone reach the server?"""
    if AND: return 'rc0' in run('adb', 'shell', f'nc -w 6 {URL.split("//")[1]} 443 </dev/null >/dev/null 2>&1; echo rc$?').stdout
    r = run('curl', '-s', '-o', '/dev/null', '-m', '6', '-w', '%{http_code}', URL + '/auth/v1/health')
    return bool(r and re.fullmatch(r'[2-5]\d\d', r.stdout))
def cut():
    """The phone still thinks it is online, but nothing gets through: what a dead Wi-Fi or a tunnel does."""
    global CUT
    for w in 'ab': token(w); me(w); CID.setdefault(w, couple(w))
    ok(reaches(), 'before: the server can be reached')
    if AND:
        run('adb', 'root'); time.sleep(3); run('adb', 'wait-for-device')
        for t, chain, port in RULES:
            for proto in ('tcp', 'udp'): run('adb', 'shell', t, '-I', chain, '-p', proto, port, '443', '-j', 'DROP')
    else:
        rules = 'block drop out quick proto { tcp, udp } from any to any port 443 user runner\nblock drop in quick proto { tcp, udp } from any port 443 to any user runner\n'
        subprocess.run(['sudo', 'pfctl', '-f', '-'], input=rules, capture_output=True, text=True); run('sudo', 'pfctl', '-e')
    CUT = True
    return ok(not reaches(), 'the network is cut')
def mend():
    global CUT
    if AND:
        for t, chain, port in RULES:
            for proto in ('tcp', 'udp'): run('adb', 'shell', t, '-D', chain, '-p', proto, port, '443', '-j', 'DROP')
    else: run('sudo', 'pfctl', '-d')
    CUT = False; note(time.strftime('network back at %H:%M:%S UTC', time.gmtime()))
def setup_screen():
    global W, H
    if AND: run('adb', 'shell', 'cmd', 'uimode', 'night', 'no'); return
    run('xcrun', 'simctl', 'ui', UDID, 'appearance', 'light')
    shot0 = os.path.join(SHOTS, 'size.png'); run('xcrun', 'simctl', 'io', UDID, 'screenshot', shot0)
    m = re.findall(r'pixel(?:Width|Height): (\d+)', run('sips', '-g', 'pixelWidth', '-g', 'pixelHeight', shot0).stdout)
    if len(m) == 2: W, H = round(int(m[0]) / 3), round(int(m[1]) / 3)
def finish():
    note(f'passed {passes}, failed {len(fails)}')
    for f in fails: note('FAILED: ' + f)
    sys.exit(1 if fails else 0)
