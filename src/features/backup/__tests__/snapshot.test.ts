import {
  cloneSampleSnapshot,
  makeEmptySnapshot,
  makeSampleSnapshot,
} from '../__fixtures__/sampleBackup';
import {
  BACKUP_FORMAT,
  BACKUP_VERSION,
  BackupValidationError,
  MAX_BACKUP_BYTES,
  parseBackupJson,
  serializeBackupSnapshot,
  summarizeBackup,
  utf8ByteLength,
  validateBackupSnapshot,
} from '../snapshot';

import type { BackupSnapshot } from '../snapshot';

describe('backup snapshots', () => {
  it('round-trips every financial table, including soft-deleted rows', () => {
    const snapshot = makeSampleSnapshot();
    const parsed = parseBackupJson(serializeBackupSnapshot(snapshot));

    expect(parsed).toEqual(snapshot);
    expect(parsed.format).toBe(BACKUP_FORMAT);
    expect(parsed.version).toBe(BACKUP_VERSION);

    // Soft deletes and archived flags are preserved, not filtered out.
    expect(parsed.data.accounts[1]?.deletedAt).toBe(1_710_000_000_000);
    expect(parsed.data.accounts[1]?.archived).toBe(true);
    expect(parsed.data.transactions[0]?.deletedAt).toBe(1_700_000_007_200);
    expect(parsed.data.accountOpeningBalances[1]?.deletedAt).toBe(
      1_700_000_002_200,
    );
    expect(parsed.data.categories[1]?.deletedAt).toBe(1_700_000_004_200);
  });

  it('summarizes row counts per table', () => {
    expect(summarizeBackup(makeSampleSnapshot())).toEqual({
      accounts: 2,
      categories: 2,
      transactions: 2,
      budgetLimits: 1,
      budgets: 1,
      savingsGoals: 1,
      goalContributions: 1,
      statementImports: 1,
      statementTemplates: 1,
      settings: 1,
    });
    expect(summarizeBackup(makeEmptySnapshot())).toEqual({
      accounts: 0,
      categories: 0,
      transactions: 0,
      budgetLimits: 0,
      budgets: 0,
      savingsGoals: 0,
      goalContributions: 0,
      statementImports: 0,
      statementTemplates: 0,
      settings: 0,
    });
  });

  it('measures UTF-8 bytes without Buffer', () => {
    expect(utf8ByteLength('abc')).toBe(3);
    expect(utf8ByteLength('é')).toBe(2);
    expect(utf8ByteLength('₹')).toBe(3);
    expect(utf8ByteLength('😀')).toBe(4);
    expect(utf8ByteLength('a😀é')).toBe(7);
  });
});

describe('backup validation', () => {
  function expectInvalid(
    mutate: (snapshot: BackupSnapshot | Record<string, unknown>) => void,
    message?: RegExp,
  ): void {
    const snapshot = cloneSampleSnapshot() as unknown as Record<string, unknown>;
    mutate(snapshot);
    expect(() => validateBackupSnapshot(snapshot)).toThrow(
      BackupValidationError,
    );
    if (message) {
      expect(() => validateBackupSnapshot(snapshot)).toThrow(message);
    }
  }

  it('rejects malformed JSON, oversized files, and wrong envelopes', () => {
    expect(() => parseBackupJson('{')).toThrow(
      'Backup file is not valid JSON.',
    );
    expect(() => parseBackupJson(' '.repeat(MAX_BACKUP_BYTES + 1))).toThrow(
      'Backup file is too large',
    );
    expect(() =>
      validateBackupSnapshot({ ...makeSampleSnapshot(), format: 'other' }),
    ).toThrow('is not an Expense Tracker backup.');
    expect(() =>
      validateBackupSnapshot({ ...makeSampleSnapshot(), version: 2 }),
    ).toThrow('is not supported by this version');
    expect(() =>
      validateBackupSnapshot({
        ...makeSampleSnapshot(),
        exportedAt: 'not a date',
      }),
    ).toThrow('must be an ISO date-time string.');
    expect(() =>
      validateBackupSnapshot({ ...makeSampleSnapshot(), appVersion: '' }),
    ).toThrow('backup.appVersion: must not be empty.');
  });

  it('requires every table and every row field', () => {
    expectInvalid((snapshot) => {
      delete (snapshot.data as Record<string, unknown>).settings;
    }, /settings: must be an array/);

    expectInvalid((snapshot) => {
      const data = snapshot.data as { accounts: Record<string, unknown>[] };
      delete data.accounts[0]?.openingBalanceMinor;
    }, /openingBalanceMinor: must be a whole number/);

    expectInvalid((snapshot) => {
      const data = snapshot.data as { transactions: Record<string, unknown>[] };
      data.transactions[0]!.note = 42;
    }, /note: must be text/);
  });

  it('rejects duplicate primary keys and unique pairs', () => {
    expectInvalid((snapshot) => {
      const data = snapshot.data as { accounts: unknown[] };
      data.accounts.push(data.accounts[0]);
    }, /duplicate account id/);

    expectInvalid((snapshot) => {
      const data = snapshot.data as {
        accountOpeningBalances: Record<string, unknown>[];
      };
      data.accountOpeningBalances[1]!.accountId = 'acc_main_1';
      data.accountOpeningBalances[1]!.month = '2026-02';
    }, /duplicate account\/month pair/);

    expectInvalid((snapshot) => {
      const data = snapshot.data as {
        transactions: Record<string, unknown>[];
      };
      data.transactions[1]!.id = 'tx_1';
    }, /duplicate transaction id/);

    expectInvalid((snapshot) => {
      const data = snapshot.data as {
        budgetLimits: Record<string, unknown>[];
      };
      data.budgetLimits.push({ ...data.budgetLimits[0] });
    }, /duplicate (budget limit id|scope key)/);

    expectInvalid((snapshot) => {
      const data = snapshot.data as { budgets: unknown[] };
      data.budgets.push(data.budgets[0]);
    }, /duplicate month/);

    expectInvalid((snapshot) => {
      const data = snapshot.data as {
        settings: Record<string, unknown>[];
      };
      data.settings.push({ key: 'currency', value: 'USD' });
    }, /duplicate setting key/);
  });

  it('rejects missing foreign-key targets', () => {
    expectInvalid((snapshot) => {
      const data = snapshot.data as {
        accountOpeningBalances: Record<string, unknown>[];
      };
      data.accountOpeningBalances[0]!.accountId = 'missing';
    }, /accountOpeningBalances\[0\]\.accountId: references a missing account/);

    expectInvalid((snapshot) => {
      const data = snapshot.data as {
        statementTemplates: Record<string, unknown>[];
      };
      data.statementTemplates[0]!.accountId = 'missing';
    }, /statementTemplates\[0\]\.accountId: references a missing account/);

    expectInvalid((snapshot) => {
      const data = snapshot.data as {
        statementImports: Record<string, unknown>[];
      };
      data.statementImports[0]!.templateId = 'missing';
    }, /statementImports\[0\]\.templateId: references a missing statement template/);

    expectInvalid((snapshot) => {
      const data = snapshot.data as {
        transactions: Record<string, unknown>[];
      };
      data.transactions[1]!.transferAccountId = 'missing';
    }, /transactions\[1\]\.transferAccountId: references a missing account/);

    expectInvalid((snapshot) => {
      const data = snapshot.data as {
        transactions: Record<string, unknown>[];
      };
      data.transactions[0]!.statementImportId = 'missing';
    }, /transactions\[0\]\.statementImportId: references a missing statement import/);

    expectInvalid((snapshot) => {
      const data = snapshot.data as {
        goalContributions: Record<string, unknown>[];
      };
      data.goalContributions[0]!.goalId = 'missing';
    }, /goalContributions\[0\]\.goalId: references a missing savings goal/);
  });

  it('enforces enum, date, month, currency, and amount rules', () => {
    expectInvalid((snapshot) => {
      const data = snapshot.data as {
        accounts: Record<string, unknown>[];
      };
      data.accounts[0]!.type = 'crypto';
    }, /accounts\[0\]\.type: must be one of/);

    expectInvalid((snapshot) => {
      const data = snapshot.data as {
        transactions: Record<string, unknown>[];
      };
      data.transactions[0]!.type = 'refund';
    }, /transactions\[0\]\.type: must be one of/);

    expectInvalid((snapshot) => {
      const data = snapshot.data as {
        transactions: Record<string, unknown>[];
      };
      data.transactions[0]!.amountMinor = 0;
    }, /transactions\[0\]\.amountMinor: must be at least 1/);

    expectInvalid((snapshot) => {
      const data = snapshot.data as {
        transactions: Record<string, unknown>[];
      };
      data.transactions[0]!.amountMinor = 12.5;
    }, /transactions\[0\]\.amountMinor: must be a whole number/);

    expectInvalid((snapshot) => {
      const data = snapshot.data as {
        budgetLimits: Record<string, unknown>[];
      };
      data.budgetLimits[0]!.amountMinor = 0;
    }, /budgetLimits\[0\]\.amountMinor: must be at least 1/);

    expectInvalid((snapshot) => {
      const data = snapshot.data as {
        statementTemplates: Record<string, unknown>[];
      };
      data.statementTemplates[0]!.mapping = '{not json';
    }, /statementTemplates\[0\]\.mapping: must be valid JSON/);

    expectInvalid((snapshot) => {
      const data = snapshot.data as {
        transactions: Record<string, unknown>[];
      };
      data.transactions[0]!.occurredOn = '2026-02-30';
    }, /transactions\[0\]\.occurredOn: must be a valid YYYY-MM-DD date/);

    expectInvalid((snapshot) => {
      const data = snapshot.data as {
        budgetLimits: Record<string, unknown>[];
      };
      data.budgetLimits[0]!.month = '2026-13';
    }, /budgetLimits\[0\]\.month: must be a YYYY-MM month key/);

    expectInvalid((snapshot) => {
      const data = snapshot.data as {
        transactions: Record<string, unknown>[];
      };
      data.transactions[0]!.currency = 'XYZ';
    }, /transactions\[0\]\.currency: must be a supported currency code/);

    expectInvalid((snapshot) => {
      const data = snapshot.data as {
        transactions: Record<string, unknown>[];
      };
      data.transactions[0]!.status = 'reconciled';
    }, /transactions\[0\]\.status: must be one of/);
  });

  it('allows zero and negative amounts where the schema allows them', () => {
    const snapshot = cloneSampleSnapshot();
    snapshot.data.accounts[0]!.openingBalanceMinor = -9_999;
    snapshot.data.accountOpeningBalances[0]!.amountMinor = 0;
    snapshot.data.savingsGoals[0]!.targetMinor = 0;
    snapshot.data.goalContributions[0]!.amountMinor = -1;
    snapshot.data.budgets[0]!.amountMinor = -2;

    expect(validateBackupSnapshot(snapshot)).toEqual(snapshot);
  });

  it('allows only portable settings and never device-only keys', () => {
    expectInvalid((snapshot) => {
      const data = snapshot.data as {
        settings: Record<string, unknown>[];
      };
      data.settings.push({ key: 'llm.config.v1', value: '{}' });
    }, /settings\[1\]\.key: must be one of: currency/);

    expectInvalid((snapshot) => {
      const data = snapshot.data as {
        settings: Record<string, unknown>[];
      };
      data.settings[0]!.value = 'not-a-currency';
    }, /settings\[0\]\.value: must be a supported currency code/);

    expect(() =>
      validateBackupSnapshot({
        ...makeSampleSnapshot(),
        data: { ...makeSampleSnapshot().data, settings: [] },
      }),
    ).not.toThrow();
  });

  it('normalizes away unrecognized extra fields', () => {
    const snapshot = cloneSampleSnapshot() as unknown as {
      data: { accounts: Record<string, unknown>[] };
      extraRoot?: string;
    };
    snapshot.extraRoot = 'ignored';
    snapshot.data.accounts[0]!.extraColumn = 'ignored';

    const validated = validateBackupSnapshot(snapshot);
    expect('extraRoot' in validated).toBe(false);
    expect('extraColumn' in validated.data.accounts[0]!).toBe(false);
  });
});
