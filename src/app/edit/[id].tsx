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
import { transactions } from '@/db/schema';
import {
  softDeleteTransaction,
  updateTransaction,
} from '@/features/transactions/repository';
import {
  TransactionForm,
  type TransactionFormValues,
} from '@/features/transactions/TransactionForm';
import { colors, spacing, typography } from '@/ui/theme';

export default function EditTransactionScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const transactionId = id ?? '';

  const { data, error } = useLiveQuery(
    db
      .select()
      .from(transactions)
      .where(
        and(
          eq(transactions.id, transactionId),
          isNull(transactions.deletedAt),
        ),
      )
      .limit(1),
    [transactionId],
  );

  const transaction = data?.[0];

  const handleSubmit = async (values: TransactionFormValues) => {
    await updateTransaction(transactionId, {
      amountMinor: values.amountMinor,
      categoryId: values.categoryId,
      occurredOn: values.occurredOn,
      note: values.note,
    });
    router.back();
  };

  const confirmDelete = () => {
    Alert.alert('Delete expense?', 'This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          void softDeleteTransaction(transactionId)
            .then(() => router.back())
            .catch((reason: unknown) => {
              Alert.alert(
                'Could not delete expense',
                reason instanceof Error ? reason.message : 'Please try again.',
              );
            });
        },
      },
    ]);
  };

  if (error) {
    return (
      <View style={styles.centered}>
        <Text style={styles.title}>Could not load expense</Text>
        <Text style={styles.body}>{error.message}</Text>
      </View>
    );
  }

  if (data === undefined) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  if (!transaction) {
    return (
      <View style={styles.centered}>
        <Text style={styles.title}>Expense not found</Text>
        <Text style={styles.body}>It may have been deleted.</Text>
      </View>
    );
  }

  return (
    <TransactionForm
      key={transaction.id}
      currency={transaction.currency}
      initialAmountMinor={transaction.amountMinor}
      initialCategoryId={transaction.categoryId}
      initialOccurredOn={transaction.occurredOn}
      initialNote={transaction.note}
      submitLabel="Save changes"
      autoFocusAmount={false}
      onSubmit={handleSubmit}
      onDelete={confirmDelete}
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
