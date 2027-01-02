#!/usr/bin/env python3
"""Version 1.0.0: only the words of 2 January 2027, for a free couple.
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
finish()
