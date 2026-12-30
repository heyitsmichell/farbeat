#!/usr/bin/env python3
"""Prints the text and labels on the simulator screen, from `maestro hierarchy` (JSON on stdin)."""
import json, sys
raw = sys.stdin.read()
start = raw.find('{')
try:
    tree = json.loads(raw[start:]) if start >= 0 else {}
except json.JSONDecodeError:
    print('(no screen text)'); sys.exit(0)
seen = []
def walk(n):
    a = n.get('attributes') or {}
    for k in ('text', 'accessibilityText', 'hintText', 'value'):
        v = (a.get(k) or '').strip()
        if v and v not in seen:
            seen.append(v)
    for c in n.get('children') or []:
        walk(c)
walk(tree)
for v in seen[:120]:
    print(v.replace('\n', ' '))
