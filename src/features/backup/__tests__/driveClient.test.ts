import {
  buildMultipartRelatedBody,
  createBackupFileName,
  deleteAllBackupFiles,
  deleteBackupFile,
  downloadBackupSnapshot,
  DRIVE_API_BASE,
  DRIVE_UPLOAD_URL,
  DriveApiError,
  isBackupFileName,
  listBackupFiles,
  MAX_RETAINED_BACKUPS,
  selectBackupsToDelete,
  sortBackupFilesNewestFirst,
  uploadBackup,
  type DriveBackupFile,
} from '../driveClient';
import type { AccessTokenProvider } from '../googleAuth';
import {
  makeSampleSnapshot,
  makeEmptySnapshot,
} from '../__fixtures__/sampleBackup';
import {
  BackupValidationError,
  MAX_BACKUP_BYTES,
  serializeBackupSnapshot,
} from '../snapshot';

function fakeResponse(
  status: number,
  body: unknown = null,
  headers: Record<string, string> = {},
): Response {
  const text =
    typeof body === 'string' ? body : body === null ? '' : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: (name: string) => headers[name.toLowerCase()] ?? null,
    },
    json: async () => {
      if (typeof body === 'string') {
        return JSON.parse(body) as unknown;
      }
      return body;
    },
    text: async () => text,
  } as unknown as Response;
}

function makeProvider(): AccessTokenProvider & {
  getAccessToken: jest.Mock;
  invalidateAccessToken: jest.Mock;
} {
  return {
    getAccessToken: jest.fn(async () => 'access-token'),
    invalidateAccessToken: jest.fn(async () => undefined),
  };
}

function makeFile(
  index: number,
  overrides: Partial<DriveBackupFile> = {},
): DriveBackupFile {
  const createdTime = new Date(
    Date.UTC(2026, 0, 1, 0, 0, index),
  ).toISOString();
  const compact = createdTime.replace(/[-:.]/g, '');
  return {
    id: `file-${index}`,
    name: `expense-tracker-backup-${compact}.json`,
    createdTime,
    size: '2048',
    ...overrides,
  };
}

const mockFetch = jest.fn();
const originalFetch = globalThis.fetch;

beforeEach(() => {
  mockFetch.mockReset();
  globalThis.fetch = mockFetch as unknown as typeof fetch;
});

afterAll(() => {
  globalThis.fetch = originalFetch;
});

describe('backup file names and retention selection', () => {
  it('creates and recognizes backup file names only', () => {
    const exportedAt = '2026-12-27T10:11:12.345Z';
    expect(createBackupFileName(exportedAt)).toBe(
      'expense-tracker-backup-20261227T101112345Z.json',
    );
    expect(isBackupFileName(createBackupFileName(exportedAt))).toBe(true);
    expect(isBackupFileName('expense-tracker-backup-2026.json')).toBe(false);
    expect(isBackupFileName('other-app-backup-20261227T101112345Z.json')).toBe(
      false,
    );
    expect(isBackupFileName('expense-tracker-backup-20261227T101112345Z.csv')).toBe(
      false,
    );
  });

  it('sorts newest first, then by name and id for stable ties', () => {
    const older = makeFile(1);
    const newer = makeFile(3);
    const sameTimeOlderName = makeFile(2, {
      id: 'z',
      createdTime: newer.createdTime,
      name: 'expense-tracker-backup-20260101T000003001Z.json',
    });
    const sameTimeNewerName = makeFile(2, {
      id: 'a',
      createdTime: newer.createdTime,
      name: 'expense-tracker-backup-20260101T000003002Z.json',
    });

    expect(
      sortBackupFilesNewestFirst([
        older,
        sameTimeOlderName,
        newer,
        sameTimeNewerName,
      ]).map((file) => file.id),
    ).toEqual([
      sameTimeNewerName.id,
      sameTimeOlderName.id,
      newer.id,
      older.id,
    ]);
    expect(
      sortBackupFilesNewestFirst([
        { ...older, createdTime: 'not-a-date' },
        { ...newer, createdTime: 'not-a-date' },
      ]).map((file) => file.id),
    ).toEqual([newer.id, older.id]);
  });

  it('keeps the protected upload and the newest backups up to three', () => {
    const files = [makeFile(1), makeFile(2), makeFile(3), makeFile(4), makeFile(5)];
    const newest = files[4]!;

    expect(
      selectBackupsToDelete(files, newest.id).map((file) => file.id),
    ).toEqual(['file-2', 'file-1']);
    expect(MAX_RETAINED_BACKUPS).toBe(3);
    expect(selectBackupsToDelete(files.slice(0, 3), 'file-3')).toEqual([]);
  });

  it('never deletes the just-uploaded file even if older than listed files', () => {
    const files = [makeFile(1), makeFile(2), makeFile(3), makeFile(4), makeFile(5)];
    expect(
      selectBackupsToDelete(files, 'file-1').map((file) => file.id),
    ).toEqual(['file-3', 'file-2']);

    // The uploaded file may be missing from an eventually consistent listing.
    expect(
      selectBackupsToDelete(files.slice(2), 'uploaded-id').map((f) => f.id),
    ).toEqual(['file-3']);
  });

  it('deduplicates files by id before retention selection', () => {
    const duplicate = makeFile(2);
    const files = [
      duplicate,
      { ...duplicate, name: 'expense-tracker-backup-20260101T000299999Z.json' },
      makeFile(1),
      makeFile(3),
      makeFile(4),
      makeFile(5),
    ];

    expect(
      selectBackupsToDelete(files, 'file-5').map((file) => file.id),
    ).toEqual(['file-2', 'file-1']);
  });

  it('builds a multipart/related body with metadata and exact content', () => {
    const metadata = { name: 'backup.json', parents: ['appDataFolder'] };
    const content = '{"hello":"world"}';
    const body = buildMultipartRelatedBody(metadata, content, 'BOUNDARY');

    expect(body).toBe(
      [
        '--BOUNDARY',
        'Content-Type: application/json; charset=UTF-8',
        '',
        JSON.stringify(metadata),
        '--BOUNDARY',
        'Content-Type: application/json; charset=UTF-8',
        '',
        content,
        '--BOUNDARY--',
        '',
      ].join('\r\n'),
    );
  });
});

describe('listBackupFiles', () => {
  it('lists hidden app-data backups across pages and filters other names', async () => {
    const provider = makeProvider();
    const newer = makeFile(3);
    const older = makeFile(1);
    mockFetch
      .mockResolvedValueOnce(
        fakeResponse(200, {
          files: [
            older,
            { id: '', name: older.name },
            { id: 'other', name: 'unrelated.json' },
            { id: 'notes', name: 'expense-tracker-notes.json' },
          ],
          nextPageToken: 'page-2',
        }),
      )
      .mockResolvedValueOnce(
        fakeResponse(200, {
          files: [newer, { id: 'no-name' }],
        }),
      );

    await expect(listBackupFiles(provider)).resolves.toEqual([newer, older]);

    expect(mockFetch).toHaveBeenCalledTimes(2);
    const firstUrl = new URL(String(mockFetch.mock.calls[0]![0]));
    expect(firstUrl.origin + firstUrl.pathname).toBe(DRIVE_API_BASE);
    expect(firstUrl.searchParams.get('spaces')).toBe('appDataFolder');
    expect(firstUrl.searchParams.get('q')).toBe(
      "name contains 'expense-tracker-backup-' and trashed = false",
    );
    expect(firstUrl.searchParams.get('orderBy')).toBe('createdTime desc');
    expect(firstUrl.searchParams.get('pageSize')).toBe('100');
    expect(firstUrl.searchParams.get('pageToken')).toBeNull();

    const secondUrl = new URL(String(mockFetch.mock.calls[1]![0]));
    expect(secondUrl.searchParams.get('pageToken')).toBe('page-2');

    const init = mockFetch.mock.calls[0]![1] as RequestInit;
    expect(init.method).toBe('GET');
    expect((init.headers as Record<string, string>).Authorization).toBe(
      'Bearer access-token',
    );
  });

  it('returns an empty list when Drive has no backups', async () => {
    mockFetch.mockResolvedValueOnce(fakeResponse(200, {}));

    await expect(listBackupFiles(makeProvider())).resolves.toEqual([]);
  });

  it('refreshes a 401 token once and retries the request', async () => {
    const provider = makeProvider();
    provider.getAccessToken
      .mockResolvedValueOnce('stale-token')
      .mockResolvedValueOnce('fresh-token');
    const file = makeFile(1);
    mockFetch
      .mockResolvedValueOnce(fakeResponse(401, { error: { message: 'expired' } }))
      .mockResolvedValueOnce(fakeResponse(200, { files: [file] }));

    await expect(listBackupFiles(provider)).resolves.toEqual([file]);

    expect(provider.invalidateAccessToken).toHaveBeenCalledWith('stale-token');
    expect(provider.getAccessToken).toHaveBeenCalledTimes(2);
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(
      ((mockFetch.mock.calls[1]![1] as RequestInit).headers as Record<
        string,
        string
      >).Authorization,
    ).toBe('Bearer fresh-token');
  });

  it('reports an expired sign-in when the retry is also unauthorized', async () => {
    const provider = makeProvider();
    mockFetch
      .mockResolvedValueOnce(fakeResponse(401))
      .mockResolvedValueOnce(fakeResponse(401));

    await expect(listBackupFiles(provider)).rejects.toEqual(
      expect.objectContaining({
        name: 'DriveApiError',
        status: 401,
        message:
          'Google sign-in has expired. Connect your Google account again.',
      }),
    );
    expect(provider.invalidateAccessToken).toHaveBeenCalledTimes(1);
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it('maps Drive error payloads, permission failures and network failures', async () => {
    mockFetch.mockResolvedValueOnce(
      fakeResponse(500, { error: { message: 'Backend error' } }),
    );
    await expect(listBackupFiles(makeProvider())).rejects.toMatchObject({
      name: 'DriveApiError',
      status: 500,
      message: 'Backend error',
    });

    mockFetch.mockResolvedValueOnce(
      fakeResponse(403, { error: { message: 'Insufficient permissions' } }),
    );
    await expect(listBackupFiles(makeProvider())).rejects.toMatchObject({
      status: 403,
      message: expect.stringContaining(
        'Reconnect Google Drive and allow access. Insufficient permissions',
      ),
    });

    mockFetch.mockResolvedValueOnce(fakeResponse(502, 'Bad gateway'));
    await expect(listBackupFiles(makeProvider())).rejects.toMatchObject({
      message: 'Bad gateway',
    });

    mockFetch.mockResolvedValueOnce(fakeResponse(503));
    await expect(listBackupFiles(makeProvider())).rejects.toMatchObject({
      message: 'Google Drive request failed (503).',
    });

    mockFetch.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(listBackupFiles(makeProvider())).rejects.toEqual(
      expect.objectContaining({
        name: 'DriveApiError',
        status: 0,
        message:
          'Could not reach Google Drive. Check your internet connection and try again.',
      }),
    );
  });
});

describe('downloadBackupSnapshot', () => {
  it('downloads and validates a backup file', async () => {
    const provider = makeProvider();
    const snapshot = makeSampleSnapshot();
    mockFetch.mockResolvedValueOnce(
      fakeResponse(200, JSON.stringify(snapshot), {
        'content-length': String(serializeBackupSnapshot(snapshot).length),
      }),
    );

    await expect(
      downloadBackupSnapshot(provider, 'file/with space'),
    ).resolves.toEqual(snapshot);

    expect(String(mockFetch.mock.calls[0]![0])).toBe(
      `${DRIVE_API_BASE}/file%2Fwith%20space?alt=media`,
    );
    expect(((mockFetch.mock.calls[0]![1] as RequestInit).headers as Record<string, string>).Authorization).toBe(
      'Bearer access-token',
    );
  });

  it('rejects oversized downloads from headers or actual content', async () => {
    mockFetch.mockResolvedValueOnce(
      fakeResponse(200, '{}', {
        'content-length': String(MAX_BACKUP_BYTES + 1),
      }),
    );
    await expect(
      downloadBackupSnapshot(makeProvider(), 'big-header'),
    ).rejects.toThrow('Backup file is too large (maximum 10 MB).');

    mockFetch.mockResolvedValueOnce(fakeResponse(200, ' '.repeat(MAX_BACKUP_BYTES + 1)));
    await expect(
      downloadBackupSnapshot(makeProvider(), 'big-body'),
    ).rejects.toThrow('Backup file is too large (maximum 10 MB).');
  });

  it('rejects invalid JSON with a validation error', async () => {
    mockFetch.mockResolvedValueOnce(fakeResponse(200, '{broken'));

    await expect(
      downloadBackupSnapshot(makeProvider(), 'broken-file'),
    ).rejects.toThrow(BackupValidationError);
  });

  it('surfaces Drive download errors', async () => {
    mockFetch.mockResolvedValueOnce(
      fakeResponse(404, { error: { message: 'File not found' } }),
    );

    await expect(
      downloadBackupSnapshot(makeProvider(), 'missing'),
    ).rejects.toMatchObject({
      name: 'DriveApiError',
      status: 404,
      message: 'File not found',
    });
  });

  it('also rejects structurally invalid backup JSON', async () => {
    mockFetch.mockResolvedValueOnce(fakeResponse(200, '{"format":"other"}'));

    await expect(
      downloadBackupSnapshot(makeProvider(), 'wrong-format'),
    ).rejects.toThrow(BackupValidationError);
  });

  it('rejects a snapshot whose backup exceeds 10 MB before upload', async () => {
    const provider = makeProvider();
    const oversized = ' '.repeat(MAX_BACKUP_BYTES + 1);

    await expect(
      uploadBackup(provider, oversized, makeSampleSnapshot().exportedAt),
    ).rejects.toThrow('Local data is too large for a single backup (maximum 10 MB).');
    expect(mockFetch).not.toHaveBeenCalled();
  });
});

describe('uploadBackup', () => {
  const snapshot = makeSampleSnapshot();
  const serialized = serializeBackupSnapshot(snapshot);
  const expectedName = createBackupFileName(snapshot.exportedAt);

  it('uploads, verifies exact contents, then prunes old backups', async () => {
    const provider = makeProvider();
    const uploaded: DriveBackupFile = {
      id: 'uploaded-id',
      name: expectedName,
      createdTime: snapshot.exportedAt,
      size: String(serialized.length),
    };
    const older1 = makeFile(1);
    const older2 = makeFile(2);
    const older3 = makeFile(3);
    mockFetch
      .mockResolvedValueOnce(fakeResponse(200, uploaded))
      .mockResolvedValueOnce(fakeResponse(200, serialized))
      .mockResolvedValueOnce(
        fakeResponse(200, {
          files: [older2, uploaded, older1, older3],
        }),
      )
      .mockResolvedValueOnce(fakeResponse(204));

    await expect(
      uploadBackup(provider, serialized, snapshot.exportedAt),
    ).resolves.toEqual({
      file: uploaded,
      deletedCount: 1,
      cleanupFailedCount: 0,
    });

    expect(mockFetch).toHaveBeenCalledTimes(4);

    const [uploadUrl, uploadInit] = mockFetch.mock.calls[0]! as [
      string,
      RequestInit,
    ];
    expect(uploadUrl).toBe(
      `${DRIVE_UPLOAD_URL}?uploadType=multipart&fields=${encodeURIComponent(
        'id,name,createdTime,size',
      )}`,
    );
    expect(uploadInit.method).toBe('POST');
    const uploadHeaders = uploadInit.headers as Record<string, string>;
    expect(uploadHeaders.Authorization).toBe('Bearer access-token');
    const contentType = uploadHeaders['Content-Type'];
    const boundary = contentType.split('boundary=')[1]!;
    expect(contentType.startsWith('multipart/related; boundary=')).toBe(true);
    expect(uploadInit.body).toBe(
      buildMultipartRelatedBody(
        {
          name: expectedName,
          parents: ['appDataFolder'],
          mimeType: 'application/json',
        },
        serialized,
        boundary,
      ),
    );
    expect(uploadInit.body).toContain(expectedName);
    expect(uploadInit.body).toContain(serialized);

    const verifyUrl = String(mockFetch.mock.calls[1]![0]);
    expect(verifyUrl).toBe(`${DRIVE_API_BASE}/uploaded-id?alt=media`);

    const listUrl = new URL(String(mockFetch.mock.calls[2]![0]));
    expect(listUrl.searchParams.get('spaces')).toBe('appDataFolder');

    const [deleteUrl, deleteInit] = mockFetch.mock.calls[3]! as [
      string,
      RequestInit,
    ];
    expect(deleteUrl).toBe(`${DRIVE_API_BASE}/file-1`);
    expect(deleteInit.method).toBe('DELETE');
  });

  it('rejects an unexpected upload response without verifying', async () => {
    mockFetch.mockResolvedValueOnce(fakeResponse(200, { id: '', name: '' }));

    await expect(
      uploadBackup(makeProvider(), serialized, snapshot.exportedAt),
    ).rejects.toThrow(
      'Google Drive returned an unexpected upload response. The backup was not saved.',
    );
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('deletes an unverified upload and leaves older backups untouched', async () => {
    const uploaded: DriveBackupFile = {
      id: 'uploaded-id',
      name: expectedName,
      createdTime: snapshot.exportedAt,
      size: '100',
    };
    mockFetch
      .mockResolvedValueOnce(fakeResponse(200, uploaded))
      .mockResolvedValueOnce(fakeResponse(200, '{"different":true}'))
      .mockResolvedValueOnce(fakeResponse(204));

    await expect(
      uploadBackup(makeProvider(), serialized, snapshot.exportedAt),
    ).rejects.toMatchObject({
      name: 'DriveApiError',
      status: 0,
      message:
        'The uploaded backup could not be verified. Older backups were left untouched.',
    });

    expect(mockFetch).toHaveBeenCalledTimes(3);
    expect(String(mockFetch.mock.calls[2]![0])).toBe(
      `${DRIVE_API_BASE}/uploaded-id`,
    );
    expect((mockFetch.mock.calls[2]![1] as RequestInit).method).toBe('DELETE');
  });

  it('still reports verification failure when cleanup delete also fails', async () => {
    const uploaded: DriveBackupFile = {
      id: 'uploaded-id',
      name: expectedName,
      createdTime: snapshot.exportedAt,
      size: '100',
    };
    mockFetch
      .mockResolvedValueOnce(fakeResponse(200, uploaded))
      .mockRejectedValueOnce(new TypeError('network lost'))
      .mockResolvedValueOnce(fakeResponse(500, { error: { message: 'nope' } }));

    await expect(
      uploadBackup(makeProvider(), serialized, snapshot.exportedAt),
    ).rejects.toThrow('The uploaded backup could not be verified.');
    expect(mockFetch).toHaveBeenCalledTimes(3);
  });

  it('reports partial retention cleanup without failing the verified backup', async () => {
    const uploaded: DriveBackupFile = {
      id: 'uploaded-id',
      name: expectedName,
      createdTime: snapshot.exportedAt,
      size: '100',
    };
    mockFetch
      .mockResolvedValueOnce(fakeResponse(200, uploaded))
      .mockResolvedValueOnce(fakeResponse(200, serialized))
      .mockResolvedValueOnce(
        fakeResponse(200, {
          files: [uploaded, makeFile(1), makeFile(2), makeFile(3), makeFile(4)],
        }),
      )
      .mockResolvedValueOnce(fakeResponse(500, { error: { message: 'no' } }))
      .mockResolvedValueOnce(fakeResponse(204));

    await expect(
      uploadBackup(makeProvider(), serialized, snapshot.exportedAt),
    ).resolves.toMatchObject({
      file: uploaded,
      deletedCount: 1,
      cleanupFailedCount: 1,
    });
    expect(mockFetch).toHaveBeenCalledTimes(5);
  });

  it('keeps the verified upload if the post-upload listing fails', async () => {
    const uploaded: DriveBackupFile = {
      id: 'uploaded-id',
      name: expectedName,
      createdTime: snapshot.exportedAt,
      size: '100',
    };
    mockFetch
      .mockResolvedValueOnce(fakeResponse(200, uploaded))
      .mockResolvedValueOnce(fakeResponse(200, serialized))
      .mockResolvedValueOnce(fakeResponse(500, { error: { message: 'no list' } }));

    await expect(
      uploadBackup(makeProvider(), serialized, snapshot.exportedAt),
    ).resolves.toEqual({
      file: uploaded,
      deletedCount: 0,
      cleanupFailedCount: 0,
    });
    expect(mockFetch).toHaveBeenCalledTimes(3);
  });

  it('adds the uploaded file to retention when the listing omits it', async () => {
    const uploaded: DriveBackupFile = {
      id: 'uploaded-id',
      name: expectedName,
      createdTime: snapshot.exportedAt,
      size: '100',
    };
    const older = [makeFile(1), makeFile(2), makeFile(3)];
    mockFetch
      .mockResolvedValueOnce(fakeResponse(200, uploaded))
      .mockResolvedValueOnce(fakeResponse(200, serialized))
      .mockResolvedValueOnce(fakeResponse(200, { files: older }))
      .mockResolvedValueOnce(fakeResponse(204));

    await expect(
      uploadBackup(makeProvider(), serialized, snapshot.exportedAt),
    ).resolves.toMatchObject({
      deletedCount: 1,
      cleanupFailedCount: 0,
    });
    expect(String(mockFetch.mock.calls[3]![0])).toBe(`${DRIVE_API_BASE}/file-1`);
  });
});

describe('deleteBackupFile and deleteAllBackupFiles', () => {
  it('treats missing and deleted files as removed', async () => {
    mockFetch
      .mockResolvedValueOnce(fakeResponse(204))
      .mockResolvedValueOnce(fakeResponse(404, { error: { message: 'missing' } }));

    await expect(deleteBackupFile(makeProvider(), 'a')).resolves.toBeUndefined();
    await expect(deleteBackupFile(makeProvider(), 'b')).resolves.toBeUndefined();
  });

  it('surfaces a delete error', async () => {
    mockFetch.mockResolvedValueOnce(
      fakeResponse(403, { error: { message: 'No permission' } }),
    );

    await expect(deleteBackupFile(makeProvider(), 'a')).rejects.toBeInstanceOf(
      DriveApiError,
    );
  });

  it('deletes all backups in the app folder and reports the count', async () => {
    const files = [makeFile(3), makeFile(2), makeFile(1)];
    mockFetch
      .mockResolvedValueOnce(fakeResponse(200, { files }))
      .mockResolvedValueOnce(fakeResponse(204))
      .mockResolvedValueOnce(fakeResponse(404))
      .mockResolvedValueOnce(fakeResponse(204));

    await expect(deleteAllBackupFiles(makeProvider())).resolves.toEqual({
      deletedCount: 3,
    });
    expect(mockFetch).toHaveBeenCalledTimes(4);
    expect(
      mockFetch.mock.calls.slice(1).map((call) => call[0]),
    ).toEqual([
      `${DRIVE_API_BASE}/file-3`,
      `${DRIVE_API_BASE}/file-2`,
      `${DRIVE_API_BASE}/file-1`,
    ]);
  });

  it('reports partial deletion failures with counts', async () => {
    mockFetch
      .mockResolvedValueOnce(
        fakeResponse(200, { files: [makeFile(2), makeFile(1)] }),
      )
      .mockResolvedValueOnce(fakeResponse(204))
      .mockResolvedValueOnce(fakeResponse(500, { error: { message: 'busy' } }));

    await expect(deleteAllBackupFiles(makeProvider())).rejects.toMatchObject({
      name: 'DriveApiError',
      status: 0,
      message:
        'Deleted 1 of 2 cloud backups, but 1 could not be removed. Try again.',
    });
  });

  it('returns zero when there are no cloud backups', async () => {
    mockFetch.mockResolvedValueOnce(fakeResponse(200, { files: [] }));

    await expect(deleteAllBackupFiles(makeProvider())).resolves.toEqual({
      deletedCount: 0,
    });
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });
});

// Keep the empty snapshot helper referenced; it guards against accidental
// assumptions that uploads require financial rows.
describe('empty backup upload', () => {
  it('accepts an empty but valid snapshot', () => {
    const empty = makeEmptySnapshot();
    expect(serializeBackupSnapshot(empty).length).toBeLessThan(MAX_BACKUP_BYTES);
  });
});
