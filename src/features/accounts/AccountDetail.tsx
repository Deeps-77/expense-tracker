import Ionicons, { type IoniconsName } from '@/ui/Ionicons';
import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { router, Stack } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import {
  accountBalanceTrend,
  accountMonthActivity,
  type MonthlyOpeningBalanceLike,
  type TrendTransactionLike,
} from '@/features/accounts/balances';
import { CorrectBalanceModal } from '@/features/accounts/CorrectBalanceModal';
import {
  accountByIdQuery,
  accountOpeningBalancesQuery,
  accountTypeOption,
  correctAccountBalanceForMonth,
} from '@/features/accounts/repository';
import { groupByCategory } from '@/features/insights/aggregate';
import {
  NetWorthSparkline,
  type NetWorthSparklinePoint,
} from '@/features/insights/NetWorthSparkline';
import {
  softDeleteTransaction,
  transactionsForTrendQuery,
  transactionsQuery,
  type TransactionListItem,
} from '@/features/transactions/repository';
import type { LedgerTransactionType } from '@/features/transactions/types';
import {
  currentMonthKey,
  formatDayLabel,
  formatMonthLabel,
  nextMonthStart,
  shiftMonthKey,
} from '@/lib/dates';
import {
  formatMoneyMinor,
  formatSignedMoneyMinor,
} from '@/lib/money';
import { colors, radius, spacing, typography } from '@/ui/theme';

const LEDGER_TYPES: LedgerTransactionType[] = [
  'expense',
  'income',
  'transfer',
  'investment',
  'adjustment',
];
const RECENT_TRANSACTION_LIMIT = 6;

function ActionButton({
  icon,
  label,
  onPress,
  disabled = false,
}: {
  icon: IoniconsName;
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.actionButton,
        pressed && styles.actionButtonPressed,
        disabled && styles.actionButtonDisabled,
      ]}>
      <View style={styles.actionIcon}>
        <Ionicons name={icon} size={18} color={colors.primary} />
      </View>
      <Text style={styles.actionLabel}>{label}</Text>
    </Pressable>
  );
}

function ActivityRow({
  label,
  amountMinor,
  currency,
  signed = false,
  strong = false,
  last = false,
}: {
  label: string;
  amountMinor: number;
  currency: string;
  signed?: boolean;
  strong?: boolean;
  last?: boolean;
}) {
  return (
    <View style={[styles.activityRow, last && styles.activityRowLast]}>
      <Text style={[styles.activityLabel, strong && styles.activityLabelStrong]}>
        {label}
      </Text>
      <Text
        style={[
          styles.activityValue,
          strong && styles.activityValueStrong,
          amountMinor > 0 && signed && styles.positiveValue,
          amountMinor < 0 && signed && styles.negativeValue,
          amountMinor < 0 && !signed && styles.negativeValue,
        ]}>
        {signed
          ? formatSignedMoneyMinor(amountMinor, currency)
          : formatMoneyMinor(amountMinor, currency)}
      </Text>
    </View>
  );
}

function transactionTitle(item: TransactionListItem, accountId: string): string {
  if (item.type === 'transfer') {
    return item.accountId === accountId
      ? `Transfer to ${item.transferAccountName ?? 'account'}`
      : `Transfer from ${item.accountName ?? 'account'}`;
  }
  if (item.type === 'expense') {
    return item.categoryName ?? 'Uncategorized';
  }
  if (item.type === 'income') {
    return item.categoryName ?? 'Income';
  }
  if (item.type === 'investment') {
    return 'Investment';
  }
  return 'Adjustment';
}

function transactionAmount(
  item: TransactionListItem,
  accountId: string,
): { label: string; positive: boolean; muted: boolean } {
  const isIncomingTransfer =
    item.type === 'transfer' && item.accountId !== accountId;
  const isOutgoingTransfer =
    item.type === 'transfer' && item.accountId === accountId;
  const adds =
    isIncomingTransfer || item.type === 'income' || item.type === 'adjustment';
  const formatted = formatMoneyMinor(item.amountMinor, item.currency);
  return {
    label: `${adds ? '+' : '-'}${formatted}`,
    positive: adds && !isOutgoingTransfer,
    muted: isOutgoingTransfer || item.type === 'investment',
  };
}

function TransactionRow({
  item,
  accountId,
  isLast,
  onPress,
  onLongPress,
}: {
  item: TransactionListItem;
  accountId: string;
  isLast: boolean;
  onPress: () => void;
  onLongPress: () => void;
}) {
  const isTransfer = item.type === 'transfer';
  const amount = transactionAmount(item, accountId);
  const subtitle = [formatDayLabel(item.occurredOn), item.note]
    .filter(Boolean)
    .join(' · ');

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint="Tap to edit, long press to delete"
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={350}
      style={({ pressed }) => [
        styles.transactionRow,
        !isLast && styles.transactionRowDivider,
        pressed && styles.transactionRowPressed,
      ]}>
      <View
        style={[
          styles.transactionIcon,
          {
            backgroundColor: isTransfer
              ? colors.primarySoft
              : `${item.categoryColor ?? '#64748B'}1A`,
          },
        ]}>
        {isTransfer ? (
          <Ionicons
            name="swap-horizontal"
            size={18}
            color={colors.primary}
          />
        ) : (
          <Text style={styles.transactionEmoji}>
            {item.categoryEmoji ?? '•'}
          </Text>
        )}
      </View>
      <View style={styles.transactionBody}>
        <Text style={styles.transactionTitle} numberOfLines={1}>
          {transactionTitle(item, accountId)}
        </Text>
        {subtitle ? (
          <Text style={styles.transactionSubtitle} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      <Text
        style={[
          styles.transactionAmount,
          amount.positive && styles.positiveValue,
          amount.muted && styles.mutedValue,
        ]}>
        {amount.label}
      </Text>
    </Pressable>
  );
}

function CenteredState({
  title,
  body,
  loading = false,
}: {
  title?: string;
  body?: string;
  loading?: boolean;
}) {
  return (
    <View style={styles.centered}>
      {loading ? (
        <ActivityIndicator color={colors.primary} />
      ) : (
        <>
          <Text style={styles.centeredTitle}>{title}</Text>
          <Text style={styles.centeredBody}>{body}</Text>
        </>
      )}
    </View>
  );
}

export function AccountDetail({ accountId }: { accountId: string }) {
  const thisMonth = currentMonthKey();
  const [selectedMonth, setSelectedMonth] = useState(() => thisMonth);
  const [correcting, setCorrecting] = useState(false);
  const isCurrentMonth = selectedMonth === thisMonth;

  const { data: accountData, error: accountError } = useLiveQuery(
    accountByIdQuery(accountId),
    [accountId],
  );
  const account = accountData?.[0] ?? null;

  const { data: openingData, error: openingError } = useLiveQuery(
    accountOpeningBalancesQuery(accountId),
    [accountId],
  );
  const openingBalances = useMemo<MonthlyOpeningBalanceLike[]>(
    () => openingData ?? [],
    [openingData],
  );

  // Always fetch through the current month so the correction sheet can plan
  // against "now" even while the user is viewing an older month.
  const trendCutoffMonth =
    selectedMonth > thisMonth ? selectedMonth : thisMonth;
  const { data: trendTxData, error: trendError } = useLiveQuery(
    transactionsForTrendQuery(nextMonthStart(trendCutoffMonth)),
    [trendCutoffMonth],
  );
  const trendTransactions = useMemo<TrendTransactionLike[]>(
    () => trendTxData ?? [],
    [trendTxData],
  );

  const { data: monthTxData, error: monthError } = useLiveQuery(
    transactionsQuery({
      monthKey: selectedMonth,
      accountIds: [accountId],
      types: LEDGER_TYPES,
      sortBy: 'date_desc',
    }),
    [selectedMonth, accountId],
  );
  const monthTransactions = useMemo(() => monthTxData ?? [], [monthTxData]);

  const trendMonthKeys = useMemo(() => {
    const keys: string[] = [];
    for (let offset = 5; offset >= 0; offset -= 1) {
      keys.push(shiftMonthKey(selectedMonth, -offset));
    }
    return keys;
  }, [selectedMonth]);

  const activity = useMemo(
    () =>
      account
        ? accountMonthActivity(
            account,
            trendTransactions,
            selectedMonth,
            openingBalances,
          )
        : null,
    [account, trendTransactions, selectedMonth, openingBalances],
  );

  const sparklinePoints = useMemo<NetWorthSparklinePoint[]>(() => {
    if (!account) {
      return [];
    }
    return accountBalanceTrend(
      account,
      trendTransactions,
      trendMonthKeys,
      openingBalances,
    ).map((point) => ({
      monthKey: point.monthKey,
      netMinor: point.balanceMinor,
    }));
  }, [account, trendTransactions, trendMonthKeys, openingBalances]);

  const categorySpending = useMemo(
    () =>
      groupByCategory(
        monthTransactions.filter((row) => row.type === 'expense'),
      ),
    [monthTransactions],
  );
  const visibleTransactions = useMemo(
    () => monthTransactions.slice(0, RECENT_TRANSACTION_LIMIT),
    [monthTransactions],
  );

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

  if (accountError) {
    return (
      <CenteredState
        title="Could not load account"
        body={accountError.message}
      />
    );
  }

  if (accountData === undefined) {
    return <CenteredState loading />;
  }

  if (!account) {
    return (
      <CenteredState
        title="Account not found"
        body="It may have been deleted."
      />
    );
  }

  const type = accountTypeOption(account.type);
  const queryError = openingError ?? trendError ?? monthError;
  const activityRows = activity
    ? [
        {
          label: 'Income',
          amountMinor: activity.incomeMinor,
        },
        {
          label: 'Expenses',
          amountMinor: activity.expenseMinor,
        },
        {
          label: 'Transfers in',
          amountMinor: activity.transfersInMinor,
        },
        {
          label: 'Transfers out',
          amountMinor: activity.transfersOutMinor,
        },
        {
          label: 'Investments',
          amountMinor: activity.investmentsMinor,
        },
        {
          label: 'Adjustments',
          amountMinor: activity.adjustmentsMinor,
        },
      ].filter((row) => row.amountMinor !== 0)
    : [];

  return (
    <>
      <Stack.Screen options={{ title: account.name }} />
      <ScrollView
        style={styles.flex}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}>
        <View style={styles.hero}>
          <View style={styles.heroTop}>
            <View
              style={[
                styles.heroIcon,
                { backgroundColor: `${account.color}33` },
              ]}>
              <Text style={styles.heroEmoji}>{account.icon}</Text>
            </View>
            <View style={styles.heroIdentity}>
              <Text style={styles.heroName} numberOfLines={2}>
                {account.name}
              </Text>
              <Text style={styles.heroMeta} numberOfLines={1}>
                {[
                  account.institution?.trim() || type.label,
                  type.label,
                  account.currency,
                ]
                  .filter(
                    (value, index, list) =>
                      value && list.indexOf(value) === index,
                  )
                  .join(' · ')}
              </Text>
            </View>
            {account.archived ? (
              <View style={styles.archivedBadge}>
                <Text style={styles.archivedBadgeText}>Archived</Text>
              </View>
            ) : null}
          </View>

          <Text style={styles.balanceLabel}>
            {isCurrentMonth
              ? 'Current balance'
              : `Balance at end of ${formatMonthLabel(selectedMonth)}`}
          </Text>
          <Text
            style={[
              styles.balanceAmount,
              (activity?.endingBalanceMinor ?? 0) < 0 &&
                styles.balanceAmountNegative,
            ]}>
            {formatMoneyMinor(
              activity?.endingBalanceMinor ?? 0,
              account.currency,
            )}
          </Text>
          <Text style={styles.balanceHint}>
            {account.isLiability
              ? 'Amount owed is shown as negative. '
              : ''}
            As of the end of {formatMonthLabel(selectedMonth)}
          </Text>
        </View>

        {account.archived ? (
          <View style={styles.notice}>
            <Ionicons
              name="archive-outline"
              size={18}
              color={colors.warning}
            />
            <Text style={styles.noticeText}>
              This account is archived. Restore it in Edit before adding new
              entries or transfers.
            </Text>
          </View>
        ) : null}

        <View style={styles.monthBar}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Previous month"
            onPress={() =>
              setSelectedMonth((prev) => shiftMonthKey(prev, -1))
            }
            style={({ pressed }) => [
              styles.monthArrow,
              pressed && styles.monthArrowPressed,
            ]}>
            <Ionicons name="chevron-back" size={20} color={colors.text} />
          </Pressable>
          <Text style={styles.monthTitle}>
            {formatMonthLabel(selectedMonth)}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Next month"
            onPress={() =>
              setSelectedMonth((prev) => shiftMonthKey(prev, 1))
            }
            style={({ pressed }) => [
              styles.monthArrow,
              pressed && styles.monthArrowPressed,
            ]}>
            <Ionicons
              name="chevron-forward"
              size={20}
              color={colors.text}
            />
          </Pressable>
          {!isCurrentMonth ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Jump to current month"
              onPress={() => setSelectedMonth(thisMonth)}
              style={({ pressed }) => [
                styles.todayPill,
                pressed && styles.todayPillPressed,
              ]}>
              <Text style={styles.todayPillText}>This month</Text>
            </Pressable>
          ) : null}
        </View>

        {queryError ? (
          <Text style={styles.errorText}>{queryError.message}</Text>
        ) : null}

        <View style={styles.actionsGrid}>
          <ActionButton
            icon="add-circle-outline"
            label="Add entry"
            disabled={account.archived}
            onPress={() =>
              router.push({
                pathname: '/add',
                params: { accountId: account.id },
              })
            }
          />
          <ActionButton
            icon="swap-horizontal"
            label="Transfer"
            disabled={account.archived}
            onPress={() =>
              router.push({
                pathname: '/add',
                params: { type: 'transfer', accountId: account.id },
              })
            }
          />
          <ActionButton
            icon="create-outline"
            label="Correct balance"
            onPress={() => setCorrecting(true)}
          />
          <ActionButton
            icon="list-outline"
            label="Edit account"
            onPress={() =>
              router.push({
                pathname: '/account-form',
                params: { id: account.id },
              })
            }
          />
        </View>

        {activity ? (
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <View>
                <Text style={styles.cardTitle}>Monthly activity</Text>
                <Text style={styles.cardSubtitle}>
                  {formatMonthLabel(selectedMonth)}
                </Text>
              </View>
              <Text style={styles.cardMeta}>{account.currency}</Text>
            </View>
            <View style={styles.activityList}>
              <ActivityRow
                label="Starting balance"
                amountMinor={activity.startingBalanceMinor}
                currency={account.currency}
                strong
                last={activityRows.length === 0}
              />
              {activityRows.map((row, index) => (
                <ActivityRow
                  key={row.label}
                  label={row.label}
                  amountMinor={row.amountMinor}
                  currency={account.currency}
                  signed
                  last={index === activityRows.length - 1}
                />
              ))}
              <ActivityRow
                label="Ending balance"
                amountMinor={activity.endingBalanceMinor}
                currency={account.currency}
                strong
                last
              />
            </View>
          </View>
        ) : null}

        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <View>
              <Text style={styles.cardTitle}>Balance trend</Text>
              <Text style={styles.cardSubtitle}>
                Last 6 months to {formatMonthLabel(selectedMonth)}
              </Text>
            </View>
            <Text style={styles.cardMeta}>{account.currency}</Text>
          </View>
          <NetWorthSparkline
            points={sparklinePoints}
            currency={account.currency}
            title="Account balance"
            emptyText="No balance history yet."
          />
        </View>

        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <View>
              <Text style={styles.cardTitle}>Spending by category</Text>
              <Text style={styles.cardSubtitle}>
                {formatMonthLabel(selectedMonth)}
              </Text>
            </View>
            <Text style={styles.cardMeta}>{account.currency}</Text>
          </View>
          {categorySpending.length === 0 ? (
            <Text style={styles.emptyText}>
              No expenses in {formatMonthLabel(selectedMonth)}.
            </Text>
          ) : (
            <View style={styles.categoryList}>
              {categorySpending.map((category) => (
                <Pressable
                  key={category.categoryId}
                  accessibilityRole="button"
                  accessibilityLabel={`View ${category.name} transactions for this account`}
                  onPress={() =>
                    router.push({
                      pathname: '/transactions',
                      params: {
                        accountId: account.id,
                        month: selectedMonth,
                        categoryId: category.categoryId,
                        scope: String(Date.now()),
                      },
                    })
                  }
                  style={({ pressed }) => [
                    styles.categoryRow,
                    pressed && styles.categoryRowPressed,
                  ]}>
                  <View
                    style={[
                      styles.categoryDot,
                      { backgroundColor: category.color },
                    ]}
                  />
                  <Text style={styles.categoryEmoji}>{category.emoji}</Text>
                  <View style={styles.categoryBody}>
                    <Text style={styles.categoryName} numberOfLines={1}>
                      {category.name}
                    </Text>
                    <Text style={styles.categoryShare}>
                      {Math.round(category.share * 100)}% of account spending
                    </Text>
                  </View>
                  <Text style={styles.categoryAmount}>
                    {formatMoneyMinor(category.amountMinor, account.currency)}
                  </Text>
                  <Ionicons
                    name="chevron-forward"
                    size={14}
                    color={colors.textMuted}
                  />
                </Pressable>
              ))}
            </View>
          )}
        </View>

        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <View>
              <Text style={styles.cardTitle}>Transactions</Text>
              <Text style={styles.cardSubtitle}>
                {monthTransactions.length}{' '}
                {monthTransactions.length === 1 ? 'entry' : 'entries'} in{' '}
                {formatMonthLabel(selectedMonth)}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="View all account transactions"
              hitSlop={8}
              onPress={() =>
                router.push({
                  pathname: '/transactions',
                  params: {
                    accountId: account.id,
                    month: selectedMonth,
                    scope: String(Date.now()),
                  },
                })
              }>
              <Text style={styles.viewAll}>View all</Text>
            </Pressable>
          </View>
          {visibleTransactions.length === 0 ? (
            <Text style={styles.emptyText}>
              No transactions in {formatMonthLabel(selectedMonth)}.
            </Text>
          ) : (
            <View style={styles.transactionList}>
              {visibleTransactions.map((item, index) => (
                <TransactionRow
                  key={item.id}
                  item={item}
                  accountId={account.id}
                  isLast={index === visibleTransactions.length - 1}
                  onPress={() =>
                    router.push({
                      pathname: '/edit/[id]',
                      params: { id: item.id },
                    })
                  }
                  onLongPress={() => confirmDelete(item)}
                />
              ))}
            </View>
          )}
        </View>
      </ScrollView>

      {correcting ? (
        <CorrectBalanceModal
          account={account}
          monthKey={thisMonth}
          transactions={trendTransactions}
          openingBalances={openingBalances}
          onClose={() => setCorrecting(false)}
          onSubmit={async (targetBalanceMinor) => {
            await correctAccountBalanceForMonth(
              account.id,
              thisMonth,
              targetBalanceMinor,
            );
          }}
        />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    padding: spacing.lg,
    paddingBottom: spacing.xxl,
    gap: spacing.lg,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
    padding: spacing.xl,
  },
  centeredTitle: {
    fontSize: typography.heading,
    fontWeight: '700',
    color: colors.text,
    marginBottom: spacing.sm,
    textAlign: 'center',
  },
  centeredBody: {
    fontSize: typography.body,
    color: colors.textMuted,
    textAlign: 'center',
  },
  hero: {
    backgroundColor: colors.text,
    borderRadius: radius.lg,
    padding: spacing.lg,
  },
  heroTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  heroIcon: {
    width: 48,
    height: 48,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroEmoji: {
    fontSize: 24,
  },
  heroIdentity: {
    flex: 1,
    gap: 2,
  },
  heroName: {
    fontSize: typography.heading,
    fontWeight: '800',
    color: colors.white,
  },
  heroMeta: {
    fontSize: typography.caption,
    color: colors.primaryMuted,
  },
  archivedBadge: {
    paddingVertical: 3,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.pill,
    backgroundColor: '#334155',
  },
  archivedBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#E2E8F0',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  balanceLabel: {
    marginTop: spacing.lg,
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.primaryMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  balanceAmount: {
    marginTop: spacing.xs,
    fontSize: 36,
    fontWeight: '800',
    color: colors.white,
    letterSpacing: -1,
    fontVariant: ['tabular-nums'],
  },
  balanceAmountNegative: {
    color: '#FCA5A5',
  },
  balanceHint: {
    marginTop: spacing.xs,
    fontSize: 11,
    color: colors.textMuted,
  },
  notice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    backgroundColor: '#FFFBEB',
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#FDE68A',
    padding: spacing.md,
  },
  noticeText: {
    flex: 1,
    fontSize: typography.caption,
    color: '#92400E',
    lineHeight: 19,
  },
  monthBar: {
    flexDirection: 'row',
    alignItems: 'center',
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
    color: colors.danger,
    fontSize: typography.caption,
  },
  actionsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  actionButton: {
    flexBasis: '47%',
    flexGrow: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.sm,
  },
  actionButtonPressed: {
    backgroundColor: colors.surfaceMuted,
  },
  actionButtonDisabled: {
    opacity: 0.45,
  },
  actionIcon: {
    width: 30,
    height: 30,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionLabel: {
    flex: 1,
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.text,
  },
  card: {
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
  viewAll: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.primary,
  },
  activityList: {
    marginTop: spacing.md,
  },
  activityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  activityRowLast: {
    borderBottomWidth: 0,
  },
  activityLabel: {
    fontSize: typography.caption,
    color: colors.textMuted,
  },
  activityLabelStrong: {
    fontSize: typography.body,
    fontWeight: '700',
    color: colors.text,
  },
  activityValue: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  activityValueStrong: {
    fontSize: typography.body,
    fontWeight: '800',
  },
  positiveValue: {
    color: colors.success,
  },
  negativeValue: {
    color: colors.danger,
  },
  mutedValue: {
    color: colors.textMuted,
  },
  categoryList: {
    marginTop: spacing.md,
    gap: spacing.md,
  },
  categoryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  categoryRowPressed: {
    opacity: 0.65,
  },
  categoryDot: {
    width: 8,
    height: 8,
    borderRadius: radius.pill,
  },
  categoryEmoji: {
    fontSize: 16,
  },
  categoryBody: {
    flex: 1,
  },
  categoryName: {
    fontSize: typography.body,
    fontWeight: '600',
    color: colors.text,
  },
  categoryShare: {
    marginTop: 1,
    fontSize: 11,
    color: colors.textMuted,
  },
  categoryAmount: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  transactionList: {
    marginTop: spacing.sm,
  },
  transactionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
  },
  transactionRowDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  transactionRowPressed: {
    opacity: 0.65,
  },
  transactionIcon: {
    width: 38,
    height: 38,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  transactionEmoji: {
    fontSize: 18,
  },
  transactionBody: {
    flex: 1,
    gap: 2,
  },
  transactionTitle: {
    fontSize: typography.body,
    fontWeight: '600',
    color: colors.text,
  },
  transactionSubtitle: {
    fontSize: typography.caption,
    color: colors.textMuted,
  },
  transactionAmount: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  emptyText: {
    marginTop: spacing.md,
    fontSize: typography.body,
    color: colors.textMuted,
    lineHeight: 22,
  },
});
