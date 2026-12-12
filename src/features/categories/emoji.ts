/**
 * Extracts the last grapheme cluster from user input so multi-codepoint emojis
 * (skin tones, ZWJ family/profession emojis, flags) stay intact when typing
 * into a single-emoji field.
 */
export function extractLastGrapheme(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    return '';
  }

  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    const segmenter = new Intl.Segmenter(undefined, {
      granularity: 'grapheme',
    });
    let last = '';
    for (const { segment } of segmenter.segment(trimmed)) {
      if (segment.trim()) {
        last = segment;
      }
    }
    return last;
  }

  const codePoints = Array.from(trimmed);
  return codePoints[codePoints.length - 1] ?? '';
}
