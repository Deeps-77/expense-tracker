import { Platform } from 'react-native';

import {
  loadNativeGoogleSignInModule,
  type GoogleSignInModule,
} from './googleSignInNative';

export const DRIVE_APP_DATA_SCOPE =
  'https://www.googleapis.com/auth/drive.appdata';
export const GOOGLE_SIGN_IN_SCOPES = [
  'openid',
  'email',
  DRIVE_APP_DATA_SCOPE,
] as const;

export interface GoogleAccount {
  email: string | null;
  name: string | null;
}

export interface AccessTokenProvider {
  getAccessToken: () => Promise<string>;
  invalidateAccessToken: (token: string) => Promise<void>;
}

export class GoogleDriveSetupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GoogleDriveSetupError';
  }
}

export class GoogleAuthError extends Error {
  code: string | null;

  constructor(message: string, code: string | null = null) {
    super(message);
    this.name = 'GoogleAuthError';
    this.code = code;
  }
}

let modulePromise: Promise<GoogleSignInModule> | null = null;
let configuredClientId: string | null = null;

/**
 * The OAuth *web* client ID is required by the native Google Sign-In SDK on
 * Android. It is read at bundle time; a missing value disables backup without
 * affecting the rest of the app.
 */
export function getGoogleWebClientId(): string | null {
  const value = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
  const trimmed = typeof value === 'string' ? value.trim() : '';
  return trimmed.length > 0 ? trimmed : null;
}

export function getGoogleDriveSetupIssue(): string | null {
  if (Platform.OS !== 'android' && Platform.OS !== 'ios') {
    return 'Google Drive backup is available in the Android and iOS app builds.';
  }
  if (!getGoogleWebClientId()) {
    return 'Google Drive backup is not configured in this build. Set EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID to your Google OAuth Web Client ID and rebuild the app. Everything else works without it.';
  }
  return null;
}

function errorCode(reason: unknown): string | null {
  if (typeof reason !== 'object' || reason === null || !('code' in reason)) {
    return null;
  }
  const code = (reason as { code?: unknown }).code;
  return typeof code === 'string' ? code : null;
}

export function isCancelledGoogleError(reason: unknown): boolean {
  return errorCode(reason) === 'SIGN_IN_CANCELLED';
}

function friendlyCodeMessage(code: string | null): string | null {
  switch (code) {
    case 'PLAY_SERVICES_NOT_AVAILABLE':
      return 'Google Play Services is unavailable or needs an update. Update it and try again.';
    case 'DEVELOPER_ERROR':
      return 'Google sign-in is misconfigured for this build. Check the Android OAuth client (package name and signing SHA-1) and the Web Client ID.';
    case 'SIGN_IN_REQUIRED':
      return 'Google sign-in has expired. Connect your Google account again.';
    case 'IN_PROGRESS':
      return 'Another Google sign-in request is already in progress. Try again.';
    case 'SIGN_OUT_FAILED':
      return 'Could not disconnect the Google account. Try again.';
    case 'SIGN_IN_CANCELLED':
      return 'Google sign-in was cancelled.';
    default:
      return null;
  }
}

function toGoogleError(reason: unknown): GoogleAuthError {
  if (reason instanceof GoogleAuthError) {
    return reason;
  }
  if (reason instanceof GoogleDriveSetupError) {
    return new GoogleAuthError(reason.message);
  }
  const code = errorCode(reason);
  const message =
    friendlyCodeMessage(code) ??
    (reason instanceof Error && reason.message.length > 0
      ? reason.message
      : 'Google sign-in failed. Try again.');
  return new GoogleAuthError(message, code);
}

async function loadGoogleSignInModule(): Promise<GoogleSignInModule> {
  if (Platform.OS !== 'android' && Platform.OS !== 'ios') {
    throw new GoogleDriveSetupError(
      'Google Drive backup is available in the Android and iOS app builds.',
    );
  }
  if (!modulePromise) {
    modulePromise = loadNativeGoogleSignInModule().catch(
      (reason: unknown) => {
        modulePromise = null;
        throw new GoogleDriveSetupError(
          `Google Sign-In is not available in this app build. Use a development or production build instead of Expo Go. ${
            reason instanceof Error ? reason.message : ''
          }`.trim(),
        );
      },
    );
  }
  return modulePromise;
}

async function getConfiguredModule(): Promise<GoogleSignInModule> {
  const clientId = getGoogleWebClientId();
  if (!clientId) {
    throw new GoogleDriveSetupError(
      'Google Drive backup is not configured in this build. Set EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID and rebuild the app.',
    );
  }
  const module = await loadGoogleSignInModule();
  if (configuredClientId !== clientId) {
    try {
      module.GoogleOneTapSignIn.configure({
        webClientId: clientId,
        scopes: [...GOOGLE_SIGN_IN_SCOPES],
        offlineAccess: false,
      });
    } catch (reason: unknown) {
      throw toGoogleError(reason);
    }
    configuredClientId = clientId;
  }
  return module;
}

function accountFromUser(
  user: {
    email: string | null;
    name: string | null;
  } | null,
): GoogleAccount {
  return {
    email: user?.email ?? null,
    name: user?.name ?? null,
  };
}

/**
 * Interactive Google sign-in asking only for openid, email, and the hidden
 * Drive app-data scope. Returns null when the user cancels.
 */
export async function connectGoogleDrive(): Promise<GoogleAccount | null> {
  const module = await getConfiguredModule();
  try {
    await module.GoogleOneTapSignIn.checkPlayServices();
    let response = await module.GoogleOneTapSignIn.signIn();
    if (module.isNoSavedCredentialFoundResponse(response)) {
      response = await module.GoogleOneTapSignIn.createAccount();
    }
    if (module.isNoSavedCredentialFoundResponse(response)) {
      response = await module.GoogleOneTapSignIn.presentExplicitSignIn();
    }
    if (module.isCancelledResponse(response) || !module.isSuccessResponse(response)) {
      return null;
    }

    const data = response.data;
    if (!data.scopes.includes(DRIVE_APP_DATA_SCOPE)) {
      const authorization = await module.GoogleOneTapSignIn.requestScopes([
        DRIVE_APP_DATA_SCOPE,
      ]);
      if (!authorization.accessToken) {
        return null;
      }
    } else {
      // Confirm an access token can be issued for the granted scopes without
      // showing another consent screen.
      await module.GoogleOneTapSignIn.getTokens();
    }

    return accountFromUser(data.user);
  } catch (reason: unknown) {
    if (isCancelledGoogleError(reason)) {
      return null;
    }
    throw toGoogleError(reason);
  }
}

/**
 * Reads the last signed-in Google account without showing UI. A stored
 * session without the Drive app-data scope is treated as disconnected so the
 * user explicitly grants access again.
 */
export async function restoreGoogleDriveSession(): Promise<GoogleAccount | null> {
  if (getGoogleDriveSetupIssue() !== null) {
    return null;
  }
  const module = await getConfiguredModule();
  const current = module.GoogleOneTapSignIn.getCurrentUser();
  if (!current || !current.scopes.includes(DRIVE_APP_DATA_SCOPE)) {
    return null;
  }
  return accountFromUser(current.user);
}

/** Clears the local Google session only; local data and Drive files stay. */
export async function disconnectGoogleDrive(): Promise<void> {
  if (Platform.OS !== 'android' && Platform.OS !== 'ios') {
    return;
  }
  const module = await loadGoogleSignInModule();
  try {
    await module.GoogleOneTapSignIn.signOut();
  } catch (reason: unknown) {
    throw toGoogleError(reason);
  }
}

async function fetchAccessToken(): Promise<string> {
  const module = await getConfiguredModule();
  try {
    const current = module.GoogleOneTapSignIn.getCurrentUser();
    if (!current) {
      throw new GoogleAuthError(
        'Connect your Google account again.',
        'SIGN_IN_REQUIRED',
      );
    }
    if (!current.scopes.includes(DRIVE_APP_DATA_SCOPE)) {
      const authorization = await module.GoogleOneTapSignIn.requestScopes([
        DRIVE_APP_DATA_SCOPE,
      ]);
      if (!authorization.accessToken) {
        throw new GoogleAuthError(
          'Google Drive access was not granted. Connect again and allow Drive access.',
          'SIGN_IN_CANCELLED',
        );
      }
      return authorization.accessToken;
    }
    const tokens = await module.GoogleOneTapSignIn.getTokens();
    return tokens.accessToken;
  } catch (reason: unknown) {
    throw toGoogleError(reason);
  }
}

export const googleDriveTokenProvider: AccessTokenProvider = {
  getAccessToken: fetchAccessToken,
  async invalidateAccessToken(token: string): Promise<void> {
    try {
      const module = await getConfiguredModule();
      await module.GoogleOneTapSignIn.clearCachedAccessToken(token);
    } catch {
      // The next getTokens() call still asks Google for a usable token.
    }
  },
};
