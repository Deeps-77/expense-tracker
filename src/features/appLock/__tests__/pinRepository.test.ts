import {
  attemptPin,
  clearPin,
  loadPinAttempts,
  loadPinRecord,
  markPinOnboardingSeen,
  resetPinAttempts,
  savePin,
  wasPinOnboardingSeen,
} from '../pinRepository';

const mockStore = new Map<string, string>();

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async (key: string) => mockStore.get(key) ?? null),
  setItemAsync: jest.fn(async (key: string, value: string) => {
    mockStore.set(key, value);
  }),
  deleteItemAsync: jest.fn(async (key: string) => {
    mockStore.delete(key);
  }),
}));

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

beforeEach(() => {
  mockStore.clear();
  jest.clearAllMocks();
});

describe('PIN persistence', () => {
  it('stores only a salted hash and resets attempts when saving', async () => {
    await attemptPin('0000');
    await savePin('1357', 4);

    const record = await loadPinRecord();
    expect(record?.length).toBe(4);
    expect(record?.salt).toMatch(/^[0-9a-f]{32}$/);
    expect(record?.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(record?.hash).not.toBe('1357');

    const storedValues = [...mockStore.values()];
    expect(storedValues.length).toBe(1);
    expect(storedValues.join('\n')).not.toContain('1357');
    expect(await loadPinAttempts()).toEqual({
      failedAttempts: 0,
      lockedUntil: 0,
    });
  });

  it('rejects PINs that do not match the requested length', async () => {
    await expect(savePin('123', 4)).rejects.toThrow(
      'PIN must contain exactly 4 digits.',
    );
    await expect(savePin('12a4', 4)).rejects.toThrow(
      'PIN must contain exactly 4 digits.',
    );
    await expect(savePin('1234', 6)).rejects.toThrow(
      'PIN must contain exactly 6 digits.',
    );
    expect(await loadPinRecord()).toBeNull();
    expect(mockStore.size).toBe(0);
  });

  it('ignores corrupted stored records instead of crashing', async () => {
    mockStore.set(
      'expenseTracker.appLock.config',
      JSON.stringify({ version: 1, length: 5, salt: 'x', hash: 'y' }),
    );
    expect(await loadPinRecord()).toBeNull();

    mockStore.set('expenseTracker.appLock.attempts', 'not json');
    expect(await loadPinAttempts()).toEqual({
      failedAttempts: 0,
      lockedUntil: 0,
    });
  });

  it('clears the configured PIN and attempt state', async () => {
    await savePin('2468', 4);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await attemptPin('0000', 1_000);
    }

    await clearPin();

    expect(await loadPinRecord()).toBeNull();
    expect(await loadPinAttempts()).toEqual({
      failedAttempts: 0,
      lockedUntil: 0,
    });
    expect(mockStore.size).toBe(0);
  });

  it('remembers that onboarding was offered', async () => {
    expect(await wasPinOnboardingSeen()).toBe(false);
    await markPinOnboardingSeen();
    expect(await wasPinOnboardingSeen()).toBe(true);
  });
});

describe('PIN verification throttling', () => {
  it('reports when no PIN is configured', async () => {
    await expect(attemptPin('1234')).resolves.toEqual({
      ok: false,
      reason: 'not-configured',
    });
  });

  it('allows four free misses then persists an escalating cooldown', async () => {
    await savePin('1357', 4);
    const start = 10_000_000;

    for (let attempt = 1; attempt <= 4; attempt += 1) {
      await expect(attemptPin('0000', start)).resolves.toEqual({
        ok: false,
        reason: 'incorrect',
      });
    }

    await expect(attemptPin('0000', start)).resolves.toEqual({
      ok: false,
      reason: 'cooldown',
      retryAfterMs: 30_000,
    });
    expect(await loadPinAttempts()).toEqual({
      failedAttempts: 5,
      lockedUntil: start + 30_000,
    });

    // The state survives a new module instance, like an app restart.
    jest.resetModules();
    const reloaded = jest.requireActual<typeof import('../pinRepository')>(
      '../pinRepository',
    );
    await expect(
      reloaded.attemptPin('1357', start + 10_000),
    ).resolves.toEqual({
      ok: false,
      reason: 'cooldown',
      retryAfterMs: 20_000,
    });
    expect(await reloaded.loadPinAttempts()).toEqual({
      failedAttempts: 5,
      lockedUntil: start + 30_000,
    });

    await expect(
      reloaded.attemptPin('0000', start + 30_001),
    ).resolves.toEqual({
      ok: false,
      reason: 'cooldown',
      retryAfterMs: 60_000,
    });
    expect(await reloaded.loadPinAttempts()).toEqual({
      failedAttempts: 6,
      lockedUntil: start + 30_001 + 60_000,
    });
  });

  it('resets persisted failures after a successful verification', async () => {
    await savePin('2468', 4);
    for (let attempt = 0; attempt < 4; attempt += 1) {
      await attemptPin('0000', 5_000);
    }
    expect((await loadPinAttempts()).failedAttempts).toBe(4);

    await expect(attemptPin('2468', 5_000)).resolves.toEqual({ ok: true });
    expect(await loadPinAttempts()).toEqual({
      failedAttempts: 0,
      lockedUntil: 0,
    });
    expect(mockStore.has('expenseTracker.appLock.attempts')).toBe(false);
  });

  it('blocks the correct PIN during a cooldown and accepts it afterwards', async () => {
    await savePin('2468', 4);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await attemptPin('0000', 8_000);
    }

    await expect(attemptPin('2468', 8_000 + 29_999)).resolves.toEqual({
      ok: false,
      reason: 'cooldown',
      retryAfterMs: 1,
    });

    await expect(attemptPin('2468', 8_000 + 30_000)).resolves.toEqual({
      ok: true,
    });
    expect(await loadPinAttempts()).toEqual({
      failedAttempts: 0,
      lockedUntil: 0,
    });
  });

  it('serializes overlapping attempts so a cooldown cannot be raced', async () => {
    await savePin('2468', 4);
    const now = 20_000;

    const results = await Promise.all(
      Array.from({ length: 6 }, () => attemptPin('0000', now)),
    );

    expect(results.slice(0, 4)).toEqual(
      Array.from({ length: 4 }, () => ({ ok: false, reason: 'incorrect' })),
    );
    expect(results[4]).toEqual({
      ok: false,
      reason: 'cooldown',
      retryAfterMs: 30_000,
    });
    expect(results[5]).toEqual({
      ok: false,
      reason: 'cooldown',
      retryAfterMs: 30_000,
    });
    expect(await loadPinAttempts()).toEqual({
      failedAttempts: 5,
      lockedUntil: now + 30_000,
    });
  });

  it('clears throttling state explicitly', async () => {
    await savePin('2468', 4);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await attemptPin('0000', 1_000);
    }
    await resetPinAttempts();
    await expect(attemptPin('2468', 1_000)).resolves.toEqual({ ok: true });
  });
});
