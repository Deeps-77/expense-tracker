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
import { accountsQuery } from '@/features/accounts/repository';
import { useCurrency } from '@/features/settings/useCurrency';
import {
  hasActiveFilters,
  SORT_OPTIONS,
  TYPE_FILTERS,
  typesForFilter,
  type TransactionSort,
  type TypeFilter,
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

export default function TransactionsScreen() {
  const currency = useCurrency();
  const [monthKey, setMonthKey] = useState(() => currentMonthKey());
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selectedCategoryIds, setSelectedCategoryIds] = useState<string[]>([]);
  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>([]);
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [allMonths, setAllMonths] = useState(false);
  const [sortBy, setSortBy] = useState<TransactionSort>('date_desc');
  const [filtersOpen, setFiltersOpen] = useState(false);

  useEffect(() => {
    const trimmed = searchInput.trim();
    // Always schedule: clearing the field must also clear the debounced term,
    // not leave the previous search running.
    const timer = setTimeout(
      () => setDebouncedSearch(trimmed),
      trimmed ? 200 : 0,
    );

    return () => clearTimeout(timer);
  }, [searchInput]);

  const { data: categoryData } = useLiveQuery(categoriesQuery());
  const categoryRows = useMemo(() => categoryData ?? [], [categoryData]);

  const { data: accountData } = useLiveQuery(accountsQuery());
  const accountRows = useMemo(() => accountData ?? [], [accountData]);

  const accountKey = selectedAccountIds.join(',');
  const activeMonthKey = allMonths ? null : monthKey;
  const activeTypes = typesForFilter(typeFilter);
  // Transfers have no category, so a hidden category filter must not wipe the
  // transfer list after switching type.
  const activeCategoryIds =
    typeFilter === 'transfer' ? [] : selectedCategoryIds;
  const categoryKey = activeCategoryIds.join(',');
  const { data, error } = useLiveQuery(
    transactionsQuery({
      monthKey: activeMonthKey,
      search: debouncedSearch,
      categoryIds: activeCategoryIds,
      accountIds: selectedAccountIds,
      types: activeTypes,
      sortBy,
    }),
    [
      activeMonthKey,
      debouncedSearch,
      categoryKey,
      accountKey,
      typeFilter,
      sortBy,
    ],
  );

  const rows = useMemo(() => data ?? [], [data]);
  const thisMonth = currentMonthKey();
  const isCurrentMonth = monthKey === thisMonth;
  const isAmountSort = sortBy === 'amount_desc' || sortBy === 'amount_asc';

  const isFiltered = hasActiveFilters({
    search: debouncedSearch,
    categoryIds: activeCategoryIds,
    accountIds: selectedAccountIds,
    typeFilter,
    allMonths,
    sortBy,
  });

  const extraFilterCount =
    (allMonths ? 1 : 0) +
    (sortBy !== 'date_desc' ? 1 : 0) +
    (selectedAccountIds.length > 0 ? 1 : 0) +
    (typeFilter !== 'all' ? 1 : 0);

  const cashflow = useMemo(() => {
    const byCurrency = new Map<
      string,
      {
        currency: string;
        incomeMinor: number;
        expenseMinor: number;
        transferMinor: number;
      }
    >();

    for (const row of rows) {
      const entry = byCurrency.get(row.currency) ?? {
        currency: row.currency,
        incomeMinor: 0,
        expenseMinor: 0,
        transferMinor: 0,
      };

      if (row.type === 'income') {
        entry.incomeMinor += row.amountMinor;
      } else if (row.type === 'transfer') {
        entry.transferMinor += row.amountMinor;
      } else {
        entry.expenseMinor += row.amountMinor;
      }
      byCurrency.set(row.currency, entry);
    }

    return Array.from(byCurrency.values())
      .sort((a, b) => a.currency.localeCompare(b.currency))
      .map((entry) => ({
        ...entry,
        netMinor: entry.incomeMinor - entry.expenseMinor,
      }));
  }, [rows]);

  const displayTotals = cashflow.map((entry) => ({
    currency: entry.currency,
    amountMinor:
      typeFilter === 'income'
        ? entry.incomeMinor
        : typeFilter === 'expense'
          ? entry.expenseMinor
          : typeFilter === 'transfer'
            ? entry.transferMinor
            : entry.netMinor,
  }));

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

  const toggleAccount = (id: string) => {
    setSelectedAccountIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const clearFilters = () => {
    setSearchInput('');
    setDebouncedSearch('');
    setSelectedCategoryIds([]);
    setSelectedAccountIds([]);
    setTypeFilter('all');
    setAllMonths(false);
    setSortBy('date_desc');
  };

  const confirmDelete = (item: TransactionListItem) => {
    Alert.alert(
      item.type === 'transfer' ? 'Delete transfer?' : 'Delete entry?',
      'This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            void softDeleteTransaction(item.id);
          },
        },
      ],
    );
  };

  const summaryLabel = isFiltered
    ? 'Matching total'
    : typeFilter === 'income'
      ? isCurrentMonth
        ? 'Received this month'
        : `Received in ${formatMonthLabel(monthKey)}`
      : typeFilter === 'transfer'
        ? isCurrentMonth
          ? 'Transferred this month'
          : `Transferred in ${formatMonthLabel(monthKey)}`
        : typeFilter === 'all'
          ? isCurrentMonth
            ? 'Net this month'
            : `Net in ${formatMonthLabel(monthKey)}`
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
              placeholder="Search notes, categories, accounts"
              placeholderTextColor={colors.textMuted}
              returnKeyType="search"
              autoCorrect={false}
              style={styles.searchInput}
              accessibilityLabel="Search transactions"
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
              <Text style={styles.filterPanelLabel}>Type</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.optionRow}>
                {TYPE_FILTERS.map((option) => {
                  const selected = typeFilter === option.value;
                  return (
                    <Pressable
                      key={option.value}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      onPress={() => setTypeFilter(option.value)}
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
              <Text style={styles.filterPanelLabel}>Account</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.optionRow}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{
                    selected: selectedAccountIds.length === 0,
                  }}
                  onPress={() => setSelectedAccountIds([])}
                  style={[
                    styles.optionChip,
                    selectedAccountIds.length === 0 &&
                      styles.optionChipSelected,
                  ]}>
                  <Text
                    style={[
                      styles.optionChipText,
                      selectedAccountIds.length === 0 &&
                        styles.optionChipTextSelected,
                    ]}>
                    All accounts
                  </Text>
                </Pressable>
                {accountRows.map((account) => {
                  const selected = selectedAccountIds.includes(account.id);
                  return (
                    <Pressable
                      key={account.id}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      onPress={() => toggleAccount(account.id)}
                      style={[
                        styles.optionChip,
                        selected && styles.optionChipSelected,
                      ]}>
                      <Text
                        style={[
                          styles.optionChipText,
                          selected && styles.optionChipTextSelected,
                        ]}>
                        {account.icon} {account.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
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

        {typeFilter !== 'transfer' ? (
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
                  selectedCategoryIds.length === 0 &&
                    styles.chipAllLabelSelected,
                ]}>
                All categories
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
        ) : null}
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
            {displayTotals.length === 0 ? (
              <Text style={styles.total}>
                {formatMoneyMinor(0, currency)}
              </Text>
            ) : (
              displayTotals.map((entry) => (
                <Text key={entry.currency} style={styles.total}>
                  {formatMoneyMinor(entry.amountMinor, entry.currency)}
                </Text>
              ))
            )}
            {typeFilter === 'all' && cashflow.length > 0 ? (
              <View style={styles.cashflowRow}>
                {cashflow.map((entry) => (
                  <Text key={entry.currency} style={styles.cashflowText}>
                    {entry.currency}: in{' '}
                    {formatMoneyMinor(entry.incomeMinor, entry.currency)} · out{' '}
                    {formatMoneyMinor(entry.expenseMinor, entry.currency)}
                  </Text>
                ))}
              </View>
            ) : null}
            <Text style={styles.count}>
              {rows.length === 0
                ? isFiltered
                  ? 'No matching entries'
                  : 'No entries yet'
                : `${rows.length} ${rows.length === 1 ? 'entry' : 'entries'}`}
            </Text>
            {error ? (
              <Text style={styles.errorText}>{error.message}</Text>
            ) : null}
          </View>
        }
        renderSectionHeader={({ section }) =>
          section.title ? (
            <Text style={styles.dayLabel}>{formatDayLabel(section.title)}</Text>
          ) : null
        }
        renderItem={({ item }) => {
          const isTransfer = item.type === 'transfer';
          const isIncome = item.type === 'income';
          const showSign = typeFilter === 'all';

          const subtitle = isAmountSort
            ? [formatDayLabel(item.occurredOn), item.note]
                .filter(Boolean)
                .join(' · ')
            : isTransfer
              ? item.note
              : [item.accountName, item.note].filter(Boolean).join(' · ');

          const title = isTransfer
            ? `${item.accountName ?? 'Account'} → ${
                item.transferAccountName ?? 'Account'
              }`
            : item.categoryName ?? (isIncome ? 'Income' : 'Uncategorized');

          const icon = isTransfer
            ? 'swap-horizontal'
            : item.categoryEmoji ?? (isIncome ? '💰' : '🏷️');

          const iconColor = isTransfer
            ? colors.primary
            : item.categoryColor ?? '#64748B';

          const amountLabel = isTransfer
            ? formatMoneyMinor(item.amountMinor, item.currency)
            : `${isIncome ? '+' : showSign ? '-' : ''}${formatMoneyMinor(
                item.amountMinor,
                item.currency,
              )}`;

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
                  { backgroundColor: `${iconColor}1A` },
                ]}>
                {isTransfer ? (
                  <Ionicons
                    name="swap-horizontal"
                    size={20}
                    color={colors.primary}
                  />
                ) : (
                  <Text style={styles.emoji}>{icon}</Text>
                )}
              </View>
              <View style={styles.rowBody}>
                <Text style={styles.categoryName} numberOfLines={1}>
                  {title}
                </Text>
                {subtitle ? (
                  <Text style={styles.note} numberOfLines={1}>
                    {subtitle}
                  </Text>
                ) : null}
              </View>
              <Text
                style={[
                  styles.amount,
                  isIncome && styles.incomeAmount,
                  isTransfer && styles.transferAmount,
                ]}>
                {amountLabel}
              </Text>
            </Pressable>
          );
        }}
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Text style={styles.emptyEmoji}>{isFiltered ? '🔍' : '🧾'}</Text>
            <Text style={styles.emptyTitle}>
              {isFiltered
                ? 'No matching entries'
                : `Nothing logged in ${formatMonthLabel(monthKey)}`}
            </Text>
            <Text style={styles.emptyBody}>
              {isFiltered
                ? 'Try a different search term or clear your active filters.'
                : 'Tap + to add an entry, or use the arrows above to browse other months.'}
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
    width: 58,
    fontSize: 11,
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
  cashflowRow: {
    marginTop: spacing.xs,
    gap: 2,
  },
  cashflowText: {
    fontSize: typography.caption,
    color: colors.textMuted,
    fontVariant: ['tabular-nums'],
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
  incomeAmount: {
    color: colors.success,
  },
  transferAmount: {
    color: colors.textMuted,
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
