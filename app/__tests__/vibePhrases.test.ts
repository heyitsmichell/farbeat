import { VIBES, vibePhrases } from '../src/theme/tokens';

describe('vibePhrases', () => {
  it('has the right verb phrase for all five vibes', () => {
    expect(VIBES).toHaveLength(5);
    expect(vibePhrases).toEqual({
      missing_you: 'is missing you',
      busy: 'is a bit busy',
      need_a_hug: 'needs a hug',
      ready_to_call: 'is ready to call',
      sleeping: 'is out like a light',
    });
  });
  it('reads as a sentence', () => {
    expect(`Mika ${vibePhrases.need_a_hug}`).toBe('Mika needs a hug');
  });
});
