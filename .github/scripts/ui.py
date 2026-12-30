#!/usr/bin/env python3
"""Small helper for the emulator test: reads the screen with uiautomator.
  ui.py text            prints the text and labels on screen
  ui.py tap <regex>     taps the first element whose text or label matches (whole match, case-insensitive)
  ui.py has <regex>     exit 0 if such an element is on screen
  ui.py bring <regex>   scrolls down until the element sits in the middle part of the screen
"""
import re, subprocess, sys, time, xml.etree.ElementTree as ET

def dump():
    for _ in range(4):
        subprocess.run(['adb', 'shell', 'uiautomator', 'dump', '/sdcard/ui.xml'], capture_output=True, timeout=60)
        out = subprocess.run(['adb', 'shell', 'cat', '/sdcard/ui.xml'], capture_output=True, text=True, timeout=30).stdout
        if out.strip().startswith('<?xml'):
            try:
                return ET.fromstring(out)
            except ET.ParseError:
                pass
        time.sleep(2)
    return None

def nodes(root):
    for n in root.iter('node'):
        t = n.get('text') or ''
        d = n.get('content-desc') or ''
        yield n, t, d

def find(rx):
    root = dump()
    if root is None:
        return None
    r = re.compile(rx, re.I | re.S)
    for n, t, d in nodes(root):
        if (t and r.fullmatch(t)) or (d and r.fullmatch(d)):
            m = re.match(r'\[(\d+),(\d+)\]\[(\d+),(\d+)\]', n.get('bounds', ''))
            if m:
                x1, y1, x2, y2 = map(int, m.groups())
                if x2 > x1 and y2 > y1:
                    return (x1 + x2) // 2, (y1 + y2) // 2, n
    return None

cmd = sys.argv[1]
if cmd == 'text':
    root = dump()
    if root is None:
        print('(screen could not be read)'); sys.exit(0)
    for n, t, d in nodes(root):
        extra = ' [checked]' if n.get('checked') == 'true' or n.get('selected') == 'true' else ''
        if t: print(f'text: {t}{extra}')
        if d: print(f'label: {d}{extra}')
elif cmd == 'bring':
    for _ in range(10):
        hit = find(sys.argv[2])
        if hit and 500 <= hit[1] <= 1700:
            print(f'"{sys.argv[2]}" is on screen at y={hit[1]}'); sys.exit(0)
        if hit and hit[1] < 500:
            subprocess.run(['adb', 'shell', 'input', 'swipe', '540', '900', '540', '1400', '500'])
        else:
            subprocess.run(['adb', 'shell', 'input', 'swipe', '540', '1700', '540', '1100', '600'])
        time.sleep(2)
    print(f'could not bring "{sys.argv[2]}" into view'); sys.exit(1)
elif cmd in ('tap', 'has'):
    for attempt in range(6):
        hit = find(sys.argv[2])
        if hit:
            if cmd == 'tap':
                subprocess.run(['adb', 'shell', 'input', 'tap', str(hit[0]), str(hit[1])])
                print(f'tapped "{sys.argv[2]}" at {hit[0]},{hit[1]}')
            sys.exit(0)
        if cmd == 'has' and attempt >= 1:
            break
        time.sleep(2)
    print(f'not on screen: "{sys.argv[2]}"'); sys.exit(1)
