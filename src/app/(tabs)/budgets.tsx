import Ionicons from '@expo/vector-icons/Ionicons';
import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BudgetSummaryCard } from '@/features/budgets/BudgetSummaryCard';
import { budgetQuery } from '@/features/budgets/repository';
import { useCurrency } from '@/features/settings/useCurrency';
import { transactionsQuery } from '@/features/transactions/repository';
import {
  currentMonthKey,
  formatMonthLabel,
  shiftMonthKey,
} from '@/lib/dates';
import { formatMoneyMinor } from '@/lib/money';
import { colors, radius, spacing, typography } from '@/ui/theme';

export default function BudgetsScreen() {
  const preferredCurrency = useCurrency();
  const [monthKey, setMonthKey] = useState(() => currentMonthKey());

  const { data: budgetData, error: budgetError } = useLiveQuery(
    budgetQuery(monthKey),
    [monthKey],
  );
  const budgetRow = budgetData?.[0];
  const budget = budgetRow?.month === monthKey ? budgetRow : null;

  const { data, error } = useLiveQuery(
    transactionsQuery({ monthKey, types: ['expense'] }),
    [monthKey],
  );
  const rows = useMemo(() => data ?? [], [data]);

  const totals = useMemo(() => {
    const byCurrency = new Map<string, number>();
    for (const row of rows) {
      byCurrency.set(
        row.currency,
        (byCurrency.get(row.currency) ?? 0) + row.amountMinor,
      );
    }
    return Array.from(byCurrency.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([currency, amountMinor]) => ({ currency, amountMinor }));
  }, [rows]);

  const budgetCurrency = budget?.currency ?? preferredCurrency;
  const budgetSpentMinor =
    totals.find((total) => total.currency === budgetCurrency)?.amountMinor ?? 0;
  const hasOtherCurrencies = totals.some(
    (total) => total.currency !== budgetCurrency,
  );

  const thisMonth = currentMonthKey();
  const isCurrentMonth = monthKey === thisMonth;
  const errorMessage = budgetError?.message ?? error?.message;

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}>
        <Text style={styles.title}>Budgets</Text>
        <Text style={styles.subtitle}>Keep spending inside your limit</Text>

        <View style={styles.monthBar}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Previous month"
            onPress={() => setMonthKey((prev) => shiftMonthKey(prev, -1))}
            style={({ pressed }) => [
              styles.monthArrow,
              pressed && styles.monthArrowPressed,
            ]}>
            <Ionicons name="chevron-back" size={20} color={colors.text} />
          </Pressable>

          <Text style={styles.monthTitle}>{formatMonthLabel(monthKey)}</Text>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Next month"
            onPress={() => setMonthKey((prev) => shiftMonthKey(prev, 1))}
            style={({ pressed }) => [
              styles.monthArrow,
              pressed && styles.monthArrowPressed,
            ]}>
            <Ionicons name="chevron-forward" size={20} color={colors.text} />
          </Pressable>

          {!isCurrentMonth ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Jump to current month"
              onPress={() => setMonthKey(thisMonth)}
              style={({ pressed }) => [
                styles.todayPill,
                pressed && styles.todayPillPressed,
              ]}>
              <Text style={styles.todayPillText}>This month</Text>
            </Pressable>
          ) : null}
        </View>

        {errorMessage ? (
          <Text style={styles.errorText}>{errorMessage}</Text>
        ) : null}

        {data === undefined ? (
          <View style={styles.loadingCard}>
            <ActivityIndicator color={colors.primary} />
          </View>
        ) : (
          <>
            <BudgetSummaryCard
              budgetMinor={budget?.amountMinor ?? null}
              spentMinor={budgetSpentMinor}
              currency={budgetCurrency}
              otherCurrencies={budget != null && hasOtherCurrencies}
              onPress={() =>
                router.push({
                  pathname: '/budget',
                  params: { month: monthKey },
                })
              }
            />

            <View style={styles.card}>
              <Text style={styles.cardTitle}>Spending by currency</Text>
              {totals.length === 0 ? (
                <Text style={styles.mutedBody}>
                  No expenses logged in {formatMonthLabel(monthKey)}.
                </Text>
              ) : (
                totals.map((total) => (
                  <View key={total.currency} style={styles.spendRow}>
                    <View style={styles.currencyBadge}>
                      <Text style={styles.currencyBadgeText}>
                        {total.currency}
                      </Text>
                    </View>
                    <Text style={styles.spendLabel}>Expenses</Text>
                    <Text style={styles.spendAmount}>
                      {formatMoneyMinor(total.amountMinor, total.currency)}
                    </Text>
                  </View>
                ))
              )}
            </View>

            {budget ? (
              <Pressable
                accessibilityRole="button"
                onPress={() =>
                  router.push({
                    pathname: '/budget',
                    params: { month: monthKey },
                  })
                }
                style={({ pressed }) => [
                  styles.secondaryButton,
                  pressed && styles.secondaryButtonPressed,
                ]}>
                <Ionicons
                  name="create-outline"
                  size={18}
                  color={colors.primary}
                />
                <Text style={styles.secondaryLabel}>Edit budget</Text>
              </Pressable>
            ) : null}

            <Text style={styles.footnote}>
              Only expenses in the budget currency count toward the limit.
              Transfers between your own accounts are never spending.
            </Text>
          </>
        )}
      </ScrollView>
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
    paddingBottom: spacing.xxl,
  },
  title: {
    marginTop: spacing.md,
    fontSize: typography.title,
    fontWeight: '800',
    color: colors.text,
    letterSpacing: -0.5,
  },
  subtitle: {
    marginTop: 2,
    fontSize: typography.body,
    color: colors.textMuted,
  },
  monthBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginTop: spacing.lg,
  },
  monthArrow: {
    width: 34,
    height: 34,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthArrowPressed: {
    backgroundColor: colors.surfaceMuted,
  },
  monthTitle: {
    flex: 1,
    textAlign: 'center',
    fontSize: typography.body,
    fontWeight: '700',
    color: colors.text,
  },
  todayPill: {
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySoft,
  },
  todayPillPressed: {
    opacity: 0.7,
  },
  todayPillText: {
    fontSize: typography.caption,
    fontWeight: '600',
    color: colors.primary,
  },
  errorText: {
    marginTop: spacing.md,
    color: colors.danger,
    fontSize: typography.caption,
  },
  loadingCard: {
    paddingVertical: spacing.xxl,
    alignItems: 'center',
  },
  card: {
    marginTop: spacing.lg,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: spacing.lg,
  },
  cardTitle: {
    fontSize: typography.heading,
    fontWeight: '700',
    color: colors.text,
  },
  mutedBody: {
    marginTop: spacing.sm,
    fontSize: typography.body,
    color: colors.textMuted,
    lineHeight: 22,
  },
  spendRow: {
    marginTop: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  currencyBadge: {
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.pill,
    paddingVertical: 3,
    paddingHorizontal: spacing.sm,
  },
  currencyBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.textMuted,
    letterSpacing: 0.4,
  },
  spendLabel: {
    flex: 1,
    fontSize: typography.body,
    color: colors.textMuted,
  },
  spendAmount: {
    fontSize: typography.body,
    fontWeight: '700',
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  secondaryButton: {
    marginTop: spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.primarySoft,
  },
  secondaryButtonPressed: {
    opacity: 0.7,
  },
  secondaryLabel: {
    fontSize: typography.body,
    fontWeight: '700',
    color: colors.primary,
  },
  footnote: {
    marginTop: spacing.xl,
    fontSize: typography.caption,
    lineHeight: 19,
    color: colors.textMuted,
  },
});
