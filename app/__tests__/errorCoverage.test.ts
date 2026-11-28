import fs from 'fs';
import path from 'path';
import { ERROR_COPY } from '../src/lib/errors';

// QA-B03: every code raised by private.err('X') in the migrations has user-facing copy.
describe('ERROR_COPY covers every migration error code', () => {
  const dir = path.join(__dirname, '..', '..', 'supabase', 'migrations');
  const codes = new Set<string>();
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.sql'))) {
    for (const m of fs.readFileSync(path.join(dir, f), 'utf8').matchAll(/private\.err\('([A-Z_]+)'/g)) codes.add(m[1]);
  }
  test('found some codes', () => expect(codes.size).toBeGreaterThan(20));
  test.each([...codes])('%s has copy', (code) => expect(ERROR_COPY[code]).toBeTruthy());
});
