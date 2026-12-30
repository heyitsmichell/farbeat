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

// Review 2026-12-30: with no vibe the Away and Digest cards fell back to Mochi's pink default, not the partner's pick.
test('the Away and Digest cards on Today take the partner’s colour when no vibe shows', () => {
  const src = readFileSync(join(root, 'app/(tabs)/index.tsx'), 'utf8');
  expect(src).toMatch(/const mochi = useMochiColours\(\)/);
  expect(src.match(/<(AwayCard|DigestCard)\s[^>]*mochiColor=\{[^}]*\}/g)?.every((m) => m.includes('?? mochi.them'))).toBe(true);
});

// Review 2026-12-30: before a pick the partner sees the default pair, so “sees your Mochi in this color too” was untrue;
// the 20-a-day limit gets its own line.
test('Your Mochi says the right thing before a pick and at the daily limit', () => {
  const src = readFileSync(join(root, 'app/settings/mochi.tsx'), 'utf8');
  expect(src).toMatch(/mine \? t\('settings\.mochi\.noteShared'.*: t\('settings\.mochi\.noteUnpicked'/);
  expect(src).toMatch(/errorCode\(e\) === 'RATE_LIMITED' \? t\('settings\.mochi\.rateLimited'\)/);
});

// Review 2026-12-30 (QA-P2-374): no ticked colour before my profile loads, one save at a time, the ring from the theme,
// and one colour read for the whole map instead of one per pin.
test('Your Mochi waits for my profile, saves one tap at a time and takes the ring from the theme', () => {
  const src = readFileSync(join(root, 'app/settings/mochi.tsx'), 'utf8');
  expect(src).toMatch(/const selected: MochiColourKey \| null = loaded \?/);
  expect(src).toMatch(/saving\.current\) return;/);
  expect(src).toMatch(/const ring = c\.link;/);
  expect(src).not.toMatch(/#[0-9A-F]{6}/i);
  expect(readFileSync(join(root, 'app/settings/index.tsx'), 'utf8')).toMatch(/mochi\.loaded \?/);
  const map = readFileSync(join(root, 'src/components/map/WorldMap.tsx'), 'utf8');
  expect(map.match(/useMochiColours\(\)/g)).toHaveLength(1);
});
