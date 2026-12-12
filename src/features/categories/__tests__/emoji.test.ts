import { extractLastGrapheme } from '../emoji';

describe('extractLastGrapheme', () => {
  it('returns empty string for blank input', () => {
    expect(extractLastGrapheme('')).toBe('');
    expect(extractLastGrapheme('   ')).toBe('');
  });

  it('keeps single and multi-codepoint emojis intact', () => {
    expect(extractLastGrapheme('🚀')).toBe('🚀');
    expect(extractLastGrapheme('🛍️')).toBe('🛍️');
    expect(extractLastGrapheme('🇮🇳')).toBe('🇮🇳');
    expect(extractLastGrapheme('👨‍👩‍👧')).toBe('👨‍👩‍👧');
  });

  it('keeps only the latest emoji when another is typed after it', () => {
    expect(extractLastGrapheme('🍔🚀')).toBe('🚀');
    expect(extractLastGrapheme('🚀👨‍💻')).toBe('👨‍💻');
  });
});
