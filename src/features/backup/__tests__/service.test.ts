import {
  makeEmptySnapshot,
  makeSampleSnapshot,
} from '../__fixtures__/sampleBackup';
import { bumpDataRevision } from '../dataRevision';
import {
  clearLocalSafetyRecord,
  loadLocalSafetyRecord,
  saveLocalSafetyRecord,
  type LocalSafetyRecord,
} from '../localSafety';
import {
  applyBackupSnapshot,
  createBackupSnapshot,
} from '../repository';
import { restoreBackupFromDrive, undoLastRestore } from '../service';
import {
  BackupValidationError,
  type BackupSnapshot,
} from '../snapshot';

jest.mock('../localSafety', () => ({
  saveLocalSafetyRecord: jest.fn(),
  loadLocalSafetyRecord: jest.fn(),
  clearLocalSafetyRecord: jest.fn(),
}));

jest.mock('../repository', () => ({
  applyBackupSnapshot: jest.fn(),
  createBackupSnapshot: jest.fn(),
}));

jest.mock('../dataRevision', () => ({
  bumpDataRevision: jest.fn(),
}));

const mockSaveSafety = jest.mocked(saveLocalSafetyRecord);
const mockLoadSafety = jest.mocked(loadLocalSafetyRecord);
const mockClearSafety = jest.mocked(clearLocalSafetyRecord);
const mockApply = jest.mocked(applyBackupSnapshot);
const mockCreateSnapshot = jest.mocked(createBackupSnapshot);
const mockBumpRevision = jest.mocked(bumpDataRevision);

const preRestore: BackupSnapshot = makeEmptySnapshot();
const preRestoreRecord: LocalSafetyRecord = {
  savedAt: '2026-12-20T08:00:00.000Z',
  sourceLabel: 'older-backup.json',
  snapshot: preRestore,
};

beforeEach(() => {
  jest.resetAllMocks();
  mockCreateSnapshot.mockReturnValue(preRestore);
  mockSaveSafety.mockResolvedValue(undefined);
  mockClearSafety.mockResolvedValue(undefined);
  mockLoadSafety.mockResolvedValue(preRestoreRecord);
  mockApply.mockImplementation(() => undefined);
  mockBumpRevision.mockImplementation(() => undefined);
});

describe('restoreBackupFromDrive', () => {
  it('saves the current data as safety, applies atomically, then bumps revision', async () => {
    const incoming = makeSampleSnapshot();
    const events: string[] = [];
    mockCreateSnapshot.mockImplementation(() => {
      events.push('create-safety');
      return preRestore;
    });
    mockSaveSafety.mockImplementation(async (record) => {
      events.push(`save-safety:${record.sourceLabel}`);
      expect(record.snapshot).toBe(preRestore);
    });
    mockApply.mockImplementation(() => {
      events.push('apply');
    });
    mockBumpRevision.mockImplementation(() => {
      events.push('bump');
    });

    const result = await restoreBackupFromDrive(
      incoming,
      'expense-tracker-backup-new.json',
    );

    expect(events).toEqual([
      'create-safety',
      'save-safety:expense-tracker-backup-new.json',
      'apply',
      'bump',
    ]);
    expect(mockApply).toHaveBeenCalledWith(incoming);
    expect(result.safety.sourceLabel).toBe('expense-tracker-backup-new.json');
    expect(result.safety.snapshot).toBe(preRestore);
    expect(Number.isNaN(Date.parse(result.safety.savedAt))).toBe(false);
    expect(mockClearSafety).not.toHaveBeenCalled();
  });

  it('validates the incoming snapshot before touching safety or data', async () => {
    const invalid = {
      ...makeSampleSnapshot(),
      format: 'other-app',
    } as unknown as BackupSnapshot;

    await expect(
      restoreBackupFromDrive(invalid, 'bad.json'),
    ).rejects.toThrow(BackupValidationError);

    expect(mockCreateSnapshot).not.toHaveBeenCalled();
    expect(mockSaveSafety).not.toHaveBeenCalled();
    expect(mockApply).not.toHaveBeenCalled();
    expect(mockBumpRevision).not.toHaveBeenCalled();
  });

  it('leaves data untouched if the safety snapshot cannot be written', async () => {
    mockSaveSafety.mockRejectedValue(new Error('disk full'));

    await expect(
      restoreBackupFromDrive(makeSampleSnapshot(), 'backup.json'),
    ).rejects.toThrow('disk full');

    expect(mockApply).not.toHaveBeenCalled();
    expect(mockBumpRevision).not.toHaveBeenCalled();
  });

  it('clears the safety file and keeps the error if applying fails', async () => {
    const failure = new Error('constraint failed');
    mockApply.mockImplementation(() => {
      throw failure;
    });

    await expect(
      restoreBackupFromDrive(makeSampleSnapshot(), 'backup.json'),
    ).rejects.toBe(failure);

    expect(mockClearSafety).toHaveBeenCalledTimes(1);
    expect(mockBumpRevision).not.toHaveBeenCalled();
  });

  it('still reports the database error if clearing safety also fails', async () => {
    const failure = new Error('constraint failed');
    mockApply.mockImplementation(() => {
      throw failure;
    });
    mockClearSafety.mockRejectedValue(new Error('cannot delete'));

    await expect(
      restoreBackupFromDrive(makeSampleSnapshot(), 'backup.json'),
    ).rejects.toBe(failure);
    expect(mockBumpRevision).not.toHaveBeenCalled();
  });
});

describe('undoLastRestore', () => {
  it('applies the saved safety snapshot, bumps revision, then clears it', async () => {
    const events: string[] = [];
    mockApply.mockImplementation(() => {
      events.push('apply');
    });
    mockBumpRevision.mockImplementation(() => {
      events.push('bump');
    });
    mockClearSafety.mockImplementation(async () => {
      events.push('clear');
    });

    await undoLastRestore();

    expect(mockApply).toHaveBeenCalledWith(preRestore);
    expect(events).toEqual(['apply', 'bump', 'clear']);
  });

  it('fails without touching data when there is no safety snapshot', async () => {
    mockLoadSafety.mockResolvedValue(null);

    await expect(undoLastRestore()).rejects.toThrow(
      'There is no saved restore point to undo.',
    );

    expect(mockApply).not.toHaveBeenCalled();
    expect(mockBumpRevision).not.toHaveBeenCalled();
    expect(mockClearSafety).not.toHaveBeenCalled();
  });

  it('keeps the safety file when applying it fails', async () => {
    const failure = new Error('apply failed');
    mockApply.mockImplementation(() => {
      throw failure;
    });

    await expect(undoLastRestore()).rejects.toBe(failure);
    expect(mockBumpRevision).not.toHaveBeenCalled();
    expect(mockClearSafety).not.toHaveBeenCalled();
  });

  it('succeeds even if removing the already-applied safety file fails', async () => {
    mockClearSafety.mockRejectedValue(new Error('cannot delete'));

    await expect(undoLastRestore()).resolves.toBeUndefined();
    expect(mockApply).toHaveBeenCalledWith(preRestore);
    expect(mockBumpRevision).toHaveBeenCalledTimes(1);
  });
});
