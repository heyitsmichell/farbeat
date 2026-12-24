import * as fs from 'fs';
import * as path from 'path';
import { onLeavingChange, panelOffset, sheetDurations, sheetsLeaving, startLeaving, stopLeaving } from '../src/lib/sheetMotion';

const root = path.join(__dirname, '..');

test('opening takes 200 ms for the scrim and 300 ms for the panel, closing 200 ms', () => {
  expect(sheetDurations(false)).toEqual({ scrimIn: 200, panelIn: 300, out: 200 });
});

test('the panel starts a full height below and ends in place', () => {
  expect(panelOffset(0, 420, false)).toBe(420);
  expect(panelOffset(0.5, 420, false)).toBe(210);
  expect(panelOffset(1, 420, false)).toBe(0);
});

test('reduced motion is a short fade with no movement', () => {
  expect(sheetDurations(true)).toEqual({ scrimIn: 150, panelIn: 150, out: 150 });
  expect(panelOffset(0, 420, true)).toBe(0);
});

test('a closing sheet is counted once and listeners hear when it has gone', () => {
  const heard = jest.fn();
  const off = onLeavingChange(heard);
  const sheet = {};
  startLeaving(sheet);
  startLeaving(sheet);
  expect(sheetsLeaving()).toBe(1);
  stopLeaving(sheet);
  stopLeaving(sheet);
  expect(sheetsLeaving()).toBe(0);
  expect(heard).toHaveBeenCalledTimes(2);
  off();
});

test('no screen slides a whole Modal, scrim and all', () => {
  const walk = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : /\.tsx$/.test(e.name) ? [p] : [];
  });
  const hits = [...walk(path.join(root, 'app')), ...walk(path.join(root, 'src'))]
    .filter((p) => /animationType=(?:"slide"|\{[^}]*'slide')/.test(fs.readFileSync(p, 'utf8').replace(/^\s*\/\/.*$/gm, '')));
  expect(hits).toEqual([]);
});
