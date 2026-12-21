import Ionicons from '@expo/vector-icons/Ionicons';
import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { router, useLocalSearchParams } from 'expo-router';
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

import { accountBalancesQuery } from '@/features/accounts/repository';
import { BudgetSummaryCard } from '@/features/budgets/BudgetSummaryCard';
import { computeBudgetProgress } from '@/features/budgets/progress';
import { budgetLimitQuery } from '@/features/budgets/repository';
import { goalsQuery } from '@/features/goals/repository';
import { useCurrency } from '@/features/settings/useCurrency';
import { transactionsQuery } from '@/features/transactions/repository';
import {
  currentMonthKey,
  formatMonthLabel,
  isMonthKey,
  shiftMonthKey,
} from '@/lib/dates';
import { formatMoneyMinor } from '@/lib/money';
import { colors, radius, spacing, typography } from '@/ui/theme';

export default function BudgetsScreen() {
  const preferredCurrency = useCurrency();
  const { month } = useLocalSearchParams<{ month?: string }>();
  const [monthKey, setMonthKey] = useState(() =>
    isMonthKey(month) ? month : currentMonthKey(),
  );

  const { data: budgetData, error: budgetError } = useLiveQuery(
    budgetLimitQuery(monthKey),
    [monthKey],
  );

  const overallBudget = budgetData?.find(
    (row) => row.accountId == null && row.categoryId == null,
  ) ?? null;
  const categoryBudgets = budgetData?.filter(
    (row) => row.categoryId != null,
  ) ?? [];
  const accountBudgets = useMemo(
    () =>
      budgetData?.filter(
        (row) => row.accountId != null && row.categoryId == null,
      ) ?? [],
    [budgetData],
  );

  const { data, error } = useLiveQuery(
    transactionsQuery({ monthKey, types: ['expense'] }),
    [monthKey],
  );
  const rows = useMemo(() => data ?? [], [data]);

  const { data: goalData } = useLiveQuery(goalsQuery());
  const { data: accountData } = useLiveQuery(
    accountBalancesQuery({ includeArchived: true }),
  );
  const accountsById = useMemo(
    () => new Map((accountData ?? []).map((account) => [account.id, account])),
    [accountData],
  );
  const activeAccounts = useMemo(
    () => (accountData ?? []).filter((account) => !account.archived),
    [accountData],
  );
  const nextUnbudgetedAccountId = useMemo(() => {
    const budgetedIds = new Set(
      accountBudgets.map((b) => b.accountId).filter(Boolean),
    );
    return (
      activeAccounts.find((account) => !budgetedIds.has(account.id))?.id ??
      activeAccounts[0]?.id ??
      null
    );
  }, [activeAccounts, accountBudgets]);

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

  const byCategory = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of rows) {
      if (!row.categoryId) continue;
      map.set(row.categoryId, (map.get(row.categoryId) ?? 0) + row.amountMinor);
    }
    return map;
  }, [rows]);

  const byAccount = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of rows) {
      if (!row.accountId) continue;
      map.set(row.accountId, (map.get(row.accountId) ?? 0) + row.amountMinor);
    }
    return map;
  }, [rows]);

  const budgetCurrency = overallBudget?.currency ?? preferredCurrency;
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
              budgetMinor={overallBudget?.amountMinor ?? null}
              spentMinor={budgetSpentMinor}
              currency={budgetCurrency}
              otherCurrencies={overallBudget != null && hasOtherCurrencies}
              onPress={() =>
                router.push({
                  pathname: '/budget',
                  params: { month: monthKey },
                })
              }
            />

            {categoryBudgets.length > 0 ? (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Category budgets</Text>
                {categoryBudgets.map((b) => (
                  <View key={b.id} style={styles.budgetRow}>
                    <Text style={styles.budgetRowLabel}>{b.categoryId ?? 'Category'}</Text>
                    <Text style={styles.budgetRowAmount}>
                      {formatMoneyMinor(byCategory.get(b.categoryId ?? '') ?? 0, b.currency)}
                      {' / '}
                      {formatMoneyMinor(b.amountMinor, b.currency)}
                    </Text>
                  </View>
                ))}
              </View>
            ) : null}

            {accountBudgets.length > 0 || activeAccounts.length > 0 ? (
              <View style={styles.card}>
                <View style={styles.cardHeaderRow}>
                  <Text style={styles.cardTitle}>Account budgets</Text>
                  {nextUnbudgetedAccountId ? (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() =>
                        router.push({
                          pathname: '/budget',
                          params: {
                            month: monthKey,
                            accountId: nextUnbudgetedAccountId,
                          },
                        })
                      }
                      hitSlop={8}>
                      <Text style={styles.cardAction}>+ Add</Text>
                    </Pressable>
                  ) : null}
                </View>
                {accountBudgets.length === 0 ? (
                  <Text style={styles.mutedBody}>
                    Set separate monthly limits for individual bank accounts.
                  </Text>
                ) : (
                  accountBudgets.map((b) => {
                    const account = b.accountId
                      ? accountsById.get(b.accountId)
                      : undefined;
                    const spentMinor = byAccount.get(b.accountId ?? '') ?? 0;
                    const progress = computeBudgetProgress(
                      spentMinor,
                      b.amountMinor,
                    );
                    const barColor =
                      progress.status === 'over'
                        ? colors.danger
                        : progress.status === 'warning'
                          ? colors.warning
                          : colors.primary;
                    return (
                      <Pressable
                        key={b.id}
                        accessibilityRole="button"
                        onPress={() =>
                          router.push({
                            pathname: '/budget',
                            params: {
                              month: monthKey,
                              accountId: b.accountId ?? undefined,
                            },
                          })
                        }
                        style={({ pressed }) => [
                          styles.accountBudgetItem,
                          pressed && styles.goalRowPressed,
                        ]}>
                        <View style={styles.budgetRow}>
                          <View style={styles.accountLabelRow}>
                            {account ? (
                              <Text style={styles.accountBudgetEmoji}>
                                {account.icon}
                              </Text>
                            ) : null}
                            <Text style={styles.budgetRowLabel} numberOfLines={1}>
                              {account?.name ?? b.accountId ?? 'Account'}
                            </Text>
                          </View>
                          <Text style={styles.budgetRowAmount}>
                            {formatMoneyMinor(spentMinor, b.currency)}
                            {' / '}
                            {formatMoneyMinor(b.amountMinor, b.currency)}
                          </Text>
                        </View>
                        <View style={styles.accountProgressTrack}>
                          <View
                            style={[
                              styles.accountProgressFill,
                              {
                                width: `${Math.round(progress.barRatio * 100)}%`,
                                backgroundColor: barColor,
                              },
                            ]}
                          />
                        </View>
                      </Pressable>
                    );
                  })
                )}
              </View>
            ) : null}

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

            {overallBudget ? (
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

            <Text style={styles.sectionTitle}>Savings goals</Text>
            {goalData && goalData.length > 0 ? (
              <View style={styles.card}>
                {goalData.map((goal) => (
                  <Pressable
                    key={goal.id}
                    accessibilityRole="button"
                    onPress={() =>
                      router.push({
                        pathname: '/goal-form',
                        params: { id: goal.id },
                      })
                    }
                    style={({ pressed }) => [
                      styles.goalRow,
                      pressed && styles.goalRowPressed,
                    ]}>
                    <Text style={styles.goalEmoji}>{goal.emoji}</Text>
                    <View style={styles.goalBody}>
                      <Text style={styles.goalName}>{goal.name}</Text>
                      <Text style={styles.goalMeta}>
                        {formatMoneyMinor(goal.savedMinor, goal.currency)} saved
                        {' of '}
                        {formatMoneyMinor(goal.targetMinor, goal.currency)}
                      </Text>
                    </View>
                    <Text style={styles.goalPercent}>
                      {goal.targetMinor > 0
                        ? Math.round((goal.savedMinor / goal.targetMinor) * 100)
                        : 0}
                      %
                    </Text>
                  </Pressable>
                ))}
              </View>
            ) : (
              <Pressable
                accessibilityRole="button"
                onPress={() => router.push('/goal-form')}
                style={({ pressed }) => [
                  styles.addGoalButton,
                  pressed && styles.addGoalPressed,
                ]}>
                <Ionicons name="add-circle-outline" size={20} color={colors.primary} />
                <Text style={styles.addGoalLabel}>Create a savings goal</Text>
              </Pressable>
            )}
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
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.xs,
  },
  cardAction: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.primary,
  },
  accountBudgetItem: {
    paddingVertical: spacing.sm,
    gap: 6,
  },
  accountLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flex: 1,
  },
  accountBudgetEmoji: {
    fontSize: 16,
  },
  accountProgressTrack: {
    height: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceMuted,
    overflow: 'hidden',
  },
  accountProgressFill: {
    height: '100%',
    borderRadius: radius.pill,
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
  budgetRow: {
    marginTop: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  budgetRowLabel: {
    fontSize: typography.body,
    color: colors.textMuted,
  },
  budgetRowAmount: {
    fontSize: typography.body,
    fontWeight: '700',
    color: colors.text,
    fontVariant: ['tabular-nums'],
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
  sectionTitle: {
    marginTop: spacing.xl,
    marginBottom: spacing.sm,
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  goalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
  },
  goalRowPressed: { opacity: 0.7 },
  goalEmoji: { fontSize: 22 },
  goalBody: { flex: 1, gap: 1 },
  goalName: {
    fontSize: typography.body,
    fontWeight: '700',
    color: colors.text,
  },
  goalMeta: {
    fontSize: typography.caption,
    color: colors.textMuted,
  },
  goalPercent: {
    fontSize: typography.body,
    fontWeight: '700',
    color: colors.primary,
  },
  addGoalButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: colors.primaryMuted,
    backgroundColor: colors.primarySoft,
  },
  addGoalPressed: { opacity: 0.7 },
  addGoalLabel: {
    fontSize: typography.body,
    fontWeight: '600',
    color: colors.primary,
  },
  footnote: {
    marginTop: spacing.xl,
    fontSize: typography.caption,
    lineHeight: 19,
    color: colors.textMuted,
  },
});
