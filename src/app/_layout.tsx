import { useMigrations } from 'drizzle-orm/expo-sqlite/migrator';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { db } from '@/db/client';
import migrations from '@/db/migrations/migrations';
import { seedDefaultCategories } from '@/features/categories/repository';
import { registerNotificationHandler } from '@/features/reminders/notifications';
import { colors, spacing, typography } from '@/ui/theme';

SplashScreen.preventAutoHideAsync().catch(() => {
  // Splash screen was already prevented from hiding (e.g. Fast Refresh).
});

// Local reminders must render even when the app is in the foreground.
registerNotificationHandler();

export default function RootLayout() {
  const { success, error } = useMigrations(db, migrations);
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

  useEffect(() => {
    if (ready || failure) {
      SplashScreen.hideAsync().catch(() => {});
    }
  }, [ready, failure]);

  if (failure) {
    return (
      <View style={styles.centered}>
        <Text style={styles.errorTitle}>Database could not start</Text>
        <Text style={styles.errorMessage}>{failure.message}</Text>
      </View>
    );
  }

  if (!ready) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  return (
    <>
      <StatusBar style="dark" />
      <Stack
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
      </Stack>
    </>
  );
}

const styles = StyleSheet.create({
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
});
