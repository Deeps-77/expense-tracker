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

import { netWorthTrend } from '@/features/accounts/balances';
import {
  accountBalancesQuery,
  accountsForTrendQuery,
  accountTypeOption,
} from '@/features/accounts/repository';
import { budgetLimitQuery } from '@/features/budgets/repository';
import { computeBudgetProgress } from '@/features/budgets/progress';
import { MonthlyInsightsSection } from '@/features/insights/MonthlyInsightsSection';
import {
  monthCashflowQuery,
  transactionsForTrendQuery,
} from '@/features/transactions/repository';
import {
  currentMonthKey,
  formatMonthLabel,
  nextMonthStart,
  shiftMonthKey,
} from '@/lib/dates';
import { formatMoneyMinor } from '@/lib/money';
import { colors, radius, spacing, typography } from '@/ui/theme';

interface MonthCurrencyTotal {
  currency: string;
  incomeMinor: number;
  expenseMinor: number;
  balanceMinor: number;
}

export default function HomeScreen() {
  const thisMonth = currentMonthKey();
  const [monthKey, setMonthKey] = useState(thisMonth);
  const isCurrentMonth = monthKey === thisMonth;

  const { data: accountData, error: accountError } = useLiveQuery(
    accountBalancesQuery({ includeArchived: false }),
  );
  const activeAccounts = useMemo(() => accountData ?? [], [accountData]);

  const { data: cashflowData } = useLiveQuery(monthCashflowQuery(monthKey), [
    monthKey,
  ]);
  const { data: trendAccountData } = useLiveQuery(accountsForTrendQuery(), []);
  const { data: trendTxData } = useLiveQuery(
    transactionsForTrendQuery(nextMonthStart(monthKey)),
    [monthKey],
  );
  const cashflow = useMemo<MonthCurrencyTotal[]>(() => {
    const byCurrency = new Map<
      string,
      { currency: string; incomeMinor: number; expenseMinor: number }
    >();
    for (const row of cashflowData ?? []) {
      const entry = byCurrency.get(row.currency) ?? {
        currency: row.currency,
        incomeMinor: 0,
        expenseMinor: 0,
      };
      if (row.type === 'income') {
        entry.incomeMinor += row.totalMinor;
      } else {
        entry.expenseMinor += row.totalMinor;
      }
      byCurrency.set(row.currency, entry);
    }

    const balancePoints = netWorthTrend(
      trendAccountData ?? [],
      trendTxData ?? [],
      [monthKey],
    );
    const balanceByCurrency = new Map<string, number>();
    for (const point of balancePoints) {
      balanceByCurrency.set(point.currency, point.netMinor);
      if (!byCurrency.has(point.currency) && point.netMinor !== 0) {
        byCurrency.set(point.currency, {
          currency: point.currency,
          incomeMinor: 0,
          expenseMinor: 0,
        });
      }
    }

    return Array.from(byCurrency.values())
      .sort((a, b) => a.currency.localeCompare(b.currency))
      .map((entry) => ({
        ...entry,
        balanceMinor:
          balanceByCurrency.get(entry.currency) ??
          entry.incomeMinor - entry.expenseMinor,
      }));
  }, [cashflowData, trendAccountData, trendTxData, monthKey]);

  const { data: budgetData } = useLiveQuery(budgetLimitQuery(monthKey), [monthKey]);
  const overallBudgetRow = budgetData?.find(
    (row) => row.accountId == null && row.categoryId == null,
  ) ?? null;
  const budgetProgress = overallBudgetRow
    ? computeBudgetProgress(
        cashflow.find((c) => c.currency === overallBudgetRow.currency)?.expenseMinor ?? 0,
        overallBudgetRow.amountMinor,
      )
    : null;
  const budgetAlert =
    budgetProgress && budgetProgress.status !== 'safe' && overallBudgetRow
      ? {
          status: budgetProgress.status,
          currency: overallBudgetRow.currency,
          remainingMinor: budgetProgress.remainingMinor,
          percent: Math.round(budgetProgress.ratio * 100),
        }
      : null;

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <View style={styles.headerText}>
            <Text style={styles.title}>Home</Text>
            <Text style={styles.subtitle}>{formatMonthLabel(monthKey)}</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Budgets"
            onPress={() => router.push('/budgets')}
            style={({ pressed }) => [
              styles.iconButton,
              pressed && styles.iconButtonPressed,
            ]}>
            <Ionicons
              name="flag-outline"
              size={20}
              color={colors.text}
            />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Settings"
            onPress={() => router.push('/settings')}
            style={({ pressed }) => [
              styles.iconButton,
              pressed && styles.iconButtonPressed,
            ]}>
            <Ionicons
              name="settings-outline"
              size={20}
              color={colors.text}
            />
          </Pressable>
        </View>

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

        {accountError ? (
          <Text style={styles.errorText}>{accountError.message}</Text>
        ) : null}

        {accountData === undefined ? (
          <View style={styles.loading}>
            <ActivityIndicator color={colors.primary} />
          </View>
        ) : (
          <>
            <View style={styles.card}>
              <View style={styles.cardHeader}>
                <Text style={styles.cardTitle}>
                  {isCurrentMonth ? 'This month' : formatMonthLabel(monthKey)}
                </Text>
                <Text style={styles.cardMeta}>{formatMonthLabel(monthKey)}</Text>
              </View>
              {cashflow.length === 0 ? (
                <Text style={styles.mutedBody}>
                  {isCurrentMonth
                    ? 'No income or expenses logged this month yet.'
                    : `No income or expenses in ${formatMonthLabel(monthKey)}.`}
                </Text>
              ) : (
                cashflow.map((entry) => (
                  <View key={entry.currency} style={styles.cashflowBlock}>
                    <Text style={styles.cashflowCurrency}>
                      {entry.currency}
                    </Text>
                    <View style={styles.cashflowRow}>
                      <View style={styles.cashflowItem}>
                        <Text style={styles.cashflowLabel}>Income</Text>
                        <Text style={styles.incomeValue}>
                          +{formatMoneyMinor(entry.incomeMinor, entry.currency)}
                        </Text>
                      </View>
                      <View style={styles.cashflowItem}>
                        <Text style={styles.cashflowLabel}>Expenses</Text>
                        <Text style={styles.expenseValue}>
                          -{formatMoneyMinor(entry.expenseMinor, entry.currency)}
                        </Text>
                      </View>
                      <View style={styles.cashflowItem}>
                        <Text style={styles.cashflowLabel}>Balance</Text>
                        <Text
                          style={[
                            styles.savedValue,
                            entry.balanceMinor < 0 && styles.expenseValue,
                          ]}>
                          {formatMoneyMinor(entry.balanceMinor, entry.currency)}
                        </Text>
                      </View>
                    </View>
                  </View>
                ))
              )}
            </View>

            {budgetAlert ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  budgetAlert.status === 'over'
                    ? `Over budget by ${formatMoneyMinor(-budgetAlert.remainingMinor, budgetAlert.currency)}. Tap to view budgets.`
                    : `Budget ${budgetAlert.percent}% used. Tap to view budgets.`
                }
                onPress={() => router.push('/budgets')}
                style={({ pressed }) => [
                  styles.budgetAlertCard,
                  budgetAlert.status === 'over'
                    ? styles.budgetAlertOver
                    : styles.budgetAlertWarning,
                  pressed && styles.accountCardPressed,
                ]}>
                <Ionicons
                  name={budgetAlert.status === 'over' ? 'warning' : 'alert-circle-outline'}
                  size={20}
                  color={budgetAlert.status === 'over' ? colors.danger : colors.warning}
                />
                <View style={styles.budgetAlertBody}>
                  <Text style={styles.budgetAlertTitle}>
                    {budgetAlert.status === 'over'
                      ? isCurrentMonth
                        ? 'Over budget this month'
                        : `Over budget in ${formatMonthLabel(monthKey)}`
                      : `Budget ${budgetAlert.percent}% used`}
                  </Text>
                  <Text style={styles.budgetAlertDetail}>
                    {budgetAlert.status === 'over'
                      ? `${formatMoneyMinor(-budgetAlert.remainingMinor, budgetAlert.currency)} over the limit`
                      : `${formatMoneyMinor(budgetAlert.remainingMinor, budgetAlert.currency)} left before the limit`}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
              </Pressable>
            ) : null}

            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>Accounts</Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => router.push('/accounts')}
                hitSlop={8}>
                <Text style={styles.sectionLink}>Manage</Text>
              </Pressable>
            </View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.accountRow}>
              {activeAccounts.map((account) => {
                const type = accountTypeOption(account.type);
                return (
                  <Pressable
                    key={account.id}
                    accessibilityRole="button"
                    onPress={() =>
                      router.push({
                        pathname: '/account-form',
                        params: { id: account.id },
                      })
                    }
                    style={({ pressed }) => [
                      styles.accountCard,
                      pressed && styles.accountCardPressed,
                    ]}>
                    <View
                      style={[
                        styles.accountIcon,
                        { backgroundColor: `${account.color}1A` },
                      ]}>
                      <Text style={styles.accountEmoji}>{account.icon}</Text>
                    </View>
                    <Text style={styles.accountName} numberOfLines={1}>
                      {account.name}
                    </Text>
                    <Text style={styles.accountType} numberOfLines={1}>
                      {account.institution?.trim() || type.label}
                    </Text>
                    <Text
                      style={[
                        styles.accountBalance,
                        account.balanceMinor < 0 && styles.negativeBalance,
                      ]}>
                      {formatMoneyMinor(
                        account.isLiability
                          ? Math.abs(account.balanceMinor)
                          : account.balanceMinor,
                        account.currency,
                      )}
                    </Text>
                    {account.isLiability ? (
                      <Text style={styles.accountOwed}>owed</Text>
                    ) : null}
                  </Pressable>
                );
              })}
              <Pressable
                accessibilityRole="button"
                onPress={() => router.push('/account-form')}
                style={({ pressed }) => [
                  styles.addAccountCard,
                  pressed && styles.accountCardPressed,
                ]}>
                <Ionicons
                  name="add-circle-outline"
                  size={24}
                  color={colors.primary}
                />
                <Text style={styles.addAccountLabel}>Add account</Text>
              </Pressable>
            </ScrollView>

            <MonthlyInsightsSection monthKey={monthKey} />
          </>
        )}
      </ScrollView>

      <Pressable
        accessibilityLabel="Add entry"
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
    marginTop: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  headerText: {
    flex: 1,
  },
  title: {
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
    marginTop: spacing.md,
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
  iconButton: {
    width: 42,
    height: 42,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconButtonPressed: {
    backgroundColor: colors.surfaceMuted,
  },
  errorText: {
    marginTop: spacing.md,
    color: colors.danger,
    fontSize: typography.caption,
  },
  loading: {
    paddingVertical: spacing.xxl,
    alignItems: 'center',
  },
  netWorthCard: {
    marginTop: spacing.lg,
    backgroundColor: colors.text,
    borderRadius: radius.lg,
    padding: spacing.lg,
  },
  netWorthTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  netWorthLabel: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.primaryMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  netWorthLink: {
    fontSize: typography.caption,
    fontWeight: '600',
    color: colors.primaryMuted,
  },
  netWorthAmount: {
    marginTop: spacing.xs,
    fontSize: 36,
    fontWeight: '800',
    color: colors.white,
    letterSpacing: -1,
    fontVariant: ['tabular-nums'],
  },
  netWorthSplit: {
    marginTop: spacing.lg,
    flexDirection: 'row',
    gap: spacing.lg,
  },
  splitItem: {
    flex: 1,
    gap: 2,
  },
  splitLabel: {
    fontSize: 10,
    fontWeight: '600',
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  splitAssets: {
    fontSize: typography.body,
    fontWeight: '700',
    color: '#6EE7B7',
    fontVariant: ['tabular-nums'],
  },
  splitLiabilities: {
    fontSize: typography.body,
    fontWeight: '700',
    color: '#FCA5A5',
    fontVariant: ['tabular-nums'],
  },
  splitCount: {
    fontSize: typography.body,
    fontWeight: '700',
    color: colors.white,
  },
  card: {
    marginTop: spacing.lg,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: spacing.lg,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  cardTitle: {
    fontSize: typography.heading,
    fontWeight: '700',
    color: colors.text,
  },
  cardMeta: {
    fontSize: typography.caption,
    fontWeight: '600',
    color: colors.textMuted,
    backgroundColor: colors.surfaceMuted,
    paddingVertical: 3,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.pill,
    overflow: 'hidden',
  },
  mutedBody: {
    marginTop: spacing.md,
    fontSize: typography.body,
    color: colors.textMuted,
    lineHeight: 22,
  },
  cashflowBlock: {
    marginTop: spacing.md,
    gap: spacing.sm,
  },
  cashflowCurrency: {
    fontSize: 10,
    fontWeight: '800',
    color: colors.textMuted,
    letterSpacing: 0.6,
  },
  cashflowRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  cashflowItem: {
    flex: 1,
    gap: 2,
  },
  cashflowLabel: {
    fontSize: 10,
    fontWeight: '600',
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  incomeValue: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.success,
    fontVariant: ['tabular-nums'],
  },
  expenseValue: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.danger,
    fontVariant: ['tabular-nums'],
  },
  savedValue: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  sectionHeader: {
    marginTop: spacing.xl,
    marginBottom: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  budgetAlertCard: {
    marginTop: spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: spacing.md,
  },
  budgetAlertOver: {
    borderColor: colors.danger,
  },
  budgetAlertWarning: {
    borderColor: colors.warning,
  },
  budgetAlertBody: {
    flex: 1,
    gap: 2,
  },
  budgetAlertTitle: {
    fontSize: typography.body,
    fontWeight: '700',
    color: colors.text,
  },
  budgetAlertDetail: {
    fontSize: typography.caption,
    color: colors.textMuted,
  },
  sectionTitle: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  sectionLink: {
    fontSize: typography.caption,
    fontWeight: '600',
    color: colors.primary,
  },
  accountRow: {
    gap: spacing.sm,
    paddingRight: spacing.lg,
  },
  accountCard: {
    width: 150,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: spacing.md,
  },
  accountCardPressed: {
    opacity: 0.7,
  },
  accountIcon: {
    width: 36,
    height: 36,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.sm,
  },
  accountEmoji: {
    fontSize: 18,
  },
  accountName: {
    fontSize: typography.body,
    fontWeight: '700',
    color: colors.text,
  },
  accountType: {
    marginTop: 1,
    fontSize: 11,
    color: colors.textMuted,
  },
  accountBalance: {
    marginTop: spacing.sm,
    fontSize: typography.body,
    fontWeight: '700',
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  negativeBalance: {
    color: colors.danger,
  },
  accountOwed: {
    fontSize: 10,
    color: colors.danger,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  addAccountCard: {
    width: 120,
    borderRadius: radius.lg,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: colors.primaryMuted,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    padding: spacing.md,
  },
  addAccountLabel: {
    fontSize: typography.caption,
    fontWeight: '600',
    color: colors.primary,
    textAlign: 'center',
  },
  listCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  recentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
  },
  recentRowDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  recentRowPressed: {
    backgroundColor: colors.surfaceMuted,
  },
  recentIcon: {
    width: 38,
    height: 38,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recentEmoji: {
    fontSize: 18,
  },
  recentBody: {
    flex: 1,
    gap: 2,
  },
  recentTitle: {
    fontSize: typography.body,
    fontWeight: '600',
    color: colors.text,
  },
  recentSubtitle: {
    fontSize: typography.caption,
    color: colors.textMuted,
  },
  recentAmount: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  transferAmount: {
    color: colors.textMuted,
  },
  emptyCard: {
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: spacing.xl,
  },
  emptyEmoji: {
    fontSize: 40,
    marginBottom: spacing.sm,
  },
  emptyTitle: {
    fontSize: typography.heading,
    fontWeight: '700',
    color: colors.text,
    textAlign: 'center',
  },
  emptyBody: {
    marginTop: spacing.xs,
    fontSize: typography.body,
    color: colors.textMuted,
    textAlign: 'center',
    lineHeight: 22,
  },
  footnote: {
    marginTop: spacing.xl,
    fontSize: typography.caption,
    lineHeight: 19,
    color: colors.textMuted,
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
