import type * as GoogleSignIn from 'react-native-nitro-google-signin';

export type GoogleSignInModule = typeof GoogleSignIn;

/**
 * Kept in its own module so the native Google Sign-In library is only loaded
 * when a native build actually connects. The dynamic import also lets tests
 * replace this loader without bundling Nitro modules.
 */
export function loadNativeGoogleSignInModule(): Promise<GoogleSignInModule> {
  return import('react-native-nitro-google-signin');
}
