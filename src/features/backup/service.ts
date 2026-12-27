import {
  clearLocalSafetyRecord,
  loadLocalSafetyRecord,
  saveLocalSafetyRecord,
  type LocalSafetyRecord,
} from './localSafety';
import {
  applyBackupSnapshot,
  createBackupSnapshot,
  readBackupData,
} from './repository';
import {
  validateBackupSnapshot,
  type BackupSnapshot,
} from './snapshot';
import { bumpDataRevision } from './dataRevision';

export interface RestoreResult {
  safety: LocalSafetyRecord;
}

/**
 * Replaces the local database with a validated backup. A local safety snapshot
 * is written before the atomic database transaction so the restore can be
 * undone even if the app is killed right afterwards.
 */
export async function restoreBackupFromDrive(
  snapshot: BackupSnapshot,
  sourceLabel: string,
): Promise<RestoreResult> {
  const validSnapshot = validateBackupSnapshot(snapshot);
  const safety: LocalSafetyRecord = {
    savedAt: new Date().toISOString(),
    sourceLabel,
    snapshot: createBackupSnapshot(),
  };

  await saveLocalSafetyRecord(safety);
  try {
    applyBackupSnapshot(validSnapshot);
  } catch (reason: unknown) {
    try {
      await clearLocalSafetyRecord();
    } catch {
      // Keep the original database error.
    }
    throw reason;
  }
  bumpDataRevision();
  return { safety };
}

/**
 * Puts the pre-restore snapshot back. The safety file is cleared only after
 * the transaction succeeds; the user's PIN and device-only settings are not
 * part of either snapshot and stay untouched.
 */
export async function undoLastRestore(): Promise<void> {
  const safety = await loadLocalSafetyRecord();
  if (!safety) {
    throw new Error('There is no saved restore point to undo.');
  }
  applyBackupSnapshot(safety.snapshot);
  bumpDataRevision();
  try {
    await clearLocalSafetyRecord();
  } catch {
    // The data is already restored; a stale undo file is not worth reporting
    // as a failed undo. It will be overwritten by the next restore.
  }
}

export { readBackupData };
