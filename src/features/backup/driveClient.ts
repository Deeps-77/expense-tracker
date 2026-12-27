import type { AccessTokenProvider } from './googleAuth';
import {
  BackupValidationError,
  MAX_BACKUP_BYTES,
  parseBackupJson,
  utf8ByteLength,
  type BackupSnapshot,
} from './snapshot';

export const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3/files';
export const DRIVE_UPLOAD_URL =
  'https://www.googleapis.com/upload/drive/v3/files';
export const BACKUP_FILE_PREFIX = 'expense-tracker-backup-';
export const MAX_RETAINED_BACKUPS = 3;

export interface DriveBackupFile {
  id: string;
  name: string;
  createdTime: string;
  /** Drive REST returns sizes as decimal strings. */
  size: string | null;
}

export class DriveApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'DriveApiError';
    this.status = status;
  }
}

export function isBackupFileName(name: string): boolean {
  return /^expense-tracker-backup-\d{8}T\d{9}Z\.json$/.test(name);
}

export function createBackupFileName(exportedAt: string): string {
  const compact = new Date(exportedAt).toISOString().replace(/[-:.]/g, '');
  return `${BACKUP_FILE_PREFIX}${compact}.json`;
}

function createdTimeValue(file: DriveBackupFile): number {
  const time = Date.parse(file.createdTime);
  return Number.isNaN(time) ? 0 : time;
}

export function sortBackupFilesNewestFirst(
  files: readonly DriveBackupFile[],
): DriveBackupFile[] {
  return [...files].sort((left, right) => {
    const byTime = createdTimeValue(right) - createdTimeValue(left);
    if (byTime !== 0) {
      return byTime;
    }
    const byName = right.name.localeCompare(left.name);
    if (byName !== 0) {
      return byName;
    }
    return right.id.localeCompare(left.id);
  });
}

/**
 * Picks older backups to delete while keeping three files and never deleting
 * the backup that was just uploaded and verified.
 */
export function selectBackupsToDelete(
  files: readonly DriveBackupFile[],
  protectedFileId: string,
): DriveBackupFile[] {
  const unique = new Map<string, DriveBackupFile>();
  for (const file of files) {
    if (!unique.has(file.id)) {
      unique.set(file.id, file);
    }
  }
  const sorted = sortBackupFilesNewestFirst([...unique.values()]);
  const keep = new Set<string>([protectedFileId]);
  for (const file of sorted) {
    if (keep.size >= MAX_RETAINED_BACKUPS) {
      break;
    }
    keep.add(file.id);
  }
  return sorted.filter((file) => !keep.has(file.id));
}

export function buildMultipartRelatedBody(
  metadata: Record<string, unknown>,
  content: string,
  boundary: string,
): string {
  return [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify(metadata),
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    content,
    `--${boundary}--`,
    '',
  ].join('\r\n');
}

function createBoundary(content: string, metadata: string): string {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const random = Math.random().toString(36).slice(2, 12);
    const boundary = `expense-tracker-${Date.now().toString(36)}-${random}`;
    if (!content.includes(boundary) && !metadata.includes(boundary)) {
      return boundary;
    }
  }
  throw new Error('Could not create a safe upload boundary.');
}

function parseDriveErrorMessage(raw: string, status: number): string {
  try {
    const parsed = JSON.parse(raw) as {
      error?: { message?: unknown };
    };
    if (
      parsed &&
      typeof parsed === 'object' &&
      parsed.error &&
      typeof parsed.error.message === 'string' &&
      parsed.error.message.length > 0
    ) {
      return parsed.error.message;
    }
  } catch {
    // Fall back to the raw response preview below.
  }
  const preview = raw.trim().slice(0, 300);
  return preview.length > 0
    ? preview
    : `Google Drive request failed (${status}).`;
}

async function driveError(response: Response): Promise<DriveApiError> {
  let raw = '';
  try {
    raw = await response.text();
  } catch {
    // Status alone is enough if the body cannot be read.
  }
  let message = parseDriveErrorMessage(raw, response.status);
  if (response.status === 401) {
    message = 'Google sign-in has expired. Connect your Google account again.';
  } else if (response.status === 403) {
    message = `Google Drive refused access. Reconnect Google Drive and allow access. ${message}`;
  }
  return new DriveApiError(message, response.status);
}

async function authorizedFetch(
  provider: AccessTokenProvider,
  url: string,
  init: { method?: string; headers?: Record<string, string>; body?: string } = {},
): Promise<Response> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const token = await provider.getAccessToken();
    let response: Response;
    try {
      response = await fetch(url, {
        method: init.method ?? 'GET',
        headers: {
          ...init.headers,
          Authorization: `Bearer ${token}`,
        },
        body: init.body,
      });
    } catch {
      throw new DriveApiError(
        'Could not reach Google Drive. Check your internet connection and try again.',
        0,
      );
    }
    if (response.status === 401 && attempt === 0) {
      await provider.invalidateAccessToken(token);
      continue;
    }
    return response;
  }
  throw new DriveApiError('Google sign-in has expired.', 401);
}

function toDriveBackupFile(value: unknown): DriveBackupFile | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const record = value as Record<string, unknown>;
  if (
    typeof record.id !== 'string' ||
    record.id.length === 0 ||
    typeof record.name !== 'string' ||
    !isBackupFileName(record.name)
  ) {
    return null;
  }
  return {
    id: record.id,
    name: record.name,
    createdTime:
      typeof record.createdTime === 'string' ? record.createdTime : '',
    size: typeof record.size === 'string' ? record.size : null,
  };
}

export async function listBackupFiles(
  provider: AccessTokenProvider,
): Promise<DriveBackupFile[]> {
  const query = `name contains '${BACKUP_FILE_PREFIX}' and trashed = false`;
  const fields = 'nextPageToken,files(id,name,createdTime,size)';
  const results: DriveBackupFile[] = [];
  let pageToken: string | null = null;

  for (let page = 0; page < 20; page += 1) {
    const params = [
      'spaces=appDataFolder',
      `q=${encodeURIComponent(query)}`,
      `fields=${encodeURIComponent(fields)}`,
      `orderBy=${encodeURIComponent('createdTime desc')}`,
      'pageSize=100',
    ];
    if (pageToken) {
      params.push(`pageToken=${encodeURIComponent(pageToken)}`);
    }
    const response = await authorizedFetch(
      provider,
      `${DRIVE_API_BASE}?${params.join('&')}`,
    );
    if (!response.ok) {
      throw await driveError(response);
    }
    const body = (await response.json()) as {
      files?: unknown[];
      nextPageToken?: unknown;
    };
    if (Array.isArray(body.files)) {
      for (const item of body.files) {
        const file = toDriveBackupFile(item);
        if (file) {
          results.push(file);
        }
      }
    }
    if (typeof body.nextPageToken !== 'string' || body.nextPageToken === '') {
      break;
    }
    pageToken = body.nextPageToken;
  }

  return sortBackupFilesNewestFirst(results);
}

async function downloadRaw(
  provider: AccessTokenProvider,
  fileId: string,
): Promise<string> {
  const response = await authorizedFetch(
    provider,
    `${DRIVE_API_BASE}/${encodeURIComponent(fileId)}?alt=media`,
  );
  if (!response.ok) {
    throw await driveError(response);
  }
  const contentLengthHeader = response.headers?.get?.('content-length');
  if (contentLengthHeader) {
    const contentLength = Number(contentLengthHeader);
    if (Number.isFinite(contentLength) && contentLength > MAX_BACKUP_BYTES) {
      throw new BackupValidationError(
        'Backup file is too large (maximum 10 MB).',
      );
    }
  }
  const raw = await response.text();
  if (utf8ByteLength(raw) > MAX_BACKUP_BYTES) {
    throw new BackupValidationError(
      'Backup file is too large (maximum 10 MB).',
    );
  }
  return raw;
}

/** Downloads and validates a backup before it is shown in the restore preview. */
export async function downloadBackupSnapshot(
  provider: AccessTokenProvider,
  fileId: string,
): Promise<BackupSnapshot> {
  const raw = await downloadRaw(provider, fileId);
  return parseBackupJson(raw);
}

export async function deleteBackupFile(
  provider: AccessTokenProvider,
  fileId: string,
): Promise<void> {
  const response = await authorizedFetch(
    provider,
    `${DRIVE_API_BASE}/${encodeURIComponent(fileId)}`,
    { method: 'DELETE' },
  );
  if (response.ok || response.status === 404) {
    return;
  }
  throw await driveError(response);
}

export interface UploadBackupResult {
  file: DriveBackupFile;
  deletedCount: number;
  cleanupFailedCount: number;
}

/**
 * Uploads a new immutable backup file, reads it back to verify the exact
 * serialized contents, and only then removes backups beyond the latest three.
 */
export async function uploadBackup(
  provider: AccessTokenProvider,
  serialized: string,
  exportedAt: string,
): Promise<UploadBackupResult> {
  if (utf8ByteLength(serialized) > MAX_BACKUP_BYTES) {
    throw new BackupValidationError(
      'Local data is too large for a single backup (maximum 10 MB).',
    );
  }

  const fileName = createBackupFileName(exportedAt);
  const metadata = {
    name: fileName,
    parents: ['appDataFolder'],
    mimeType: 'application/json',
  };
  const metadataText = JSON.stringify(metadata);
  const boundary = createBoundary(serialized, metadataText);
  const body = buildMultipartRelatedBody(metadata, serialized, boundary);

  const uploadResponse = await authorizedFetch(
    provider,
    `${DRIVE_UPLOAD_URL}?uploadType=multipart&fields=${encodeURIComponent(
      'id,name,createdTime,size',
    )}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    },
  );
  if (!uploadResponse.ok) {
    throw await driveError(uploadResponse);
  }
  const uploaded = toDriveBackupFile(await uploadResponse.json());
  if (!uploaded) {
    throw new DriveApiError(
      'Google Drive returned an unexpected upload response. The backup was not saved.',
      uploadResponse.status,
    );
  }

  let verified = false;
  try {
    const check = await downloadRaw(provider, uploaded.id);
    verified = check === serialized;
  } catch {
    verified = false;
  }
  if (!verified) {
    try {
      await deleteBackupFile(provider, uploaded.id);
    } catch {
      // Best effort; the failed backup is still not verified or counted.
    }
    throw new DriveApiError(
      'The uploaded backup could not be verified. Older backups were left untouched.',
      0,
    );
  }

  let files: DriveBackupFile[] = [];
  try {
    files = await listBackupFiles(provider);
  } catch {
    files = [uploaded];
  }
  if (!files.some((file) => file.id === uploaded.id)) {
    files = [uploaded, ...files];
  }

  const toDelete = selectBackupsToDelete(files, uploaded.id);
  let deletedCount = 0;
  let cleanupFailedCount = 0;
  for (const file of toDelete) {
    try {
      await deleteBackupFile(provider, file.id);
      deletedCount += 1;
    } catch {
      cleanupFailedCount += 1;
    }
  }

  return {
    file: uploaded,
    deletedCount,
    cleanupFailedCount,
  };
}

export async function deleteAllBackupFiles(
  provider: AccessTokenProvider,
): Promise<{ deletedCount: number }> {
  const files = await listBackupFiles(provider);
  let deletedCount = 0;
  let failedCount = 0;
  for (const file of files) {
    try {
      await deleteBackupFile(provider, file.id);
      deletedCount += 1;
    } catch {
      failedCount += 1;
    }
  }
  if (failedCount > 0) {
    throw new DriveApiError(
      `Deleted ${deletedCount} of ${files.length} cloud backups, but ${failedCount} could not be removed. Try again.`,
      0,
    );
  }
  return { deletedCount };
}
