import { Platform } from 'react-native';

import type {
  OneTapResponse,
  OneTapSuccessData,
  OneTapUser,
} from 'react-native-nitro-google-signin';

import {
  connectGoogleDrive,
  disconnectGoogleDrive,
  getGoogleDriveSetupIssue,
  getGoogleWebClientId,
  googleDriveTokenProvider,
  GoogleAuthError,
  GoogleDriveSetupError,
  restoreGoogleDriveSession,
  DRIVE_APP_DATA_SCOPE,
  GOOGLE_SIGN_IN_SCOPES,
} from '../googleAuth';

const mockConfigure = jest.fn();
const mockCheckPlayServices = jest.fn();
const mockSignIn = jest.fn();
const mockCreateAccount = jest.fn();
const mockPresentExplicitSignIn = jest.fn();
const mockRequestScopes = jest.fn();
const mockGetCurrentUser = jest.fn();
const mockGetTokens = jest.fn();
const mockClearCachedAccessToken = jest.fn();
const mockSignOut = jest.fn();

const mockSignInModule = {
  GoogleOneTapSignIn: {
    configure: (...args: unknown[]) => mockConfigure(...args),
    checkPlayServices: (...args: unknown[]) => mockCheckPlayServices(...args),
    signIn: (...args: unknown[]) => mockSignIn(...args),
    createAccount: (...args: unknown[]) => mockCreateAccount(...args),
    presentExplicitSignIn: (...args: unknown[]) =>
      mockPresentExplicitSignIn(...args),
    requestScopes: (...args: unknown[]) => mockRequestScopes(...args),
    getCurrentUser: (...args: unknown[]) => mockGetCurrentUser(...args),
    getTokens: (...args: unknown[]) => mockGetTokens(...args),
    clearCachedAccessToken: (...args: unknown[]) =>
      mockClearCachedAccessToken(...args),
    signOut: (...args: unknown[]) => mockSignOut(...args),
  },
  isSuccessResponse: (response: { type?: string; data?: unknown } | null) =>
    response?.type === 'success' && Boolean(response.data),
  isNoSavedCredentialFoundResponse: (response: { type?: string } | null) =>
    response?.type === 'noSavedCredentialFound',
  isCancelledResponse: (response: { type?: string } | null) =>
    response?.type === 'cancelled',
};

jest.mock('../googleSignInNative', () => ({
  loadNativeGoogleSignInModule: jest.fn(async () => mockSignInModule),
}));

const ORIGINAL_ENV = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
let clientCounter = 0;

function freshClientId(): string {
  clientCounter += 1;
  const id = `web-client-${clientCounter}.apps.googleusercontent.com`;
  process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = id;
  return id;
}

function makeUser(overrides: Partial<OneTapUser> = {}): OneTapUser {
  return {
    id: 'google-user-1',
    email: 'user@example.com',
    name: 'Test User',
    givenName: 'Test',
    familyName: 'User',
    photo: null,
    ...overrides,
  };
}

function makeSuccessData(
  overrides: Partial<OneTapSuccessData> = {},
): OneTapSuccessData {
  return {
    user: makeUser(),
    scopes: [...GOOGLE_SIGN_IN_SCOPES],
    idToken: 'id-token',
    serverAuthCode: null,
    ...overrides,
  };
}

function successResponse(
  overrides: Partial<OneTapSuccessData> = {},
): OneTapResponse {
  return { type: 'success', data: makeSuccessData(overrides) };
}

function noSavedResponse(): OneTapResponse {
  return { type: 'noSavedCredentialFound', data: null };
}

function cancelledResponse(): OneTapResponse {
  return { type: 'cancelled', data: null };
}

function codedError(code: string, message = 'native failure'): Error {
  return Object.assign(new Error(message), { code });
}

beforeEach(() => {
  Platform.OS = 'android';
  jest.clearAllMocks();
  freshClientId();
  mockCheckPlayServices.mockResolvedValue(undefined);
  mockSignIn.mockResolvedValue(successResponse());
  mockCreateAccount.mockResolvedValue(successResponse());
  mockPresentExplicitSignIn.mockResolvedValue(successResponse());
  mockRequestScopes.mockResolvedValue({
    accessToken: 'drive-access-token',
    serverAuthCode: null,
  });
  mockGetCurrentUser.mockReturnValue(makeSuccessData());
  mockGetTokens.mockResolvedValue({
    idToken: 'id-token',
    accessToken: 'access-token',
  });
  mockClearCachedAccessToken.mockResolvedValue(undefined);
  mockSignOut.mockResolvedValue(undefined);
});

afterAll(() => {
  if (ORIGINAL_ENV === undefined) {
    delete process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
  } else {
    process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = ORIGINAL_ENV;
  }
});

describe('Google Drive setup state', () => {
  it('reads the public web client ID from the environment', () => {
    process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = '  client-1  ';
    expect(getGoogleWebClientId()).toBe('client-1');

    process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = '   ';
    expect(getGoogleWebClientId()).toBeNull();
    expect(getGoogleDriveSetupIssue()).toContain('not configured');
  });

  it('treats web as unsupported and configured native as ready', () => {
    Platform.OS = 'web';
    expect(getGoogleDriveSetupIssue()).toContain('Android and iOS app builds');

    Platform.OS = 'android';
    freshClientId();
    expect(getGoogleDriveSetupIssue()).toBeNull();

    Platform.OS = 'ios';
    expect(getGoogleDriveSetupIssue()).toBeNull();
  });
});

describe('connectGoogleDrive', () => {
  it('configures minimal scopes and connects an existing Google session', async () => {
    const clientId = freshClientId();

    await expect(connectGoogleDrive()).resolves.toEqual({
      email: 'user@example.com',
      name: 'Test User',
    });

    expect(mockConfigure).toHaveBeenCalledWith({
      webClientId: clientId,
      scopes: [
        'openid',
        'email',
        'https://www.googleapis.com/auth/drive.appdata',
      ],
      offlineAccess: false,
    });
    expect(mockCheckPlayServices).toHaveBeenCalledTimes(1);
    expect(mockSignIn).toHaveBeenCalledTimes(1);
    expect(mockGetTokens).toHaveBeenCalledTimes(1);
    expect(mockCreateAccount).not.toHaveBeenCalled();
    expect(mockPresentExplicitSignIn).not.toHaveBeenCalled();
    expect(mockRequestScopes).not.toHaveBeenCalled();
  });

  it('falls back through createAccount and explicit sign-in, then requests Drive scope', async () => {
    freshClientId();
    mockSignIn.mockResolvedValue(noSavedResponse());
    mockCreateAccount.mockResolvedValue(noSavedResponse());
    mockPresentExplicitSignIn.mockResolvedValue(
      successResponse({ scopes: ['openid', 'email'] }),
    );

    await expect(connectGoogleDrive()).resolves.toEqual({
      email: 'user@example.com',
      name: 'Test User',
    });

    expect(mockSignIn).toHaveBeenCalledTimes(1);
    expect(mockCreateAccount).toHaveBeenCalledTimes(1);
    expect(mockPresentExplicitSignIn).toHaveBeenCalledTimes(1);
    expect(mockRequestScopes).toHaveBeenCalledWith([DRIVE_APP_DATA_SCOPE]);
    expect(mockRequestScopes).toHaveBeenCalledTimes(1);
    expect(mockGetTokens).not.toHaveBeenCalled();
  });

  it('returns null when the user cancels or does not grant Drive access', async () => {
    freshClientId();
    mockSignIn.mockResolvedValue(cancelledResponse());
    await expect(connectGoogleDrive()).resolves.toBeNull();
    expect(mockCreateAccount).not.toHaveBeenCalled();

    mockSignIn.mockResolvedValue(successResponse());
    mockRequestScopes.mockResolvedValue({
      accessToken: null,
      serverAuthCode: null,
    });
    mockSignIn.mockResolvedValue(
      successResponse({ scopes: ['openid', 'email'] }),
    );
    await expect(connectGoogleDrive()).resolves.toBeNull();

    mockRequestScopes.mockRejectedValue(codedError('SIGN_IN_CANCELLED'));
    await expect(connectGoogleDrive()).resolves.toBeNull();
  });

  it('maps native configuration errors to a helpful GoogleAuthError', async () => {
    freshClientId();
    mockSignIn.mockRejectedValue(codedError('DEVELOPER_ERROR'));

    await expect(connectGoogleDrive()).rejects.toMatchObject({
      name: 'GoogleAuthError',
      code: 'DEVELOPER_ERROR',
      message: expect.stringContaining('OAuth client'),
    });

    mockCheckPlayServices.mockRejectedValue(
      codedError('PLAY_SERVICES_NOT_AVAILABLE'),
    );
    mockSignIn.mockResolvedValue(successResponse());
    await expect(connectGoogleDrive()).rejects.toMatchObject({
      name: 'GoogleAuthError',
      message: expect.stringContaining('Play Services'),
    });
  });

  it('rejects when the build has no web client ID or is not native', async () => {
    delete process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
    await expect(connectGoogleDrive()).rejects.toBeInstanceOf(
      GoogleDriveSetupError,
    );

    Platform.OS = 'web';
    process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = 'web-client';
    await expect(connectGoogleDrive()).rejects.toBeInstanceOf(
      GoogleDriveSetupError,
    );
  });
});

describe('restoreGoogleDriveSession', () => {
  it('returns the signed-in account only when Drive scope is already granted', async () => {
    freshClientId();
    mockGetCurrentUser.mockReturnValue(null);
    await expect(restoreGoogleDriveSession()).resolves.toBeNull();

    mockGetCurrentUser.mockReturnValue(
      makeSuccessData({ scopes: ['openid', 'email'] }),
    );
    await expect(restoreGoogleDriveSession()).resolves.toBeNull();

    mockGetCurrentUser.mockReturnValue(
      makeSuccessData({
        user: makeUser({ email: 'other@example.com', name: null }),
      }),
    );
    await expect(restoreGoogleDriveSession()).resolves.toEqual({
      email: 'other@example.com',
      name: null,
    });
  });

  it('skips native access when unconfigured or on web', async () => {
    mockGetCurrentUser.mockClear();
    delete process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
    await expect(restoreGoogleDriveSession()).resolves.toBeNull();
    expect(mockGetCurrentUser).not.toHaveBeenCalled();

    Platform.OS = 'web';
    freshClientId();
    await expect(restoreGoogleDriveSession()).resolves.toBeNull();
    expect(mockGetCurrentUser).not.toHaveBeenCalled();
  });
});

describe('drive token provider', () => {
  it('returns a fresh access token without re-prompting when Drive is granted', async () => {
    freshClientId();

    await expect(googleDriveTokenProvider.getAccessToken()).resolves.toBe(
      'access-token',
    );
    expect(mockGetTokens).toHaveBeenCalledTimes(1);
    expect(mockRequestScopes).not.toHaveBeenCalled();
  });

  it('requests the Drive scope when it has not been granted yet', async () => {
    freshClientId();
    mockGetCurrentUser.mockReturnValue(
      makeSuccessData({ scopes: ['openid', 'email'] }),
    );

    await expect(googleDriveTokenProvider.getAccessToken()).resolves.toBe(
      'drive-access-token',
    );
    expect(mockRequestScopes).toHaveBeenCalledWith([DRIVE_APP_DATA_SCOPE]);
    expect(mockGetTokens).not.toHaveBeenCalled();

    mockRequestScopes.mockResolvedValue({
      accessToken: null,
      serverAuthCode: null,
    });
    await expect(googleDriveTokenProvider.getAccessToken()).rejects.toEqual(
      expect.objectContaining({
        name: 'GoogleAuthError',
        code: 'SIGN_IN_CANCELLED',
      }),
    );
  });

  it('reports when Google sign-in is missing or expired', async () => {
    freshClientId();
    mockGetCurrentUser.mockReturnValue(null);

    await expect(googleDriveTokenProvider.getAccessToken()).rejects.toEqual(
      expect.objectContaining({
        name: 'GoogleAuthError',
        code: 'SIGN_IN_REQUIRED',
      }),
    );

    mockGetCurrentUser.mockReturnValue(makeSuccessData());
    mockGetTokens.mockRejectedValue(codedError('SIGN_IN_REQUIRED'));
    await expect(googleDriveTokenProvider.getAccessToken()).rejects.toBeInstanceOf(
      GoogleAuthError,
    );
  });

  it('invalidates cached tokens and swallows invalidation errors', async () => {
    freshClientId();

    await googleDriveTokenProvider.invalidateAccessToken('stale-token');
    expect(mockClearCachedAccessToken).toHaveBeenCalledWith('stale-token');

    mockClearCachedAccessToken.mockRejectedValue(new Error('network'));
    await expect(
      googleDriveTokenProvider.invalidateAccessToken('stale-token'),
    ).resolves.toBeUndefined();
  });
});

describe('disconnectGoogleDrive', () => {
  it('clears only the native Google session on native builds', async () => {
    Platform.OS = 'android';
    await disconnectGoogleDrive();
    expect(mockSignOut).toHaveBeenCalledTimes(1);

    Platform.OS = 'ios';
    await disconnectGoogleDrive();
    expect(mockSignOut).toHaveBeenCalledTimes(2);

    Platform.OS = 'web';
    await disconnectGoogleDrive();
    expect(mockSignOut).toHaveBeenCalledTimes(2);
  });

  it('surfaces sign-out failures with a friendly message', async () => {
    Platform.OS = 'android';
    mockSignOut.mockRejectedValue(codedError('SIGN_OUT_FAILED'));

    await expect(disconnectGoogleDrive()).rejects.toEqual(
      expect.objectContaining({
        name: 'GoogleAuthError',
        message: 'Could not disconnect the Google account. Try again.',
      }),
    );
  });
});
