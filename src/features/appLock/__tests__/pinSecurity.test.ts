import * as Crypto from 'expo-crypto';

import { createPinRecord, verifyPinRecord } from '../pinSecurity';

jest.mock('expo-crypto', () => {
  const mockDigest = (value: string): string => {
    let state = 0x811c9dc5;
    for (let index = 0; index < value.length; index += 1) {
      state = Math.imul(state ^ value.charCodeAt(index), 0x01000193) >>> 0;
    }
    const parts: string[] = [];
    for (let round = 0; round < 8; round += 1) {
      state = Math.imul(state ^ (state >>> 15), 0x2c1b3c6d + round) >>> 0;
      parts.push(state.toString(16).padStart(8, '0'));
    }
    return parts.join('');
  };
  let randomCounter = 0;
  return {
    CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
    getRandomBytesAsync: jest.fn(async (length: number) => {
      randomCounter += 1;
      return Uint8Array.from(
        { length },
        (_, index) => (randomCounter * 53 + index * 17) & 0xff,
      );
    }),
    digestStringAsync: jest.fn(async (_algorithm: string, value: string) =>
      mockDigest(value),
    ),
  };
});

describe('PIN record security', () => {
  it('stores a salted hash, not the plaintext PIN', async () => {
    const record = await createPinRecord('1357', 4);

    expect(record.version).toBe(1);
    expect(record.length).toBe(4);
    expect(record.salt).toMatch(/^[0-9a-f]{32}$/);
    expect(record.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(record.hash).not.toContain('1357');
    expect(JSON.stringify(record)).not.toContain('1357');
    expect(Crypto.digestStringAsync).toHaveBeenCalledWith(
      'SHA-256',
      `expense-tracker-pin:${record.salt}:1357`,
    );
  });

  it('uses a fresh salt so identical PINs get different hashes', async () => {
    const first = await createPinRecord('123456', 6);
    const second = await createPinRecord('123456', 6);

    expect(first.salt).not.toBe(second.salt);
    expect(first.hash).not.toBe(second.hash);
    expect(await verifyPinRecord('123456', first)).toBe(true);
    expect(await verifyPinRecord('123456', second)).toBe(true);
  });

  it('verifies only the matching PIN and rejects tampered records', async () => {
    const record = await createPinRecord('2468', 4);

    expect(await verifyPinRecord('2468', record)).toBe(true);
    expect(await verifyPinRecord('2469', record)).toBe(false);
    expect(await verifyPinRecord('24680', record)).toBe(false);
    expect(
      await verifyPinRecord('2468', {
        ...record,
        hash: `${record.hash.slice(0, -1)}0`,
      }),
    ).toBe(false);
  });
});
