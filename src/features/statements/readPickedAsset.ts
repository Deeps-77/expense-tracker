import type { DocumentPickerAsset } from 'expo-document-picker';
import { File as ExpoFile } from 'expo-file-system';
import { Platform } from 'react-native';

import type { StatementFormat } from '@/features/statements/types';

async function fetchAsText(uri: string): Promise<string> {
  const response = await fetch(uri);
  if (!response.ok && response.status !== 0) {
    throw new Error(`Could not read file (status ${response.status}).`);
  }
  return response.text();
}

async function fetchAsBytes(uri: string): Promise<Uint8Array> {
  const response = await fetch(uri);
  if (!response.ok && response.status !== 0) {
    throw new Error(`Could not read file (status ${response.status}).`);
  }
  return new Uint8Array(await response.arrayBuffer());
}

/**
 * Reads a picked document's text or binary bytes across Android, iOS, and Web.
 *
 * On Android (especially inside Expo Go), `expo-file-system` rejects `file://`
 * URIs copied into the unscoped DocumentPicker cache directory, so Android picks
 * with `copyToCacheDirectory: false` (returning a `content://` URI) and falls
 * back to `fetch(uri)` if `ExpoFile` still rejects with a permission error.
 */
export async function readPickedAsset(
  asset: Pick<DocumentPickerAsset, 'uri' | 'file'>,
  format: StatementFormat,
): Promise<{ textContent?: string; bytes?: Uint8Array }> {
  if (Platform.OS === 'web') {
    if (asset.file) {
      if (format === 'csv') {
        return { textContent: await asset.file.text() };
      }
      return { bytes: new Uint8Array(await asset.file.arrayBuffer()) };
    }
    return format === 'csv'
      ? { textContent: await fetchAsText(asset.uri) }
      : { bytes: await fetchAsBytes(asset.uri) };
  }

  const file = new ExpoFile(asset.uri);
  try {
    if (format === 'csv') {
      return { textContent: await file.text() };
    }
    return { bytes: await file.bytes() };
  } catch (primaryError) {
    try {
      return format === 'csv'
        ? { textContent: await fetchAsText(asset.uri) }
        : { bytes: await fetchAsBytes(asset.uri) };
    } catch {
      throw primaryError;
    }
  }
}
