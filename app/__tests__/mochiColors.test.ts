import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = join(__dirname, '..');
const files = (dir: string): string[] => readdirSync(join(root, dir), { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? files(`${dir}/${e.name}`) : e.name.endsWith('.tsx') ? [`${dir}/${e.name}`] : []));
const screens = [...files('app'), ...files('src')];
const mochis = (file: string) => readFileSync(join(root, file), 'utf8').match(/<Mochi\s[^>]*>/g) ?? [];

/** Pages where the purple Mochi is nobody. A Mochi for a person uses MOCHI_ME or MOCHI_THEM. */
const NOBODY = [
  'app/(onboarding)/join.tsx', 'app/(onboarding)/new-or-paired.tsx', 'app/+not-found.tsx', 'app/i/[code].tsx', 'app/live-activities-off.tsx',
  'app/moment-passed.tsx', 'app/notifications-off.tsx', 'app/partner-left.tsx', 'app/settings/unpair.tsx',
  'src/components/DisconnectGoogleSheet.tsx', 'src/components/NotificationsPrompt.tsx', 'src/components/SignOutSheet.tsx',
];

test('no screen uses purple for a person', () => {
  const purple = screens.filter((f) => mochis(f).some((m) => m.includes('#DCCBFF')));
  expect(purple.sort()).toEqual([...NOBODY].sort());
  expect(mochis('src/components/NotificationsPrompt.tsx').filter((m) => m.includes('#DCCBFF'))).toHaveLength(1);
});

test('no Mochi has a person colour written into it', () => {
  expect(screens.filter((f) => mochis(f).some((m) => /#(FFE7A8|FFE3A0|FBC9D5|FFD3B8|FBF8F4)/i.test(m)))).toEqual([]);
});

// QA-P2-368 (user, 2026-12-30): the Mochi on the Study room start page is you, so it takes your picked colour.
test('the Study room start page Mochi takes your colour', () => {
  const src = readFileSync(join(root, 'app/study-room.tsx'), 'utf8');
  expect(src).toMatch(/useMochiColours\(\)/);
  expect(mochis('app/study-room.tsx').every((m) => m.includes('color={myColour}'))).toBe(true);
});
