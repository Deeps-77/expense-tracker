import Ionicons from '@expo/vector-icons/Ionicons';
import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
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

import { CategoryDonut } from '@/features/insights/CategoryDonut';
import { DailyTrendChart } from '@/features/insights/DailyTrendChart';
import { MonthChangeCard } from '@/features/insights/MonthChangeCard';
import {
  compareMonths,
  currencyTotals,
  dailyTotals,
  groupByCategory,
  sumMinor,
} from '@/features/insights/aggregate';
import { useCurrency } from '@/features/settings/useCurrency';
import { transactionsQuery } from '@/features/transactions/repository';
import {
  currentMonthKey,
  formatMonthLabel,
  shiftMonthKey,
} from '@/lib/dates';
import { formatMoneyMinor } from '@/lib/money';
import { colors, radius, spacing, typography } from '@/ui/theme';

export default function InsightsScreen() {
  const preferredCurrency = useCurrency();
  const [monthKey, setMonthKey] = useState(() => currentMonthKey());
  const [pickedCurrency, setPickedCurrency] = useState<string | null>(null);

  const { data, error } = useLiveQuery(
    transactionsQuery({ monthKey }),
    [monthKey],
  );

  const rows = useMemo(() => data ?? [], [data]);

  const previousMonthKey = useMemo(
    () => shiftMonthKey(monthKey, -1),
    [monthKey],
  );
  const { data: previousData } = useLiveQuery(
    transactionsQuery({ monthKey: previousMonthKey }),
    [previousMonthKey],
  );

  const totalsByCurrency = useMemo(() => currencyTotals(rows), [rows]);
  const availableCurrencies = useMemo(
    () => totalsByCurrency.map((total) => total.currency),
    [totalsByCurrency],
  );

  // Prefer the manually picked currency, then the app-wide preference, then
  // whatever this month actually contains.
  const activeCurrency = useMemo(() => {
    if (pickedCurrency && availableCurrencies.includes(pickedCurrency)) {
      return pickedCurrency;
    }
    if (availableCurrencies.includes(preferredCurrency)) {
      return preferredCurrency;
    }
    return availableCurrencies[0] ?? preferredCurrency;
  }, [availableCurrencies, pickedCurrency, preferredCurrency]);

  const currencyRows = useMemo(
    () => rows.filter((row) => row.currency === activeCurrency),
    [rows, activeCurrency],
  );

  const totalMinor = useMemo(() => sumMinor(currencyRows), [currencyRows]);
  const categories = useMemo(
    () => groupByCategory(currencyRows),
    [currencyRows],
  );
  const dailyPoints = useMemo(
    () => dailyTotals(currencyRows, monthKey),
    [currencyRows, monthKey],
  );
  const comparison = useMemo(
    () => compareMonths(rows, previousData ?? [], activeCurrency),
    [rows, previousData, activeCurrency],
  );

  const thisMonth = currentMonthKey();
  const isCurrentMonth = monthKey === thisMonth;

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}>
        <Text style={styles.title}>Insights</Text>
        <Text style={styles.subtitle}>Where your money went</Text>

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

        {error ? <Text style={styles.errorText}>{error.message}</Text> : null}

        {data === undefined ? (
          <View style={styles.loadingCard}>
            <ActivityIndicator color={colors.primary} />
          </View>
        ) : rows.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyEmoji}>📊</Text>
            <Text style={styles.emptyTitle}>
              No expenses in {formatMonthLabel(monthKey)}
            </Text>
            <Text style={styles.emptyBody}>
              Add an expense, or use the arrows above to browse another month.
            </Text>
          </View>
        ) : (
          <>
            {totalsByCurrency.length > 1 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.currencyRow}>
                {totalsByCurrency.map((total) => {
                  const selected = total.currency === activeCurrency;

                  return (
                    <Pressable
                      key={total.currency}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      onPress={() => setPickedCurrency(total.currency)}
                      style={[
                        styles.currencyChip,
                        selected && styles.currencyChipSelected,
                      ]}>
                      <Text
                        style={[
                          styles.currencyCode,
                          selected && styles.currencyCodeSelected,
                        ]}>
                        {total.currency}
                      </Text>
                      <Text
                        style={[
                          styles.currencyAmount,
                          selected && styles.currencyAmountSelected,
                        ]}>
                        {formatMoneyMinor(total.amountMinor, total.currency)}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            ) : null}

            {previousData !== undefined ? (
              <MonthChangeCard
                comparison={comparison}
                currency={activeCurrency}
                previousMonthKey={previousMonthKey}
              />
            ) : null}

            <View style={styles.card}>
              <View style={styles.cardHeader}>
                <View>
                  <Text style={styles.cardTitle}>By category</Text>
                  <Text style={styles.cardSubtitle}>
                    {currencyRows.length}{' '}
                    {currencyRows.length === 1 ? 'expense' : 'expenses'}
                  </Text>
                </View>
                <Text style={styles.cardMeta}>{activeCurrency}</Text>
              </View>

              <View style={styles.donutWrap}>
                <CategoryDonut
                  slices={categories}
                  totalMinor={totalMinor}
                  currency={activeCurrency}
                />
              </View>

              <View style={styles.legend}>
                {categories.map((category) => (
                  <View key={category.categoryId} style={styles.legendRow}>
                    <View
                      style={[
                        styles.legendDot,
                        { backgroundColor: category.color },
                      ]}
                    />
                    <Text style={styles.legendEmoji}>{category.emoji}</Text>
                    <View style={styles.legendBody}>
                      <Text style={styles.legendName} numberOfLines={1}>
                        {category.name}
                      </Text>
                      <Text style={styles.legendShare}>
                        {Math.round(category.share * 100)}% of spending
                      </Text>
                    </View>
                    <Text style={styles.legendAmount}>
                      {formatMoneyMinor(category.amountMinor, activeCurrency)}
                    </Text>
                  </View>
                ))}
              </View>
            </View>

            <View style={styles.card}>
              <View style={styles.cardHeader}>
                <View>
                  <Text style={styles.cardTitle}>Daily spending</Text>
                  <Text style={styles.cardSubtitle}>
                    {formatMonthLabel(monthKey)}
                  </Text>
                </View>
                <Text style={styles.cardMeta}>{activeCurrency}</Text>
              </View>

              <DailyTrendChart
                key={`${monthKey}-${activeCurrency}`}
                points={dailyPoints}
                currency={activeCurrency}
              />
            </View>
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
    marginBottom: spacing.lg,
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
    marginBottom: spacing.sm,
    color: colors.danger,
    fontSize: typography.caption,
  },
  loadingCard: {
    marginTop: spacing.sm,
    paddingVertical: spacing.xxl,
    alignItems: 'center',
  },
  emptyCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    alignItems: 'center',
    padding: spacing.xl,
  },
  emptyEmoji: {
    fontSize: 44,
    marginBottom: spacing.md,
  },
  emptyTitle: {
    fontSize: typography.heading,
    fontWeight: '700',
    color: colors.text,
    textAlign: 'center',
    marginBottom: spacing.xs,
  },
  emptyBody: {
    fontSize: typography.body,
    color: colors.textMuted,
    textAlign: 'center',
    lineHeight: 22,
  },
  currencyRow: {
    gap: spacing.sm,
    paddingBottom: spacing.md,
  },
  currencyChip: {
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    gap: 2,
  },
  currencyChipSelected: {
    borderColor: colors.primary,
    backgroundColor: colors.primarySoft,
  },
  currencyCode: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.textMuted,
    letterSpacing: 0.4,
  },
  currencyCodeSelected: {
    color: colors.primary,
  },
  currencyAmount: {
    fontSize: typography.body,
    fontWeight: '700',
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  currencyAmountSelected: {
    color: colors.primary,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: spacing.lg,
    marginBottom: spacing.lg,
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
  cardSubtitle: {
    marginTop: 2,
    fontSize: typography.caption,
    color: colors.textMuted,
  },
  cardMeta: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.textMuted,
    backgroundColor: colors.surfaceMuted,
    paddingVertical: 3,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.pill,
    overflow: 'hidden',
  },
  donutWrap: {
    alignItems: 'center',
    marginVertical: spacing.lg,
  },
  legend: {
    gap: spacing.sm,
  },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  legendDot: {
    width: 9,
    height: 9,
    borderRadius: radius.pill,
  },
  legendEmoji: {
    fontSize: 15,
  },
  legendBody: {
    flex: 1,
  },
  legendName: {
    fontSize: typography.caption,
    fontWeight: '600',
    color: colors.text,
  },
  legendShare: {
    fontSize: 11,
    color: colors.textMuted,
  },
  legendAmount: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
});
