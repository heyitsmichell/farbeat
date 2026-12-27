// No page change under a sheet: a Modal that is up while the page changes blanks the app on Android (QA-P1-179).
import * as fs from 'fs';
import * as path from 'path';
import {
  SHEET_CLOSE_LIMIT_MS, createSheetGate, onUpChange, releaseSheets, sheetsMustClose, sheetsUp, startUp, stopUp, whenSheetsGone,
} from '../src/lib/sheetMotion';

const root = path.join(__dirname, '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

beforeEach(() => { jest.useFakeTimers(); });
afterEach(() => { releaseSheets(); jest.useRealTimers(); });

test('a sheet is counted once while it is up and listeners hear changes', () => {
  const heard = jest.fn();
  const off = onUpChange(heard);
  const sheet = {};
  startUp(sheet);
  startUp(sheet);
  expect(sheetsUp()).toBe(1);
  stopUp(sheet);
  stopUp(sheet);
  expect(sheetsUp()).toBe(0);
  expect(heard).toHaveBeenCalledTimes(2);
  off();
});

test('the gate goes at once without sheets', () => {
  const gate = createSheetGate(jest.fn());
  expect(gate.step(true)).toBe(true);
  expect(gate.step(false)).toBe(false);
  expect(sheetsMustClose()).toBe(false);
});

test('with a sheet up the gate asks it to close, then goes once it has gone', () => {
  const retry = jest.fn();
  const gate = createSheetGate(retry);
  const sheet = {};
  startUp(sheet);
  expect(gate.step(true)).toBe(false);
  expect(sheetsMustClose()).toBe(true);
  stopUp(sheet);
  expect(gate.step(true)).toBe(true);
  expect(sheetsMustClose()).toBe(false);
  jest.advanceTimersByTime(SHEET_CLOSE_LIMIT_MS);
  expect(retry).not.toHaveBeenCalled();
});

test('a target that goes away lets sheets open again', () => {
  const gate = createSheetGate(jest.fn());
  const sheet = {};
  startUp(sheet);
  gate.step(true);
  expect(gate.step(false)).toBe(false);
  expect(sheetsMustClose()).toBe(false);
  stopUp(sheet);
});

test('a sheet that never reports gone does not leave the app stuck', () => {
  const retry = jest.fn();
  const gate = createSheetGate(retry);
  const stuck = {};
  startUp(stuck);
  expect(gate.step(true)).toBe(false);
  jest.advanceTimersByTime(SHEET_CLOSE_LIMIT_MS - 1);
  expect(gate.step(true)).toBe(false); // asking again does not restart the clock
  jest.advanceTimersByTime(1);
  expect(retry).toHaveBeenCalledTimes(1);
  expect(gate.step(true)).toBe(true);
  expect(sheetsMustClose()).toBe(false);
  stopUp(stuck);
});

test('a one-off page change waits for the sheet, or for the limit', async () => {
  const sheet = {};
  startUp(sheet);
  const done = jest.fn();
  void whenSheetsGone().then(done);
  await jest.advanceTimersByTimeAsync(100);
  expect(done).not.toHaveBeenCalled();
  stopUp(sheet);
  await jest.advanceTimersByTimeAsync(0);
  expect(done).toHaveBeenCalledTimes(1);
  expect(sheetsMustClose()).toBe(false);

  startUp(sheet);
  void whenSheetsGone().then(done);
  await jest.advanceTimersByTimeAsync(SHEET_CLOSE_LIMIT_MS);
  expect(done).toHaveBeenCalledTimes(2);
  expect(sheetsMustClose()).toBe(false);
  stopUp(sheet);
});

test('the gate staying put does not take back a one-off request', async () => {
  const sheet = {};
  startUp(sheet);
  const done = jest.fn();
  void whenSheetsGone().then(done);
  createSheetGate(() => {}).step(false);
  expect(sheetsMustClose()).toBe(true);
  stopUp(sheet);
  await jest.advanceTimersByTimeAsync(0);
  expect(done).toHaveBeenCalledTimes(1);
});

test('Go to Ideas also works where the list is on the page, without a sheet', () => {
  expect(read('app/visit/days.tsx')).toMatch(/if \(!pinning\) \{ router\.push\('\/visit\/ideas'/);
});

// The screens themselves cannot be rendered here.
test('unpair leaves the page change to the root gate', () => {
  expect(read('app/settings/unpair.tsx')).not.toMatch(/useRouter|router\./);
});

test('the gate asks the sheet helper before it replaces the page', () => {
  expect(read('app/_layout.tsx')).toMatch(/if \(sheetGate\.step\(!!to\) && to\) \{ releaseTheme\(\); router\.replace/);
});

test('every plain Modal is counted like a sheet', () => {
  const walk = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : /\.tsx$/.test(e.name) ? [p] : [];
  });
  const missed = [...walk(path.join(root, 'app')), ...walk(path.join(root, 'src'))]
    .filter((p) => { const s = fs.readFileSync(p, 'utf8'); return /<Modal\b/.test(s) && !/useModalUp|export function SheetModal/.test(s) && !p.endsWith('LockScreen.tsx'); }); // the lock's Modal must never be closed
  expect(missed).toEqual([]);
});
