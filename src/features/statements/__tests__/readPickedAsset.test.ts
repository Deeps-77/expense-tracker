import { Platform } from 'react-native';

import { readPickedAsset } from '@/features/statements/readPickedAsset';

const mockText = jest.fn<Promise<string>, []>();
const mockBytes = jest.fn<Promise<Uint8Array>, []>();
const mockFileCtor = jest.fn<void, [string]>();

jest.mock('expo-file-system', () => ({
  File: function MockExpoFile(uri: string) {
    mockFileCtor(uri);
    return {
      text: mockText,
      bytes: mockBytes,
    };
  },
}));

describe('readPickedAsset', () => {
  const originalOS = Platform.OS;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
    Platform.OS = 'android';
  });

  afterEach(() => {
    Platform.OS = originalOS;
    globalThis.fetch = originalFetch;
  });

  it('reads binary files with ExpoFile.bytes on native', async () => {
    const sampleBytes = new Uint8Array([37, 80, 68, 70]);
    mockBytes.mockResolvedValue(sampleBytes);

    const result = await readPickedAsset(
      { uri: 'content://com.android.providers.downloads/document/42' },
      'pdf',
    );

    expect(mockFileCtor).toHaveBeenCalledWith(
      'content://com.android.providers.downloads/document/42',
    );
    expect(result).toEqual({ bytes: sampleBytes });
  });

  it('reads CSV files with ExpoFile.text on native', async () => {
    mockText.mockResolvedValue('Date,Amount\n2026-12-13,100');

    const result = await readPickedAsset(
      { uri: 'content://com.android.providers.downloads/document/43' },
      'csv',
    );

    expect(result).toEqual({ textContent: 'Date,Amount\n2026-12-13,100' });
  });

  it('falls back to fetch when ExpoFile rejects with a READ permission error', async () => {
    mockBytes.mockRejectedValue(
      new Error("Missing 'READ' permission for accessing the file."),
    );
    const fallbackBytes = new Uint8Array([1, 2, 3]);
    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      arrayBuffer: async () => fallbackBytes.buffer,
    }) as unknown as typeof fetch;

    const result = await readPickedAsset(
      { uri: 'file:///cache/DocumentPicker/test.pdf' },
      'pdf',
    );

    expect(globalThis.fetch).toHaveBeenCalledWith(
      'file:///cache/DocumentPicker/test.pdf',
    );
    expect(result).toEqual({ bytes: fallbackBytes });
  });

  it('rethrows the primary ExpoFile error if fallback fetch also fails', async () => {
    const primaryErr = new Error(
      "Missing 'READ' permission for accessing the file.",
    );
    mockText.mockRejectedValue(primaryErr);
    globalThis.fetch = jest
      .fn()
      .mockRejectedValue(new Error('Network request failed')) as unknown as typeof fetch;

    await expect(
      readPickedAsset({ uri: 'file:///cache/DocumentPicker/test.csv' }, 'csv'),
    ).rejects.toThrow(primaryErr);
  });

  it('reads from Web File object on web without calling ExpoFile', async () => {
    Platform.OS = 'web';
    const webBytes = new Uint8Array([80, 75, 3, 4]);
    const webFile = {
      text: jest.fn().mockResolvedValue('a,b\n1,2'),
      arrayBuffer: jest.fn().mockResolvedValue(webBytes.buffer),
    } as unknown as File;

    const csvResult = await readPickedAsset(
      { uri: 'blob:http://localhost/1', file: webFile },
      'csv',
    );
    expect(csvResult).toEqual({ textContent: 'a,b\n1,2' });

    const xlsxResult = await readPickedAsset(
      { uri: 'blob:http://localhost/2', file: webFile },
      'excel',
    );
    expect(xlsxResult).toEqual({ bytes: webBytes });
    expect(mockFileCtor).not.toHaveBeenCalled();
  });
});
