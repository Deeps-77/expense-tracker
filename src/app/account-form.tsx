import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { and, eq, isNull } from 'drizzle-orm';
import { router, useLocalSearchParams } from 'expo-router';
import {
  ActivityIndicator,
  Alert,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { db } from '@/db/client';
import { accounts } from '@/db/schema';
import {
  AccountForm,
  type AccountFormValues,
} from '@/features/accounts/AccountForm';
import {
  addAccount,
  setAccountArchived,
  setAccountOpeningBalanceForMonth,
  softDeleteAccount,
  softDeleteAccountOpeningBalanceForMonth,
  updateAccount,
} from '@/features/accounts/repository';
import { useCurrency } from '@/features/settings/useCurrency';
import { colors, spacing, typography } from '@/ui/theme';

export default function AccountFormScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const accountId = typeof id === 'string' && id.length > 0 ? id : null;
  const defaultCurrency = useCurrency();

  const { data, error, updatedAt } = useLiveQuery(
    db
      .select()
      .from(accounts)
      .where(
        accountId
          ? and(eq(accounts.id, accountId), isNull(accounts.deletedAt))
          : isNull(accounts.id),
      )
      .limit(1),
    [accountId],
  );

  const account = data?.[0];

  const handleSubmit = async (values: AccountFormValues) => {
    if (accountId) {
      await updateAccount(accountId, values);
      if (values.openingAmountEntered) {
        await setAccountOpeningBalanceForMonth(
          accountId,
          values.openingMonth,
          values.openingBalanceMinor,
        );
      } else {
        await softDeleteAccountOpeningBalanceForMonth(
          accountId,
          values.openingMonth,
        );
      }
    } else {
      await addAccount(values);
    }
    router.back();
  };

  const confirmDelete = () => {
    if (!accountId) return;
    Alert.alert(
      'Delete account?',
      'Accounts with transactions cannot be deleted. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            void softDeleteAccount(accountId)
              .then(() => router.back())
              .catch((reason: unknown) => {
                Alert.alert(
                  'Could not delete account',
                  reason instanceof Error
                    ? reason.message
                    : 'Please try again.',
                );
              });
          },
        },
      ],
    );
  };

  const toggleArchive = () => {
    if (!accountId || !account) return;
    void setAccountArchived(accountId, !account.archived)
      .then(() => router.back())
      .catch((reason: unknown) => {
        Alert.alert(
          account.archived ? 'Could not restore account' : 'Could not archive account',
          reason instanceof Error ? reason.message : 'Please try again.',
        );
      });
  };

  if (error) {
    return (
      <View style={styles.centered}>
        <Text style={styles.title}>Could not load account</Text>
        <Text style={styles.body}>{error.message}</Text>
      </View>
    );
  }

  if (accountId && updatedAt === undefined) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  if (accountId && !account) {
    return (
      <View style={styles.centered}>
        <Text style={styles.title}>Account not found</Text>
        <Text style={styles.body}>It may have been deleted.</Text>
      </View>
    );
  }

  return (
    <AccountForm
      key={account?.id ?? 'new'}
      initial={account ?? null}
      defaultCurrency={defaultCurrency}
      submitLabel={account ? 'Save changes' : 'Create account'}
      archived={account?.archived ?? false}
      onSubmit={handleSubmit}
      onArchive={account ? toggleArchive : undefined}
      onDelete={account ? confirmDelete : undefined}
    />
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
  title: {
    fontSize: typography.heading,
    fontWeight: '700',
    color: colors.text,
    marginBottom: spacing.sm,
    textAlign: 'center',
  },
  body: {
    fontSize: typography.body,
    color: colors.textMuted,
    textAlign: 'center',
  },
});
