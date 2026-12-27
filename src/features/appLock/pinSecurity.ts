import * as Crypto from 'expo-crypto';

import type { PinLength } from './pinRules';

export interface PinRecord {
  version: 1;
  length: PinLength;
  salt: string;
  hash: string;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join(
    '',
  );
}

async function hashPin(pin: string, salt: string): Promise<string> {
  return Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    `expense-tracker-pin:${salt}:${pin}`,
  );
}

/** A random salt keeps identical PINs from producing identical hashes. */
export async function createPinRecord(
  pin: string,
  length: PinLength,
): Promise<PinRecord> {
  const salt = bytesToHex(await Crypto.getRandomBytesAsync(16));
  return {
    version: 1,
    length,
    salt,
    hash: await hashPin(pin, salt),
  };
}

export async function verifyPinRecord(
  pin: string,
  record: PinRecord,
): Promise<boolean> {
  const candidate = await hashPin(pin, record.salt);
  return candidate === record.hash;
}
