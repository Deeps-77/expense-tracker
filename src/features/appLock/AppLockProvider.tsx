import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { AppState, Platform } from 'react-native';

import {
  clearPin,
  loadPinRecord,
  markPinOnboardingSeen,
  savePin,
  wasPinOnboardingSeen,
} from './pinRepository';
import type { PinLength } from './pinRules';

interface AppLockState {
  loaded: boolean;
  error: Error | null;
  pinLength: PinLength | null;
  onboardingSeen: boolean;
  unlocked: boolean;
}

interface AppLockContextValue extends AppLockState {
  /** PIN storage uses SecureStore, which is only available in native builds. */
  supported: boolean;
  /** True when a PIN exists and the in-memory session has not been unlocked. */
  locked: boolean;
  reload: () => Promise<void>;
  skipOnboarding: () => Promise<void>;
  saveNewPin: (pin: string, length: PinLength) => Promise<void>;
  disablePin: () => Promise<void>;
  unlock: () => void;
}

const AppLockContext = createContext<AppLockContextValue | null>(null);

function isAppLockSupported(): boolean {
  return Platform.OS === 'android' || Platform.OS === 'ios';
}

function unsupportedError(): Error {
  return new Error('App lock is available in the Android and iOS app builds.');
}

function toError(reason: unknown): Error {
  return reason instanceof Error ? reason : new Error(String(reason));
}

function errorMessage(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}

/**
 * Owns the app-lock session. A PIN is device-only state stored as a salted
 * hash in SecureStore; it is never part of database backups.
 */
export function AppLockProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppLockState>({
    loaded: false,
    error: null,
    pinLength: null,
    onboardingSeen: false,
    unlocked: false,
  });

  const load = useCallback(async () => {
    if (!isAppLockSupported()) {
      setState({
        loaded: true,
        error: null,
        pinLength: null,
        onboardingSeen: true,
        unlocked: true,
      });
      return;
    }

    setState((previous) => ({
      ...previous,
      loaded: false,
      error: null,
    }));

    try {
      const [record, onboardingSeen] = await Promise.all([
        loadPinRecord(),
        wasPinOnboardingSeen(),
      ]);
      setState({
        loaded: true,
        error: null,
        pinLength: record?.length ?? null,
        onboardingSeen: onboardingSeen || record !== null,
        // No PIN means there is nothing to unlock; a configured PIN always
        // starts a cold launch locked.
        unlocked: record === null,
      });
    } catch (reason: unknown) {
      setState((previous) => ({
        ...previous,
        loaded: true,
        error: toError(reason),
      }));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState !== 'background') {
        return;
      }
      // Lock in memory as soon as the app leaves the foreground so the
      // overlay is already covering content if Android resumes this activity.
      setState((previous) =>
        previous.pinLength !== null && previous.unlocked
          ? { ...previous, unlocked: false }
          : previous,
      );
    });

    return () => subscription.remove();
  }, []);

  const skipOnboarding = useCallback(async () => {
    if (!isAppLockSupported()) {
      setState((previous) => ({
        ...previous,
        onboardingSeen: true,
        unlocked: true,
      }));
      return;
    }
    await markPinOnboardingSeen();
    setState((previous) => ({
      ...previous,
      onboardingSeen: true,
      unlocked: true,
    }));
  }, []);

  const saveNewPin = useCallback(
    async (pin: string, length: PinLength) => {
      if (!isAppLockSupported()) {
        throw unsupportedError();
      }
      const record = await savePin(pin, length);
      try {
        await markPinOnboardingSeen();
      } catch {
        // A saved PIN already suppresses the onboarding offer; the flag only
        // prevents the offer from returning if the PIN is later removed.
      }
      setState({
        loaded: true,
        error: null,
        pinLength: record.length,
        onboardingSeen: true,
        unlocked: true,
      });
    },
    [],
  );

  const disablePin = useCallback(async () => {
    if (!isAppLockSupported()) {
      setState({
        loaded: true,
        error: null,
        pinLength: null,
        onboardingSeen: true,
        unlocked: true,
      });
      return;
    }
    try {
      await clearPin();
    } catch (reason: unknown) {
      throw new Error(`Could not turn off app lock: ${errorMessage(reason)}`);
    }
    try {
      await markPinOnboardingSeen();
    } catch {
      // The session stays unlocked either way; failing to remember the
      // onboarding flag should not leave the user stuck.
    }
    setState({
      loaded: true,
      error: null,
      pinLength: null,
      onboardingSeen: true,
      unlocked: true,
    });
  }, []);

  const unlock = useCallback(() => {
    // A pending verification must not unlock an app that has been sent to the
    // background; PinVerify also invalidates in-flight checks on background.
    if (!isAppLockSupported() || AppState.currentState !== 'active') {
      return;
    }
    setState((previous) =>
      previous.pinLength === null
        ? previous
        : { ...previous, unlocked: true },
    );
  }, []);

  const supported = isAppLockSupported();

  const value = useMemo<AppLockContextValue>(
    () => ({
      ...state,
      supported,
      locked: state.pinLength !== null && !state.unlocked,
      reload: load,
      skipOnboarding,
      saveNewPin,
      disablePin,
      unlock,
    }),
    [
      state,
      supported,
      load,
      skipOnboarding,
      saveNewPin,
      disablePin,
      unlock,
    ],
  );

  return (
    <AppLockContext.Provider value={value}>{children}</AppLockContext.Provider>
  );
}

export function useAppLock(): AppLockContextValue {
  const value = useContext(AppLockContext);
  if (!value) {
    throw new Error('useAppLock must be used inside AppLockProvider.');
  }
  return value;
}
