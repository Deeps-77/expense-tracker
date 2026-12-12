import Ionicons from '@expo/vector-icons/Ionicons';
import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  SectionList,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { categoriesQuery } from '@/features/categories/repository';
import { BudgetSummaryCard } from '@/features/budgets/BudgetSummaryCard';
import { budgetQuery } from '@/features/budgets/repository';
import { useCurrency } from '@/features/settings/useCurrency';
import {
  hasActiveFilters,
  SORT_OPTIONS,
  type TransactionSort,
} from '@/features/transactions/filters';
import {
  softDeleteTransaction,
  transactionsQuery,
  type TransactionListItem,
} from '@/features/transactions/repository';
import {
  currentMonthKey,
  formatDayLabel,
  formatMonthLabel,
  shiftMonthKey,
} from '@/lib/dates';
import { formatMoneyMinor } from '@/lib/money';
import { colors, radius, spacing, typography } from '@/ui/theme';

interface TransactionSection {
  title: string;
  data: TransactionListItem[];
}

export default function HomeScreen() {
  const currency = useCurrency();
  const [monthKey, setMonthKey] = useState(() => currentMonthKey());
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selectedCategoryIds, setSelectedCategoryIds] = useState<string[]>([]);
  const [allMonths, setAllMonths] = useState(false);
  const [sortBy, setSortBy] = useState<TransactionSort>('date_desc');
  const [filtersOpen, setFiltersOpen] = useState(false);

  useEffect(() => {
    const trimmed = searchInput.trim();
    if (!trimmed) {
      return;
    }

    const timer = setTimeout(() => {
      setDebouncedSearch(trimmed);
    }, 200);

    return () => clearTimeout(timer);
  }, [searchInput]);

  const { data: categoryData } = useLiveQuery(categoriesQuery());
  const categoryRows = useMemo(() => categoryData ?? [], [categoryData]);

  const { data: budgetData } = useLiveQuery(budgetQuery(monthKey), [monthKey]);
  const budgetRow = budgetData?.[0];
  // The live query keeps the previous result until the next one resolves, so
  // ignore a row that belongs to the month we just navigated away from.
  const budget = budgetRow?.month === monthKey ? budgetRow : null;

  const categoryKey = selectedCategoryIds.join(',');
  const activeMonthKey = allMonths ? null : monthKey;

  const { data, error } = useLiveQuery(
    transactionsQuery({
      monthKey: activeMonthKey,
      search: debouncedSearch,
      categoryIds: selectedCategoryIds,
      sortBy,
    }),
    [activeMonthKey, debouncedSearch, categoryKey, sortBy],
  );

  const rows = useMemo(() => data ?? [], [data]);
  const thisMonth = currentMonthKey();
  const isCurrentMonth = monthKey === thisMonth;
  const isAmountSort = sortBy === 'amount_desc' || sortBy === 'amount_asc';

  const isFiltered = hasActiveFilters({
    search: debouncedSearch,
    categoryIds: selectedCategoryIds,
    allMonths,
    sortBy,
  });

  const extraFilterCount =
    (allMonths ? 1 : 0) + (sortBy !== 'date_desc' ? 1 : 0);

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

  // Budget progress only makes sense on an unfiltered, single-month view.
  const budgetVisible =
    !allMonths && !debouncedSearch && selectedCategoryIds.length === 0;
  const budgetSpentMinor = budget
    ? (totals.find(([code]) => code === budget.currency)?.[1] ?? 0)
    : 0;
  const hasOtherCurrencies =
    budget != null && totals.some(([code]) => code !== budget.currency);

  const sections = useMemo<TransactionSection[]>(() => {
    if (rows.length === 0) {
      return [];
    }

    if (isAmountSort) {
      return [{ title: '', data: rows }];
    }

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
  }, [rows, isAmountSort]);

  const toggleCategory = (id: string) => {
    setSelectedCategoryIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const clearFilters = () => {
    setSearchInput('');
    setDebouncedSearch('');
    setSelectedCategoryIds([]);
    setAllMonths(false);
    setSortBy('date_desc');
  };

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

  const summaryLabel = isFiltered
    ? 'Matching total'
    : isCurrentMonth
      ? 'Spent this month'
      : `Spent in ${formatMonthLabel(monthKey)}`;

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <View style={styles.controls}>
        <View style={styles.monthBar}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Previous month"
            disabled={allMonths}
            onPress={() => setMonthKey((prev) => shiftMonthKey(prev, -1))}
            style={({ pressed }) => [
              styles.monthArrow,
              allMonths && styles.monthArrowDisabled,
              pressed && styles.monthArrowPressed,
            ]}>
            <Ionicons
              name="chevron-back"
              size={20}
              color={allMonths ? colors.border : colors.text}
            />
          </Pressable>

          <Text style={styles.monthTitle}>
            {allMonths ? 'All months' : formatMonthLabel(monthKey)}
          </Text>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Next month"
            disabled={allMonths}
            onPress={() => setMonthKey((prev) => shiftMonthKey(prev, 1))}
            style={({ pressed }) => [
              styles.monthArrow,
              allMonths && styles.monthArrowDisabled,
              pressed && styles.monthArrowPressed,
            ]}>
            <Ionicons
              name="chevron-forward"
              size={20}
              color={allMonths ? colors.border : colors.text}
            />
          </Pressable>

          {!allMonths && !isCurrentMonth ? (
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

        <View style={styles.searchRow}>
          <View style={styles.searchBox}>
            <Ionicons
              name="search-outline"
              size={18}
              color={colors.textMuted}
            />
            <TextInput
              value={searchInput}
              onChangeText={(value) => {
                setSearchInput(value);
                if (!value.trim()) {
                  setDebouncedSearch('');
                }
              }}
              placeholder="Search notes or categories"
              placeholderTextColor={colors.textMuted}
              returnKeyType="search"
              autoCorrect={false}
              style={styles.searchInput}
              accessibilityLabel="Search expenses"
            />
            {searchInput.length > 0 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Clear search"
                onPress={() => {
                  setSearchInput('');
                  setDebouncedSearch('');
                }}
                hitSlop={8}>
                <Ionicons
                  name="close-circle"
                  size={18}
                  color={colors.textMuted}
                />
              </Pressable>
            ) : null}
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Import statement"
            onPress={() => router.push('/import-statement')}
            style={({ pressed }) => [
              styles.filterButton,
              pressed && styles.filterButtonPressed,
            ]}>
            <Ionicons
              name="cloud-upload-outline"
              size={20}
              color={colors.text}
            />
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Toggle sort and scope filters"
            accessibilityState={{ expanded: filtersOpen }}
            onPress={() => setFiltersOpen((open) => !open)}
            style={({ pressed }) => [
              styles.filterButton,
              (filtersOpen || extraFilterCount > 0) && styles.filterButtonActive,
              pressed && styles.filterButtonPressed,
            ]}>
            <Ionicons
              name="options-outline"
              size={20}
              color={
                filtersOpen || extraFilterCount > 0
                  ? colors.primary
                  : colors.text
              }
            />
            {extraFilterCount > 0 ? (
              <View style={styles.filterBadge}>
                <Text style={styles.filterBadgeText}>{extraFilterCount}</Text>
              </View>
            ) : null}
          </Pressable>
        </View>

        {filtersOpen ? (
          <View style={styles.filterPanel}>
            <View style={styles.filterPanelRow}>
              <Text style={styles.filterPanelLabel}>Scope</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: allMonths }}
                onPress={() => setAllMonths((prev) => !prev)}
                style={[
                  styles.optionChip,
                  allMonths && styles.optionChipSelected,
                ]}>
                <Text
                  style={[
                    styles.optionChipText,
                    allMonths && styles.optionChipTextSelected,
                  ]}>
                  All months
                </Text>
              </Pressable>
              {isFiltered ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={clearFilters}
                  style={styles.resetButton}>
                  <Text style={styles.resetButtonText}>Reset all</Text>
                </Pressable>
              ) : null}
            </View>

            <View style={styles.filterPanelRow}>
              <Text style={styles.filterPanelLabel}>Sort</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.optionRow}>
                {SORT_OPTIONS.map((option) => {
                  const selected = sortBy === option.value;
                  return (
                    <Pressable
                      key={option.value}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      onPress={() => setSortBy(option.value)}
                      style={[
                        styles.optionChip,
                        selected && styles.optionChipSelected,
                      ]}>
                      <Text
                        style={[
                          styles.optionChipText,
                          selected && styles.optionChipTextSelected,
                        ]}>
                        {option.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>
          </View>
        ) : null}

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: selectedCategoryIds.length === 0 }}
            onPress={() => setSelectedCategoryIds([])}
            style={[
              styles.chip,
              selectedCategoryIds.length === 0 && styles.chipAllSelected,
            ]}>
            <Text
              style={[
                styles.chipLabel,
                selectedCategoryIds.length === 0 && styles.chipAllLabelSelected,
              ]}>
              All
            </Text>
          </Pressable>

          {categoryRows.map((category) => {
            const selected = selectedCategoryIds.includes(category.id);
            return (
              <Pressable
                key={category.id}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => toggleCategory(category.id)}
                style={[
                  styles.chip,
                  {
                    borderColor: selected ? category.color : colors.border,
                    backgroundColor: selected
                      ? `${category.color}1A`
                      : colors.surface,
                  },
                ]}>
                <Text style={styles.chipEmoji}>{category.emoji}</Text>
                <Text
                  style={[
                    styles.chipLabel,
                    selected && { color: category.color },
                  ]}>
                  {category.name}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      <SectionList
        sections={sections}
        keyExtractor={(item) => item.id}
        stickySectionHeadersEnabled={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.content}
        ListHeaderComponent={
          <View style={styles.header}>
            <Text style={styles.totalLabel}>{summaryLabel}</Text>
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
                ? isFiltered
                  ? 'No matching expenses'
                  : 'No expenses yet'
                : `${rows.length} ${rows.length === 1 ? 'expense' : 'expenses'}`}
            </Text>
            {error ? (
              <Text style={styles.errorText}>{error.message}</Text>
            ) : null}
            {budgetVisible ? (
              <BudgetSummaryCard
                budgetMinor={budget?.amountMinor ?? null}
                spentMinor={budgetSpentMinor}
                currency={budget?.currency ?? currency}
                otherCurrencies={hasOtherCurrencies}
                onPress={() =>
                  router.push({
                    pathname: '/budget',
                    params: { month: monthKey },
                  })
                }
              />
            ) : null}
          </View>
        }
        renderSectionHeader={({ section }) =>
          section.title ? (
            <Text style={styles.dayLabel}>{formatDayLabel(section.title)}</Text>
          ) : null
        }
        renderItem={({ item }) => {
          const subtitle = isAmountSort
            ? [formatDayLabel(item.occurredOn), item.note]
                .filter(Boolean)
                .join(' · ')
            : item.note;

          return (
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
                {subtitle ? (
                  <Text style={styles.note} numberOfLines={1}>
                    {subtitle}
                  </Text>
                ) : null}
              </View>
              <Text style={styles.amount}>
                {formatMoneyMinor(item.amountMinor, item.currency)}
              </Text>
            </Pressable>
          );
        }}
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Text style={styles.emptyEmoji}>{isFiltered ? '🔍' : '🧾'}</Text>
            <Text style={styles.emptyTitle}>
              {isFiltered
                ? 'No matching expenses'
                : `Nothing logged in ${formatMonthLabel(monthKey)}`}
            </Text>
            <Text style={styles.emptyBody}>
              {isFiltered
                ? 'Try a different search term or clear your active filters.'
                : 'Tap + to add an expense, or use the arrows above to browse other months.'}
            </Text>
            {isFiltered ? (
              <Pressable
                accessibilityRole="button"
                onPress={clearFilters}
                style={({ pressed }) => [
                  styles.clearButton,
                  pressed && styles.clearButtonPressed,
                ]}>
                <Text style={styles.clearButtonText}>Clear filters</Text>
              </Pressable>
            ) : null}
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
  controls: {
    paddingTop: spacing.sm,
    paddingBottom: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    backgroundColor: colors.background,
    gap: spacing.sm,
  },
  monthBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    gap: spacing.xs,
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
  monthArrowDisabled: {
    opacity: 0.45,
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
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    gap: spacing.sm,
  },
  searchBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  searchInput: {
    flex: 1,
    fontSize: typography.body,
    color: colors.text,
    paddingVertical: 0,
  },
  filterButton: {
    width: 42,
    height: 42,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterButtonActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primarySoft,
  },
  filterButtonPressed: {
    opacity: 0.7,
  },
  filterBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 16,
    height: 16,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  filterBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.white,
  },
  filterPanel: {
    marginHorizontal: spacing.lg,
    padding: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    gap: spacing.sm,
  },
  filterPanelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  filterPanelLabel: {
    width: 44,
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.textMuted,
    textTransform: 'uppercase',
  },
  optionRow: {
    gap: spacing.xs,
  },
  optionChip: {
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
  },
  optionChipSelected: {
    borderColor: colors.primary,
    backgroundColor: colors.primarySoft,
  },
  optionChipText: {
    fontSize: typography.caption,
    fontWeight: '600',
    color: colors.textMuted,
  },
  optionChipTextSelected: {
    color: colors.primary,
  },
  resetButton: {
    marginLeft: 'auto',
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.sm,
  },
  resetButtonText: {
    fontSize: typography.caption,
    fontWeight: '600',
    color: colors.danger,
  },
  chipRow: {
    paddingHorizontal: spacing.lg,
    gap: spacing.xs,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  chipAllSelected: {
    borderColor: colors.primary,
    backgroundColor: colors.primarySoft,
  },
  chipEmoji: {
    fontSize: 14,
  },
  chipLabel: {
    fontSize: typography.caption,
    fontWeight: '600',
    color: colors.text,
  },
  chipAllLabelSelected: {
    color: colors.primary,
  },
  content: {
    paddingHorizontal: spacing.lg,
    paddingBottom: 120,
  },
  header: {
    paddingTop: spacing.md,
    paddingBottom: spacing.md,
  },
  totalLabel: {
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
  clearButton: {
    marginTop: spacing.lg,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySoft,
  },
  clearButtonPressed: {
    opacity: 0.7,
  },
  clearButtonText: {
    fontSize: typography.body,
    fontWeight: '600',
    color: colors.primary,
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
