import { placeFromTz } from '../src/lib/place';

describe('placeFromTz', () => {
  test('city zones', () => {
    expect(placeFromTz('Europe/Lisbon')).toBe('Lisbon');
    expect(placeFromTz('America/New_York')).toBe('New York');
    expect(placeFromTz('America/Argentina/Buenos_Aires')).toBe('Buenos Aires');
  });
  test('generic zones have no city', () => {
    for (const z of ['GMT', 'UTC', 'Etc/GMT', 'Etc/GMT+8', 'Etc/UTC', '', null, undefined]) expect(placeFromTz(z)).toBe('');
  });
});
