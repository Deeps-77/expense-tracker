import { useMigrations } from 'drizzle-orm/expo-sqlite/migrator';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { db } from '@/db/client';
import migrations from '@/db/migrations/migrations';
import {
  AppLockProvider,
  useAppLock,
} from '@/features/appLock/AppLockProvider';
import { PinOnboarding } from '@/features/appLock/PinOnboarding';
import { PinUnlockScreen } from '@/features/appLock/PinUnlockScreen';
import { useDataRevision } from '@/features/backup/dataRevision';
import { seedDefaultCategories } from '@/features/categories/repository';
import { registerNotificationHandler } from '@/features/reminders/notifications';
import { colors, radius, spacing, typography } from '@/ui/theme';

SplashScreen.preventAutoHideAsync().catch(() => {
  // Splash screen was already prevented from hiding (e.g. Fast Refresh).
});

// Local reminders must render even when the app is in the foreground.
registerNotificationHandler();

export default function RootLayout() {
  return (
    <AppLockProvider>
      <RootNavigator />
    </AppLockProvider>
  );
}

function RootNavigator() {
  const { success, error } = useMigrations(db, migrations);
  const appLock = useAppLock();
  const dataRevision = useDataRevision();
  const [seedError, setSeedError] = useState<Error | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!success) {
      return;
    }

    let cancelled = false;

    seedDefaultCategories()
      .then(() => {
        if (!cancelled) {
          setReady(true);
        }
      })
      .catch((reason: unknown) => {
        if (!cancelled) {
          setSeedError(
            reason instanceof Error ? reason : new Error(String(reason)),
          );
        }
      });

    return () => {
      cancelled = true;
    };
  }, [success]);

  const failure = error ?? seedError;
  const lockError = appLock.error;

  useEffect(() => {
    if (failure || lockError || (ready && appLock.loaded)) {
      SplashScreen.hideAsync().catch(() => {});
    }
  }, [ready, failure, lockError, appLock.loaded]);

  // The launch gate must not be dismissed with Android Back while locked.
  useEffect(() => {
    if (!appLock.locked) {
      return;
    }
    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => true,
    );
    return () => subscription.remove();
  }, [appLock.locked]);

  if (failure) {
    return (
      <View style={styles.centered}>
        <Text style={styles.errorTitle}>Database could not start</Text>
        <Text style={styles.errorMessage}>{failure.message}</Text>
      </View>
    );
  }

  if (lockError) {
    return (
      <View style={styles.centered}>
        <Text style={styles.errorTitle}>App lock could not start</Text>
        <Text style={styles.errorMessage}>{lockError.message}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Retry loading app lock"
          onPress={() => {
            void appLock.reload();
          }}
          style={({ pressed }) => [
            styles.retryButton,
            pressed && styles.retryButtonPressed,
          ]}>
          <Text style={styles.retryLabel}>Try again</Text>
        </Pressable>
      </View>
    );
  }

  if (!ready || !appLock.loaded) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  if (appLock.pinLength === null && !appLock.onboardingSeen) {
    return (
      <>
        <StatusBar style="dark" />
        <PinOnboarding />
      </>
    );
  }

  const locked = appLock.locked;

  return (
    <View style={styles.root}>
      <StatusBar style="dark" />
      <View
        style={styles.flex}
        pointerEvents={locked ? 'none' : 'auto'}
        importantForAccessibility={
          locked ? 'no-hide-descendants' : 'auto'
        }
        accessibilityElementsHidden={locked}>
        <Stack
          key={dataRevision}
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: colors.background },
          }}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen
            name="add"
            options={{
              presentation: 'modal',
              headerShown: true,
              title: 'Add entry',
              headerTintColor: colors.text,
              headerStyle: { backgroundColor: colors.surface },
              headerShadowVisible: false,
            }}
          />
          <Stack.Screen
            name="edit/[id]"
            options={{
              presentation: 'modal',
              headerShown: true,
              title: 'Edit entry',
              headerTintColor: colors.text,
              headerStyle: { backgroundColor: colors.surface },
              headerShadowVisible: false,
            }}
          />
          <Stack.Screen
            name="account/[id]"
            options={{
              headerShown: true,
              title: 'Account',
              headerTintColor: colors.text,
              headerStyle: { backgroundColor: colors.surface },
              headerShadowVisible: false,
            }}
          />
          <Stack.Screen
            name="account-form"
            options={{
              presentation: 'modal',
              headerShown: true,
              title: 'Account',
              headerTintColor: colors.text,
              headerStyle: { backgroundColor: colors.surface },
              headerShadowVisible: false,
            }}
          />
          <Stack.Screen
            name="settings"
            options={{
              headerShown: true,
              title: 'Settings',
              headerTintColor: colors.text,
              headerStyle: { backgroundColor: colors.surface },
              headerShadowVisible: false,
            }}
          />
          <Stack.Screen
            name="currency"
            options={{
              presentation: 'modal',
              headerShown: true,
              title: 'Currency',
              headerTintColor: colors.text,
              headerStyle: { backgroundColor: colors.surface },
              headerShadowVisible: false,
            }}
          />
          <Stack.Screen
            name="budget"
            options={{
              presentation: 'modal',
              headerShown: true,
              title: 'Monthly budget',
              headerTintColor: colors.text,
              headerStyle: { backgroundColor: colors.surface },
              headerShadowVisible: false,
            }}
          />
          <Stack.Screen
            name="budgets"
            options={{
              headerShown: true,
              title: 'Budgets',
              headerTintColor: colors.text,
              headerStyle: { backgroundColor: colors.surface },
              headerShadowVisible: false,
            }}
          />
          <Stack.Screen
            name="categories"
            options={{
              presentation: 'modal',
              headerShown: true,
              title: 'Categories',
              headerTintColor: colors.text,
              headerStyle: { backgroundColor: colors.surface },
              headerShadowVisible: false,
            }}
          />
          <Stack.Screen
            name="category-form"
            options={{
              presentation: 'modal',
              headerShown: true,
              title: 'Category',
              headerTintColor: colors.text,
              headerStyle: { backgroundColor: colors.surface },
              headerShadowVisible: false,
            }}
          />
          <Stack.Screen
            name="reminder"
            options={{
              presentation: 'modal',
              headerShown: true,
              title: 'Daily reminder',
              headerTintColor: colors.text,
              headerStyle: { backgroundColor: colors.surface },
              headerShadowVisible: false,
            }}
          />
          <Stack.Screen
            name="export"
            options={{
              presentation: 'modal',
              headerShown: true,
              title: 'Export CSV',
              headerTintColor: colors.text,
              headerStyle: { backgroundColor: colors.surface },
              headerShadowVisible: false,
            }}
          />
          <Stack.Screen
            name="import-statement"
            options={{
              presentation: 'modal',
              headerShown: true,
              title: 'Import statement',
              headerTintColor: colors.text,
              headerStyle: { backgroundColor: colors.surface },
              headerShadowVisible: false,
            }}
          />
          <Stack.Screen
            name="statement-history"
            options={{
              headerShown: true,
              title: 'Import history',
              headerTintColor: colors.text,
              headerStyle: { backgroundColor: colors.surface },
              headerShadowVisible: false,
            }}
          />
          <Stack.Screen
            name="goal-form"
            options={{
              presentation: 'modal',
              headerShown: true,
              title: 'Savings goal',
              headerTintColor: colors.text,
              headerStyle: { backgroundColor: colors.surface },
              headerShadowVisible: false,
            }}
          />
          <Stack.Screen
            name="chat-settings"
            options={{
              headerShown: true,
              title: 'AI assistant',
              headerTintColor: colors.text,
              headerStyle: { backgroundColor: colors.surface },
              headerShadowVisible: false,
            }}
          />
          <Stack.Screen
            name="llm-settings"
            options={{
              headerShown: true,
              title: 'Local LLM',
              headerTintColor: colors.text,
              headerStyle: { backgroundColor: colors.surface },
              headerShadowVisible: false,
            }}
          />
          <Stack.Screen
            name="app-lock"
            options={{
              headerShown: true,
              title: 'App lock',
              headerTintColor: colors.text,
              headerStyle: { backgroundColor: colors.surface },
              headerShadowVisible: false,
            }}
          />
          <Stack.Screen
            name="google-drive-backup"
            options={{
              headerShown: true,
              title: 'Google Drive backup',
              headerTintColor: colors.text,
              headerStyle: { backgroundColor: colors.surface },
              headerShadowVisible: false,
            }}
          />
        </Stack>
      </View>
      {locked ? (
        <View style={styles.lockOverlay} accessibilityViewIsModal>
          <PinUnlockScreen />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  flex: {
    flex: 1,
  },
  lockOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: colors.background,
    zIndex: 10,
    elevation: 10,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
    padding: spacing.xl,
  },
  errorTitle: {
    fontSize: typography.heading,
    fontWeight: '700',
    color: colors.text,
    marginBottom: spacing.sm,
    textAlign: 'center',
  },
  errorMessage: {
    fontSize: typography.body,
    color: colors.textMuted,
    textAlign: 'center',
  },
  retryButton: {
    marginTop: spacing.xl,
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.xl,
  },
  retryButtonPressed: {
    backgroundColor: '#4338CA',
  },
  retryLabel: {
    color: colors.white,
    fontSize: typography.body,
    fontWeight: '700',
  },
});
