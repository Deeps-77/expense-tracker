import { makeSampleSnapshot } from '../__fixtures__/sampleBackup';
import {
  clearLocalSafetyRecord,
  loadLocalSafetyRecord,
  saveLocalSafetyRecord,
  type LocalSafetyRecord,
} from '../localSafety';
import { BackupValidationError } from '../snapshot';

const mockFiles = new Map<string, string>();
const mockDirectories = new Set<string>();

jest.mock('expo-file-system', () => {
  const joinParts = (parts: (string | { uri: string })[]): string =>
    parts.map((part) => (typeof part === 'string' ? part : part.uri)).join('/');

  class MockDirectory {
    uri: string;

    constructor(...parts: (string | { uri: string })[]) {
      this.uri = joinParts(parts);
    }

    get exists(): boolean {
      return mockDirectories.has(this.uri);
    }

    create(): void {
      mockDirectories.add(this.uri);
    }
  }

  class MockFile {
    uri: string;

    constructor(...parts: (string | { uri: string })[]) {
      this.uri = joinParts(parts);
    }

    get exists(): boolean {
      return mockFiles.has(this.uri);
    }

    create(): void {
      mockFiles.set(this.uri, '');
    }

    async write(content: string): Promise<void> {
      mockFiles.set(this.uri, content);
    }

    async text(): Promise<string> {
      const content = mockFiles.get(this.uri);
      if (content === undefined) {
        throw new Error('File does not exist');
      }
      return content;
    }

    delete(): void {
      mockFiles.delete(this.uri);
    }
  }

  return {
    Directory: MockDirectory,
    File: MockFile,
    Paths: { document: '/mock/documents' },
  };
});

const SAFETY_URI =
  '/mock/documents/backups/pre-restore-safety.json';

function makeRecord(): LocalSafetyRecord {
  return {
    savedAt: '2026-12-27T10:11:12.345Z',
    sourceLabel: 'expense-tracker-backup-20261227T101112345Z.json',
    snapshot: makeSampleSnapshot(),
  };
}

beforeEach(() => {
  mockFiles.clear();
  mockDirectories.clear();
});

describe('local safety snapshot file', () => {
  it('returns null when nothing has been saved or cleared', async () => {
    expect(await loadLocalSafetyRecord()).toBeNull();
    await expect(clearLocalSafetyRecord()).resolves.toBeUndefined();
    expect(mockFiles.size).toBe(0);
  });

  it('writes and reads a complete restore point', async () => {
    const record = makeRecord();

    await saveLocalSafetyRecord(record);

    expect(mockDirectories.has('/mock/documents/backups')).toBe(true);
    expect(mockFiles.has(SAFETY_URI)).toBe(true);
    expect(await loadLocalSafetyRecord()).toEqual(record);
  });

  it('overwrites a previous restore point', async () => {
    await saveLocalSafetyRecord(makeRecord());
    const next = {
      ...makeRecord(),
      savedAt: '2026-12-28T09:00:00.000Z',
      sourceLabel: 'newer-backup.json',
    };

    await saveLocalSafetyRecord(next);

    expect(await loadLocalSafetyRecord()).toEqual(next);
  });

  it('removes the saved restore point on clear', async () => {
    await saveLocalSafetyRecord(makeRecord());
    await clearLocalSafetyRecord();

    expect(mockFiles.has(SAFETY_URI)).toBe(false);
    expect(await loadLocalSafetyRecord()).toBeNull();
  });

  it('rejects corrupted JSON and invalid records', async () => {
    await saveLocalSafetyRecord(makeRecord());
    mockFiles.set(SAFETY_URI, '{broken');

    await expect(loadLocalSafetyRecord()).rejects.toThrow(
      BackupValidationError,
    );
    await expect(loadLocalSafetyRecord()).rejects.toThrow(
      'Saved restore point is not valid JSON.',
    );

    mockFiles.set(
      SAFETY_URI,
      JSON.stringify({ ...makeRecord(), savedAt: 'not a date' }),
    );
    await expect(loadLocalSafetyRecord()).rejects.toThrow(
      'Saved restore point has no valid date.',
    );

    mockFiles.set(
      SAFETY_URI,
      JSON.stringify({ ...makeRecord(), sourceLabel: 7 }),
    );
    await expect(loadLocalSafetyRecord()).rejects.toThrow(
      'Saved restore point has no source label.',
    );

    mockFiles.set(
      SAFETY_URI,
      JSON.stringify({
        ...makeRecord(),
        snapshot: { ...makeSampleSnapshot(), version: 99 },
      }),
    );
    await expect(loadLocalSafetyRecord()).rejects.toThrow(
      BackupValidationError,
    );
  });

  it('rejects non-object restore point files', async () => {
    mockFiles.set(SAFETY_URI, '[]');
    await expect(loadLocalSafetyRecord()).rejects.toThrow(
      'Saved restore point is not valid.',
    );
  });
});
