import { transactionFingerprint } from '@/features/statements/fingerprint';

describe('transactionFingerprint', () => {
  it('ignores casing, punctuation, and extra whitespace in the note', () => {
    expect(
      transactionFingerprint('2026-05-01', 12_50, '  Coffee, MILK  '),
    ).toBe(transactionFingerprint('2026-05-01', 12_50, 'coffee milk'));
  });

  it('distinguishes dates, amounts, and descriptions', () => {
    const base = transactionFingerprint('2026-05-01', 12_50, 'coffee');
    expect(transactionFingerprint('2026-05-02', 12_50, 'coffee')).not.toBe(
      base,
    );
    expect(transactionFingerprint('2026-05-01', 12_51, 'coffee')).not.toBe(
      base,
    );
    expect(transactionFingerprint('2026-05-01', 12_50, 'tea')).not.toBe(base);
  });

  it('treats an empty note as a stable key', () => {
    expect(transactionFingerprint('2026-05-01', 100, '')).toBe(
      '2026-05-01|100|',
    );
  });
});
