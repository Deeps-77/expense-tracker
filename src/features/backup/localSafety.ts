import { Directory, File, Paths } from 'expo-file-system';

import {
  BackupValidationError,
  validateBackupSnapshot,
  type BackupSnapshot,
} from './snapshot';

const BACKUP_DIRECTORY = 'backups';
const SAFETY_FILE = 'pre-restore-safety.json';

export interface LocalSafetyRecord {
  savedAt: string;
  /** Drive file name that was restored, for display in the undo prompt. */
  sourceLabel: string;
  snapshot: BackupSnapshot;
}

function safetyDirectory(): Directory {
  return new Directory(Paths.document, BACKUP_DIRECTORY);
}

function safetyFile(): File {
  return new File(safetyDirectory(), SAFETY_FILE);
}

function parseSafetyRecord(value: unknown): LocalSafetyRecord {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new BackupValidationError('Saved restore point is not valid.');
  }
  const record = value as Record<string, unknown>;
  if (typeof record.savedAt !== 'string' || Number.isNaN(Date.parse(record.savedAt))) {
    throw new BackupValidationError('Saved restore point has no valid date.');
  }
  if (typeof record.sourceLabel !== 'string') {
    throw new BackupValidationError('Saved restore point has no source label.');
  }
  return {
    savedAt: record.savedAt,
    sourceLabel: record.sourceLabel,
    snapshot: validateBackupSnapshot(record.snapshot),
  };
}

export async function saveLocalSafetyRecord(
  record: LocalSafetyRecord,
): Promise<void> {
  const directory = safetyDirectory();
  if (!directory.exists) {
    directory.create({ intermediates: true, idempotent: true });
  }
  const file = safetyFile();
  file.create({ overwrite: true });
  await file.write(JSON.stringify(record));
}

export async function loadLocalSafetyRecord(): Promise<LocalSafetyRecord | null> {
  const file = safetyFile();
  if (!file.exists) {
    return null;
  }
  const raw = await file.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    throw new BackupValidationError('Saved restore point is not valid JSON.');
  }
  return parseSafetyRecord(parsed);
}

export async function clearLocalSafetyRecord(): Promise<void> {
  const file = safetyFile();
  if (file.exists) {
    file.delete();
  }
}
