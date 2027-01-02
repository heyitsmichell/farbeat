#!/usr/bin/env python3
"""Small helper for the emulator test: reads the screen with uiautomator.
  ui.py text            prints the text and labels on screen
  ui.py tap <regex>     taps the first element whose text or label matches (whole match, case-insensitive)
  ui.py has <regex>     exit 0 if such an element is on screen
  ui.py bring <regex>   scrolls down until the element sits in the middle part of the screen
  ui.py switches <name> [max]  for each switch row on screen (up to max): its height in dp, then a tap on its
                        text (left part of the row) must turn it over once, and a second tap back (QA-P2-224)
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

def density():
    out = subprocess.run(['adb', 'shell', 'wm', 'density'], capture_output=True, text=True).stdout
    m = re.findall(r'(\d+)', out)
    return int(m[-1]) / 160 if m else 2.625

def switch_rows():
    root = dump()
    rows = []
    if root is None:
        return rows
    for n in root.iter('node'):
        if n.get('checkable') == 'true' and n.get('enabled', 'true') == 'true':
            m = re.match(r'\[(\d+),(\d+)\]\[(\d+),(\d+)\]', n.get('bounds', ''))
            if not m:
                continue
            x1, y1, x2, y2 = map(int, m.groups())
            if y2 - y1 < 5 or y1 < 120 or y2 > 2250:
                continue
            label = n.get('content-desc') or n.get('text') or ''
            # The drawn switch inside a row is hidden from screen readers but still listed here: skip it,
            # and skip radio rows (Appearance's looks), which are not switches.
            if not label or 'Radio' in (n.get('class') or ''):
                continue
            rows.append({'label': label, 'cls': n.get('class') or '', 'checked': n.get('checked') == 'true', 'b': (x1, y1, x2, y2)})
    return rows

def row_of(label):
    for r in switch_rows() or switch_rows():
        if r['label'] == label:
            return r
    return None

def checked_of(label):
    r = row_of(label)
    return r['checked'] if r else None

def a11y_labels():
    # --compressed leaves out what screen readers skip (views hidden from accessibility).
    subprocess.run(['adb', 'shell', 'uiautomator', 'dump', '--compressed', '/sdcard/ui-a11y.xml'], capture_output=True, timeout=60)
    out = subprocess.run(['adb', 'shell', 'cat', '/sdcard/ui-a11y.xml'], capture_output=True, text=True, timeout=30).stdout
    try:
        root = ET.fromstring(out)
    except ET.ParseError:
        return None
    return [(n.get('content-desc') or n.get('text') or '') for n in root.iter('node') if (n.get('content-desc') or n.get('text'))]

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
elif cmd == 'a11y':
    labs = a11y_labels()
    if labs is None: print('(screen could not be read)'); sys.exit(0)
    for l in labs: print('a11y: ' + l)
elif cmd == 'switches':
    name, most = sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 3
    d = density(); rows = switch_rows(); bad = 0
    if not rows:
        print(f'CHECK|FAIL switches {name}: no switch row on screen'); sys.exit(1)
    for r in rows[:most]:
        x1, y1, x2, y2 = r['b']; h = (y2 - y1) / d; w = (x2 - x1) / d
        before = r['checked']
        # A tap on the words, well left of the switch itself.
        tx, ty = x1 + min(60, (x2 - x1) // 4), (y1 + y2) // 2
        subprocess.run(['adb', 'shell', 'input', 'tap', str(tx), str(ty)]); time.sleep(2.5)
        now = row_of(r['label'])
        after = now['checked'] if now else None
        # The row can move after the first tap (Your city adds a line above it), so it is found again.
        if now:
            nx1, ny1, nx2, ny2 = now['b']; tx, ty = nx1 + min(60, (nx2 - nx1) // 4), (ny1 + ny2) // 2
        subprocess.run(['adb', 'shell', 'input', 'tap', str(tx), str(ty)]); time.sleep(2.5)
        back = checked_of(r['label'])
        # 44 dp is 115.5 px on this screen, drawn as 115 px: allow that half pixel.
        ok = h >= 43.5 and after is not None and after != before and back == before
        bad += 0 if ok else 1
        print(f'CHECK|{"PASS" if ok else "FAIL"} switch {name} "{r["label"]}": row {w:.0f}x{h:.0f} dp, '
              f'{r["cls"].split(".")[-1]}, was {"on" if before else "off"}, tap on the words -> {after}, second tap -> {back}')
    sys.exit(1 if bad else 0)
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
