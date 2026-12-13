import Ionicons from '@expo/vector-icons/Ionicons';
import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { and, desc, eq, gte, isNull, lt } from 'drizzle-orm';
import { router } from 'expo-router';
import { useMemo } from 'react';
import {
  Alert,
  Pressable,
  SectionList,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { db } from '@/db/client';
import { categories, transactions } from '@/db/schema';
import { useCurrency } from '@/features/settings/useCurrency';
import {
  softDeleteTransaction,
  type TransactionListItem,
} from '@/features/transactions/repository';
import {
  currentMonthKey,
  formatDayLabel,
  formatMonthLabel,
  monthStart,
  nextMonthStart,
} from '@/lib/dates';
import { formatMoneyMinor } from '@/lib/money';
import { colors, radius, spacing, typography } from '@/ui/theme';

const MONTH = currentMonthKey();

interface TransactionSection {
  title: string;
  data: TransactionListItem[];
}

export default function HomeScreen() {
  const currency = useCurrency();
  const { data, error } = useLiveQuery(
    db
      .select({
        id: transactions.id,
        amountMinor: transactions.amountMinor,
        currency: transactions.currency,
        occurredOn: transactions.occurredOn,
        note: transactions.note,
        categoryName: categories.name,
        categoryEmoji: categories.emoji,
        categoryColor: categories.color,
      })
      .from(transactions)
      .leftJoin(categories, eq(transactions.categoryId, categories.id))
      .where(
        and(
          isNull(transactions.deletedAt),
          eq(transactions.type, 'expense'),
          gte(transactions.occurredOn, monthStart(MONTH)),
          lt(transactions.occurredOn, nextMonthStart(MONTH)),
        ),
      )
      .orderBy(desc(transactions.occurredOn), desc(transactions.createdAt)),
    [MONTH],
  );

  const rows = useMemo(() => data ?? [], [data]);

  // A transaction keeps the currency it was saved in, so changing the
  // preference can leave mixed currencies in one month. Sum per currency
  // instead of pretending the minor units are all the same unit.
  const totals = useMemo(() => {
    const byCurrency = new Map<string, number>();

    for (const row of rows) {
      byCurrency.set(
        row.currency,
        (byCurrency.get(row.currency) ?? 0) + row.amountMinor,
      );
    }

    return Array.from(byCurrency.entries()).sort(([a], [b]) =>
      a.localeCompare(b),
    );
  }, [rows]);

  const sections = useMemo<TransactionSection[]>(() => {
    const byDay = new Map<string, TransactionListItem[]>();

    for (const row of rows) {
      const dayRows = byDay.get(row.occurredOn) ?? [];
      dayRows.push(row);
      byDay.set(row.occurredOn, dayRows);
    }

    return Array.from(byDay, ([title, dayRows]) => ({
      title,
      data: dayRows,
    }));
  }, [rows]);

  const confirmDelete = (item: TransactionListItem) => {
    Alert.alert('Delete expense?', 'This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          void softDeleteTransaction(item.id);
        },
      },
    ]);
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <SectionList
        sections={sections}
        keyExtractor={(item) => item.id}
        stickySectionHeadersEnabled={false}
        contentContainerStyle={styles.content}
        ListHeaderComponent={
          <View style={styles.header}>
            <Text style={styles.monthLabel}>{formatMonthLabel(MONTH)}</Text>
            <Text style={styles.totalLabel}>Spent this month</Text>
            {totals.length === 0 ? (
              <Text style={styles.total}>
                {formatMoneyMinor(0, currency)}
              </Text>
            ) : (
              totals.map(([code, amount]) => (
                <Text key={code} style={styles.total}>
                  {formatMoneyMinor(amount, code)}
                </Text>
              ))
            )}
            <Text style={styles.count}>
              {rows.length === 0
                ? 'No expenses yet'
                : `${rows.length} ${rows.length === 1 ? 'expense' : 'expenses'}`}
            </Text>
            {error ? (
              <Text style={styles.errorText}>{error.message}</Text>
            ) : null}
          </View>
        }
        renderSectionHeader={({ section }) => (
          <Text style={styles.dayLabel}>{formatDayLabel(section.title)}</Text>
        )}
        renderItem={({ item }) => (
          <Pressable
            onPress={() =>
              router.push({
                pathname: '/edit/[id]',
                params: { id: item.id },
              })
            }
            onLongPress={() => confirmDelete(item)}
            delayLongPress={350}
            accessibilityRole="button"
            accessibilityHint="Tap to edit, long press to delete"
            style={({ pressed }) => [
              styles.row,
              pressed && styles.rowPressed,
            ]}>
            <View
              style={[
                styles.emojiCircle,
                { backgroundColor: `${item.categoryColor ?? '#64748B'}1A` },
              ]}>
              <Text style={styles.emoji}>{item.categoryEmoji ?? '🏷️'}</Text>
            </View>
            <View style={styles.rowBody}>
              <Text style={styles.categoryName} numberOfLines={1}>
                {item.categoryName ?? 'Uncategorized'}
              </Text>
              {item.note ? (
                <Text style={styles.note} numberOfLines={1}>
                  {item.note}
                </Text>
              ) : null}
            </View>
            <Text style={styles.amount}>
              {formatMoneyMinor(item.amountMinor, item.currency)}
            </Text>
          </Pressable>
        )}
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Text style={styles.emptyEmoji}>🧾</Text>
            <Text style={styles.emptyTitle}>Nothing logged this month</Text>
            <Text style={styles.emptyBody}>
              Tap + to add your first expense.
            </Text>
          </View>
        }
      />

      <Pressable
        accessibilityLabel="Add expense"
        onPress={() => router.push('/add')}
        style={({ pressed }) => [styles.fab, pressed && styles.fabPressed]}>
        <Ionicons name="add" size={30} color={colors.white} />
      </Pressable>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    paddingHorizontal: spacing.lg,
    paddingBottom: 120,
  },
  header: {
    paddingTop: spacing.md,
    paddingBottom: spacing.xl,
  },
  monthLabel: {
    fontSize: typography.caption,
    fontWeight: '600',
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  totalLabel: {
    marginTop: spacing.sm,
    fontSize: typography.body,
    color: colors.textMuted,
  },
  total: {
    marginTop: spacing.xs,
    fontSize: 40,
    fontWeight: '800',
    color: colors.text,
    letterSpacing: -1,
  },
  count: {
    marginTop: spacing.xs,
    fontSize: typography.caption,
    color: colors.textMuted,
  },
  errorText: {
    marginTop: spacing.sm,
    color: colors.danger,
    fontSize: typography.caption,
  },
  dayLabel: {
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
    marginBottom: spacing.sm,
  },
  rowPressed: {
    backgroundColor: colors.surfaceMuted,
  },
  emojiCircle: {
    width: 42,
    height: 42,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emoji: {
    fontSize: 20,
  },
  rowBody: {
    flex: 1,
    gap: 2,
  },
  categoryName: {
    fontSize: typography.body,
    fontWeight: '600',
    color: colors.text,
  },
  note: {
    fontSize: typography.caption,
    color: colors.textMuted,
  },
  amount: {
    fontSize: typography.body,
    fontWeight: '700',
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  emptyState: {
    alignItems: 'center',
    paddingTop: spacing.xxl,
    paddingHorizontal: spacing.xl,
  },
  emptyEmoji: {
    fontSize: 44,
    marginBottom: spacing.md,
  },
  emptyTitle: {
    fontSize: typography.heading,
    fontWeight: '700',
    color: colors.text,
    marginBottom: spacing.xs,
    textAlign: 'center',
  },
  emptyBody: {
    fontSize: typography.body,
    color: colors.textMuted,
    textAlign: 'center',
  },
  fab: {
    position: 'absolute',
    right: spacing.xl,
    bottom: spacing.xl,
    width: 58,
    height: 58,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 6,
    shadowColor: '#000000',
    shadowOpacity: 0.2,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
  },
  fabPressed: {
    backgroundColor: '#4338CA',
  },
});
