#!/usr/bin/env python3
"""Version 1.0.0: Your Mochi colours on every page that shows them, and the words of 2 January 2027, for a free couple.
Test Ada holds the phone, Test Bo acts through the API. Pages where a colour can only be seen are judged on the pictures."""
import time
import v1_lib as L
from v1_lib import *

def preview(mine, theirs, secs=20): return wait(f'Your Mochi in {mine}, and Test Bo.s in {theirs}', secs)
def saved(who): return (api(who, 'GET', f'/rest/v1/profiles?select=mochi_colour&id=eq.{me(who)}') or [{}])[0].get('mochi_colour')
def says(path, rx, what, name=None, before=None, swipes=6, secs=3):
    """Opens a page and scrolls until the words show."""
    go(path, secs)
    if before: before()
    hit = has(rx)
    for _ in range(swipes):
        if hit: break
        swipe(.8, .35); hit = has(rx)
    ok(hit, what)
    if name: shot(name, 1)
def see(path, rx, what, name, before=None):
    """iPhone: the accessibility list leaves these words out, so the picture has to show them."""
    go(path); before and before(); ok(bring(rx, .1, .8), what); shot(name, 1)
def never(rx, what): ok(not has(rx), what)

setup_screen()
profile('a', timezone='Etc/UTC' if AND else 'GMT'); awake('a', 0); awake('b', 9)
ok((rpc('a', 'get_pro_status') or {}).get('pro') is False, 'the couple has no Farbeat Pro')
if not ok(log_in('a'), 'signed in as Test Ada'): shot('00-sign-in-failed'); finish()
go(''); shot('01-today-default', 3)

note('--- the picker')
go('settings'); ok(bring('Your Mochi.*', .2, .85), 'Settings has the Your Mochi row'); shot('02-settings-row')
go('settings/mochi'); ok(preview('Butter', 'Blush'), 'nobody picked: Ada Butter, Bo Blush'); shot('03-picker-default')
tap('Mint, Mochi color'); ok(preview('Mint', 'Blush') and until(lambda: saved('a') == 'mint'), 'Ada picks Mint and it saves'); shot('04-ada-mint')
colour('b', 'sky'); ok(preview('Mint', 'Sky'), 'Bo picks Sky and it shows here by itself'); shot('05-bo-sky-live')
colour('b', 'mint'); ok(preview('Mint', 'Mint'), 'both Mint'); shot('06-both-mint')
colour('b', None); ok(preview('Mint', 'Blush'), 'Bo clears theirs: Blush again'); shot('07-bo-cleared')
tap('Blush, Mochi color'); ok(preview('Blush', 'Butter'), 'Ada takes Blush while Bo has none: Bo turns Butter'); shot('08-blush-clash')
for c in ('Cloud', 'Sky', 'Butter', 'Peach', 'Mint'): tap(f'{c}, Mochi color'); ok(wait(f'Your Mochi in {c}, .*', 15) and until(lambda: saved('a') == c.lower()), f'{c} can be picked and saves')
colour('b', 'peach'); ok(preview('Mint', 'Peach'), 'Ada Mint, Bo Peach for the other pages')

note('--- the other pages')
go(''); shot('10-today', 3); swipe(.85, .25); shot('10b-today-lower')
for n, p in (('together', 'together'), ('us', 'us'), ('sleep-together', 'sleep-together'), ('study-room', 'study-room'), ('recap', 'recap'), ('hold-hands', 'hold-hands'), ('welcome-back', 'welcome-back')):
    go(p, 4); shot('11-' + n, 2)
for w, i, la, lo, n in (('a', 1880252, 1.28967, 103.85007, 'Singapore'), ('b', 1850147, 35.6895, 139.69171, 'Tokyo')):
    rpc(w, 'set_home_city', {'p_city': {'id': i, 'lat': la, 'lon': lo, 'label': n, 'region': None}})
restart(''); go('map', 5, pop=False); tap('Not now', must=False); t = shot('12-map', 4); ok('Test Bo' in t and 'Tokyo' in t, 'the map names Test Bo in Tokyo')

note('--- vibes, asleep')
h = int(time.strftime('%H', time.gmtime(time.time() + 9 * 3600)))
profile('b', sleep_start=f'{(h + 23) % 24:02d}:00', sleep_end=f'{(h + 2) % 24:02d}:00'); restart(''); shot('13-today-bo-asleep', 4); awake('b', 9)
vibe('b', 'busy', 'a busy afternoon'); restart(''); ok(wait('a busy afternoon'), 'Bo is busy'); shot('14-today-bo-busy', 2)
vibe('a', 'need_a_hug'); restart(''); bring('Need a hug.*', .3, .85); shot('15-today-my-vibe', 2)
go('vibe', 4); shot('16-vibe-page'); go('settings/mochi'); ok(preview('Mint', 'Peach'), 'a vibe leaves the picked colours alone'); shot('17-picker-with-vibes')

note('--- looks and large text')
for name in ('Dusk', 'Midnight'):
    look(name); go('settings/mochi'); ok(preview('Mint', 'Peach'), f'{name}: the picker shows'); shot(f'20-picker-{name}'); go(''); shot(f'21-today-{name}', 3)
look('Light')
large_text(True); restart('settings/mochi'); ok(preview('Mint', 'Peach'), 'largest text: the picker shows'); shot('22-picker-large-text')
ok(bring('Cloud, Mochi color', .1, .95), 'largest text: the last color can be reached'); shot('23-picker-large-text-lower')
large_text(False); restart('')

note('--- the new words')
says('doodle', 'Draw on Test Bo.s Home Screen', 'Doodle: "Home Screen"', '30-doodle', secs=4)
says('paywall', '.*plans and cozy evenings.*', 'Pro page: "cozy evenings"', '31-pro-cozy', secs=4)
says('paywall', '.*on their Home Screen.*', 'Pro page: "on their Home Screen"', secs=4)
says('sleep-together', '(Your Mochi breathes on its own for now.*|Your Mochis breathe at the same pace.*)', 'Fall asleep together: "Your Mochi breathes"', '32-sleep-together', secs=4)
if AND: says('settings/appearance', 'In dark looks, Mochi stops breathing.*|.*Calmer at night.*In dark looks, Mochi stops breathing.*', 'Appearance: "Mochi stops breathing"', '33-appearance')
else: see('settings/appearance', 'Calmer at night', 'Appearance: Calmer at night shows (the words under it are judged on the picture)', '33-appearance')
says('settings/appearance', '.*Kilometers.*', 'Appearance: "Kilometers"', '34-kilometers')
says('settings/legal', '.*Licenses.*', 'Privacy and terms: "Licenses"', '35-legal-licenses')
says('settings/licences', 'Open-source licenses', 'Licenses page: title'); ok(has('.*to read its license text.*'), 'Licenses page: "license text"'); shot('36-licenses')
def open_row(rx):
    def f():
        if bring(rx, .1, .9): tap(rx)
        time.sleep(1.5)
    return f
says('settings/pro', '.*(Cancel any time in|Canceling never removes).*', 'Farbeat Pro: "How canceling works"', '37-pro-canceling', before=open_row('How canceling works'))
says('settings/help', '.*from your Home Screen and it fills in.*', 'Help: "Home Screen"', '38-help', before=open_row('Widgets.*')) if AND else see('settings/help', 'Widgets. Open', 'Help: the Widgets answer opens (the words are judged on the picture)', '38-help', open_row('Widgets. Closed'))
says('settings/appearance', 'Home Screen widget', 'Appearance: "Home Screen widget"', '39-widget-look')
OLD = '(?s).*(licence|Licence|kilometre|Kilometre|cosy|Customise|cancelled|Cancelling|cancelling|home screen|your mochi|Happy mochi|Busy mochi).*'
for p in ('', 'doodle', 'paywall', 'sleep-together', 'settings', 'settings/appearance', 'settings/legal', 'settings/licences', 'settings/pro', 'settings/help', 'settings/notifications', 'map', 'map/city', 'add-widget', 'settings/mochi', 'vibe'):
    go(p, 3); bad = []
    for _ in range(4):
        bad += [e[0][:80] for e in elements() if re.fullmatch(OLD, e[0])]; swipe(.8, .3)
    ok(not bad, f'{p or "Today"}: none of the old spellings' + (f' {bad[:3]}' if bad else ''))

note('--- the Distance widget on the Home Screen')
if AND:
    restart('map'); time.sleep(4); tap('Not now', must=False)
    ok(tap('Keep this line close.*|.*Add the distance widget.*'), 'the map offers the widget'); time.sleep(3)
    tap('Add to Home Screen'); time.sleep(4); ok(tap('Add to home screen|Add automatically|Add', must=False, last=True), 'the phone asks and adds it'); time.sleep(4)
    def widget(n):
        go('', 8); home(); time.sleep(4); t = shot(n, 2); return ok(re.search('kilomet|miles|between you', t), f'{n}: the widget is on the Home Screen')
    widget('50-widget-mint-peach'); colour('b', 'sky'); widget('51-widget-bo-sky'); colour('b', None); widget('52-widget-bo-none')
    colour('b', 'peach'); run('adb', 'shell', 'cmd', 'uimode', 'night', 'yes'); widget('53-widget-dark'); run('adb', 'shell', 'cmd', 'uimode', 'night', 'no')
else:
    def frac(x, y): tap_at(x * W, y * H)
    restart(''); time.sleep(5); home(); run('idb', 'ui', 'tap', '--udid', UDID, str(round(W / 2)), str(round(H * .62)), '--duration', '2.5'); time.sleep(2)
    frac(.17, .037); time.sleep(1)
    if not tap('Add Widget', must=False):
        for fy in (.085, .10, .115):
            frac(.28, fy); time.sleep(1)
            if has('Search Widgets|Farbeat'): break
    time.sleep(2)
    if ok(has('Search Widgets'), 'the widget gallery opens'):
        tap('Search Widgets', must=False); typ('Farbeat'); time.sleep(2); frac(.25, .291); time.sleep(3)
        for _ in range(16):
            if has('Distance'): break
            run('idb', 'ui', 'swipe', '--udid', UDID, str(round(W * .9)), str(round(H * .4)), str(round(W * .05)), str(round(H * .4)), '--duration', '0.15'); time.sleep(1.2)
        ok(has('Distance'), 'Farbeat\'s gallery has the Distance widget')
        if not tap('Add Widget', must=False, last=True): frac(.5, .905)
        time.sleep(2); tap('Done', must=False) or frac(.88, .037); shot('50-distance-widget', 4)
finish()
