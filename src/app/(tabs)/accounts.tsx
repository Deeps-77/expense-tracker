import Ionicons from '@expo/vector-icons/Ionicons';
import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { router } from 'expo-router';
import { useMemo } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  accountBalancesQuery,
  accountTypeOption,
  type AccountWithBalance,
} from '@/features/accounts/repository';
import { netWorthByCurrency } from '@/features/accounts/balances';
import { formatMoneyMinor } from '@/lib/money';
import { colors, radius, spacing, typography } from '@/ui/theme';

function AccountRow({
  account,
  isLast,
}: {
  account: AccountWithBalance;
  isLast: boolean;
}) {
  const type = accountTypeOption(account.type);
  const isLiability = account.isLiability;
  const amount = isLiability
    ? Math.abs(account.balanceMinor)
    : account.balanceMinor;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${account.name}. ${
        isLiability ? 'Owed' : 'Balance'
      } ${formatMoneyMinor(amount, account.currency)}. Tap to edit.`}
      onPress={() =>
        router.push({
          pathname: '/account-form',
          params: { id: account.id },
        })
      }
      style={({ pressed }) => [
        styles.accountRow,
        !isLast && styles.accountRowDivider,
        pressed && styles.accountRowPressed,
      ]}>
      <View
        style={[styles.accountIcon, { backgroundColor: `${account.color}1A` }]}>
        <Text style={styles.accountEmoji}>{account.icon}</Text>
      </View>
      <View style={styles.accountBody}>
        <Text style={styles.accountName} numberOfLines={1}>
          {account.name}
        </Text>
        <Text style={styles.accountMeta} numberOfLines={1}>
          {account.archived ? 'Archived · ' : ''}
          {account.institution?.trim() || type.label} · {account.currency}
        </Text>
      </View>
      <View style={styles.accountAmountWrap}>
        <Text
          style={[
            styles.accountAmount,
            isLiability && styles.liabilityAmount,
            account.balanceMinor < 0 && !isLiability && styles.negativeAmount,
          ]}>
          {formatMoneyMinor(amount, account.currency)}
        </Text>
        <Text style={styles.accountAmountHint}>
          {account.archived
            ? 'archived'
            : isLiability
              ? 'owed'
              : 'available'}
        </Text>
      </View>
      <Ionicons
        name="chevron-forward"
        size={16}
        color={colors.textMuted}
      />
    </Pressable>
  );
}

export default function AccountsScreen() {
  const { data, error } = useLiveQuery(
    accountBalancesQuery({ includeArchived: true }),
  );
  const accounts = useMemo(() => data ?? [], [data]);
  const totals = useMemo(() => netWorthByCurrency(accounts), [accounts]);
  const activeAccounts = accounts.filter((account) => !account.archived);
  const assets = activeAccounts.filter((account) => !account.isLiability);
  const liabilities = activeAccounts.filter((account) => account.isLiability);
  const archived = accounts.filter((account) => account.archived);

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <View style={styles.headerText}>
            <Text style={styles.title}>Accounts</Text>
            <Text style={styles.subtitle}>Balances on this device</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add account"
            onPress={() => router.push('/account-form')}
            style={({ pressed }) => [
              styles.headerButton,
              pressed && styles.headerButtonPressed,
            ]}>
            <Ionicons name="add" size={22} color={colors.primary} />
          </Pressable>
        </View>

        {error ? <Text style={styles.errorText}>{error.message}</Text> : null}

        {data === undefined ? (
          <View style={styles.loading}>
            <ActivityIndicator color={colors.primary} />
          </View>
        ) : (
          <>
            <View style={styles.netWorthRow}>
              {totals.map((total) => (
                <View key={total.currency} style={styles.netWorthCard}>
                  <Text style={styles.netWorthLabel}>Net worth</Text>
                  <Text style={styles.netWorthAmount}>
                    {formatMoneyMinor(total.netMinor, total.currency)}
                  </Text>
                  <Text style={styles.netWorthMeta}>
                    {total.accountCount}{' '}
                    {total.accountCount === 1 ? 'account' : 'accounts'}
                  </Text>
                  <View style={styles.netWorthSplit}>
                    <View style={styles.netWorthSplitItem}>
                      <Text style={styles.netWorthSplitLabel}>Assets</Text>
                      <Text style={styles.netWorthAssets}>
                        {formatMoneyMinor(
                          total.assetsMinor,
                          total.currency,
                        )}
                      </Text>
                    </View>
                    <View style={styles.netWorthSplitItem}>
                      <Text style={styles.netWorthSplitLabel}>Owed</Text>
                      <Text style={styles.netWorthLiabilities}>
                        {formatMoneyMinor(
                          total.liabilitiesMinor,
                          total.currency,
                        )}
                      </Text>
                    </View>
                  </View>
                </View>
              ))}
            </View>

            <View style={styles.actionsRow}>
              <Pressable
                accessibilityRole="button"
                onPress={() => router.push('/add?type=transfer')}
                style={({ pressed }) => [
                  styles.actionButton,
                  pressed && styles.actionButtonPressed,
                ]}>
                <View style={styles.actionIcon}>
                  <Ionicons
                    name="swap-horizontal"
                    size={18}
                    color={colors.primary}
                  />
                </View>
                <Text style={styles.actionLabel}>Transfer</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => router.push('/add')}
                style={({ pressed }) => [
                  styles.actionButton,
                  pressed && styles.actionButtonPressed,
                ]}>
                <View style={styles.actionIcon}>
                  <Ionicons
                    name="add-circle-outline"
                    size={18}
                    color={colors.primary}
                  />
                </View>
                <Text style={styles.actionLabel}>Add entry</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => router.push('/import-statement')}
                style={({ pressed }) => [
                  styles.actionButton,
                  pressed && styles.actionButtonPressed,
                ]}>
                <View style={styles.actionIcon}>
                  <Ionicons
                    name="cloud-upload-outline"
                    size={18}
                    color={colors.primary}
                  />
                </View>
                <Text style={styles.actionLabel}>Import</Text>
              </Pressable>
            </View>

            {assets.length > 0 ? (
              <>
                <Text style={styles.sectionLabel}>Assets</Text>
                <View style={styles.card}>
                  {assets.map((account, index) => (
                    <AccountRow
                      key={account.id}
                      account={account}
                      isLast={index === assets.length - 1}
                    />
                  ))}
                </View>
              </>
            ) : null}

            {liabilities.length > 0 ? (
              <>
                <Text style={styles.sectionLabel}>Liabilities</Text>
                <View style={styles.card}>
                  {liabilities.map((account, index) => (
                    <AccountRow
                      key={account.id}
                      account={account}
                      isLast={index === liabilities.length - 1}
                    />
                  ))}
                </View>
              </>
            ) : null}

            {archived.length > 0 ? (
              <>
                <Text style={styles.sectionLabel}>Archived</Text>
                <View style={styles.card}>
                  {archived.map((account, index) => (
                    <AccountRow
                      key={account.id}
                      account={account}
                      isLast={index === archived.length - 1}
                    />
                  ))}
                </View>
              </>
            ) : null}

            <Text style={styles.footnote}>
              Transfers move money between accounts without counting as
              spending. Credit cards and loans subtract from net worth.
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
    padding: spacing.lg,
    paddingBottom: spacing.xxl,
  },
  header: {
    marginTop: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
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
  headerButton: {
    width: 42,
    height: 42,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerButtonPressed: {
    opacity: 0.7,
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
  netWorthRow: {
    marginTop: spacing.lg,
    gap: spacing.md,
  },
  netWorthCard: {
    backgroundColor: colors.text,
    borderRadius: radius.lg,
    padding: spacing.lg,
  },
  netWorthLabel: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.primaryMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  netWorthAmount: {
    marginTop: spacing.xs,
    fontSize: 36,
    fontWeight: '800',
    color: colors.white,
    letterSpacing: -1,
    fontVariant: ['tabular-nums'],
  },
  netWorthMeta: {
    marginTop: 2,
    fontSize: typography.caption,
    color: colors.textMuted,
  },
  netWorthSplit: {
    marginTop: spacing.lg,
    flexDirection: 'row',
    gap: spacing.lg,
  },
  netWorthSplitItem: {
    flex: 1,
    gap: 2,
  },
  netWorthSplitLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  netWorthAssets: {
    fontSize: typography.body,
    fontWeight: '700',
    color: '#6EE7B7',
    fontVariant: ['tabular-nums'],
  },
  netWorthLiabilities: {
    fontSize: typography.body,
    fontWeight: '700',
    color: '#FCA5A5',
    fontVariant: ['tabular-nums'],
  },
  actionsRow: {
    marginTop: spacing.lg,
    flexDirection: 'row',
    gap: spacing.sm,
  },
  actionButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingVertical: spacing.md,
  },
  actionButtonPressed: {
    backgroundColor: colors.surfaceMuted,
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
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.text,
  },
  sectionLabel: {
    marginTop: spacing.xl,
    marginBottom: spacing.sm,
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  accountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
  },
  accountRowDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  accountRowPressed: {
    backgroundColor: colors.surfaceMuted,
  },
  accountIcon: {
    width: 42,
    height: 42,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  accountEmoji: {
    fontSize: 20,
  },
  accountBody: {
    flex: 1,
    gap: 2,
  },
  accountName: {
    fontSize: typography.body,
    fontWeight: '600',
    color: colors.text,
  },
  accountMeta: {
    fontSize: typography.caption,
    color: colors.textMuted,
  },
  accountAmountWrap: {
    alignItems: 'flex-end',
    gap: 1,
  },
  accountAmount: {
    fontSize: typography.body,
    fontWeight: '700',
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  liabilityAmount: {
    color: colors.danger,
  },
  negativeAmount: {
    color: colors.danger,
  },
  accountAmountHint: {
    fontSize: 10,
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  footnote: {
    marginTop: spacing.xl,
    fontSize: typography.caption,
    lineHeight: 19,
    color: colors.textMuted,
  },
});
